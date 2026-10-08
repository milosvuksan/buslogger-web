"use client";

import { FormEvent, useState } from "react";
import { sanitizeGarageNumber, todayIso } from "../lib/analytics";
import type { BusLogger } from "../lib/useBusLogger";
import type { JournalEntry } from "../lib/types";
import { Modal, toast } from "./ui";

type Props = {
  logger: BusLogger;
  journalId: string;
  entry?: JournalEntry;
  onClose: () => void;
  onDeleted?: () => void;
};

/** "Log ride" / "Edit ride" from JournalEntryDialogs.kt: garage number is all you need. */
export default function RideDialog({ logger, journalId: initialJournal, entry, onClose, onDeleted }: Props) {
  const [journalId, setJournalId] = useState(initialJournal);
  const [garageNumber, setGarage] = useState(entry?.garageNumber ?? "");
  const [lineNumber, setLine] = useState(entry?.lineNumber ?? "");
  const [lineTitle, setLineTitle] = useState(entry?.lineTitle ?? "");
  const [busModel, setModel] = useState(entry?.busModel ?? "");
  const [busSize, setSize] = useState(entry?.busSize ?? "");
  const [dateOfSighting, setDate] = useState(entry?.dateOfSighting ?? todayIso());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [autofilled, setAutofilled] = useState(false);
  const editing = entry !== undefined;

  function autofill(garage = garageNumber) {
    if (editing || autofilled || !garage) return;
    const existing = logger.findEntryByGarage(garage);
    if (!existing) return;
    if (!busModel) setModel(existing.busModel);
    if (!busSize) setSize(existing.busSize);
    setAutofilled(true);
  }

  function pickLine(value: string) {
    setLine(value);
    const match = logger.lineOptions.find((o) => o.number.toLowerCase() === value.trim().toLowerCase());
    if (match) setLineTitle(match.title);
  }

  function pickLineTitle(value: string) {
    setLineTitle(value);
    const match = logger.lineOptions.find((o) => o.title.toLowerCase() === value.trim().toLowerCase());
    if (match && !lineNumber) setLine(match.number);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!garageNumber) return;
    let model = busModel, size = busSize;
    if (!editing) {
      const existing = logger.findEntryByGarage(garageNumber);
      if (existing) { model ||= existing.busModel; size ||= existing.busSize; }
    }
    const value = { garageNumber, lineNumber: lineNumber.trim(), lineTitle: lineTitle.trim(), busModel: model.trim(), busSize: size, dateOfSighting: dateOfSighting || todayIso() };
    if (editing) { logger.updateEntry(journalId, { ...value, id: entry.id }); toast("Ride updated"); }
    else { logger.addEntry(journalId, value); toast(`Bus ${garageNumber} logged`); }
    onClose();
  }

  if (confirmDelete && entry) {
    return <Modal eyebrow="Ride" title="Delete ride" subtitle="Remove this ride from your log." onClose={() => setConfirmDelete(false)}
      footer={<><button type="button" className="button button-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button><button type="button" className="button button-danger" onClick={() => { logger.deleteEntry(entry.id); toast("Ride deleted"); onDeleted?.(); onClose(); }}>Delete</button></>}>
      <p className="muted">Bus {entry.garageNumber} on {entry.dateOfSighting}. {logger.session ? "The deletion syncs to your other devices." : "This cannot be undone."}</p>
    </Modal>;
  }

  return <Modal eyebrow="Ride" title={editing ? "Edit ride" : "Log ride"} subtitle={editing ? "Fix the bus details or the date of this ride." : "Garage number is all you need — model and size autofill from earlier rides."} onClose={onClose}
    footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="submit" form="ride-form" className="button button-primary" disabled={!garageNumber}>{editing ? "Save" : "Log ride"}</button></>}>
    <form id="ride-form" className="form-grid" onSubmit={submit}>
      {logger.journals.length > 1 && <label className="wide">Collection
        <select value={journalId} onChange={(e) => setJournalId(e.target.value)}>{logger.journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select>
      </label>}
      <label>Garage number *
        <input value={garageNumber} inputMode="numeric" autoComplete="off" required placeholder="e.g. 1247"
          onChange={(e) => { setGarage(sanitizeGarageNumber(e.target.value)); setAutofilled(false); }} onBlur={() => autofill()} />
      </label>
      <label>Date
        <input type="date" value={dateOfSighting} max="2100-12-31" onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>Line
        <input value={lineNumber} list="line-numbers" autoComplete="off" placeholder="e.g. 7A" onChange={(e) => pickLine(e.target.value)} />
      </label>
      <label>Size
        <select value={busSize} onChange={(e) => setSize(e.target.value)}><option value="">Not set</option><option>Single</option><option>Double</option></select>
      </label>
      <label className="wide">Line name
        <input value={lineTitle} list="line-titles" autoComplete="off" placeholder="Pick a line or type a name" onChange={(e) => pickLineTitle(e.target.value)} />
      </label>
      <label className="wide">Model
        <input value={busModel} list="bus-models" autoComplete="off" placeholder="e.g. Solaris" onChange={(e) => setModel(e.target.value)} />
      </label>
      <datalist id="line-numbers">{logger.lineOptions.map((o) => <option key={`${o.number}-${o.title}`} value={o.number}>{o.title}</option>)}</datalist>
      <datalist id="line-titles">{logger.lineOptions.map((o) => <option key={`${o.number}-${o.title}`} value={o.title}>{o.number}</option>)}</datalist>
      <datalist id="bus-models">{logger.busModels.map((m) => <option key={m} value={m} />)}</datalist>
      {editing && <button type="button" className="text-button danger wide" onClick={() => setConfirmDelete(true)}>Delete ride</button>}
    </form>
  </Modal>;
}
