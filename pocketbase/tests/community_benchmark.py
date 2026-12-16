#!/usr/bin/env python3
"""Benchmark the public API on a throwaway, loopback-only PocketBase with 500,401 logs.

Run python3 pocketbase/tests/community_benchmark.py /path/to/pocketbase.
SQL fixtures avoid measuring password hashing and write hooks. Requests exercise
the deployed JavaScript handlers. Timings are observations, not pass thresholds.
"""

import argparse
from contextlib import closing
import datetime as dt
import json
from pathlib import Path
import secrets
import shutil
import sqlite3
import subprocess
import tempfile
from time import perf_counter, sleep
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:18137"
PUBLIC = "/api/findmybus/public"
MEMBERS = 1_001
LARGE = "largelog"
DAYS = 40
REGULAR_PER_DAY = 10
LARGE_PER_DAY = 2_500
HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(path, body=None, *, token=None, status=200):
    method = "PATCH" if token else "POST" if body is not None else "GET"
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = token
    req = urllib.request.Request(BASE + path, method=method, headers=headers,
                                 data=json.dumps(body).encode() if body is not None else None)
    start = perf_counter()
    try:
        response = HTTP.open(req, timeout=180)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        data = response.read()
        print(f"{method:5} {path} -> {response.status} in {perf_counter() - start:.3f}s ({len(data):,} bytes)", flush=True)
        assert response.status == status, (path, response.status, data[:300])
    if path.startswith(PUBLIC + "/profiles"):
        for private in (b"secret-stop", b"secret-journal", b"@example.com", b"entryKind", b"timeOfSighting",
                        b"exitTime", b"boardingStation", b"exitStation", b"journalId"):
            assert private not in data, f"{path} exposed {private}"
    return json.loads(data)


def seed(database, owner, today):
    # Each member uses the same 20 garages and 5 lines. The large logbook uses
    # another 100 garages and 10 lines, plus one extra record on the latest day.
    start = perf_counter()
    with closing(sqlite3.connect(database, timeout=30)) as db, db:
        db.execute("UPDATE users SET verified=1 WHERE id=?", (owner,))
        db.executemany("""INSERT INTO users(id, username, email, tokenKey, verified, is_public)
                          VALUES (?,?,?,?,1,1)""", (
            (f"m{n:014}", f"member{n:04}", f"m{n}@example.com", secrets.token_hex(20)) for n in range(MEMBERS)
        ))
        db.execute("""INSERT INTO journals(id, owner, client_id, name, revision)
                      SELECT id, id, 'main', 'secret-journal', 1 FROM users""")
        db.execute("""WITH RECURSIVE positions(i) AS (
                        VALUES(0) UNION ALL SELECT i+1 FROM positions WHERE i+1 < :limit
                      )
                      INSERT INTO entries(id, owner, journal, client_id, garage_number, line_number,
                                          date_of_sighting, bus_size, revision, entry_kind, time_of_sighting, boarding_station)
                      SELECT printf('r%014d',u.rowid*:limit+i), u.id, u.id, 'r'||i,
                             700+i%20, 'L'||(i%5), date(:day, '-'||(i/:rate)||' days'),
                             'Single', 1, 'ride', '08:30:00', '{"stationId":"secret-stop","nameSnapshot":"Private"}'
                        FROM users u CROSS JOIN positions WHERE u.id<>:owner""",
                   {"limit": DAYS * REGULAR_PER_DAY, "rate": REGULAR_PER_DAY, "day": today, "owner": owner})
        db.execute("""WITH RECURSIVE positions(i) AS (
                        VALUES(0) UNION ALL SELECT i+1 FROM positions WHERE i < :limit
                      )
                      INSERT INTO entries(id, owner, journal, client_id, garage_number, line_number,
                                          date_of_sighting, bus_size, revision, entry_kind)
                      SELECT printf('l%014d',i), :owner, :owner, 'l'||i, 1000+i%100, 'X'||(i%10),
                             date(:day, '-'||((i%:limit)/:rate)||' days'), 'Double', 1, 'sighting'
                        FROM positions""", {"limit": DAYS * LARGE_PER_DAY, "rate": LARGE_PER_DAY, "day": today, "owner": owner})
        # Neither a tombstone nor an otherwise live entry in a deleted journal may contribute.
        db.execute("""INSERT INTO journals(id,owner,client_id,name,revision,deleted_at)
                      VALUES ('deletedjournal1',?,'hidden','secret-journal',1,?)""", (owner, today))
        db.executemany("""INSERT INTO entries(id,owner,journal,client_id,garage_number,date_of_sighting,revision,deleted_at)
                          VALUES (?,?,?,?,'hidden',?,1,?)""",
                       [("deletedrecord01", owner, owner, "dead", today, today),
                        ("hiddenrecord001", owner, "deletedjournal1", "hidden", today, "")])
    print(f"Seeded {MEMBERS + 1:,} members and {MEMBERS*REGULAR_PER_DAY*DAYS + LARGE_PER_DAY*DAYS + 1:,} live public entries plus deletion fixtures in {perf_counter() - start:.3f}s", flush=True)


def check_community(today, large):
    result = request(PUBLIC + "/profiles")
    per_day = MEMBERS * REGULAR_PER_DAY + (LARGE_PER_DAY if large else 0)
    members = MEMBERS + int(large)
    assert len(result["items"]) == members
    assert len(result["feed"]) == 60
    assert all(item["currentStreak"] == DAYS for item in result["items"])
    for key, days in (("today", 1), ("week", 7), ("month", 30), ("all", DAYS)):
        expected = dict(logs=days*per_day + int(large), activeSpotters=members,
                        uniqueBuses=(10 if days == 1 else 20) + (100 if large else 0),
                        uniqueLines=15 if large else 5)
        got = result["periods"][key]
        assert got == expected, (key, got, expected)
        assert sum(row["value"] for row in result["breakdowns"][key]["sizes"]) == expected["logs"]
        leaders = result["leaderboards"][key]
        assert len(leaders) >= 25
        assert leaders[0]["logs"] == (days*LARGE_PER_DAY + 1 if large else days*REGULAR_PER_DAY)
        assert (leaders[0]["username"] == LARGE) == large
    assert result["daily"] == [
        {"label": (today - dt.timedelta(days=i)).isoformat(), "value": per_day + int(large and i == 0)}
        for i in reversed(range(30))
    ]
    if not large:
        assert LARGE not in json.dumps(result)
    print("Verified periods", {key: row["logs"] for key, row in result["periods"].items()}, flush=True)


def check_profile(username, large):
    result = request(PUBLIC + "/profiles/" + username)
    rate = LARGE_PER_DAY if large else REGULAR_PER_DAY
    expected = DAYS * rate + int(large)
    assert result["username"] == username and result["totalLogs"] == expected
    assert result["currentStreak"] == DAYS
    assert result["uniqueBuses"] == (100 if large else 20)
    assert result["uniqueLines"] == (10 if large else 5)
    assert result["doubleBuses" if large else "singleBuses"] == expected
    assert len(result["recentLogs"]) == 25
    assert sum(p["value"] for p in result["weekdayActivity"]) == expected
    assert sum(p["value"] for p in result["daily"]) == 30 * rate + int(large)


def run(binary, temp, export_dir=None):
    for directory in ("pb_hooks", "pb_migrations"):
        dest = temp / directory
        if export_dir:
            shutil.copytree(export_dir / "pocketbase" / directory, dest)
        else:
            shutil.copytree(ROOT / directory, dest)
            shutil.copytree(ROOT.parent / "web" / "pocketbase" / directory, dest, dirs_exist_ok=True)
    data = temp / "pb_data"
    options = [f"--dir={data}", f"--hooksDir={temp / 'pb_hooks'}", f"--migrationsDir={temp / 'pb_migrations'}"]
    subprocess.run([binary, "migrate", "up", *options], cwd=temp, check=True, stdout=subprocess.DEVNULL)
    with (temp / "server.log").open("w+") as log:
        server = subprocess.Popen([binary, "serve", "--http=127.0.0.1:18137", *options], cwd=temp, stdout=log, stderr=log)
        try:
            for _ in range(150):
                if server.poll() is not None:
                    raise RuntimeError("Local benchmark server failed to start")
                try:
                    request("/api/health")
                    break
                except urllib.error.URLError:
                    sleep(.05)
            else:
                raise RuntimeError("Local benchmark server timed out")
            password = secrets.token_urlsafe(24)
            email = "benchmark@example.com"
            user = request("/api/collections/users/records", {"email": email, "password": password, "passwordConfirm": password})
            today = dt.datetime.now(dt.timezone.utc).date()
            seed(data / "data.db", user["id"], today.isoformat())
            token = request("/api/collections/users/auth-with-password", {"identity": email, "password": password})["token"]
            request(PUBLIC + "/profile", {"username": LARGE, "isPublic": True}, token=token)
            check_community(today, True)
            # Repeat against a warm cache and check that search leaves the shared page intact.
            assert len(request(PUBLIC + "/profiles?search=member1000")["items"]) == 1
            check_community(today, True)
            check_profile("member1000", False)
            check_profile(LARGE, True)
            request(PUBLIC + "/profile", {"username": LARGE, "isPublic": False}, token=token)
            request(PUBLIC + "/profiles/" + LARGE, status=404)
            check_community(today, False)
            print("Community benchmark passed")
        except Exception:
            log.seek(0)
            print(log.read()[-1500:])
            raise
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--export-dir", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="buslogger-community-") as workdir:
        run(args.binary.resolve(strict=True), Path(workdir), args.export_dir)
