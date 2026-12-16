"use client";

// Web versions of the app's Telemetry components (ui/components/Telemetry.kt).
import { ReactNode, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { logoForGarage, percent } from "../lib/analytics";
import type { JournalEntry, Point } from "../lib/types";
import { cityName, NS, vehicleLabel } from "../lib/identity";
import { modeLabel } from "../lib/fleet.js";

type IconName = "sun" | "moon" | "book" | "pin" | "clock" | "stop" | "arrow" | "right" | "live" | "eye" | "routes" | "overview" | "bus" | "stats" | "settings" | "community" | "plus" | "search" | "filter" | "sync" | "more" | "back" | "edit" | "trash" | "close" | "chevron" | "trophy" | "download" | "upload" | "merge" | "history" | "user" | "check";

const PATHS: Record<IconName, ReactNode> = {
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/></>,
  moon: <path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z"/>,
  pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  stop: <><circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1"/></>,
  arrow: <path d="M3 12h18m-7-7 7 7-7 7"/>,
  right: <path d="m9 6 6 6-6 6"/>,
  live: <><circle cx="12" cy="12" r="1.8"/><path d="M8 8a6 6 0 0 0 0 8m8 0a6 6 0 0 0 0-8M5 5a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14"/></>,
  eye: <><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
  book: <path d="M12 6Q10 3 2 4v15q8-1 10 2 2-3 10-2V4q-8-1-10 2v15"/>,
  routes: <><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15" /></>,
  overview: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  bus: <><rect x="4" y="3" width="16" height="15" rx="3" /><path d="M4 11h16M8 18v3M16 18v3" /><circle cx="8" cy="14.5" r=".8" fill="currentColor" /><circle cx="16" cy="14.5" r=".8" fill="currentColor" /></>,
  stats: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  community: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><circle cx="17.5" cy="9" r="2.5" /><path d="M16 14.2a5 5 0 0 1 6 4.8" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  filter: <path d="M4 5h16l-6 8v5l-4 2v-7z" />,
  sync: <><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4" /></>,
  more: <><circle cx="12" cy="5" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="19" r="1.4" fill="currentColor" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  edit: <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  trophy: <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4a3 3 0 0 0 4 4M16 6h4a3 3 0 0 1-4 4M12 13v4M8 21h8M9 17h6v4H9z" />,
  download: <path d="M12 4v11m0 0 4-4m-4 4-4-4M4 20h16" />,
  upload: <path d="M12 20V9m0 0 4 4m-4-4-4 4M4 4h16" />,
  merge: <path d="M6 4v5a6 6 0 0 0 6 6h6M14 11l4 4-4 4M6 20v-4" />,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /><path d="M12 7v5l3 2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  check: <path d="m5 12 5 5 9-10" />,
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}

export function ScreenHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return <header className="screen-header">
    <div className="screen-header-row"><div><h1 tabIndex={-1}>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{children && <div className="screen-header-actions">{children}</div>}</div>
    <div className="screen-header-line" />
  </header>;
}

export function Eyebrow({ children, tone = "eyebrow" }: { children: ReactNode; tone?: "eyebrow" | "muted" | "warning" | "accent" }) {
  return <span className={`eyebrow eyebrow-${tone}`}>{children}</span>;
}

export function SectionLabel({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <div className="section-label"><Eyebrow tone="muted">{title}</Eyebrow><i />{action && onAction && <button type="button" onClick={onAction}>{action} →</button>}</div>;
}

export function Panel({ children, highlighted, onClick, className = "", flush }: { children: ReactNode; highlighted?: boolean; onClick?: () => void; className?: string; flush?: boolean }) {
  const classes = `panel${highlighted ? " panel-highlighted" : ""}${flush ? " panel-flush" : ""}${onClick ? " panel-clickable" : ""} ${className}`;
  return onClick ? <button type="button" className={classes} onClick={onClick}>{children}</button> : <section className={classes}>{children}</section>;
}

export function MetricTile({ label, value, caption, accent, progress }: { label: string; value: ReactNode; caption?: string; accent?: boolean; progress?: number }) {
  return <div className="panel metric-tile">
    <Eyebrow tone="muted">{label}</Eyebrow>
    <strong className={`mono${accent ? " accent" : ""}`}>{value}</strong>
    {progress !== undefined && <ProgressTrack fraction={progress} />}
    {caption && <small>{caption}</small>}
  </div>;
}

export function ProgressTrack({ fraction, color }: { fraction: number; color?: string }) {
  return <div className="progress-track"><i style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%`, background: color }} /></div>;
}

/** `01  Line 7a  ███████░░  12 · 34%` */
export function ShareRow({ rank, label, value, total, max, color = "var(--primary)", onClick }: { rank: number; label: string; value: number; total: number; max: number; color?: string; onClick?: () => void }) {
  const content = <>
    <div className="share-row-top"><span className="mono rank">{String(rank).padStart(2, "0")}</span><span className="share-label">{label}</span><span className="mono share-value">{value}</span><span className="mono muted share-pct">{percent(value, total)}%</span></div>
    <div className="share-row-bar"><ProgressTrack fraction={max > 0 ? value / max : 0} color={`linear-gradient(90deg, ${color}, color-mix(in srgb, ${color} 55%, transparent))`} /></div>
  </>;
  return onClick ? <button type="button" className="share-row clickable" onClick={onClick}>{content}</button> : <div className="share-row">{content}</div>;
}

export function RankedRows({ points, total, color, labelPrefix = "" }: { points: Point[]; total: number; color?: string; labelPrefix?: string }) {
  const max = Math.max(0, ...points.map((p) => p.value));
  return <>{points.map((p, i) => <ShareRow key={p.label} rank={i + 1} label={labelPrefix + p.label} value={p.value} total={total} max={max} color={color} />)}</>;
}

/** Vertical bars with a dashed average line; the peak bar is highlighted. */
export function ColumnChart({ points, height = 120 }: { points: Point[]; height?: number }) {
  if (!points.length) return null;
  const max = Math.max(1, ...points.map((p) => p.value));
  const peak = points.findIndex((p) => p.value === max);
  const average = points.reduce((sum, p) => sum + p.value, 0) / points.length;
  return <div className="column-chart">
    <ol className="sr-only">
      {points.map((p,i) => <li key={p.label + i}>{p.label}, {p.value} {p.value === 1 ? "entry" : "entries"}{i === peak ? ", peak" : ""}</li>)}
    </ol>
    <div className="column-values" aria-hidden="true">{points.map((p, i) => <span key={p.label + i} className={`mono${i === peak ? " peak" : ""}`}>{p.value > 0 && (i === peak || points.length <= 12) ? p.value : ""}</span>)}</div>
    <div className="column-bars" aria-hidden="true" style={{ height }}>
      {points.map((p, i) => <div key={p.label + i} className="column-slot" title={`${p.label}: ${p.value}`}><i className={i === peak ? "peak" : ""} style={{ height: `${(p.value / max) * 100}%` }} /></div>)}
      <hr className="column-average" style={{ bottom: `${(average / max) * 100}%` }} />
    </div>
    <div className="column-labels" aria-hidden="true">{points.map((p, i) => <span key={p.label + i} className="mono">{p.label}</span>)}</div>
  </div>;
}

/** One keyboard stop for the whole chart. Touch and arrow keys reveal exact daily totals. */
export function ActivityStrip({ points, height = 44 }: { points: Point[]; height?: number }) {
  const [day, setDay] = useState<string>();
  if (!points.length) return null;
  const max = Math.max(1, ...points.map((p) => p.value));
  const found = points.findIndex((p) => p.label === day);
  const index = found < 0 ? points.length - 1 : found;
  const current = points[index];
  const value = current.value.toLocaleString() + (current.value === 1 ? " entry" : " entries");
  return <div className="daily-chart">
    <div className="activity-strip" style={{ height }}>
      {points.map((p, i) => <span key={p.label} aria-hidden="true" className={i === index ? "selected" : undefined}>
        <i className={p.value ? "" : "zero"} style={p.value ? { height: `max(4px, ${(p.value / max) * 100}%)` } : undefined} />
      </span>)}
      <input type="range" min={0} max={points.length - 1} value={index} aria-label="Daily entries"
        aria-valuetext={current.label + ", " + value} onChange={(event) => setDay(points[event.target.valueAsNumber].label)} />
    </div>
    <div className="strip-labels mono"><span>{points.length} days</span>
      <span>{index === points.length - 1 ? "Today" : current.label} · {value}</span>
    </div>
  </div>;
}

export type Segment = { label: string; value: number; color: string };

export function SegmentedBar({ segments }: { segments: Segment[] }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (!total) return null;
  const visible = segments.filter((s) => s.value > 0);
  return <div className="segmented">
    <div className="segmented-bar">{visible.map((s) => <i key={s.label} style={{ flexGrow: s.value, background: s.color }} />)}</div>
    <div className="segmented-legend">{visible.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}<b className="mono">{percent(s.value, total)}%</b></span>)}</div>
  </div>;
}

export function KeyValueRow({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return <div className="kv-row"><div><span>{label}</span>{note && <small>{note}</small>}</div><strong className="mono">{value}</strong></div>;
}

export function Tag({ children, tone = "primary" }: { children: ReactNode; tone?: "primary" | "accent" | "muted" }) {
  return <span className={`tag tag-${tone} mono`}>{children}</span>;
}

export function Pill({ label, selected, onClick, count }: { label: string; selected: boolean; onClick: () => void; count?: number }) {
  return <button type="button" className={`pill${selected ? " selected" : ""}`} onClick={onClick} aria-pressed={selected}><span>{label}</span>{count !== undefined && <b className="mono">{count}</b>}</button>;
}

/** Keyboard and assistive-tech activations continue at the first new result.
 * Only focus after React commits the page, even if Show more just vanished. */
export function useShowMore(limit: number, selector: string, expand: () => void) {
  const request = useRef<{ list:HTMLElement; index:number } | null>(null);
  useLayoutEffect(() => {
    const pending = request.current;
    if (!pending) return;
    request.current = null;
    const first = pending.list.querySelectorAll<HTMLElement>(selector)[pending.index];
    first?.focus();
  }, [limit, selector]);
  return (event: React.MouseEvent<HTMLButtonElement>) => {
    const list = event.currentTarget.parentElement;
    if (list && event.detail === 0) request.current = {list, index:limit};
    expand();
  };
}

export function PillRow({ children }: { children: ReactNode }) { return <div className="pill-row">{children}</div>; }

export function EmptyState({ icon, title, subtitle, action, onAction }: { icon: IconName; title: string; subtitle: string; action?: string; onAction?: () => void }) {
  return <div className="panel empty-state">
    <span className="empty-icon"><Icon name={icon} size={26} /></span>
    <h2>{title}</h2><p>{subtitle}</p>
    {action && onAction && <button type="button" className="button button-primary" onClick={onAction}>{action}</button>}
  </div>;
}

export function BusLogo({ garage, model, size = 40 }: { garage: string; model?: string; size?: number }) {
  const make = model?.split(/[ -]/)[0].toLowerCase();
  const brand = make && ["bmc","ikarbus","mercedes","solaris","volvo"].includes(make) ? make : "";
  const bg = garage.startsWith("BG ·");
  const src = bg && brand ? "/logos/" + brand + (brand === "solaris" ? ".jpg" : ".png") : logoForGarage(garage);
  if (bg && !brand) return <span className="bus-logo bg-mark" style={{width:size,height:size}} aria-hidden="true">BG</span>;
  // eslint-disable-next-line @next/next/no-img-element -- tiny static logos; next/image adds nothing here.
  return <span className="bus-logo" style={{ width: size, height: size }}><img src={src} alt="" /></span>;
}

export function unnumberedTitle(entry: JournalEntry) {
  if (entry.mode === "bg_voz") return entry.lineTitle || entry.lineNumber || "BG Voz";
  return entry.lineNumber ? "Line " + entry.lineNumber : entry.lineTitle || modeLabel(entry.mode || "bus");
}

export function RideRow({ entry, detail, trailing, journey, onClick }: { entry: JournalEntry; detail: string; trailing: ReactNode; journey?: string; onClick?: () => void }) {
  const garage = vehicleLabel(entry);
  const line = entry.lineNumber;
  const bg = garage.startsWith("BG ·");
  const parts = garage.split(" · ");
  const rail = bg && parts[1] === "BG Voz";
  const body = !entry.garageNumber.trim() ? <><span className="vehicle-info">
    <strong>{unnumberedTitle(entry)}</strong>
    <small>{[cityName(entry.networkId || NS), line && modeLabel(entry.mode || "bus"), entry.operatorId].filter(Boolean).join(" · ")}</small>
    {detail && detail !== "Unknown" && detail !== unnumberedTitle(entry) && <small className="muted">{detail}</small>}
  </span><span className="mono ride-trailing">{trailing}</span>{journey && <span className="ride-station-summary">{journey}</span>}</>
  : bg ? <><span className="vehicle-info">
    <strong>{parts.at(-1)} {line && !rail && <Tag>{line}</Tag>}</strong>
    <small>{rail ? line?.replace(/^BG Voz /,"") : parts.slice(0,-1).join(" · ")}</small>
    <small className="muted">{detail}</small>
  </span><span className="mono ride-trailing">{trailing}</span>{journey && <span className="ride-station-summary">{journey}</span>}</>
  : <><b className="mono ride-garage">{garage}</b>{line ? <Tag>{line}</Tag> : null}<span className="ride-detail">{detail}</span><span className="mono ride-trailing">{trailing}</span>{journey && <span className="ride-station-summary">{journey}</span>}</>;
  return onClick ? <button type="button" className={`ride-row clickable${journey ? " with-stations" : ""}`} onClick={onClick}>{body}</button> : <div className={`ride-row${journey ? " with-stations" : ""}`}>{body}</div>;
}

/** Accessible modal dialog with Escape-to-close and focus moved inside. */
export function Modal({ title, eyebrow, subtitle, onClose, children, wide, footer }: { title: string; eyebrow?: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const close = useEffectEvent(onClose);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    // Keep the original trigger across edit → delete → edit transitions.
    if (!opener.current && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
    // Modals can be rendered inside a panel, the main region or at app level.
    // Block background interaction without making our own ancestor inert.
    const inert: HTMLElement[] = [];
    for (let node: HTMLElement | null = dialog.parentElement; node && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement?.children ?? []) {
        if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert &&
          !sibling.matches(".toast-host,script,style,link")) {
          sibling.inert = true;
          inert.push(sibling);
        }
      }
    }
    const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      "button,input,select,textarea,a[href],summary,[tabindex]"
    )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
    const focusInside = () => {
      const target = controls().find(el => !el.matches(".modal-close")) ?? dialog;
      target.focus({preventScroll:true});
      const rect = target.getBoundingClientRect();
      const viewport = dialog.querySelector(".modal-scroll")?.getBoundingClientRect();
      if (viewport && !target.closest(".modal-footer") && (rect.top < viewport.top || rect.bottom > viewport.bottom)) {
        target.scrollIntoView({ block:"nearest" });
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || dialog.querySelector("dialog[open]")) return;
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab") return;
      const items = controls();
      const active = document.activeElement;
      if (!items.includes(active as HTMLElement) || active === (event.shiftKey ? items[0] : items.at(-1))) {
        event.preventDefault();
        ((event.shiftKey ? items.at(-1) : items[0]) ?? dialog).focus();
      }
    };
    // A conditional action may disappear during a save or form transition.
    const observer = new MutationObserver(() => {
      if (!dialog.contains(document.activeElement) && !dialog.inert) focusInside();
    });
    document.body.classList.add("modal-open");
    focusInside();
    observer.observe(dialog, {childList:true, subtree:true});
    document.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
      for (const sibling of inert) sibling.inert = false;
      document.body.classList.remove("modal-open");
      queueMicrotask(() => {
        if (document.querySelector('[aria-modal="true"]')) return;
        opener.current?.focus({preventScroll:true});
        if (document.activeElement === document.body) {
          document.querySelector<HTMLElement>("main h1")?.focus({preventScroll:true});
        }
      });
    };
  }, [title]);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={`modal${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={subtitle ? descriptionId : undefined} ref={ref} tabIndex={-1}>
      <div className="modal-scroll" key={title}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        <div className="modal-head">{eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}<h2 id={titleId}>{title}</h2>{subtitle && <p id={descriptionId}>{subtitle}</p>}</div>
        <div className="modal-body">{children}</div>
      </div>
      {footer && <div className="modal-footer">{footer}</div>}
    </div>
  </div>;
}

/** Small dropdown menu anchored to a trigger button. */
export function Menu({ label, icon = "more", items }: { label: string; icon?: IconName; items: { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; icon?: IconName }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const startAtEnd = useRef(false);
  const listId = useId();
  const options = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? []);
  useEffect(() => {
    if (!open) return;
    const choices = options();
    choices[startAtEnd.current ? choices.length - 1 : 0]?.focus();
    const outside = (event: Event) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  function dismiss() {
    setOpen(false);
    trigger.current?.focus();
  }
  function handleKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (open && (event.key === "Escape" || event.key === "Tab")) {
      if (event.key === "Escape") event.preventDefault();
      dismiss();
      return;
    }
    if (!(["ArrowDown", "ArrowUp"].includes(event.key) || open && ["Home", "End"].includes(event.key))) return;
    event.preventDefault();
    if (!open) {
      startAtEnd.current = event.key === "ArrowUp";
      setOpen(true);
      return;
    }
    const choices = options();
    const current = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 :
      (current + (event.key === "ArrowUp" ? -1 : 1) + choices.length) % choices.length;
    choices[next]?.focus();
  }
  return <div className="menu" ref={ref}>
    <button type="button" className="icon-square" ref={trigger} onKeyDown={handleKey} aria-label={label} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? listId : undefined} onClick={() => { startAtEnd.current = false; setOpen(!open); }}><Icon name={icon} /></button>
    {open && <div id={listId} className="menu-list" role="menu" aria-label={label}>{items.map((item) =>
      <button type="button" role="menuitem" tabIndex={-1} onKeyDown={handleKey} key={item.label} disabled={item.disabled} className={item.danger ? "danger" : ""}
        onClick={() => { dismiss(); item.onSelect(); }}>{item.icon && <Icon name={item.icon} size={16} />}{item.label}</button>)}</div>}
  </div>;
}

export function IconButton({ icon, label, onClick, filled, badge }: { icon: IconName; label: string; onClick: () => void; filled?: boolean; badge?: number }) {
  return <button type="button" className={`icon-square${filled ? " filled" : ""}`} aria-label={label} title={label} onClick={onClick}><Icon name={icon} />{badge ? <b className="badge">{badge}</b> : null}</button>;
}

type ToastAction = { label: string; onClick: () => void };
type Confirmation = { message: string; action?: ToastAction };
let toastListener: ((item: Confirmation) => void) | null = null;

export function toast(message: string, action?: ToastAction) { toastListener?.({message, action}); }

export function ToastHost() {
  const [item, setItem] = useState<Confirmation>();
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    toastListener = next => { setItem(next); setFocused(false); setHovering(false); };
    return () => { toastListener = null; };
  }, []);
  useEffect(() => {
    if (!item || hovering || focused) return;
    const timeout = setTimeout(() => setItem(undefined), item.action ? 12000 : 3200);
    return () => clearTimeout(timeout);
  }, [item, hovering, focused]);
  return <div className="toast-host" role="status" aria-live="polite">
    {item && <div className="toast" onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      {item.message}
      {item.action && <button type="button" onClick={() => { setItem(undefined); item.action?.onClick(); }}>{item.action.label}</button>}
    </div>}
  </div>;
}
