import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { vehicleSuggestions, cachedFleet, refreshFleet, fleetVehicle, modelOptions, modelSize, validateFleet } from "../app/lib/fleet-catalog.ts";
const load = city => validateFleet(JSON.parse(readFileSync(new URL("../public/network/fleet-" + city + ".json",import.meta.url))),city);
const ns = load("novi_sad"), bg = load("belgrade");

test("published fleet and personal models are scoped, deduplicated and sized by model", () => {
  assert.equal(modelSize(ns,"bus","Solaris Urbino 18"), "Double");
  assert.equal(modelSize(ns,"bus","Solaris Urbino 12 electric"),"Single");
  assert.equal(modelSize(bg,"bus","Solaris Urbino 18","Other"), "");
  assert.deepEqual(modelOptions(bg,"bg_voz",["My train","MY TRAIN"]),["RVR 412/416","My train"]);
  assert.ok(!modelOptions(ns,"bus",[]).includes("My train"));
  assert.equal(fleetVehicle(bg,"bus","93006").vehicleId, "3006");
  assert.equal(fleetVehicle(bg,"electric_bus","П72002").model,"Yutong U12");
  assert.equal(fleetVehicle(bg,"bus","П72002").model,"Yutong U12");
  assert.equal(fleetVehicle(ns,"bus","93006"),undefined);
  const extra = {...bg.vehicles[0],operatorId:"Other"};
  const ambiguous = {...bg,vehicles:[...bg.vehicles,extra]};
  assert.equal(fleetVehicle(ambiguous,extra.mode,extra.vehicleId),undefined);
  assert.equal(fleetVehicle(ambiguous,extra.mode,extra.vehicleId,"Other"),extra);
});

test("invalid records, unsafe links and cross-network data never replace an offline catalog", async () => {
  const mem = new Map();
  globalThis.localStorage = {getItem:k=>mem.get(k), setItem:(k,v)=>mem.set(k,v)};
  const old = globalThis.fetch;
  const signal = new AbortController().signal;
  try {
    const updated = {...ns,version:"server",sizes:[...ns.sizes,"New size"]};
    globalThis.fetch = async()=>Response.json(updated);
    assert.deepEqual(await refreshFleet("novi_sad",signal),updated);
    for (const invalid of [bg, {...ns,models:[]}, {...ns,sizes:[]}, {...ns,models:[{...ns.models[0],source:"javascript:x"}]}]) {
      globalThis.fetch = async()=>Response.json(invalid);
      await assert.rejects(refreshFleet("novi_sad",signal));
      assert.deepEqual(cachedFleet("novi_sad"),updated);
      assert.equal(cachedFleet("belgrade"),null);
    }
  } finally {globalThis.fetch=old;}
});

test("model and size sources track independent overrides, saved blanks and catalog changes", () => {
  const record = fleetVehicle(bg,"bus","93006");
  const input = {catalog:bg,mode:"bus",operatorId:"GSP",record,history:{busModel:"",busSize:""},personal:["Local model"]};
  const match = vehicleSuggestions(input);
  assert.equal(match.busSize,"Double");
  assert.match(match.modelSource,/Fleet match.*3006/);
  const correction = vehicleSuggestions({...input,model:"Local model",size:"Single"});
  assert.equal(correction.modelSource,"Personal model");
  assert.equal(correction.sizeSource,"Manual choice");
  assert.equal(correction.automaticModel,record.model);
  const alone = vehicleSuggestions({...input,size:"Single"});
  assert.equal(alone.busModel,record.model);
  assert.equal(alone.busSize,"Single");
  const updated = {...bg,models:bg.models.map(m=>m.name===record.model ? {...m,size:"Single"}:m)};
  const frozen = vehicleSuggestions({...input,catalog:updated,size:"Double"});
  assert.equal(frozen.busSize,"Double");
  assert.equal(frozen.automaticSize,"Single");
  assert.equal(vehicleSuggestions({...input,catalog:updated}).busSize,"Single");
  const history = {busModel:"From journal",busSize:"Double"};
  assert.equal(vehicleSuggestions({...input,history}).modelSource,"Logbook");
  const entry = {busModel:"",busSize:""};
  const cleared = vehicleSuggestions({...input,entry,history,model:"",size:""});
  assert.equal(cleared.modelSource,"Saved entry");
  assert.equal(cleared.busModel,"");
  assert.equal(cleared.busSize,"");
  assert.equal(cleared.automaticModel,history.busModel);
  assert.equal(vehicleSuggestions({...input,mode:"bg_voz",record:undefined}).busModel,"RVR 412/416");
});
