// Port of the app's CloudSyncRepository: owns the session, pushes queued mutations, pulls changes by
// cursor and folds signed-out logs into the account after signing in.
import * as api from "./api";
import { accountNamespace, GUEST, journalStore, newId } from "./store";
import type { Session, SyncResponse, SyncState } from "./types";

const SESSION_KEY = "buslogger:session";
const DEVICE_KEY = "buslogger:device";

function readJson<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}

class CloudSync {
  private session: Session | null = null;
  private state: SyncState = { kind: "disabled" };
  private listeners = new Set<() => void>();
  private snapshot = { session: this.session, state: this.state };
  private running: Promise<void> | null = null;
  private accountEpoch = 0;
  private sessionStored = true;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  private emit() { this.snapshot = { session: this.session, state: this.state }; this.listeners.forEach((l) => l()); }
  private setState(state: SyncState) { this.state = state; this.emit(); }

  get namespace() { return this.session ? accountNamespace(this.session.record.id) : GUEST; }
  get signedIn() { return this.session !== null; }
  get token() { return this.session?.token ?? null; }

  get deviceId(): string {
    let id: string | null = null;
    try { id = localStorage.getItem(DEVICE_KEY); } catch { /* ignore */ }
    if (!id) { id = newId(); try { localStorage.setItem(DEVICE_KEY, id); } catch { /* ignore */ } }
    return id;
  }

  /** Restores the saved session (offline-first: a network failure keeps it) and starts syncing. */
  start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.loadSession();
    window.addEventListener("storage", (event) => {
      if (event.key === SESSION_KEY || event.key === null) this.loadSession();
    });
    window.addEventListener("online", () => this.schedule(0));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") this.schedule(0); });
    setInterval(() => { if (document.visibilityState === "visible") this.schedule(0); }, 60_000);
    if (this.session) void this.refresh().then(() => this.schedule(0));
  }

  private loadSession() {
    this.sessionStored = true;
    const saved = readJson<Session>(SESSION_KEY);
    this.setSession(saved?.record?.id && saved.token ? saved : null);
    this.setState(this.session ? { kind: "idle" } : { kind: "disabled" });
  }

  // Invalidate responses from the last login, even when signing back into the same account.
  private setSession(session: Session | null) {
    if (!session || this.session?.record.id !== session.record.id) {
      this.accountEpoch++;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.running = null;
      this.again = false;
    }
    this.session = session;
  }

  private saveSession(session: Session | null) {
    this.setSession(session);
    try { if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session)); else localStorage.removeItem(SESSION_KEY); this.sessionStored = true; }
    catch { this.sessionStored = false; }
    this.emit();
  }

  // Capture both the login and the target before waiting on another tab's write.
  edit<T>(ns: string, action: () => T) {
    const epoch = this.accountEpoch;
    return journalStore.exclusive(ns, () => {
      const savedId = readJson<Session>(SESSION_KEY)?.record?.id;
      if (epoch !== this.accountEpoch || ns !== this.namespace ||
          (this.sessionStored && savedId !== this.session?.record.id)) throw new Error("Account changed. Reopen this page to continue.");
      return action();
    });
  }

  /** Refreshes the token and the verified flag; an invalid token signs out but keeps local data. */
  async refresh() {
    const session = this.session;
    if (!session) return;
    try {
      const refreshed = await api.refreshSession(session.token);
      if (this.session !== session) return;
      this.saveSession(refreshed);
      if (this.state.kind === "disabled" || this.state.kind === "error") this.setState({ kind: "idle" });
    } catch (error) {
      if (this.session !== session) return;
      if (error instanceof api.ApiError && [401, 403, 404].includes(error.status)) {
        this.saveSession(null);
        this.setState({ kind: "error", message: "Your session expired. Sign in again to keep syncing." });
      } else {
        this.setState({ kind: "error", message: error instanceof Error ? error.message : "Could not refresh session" });
      }
    }
  }

  async signIn(email: string, password: string) {
    const epoch = this.accountEpoch;
    const session = await api.signIn(email.trim(), password);
    if (epoch !== this.accountEpoch) return;
    this.saveSession(session);
    this.setState({ kind: "idle" });
    await this.sync();
  }

  register(email: string, password: string, displayName: string, logDetail: import("./networks").LogDetail = "recommended") {
    return api.register({ email: email.trim(), password, displayName: displayName.trim(), logDetail });
  }

  requestVerification() { return this.session ? api.requestVerification(this.session.record.email) : Promise.resolve(); }
  requestPasswordReset(email: string) { return api.requestPasswordReset(email.trim()); }

  /** Signs out on this browser and removes the account's local copy (cloud data is untouched). */
  signOut() {
    const ns = this.namespace;
    if (ns !== GUEST) journalStore.deleteNamespace(ns);
    this.saveSession(null);
    this.setState({ kind: "disabled" });
  }

  updateRecord(patch: Partial<Session["record"]>) {
    if (this.session) this.saveSession({ ...this.session, record: { ...this.session.record, ...patch } });
  }

  /** Debounced background sync after local edits. */
  schedule(delay = 1200) {
    if (!this.session) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.sync().catch(() => undefined); }, delay);
  }

  async sync(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    const epoch = this.accountEpoch;
    const run = () => epoch === this.accountEpoch ? this.drainSync(epoch) : Promise.resolve();
    const task = typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request("buslogger:sync:" + this.namespace, run).then(() => undefined) : run();
    this.running = task.finally(() => {
      if (epoch === this.accountEpoch) this.running = null;
    });
    return this.running;
  }

  private async drainSync(epoch: number) {
    do {
      this.again = false;
      await this.runSync(epoch);
    } while (epoch === this.accountEpoch && this.again);
  }

  private async runSync(epoch: number) {
    const session = this.session;
    if (!session) return;
    if (!session.record.verified) {
      await this.refresh();
      if (epoch !== this.accountEpoch) return;
      if (!this.session?.record.verified) { this.setState({ kind: "error", message: "Verify your email before syncing" }); return; }
    }
    const ns = this.namespace;
    this.setState({ kind: "syncing" });
    try {
      await this.exchange(ns, epoch);
      if (epoch !== this.accountEpoch) return;
      const merged = await this.edit(ns, () => {
        if (!journalStore.hasData(GUEST)) return false;
        journalStore.mergeNamespace(GUEST, ns);
        return true;
      });
      if (epoch !== this.accountEpoch) return;
      if (merged) {
        await this.exchange(ns, epoch);
        if (epoch !== this.accountEpoch) return;
      }
      this.setState({ kind: "synced", at: new Date().toISOString() });
    } catch (error) {
      if (epoch !== this.accountEpoch) return;
      const message = error instanceof Error ? error.message : "Sync failed";
      await this.edit(ns, () => journalStore.updateSyncMetadata(ns, journalStore.cursor(ns), message)).catch(() => undefined);
      if (epoch !== this.accountEpoch) return;
      if (error instanceof api.ApiError && error.status === 401) {
        await this.refresh();
        if (epoch !== this.accountEpoch) return;
      }
      this.setState({ kind: "error", message });
      throw error;
    }
  }

  private async exchange(ns: string, epoch: number) {
    let capability: SyncResponse | undefined;
    let more = true;
    while (more && epoch === this.accountEpoch) {
      const token = this.session?.token;
      if (!token) return;
      // One queued edit per entity per round; later edits are rebased onto the revision it produces.
      const { mutations, cursor, needsStations, needsKind, needsExitDay, needsOpenLogs } = await this.edit(ns, () => {
        const seen = new Set<string>();
        const mutations = journalStore.pendingMutations(ns).filter((m) => {
          const key = m.entityType + ":" + m.entityId;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 250);
        return { mutations, cursor: journalStore.cursor(ns), needsStations: journalStore.hasStationSelections(ns),
          needsOpenLogs: mutations.some((m) => m.entityType === "entry" && m.payload.isOpen !== undefined),
          needsExitDay: mutations.some((m) => m.entityType === "entry" && m.payload.exitNextDay !== undefined),
          needsKind: mutations.some((m) => m.entityType === "entry" && m.payload.entryKind !== undefined) };
      });
      if (epoch !== this.accountEpoch) return;
      const needsNetworks = journalStore.hasNetworks(ns);
      if (!capability && (needsNetworks || needsStations || needsKind || needsExitDay || needsOpenLogs)) {
        capability = await api.sync(token, { deviceId: this.deviceId, platform: "web", deviceName: "Web browser", cursor, mutations: [] });
        if (epoch !== this.accountEpoch) return;
      }
      if (needsNetworks && !capability?.supportsNetworks) throw new Error("Update the sync server to support both cities. Your changes are safe on this device.");
      if (needsStations && !capability?.supportsStationSelections) throw new Error("The server needs the station journal update. Station edits remain queued on this device.");
      if (needsKind && !capability?.supportsEntryKind) throw new Error("The server needs the ride and sighting update. Your changes remain queued on this device.");
      if (needsOpenLogs && !capability?.supportsOpenLogs) throw new Error("The server needs the open log update. Your changes remain queued on this device.");
      if (needsExitDay && !capability?.supportsExitNextDay) throw new Error("The server needs the overnight ride update. Your changes remain queued on this device.");
      const response = await api.sync(token, { deviceId: this.deviceId, platform: "web", deviceName: "Web browser", cursor, snapshot: cursor === 0, mutations });
      if (epoch !== this.accountEpoch) return;
      await this.edit(ns, () => journalStore.commitSyncPage(ns, mutations, response));
      more = response.hasMore || (mutations.length > 0 && journalStore.pendingCount(ns) > 0);
    }
  }

  async resolveConflict(id: string, choice: "local" | "cloud" | "delete") {
    const epoch = this.accountEpoch;
    const token = this.requireToken();
    try { await api.resolveConflict(token, id, choice, this.deviceId); }
    catch (error) { if (!(error instanceof api.ApiError && error.status === 404)) throw error; }
    if (epoch !== this.accountEpoch) throw new Error("Account changed during conflict resolution.");
    await this.edit(this.namespace, () => journalStore.markConflictResolved(this.namespace, id));
    await this.sync();
  }

  async history(journalId: string) {
    const epoch = this.accountEpoch;
    const response = await api.history(this.requireToken(), journalId);
    if (epoch !== this.accountEpoch) throw new Error("Account changed while loading history.");
    return response.items;
  }

  async restore(versionId: string) {
    const epoch = this.accountEpoch;
    await api.restoreVersion(this.requireToken(), versionId, this.deviceId);
    if (epoch !== this.accountEpoch) throw new Error("Account changed during restore.");
    await this.sync();
  }

  private requireToken() {
    if (!this.session) throw new api.ApiError(401, "Sign in required");
    return this.session.token;
  }
}

export const cloud = new CloudSync();
