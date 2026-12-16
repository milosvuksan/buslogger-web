"use client";

import { BelgradePresets, Collections, LogDetails, NetworkChoice, PersonalModels } from "./Networks";
import { NS,BG,cityName } from "../lib/identity";
import { FormEvent, useEffect, useState } from "react";
import { useFleet } from "../lib/useFleet";
import { loadPublicSettings, savePublicSettings } from "../lib/api";
import { cloud } from "../lib/cloud";
import { describeConflict } from "../lib/conflicts";
import { DEFAULT_LINES, DEFAULT_MODELS } from "../lib/defaults";
import type { LogDetail } from "../lib/networks";
import type { BusLogger } from "../lib/useBusLogger";
import type { JournalVersion, PublicSettings, SyncState } from "../lib/types";
import { Eyebrow, Icon, IconButton, Modal, Panel, Pill, PillRow, ScreenHeader, SectionLabel, Tag, toast } from "./ui";

export function statusLabel(state: SyncState, signedIn: boolean): string {
  if (!signedIn) return "Local only";
  switch (state.kind) {
    case "disabled": return "Local only";
    case "idle": return "Ready to sync";
    case "syncing": return "Syncing…";
    case "error": return state.message;
    case "synced": return `Last synced ${new Date(state.at).toLocaleString()}`;
  }
}

export function statusTone(state: SyncState, signedIn: boolean): string {
  if (!signedIn || state.kind === "disabled") return "muted";
  return state.kind === "synced" ? "success" : state.kind === "error" ? "danger" : state.kind === "syncing" ? "accent" : "primary";
}

/** SettingsScreen.kt + CloudSyncSettings.kt, plus the web's public-profile controls. */
export default function Settings({ logger, onOpenProfile }: { logger: BusLogger; onOpenProfile: (username: string) => void }) {
  const [dialog, setDialog] = useState<"line" | "model" | null>(null);
  const [registering, setRegistering] = useState(false);
  const [pendingDetail, setPendingDetail] = useState<LogDetail>();
  function saveDetail(logDetail: LogDetail) {
    if (pendingDetail) return;
    setPendingDetail(logDetail);
    void logger.saveNetworks({...logger.prefs,logDetail})
      .catch(e => toast(e.message)).finally(() => setPendingDetail(undefined));
  }
  const [published,setPublished] = useState<string[] | null>(null);
  const hiddenPublic = published?.filter(city => !logger.prefs.enabled.includes(city)) ?? [];
  const customLines = logger.lineOptions.filter((l) => !DEFAULT_LINES.some((d) => d.number === l.number && d.title === l.title));

  return <>
    <ScreenHeader title="Settings" />
    <div className="settings-grid">
      <div className="stack">
        <section id="account"><SectionLabel title="Cloud sync" /><CloudSyncPanel logger={logger} registering={registering} setRegistering={setRegistering}/></section>
        {logger.session?.record.verified && <section id="sharing" tabIndex={-1}><SectionLabel title="Public profile" /><PublicProfilePanel onPublished={setPublished} logger={logger} onOpenProfile={onOpenProfile} /></section>}
      </div>
      <div className="stack">
        {(!registering || logger.session) && <Panel>
          <LogDetails value={pendingDetail ?? logger.prefs.logDetail} onChange={saveDetail} />
        </Panel>}
        <NetworkChoice logger={logger}/>
        {logger.session?.record.verified && published && <div className="small">
          <p>{published.length ? "Public on Community · " + published.map(cityName).join(", ") : "Your profile is private."}</p>
          {hiddenPublic.length > 0 && <p className="notice warning">{hiddenPublic.map(cityName).join(", ")} is hidden here and still public on Community.</p>}
          <button className="text-button" type="button" onClick={() => {
            const target = document.getElementById("sharing");
            target?.focus({preventScroll:true});
            target?.scrollIntoView({block:"center"});
          }}>Review public sharing</button>
        </div>}
        <Collections logger={logger}/>
        {logger.prefs.enabled.includes(BG) && <BelgradePresets logger={logger}/>}
        {logger.journals.length > 0 && <section>
          <SectionLabel title="Default collection" />
          <p className="muted small">New rides go here unless you pick another collection.</p>
          <PillRow>{logger.journals.map((j) => <Pill key={j.id} label={j.name} count={j.entries.length} selected={j.id === logger.defaultJournalId} onClick={() => logger.setDefaultJournal(j.id).catch((e) => toast(e.message))} />)}</PillRow>
        </section>}
        {logger.prefs.enabled.includes(NS) && <><section>
          <SectionLabel title="Novi Sad · Custom lines" action="Add" onAction={() => setDialog("line")} />
          <Panel flush>{customLines.length ? customLines.map((line) => <div className="preset-row" key={`${line.number}-${line.title}`}>
            <Tag>{line.number}</Tag><span>{line.title}</span>
            <IconButton icon="trash" label={`Delete ${line.title}`} onClick={() => logger.saveLineOptions(logger.lineOptions.filter((o) => o.number !== line.number || o.title !== line.title)).catch((e) => toast(e.message))} />
          </div>) : <p className="empty-row">No custom lines — add one if a route is missing from the list.</p>}</Panel>
        </section>
        <section>
          <SectionLabel title="Novi Sad · Custom models" action="Add" onAction={() => setDialog("model")} />
          <Panel flush><PersonalModels city={NS} names={logger.busModels} defaults={DEFAULT_MODELS} save={logger.saveBusModels}/></Panel>
        </section></>}
      </div>
    </div>
    <footer className="about">
      <a className="project-mark" href="https://losmi.rs" target="_blank" rel="noreferrer"><span>a</span><strong><b>Lošmi</b> Project</strong><i /></a>
      <p className="muted small">BusLogger web · <a href="https://losmi.rs/projects/app/buslogger.html" target="_blank" rel="noreferrer">Get the app</a> · <a href="https://github.com/milosvuksan/buslogger-web" target="_blank" rel="noreferrer">GitHub</a></p>
      <p className="muted small">© 2026 Miloš Vuksan · Independent of JGSP Novi Sad, NSMART, GSP Beograd and Srbijavoz.</p>
      <p className="muted small">Belgrade routes and stops adapted for offline maps and search from the City of Belgrade Secretariat for Public Transport
        {" "}<a href="https://data.gov.rs/sr/datasets/gradski-javni-prevoz-u-beogradu-gtfs/">urban</a> and <a href="https://data.gov.rs/sr/datasets/prigradski-javni-prevoz-u-u-beogradu-gtfs/">suburban</a> GTFS, downloaded 13 December 2026. Rail geography © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>
    </footer>
    {dialog === "line" && <AddLineDialog logger={logger} onClose={() => setDialog(null)} />}
    {dialog === "model" && <AddModelDialog logger={logger} onClose={() => setDialog(null)} />}
  </>;
}

function CloudSyncPanel({ logger, registering, setRegistering }: { logger: BusLogger; registering: boolean; setRegistering: (value: boolean) => void }) {
  const session = logger.session;
  const [logDetail, setLogDetail] = useState(logger.prefs.logDetail);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok?: boolean } | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  async function run(action: () => Promise<unknown>, success?: string) {
    setBusy(true); setMessage(null);
    try { await action(); if (success) setMessage({ text: success, ok: true }); }
    catch (error) { setMessage({ text: error instanceof Error ? error.message : "Something went wrong" }); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (registering) {
      void run(async () => {
        await cloud.register(email, password, displayName, logDetail);
        setRegistering(false);
        if (logDetail !== logger.prefs.logDetail) {
          await logger.saveNetworks({...logger.prefs,logDetail}).catch(() => toast("Log details saved to your account only."));
        }
      }, "Account created. Check your email, verify it, then sign in.");
    } else {
      void run(() => cloud.signIn(email, password).catch((error) => { if (cloud.signedIn) return; throw error; }));
    }
  }

  const tone = statusTone(logger.syncState, !!session);
  return <Panel className="sync-panel">
    <div className="status-line"><i className={`dot ${tone}`} /><span className="mono">{statusLabel(logger.syncState, !!session)}</span>{session && logger.pendingCount > 0 && <Tag tone="muted">{logger.pendingCount} pending</Tag>}</div>
    {!session ? <form className="stack-sm" onSubmit={submit}>
      <p className="muted small">Optional. Sign in with the same account as the app to back up rides and keep them in sync across devices. Rides logged here before signing in are merged into the account.</p>
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {registering && <label>Display name<input autoComplete="name" maxLength={100} value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></label>}
      <label>Password<input type="password" autoComplete={registering ? "new-password" : "current-password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {registering && <LogDetails value={logDetail} onChange={setLogDetail} disabled={busy}/>}
      <div className="button-row">
        <button type="submit" className="button button-primary" disabled={busy || !email || password.length < 8}>{registering ? "Create account" : "Sign in"}</button>
        <button type="button" className="button button-ghost" disabled={busy} onClick={() => {
          setLogDetail(logger.prefs.logDetail);
          setRegistering(!registering);
          setMessage(null);
        }}>{registering ? "Use sign in" : "Create account"}</button>
      </div>
      <button type="button" className="text-button" disabled={busy} onClick={() => (email ? void run(() => cloud.requestPasswordReset(email), "Password reset email requested.") : setMessage({ text: "Enter your email first" }))}>Forgot password?</button>
    </form> : <div className="stack-sm">
      <strong className="mono">{session.record.email}</strong>
      {!session.record.verified && <div className="notice warning">
        <span>Verify your email before syncing. Open the link we sent, then come back here.</span>
        <div className="button-row">
          <button type="button" className="button button-ghost" disabled={busy} onClick={() => void run(() => cloud.requestVerification(), "Verification email requested.")}>Resend verification</button>
          <button type="button" className="button button-ghost" disabled={busy} onClick={() => void run(async () => { await cloud.refresh(); if (!cloud.getSnapshot().session?.record.verified) throw new Error("Not verified yet — check your inbox."); await cloud.sync(); }, "Email verified. Syncing…")}>I’ve verified</button>
        </div>
      </div>}
      <div className="button-row">
        <button type="button" className="button button-primary" disabled={busy || !session.record.verified} onClick={() => void run(() => cloud.sync())}><Icon name="sync" size={16} /> Sync now</button>
        <button type="button" className="button button-ghost danger" onClick={() => (logger.pendingCount > 0 ? setConfirmSignOut(true) : cloud.signOut())}>Sign out</button>
      </div>
      {session.record.verified && logger.journals.length > 0 && <div className="history-picker">
        <Icon name="history" size={16} /><span>Version history for</span>
        <select aria-label="Collection" value={historyFor ?? ""} onChange={(e) => setHistoryFor(e.target.value || null)}>
          <option value="">choose a collection…</option>{logger.journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select>
      </div>}
      <ConflictList logger={logger} busy={busy} run={run} />
    </div>}
    {busy && <div className="progress-indeterminate" role="status"><span className="sr-only">Loading…</span></div>}
    {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "form-success" : "form-error"}>{message.text}</p>}
    {historyFor && <HistoryDialog journalId={historyFor} name={logger.journals.find((j) => j.id === historyFor)?.name ?? ""} onClose={() => setHistoryFor(null)} />}
    {confirmSignOut && <Modal title="Sign out with unsynced changes?" subtitle={`${logger.pendingCount} change(s) on this browser have not reached the cloud yet and will be lost.`} onClose={() => setConfirmSignOut(false)}
      footer={<><button type="button" className="button button-ghost" onClick={() => { setConfirmSignOut(false); void run(() => cloud.sync()); }}>Sync first</button><button type="button" className="button button-danger" onClick={() => { setConfirmSignOut(false); cloud.signOut(); }}>Sign out anyway</button></>}>
      <p className="muted">Signing out removes this account’s rides from this browser. Your cloud data is not affected.</p>
    </Modal>}
  </Panel>;
}

function ConflictList({ logger, busy, run }: { logger: BusLogger; busy: boolean; run: (action: () => Promise<unknown>, success?: string) => Promise<void> }) {
  if (!logger.conflicts.length) return null;
  const views = logger.conflicts.map(describeConflict);
  const resolve = (id: string, choice: "local" | "cloud" | "delete") => run(() => cloud.resolveConflict(id, choice), "Conflict resolved.");
  return <div className="conflicts">
    <div className="conflicts-head"><Eyebrow tone="warning">Conflicts · {views.length}</Eyebrow>
      {views.length > 1 && <button type="button" className="text-button" disabled={busy} onClick={() => void run(async () => { for (const v of views) {
        if (logger.namespace !== cloud.namespace) return;
        await cloud.resolveConflict(v.id, "cloud");
      } }, "All conflicts resolved with the cloud version.")}>Keep cloud for all</button>}
    </div>
    <p className="muted small">These changes clashed with another device. Pick which version to keep.</p>
    {views.map((v) => <div className="conflict" key={v.id}>
      <strong className="mono">{v.title}</strong>
      <p>{v.detail}</p>
      <dl><dt>This device</dt><dd className="mono">{v.localSummary}</dd><dt>Cloud</dt><dd className="mono">{v.cloudSummary}</dd></dl>
      <div className="button-row">
        <button type="button" className="button button-ghost small" disabled={busy} onClick={() => void resolve(v.id, "local")}>{v.localDeleted ? "Delete it" : "Keep mine"}</button>
        <button type="button" className="button button-ghost small" disabled={busy} onClick={() => void resolve(v.id, "cloud")}>{v.cloudDeleted ? "Keep deleted" : v.localDeleted ? "Keep it" : "Keep cloud"}</button>
        {v.canDelete && !v.localDeleted && !v.cloudDeleted && <button type="button" className="button button-ghost small danger" disabled={busy} onClick={() => void resolve(v.id, "delete")}>Delete</button>}
      </div>
    </div>)}
  </div>;
}

function HistoryDialog({ journalId, name, onClose }: { journalId: string; name: string; onClose: () => void }) {
  const [versions, setVersions] = useState<JournalVersion[] | null>(null);
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState<string | null>(null);
  useEffect(() => { cloud.history(journalId).then(setVersions).catch((e) => setError(e instanceof Error ? e.message : "Could not load history")); }, [journalId]);
  return <Modal title="Version history" subtitle={`Cloud snapshots of “${name}”. Restoring replaces the collection on every device.`} onClose={onClose} wide>
    {error && <p role="alert" className="form-error">{error}</p>}
    {!versions && !error && <div className="progress-indeterminate" role="status"><span className="sr-only">Loading…</span></div>}
    {versions?.length === 0 && <p className="muted">No cloud versions yet.</p>}
    <div className="version-list">{versions?.map((v) => <div className="version-row" key={v.id}>
      <div><strong className="mono">v{v.version}</strong> <Tag tone={v.reason === "delete" ? "muted" : "primary"}>{v.reason}</Tag><small className="muted">{new Date(v.created.replace(" ", "T")).toLocaleString()} · {(v.snapshot?.entries ?? []).filter((e) => !(e as { deletedAt?: string }).deletedAt).length} rides</small></div>
      <button type="button" className="button button-ghost small" disabled={restoring !== null} onClick={() => { setRestoring(v.id); cloud.restore(v.id).then(() => { toast(`Restored version ${v.version}`); onClose(); }).catch((e) => { setError(e instanceof Error ? e.message : "Restore failed"); setRestoring(null); }); }}>{restoring === v.id ? "Restoring…" : "Restore"}</button>
    </div>)}</div>
  </Modal>;
}

function PublicProfilePanel({ logger, onOpenProfile, onPublished }: { onPublished: (cities: string[]) => void; logger: BusLogger; onOpenProfile: (username: string) => void }) {
  const token = logger.session?.token ?? "";
  const [value, setValue] = useState<PublicSettings | null>(null);
  const [status, setStatus] = useState<{ text: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt,retry] = useState(0);
  useEffect(() => {
    let active = true;
    loadPublicSettings(token).then(profile => {
      if (!active) return;
      if (!Array.isArray(profile.publicNetworks)) throw new Error("Update the server to use city sharing.");
      setValue(profile);
      onPublished(profile.isPublic ? profile.publicNetworks : []);
    }).catch(e => { if (active) setStatus({text:e.message,ok:false}); });
    return () => {active=false;};
  }, [token,attempt,onPublished]);
  if (!value && status) return <Panel>{status.text} <button className="text-button" onClick={() => {setStatus(null);retry(attempt+1);}}>Retry</button></Panel>;
  if (!value) return <Panel><div className="progress-indeterminate" role="status"><span className="sr-only">Loading…</span></div></Panel>;
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!value) return;
    setBusy(true); setStatus(null);
    try {
      if (value.isPublic && value.publicNetworks?.length === 0) throw new Error("Choose a city to share or turn off public statistics.");
      const saved = await savePublicSettings(token, {...value,publicNetworks:value.publicNetworks ?? [NS]});
      if (cloud.token !== token) return;
      setValue(saved);
      onPublished(saved.isPublic ? saved.publicNetworks ?? [NS] : []);
      cloud.updateRecord({ username: saved.username, display_name: saved.displayName, bio: saved.bio, is_public: saved.isPublic });
      setStatus({ text: saved.isPublic ? "Saved. Your stats are on the community page." : "Saved. Your profile is private.", ok: true });
    } catch (error) { setStatus({ text: error instanceof Error ? error.message : "Could not save" }); }
    finally { setBusy(false); }
  }
  return <Panel>
    <form className="stack-sm" onSubmit={save}>
      <p className="muted small">Choose whether your ride statistics appear on the community page and leaderboards. Your email, collection names and devices are never shown.</p>
      <label>Username<input value={value.username} pattern="[a-z0-9_\-]{3,30}" maxLength={30} placeholder="transitfan" onChange={(e) => setValue({ ...value, username: e.target.value.toLowerCase() })} /></label>
      <label>Display name<input value={value.displayName} maxLength={100} onChange={(e) => setValue({ ...value, displayName: e.target.value })} /></label>
      <label>Bio<textarea rows={3} maxLength={240} value={value.bio} placeholder="Tell other spotters what you ride…" onChange={(e) => setValue({ ...value, bio: e.target.value })} /></label>
      {value.isPublic && [NS,BG].map(n => {
        const list = value.publicNetworks ?? [NS];
        return <label className="toggle" key={n}><input type="checkbox" checked={list.includes(n)} onChange={e => setValue({...value,publicNetworks:e.target.checked ? [...list,n] : list.filter(c => c !== n)})}/>
          <span>Share {cityName(n)}<small>Include this city in public totals and recent logs</small></span></label>;
      })}
      <label className="toggle"><input type="checkbox" checked={value.isPublic} onChange={(e) => setValue({ ...value, isPublic: e.target.checked })} /><span>Public statistics<small className="muted">Show your stats, recent rides and leaderboard rank to everyone.</small></span></label>
      <div className="button-row">
        <button type="submit" className="button button-primary" disabled={busy}>Save profile</button>
        {value.isPublic && value.username && <button type="button" className="button button-ghost" onClick={() => onOpenProfile(value.username)}><Icon name="user" size={16} /> View public profile</button>}
      </div>
      {status && <p role={status.ok ? "status" : "alert"} className={status.ok ? "form-success" : "form-error"}>{status.text}</p>}
    </form>
  </Panel>;
}

function AddLineDialog({ logger, onClose }: { logger: BusLogger; onClose: () => void }) {
  const [number, setNumber] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    const n = number.trim(), t = title.trim();
    if (!n || !t) return setError("Both number and title are required");
    if (logger.lineOptions.some((o) => o.number.toLowerCase() === n.toLowerCase() && o.title.toLowerCase() === t.toLowerCase())) return setError("This line already exists");
    try { await logger.saveLineOptions([...logger.lineOptions, { number: n, title: t }]); } catch (e) { return setError(e instanceof Error ? e.message : "Could not save"); }
    toast("Line added");
    onClose();
  }
  return <Modal title="Add line" onClose={onClose} footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="submit" form="add-line" className="button button-primary">Add</button></>}>
    <form id="add-line" className="form-grid" onSubmit={submit}>
      <label>Line number<input value={number} onChange={(e) => setNumber(e.target.value)} /></label>
      <label className="wide">Line name<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      {error && <p role="alert" className="form-error wide">{error}</p>}
    </form>
  </Modal>;
}

function AddModelDialog({ logger, onClose }: { logger: BusLogger; onClose: () => void }) {
  const {catalog} = useFleet(NS);
  const [model, setModel] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    const m = model.trim();
    if (!m) return setError("Model name is required");
    if ([...logger.busModels,...catalog.models.map(m => m.name)].some((x) => x.toLowerCase() === m.toLowerCase())) return setError("This bus model already exists");
    try { await logger.saveBusModels([...logger.busModels, m]); } catch (e) { return setError(e instanceof Error ? e.message : "Could not save"); }
    toast("Bus model added");
    onClose();
  }
  return <Modal title="Add model" onClose={onClose} footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="submit" form="add-model" className="button button-primary">Add</button></>}>
    <form id="add-model" onSubmit={submit}><label>Model name<input maxLength={200} value={model} onChange={(e) => setModel(e.target.value)} /></label>{error && <p role="alert" className="form-error">{error}</p>}</form>
  </Modal>;
}
