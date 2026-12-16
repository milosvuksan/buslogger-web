"""Compare a saved bus++ stations.json with BusLogger. Read-only, no network."""

import argparse
import hashlib
import json
from pathlib import Path

from catalog import ROOT, coordinate, distance


def provider_stops(city):
    if city == "ns":
        catalog = json.loads((ROOT / "generated/catalog.json").read_text())
        # Nearby lookup candidates (nsmartIds) can include other platforms.
        stops = {str(s["nsmartId"]): (s["id"], s["coordinates"], s["stopCode"])
                 for s in catalog["stations"] if s.get("nsmartId") is not None}
    else:
        base = ROOT.parent / "public/network/belgrade"
        catalog = json.loads((base / "stations.json").read_text())
        data = (base / "catalog.js").read_text().strip()
        layer = json.loads(data.removeprefix("window.busNetwork=").removesuffix(";"))
        if catalog["version"] != layer["version"]:
            raise ValueError("Belgrade map and selector versions differ")
        points = {row[0]: row[2] for row in layer["stations"]}
        stops = {s["id"].removeprefix("belgrade:stop:"): (s["id"], points[s["id"]], s["stopCode"])
                 for s in catalog["stations"] if s["identityPrecision"] == "provider_stop"}
    return catalog["version"], stops


def compare(city, rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("Expected a nonempty stations.json array")
    version, local = provider_stops(city)
    seen, review, extra = set(), [], []
    for row in rows:
        key = row["id"]
        if not isinstance(key, str) or not key or key in seen:
            raise ValueError(f"Invalid or duplicate stop ID {key!r}")
        seen.add(key)
        point = coordinate(row["lat"], row["lon"])
        if not point:
            raise ValueError(f"Missing coordinates for stop {key}")
        if key not in local:
            extra.append(key)
            continue
        station_id, saved, code = local[key]
        metres = distance(point, saved)
        if metres > 100 or (code and code != row["code"]):
            review.append(dict(stationId=station_id, distanceM=round(metres, 1),
                               saved=saved, incoming=point, savedCode=code, incomingCode=row["code"]))
    return dict(city=city, catalogVersion=version, sourceCount=len(seen), providerCount=len(local),
                sharedCount=len(seen.intersection(local)), busPlusOnly=sorted(extra),
                busLoggerOnly=sorted(local.keys() - seen),
                review=sorted(review, key=lambda s: -s["distanceM"]))


def align_path(known, paths):
    """Match every existing provider occurrence in place, including repeated stops."""
    matches = []
    if len(set(known) - {None}) < 2:
        return None
    for path in paths:
        ids = path["stops"]
        if len(ids) != len(known):
            continue
        for order, candidate in (("forward", ids), ("reverse", ids[::-1])):
            if all(key is None or key == candidate[i] for i, key in enumerate(known)):
                matches.append((path, order, candidate))
    return matches[0] if len(matches) == 1 else None


def line4_review(rows, paths):
    """Compare stored order with the two external paths. Never assign platforms."""
    catalog = json.loads((ROOT / "generated/catalog.json").read_text())
    stations = {s["id"]: s for s in catalog["stations"]}
    routes = {r["id"]: r for r in catalog["routes"]}
    other = {r["id"]: r for r in rows}
    path_ids = {key for p in paths["4"] for key in p["stops"]}
    if path_ids - other.keys():
        raise ValueError("Line 4 path references a station missing from the snapshot")
    by_code, matching, differences = {}, 0, []
    for key in sorted(path_ids):
        code = other[key]["code"]
        if code:
            by_code.setdefault(code, []).append(key)
        local = stations.get("nsmart:station:" + key)
        if local:
            if code and local["stopCode"] == code:
                matching += 1
            else:
                differences.append({"id": key, "saved": local["stopCode"], "incoming": code})
    report = {"sharedCodes": {k: ids for k, ids in by_code.items() if len(ids) > 1},
              "matchingCodeCount": matching, "codeDifferences": differences, "variants": {}}
    for variant in catalog["routeVariants"]:
        route = routes[variant["routeId"]]
        label = route["displayNumber"]
        if label not in ("4A", "4B"):
            continue
        known = [stations[o["stationId"]]["nsmartId"] for o in variant["stops"]]
        entry = dict(routeTitle=route["name"], matchedOrder=None, candidates=[])
        report["variants"][label] = entry
        match = align_path([str(i) if i is not None else None for i in known], paths["4"])
        if match is None:
            continue
        path, order, ids = match
        entry.update(matchedOrder=order, externalDirection=path["direction"], headsign=path["headsign"],
                     linkedOccurrences=len(known) - known.count(None))
        for occurrence, provider, key in zip(variant["stops"], known, ids):
            if provider is not None:
                continue
            row = other[key]
            local = stations.get("nsmart:station:" + key)
            point = occurrence.get("sourceCoordinates")
            gap = distance(point, coordinate(row["lat"], row["lon"])) if point else None
            entry["candidates"].append(dict(sequence=occurrence["sequence"],
                sourceStopId=occurrence["sourceStopId"], externalId=key, code=row["code"],
                providerStopId=local["id"] if local else None,
                distanceM=round(gap, 1) if gap is not None else None))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("city", choices=["ns", "bg"])
    parser.add_argument("stations", type=Path, help="Raw bus++ stations.json for this city")
    parser.add_argument("--line4-paths", type=Path, help="Also audit Novi Sad line 4 using line_paths.json")
    args = parser.parse_args()
    if args.line4_paths and args.city != "ns":
        parser.error("--line4-paths requires ns")
    raw = args.stations.read_bytes()
    rows = json.loads(raw)
    report = compare(args.city, rows)
    if args.line4_paths:
        paths = args.line4_paths.read_bytes()
        report["line4"] = line4_review(rows, json.loads(paths))
        report["line4"]["stationsSha256"] = hashlib.sha256(raw).hexdigest()
        report["line4"]["pathsSha256"] = hashlib.sha256(paths).hexdigest()
    print(json.dumps(report, ensure_ascii=False, indent=2))
