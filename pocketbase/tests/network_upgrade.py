#!/usr/bin/env python3
"""Upgrade a disposable pre-network PocketBase and check the persisted data."""
from contextlib import closing
from pathlib import Path
import argparse
import json
import shutil
import sqlite3
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def main(binary, export_dir=None):
    with tempfile.TemporaryDirectory(prefix="buslogger-upgrade-") as directory:
        work = Path(directory)
        data, migrations = work / "pb_data", work / "pb_migrations"
        hooks = work / "pb_hooks"
        hooks.mkdir()
        migrations.mkdir()
        dirs = (export_dir / "pocketbase",) if export_dir else (ROOT, ROOT.parent / "web/pocketbase")
        sources = [source for base in dirs for source in (base / "pb_migrations").glob("*.js")]
        command = [str(binary), "migrate", "up", f"--dir={data}", f"--hooksDir={hooks}", f"--migrationsDir={migrations}"]
        for path in sources:
            if path.name < "1794009604":
                shutil.copy2(path, migrations)
        subprocess.run(command, cwd=work, check=True, stdout=subprocess.DEVNULL)
        with closing(sqlite3.connect(data / "data.db")) as db, db:
            db.executescript("""
                INSERT INTO users (id, username, email, tokenKey, verified, is_public)
                    VALUES ('legacy000000001','legacy','legacy@example.com','fixture',1,1);
                INSERT INTO journals (id, owner, client_id, name, revision)
                    VALUES ('legacy000000002','legacy000000001','j','Both',7);
                INSERT INTO entries (id, owner, journal, client_id, garage_number, line_number, revision, exit_next_day)
                    VALUES ('legacy000000003','legacy000000001','legacy000000002','e','0900','7',9,1);
                INSERT INTO user_settings (id, owner, default_journal_id, revision)
                    VALUES ('legacy000000004','legacy000000001','j',4);
                INSERT INTO transit_catalog_versions (id, version, catalog_json)
                    VALUES ('legacy000000005','novi-sad-old','{"legacy":true}');
                INSERT INTO transit_catalog_state (id, key, active_version)
                    VALUES ('legacy000000006','active','legacy000000005');
            """)
        for path in sources:
            if path.name >= "1794009604":
                shutil.copy2(path, migrations)
        subprocess.run(command, cwd=work, check=True, stdout=subprocess.DEVNULL)
        with closing(sqlite3.connect(data / "data.db")) as db:
            assert db.execute("SELECT network_id,mode,garage_number,line_number,revision,exit_next_day,is_open FROM entries").fetchone() == (
                "novi_sad", "bus", "0900", "7", 9, 1, 0)
            assert db.execute("SELECT network_id,revision FROM journals").fetchone() == ("", 7)
            assert db.execute("SELECT network_preferences,default_journal_id,revision FROM user_settings").fetchone() == ("", "j", 4)
            sharing, public = db.execute("SELECT public_networks,is_public FROM users WHERE username='legacy'").fetchone()
            assert public and json.loads(sharing) == ["novi_sad"]
            assert db.execute("""SELECT v.network_id,v.catalog_json FROM transit_catalog_versions v
                                 JOIN transit_catalog_state s ON s.active_version=v.id WHERE s.key='active'""").fetchone() == (
                                     "novi_sad", '{"legacy":true}')
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        print("PocketBase pre-network migration passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--export-dir", type=Path)
    args = parser.parse_args()
    main(args.binary.resolve(strict=True), args.export_dir)
