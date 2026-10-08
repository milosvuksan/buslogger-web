// Port of the app's CloudSyncRepository: owns the session, pushes queued mutations, pulls changes by
// cursor and folds signed-out logs into the account after signing in.
import * as api from "./api";
import { accountNamespace, GUEST, journalStore, newId } from "./store";
import type { Session, SyncState } from "./types";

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
    this.session = readJson<Session>(SESSION_KEY);
    this.state = this.session ? { kind: "idle" } : { kind: "disabled" };
    this.emit();
    window.addEventListener("storage", (event) => {
      if (event.key !== SESSION_KEY) return;
      this.session = readJson<Session>(SESSION_KEY);
      this.state = this.session ? { kind: "idle" } : { kind: "disabled" };
      this.emit();
    });
    window.addEventListener("online", () => this.schedule(0));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") this.schedule(0); });
    setInterval(() => { if (document.visibilityState === "visible") this.schedule(0); }, 60_000);
    if (this.session) void this.refresh().then(() => this.schedule(0));
  }

  private saveSession(session: Session | null) {
    this.session = session;
    try { if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session)); else localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    this.emit();
  }

  /** Refreshes the token and the verified flag; an invalid token signs out but keeps local data. */
  async refresh() {
    if (!this.session) return;
    try {
      this.saveSession(await api.refreshSession(this.session.token));
      if (this.state.kind === "disabled" || this.state.kind === "error") this.setState({ kind: "idle" });
    } catch (error) {
      if (error instanceof api.ApiError && [401, 403, 404].includes(error.status)) {
        this.saveSession(null);
        this.setState({ kind: "error", message: "Your session expired. Sign in again to keep syncing." });
      } else {
        this.setState({ kind: "error", message: error instanceof Error ? error.message : "Could not refresh session" });
      }
    }
  }

  async signIn(email: string, password: string) {
    this.saveSession(await api.signIn(email.trim(), password));
    this.setState({ kind: "idle" });
    await this.sync();
  }

  register(email: string, password: string, displayName: string) {
    return api.register({ email: email.trim(), password, displayName: displayName.trim() });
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
    this.running = this.runSync().finally(() => { this.running = null; });
    await this.running;
    if (this.again) { this.again = false; await this.sync(); }
  }

  private async runSync() {
    const session = this.session;
    if (!session) return;
    if (!session.record.verified) {
      await this.refresh();
      if (!this.session?.record.verified) { this.setState({ kind: "error", message: "Verify your email before syncing" }); return; }
    }
    const ns = this.namespace;
    this.setState({ kind: "syncing" });
    try {
      await this.exchange(ns);
      if (journalStore.hasData(GUEST)) {
        journalStore.mergeNamespace(GUEST, ns);
        await this.exchange(ns);
      }
      this.setState({ kind: "synced", at: new Date().toISOString() });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync failed";
      journalStore.updateSyncMetadata(ns, journalStore.cursor(ns), message);
      if (error instanceof api.ApiError && error.status === 401) {
        await this.refresh();
      }
      this.setState({ kind: "error", message });
      throw error;
    }
  }

  private async exchange(ns: string) {
    let more = true;
    while (more) {
      const token = this.session?.token;
      if (!token) return;
      // One queued edit per entity per round; later edits are rebased onto the revision it produces.
      const seen = new Set<string>();
      const mutations = journalStore.pendingMutations(ns).filter((m) => { const key = `${m.entityType}:${m.entityId}`; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 250);
      const cursor = journalStore.cursor(ns);
      const response = await api.sync(token, { deviceId: this.deviceId, platform: "web", deviceName: "Web browser", cursor, snapshot: cursor === 0, mutations });
      if (response.fullResync) journalStore.resetSyncedData(ns);
      journalStore.applyChanges(ns, response.changes ?? []);
      journalStore.markProcessed(ns, mutations.map((m) => m.mutationId));
      mutations.forEach((m, i) => {
        const result = response.results?.[i];
        if (result && typeof result.revision === "number" && !result.conflict) journalStore.rebase(ns, m.entityType, m.entityId, result.revision);
      });
      journalStore.updateSyncMetadata(ns, response.cursor);
      more = response.hasMore || (mutations.length > 0 && journalStore.pendingCount(ns) > 0);
    }
  }

  async resolveConflict(id: string, choice: "local" | "cloud" | "delete") {
    const token = this.requireToken();
    try { await api.resolveConflict(token, id, choice, this.deviceId); }
    catch (error) { if (!(error instanceof api.ApiError && error.status === 404)) throw error; }
    journalStore.markConflictResolved(this.namespace, id);
    await this.sync();
  }

  history(journalId: string) { return api.history(this.requireToken(), journalId).then((r) => r.items); }

  async restore(versionId: string) {
    await api.restoreVersion(this.requireToken(), versionId, this.deviceId);
    await this.sync();
  }

  private requireToken() {
    if (!this.session) throw new api.ApiError(401, "Sign in required");
    return this.session.token;
  }
}

export const cloud = new CloudSync();
