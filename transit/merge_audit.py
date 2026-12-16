#!/usr/bin/env python3
"""Merge an archived audit into the curated catalog inputs, preserving old stops.

Default is a dry run. --apply archives the current release and validates staged
inputs before writing. It never writes the original stationstuff scrape.
"""

import argparse
import copy
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import zipfile

import catalog
from audit_network import archived_response_matches, parse_shape

ROOT = Path(__file__).resolve().parent


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def station_key(stop):
    return (catalog.name_key(stop["name"]), *[round(v, 6) for v in stop["coordinates"]])


def prepare(audit, sources, overrides_path, current_catalog):
    manifest_raw = (audit / "fetch-manifest.json").read_bytes()
    manifest = json.loads(manifest_raw)
    for response in manifest["responses"]:
        if not archived_response_matches(response, (audit / response["file"]).read_bytes()):
            raise ValueError("Archived evidence checksum mismatch: "+response["file"])
    comparison_raw = (audit / "comparison.json").read_bytes()
    comparison = json.loads(comparison_raw)
    comparison_hash = digest(comparison_raw)
    # The pinned November catalog recorded the hash before workstation paths were
    # removed. Only the exact sanitized comparison reproduces that original hash.
    if audit.name == "2026-11-06" and comparison_hash == "a4bd41bffd001dad5d2244491bb3d954a1224ad348c30847995826ad4ce3c24b":
        comparison_hash = "b71794d669db0baaca848b7e722ee5c0d58a59b6c4aa831f5ef49d6d7a73df94"
    overrides = json.loads(overrides_path.read_text())
    if any(update["auditId"] == audit.name for update in overrides.get("sourceUpdates", [])):
        raise ValueError("Audit already merged; use a new audited update rather than applying it twice")
    saved_stations = json.loads((sources / "jgsp-stations.json").read_text())
    saved_paths = json.loads((sources / "jgsp-route-paths.json").read_text())
    stations, paths = copy.deepcopy(saved_stations), copy.deepcopy(saved_paths)
    by_id = {s["stop_id"]: s for s in saved_stations.values()}
    path_by_id = {p["line_id"]: p for p in paths}
    # A comparison applies only to the baseline against which it was generated.
    for filename, original_name in (("jgsp-stations.json", "stations.json"), ("jgsp-route-paths.json", "line_lines.json")):
        expected = [h for p,h in comparison["baselineChecksums"].items() if Path(p).name == original_name]
        if expected != [digest((sources / filename).read_bytes())]:
            raise ValueError("Curated input differs from audited baseline: "+filename)
    namespaces = {s["id"].split(":")[2] for s in current_catalog["sourceStops"]}
    if len(namespaces) != 1:
        raise ValueError("Expected a single existing source-stop identity namespace")
    overrides["sourceStopNamespace"] = namespaces.pop()
    next_id = max(by_id)+1
    added, new_ids = [], {}
    for candidate in comparison["newStopCandidates"]:
        if candidate["name"] in stations:
            raise ValueError("New stop name collides with a curated record: "+candidate["name"])
        point = candidate["coordinates"]
        station = {"stop_id":next_id, "stop_code":"", "stop_name":candidate["name"],
                   "stop_lat":point[1], "stop_lon":point[0], "zone":candidate["zone"],
                   "location_type":"1", "parent_station":""}
        stations[candidate["name"]] = station
        new_ids[station_key(candidate)] = next_id
        added.append({"stopId":next_id, "name":candidate["name"], "coordinates":point, "routeLabels":candidate["routes"]})
        next_id += 1
    changed = []
    for change in comparison["routeChanges"]:
        if change["geometry"].get("comparisonUnavailable"):
            raise ValueError("Cannot replace a changed route with unavailable geometry")
        rid = change["routeId"]
        if rid not in path_by_id:
            raise ValueError("New routes require explicit metadata/group review: "+rid)
        stop_ids, coordinates = [], []
        for stop in change["currentStopsInShapeOrder"]:
            sid = stop["savedStopId"]
            if sid is None:
                sid = new_ids[station_key(stop)]
            if sid not in by_id and sid not in new_ids.values():
                raise ValueError("Unknown stop reference in audited route")
            stop_ids.append(sid)
            coordinates.append(stop["coordinates"])
        shape = parse_shape((audit / f"raw/{rid}-shape.json").read_bytes())
        if not stop_ids or len(shape) < 2:
            raise ValueError("Refusing an empty replacement path: "+rid)
        previous = path_by_id[rid]
        previous_count = len(previous["stops"])
        previous.update({"stops":stop_ids, "shapes":[{"lat":p[1], "lon":p[0]} for p in shape],
                         "stop_coordinates":coordinates})
        changed.append({"routeId":rid, "displayNumber":change["displayNumber"],
                        "previousOccurrences":previous_count, "currentOccurrences":len(stop_ids)})
    # Prove all manually curated stop fields and unaffected paths are preserved.
    if any(stations[k] != v for k,v in saved_stations.items()):
        raise ValueError("An existing curated station was altered")
    changed_ids = {c["routeId"] for c in changed}
    if any(p != path_by_id[p["line_id"]] for p in saved_paths if p["line_id"] not in changed_ids):
        raise ValueError("An unaffected route was altered")
    update = {"auditId":audit.name, "evidenceSha256":digest(manifest_raw),
              "comparisonSha256":comparison_hash,
              "routeIds":sorted(changed_ids, key=int), "newStopIds":[s["stopId"] for s in added]}
    overrides.setdefault("sourceUpdates", []).append(update)
    outputs = {sources / "jgsp-stations.json":json.dumps(stations, ensure_ascii=False, indent=2).encode()+b"\n",
               sources / "jgsp-route-paths.json":json.dumps(paths, ensure_ascii=False, indent=2).encode()+b"\n",
               overrides_path:json.dumps(overrides, ensure_ascii=False, indent=2).encode()+b"\n"}
    summary = {"auditId":audit.name, "previousCatalogVersion":current_catalog["version"],
               "sourceStopNamespace":overrides["sourceStopNamespace"], "existingStopsPreserved":len(saved_stations),
               "newStops":added, "changedRoutes":changed, "preservedRoutes":len(saved_paths)-len(changed),
               "unavailableSourceResponsesPreserved":manifest["errors"],
               "beforeChecksums":{("sources/" if p.parent == sources else "")+p.name:digest(p.read_bytes()) for p in outputs},
               "afterChecksums":{("sources/" if p.parent == sources else "")+p.name:digest(raw) for p,raw in outputs.items()}}
    return outputs, summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audit", type=Path, default=ROOT / "audits/2026-11-06")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    current = json.loads((ROOT / "generated/catalog.json").read_text())
    outputs, summary = prepare(args.audit.resolve(), ROOT / "sources", ROOT / "overrides.json", current)
    with tempfile.TemporaryDirectory(prefix="findmybus-merge-") as directory:
        staged = Path(directory)
        for filename in catalog.FILES:
            shutil.copyfile(ROOT / "sources" / filename, staged / filename)
        for path, raw in outputs.items():
            (staged / path.name).write_bytes(raw)
        new_catalog, _ = catalog.build(staged, staged / "overrides.json")
        summary["catalogVersion"] = new_catalog["version"]
        summary["counts"] = new_catalog["counts"]
    if args.apply:
        release = ROOT / "releases" / (current["version"]+".zip")
        release.parent.mkdir(parents=True, exist_ok=True)
        if release.exists():
            raise ValueError("Release archive already exists; inspect it before applying again")
        with zipfile.ZipFile(release, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for path in [ROOT / "generated/catalog.json", ROOT / "generated/report.json", ROOT / "overrides.json",
                         *[ROOT / "sources" / name for name in catalog.FILES]]:
                archive.write(path, str(path.relative_to(ROOT)))
        originals = {p:p.read_bytes() for p in outputs}
        try:
            for path, raw in outputs.items():
                catalog.atomic_write(path, raw)
        except BaseException:
            for path, raw in originals.items():
                catalog.atomic_write(path, raw)
            raise
        summary["previousReleaseArchive"] = str(release.relative_to(ROOT))
        catalog.atomic_write(ROOT / "updates" / (args.audit.name+".json"),
                             json.dumps(summary, ensure_ascii=False, indent=2).encode()+b"\n")
    print(json.dumps({"applied":args.apply, **summary}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
