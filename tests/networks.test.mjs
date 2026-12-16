import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { journalStore, decodeJournalImport, mergeJournals, vehicleHistory } from "../app/lib/store.ts";
import { buildHomeStats, buildRidePeriods, groupEntries, modelOf } from "../app/lib/analytics.ts";
import { vehicleKey, lineKey, vehicleLabel, groupKey } from "../app/lib/identity.ts";
import { preferences, visibleJournals, mergeNetworkPreferences } from "../app/lib/networks.ts";
import { validateCatalog, refreshCatalog } from "../app/lib/transit.ts";

const memory = new Map();
globalThis.localStorage = { getItem:k => memory.get(k) ?? null, setItem:(k,v) => memory.set(k,v) };
const ns = {id:"ns", garageNumber:"1000", lineNumber:"5", lineTitle:"Novi Sad", busModel:"",busSize:"",entryKind:"ride",dateOfSighting:"2026-12-12"};
const bg = {...ns,id:"bg",networkId:"belgrade",mode:"bus",lineTitle:"Belgrade"};
const train = {...bg,id:"train",mode:"bg_voz",operatorId:"Srbijavoz",serviceNumber:"8101",garageNumber:"",lineNumber:"BG Voz Resnik–Ovča",timeOfSighting:"23:45:00",exitTime:"00:05:00",exitNextDay:true};
const collection = { id:"mixed",name:"Mixed",entries:[ns,bg,train] };

test("log details defaults, registration seed and subsequent account preferences", () => {
  assert.equal(preferences().logDetail,"recommended");
  assert.equal(preferences('{"logDetail":"unknown"}').logDetail,"recommended");
  const guest = JSON.stringify({enabled:["belgrade"],models:["My model"],logDetail:"minimum"});
  const account = mergeNetworkPreferences('{"logDetail":"detailed"}',guest);
  assert.equal(preferences(account).logDetail,"detailed");
  assert.deepEqual(preferences(account).enabled,["belgrade"]);
  assert.deepEqual(preferences(account).models,["My model"]);
  assert.equal(mergeNetworkPreferences(guest,account),guest);
  assert.equal(mergeNetworkPreferences("",guest),guest);
});

test("line-only logs stay separate and editable without inventing a vehicle", () => {
  const trips = [ns,{...ns,id:"other"},bg].map(e=>({...e,garageNumber:""}));
  const imported = decodeJournalImport(JSON.stringify({...collection,entries:trips}),[]);
  assert.equal(groupEntries(imported.entries,"NEWEST").length,3);
  assert.notEqual(groupKey(trips[0]),groupKey(trips[1]));
  assert.equal(vehicleLabel(trips[0]),"Line 5");
  assert.equal(vehicleLabel(trips[2]),"BG · Bus · Line 5");
  assert.equal(buildHomeStats(trips).totalLogs,3);
  assert.equal(buildHomeStats(trips).uniqueBuses,0);
  assert.equal(buildHomeStats(trips).uniqueLines,2);
  assert.equal(buildHomeStats(trips).repeatRatePercent,0);
  assert.equal(vehicleHistory(trips,"").lineNumber,"");
});

test("legacy defaults, hidden city preservation and mixed collection writes", () => {
  assert.deepEqual(preferences().enabled,["novi_sad"]);
  const account = "account:two";
  journalStore.replaceJournals(account,[collection],false);
  const original = journalStore.loadJournals(account);
  const filtered = visibleJournals(original,["belgrade"],"bus");
  assert.deepEqual(filtered[0].entries,[bg]);
  const edited = {...filtered[0].entries[0],busModel:"Higer"};
  journalStore.replaceJournals(account,original.map(j => ({...j,entries:j.entries.map(e => e.id === edited.id ? edited : e)})),true);
  assert.deepEqual(journalStore.pendingMutations(account).map(m=>m.operation),["upsert"]);
  assert.equal(journalStore.loadJournals(account)[0].entries.length,3);
  assert.throws(()=>journalStore.commitSyncPage(account,[],{fullResync:true,changes:[],results:[],cursor:1}),/network support/);
  assert.equal(journalStore.loadJournals(account)[0].entries.length,3);
  assert.throws(()=>journalStore.replaceJournals(account,[{...collection,networkId:"novi_sad"}],true),/collection/);
  const merged = mergeJournals([{id:"a",name:"A",networkId:"novi_sad",entries:[ns]},{id:"b",name:"B",networkId:"belgrade",entries:[bg]}],"a","b");
  assert.equal(merged[0].networkId,"");
  assert.equal(merged[0].entries.length,2);
});

test("numberless rail journeys contribute time and line totals but never inflate fleet counts", () => {
  const entries = collection.entries;
  assert.equal(groupEntries(entries,"NEWEST").length,3);
  assert.equal(groupEntries([train,{...train,id:"second"}],"NEWEST").length,2);
  const home = buildHomeStats(entries);
  assert.equal(home.uniqueBuses,2);
  assert.equal(home.uniqueLines,3);
  assert.equal(home.repeatRatePercent,0);
  const stats = buildRidePeriods(entries,"2026-12-13").periods[3];
  assert.equal(stats.rides,3);
  assert.equal(stats.seconds,1200);
  assert.equal(stats.buses.length,2);
  assert.equal(stats.lines.length,3);
  assert.equal(modelOf(ns),"Mercedes");
  assert.equal(modelOf(bg),"Unknown");
  assert.equal(vehicleHistory(entries,"1000").lineTitle,"Novi Sad");
  assert.equal(vehicleHistory(entries,"1000",bg).lineTitle,"Belgrade");
});

test("reviewed aliases, operator scopes and unmodified private fleet identifiers", () => {
  const bus = garageNumber => ({...bg,garageNumber});
  assert.equal(vehicleKey(bus("3006")),vehicleKey(bus("93006")));
  assert.notEqual(vehicleKey(bus("3006")),vehicleKey({...bus("3006"),operatorId:"Other"}));
  assert.notEqual(vehicleKey(bus("0012")),vehicleKey(bus("12")));
  assert.equal(modelOf(bus("П72002")),"Yutong U12");
  assert.notEqual(lineKey({...bg,lineNumber:"860S"}),lineKey({...bg,lineNumber:"860Š"}));
  const imported = decodeJournalImport(JSON.stringify({...collection,networkId:"belgrade",entries:[bus("П72002"),train]}),[]);
  assert.equal(imported.entries[0].garageNumber,"П72002");
  assert.equal(imported.entries[1].serviceNumber,"8101");
  assert.equal(imported.networkId,"belgrade");
  for (const input of [{...bg,garageNumber:"",lineNumber:" "}, {...bg,routeId:"jgsp:route:5"}, {...bg,boardingStation:{stationId:"nsmart:station:1",nameSnapshot:"Test"}}]) {
    assert.throws(()=>decodeJournalImport(JSON.stringify({...collection,entries:[input]}),[]));
  }
});

test("Belgrade catalog, directions and precise suffix matching remain usable offline", async () => {
  const read = f=>readFileSync(new URL("../public/network/"+f,import.meta.url),"utf8");
  const catalog = validateCatalog(JSON.parse(read("belgrade/stations.json")));
  assert.throws(() => validateCatalog({...catalog,networkId:"novi_sad"}), /different network/);
  assert.throws(() => validateCatalog({...catalog,routeVariants:[],routes:[]}), /Incomplete/);
  const window = {};
  runInNewContext(read("belgrade/catalog.js"),{window});
  runInNewContext(read("picker.js"),{window});
  assert.equal(catalog.version,window.busNetwork.version);
  const lines = window.busNetwork.lines.map(([id,number,,,,,,,mode])=>({id,number,mode}));
  for (const label of ["860S","860Š","610ea","BG Voz Resnik–Ovča"]) {
    const scoped = window.stationPicker.scope(lines,{networkId:"belgrade",lineNumber:label});
    assert.ok(scoped.variants.length);
    assert.ok(scoped.variants.every(v => v.number === label));
  }
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async()=>Response.json(catalog);
    await assert.rejects(refreshCatalog("novi_sad"),/different network/);
    assert.equal((await refreshCatalog("belgrade")).version,catalog.version);
  } finally { globalThis.fetch = original; }
});
