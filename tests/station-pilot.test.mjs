import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { closestStations, exitAfter, stationDirections, stationChoices } from "../app/lib/transit.ts";

const asset = file => readFileSync(new URL("../public/network/" + file, import.meta.url), "utf8");
const ns = JSON.parse(asset("stations.json"));
const bg = JSON.parse(asset("belgrade/stations.json"));
const window = {};
runInNewContext(asset("picker.js"), { window });
const map = window.stationPicker;

test("line 4 prioritizes both directions, keeps opposite platforms distinct and never invents direction", () => {
  const { options, labels } = stationDirections(ns, "bus", "4");
  const matches = options.filter(o => o.matches);
  assert.equal(matches.length, 2);
  assert.match(matches[0].label, /^4A .*ŽELEZNIČKA STANICA$/);
  assert.match(matches[1].label, /^4B .*LIMAN 4$/);
  const all = stationChoices(ns, "", "", labels);
  assert.ok(all.slice(0, labels.size).every(row => labels.has(row.station.id)));
  assert.equal(all.length, ns.stations.length);
  for (const [code, id, direction] of [["0538b","6709",0], ["0509A","6712",1]]) {
    const [row] = stationChoices(ns, code, "", labels);
    assert.equal(row.selection.stationId, "nsmart:station:" + id);
    assert.equal(row.selection.stopCodeSnapshot, code.toUpperCase());
    assert.equal(row.selection.sequence, null);
    const variant = matches[direction].id;
    const [visit] = stationChoices(ns, code, variant);
    assert.equal(visit.selection.stationId, row.station.id);
    assert.equal(exitAfter(ns, variant, visit.selection), null);
  }
});

test("map and list promote later visits on the same Belgrade trip, retaining original sequences", () => {
  const {options} = stationDirections(bg, "bus", "95");
  const variant = bg.routeVariants.find(v => v.id === options[0].id);
  const line = { ...variant, mode:"bus", stops:variant.stops.map(v => ({station:{id:v.stationId}})) };
  const board = stationChoices(bg, "", variant.id)[3].selection;
  assert.equal(exitAfter(bg, variant.id, board), 3);
  assert.equal(map.exitAfter(line, board, bg.version), 3);
  const rows = stationChoices(bg, "", variant.id, undefined, 3);
  assert.deepEqual(rows.map(r => r.selection.sequence), [...variant.stops.slice(4), ...variant.stops.slice(0,4)].map(s => s.sequence));
  for (const change of [{catalogVersion:"old"},{routeVariantId:"another"},{stationId:"wrong"},{directionId:"wrong"},{sequence:-1}]) {
    assert.equal(exitAfter(bg, variant.id, {...board,...change}), null);
    assert.equal(map.exitAfter(line, {...board,...change}, bg.version), null);
  }
  assert.equal(map.exitAfter({...line,mode:"bg_voz"}, board, bg.version), null);
  assert.equal(map.exitAfter({...line,stops:[...line.stops,{station:{id:"belgrade:stop:local-1"}}]}, board, bg.version), null);
  const suffixes = stationDirections(bg, "bus", "860Š").options.filter(o => o.matches);
  assert.ok(suffixes.length && suffixes.every(o => o.label.startsWith("860Š ")));
  const local = stationChoices(bg, "", suffixes[0].id)[0].selection;
  assert.equal(exitAfter(bg, suffixes[0].id, local), null);
});

test("nearest stops are in distance order, filtered before limiting and keep distinct platforms", () => {
  const point = ns.stations.find(s => s.id === "nsmart:station:6709").coordinates;
  const nearby = line => closestStations(ns, "bus", line, point);
  const all = nearby("");
  assert.equal(all.length, 5);
  assert.equal(all[0].meters, 0);
  assert.ok(all.every((s, i) => i === 0 || s.meters >= all[i - 1].meters));
  assert.ok(all.some(s => !s.lines.some(n => n.startsWith("4"))));
  const four = nearby(" 4 ");
  assert.deepEqual(four.slice(0, 2).map(s => s.selection.stopCodeSnapshot), ["0538B", "0509A"]);
  assert.ok(four.every(s => s.selection.catalogVersion === ns.version && s.selection.sequence === null && !("coordinates" in s.selection)));
  for (const [line, pattern] of [["4b", /^4B$/], ["4", /^4[AB]$/], ["20", /^20[AB]$/], ["5N", /^5N[AB]$/]]) {
    const rows = nearby(line);
    assert.equal(rows.length, 5);
    assert.equal(new Set(rows.map(row => row.selection.stationId)).size, 5);
    assert.ok(rows.every(row => row.lines.length && row.lines.every(n => pattern.test(n))));
  }
  assert.deepEqual(nearby("99999"), []);
  const destination = ns.stations.find(s => s.id === "nsmart:station:6712").coordinates;
  assert.equal(closestStations(ns, "bus", "4", destination)[0].selection.stationId, "nsmart:station:6712");
});

test("closest stops respect Belgrade mode and exact line suffixes", () => {
  const origin = [20.45, 44.82];
  for (const mode of ["bus", "tram", "bg_voz"]) {
    const variants = new Set(bg.routes.filter(r => r.mode === mode).flatMap(r => r.variantIds));
    const ids = new Set(bg.routeVariants.filter(v => variants.has(v.id)).flatMap(v => v.stops.map(s => s.stationId)));
    const rows = closestStations(bg, mode, "", origin);
    assert.equal(rows.length, 5);
    assert.ok(rows.every(row => ids.has(row.selection.stationId)));
  }
  const rows = closestStations(bg, "bus", "860š", origin);
  assert.ok(rows.length && rows.every(row => row.lines.join() === "860Š"));
  assert.deepEqual(closestStations(bg, "tram", "860Š", origin), []);
});
