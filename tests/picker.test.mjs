import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const window = {};
for (const file of ["catalog.js", "picker.js"]) {
  const src = readFileSync(new URL("../public/network/" + file, import.meta.url), "utf8");
  runInNewContext(src, { window });
}
const api = window.stationPicker;
const lines = Array.from(window.busNetwork.lines, ([id, number, , , , visits, groups, directionId]) => ({
  id, number, groups, directionId, stops: visits.map(([stationId], sequence) => ({ station: { id:stationId }, sequence }))
}));
const scope = (lineNumber, props = {}) => api.scope(lines, { lineNumber, ...props }, s => s.trim().toLowerCase());
const numbers = number => scope(number).variants.map(l => l.number).sort();

test("picker uses timetable groups, directions and ungrouped service numbers", () => {
  assert.deepEqual(numbers("4"), ["4A", "4B"]);
  assert.deepEqual(numbers("5"), ["5A", "5B"]);
  assert.deepEqual(numbers("5N"), ["5NA", "5NB"]);
  assert.deepEqual(numbers("7"), ["7A", "7B"]);
  assert.deepEqual(numbers("20A"), ["20A", "20B"]);
  assert.deepEqual(numbers("20"), ["20A", "20B"]);
  assert.equal(scope(" 4b ").initial.number, "4B");
  assert.equal(scope("4").initial, null);
  for (const line of lines) assert.equal(scope(line.number).initial.id, line.id);
});

test("restore the selected occurrence and reuse the other endpoint only for compatible lines", () => {
  const [a,b] = scope("4").variants;
  const preferred = { preferredVariantId:b.id };
  assert.equal(scope("4", preferred).initial, b);
  assert.equal(scope("4", { ...preferred, value:{ routeVariantId:a.id } }).initial, a);
  assert.equal(scope("5", preferred).initial, null);
  assert.equal(scope("4A", preferred).initial, a);
  assert.equal(scope("999", preferred).initial, null);
  assert.equal(scope("999").matched, false);
  assert.equal(scope("").variants.length, lines.length);
});

test("all variants combine the exact set of stations without inventing direction or order", () => {
  for (const key of ["1","4","7","10","71"]) {
    const { variants } = scope(key);
    const union = Array.from(api.stops(variants));
    const ids = new Set(variants.flatMap(line => line.stops.map(s => s.station.id)));
    assert.equal(union.length, ids.size);
    for (const visit of union) {
      assert.ok(ids.delete(visit.station.id));
      const result = api.selection(visit, null, "v1");
      assert.equal(result.routeVariantId,null);
      assert.equal(result.sequence,null);
    }
    assert.equal(ids.size,0);
  }
  const a = scope("4A").initial;
  const station = api.selection(a.stops[0], a, "v1");
  assert.equal(station.sequence,0);
  assert.equal(station.routeVariantId,a.id);
  assert.equal(station.catalogVersion,"v1");
});

test("auto zoom centers on device and keeps nearest in-scope stop visible, even with controls", () => {
  for (const [width,height] of [[300,260],[750,610]]) {
    for (const [dx,dy] of [[0,0],[-500,200],[1500,950]]) {
      const view = api.camera(width,height,[0,0],[dx,dy]);
      assert.deepEqual(Array.from(view.center),[0,0]);
      assert.ok(Math.abs(dx*view.scale) <= width/2-58+0.01);
      assert.ok(Math.abs(dy*view.scale) <= height/2-36+0.01);
    }
  }
  assert.equal(api.camera(390,300,[0,0],[2001,0]),null);
  assert.equal(api.camera(390,300,[0,0],null),null);
});
