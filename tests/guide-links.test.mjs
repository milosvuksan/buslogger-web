import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {guideAddress, guideTarget, lineLink, modelLink} from "../app/lib/guide-links.ts";

const catalog = name => JSON.parse(readFileSync(new URL("../public/network/" + name, import.meta.url), "utf8"));
const decode = hash => guideTarget(hash.split("/").slice(3).map(decodeURIComponent));

test("line links distinguish exact route IDs, directions and city", () => {
  const ns = catalog("stations.json").routes;
  const bg = catalog("belgrade/stations.json").routes;
  const nsA = ns.find(r => r.displayNumber === "4A");
  assert.equal(decode(lineLink("novi_sad",nsA,nsA.variantIds[0])).routeId,nsA.id);
  const lines = ["860S","860Š"].map(number => bg.find(r => r.displayNumber === number));
  const links = lines.flatMap(line => line.variantIds.map(direction => {
    const hash = lineLink("belgrade",line,direction);
    assert.deepEqual(decode(hash), {kind:"line",routeId:line.id,variantId:direction});
    return hash;
  }));
  assert.ok(links.length >= 3);
  assert.equal(new Set(links).size,links.length);
  assert.equal(decode(lineLink("belgrade",lines[0],"private-choice")).variantId,undefined);
});

test("fleet links round-trip names and operators and omit private or mutable fields", () => {
  const model = {name:"ČKD / 5% + #4",operatorId:"Ž / ГСП",mode:"bus",size:"Double",status:"historical",
    serviceNumber:"private-service",garageNumber:"private-number",source:"https://example.org"};
  const hash = modelLink("belgrade",model);
  assert.deepEqual(decode(hash),{kind:"model",mode:"bus",operatorId:model.operatorId,name:model.name});
  assert.notEqual(hash,modelLink("belgrade",{...model,operatorId:""}));
  assert.notEqual(hash,modelLink("novi_sad",model));
  assert.equal(hash,modelLink("belgrade",{...model,size:"Single",status:"documented"}));
  assert.equal(modelLink("belgrade",{...model,status:"preset"}),"");
  const address = guideAddress(new URL("https://example.com/app/?private-search#private-route"),hash);
  assert.equal(address,"https://example.com/app/" + hash);
  assert.doesNotMatch(address,/private|Double|historical|example.org/);
  assert.equal(guideTarget(["model","bus"]),undefined);
});

test("bundled public models have distinct share links within each city", () => {
  for (const city of ["novi_sad","belgrade"]) {
    const rows = catalog("fleet-" + city + ".json").models.filter(m => m.status !== "preset");
    const links = rows.map(model => modelLink(city,model));
    assert.ok(links.length);
    assert.equal(new Set(links).size,links.length);
  }
});
