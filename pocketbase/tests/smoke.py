#!/usr/bin/env python3
"""PocketBase black-box smoke test for auth, security, sync, conflicts and history."""

import argparse
import json
import pathlib
import shutil
import sqlite3
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from contextlib import closing


ROOT = pathlib.Path(__file__).resolve().parents[1]
PORT = 18091
BASE = f"http://127.0.0.1:{PORT}"


def request(method, path, body=None, token=None, expected=200):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = token
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, data=data, headers=headers, method=method)) as response:
            status = response.status
            payload = response.read()
    except urllib.error.HTTPError as error:
        status = error.code
        payload = error.read()
    assert status == expected, f"{method} {path}: expected {expected}, got {status}: {payload.decode()}"
    return json.loads(payload) if payload else None


def sync(token, device, cursor, *mutations, snapshot=False):
    return request("POST", "/api/findmybus/sync", {
        "deviceId": device, "platform": "android", "cursor": cursor, "snapshot": snapshot, "mutations": list(mutations),
    }, token)


def entry(mutation_id, entry_id, base, operation="upsert", **fields):
    payload = {"id": entry_id, "journalId": "journal-2", "garageNumber": "1100", "dateOfSighting": "2026-10-01", **fields}
    return {"mutationId": mutation_id, "entityType": "entry", "entityId": entry_id, "operation": operation, "baseRevision": base, "payload": payload}


def check_deletion_conflicts(token):
    journal = {"mutationId": "d0", "entityType": "journal", "entityId": "journal-2", "operation": "upsert", "baseRevision": 0, "payload": {"name": "Rides"}}
    created = sync(token, "device-a", 0, journal, entry("d1", "ride-1", 0, lineNumber="7A"))
    assert created["results"][1]["revision"] == 1

    # Re-sending identical content from a stale revision is not a conflict.
    same = sync(token, "device-a", 0, entry("d2", "ride-1", 0, lineNumber="7A"))
    assert same["results"][0].get("skipped") == "unchanged", same["results"]

    # Another device edits the ride, then this device deletes its stale copy: a real conflict.
    sync(token, "device-b", 0, entry("d3", "ride-1", 1, lineNumber="7B"))
    retry = sync(token, "device-a", 0, entry("d1", "ride-1", 0, lineNumber="7A"))
    assert retry["results"] == [{"duplicate": True, "revision": 1}]
    clash = sync(token, "device-a", 0, entry("d4", "ride-1", 1, operation="delete", lineNumber="7A"))
    conflict_id = clash["results"][0]["conflict"]
    retry = sync(token, "device-a", clash["cursor"], entry("d4", "ride-1", 1, operation="delete", lineNumber="7A"))
    assert retry["results"] == [{"duplicate": True, "conflict": conflict_id}] and not retry["changes"]
    event = next(c for c in clash["changes"] if c["entityType"] == "conflict" and c["entityId"] == conflict_id)
    assert event["payload"]["localOperation"] == "delete" and event["payload"]["localPayload"]["deletedAt"]

    # "Keep mine" on a delete conflict deletes the ride instead of restoring it.
    cursor = clash["cursor"]
    request("POST", f"/api/findmybus/conflicts/{conflict_id}/resolve", {"choice": "local", "deviceId": "device-a"}, token)
    after = sync(token, "device-a", cursor)
    ride = [c for c in after["changes"] if c["entityType"] == "entry" and c["entityId"] == "ride-1"]
    assert ride and ride[-1]["action"] == "delete", after["changes"]
    resolved = [c for c in after["changes"] if c["entityType"] == "conflict" and c["entityId"] == conflict_id]
    assert resolved and resolved[-1]["payload"]["status"] == "resolved_local"

    # Resolving again (e.g. from a second device) succeeds instead of leaving it stuck.
    again = request("POST", f"/api/findmybus/conflicts/{conflict_id}/resolve", {"choice": "cloud", "deviceId": "device-b"}, token)
    assert again["alreadyResolved"] is True

    # Deleting something that is already deleted, or never reached the cloud, is accepted silently.
    stale_delete = sync(token, "device-b", 0, entry("d5", "ride-1", 2, operation="delete"))
    assert stale_delete["results"][0].get("skipped") == "already_deleted"
    missing = sync(token, "device-b", 0, entry("d6", "never-synced", 4, operation="delete"))
    assert missing["results"][0].get("skipped") == "missing"

    # Legacy conflicts (delete payload without deletedAt) can be closed with an explicit delete.
    sync(token, "device-a", 0, entry("d7", "ride-2", 0))
    sync(token, "device-b", 0, entry("d8", "ride-2", 1, lineNumber="3"))
    legacy = sync(token, "device-a", 0, entry("d9", "ride-2", 1, lineNumber="4"))
    request("POST", f"/api/findmybus/conflicts/{legacy['results'][0]['conflict']}/resolve", {"choice": "delete", "deviceId": "device-a"}, token)

    # A ride whose collection is missing recreates the collection instead of failing every sync.
    orphan = sync(token, "device-a", 0, {**entry("d10", "ride-3", 0), "payload": {"id": "ride-3", "journalId": "lost-journal", "garageNumber": "800"}})
    assert orphan["results"][0]["revision"] == 1

    state = sync(token, "web", 0, snapshot=True)
    assert state["fullResync"] is True
    rides = {c["entityId"]: c for c in state["changes"] if c["entityType"] == "entry"}
    assert rides["ride-1"]["action"] == "delete" and rides["ride-2"]["action"] == "delete" and rides["ride-3"]["action"] == "upsert"
    assert any(c["entityType"] == "journal" and c["entityId"] == "lost-journal" for c in state["changes"])
    assert not [c for c in state["changes"] if c["entityType"] == "conflict" and c["entityId"] in (conflict_id, legacy["results"][0]["conflict"])]

    # Restoring an older version brings the deleted ride back.
    versions = request("GET", "/api/findmybus/history/journal-2?perPage=100", token=token)["items"]
    with_ride = next(v for v in versions if any(e["id"] == "ride-1" and not e["deletedAt"] for e in v["snapshot"]["entries"]))
    request("POST", f"/api/findmybus/history/{with_ride['id']}/restore", {"deviceId": "device-a"}, token)
    restored = {c["entityId"]: c for c in sync(token, "web", 0, snapshot=True)["changes"] if c["entityType"] == "entry"}
    assert restored["ride-1"]["action"] == "upsert"

    # Settings with identical content from a stale revision are not a conflict either.
    settings = {"mutationId": "s1", "entityType": "settings", "entityId": "settings", "operation": "upsert", "baseRevision": 0,
                "payload": {"lineOptions": [{"number": "1", "title": "A"}], "busModels": ["Neobus"]}}
    sync(token, "device-a", 0, settings)
    again = sync(token, "device-b", 0, {**settings, "mutationId": "s2"})
    assert again["results"][0].get("skipped") == "unchanged", again


def check_ride_times(token):
    def timed(mid, base, **fields):
        mutation = entry(mid, "timed-ride", base, **fields)
        mutation["payload"]["journalId"] = "timed-journal"
        return mutation

    def current():
        changes = sync(token, "time-device", 0, snapshot=True)["changes"]
        return next(c["payload"] for c in changes if c["entityId"] == "timed-ride")

    # Older entries have unknown time. Time-only edits must round-trip in events and full snapshots.
    sync(token, "time-device", 0, timed("t0", 0))
    assert current()["timeOfSighting"] == ""
    response = sync(token, "time-device", 0, timed("t1", 1, timeOfSighting="08:15:32"))
    assert any(c["payload"].get("timeOfSighting") == "08:15:32" for c in response["changes"])
    assert current()["timeOfSighting"] == "08:15:32"
    versions = request("GET", "/api/findmybus/history/timed-journal", token=token)["items"]
    timed_version = versions[0]["id"]
    assert versions[0]["snapshot"]["entries"][0]["timeOfSighting"] == "08:15:32"

    # Missing field from an old client preserves the current time, including stale identical edits.
    same = sync(token, "time-device", 0, timed("t2", 0))
    assert same["results"][0].get("skipped") == "unchanged"
    sync(token, "time-device", 0, timed("t3", 2, busModel="Updated by old client"))
    assert current()["timeOfSighting"] == "08:15:32"
    sync(token, "time-device", 0, timed("t4", 3, timeOfSighting="09:30"))
    assert current()["timeOfSighting"] == "09:30:00"

    # A conflicting time-only change must offer an explicit resolution.
    conflict = sync(token, "other-time-device", 0, timed("t5", 3, timeOfSighting="10:00:01"))
    cid = conflict["results"][0]["conflict"]
    request("POST", f"/api/findmybus/conflicts/{cid}/resolve", {"choice": "local", "deviceId": "time-device"}, token)
    assert current()["timeOfSighting"] == "10:00:01"
    revision = current()["revision"]
    sync(token, "time-device", 0, timed("t6", revision, timeOfSighting=""))
    assert current()["timeOfSighting"] == ""

    invalid = timed("t7", current()["revision"], timeOfSighting="24:00:00")
    request("POST", "/api/findmybus/sync", {"deviceId": "time-device", "platform": "android", "mutations": [invalid]}, token, expected=400)
    assert current()["timeOfSighting"] == ""
    request("POST", f"/api/findmybus/history/{timed_version}/restore", {"deviceId": "time-device"}, token)
    assert current()["timeOfSighting"] == "08:15:32"


def check_exit_times(token):
    def ride(mid, base, **fields):
        mutation = entry(mid, "exit-ride", base, **fields)
        mutation["payload"]["journalId"] = "exit-journal"
        return mutation

    def current():
        changes = sync(token, "exit-device", 0, snapshot=True)["changes"]
        return next(c["payload"] for c in changes if c["entityId"] == "exit-ride")

    sync(token, "exit-device", 0, ride("x0", 0, timeOfSighting="23:55:02"))
    assert current()["exitTime"] == ""
    sync(token, "exit-device", 0, ride("x1", 1, timeOfSighting="23:55:02", exitTime="00:15"))
    assert current()["timeOfSighting"] == "23:55:02"
    assert current()["exitTime"] == "00:15:00"
    versions = request("GET", "/api/findmybus/history/exit-journal", token=token)["items"]
    complete_version = versions[0]["id"]
    assert versions[0]["snapshot"]["entries"][0]["exitTime"] == "00:15:00"
    old_version = next(v["id"] for v in versions if v["snapshot"].get("entries") and v["snapshot"]["entries"][0].get("exitTime") == "")

    # Single-time clients and queued pre-upgrade edits must not erase a completed exit time.
    same = sync(token, "exit-device", 0, ride("x2", 0, timeOfSighting="23:55:02"))
    assert same["results"][0].get("skipped") == "unchanged"
    sync(token, "exit-device", 0, ride("x3", 2, timeOfSighting="23:55:02", busModel="Old client edit"))
    assert current()["exitTime"] == "00:15:00"

    conflict = sync(token, "other-exit-device", 0, ride("x4", 2, timeOfSighting="23:55:02", exitTime="00:25:03"))
    cid = conflict["results"][0]["conflict"]
    request("POST", f"/api/findmybus/conflicts/{cid}/resolve", {"choice": "local", "deviceId": "exit-device"}, token)
    assert current()["exitTime"] == "00:25:03"

    # Clear boarding alone, then exit alone. Each endpoint is independent.
    sync(token, "exit-device", 0, ride("x5", current()["revision"], timeOfSighting=""))
    assert current()["exitTime"] == "00:25:03" and current()["timeOfSighting"] == ""
    sync(token, "exit-device", 0, ride("x6", current()["revision"], exitTime=""))
    assert current()["exitTime"] == ""
    invalid = ride("x7", current()["revision"], exitTime="12:60:00")
    request("POST", "/api/findmybus/sync", {"deviceId": "exit-device", "platform": "android", "mutations": [invalid]}, token, expected=400)
    request("POST", f"/api/findmybus/history/{complete_version}/restore", {"deviceId": "exit-device"}, token)
    assert current()["timeOfSighting"] == "23:55:02" and current()["exitTime"] == "00:15:00"
    request("POST", f"/api/findmybus/history/{old_version}/restore", {"deviceId": "exit-device"}, token)
    assert current()["timeOfSighting"] == "23:55:02" and current()["exitTime"] == ""



def check_station_endpoints(token, other_token, admin_token):
    def ride(mid, base, **fields):
        mutation = entry(mid, "station-ride", base, **fields)
        mutation["payload"]["journalId"] = "station-journal"
        return mutation

    def current():
        return next(c["payload"] for c in sync(token, "station-device", 0, snapshot=True)["changes"] if c["entityId"] == "station-ride")

    board = {"stationId": "nsmart:station:6532", "nameSnapshot": "Železnička stanica", "catalogVersion": "saved-v1", "routeVariantId": "jgsp:variant:232", "sequence": 0}
    end = {**board, "sequence": 8}  # Repeated station, later occurrence; null direction is legitimate.
    sync(token, "station-device", 0, ride("station-0", 0, timeOfSighting="23:55", exitTime="00:15"))
    assert current()["boardingStation"] is None and current()["exitStation"] is None
    assert sync(token, "station-device", 0, snapshot=True)["supportsStationSelections"] is True
    old_version = request("GET", "/api/findmybus/history/station-journal", token=token)["items"][0]
    # Simulate a true pre-feature version with neither field present.
    legacy_snapshot = old_version["snapshot"]
    for item in legacy_snapshot["entries"]:
        item.pop("boardingStation", None)
        item.pop("exitStation", None)
    request("PATCH", f"/api/collections/journal_versions/records/{old_version['id']}", {"snapshot": legacy_snapshot}, admin_token)
    saved = sync(token, "station-device", 0, ride("station-1", 1, boardingStation=board, exitNextDay=True))
    assert any(c["payload"].get("boardingStation", {}).get("stationId") == board["stationId"] for c in saved["changes"] if c["payload"].get("boardingStation"))
    assert current()["exitStation"] is None
    sync(token, "station-device", 0, ride("station-2", 2, exitStation=end))
    assert current()["boardingStation"]["stationId"] == board["stationId"]
    assert current()["exitStation"]["sequence"] == 8
    assert current()["boardingStation"]["directionId"] is None
    complete_version = request("GET", "/api/findmybus/history/station-journal", token=token)["items"][0]["id"]

    # Queued pre-upgrade/older clients omit station fields: no false conflict or data loss.
    same = sync(token, "station-device", 0, ride("station-3", 0))
    assert same["results"][0].get("skipped") == "unchanged"
    sync(token, "station-device", 0, ride("station-4", 3, busModel="Older client"))
    assert current()["boardingStation"]["stationId"] == board["stationId"]
    assert current()["exitStation"]["sequence"] == 8
    assert current()["timeOfSighting"] == "23:55:00" and current()["exitTime"] == "00:15:00"

    # A real endpoint-only edit conflicts; resolving applies the selected snapshot.
    changed = {**end, "sequence": 9, "nameSnapshot": "Renamed snapshot"}
    clash = sync(token, "second-device", 0, ride("station-5", 3, busModel="Older client", exitStation=changed))
    cid = clash["results"][0]["conflict"]
    request("POST", f"/api/findmybus/conflicts/{cid}/resolve", {"choice": "local", "deviceId": "station-device"}, other_token, expected=404)
    request("POST", f"/api/findmybus/conflicts/{cid}/resolve", {"choice": "local", "deviceId": "station-device"}, token)
    assert current()["exitStation"]["sequence"] == 9
    # Resolving an old client's omitted fields preserves the latest cloud endpoints, too.
    old_clash = sync(token, "old-device", 0, ride("station-old-clash", 4, busModel="Queued legacy change"))
    old_cid = old_clash["results"][0]["conflict"]
    moved = {**board, "stationId": "historic:different", "nameSnapshot": "Intervening station"}
    sync(token, "station-device", 0, ride("station-intervening", current()["revision"], boardingStation=moved))
    request("POST", f"/api/findmybus/conflicts/{old_cid}/resolve", {"choice": "local", "deviceId": "old-device"}, token)
    assert current()["boardingStation"]["stationId"] == moved["stationId"]
    assert current()["exitStation"]["sequence"] == 9
    sync(token, "station-device", 0, ride("station-6", current()["revision"], boardingStation=None))
    assert current()["boardingStation"] is None and current()["exitStation"]["sequence"] == 9
    sync(token, "station-device", 0, ride("station-7", current()["revision"], exitStation=None))
    assert current()["exitStation"] is None
    # Unknown/historic station identity remains usable without an active catalog.
    unscoped = {"stationId": "historic:removed", "nameSnapshot": "Historical stop", "catalogVersion": "old"}
    sync(token, "station-device", 0, ride("station-8", current()["revision"], boardingStation=unscoped))
    same = sync(token, "station-device", 0, ride("station-9", 0, boardingStation={**unscoped, "catalogVersion": "new"}))
    assert same["results"][0].get("skipped") == "unchanged"
    for i, invalid in enumerate([{}, {**board, "stationId": " "}, {**board, "nameSnapshot": "x" * 301}, {**board, "sequence": -1}, {**board, "sequence": 1.5}, {**board, "catalogVersion": None}, {**board, "routeVariantId": None}, {**board, "sequence": None}, "free text"]):
        mutation = ride(f"invalid-s{i}", current()["revision"], boardingStation=invalid)
        request("POST", "/api/findmybus/sync", {"deviceId": "station-device", "platform": "web", "mutations": [mutation]}, token, expected=400)
        assert current()["boardingStation"]["stationId"] == unscoped["stationId"]

    request("POST", f"/api/findmybus/history/{complete_version}/restore", {"deviceId": "station-device"}, token)
    assert current()["boardingStation"]["stationId"] == board["stationId"] and current()["exitStation"]["sequence"] == 8
    assert current()["exitNextDay"] is True
    assert not any(c["entityId"] == "station-ride" for c in sync(other_token, "other-device", 0, snapshot=True)["changes"])
    # Public responses use a field allowlist even for a public account with private endpoints.
    request("PATCH", "/api/findmybus/public/profile", {"username": "stationtester", "isPublic": True}, token)
    for path in ["/api/findmybus/public/profiles", "/api/findmybus/public/profiles/stationtester"]:
        public = request("GET", path)
        encoded = json.dumps(public)
        assert "boardingStation" not in encoded and "exitStation" not in encoded
        assert "timeOfSighting" not in encoded and "entryKind" not in encoded and "exitTime" not in encoded
        assert "exitNextDay" not in encoded and "exit_next_day" not in encoded
        assert "supportsExitNextDay" not in encoded
        assert "isOpen" not in encoded and "is_open" not in encoded
        assert board["stationId"] not in encoded and "nameSnapshot" not in encoded
    request("POST", f"/api/findmybus/history/{old_version['id']}/restore", {"deviceId": "station-device"}, token)
    assert current()["boardingStation"] is None and current()["exitStation"] is None


def check_entry_kind(token, admin_token):
    def change(mid, base, **fields):
        return entry(mid, "kind-entry", base, journalId="kinds", **fields)

    def current():
        state = sync(token, "new-web", 0, snapshot=True)
        assert state["supportsEntryKind"]
        return next(c["payload"] for c in state["changes"] if c["entityId"] == "kind-entry")

    def version():
        return request("GET", "/api/findmybus/history/kinds", token=token)["items"][0]

    old = sync(token, "old", 0, change("kind1", 0))
    assert old["supportsEntryKind"] and current()["entryKind"] == "unknown"
    legacy = version()
    legacy["snapshot"]["entries"][0].pop("entryKind")
    request("PATCH", "/api/collections/journal_versions/records/" + legacy["id"],
            {"snapshot": legacy["snapshot"]}, admin_token)
    result = sync(token, "new", old["cursor"], change("kind2", 1, entryKind="sighting"))
    assert result["changes"][0]["payload"]["entryKind"] == "sighting"
    sighting = version()
    assert sighting["snapshot"]["entries"][0]["entryKind"] == "sighting"
    skipped = sync(token, "old", result["cursor"], change("kind3", 1))
    assert skipped["results"][0]["skipped"] == "unchanged"
    sync(token, "old", 0, change("kind4", 2, busModel="Legacy"))
    assert current()["entryKind"] == "sighting"
    clash = sync(token, "new", 0, change("kind5", 2, busModel="Legacy", entryKind="ride"))
    cid = clash["results"][0]["conflict"]
    conflict = next(c["payload"] for c in clash["changes"] if c["entityId"] == cid)
    assert conflict["localPayload"]["entryKind"] == "ride" and conflict["cloudPayload"]["entryKind"] == "sighting"
    request("POST", f"/api/findmybus/conflicts/{cid}/resolve", {"choice": "local", "deviceId": "new"}, token)
    assert current()["entryKind"] == "ride"
    for invalid in (None, "", "bus", 1, ["ride"]):
        request("POST", "/api/findmybus/sync", {"deviceId": "new", "platform": "android",
                "mutations": [change("invalid-kind", current()["revision"], entryKind=invalid)]}, token, expected=400)
    assert current()["entryKind"] == "ride"
    sync(token, "new", 0, change("kind6", current()["revision"], entryKind="unknown"))
    assert current()["entryKind"] == "unknown"
    for saved, expected in [(sighting, "sighting"), (legacy, "unknown")]:
        request("POST", "/api/findmybus/history/" + saved["id"] + "/restore", {"deviceId": "new"}, token)
        assert current()["entryKind"] == expected


def check_exit_next_day(token, admin_token):
    def change(mid, base, **fields):
        return entry(mid, "night-entry", base, journalId="overnights", **fields)

    def current():
        state = sync(token, "night", 0, snapshot=True)
        assert state["supportsExitNextDay"]
        return next(c["payload"] for c in state["changes"] if c["entityId"] == "night-entry")

    def version():
        return request("GET", "/api/findmybus/history/overnights", token=token)["items"][0]

    old = sync(token, "old", 0, change("night1", 0, timeOfSighting="23:50", exitTime="00:25", entryKind="ride"))
    assert old["supportsExitNextDay"] and current()["exitNextDay"] is False
    legacy = version()
    legacy["snapshot"]["entries"][0].pop("exitNextDay")
    request("PATCH", "/api/collections/journal_versions/records/" + legacy["id"],
            {"snapshot": legacy["snapshot"]}, admin_token)
    saved = sync(token, "night", old["cursor"], change("night2", 1, exitNextDay=True))
    assert saved["changes"][0]["payload"]["exitNextDay"] is True
    confirmed = version()
    assert confirmed["snapshot"]["entries"][0]["exitNextDay"] is True
    # Older clients can omit both clocks and the confirmation during unrelated edits.
    assert sync(token, "old", saved["cursor"], change("night3", 1))["results"][0]["skipped"] == "unchanged"
    sync(token, "old", 0, change("night4", 2, busModel="Updated"))
    row = current()
    assert row["exitNextDay"] is True and row["timeOfSighting"] == "23:50:00" and row["exitTime"] == "00:25:00"
    clash = sync(token, "night", saved["cursor"], change("night5", 2, busModel="Updated", exitNextDay=False))
    cid = clash["results"][0]["conflict"]
    conflict = next(c["payload"] for c in clash["changes"] if c["entityId"] == cid)
    assert conflict["localPayload"]["exitNextDay"] is False and conflict["cloudPayload"]["exitNextDay"] is True
    request("POST", f"/api/findmybus/conflicts/{cid}/resolve", {"choice": "local", "deviceId": "night"}, token)
    assert current()["exitNextDay"] is False
    for invalid in (None, "false", "true", 0, 1, [], {}):
        request("POST", "/api/findmybus/sync", {"deviceId": "night", "platform": "android",
                "mutations": [change("invalid-night", current()["revision"], exitNextDay=invalid)]}, token, expected=400)
    for snapshot, expected in [(confirmed, True), (legacy, False)]:
        request("POST", "/api/findmybus/history/" + snapshot["id"] + "/restore", {"deviceId": "night"}, token)
        assert current()["exitNextDay"] is expected


def check_open_logs(token):
    def change(mid, base, **fields):
        return entry(mid, "open-ride", base, journalId="in-progress", **fields)

    def current():
        state = sync(token, "open", 0, snapshot=True)
        assert state["supportsOpenLogs"]
        return next(c["payload"] for c in state["changes"] if c["entityId"] == "open-ride")

    started = sync(token, "open", 0, change("start", 0, timeOfSighting="23:55", entryKind="ride", isOpen=True))
    assert started["supportsOpenLogs"] and current()["isOpen"] is True
    saved = request("GET", "/api/findmybus/history/in-progress", token=token)["items"][0]
    sync(token, "legacy", 0, change("legacy-edit", 1, busModel="Legacy"))
    assert current()["isOpen"] is True
    for invalid in ({"isOpen": "true"}, {"isOpen": True, "entryKind": "sighting"},
                    {"isOpen": True, "exitTime": "00:10"}, {"isOpen": True, "timeOfSighting": ""}):
        request("POST", "/api/findmybus/sync", {"deviceId": "open", "platform": "android",
                "mutations": [change("bad-open", 2, **invalid)]}, token, expected=400)
    sync(token, "open", 0, change("finish", 2, exitTime="00:10", exitNextDay=True, isOpen=False))
    assert current()["isOpen"] is False and current()["exitTime"] == "00:10:00"
    request("POST", "/api/findmybus/history/" + saved["id"] + "/restore", {"deviceId": "open"}, token)
    assert current()["isOpen"] is True and not current()["exitTime"]
    sync(token, "legacy", 0, change("legacy-end", current()["revision"], exitTime="23:59"))
    assert current()["isOpen"] is False


def check_event_retention(token, admin_token):
    # Simulate an account where a journal's creation event expired a year ago.
    journal = {"mutationId": "create-original", "entityType": "journal", "entityId": "original",
               "operation": "upsert", "payload": {"name": "Original journal"}}
    created = sync(token, "existing", 0, journal)
    assert created["cursor"] == 1
    events = request("GET", "/api/collections/sync_events/records", token=token)["items"]
    assert len(events) == 1
    request("DELETE", f"/api/collections/sync_events/records/{events[0]['id']}", token=admin_token, expected=204)
    fresh = sync(token, "new", 0)
    assert fresh["fullResync"] and fresh["cursor"] == 1
    assert [c["entityId"] for c in fresh["changes"]] == ["original"]

    # Partial retention also needs the parent journal, even if a recent ride event remains.
    recent = sync(token, "existing", 1, entry("recent", "recent-ride", 0, journalId="original"))
    assert not recent["fullResync"] and recent["cursor"] == 2
    for cursor in (0, 50):
        state = sync(token, "new", cursor)
        assert state["fullResync"] and state["cursor"] == 2
        assert {c["entityId"] for c in state["changes"]} == {"original", "recent-ride"}


def check_networks(token, user_id):
    profile = "/api/findmybus/public/profile"
    profiles = profile + "s"
    member = profiles + "/stationtester"
    ns_count = request("GET", profiles)["periods"]["all"]["logs"]
    assert ns_count and request("GET", profile, token=token)["publicNetworks"] == ["novi_sad"]
    network = {"deviceId": "cities", "supportsNetworks": True, "platform": "web"}

    def push(*mutations, expected=200):
        return request("POST", "/api/findmybus/sync", {**network, "snapshot": True, "mutations": list(mutations)}, token, expected)

    def by_id(result, key):
        return next(c["payload"] for c in result["changes"] if c["entityId"] == key)

    before = push()
    assert before["supportsNetworks"] and by_id(before, "station-ride")["networkId"] == "novi_sad"
    journal = {"mutationId": "city-j", "entityType": "journal", "entityId": "city", "operation": "upsert",
               "payload": {"name": "Private city journal", "networkId": "belgrade"}}
    preferences = json.dumps({"enabled": ["novi_sad", "belgrade"], "preferredMode": "tram", "defaultNetwork": "belgrade",
                              "lines": [{"number": "7L", "title": "Centar"}], "models": ["CAF"], "defaults": {"belgrade": "city"}})
    settings = {"mutationId": "city-p", "entityType": "settings", "entityId": "settings", "operation": "upsert",
                "baseRevision": next(c["revision"] for c in before["changes"] if c["entityType"] == "settings"),
                "payload": {"networkPreferences": preferences, "lineOptions": [], "busModels": []}}
    details = dict(networkId="belgrade", mode="tram", garageNumber="81506", lineNumber="7L", operatorId="GSP",
                   vehicleId="1506", routeId="belgrade:route:7L", journalId="city", entryKind="ride",
                   boardingStation={"stationId": "belgrade:stop:1", "nameSnapshot": "Private platform"})
    tram = entry("city-t", "tram", 0, **details)
    rail = entry("city-r", "rail", 0, networkId="belgrade", mode="bg_voz", garageNumber="", serviceNumber="secret-service", journalId="city")
    saved = push(journal, settings, tram, rail)
    assert by_id(saved, "city")["networkId"] == "belgrade"
    assert by_id(saved, "rail")["garageNumber"] == "" and by_id(saved, "rail")["serviceNumber"] == "secret-service"
    assert next(c["payload"] for c in saved["changes"] if c["entityType"] == "settings")["networkPreferences"] == preferences
    assert by_id(saved, "tram")["routeId"] == "belgrade:route:7L"
    reordered = {**settings["payload"], "networkPreferences": json.dumps(json.loads(preferences), sort_keys=True)}
    same = push({**settings, "mutationId": "settings-from-ios", "payload": reordered})
    assert same["results"][0].get("skipped") == "unchanged"
    request("POST", "/api/findmybus/sync", {"deviceId": "legacy", "mutations": [entry("old-write", "tram", 1)]}, token, 400)
    for fields in ({"networkId": "bogus"}, {"mode": "plane"}, {"boardingStation": {"stationId": "nsmart:station:1", "nameSnapshot": "Wrong city"}},
                   {"networkId": "novi_sad", "mode": "bus", "routeId": "", "boardingStation": None}):
        push(entry("invalid-city", "wrong", 0, **{**details, **fields}), expected=400)
    push({**journal, "mutationId": "wrong-scope", "baseRevision": 1,
          "payload": {"name": "Moved", "networkId": "novi_sad"}}, expected=400)
    push(entry("wrong-stop", "wrong", 0, **{**details, "boardingStation": {
        **details["boardingStation"], "routeVariantId": "jgsp:variant:7", "sequence": 0, "catalogVersion": "old"}}), expected=400)
    version = request("GET", "/api/findmybus/history/city", token=token)["items"][0]
    assert version["snapshot"]["journal"]["networkId"] == "belgrade"
    conflict = push(entry("city-conflict", "tram", 0, **{**details, "vehicleId": "1508"}))
    cid = conflict["results"][0]["conflict"]
    resolve = f"/api/findmybus/conflicts/{cid}/resolve"
    request("POST", resolve, {"choice": "local"}, token, 400)
    request("POST", resolve, {**network, "choice": "local"}, token)
    assert by_id(push(), "tram")["vehicleId"] == "1508"
    restore = "/api/findmybus/history/" + version["id"] + "/restore"
    request("POST", restore, {"deviceId": "legacy"}, token, 400)
    request("POST", restore, network, token)
    assert by_id(push(), "tram")["vehicleId"] == "1506"
    assert by_id(push(), "rail")["serviceNumber"] == "secret-service"
    push(entry("city-alias", "alias", 0, **{**details, "garageNumber": "1506", "vehicleId": "", "operatorId": ""}))
    query = "?networkId=belgrade"
    assert request("GET", profiles + "?networkId=all")["periods"]["all"]["logs"] == ns_count
    assert not request("GET", profiles + query)["feed"]
    request("GET", member + query, expected=404)
    request("GET", profiles + "?networkId=unknown", expected=400)
    public = {"username": "stationtester", "isPublic": True}
    request("PATCH", profile, {**public, "publicNetworks": ["other"]}, token, 400)
    request("PATCH", profile, {**public, "publicNetworks": None}, token, 400)
    assert request("PATCH", profile, public, token)["publicNetworks"] == ["novi_sad"]
    assert request("GET", profiles + query)["periods"]["all"]["activeSpotters"] == 0
    request("PATCH", profile, {**public, "publicNetworks": ["belgrade", "novi_sad"]}, token)
    combined = request("GET", profiles + "?networkId=all")
    assert combined["periods"]["all"]["logs"] == ns_count + 3
    assert request("GET", profiles)["periods"]["all"]["logs"] == ns_count
    bg = request("GET", member + query)
    assert (bg["totalLogs"], bg["uniqueBuses"], bg["uniqueLines"], bg["repeatRatePercent"]) == (3, 1, 1, 50)
    assert bg["topBuses"] == [{"label": "BG · Tram · GSP · 1506", "value": 2}]
    assert bg["topModels"] == [{"label": "CAF Urbos 3", "value": 2}]
    assert all(r["networkId"] == "belgrade" for r in bg["recentLogs"])
    for private in ("Private platform", "Private city journal", "serviceNumber", "secret-service", "routeId", "networkPreferences", "boardingStation"):
        assert private not in json.dumps([combined, bg])
    def assert_hidden(*scopes):
        for suffix in scopes:
            request("GET", member + suffix, expected=404)
            page = request("GET", profiles + suffix)
            assert not page["feed"] and not page["items"]
            assert not any(page["leaderboards"].values())
            assert not any(point["value"] for point in page["daily"])
            for window, totals in page["periods"].items():
                assert not any(totals.values()), totals
                assert not any(page["breakdowns"][window].values())

    # Old clients may turn sharing off, but cannot silently republish a prior
    # Belgrade choice. Ordinary account edits may not bypass this consent gate.
    hidden = request("PATCH", profile, {**public, "isPublic": False}, token)
    assert not hidden["isPublic"] and "belgrade" in hidden["publicNetworks"]
    request("PATCH", profile, public, token, 400)
    account = "/api/collections/users/records/" + user_id
    request("PATCH", account, {"is_public": True}, token, 400)
    request("PATCH", account, {"public_networks": ["belgrade"]}, token, 400)
    request("PATCH", account, {"display_name": "Ordinary edit"}, token)
    assert_hidden("", query, "?networkId=all")
    bg_only = request("PATCH", profile, {**public, "publicNetworks": ["belgrade"]}, token)
    assert bg_only == request("GET", profile, token=token)
    assert_hidden("")
    assert request("GET", profiles + "?networkId=all")["periods"]["all"]["logs"] == 3
    request("PATCH", profile, {**public, "publicNetworks": []}, token)
    assert_hidden("", query, "?networkId=all")


def check_log_details(admin_token):
    credentials = {"email":"details@example.com", "password":"detail-password-123", "passwordConfirm":"detail-password-123"}
    request("POST", "/api/collections/users/records", {**credentials, "logDetail":"invalid"}, expected=400)
    account = request("POST", "/api/collections/users/records", {**credentials, "logDetail":"minimum"})
    request("PATCH", f"/api/collections/users/records/{account['id']}", {"verified":True}, admin_token)
    token = request("POST", "/api/collections/users/auth-with-password", {
        "identity":credentials["email"], "password":credentials["password"]})["token"]

    def exchange(*mutations, expected=200):
        return request("POST", "/api/findmybus/sync", {
            "deviceId":"details-device", "platform":"web", "cursor":0, "snapshot":True,
            "supportsNetworks":True, "mutations":list(mutations)
        }, token, expected)

    def preferences(response):
        change = next(c for c in response["changes"] if c["entityType"] == "settings")
        return json.loads(change["payload"]["networkPreferences"])

    assert preferences(exchange()) == {"logDetail":"minimum"}
    def settings(revision, **values):
        return {"mutationId":"pref-" + str(revision), "entityType":"settings", "entityId":"settings",
                "operation":"upsert", "baseRevision":revision, "payload":{"networkPreferences":json.dumps(values)}}
    exchange(settings(1, logDetail="incorrect"), expected=400)
    assert preferences(exchange(settings(1, logDetail="detailed", enabled=["belgrade"])))["logDetail"] == "detailed"
    assert preferences(exchange(settings(2, enabled=["novi_sad"])))["logDetail"] == "detailed"
    journal = {"mutationId":"j", "entityType":"journal", "entityId":"journal-2", "operation":"upsert", "payload":{"name":"Quick logs"}}
    exchange(journal)
    exchange(entry("bad", "missing", 0, garageNumber="", lineNumber="  "), expected=400)
    ns = entry("line-only", "line-only", 0, garageNumber="", lineNumber="4A")
    bg = entry("line-bg", "line-bg", 0, garageNumber="", lineNumber="860Š", networkId="belgrade")
    saved = exchange(ns, bg)
    lines = [c["payload"] for c in saved["changes"] if c["entityType"] == "entry"]
    assert {e["lineNumber"] for e in lines} == {"4A","860Š"} and not any(e["garageNumber"] for e in lines)
    assert all(r["duplicate"] for r in exchange(ns,bg)["results"])
    version = request("GET", "/api/findmybus/history/journal-2", token=token)["items"][0]
    exchange(entry("fill-number", "line-only", 1, garageNumber="1102", lineNumber="4A"))
    request("POST", f"/api/findmybus/history/{version['id']}/restore",
            {"deviceId":"details-device", "supportsNetworks":True}, token)
    restored = [c["payload"] for c in exchange()["changes"] if c["entityType"] == "entry"]
    assert any(e["lineNumber"] == "4A" and e["garageNumber"] == "" for e in restored), restored


def check_snapshot_limits(database, token, owner):
    """Seed ordinary rows in the disposable DB without writing a version for each one."""
    journal = {"mutationId": "limits", "entityType": "journal", "entityId": "large",
               "operation": "upsert", "payload": {"name": "Original"}}
    sync(token, "limits", 0, journal)
    version = request("GET", "/api/findmybus/history/large", token=token)["items"][0]
    assert version["snapshot"]["entryCount"] == 0
    restore = f"/api/findmybus/history/{version['id']}/restore"
    rename = {**journal, "mutationId": "rename-large", "baseRevision": 1, "payload": {"name": "Changed"}}
    body = {"deviceId": "limits", "supportsNetworks": True}
    endpoint = "/api/findmybus/sync"
    with closing(sqlite3.connect(database)) as db:
        journal_id, = db.execute("SELECT id FROM journals WHERE owner=? AND client_id='large'", (owner,)).fetchone()
        with db:
            db.execute("""WITH RECURSIVE numbers(n) AS (
                         VALUES(1) UNION ALL SELECT n+1 FROM numbers WHERE n < 100001)
                         INSERT INTO entries(id,owner,journal,client_id,line_number,date_of_sighting,revision,network_id,mode)
                         SELECT printf('s%014d',n),?,?,'row-'||n,'7','2026-01-01',1,'novi_sad','bus' FROM numbers""",
                       (owner, journal_id))
        # A replacement response missing even one row could wipe local entries.
        extra = {**journal, "mutationId": "snapshot-mutation", "entityId": "snapshot-mutation"}
        error = request("POST", endpoint, {**body, "snapshot": True, "mutations": [extra]}, token, 400)
        assert "100000 entries" in error["message"], error
        assert not db.execute("SELECT 1 FROM journals WHERE owner=? AND client_id='snapshot-mutation'", (owner,)).fetchone()
        with db:
            db.execute("DELETE FROM entries WHERE journal=? AND id>?", (journal_id, "s00000000010001"))
        for path, payload in [(endpoint, {**body, "mutations": [rename]}), (restore, body)]:
            error = request("POST", path, payload, token, 400)
            assert "10000 entries" in error["message"], error
        assert db.execute("SELECT COUNT(*) FROM entries WHERE journal=? AND deleted_at=''", (journal_id,)).fetchone() == (10001,)
        # Even under the row cap, UTF-8 station and model details can overflow a JSON field.
        with db:
            db.execute("DELETE FROM entries WHERE journal=? AND id>?", (journal_id, "s00000000004000"))
            db.execute("UPDATE entries SET bus_model=?, line_title=? WHERE journal=?", ("М"*200, "Ш"*300, journal_id))
        error = request("POST", endpoint, {**body, "mutations": [rename]}, token, 400)
        assert "5000000 bytes" in error["message"], error
        # A legacy version at the old cap cannot prove its completeness.
        with db:
            legacy = {"journal": {"id": "large"}, "entries": [{"id": str(n)} for n in range(10000)]}
            db.execute("UPDATE journal_versions SET snapshot=? WHERE id=?", (json.dumps(legacy), version["id"]))
        error = request("POST", restore, body, token, 400)
        assert "incomplete" in error["message"], error
        assert db.execute("SELECT name, revision FROM journals WHERE id=?", (journal_id,)).fetchone() == ("Original", 1)
        assert db.execute("SELECT COUNT(*) FROM sync_events WHERE owner=? AND mutation_id='rename-large'", (owner,)).fetchone() == (0,)
        with db:
            db.execute("DELETE FROM entries WHERE journal=?", (journal_id,))
        assert sync(token, "limits", 0, rename)["results"][0]["revision"] == 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=pathlib.Path)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--export-dir", type=pathlib.Path, help="Standalone directory created by scripts/export_web.py")
    source.add_argument("--deployed-web", action="store_true", help="Test the standalone webdeployed/buslogger PocketBase export")
    args = parser.parse_args()
    binary = args.binary.resolve()
    if not binary.is_file():
        raise SystemExit(f"PocketBase binary not found: {binary}")
    web = (args.export_dir or ROOT.parent / ("webdeployed/buslogger" if args.deployed_web else "web")) / "pocketbase"
    if not (web / "pb_hooks" / "findmybus_web.pb.js").is_file():
        raise SystemExit(f"Web hooks not found: {web}")

    temp = pathlib.Path(tempfile.mkdtemp(prefix="findmybus-pocketbase-test-"))
    data_dir = temp / "pb_data"
    # Exercise the combined app/web deployment, including public response privacy.
    hooks = temp / "pb_hooks"
    migrations = temp / "pb_migrations"
    if not (args.deployed_web or args.export_dir):
        shutil.copytree(ROOT / "pb_hooks", hooks)
        shutil.copytree(ROOT / "pb_migrations", migrations)
    for directory, target in [("pb_hooks", hooks), ("pb_migrations", migrations)]:
        source_root = web / directory
        for source in source_root.rglob("*.js"):
            destination = target / source.relative_to(source_root)
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)
    common = [
        f"--dir={data_dir}",
        f"--hooksDir={hooks}",
        f"--migrationsDir={migrations}",
    ]
    subprocess.run([binary, "migrate", "up", *common], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(
        [binary, "superuser", "upsert", "admin@example.com", "admin-password-123", f"--dir={data_dir}"],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    server = subprocess.Popen(
        [binary, "serve", f"--http=127.0.0.1:{PORT}", *common],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.STDOUT,
    )
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(BASE + "/api/health", timeout=0.1)
                break
            except Exception:
                time.sleep(0.05)
        else:
            raise AssertionError("PocketBase did not start")

        user = request("POST", "/api/collections/users/records", {
            "email": "user@example.com",
            "password": "user-password-123",
            "passwordConfirm": "user-password-123",
            "display_name": "Test User",
        })
        admin = request("POST", "/api/collections/_superusers/auth-with-password", {
            "identity": "admin@example.com", "password": "admin-password-123",
        })
        request("PATCH", f"/api/collections/users/records/{user['id']}", {"verified": True}, admin["token"])
        auth = request("POST", "/api/collections/users/auth-with-password", {
            "identity": "user@example.com", "password": "user-password-123",
        })
        token = auth["token"]
        check_log_details(admin["token"])

        request("POST", "/api/collections/journals/records", {"name": "Bypass"}, token, expected=403)
        first = request("POST", "/api/findmybus/sync", {
            "deviceId": "device-a", "platform": "android", "cursor": 0,
            "mutations": [{
                "mutationId": "m1", "entityType": "journal", "entityId": "journal-1",
                "operation": "upsert", "baseRevision": 0, "payload": {"name": "Journal"},
            }],
        }, token)
        assert first["cursor"] == 1 and first["changes"][0]["revision"] == 1

        duplicate = request("POST", "/api/findmybus/sync", {
            "deviceId": "device-a", "platform": "android", "cursor": 0,
            "mutations": [{
                "mutationId": "m1", "entityType": "journal", "entityId": "journal-1",
                "operation": "upsert", "baseRevision": 0, "payload": {"name": "Journal"},
            }],
        }, token)
        assert duplicate["results"][0]["duplicate"] is True

        conflict = request("POST", "/api/findmybus/sync", {
            "deviceId": "device-b", "platform": "ios", "cursor": 1,
            "mutations": [{
                "mutationId": "m2", "entityType": "journal", "entityId": "journal-1",
                "operation": "upsert", "baseRevision": 0, "payload": {"name": "Offline edit"},
            }],
        }, token)
        assert conflict["changes"][0]["action"] == "conflict"

        history = request("GET", "/api/findmybus/history/journal-1", token=token)
        assert history["items"][0]["version"] == 1
        assert history["items"][0]["created"]

        other = request("POST", "/api/collections/users/records", {
            "email": "other@example.com",
            "password": "other-password-123",
            "passwordConfirm": "other-password-123",
        })
        request("PATCH", f"/api/collections/users/records/{other['id']}", {"verified": True}, admin["token"])
        other_auth = request("POST", "/api/collections/users/auth-with-password", {
            "identity": "other@example.com", "password": "other-password-123",
        })
        other_token = other_auth["token"]
        assert request("GET", "/api/collections/journals/records", token=other_token)["items"] == []
        assert request("GET", "/api/findmybus/history/journal-1", token=other_token)["items"] == []
        request("POST", f"/api/findmybus/history/{history['items'][0]['id']}/restore", {
            "deviceId": "other-device",
        }, other_token, expected=404)
        conflict_id = conflict["changes"][0]["payload"]["id"]
        request("POST", f"/api/findmybus/conflicts/{conflict_id}/resolve", {
            "choice": "cloud", "deviceId": "other-device",
        }, other_token, expected=404)
        check_deletion_conflicts(token)
        check_ride_times(token)
        check_exit_times(token)
        check_station_endpoints(token, other_token, admin["token"])
        check_entry_kind(token, admin["token"])
        check_exit_next_day(token, admin["token"])
        check_open_logs(token)
        check_event_retention(other_token, admin["token"])
        check_networks(token, user["id"])
        check_snapshot_limits(data_dir / "data.db", other_token, other["id"])
        print("PocketBase smoke test passed (retries, retention, times, overnights, open logs, stations, history, snapshot limits, network isolation and privacy)")
    finally:
        server.terminate()
        server.wait(timeout=5)
        shutil.rmtree(temp)


if __name__ == "__main__":
    main()
