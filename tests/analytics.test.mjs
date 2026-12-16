import assert from "node:assert/strict";
import test from "node:test";
import { buildDailyActivity, groupEntries, inDateRange, overviewActivity } from "../app/lib/analytics.ts";
import { DatabaseSync } from "node:sqlite";
import { community, profile } from "../pocketbase/pb_hooks/lib/findmybus_web.js";

test("a week of unclassified entries counts on the dashboard without inventing rides", () => {
  const logs = ["10", "11", "12", "15"].map((day, i) => ({
    dateOfSighting: "2026-12-" + day, lineNumber: i % 2 ? "4A" : "4a",
    entryKind: i % 2 ? "unknown" : undefined, timeOfSighting: "08:00", exitTime: "08:20",
  }));
  const {activity, total, lines, duration} = overviewActivity(logs, "2026-12-16");
  assert.deepEqual(activity.map(p => p.value), [1, 1, 1, 0, 0, 1, 0]);
  assert.equal(total, 4);
  assert.equal(lines[0].count, 4);
  assert.equal(duration, "—");
});

test("weekly time only counts confirmed rides, top lines span all dates and separate networks", () => {
  const log = {lineNumber: "4", dateOfSighting: "2026-12-10", timeOfSighting: "23:55", exitTime: "00:10", exitNextDay: true, entryKind: "ride"};
  const result = overviewActivity([
    log, {...log, entryKind: "sighting"}, {...log, entryKind: "unknown"},
    {...log, dateOfSighting: "2026-12-09"}, {...log, dateOfSighting: "2026-12-17"},
    {...log, dateOfSighting: "invalid"}, {...log, networkId: "belgrade", exitNextDay: false},
    {...log, lineNumber: "", exitTime: "", isOpen: true, dateOfSighting: "2026-12-16"},
  ], "2026-12-16");
  assert.equal(result.duration, "15m");
  assert.equal(result.total, 5);
  assert.deepEqual(result.lines.map(row => row.count), [4, 1]);
});

test("ride ranges agree with the daily chart across leap day", () => {
  const today = "2024-03-01";
  const entries = ["2024-02-23", "2024-02-24", "2024-02-29", today, "2024-03-02", "invalid"].map(dateOfSighting => ({ dateOfSighting }));
  const week = entries.filter(e => inDateRange(e, "D7", today));
  assert.deepEqual(week.map(e => e.dateOfSighting), ["2024-02-24", "2024-02-29", today]);
  assert.equal(week.length, buildDailyActivity(entries, 7, today).reduce((total, p) => total + p.value, 0));
  assert.ok(entries.every(e => inDateRange(e, "ALL", today)));
});

test("fleet cards and group ordering use boarding time, including midnight", () => {
  const ride = (garageNumber, timeOfSighting) => ({ garageNumber, dateOfSighting: "2026-11-02", timeOfSighting });
  const entries = [ride("2", "08:00:00"), ride("10", "00:00:00"), ride("10", "16:00:00")];
  for (const sort of ["NEWEST", "OLDEST"]) {
    const groups = groupEntries(entries, sort);
    assert.deepEqual(groups.map(g => g.garageNumber), ["10", "2"]);
    assert.deepEqual(groups[0].entries.map(e => e.timeOfSighting), ["16:00:00", "00:00:00"]);
  }
});

test("community keeps bus and line leaders outside the first 25 by ride count", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT DEFAULT '', bio TEXT DEFAULT '', is_public INTEGER DEFAULT 1, public_networks TEXT);
    CREATE TABLE journals(id TEXT PRIMARY KEY, owner TEXT, deleted_at TEXT DEFAULT '');
    CREATE TABLE entries(id INTEGER PRIMARY KEY, client_id TEXT DEFAULT '', owner TEXT, journal TEXT, date_of_sighting TEXT,
      garage_number TEXT, line_number TEXT, line_title TEXT DEFAULT '', bus_model TEXT DEFAULT '', bus_size TEXT DEFAULT '',
      network_id TEXT DEFAULT 'novi_sad', mode TEXT DEFAULT 'bus', vehicle_id TEXT DEFAULT '', operator_id TEXT DEFAULT '',
      deleted_at TEXT DEFAULT '', created TEXT DEFAULT '');
  `);
  globalThis.DynamicModel = class {};
  globalThis.arrayOf = () => [];
  const app = { db: () => ({ newQuery: sql => ({
    bind: params => ({ all: rows => rows.push(...db.prepare(sql.replaceAll("{:owner}",":owner").replaceAll("{:start}",":start")).all(params)) })
  }) }) };
  const add = db.prepare("INSERT INTO entries(owner,journal,date_of_sighting,garage_number,line_number) VALUES(?,?,?,?,?)");
  const today = new Date().toISOString().slice(0,10);
  for (let n = 0; n < 26; n++) {
    const id = String(n);
    db.prepare("INSERT INTO users(id,username) VALUES(?,?)").run(id,id);
    db.prepare("INSERT INTO journals(id,owner) VALUES(?,?)").run(id,id);
    for (let i = 0; i < (n === 25 ? 2 : 3); i++) {
      const label = n === 25 ? String(i) : "1";
      add.run(id,id,today,label,label);
    }
  }
  add.run("25","25","2099-01-01","","");
  add.run("25","0",today,"foreign","foreign");
  const data = community(app);
  assert.equal(data.periods.today.logs, 77);
  assert.equal(data.periods.all.logs, 78);
  const leader = data.leaderboards.today.find(row => row.username === "25");
  assert.equal(leader.uniqueBuses, 2);
  assert.equal(leader.uniqueLines, 2);
  assert.equal(data.daily.at(-1).value,77);
  assert.equal(data.feed.length,60);
  db.exec("UPDATE users SET is_public=0 WHERE id='25'; UPDATE journals SET deleted_at='deleted' WHERE id='1';");
  assert.equal(community(app).periods.all.logs,72);
  assert.equal(community(app,"25").items.length,0);
  add.run("0","0",new Date(Date.now()-86400000).toISOString().slice(0,10),"1092","7A");
  const member = profile(app,{id:"0",getString: () => "test"});
  assert.equal(member.totalLogs,4);
  assert.equal(member.currentStreak,2);
  assert.deepEqual(member.topModels,[{label:"Solaris",value:1}]);
  assert.equal(member.daily.at(-2).value,1);
  assert.equal(member.weekdayActivity.reduce((total,p) => total+p.value,0),4);
  db.close();
});
