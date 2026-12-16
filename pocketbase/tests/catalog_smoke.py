#!/usr/bin/env python3
"""Real PocketBase import/activation/rollback/checksum/auth tests, in isolated storage."""

import argparse
import copy
import hashlib
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True  # Keep generated caches out of deployment directories.
sys.path.insert(0, str(ROOT.parent / "transit"))
import catalog
sys.path.insert(0, str(ROOT / "deploy"))
import publish_belgrade


def check_networks(request, token, ns_version, base, web):
    ns = "/api/findmybus/networks/novi_sad"
    bg = "/api/findmybus/networks/belgrade"
    request("GET", "/api/findmybus/networks/other/catalog", expected=400)
    assert request("GET", ns + "/catalog/manifest")["version"] == ns_version
    assert not request("GET", ns + "/capabilities")["liveNearby"]
    request("GET", ns + "/nearby/6532", expected=404)
    request("GET", bg + "/nearby/6532", expected=404)
    request("GET", bg + "/catalog", expected=404)
    request("GET", bg + "/catalog/versions/" + ns_version, expected=404)
    request("POST", bg + "/catalog/activate", {"version": ns_version}, token, expected=404)
    assert not request("GET", bg + "/capabilities")["catalogAvailable"]
    selector = web / "public/network/belgrade/stations.json"
    raw = selector.read_text()
    body = {"catalogJson": raw, "activate": True}
    request("POST", bg + "/catalog/import", {}, expected=401)
    request("POST", ns + "/catalog/import", body, token, expected=400)
    staged = publish_belgrade.publish(base, token)
    assert not staged["activated"]
    request("GET", bg + "/catalog/manifest", expected=404)
    publish_belgrade.publish(base, token, staged["version"])
    assert request("POST", bg + "/catalog/import", body, token)["alreadyImported"]
    manifest = request("GET", bg + "/catalog/manifest")
    assert manifest["networkId"] == "belgrade" and manifest["sha256"] == hashlib.sha256(raw.encode()).hexdigest()
    assert request("GET", manifest["snapshotPath"], raw=True)[0] == raw.encode()
    assert request("GET", bg + "/capabilities") == {"supportsNetworks": True, "networkId": "belgrade",
                                                     "catalogAvailable": True, "liveNearby": False}
    request("GET", "/api/findmybus/catalog/versions/" + manifest["version"], expected=404)
    damaged = json.loads(raw)
    damaged["routeVariants"][0]["stops"][0]["stationId"] = "nsmart:station:6532"
    request("POST", bg + "/catalog/import", {"catalogJson": json.dumps(damaged, ensure_ascii=False), "activate": True}, token, expected=400)
    assert request("GET", "/api/findmybus/catalog/manifest")["version"] == ns_version


def check_fleet(request, admin, user, web):
    url = "/api/findmybus/networks/"
    request("GET", url + "unknown/fleet", expected=400)
    for city in ("novi_sad", "belgrade"):
        result = request("GET", url + city + "/fleet")
        local = json.loads((web / "public/network" / f"fleet-{city}.json").read_text())
        assert result["networkId"] == city and result["schemaVersion"] == 1
        for field in ("sizes", "models", "vehicles"):
            assert sorted(result[field], key=lambda r: json.dumps(r, sort_keys=True)) == sorted(
                local[field], key=lambda r: json.dumps(r, sort_keys=True)), field
        assert result["version"] == request("GET", url + city + "/fleet")["version"]
    for collection in ("fleet_sizes", "fleet_models", "fleet_vehicles"):
        request("POST", f"/api/collections/{collection}/records", {}, user, expected=403)
    path = url + "novi_sad/fleet"
    old = request("GET", path)
    size = request("POST", "/api/collections/fleet_sizes/records",
                   {"network_id":"novi_sad", "label":"Test size"}, admin)
    new = request("POST", "/api/collections/fleet_models/records", {
        "network_id":"novi_sad", "model":"Demo model", "mode":"bus",
        "status":"documented", "vehicle_size":size["id"]}, admin)
    current = request("GET", path)
    assert current["version"] != old["version"]
    assert any(m["name"] == "Demo model" and m["size"] == "Test size" for m in current["models"])
    assert request("GET", url + "belgrade/fleet") == result
    request("PATCH", "/api/collections/fleet_models/records/" + new["id"], {"network_id":"belgrade"}, admin)
    request("GET", url + "belgrade/fleet", expected=503)
    request("DELETE", "/api/collections/fleet_models/records/" + new["id"], None, admin, expected=204)
    assert request("GET", url + "belgrade/fleet") == result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--export-dir", type=Path)
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    backend = args.export_dir.resolve() / "pocketbase" if args.export_dir else ROOT
    web = args.export_dir or ROOT.parent / "web"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"

    def request(method, path, body=None, token=None, expected=200, headers=None, raw=False):
        request_headers = {"Content-Type": "application/json", **(headers or {})}
        if token:
            request_headers["Authorization"] = token
        data = catalog.encoded(body) if body is not None else None
        try:
            response = urllib.request.urlopen(urllib.request.Request(base+path, data=data, headers=request_headers, method=method), timeout=60)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            payload, status, response_headers = response.read(), response.code, response.headers
        assert status == expected, f"{method} {path}: expected {expected}, got {status}: {payload[:1500]!r}"
        return (payload, response_headers) if raw else json.loads(payload) if payload else None

    with tempfile.TemporaryDirectory(prefix="findmybus-catalog-test-") as directory:
        data = Path(directory) / "pb_data"
        hooks = backend / "pb_hooks"
        common = [f"--dir={data}", f"--hooksDir={hooks}", f"--migrationsDir={backend / 'pb_migrations'}"]
        subprocess.run([str(binary), "migrate", "up", *common], check=True, capture_output=True)
        subprocess.run([str(binary), "superuser", "upsert", "catalog@example.com", "catalog-test-password", f"--dir={data}"], check=True, capture_output=True)
        with (Path(directory) / "server.log").open("w+") as log:
            command = [str(binary), "serve", f"--http=127.0.0.1:{port}", *common]
            server = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
            try:
                for _ in range(100):
                    try:
                        request("GET", "/api/health")
                        break
                    except OSError:
                        time.sleep(.05)
                else:
                    raise AssertionError("PocketBase did not start")
                request("GET", "/api/findmybus/nearby/6532", expected=404)
                token = request("POST", "/api/collections/_superusers/auth-with-password", {
                    "identity": "catalog@example.com", "password": "catalog-test-password"})["token"]
                request("GET", "/api/findmybus/catalog/manifest", expected=404)
                request("GET", "/api/findmybus/catalog", expected=404)
                raw = (ROOT.parent / "transit/generated/catalog.json").read_text()
                c = json.loads(raw)
                body = {"catalogJson": raw, "activate": False}
                request("POST", "/api/findmybus/catalog/import", {}, expected=401)
                request("POST", "/api/findmybus/catalog/activate", {"version": c["version"]}, expected=401)
                request("POST", "/api/collections/users/records", {
                    "email": "catalog-user@example.com", "password": "catalog-user-password", "passwordConfirm": "catalog-user-password"})
                user_token = request("POST", "/api/collections/users/auth-with-password", {
                    "identity": "catalog-user@example.com", "password": "catalog-user-password"})["token"]
                request("POST", "/api/findmybus/catalog/import", {}, user_token, expected=403)
                request("POST", "/api/findmybus/catalog/activate", {"version": c["version"]}, user_token, expected=403)
                request("POST", "/api/collections/transit_catalog_versions/records", {}, user_token, expected=403)
                check_fleet(request, token, user_token, web)
                staged = request("POST", "/api/findmybus/catalog/import", body, token)
                assert staged["activated"] is False and not staged["alreadyImported"]
                request("GET", "/api/findmybus/catalog/manifest", expected=404)
                pinned = f"/api/findmybus/catalog/versions/{c['version']}"
                payload, headers = request("GET", pinned, raw=True)
                assert payload == raw.encode() and "application/json" in headers["Content-Type"]
                assert "immutable" in headers["Cache-Control"]
                digest = hashlib.sha256(payload).hexdigest()
                assert digest == staged["sha256"]
                request("POST", "/api/findmybus/catalog/activate", {"version": c["version"]}, token)
                check_networks(request, token, c["version"], base, web)
                manifest = request("GET", "/api/findmybus/catalog/manifest")
                assert manifest["version"] == c["version"] and manifest["sha256"] == digest
                assert manifest["byteLength"] == len(payload)
                assert manifest["nsmartLookupPolicy"]["purpose"] == "nearby_bus_requests"
                assert manifest["nsmartLookupCounts"]["sourceStopsWithIds"] == len(c["sourceStops"])
                active, active_headers = request("GET", "/api/findmybus/catalog", raw=True)
                assert active == payload and "immutable" not in active_headers["Cache-Control"]
                request("GET", pinned, expected=304, headers={"If-None-Match": headers["ETag"]}, raw=True)
                assert request("POST", "/api/findmybus/catalog/import", {**body, "activate": True}, token)["alreadyImported"]
                # Corrupt/partial/duplicate data and same-version replacement never switch active.
                bad = copy.deepcopy(c)
                bad["routeVariants"][0]["stops"][0]["stationId"] = "absent"
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": json.dumps(bad), "activate": True}, token, expected=400)
                bad = copy.deepcopy(c)
                bad["stations"].append(bad["stations"][0])
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": json.dumps(bad), "activate": True}, token, expected=400)
                bad = copy.deepcopy(c)
                bad["sourceStops"][0]["nsmartIds"] = [999999999]
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": json.dumps(bad), "activate": True}, token, expected=400)
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": raw+" ", "activate": True}, token, expected=400)
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": "{", "activate": True}, token, expected=400)
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": raw, "activate": "false"}, token, expected=400)
                assert request("GET", "/api/findmybus/catalog/manifest")["sha256"] == digest
                request("POST", "/api/findmybus/catalog/activate", {"version": "missing"}, token, expected=404)
                # A second immutable version can be staged, activated and rolled back.
                second = copy.deepcopy(c)
                second["version"] = "novi-sad-" + "f"*24
                raw2 = catalog.encoded(second).decode()+"\n"
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": raw2, "activate": False}, token)
                assert request("GET", "/api/findmybus/catalog/manifest")["version"] == c["version"]
                request("POST", "/api/findmybus/catalog/activate", {"version": second["version"]}, token)
                assert request("GET", "/api/findmybus/catalog/manifest")["version"] == second["version"]
                request("POST", "/api/findmybus/catalog/activate", {"version": c["version"]}, token)
                assert request("GET", pinned, raw=True)[0] == payload
                assert request("GET", "/api/findmybus/catalog/manifest")["version"] == c["version"]
                # Publishing CLI sends exactly the checked-in bytes; no provider credentials.
                result = catalog.publish(ROOT.parent / "transit/generated/catalog.json", base, token)
                assert result["alreadyImported"] and result["activated"]
                # Existing pipeline-1 snapshots remain importable/pinnable after the upgrade.
                legacy = copy.deepcopy(c)
                legacy["pipelineVersion"] = 1
                legacy["version"] = "novi-sad-"+"a"*24
                legacy.pop("nsmartLookupPolicy")
                legacy.pop("nsmartLookupCounts")
                for item in legacy["stations"]+legacy["sourceStops"]:
                    for key in ("nsmartIds", "nsmartMatches", "nsmartMatchMethod"):
                        item.pop(key)
                request("POST", "/api/findmybus/catalog/import", {"catalogJson": catalog.encoded(legacy).decode(), "activate":False}, token)
                assert request("GET", "/api/findmybus/catalog/versions/"+legacy["version"])["pipelineVersion"] == 1
                assert request("GET", "/api/findmybus/catalog/manifest")["version"] == c["version"]
                request("POST", "/api/findmybus/catalog/activate", {"version": legacy["version"]}, token)
                request("GET", "/api/findmybus/nearby/6532", expected=404)
                request("POST", "/api/findmybus/catalog/activate", {"version": c["version"]}, token)
                request("GET", "/api/findmybus/nearby/6532", expected=404)
                request("GET", "/api/collections/transit_catalog_versions/records", expected=403)
                print("PocketBase catalog and retired lookup smoke tests passed")
            except BaseException:
                log.flush()
                log.seek(0)
                print(log.read()[-12000:], file=sys.stderr)
                raise
            finally:
                server.terminate()
                server.wait(timeout=5)


if __name__ == "__main__":
    main()
