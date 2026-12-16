#!/usr/bin/env python3
"""Read-only JGSP network comparison. Never imports/runs the interactive scraper."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import threading
import time
import urllib.request

from catalog import distance, encoded, name_key, project

ROOT = Path(__file__).resolve().parent
DEFAULT_BASELINE = ROOT.parent / "stationstuff/JGSPGTFS/Generator/Generated"
DEFAULT_BASE = "http://www.gspns.co.rs"


def archived_response_matches(record, raw):
    """Keep the signed-off manifest stable while omitting a third-party Maps key."""
    actual = hashlib.sha256(raw).hexdigest()
    if actual == record["sha256"]:
        return True
    # Only the exact redacted November page is equivalent to that archived response.
    return (record["file"] == "raw/network.html"
            and record["sha256"] == "b1058efb8824eb29b90a5710c8bea6851a56bc627a9f7e434692ac71e4d555d2"
            and actual == "267d0ed64f3627c0781f9903c7473f84e74b94b6458caccdc09d60b1632e34f6")


class NetworkParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.routes, self.active, self.parts = {}, None, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and "button-linija" in a.get("class", "").split() and a.get("id", "").isdigit():
            self.active, self.parts = a, []

    def handle_data(self, text):
        if self.active:
            self.parts.append(text)

    def handle_endtag(self, tag):
        if tag == "a" and self.active:
            a = self.active
            self.routes[a["id"]] = {"id": a["id"], "text": "".join(self.parts).strip(), "title": a.get("title", "")}
            self.active = None


def parse_stops(raw):
    result = []
    for text in json.loads(raw):
        parts = text.split("|")
        if len(parts) < 4:
            raise ValueError("Malformed stop response")
        point = [float(parts[1]), float(parts[2])]
        if not (18 < point[0] < 22 and 44 < point[1] < 47):
            raise ValueError(f"Unexpected stop coordinate: {point}")
        result.append({"name": parts[3].replace("\n", " ").strip(), "coordinates": point,
                       "zone": parts[5] if len(parts) > 5 else None,
                       "sourceLineLabels": re.findall(r"\[([^]]+)\]", parts[0])})
    return result


def parse_shape(raw):
    points = []
    for text in json.loads(raw):
        if not text.strip():
            continue
        lat, lon = map(float, text.strip().split(",")[:2])
        if not (18 < lon < 22 and 44 < lat < 47):
            raise ValueError("Unexpected shape coordinate")
        points.append([lon, lat])
    return points


def shape_length(shape):
    return sum(distance(a, b) for a, b in zip(shape, shape[1:]))


def shape_delta(old, current):
    if old == current:
        return {"changed": False}
    result = {"changed": True, "savedVertices": len(old), "currentVertices": len(current),
              "savedLengthM": round(shape_length(old), 1), "currentLengthM": round(shape_length(current), 1),
              "lengthDeltaM": round(shape_length(current)-shape_length(old), 1)}
    if len(old) < 2 or len(current) < 2:
        result["classification"] = "missing_saved_or_current_geometry"
        return result
    normal = distance(old[0], current[0])+distance(old[-1], current[-1])
    reverse = distance(old[0], current[-1])+distance(old[-1], current[0])
    current = current if normal <= reverse else list(reversed(current))
    first, last = distance(old[0], current[0]), distance(old[-1], current[-1])
    result.update({"currentShapeReversedForComparison": reverse < normal,
                   "startDisplacementM": round(first, 1), "endDisplacementM": round(last, 1),
                   "savedEndpoints": [old[0], old[-1]], "currentEndpoints": [current[0], current[-1]],
                   "savedStartOnCurrent": project(old[0], current), "savedEndOnCurrent": project(old[-1], current)})
    # Endpoints moving alone can be a reroute. Require appreciable growth and
    # one preserved terminus, and label this as a candidate for source review.
    extended = result["lengthDeltaM"] >= 150 and max(first, last) >= 150 and min(first, last) <= 75
    result["classification"] = "endpoint_extension_candidate" if extended else "route_geometry_change"
    return result


class Fetcher:
    def __init__(self, base, raw_dir):
        self.base, self.raw_dir = base.rstrip("/"), raw_dir
        self.lock, self.next_start = threading.Lock(), 0.0

    def get(self, suffix, filename):
        url = self.base + suffix
        with self.lock:
            wait = max(0, self.next_start-time.monotonic())
            if wait:
                time.sleep(wait)
            self.next_start = time.monotonic()+.12
        request = urllib.request.Request(url, headers={"User-Agent": "FindMyBus-network-audit/1.0 (read-only comparison)"})
        with urllib.request.urlopen(request, timeout=25) as response:
            raw, final_url = response.read(), response.url
        if filename == "network.html":
            # Store and hash only the shareable version of the map page.
            raw = re.sub(rb"""(?i)([?&](?:amp;)?key=)[^&"'<>\s]+""", rb"\1REDACTED", raw)
        (self.raw_dir / filename).write_bytes(raw)
        return {"url": url, "finalUrl": final_url, "file": "raw/"+filename,
                "fetchedAtUtc": datetime.now(timezone.utc).isoformat(),
                "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)}


def fetch(out, base):
    raw_dir = out / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    fetcher = Fetcher(base, raw_dir)
    records, errors = [], []
    records.append(fetcher.get("/mreza", "network.html"))
    parser = NetworkParser()
    parser.feed((raw_dir / "network.html").read_text())
    routes = parser.routes
    if len(routes) < 100:
        raise ValueError("Unexpected network route count; refusing an incomplete comparison")
    jobs = [(rid, kind, endpoint) for rid in routes for kind, endpoint in
            [("stops", "mreza-get-stajalista-tacke"), ("shape", "mreza-get-linija-tacke")]]

    def run(job):
        rid, kind, endpoint = job
        error = None
        for attempt in range(2):
            try:
                return fetcher.get(f"/{endpoint}?linija={rid}", f"{rid}-{kind}.json"), None
            except Exception as exc:
                error = str(exc)
                if attempt == 0:
                    time.sleep(.5)
        return None, {"routeId": rid, "kind": kind, "url": base+f"/{endpoint}?linija={rid}", "error": error}

    with ThreadPoolExecutor(max_workers=3) as pool:
        pending = [pool.submit(run, job) for job in jobs]
        for i, future in enumerate(as_completed(pending), 1):
            record, error = future.result()
            if record:
                records.append(record)
            if error:
                errors.append(error)
            if i % 50 == 0:
                print(f"Read {i}/{len(jobs)} route responses; errors: {len(errors)}", flush=True)
    manifest = {"baseUrl": base, "responses": sorted(records, key=lambda r: r["file"]), "errors": errors}
    (out / "fetch-manifest.json").write_bytes(encoded(manifest)+b"\n")
    return manifest


def compare(baseline, out, manifest):
    files = [baseline / name for name in ("stations.json", "lines.json", "line_lines.json")]
    checksums = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    saved_stops = list(json.loads(files[0].read_text()).values())
    by_id = {s["stop_id"]: s for s in saved_stops}
    by_name = {}
    for s in saved_stops:
        by_name.setdefault(name_key(s["stop_name"]), []).append(s)
    old_routes = {r["id"]: r for r in json.loads(files[1].read_text())}
    old_paths = {r["line_id"]: r for r in json.loads(files[2].read_text())}
    parser = NetworkParser()
    parser.feed((out / "raw/network.html").read_text())
    current_routes = parser.routes
    additions, labels, changes = {}, {}, []
    failures = list(manifest["errors"])
    stop_routes_checked, shape_routes_checked, partial_routes = 0, 0, []
    for rid, route in sorted(current_routes.items(), key=lambda x: int(x[0])):
        stop_failure = any(e["routeId"] == rid and e.get("kind") == "stops" for e in failures)
        shape_failure = any(e["routeId"] == rid and e.get("kind") == "shape" for e in failures)
        if stop_failure:
            continue
        try:
            stops = parse_stops((out / f"raw/{rid}-stops.json").read_bytes())
            shape = [] if shape_failure else parse_shape((out / f"raw/{rid}-shape.json").read_bytes())
        except Exception as exc:
            failures.append({"routeId": rid, "error": str(exc)})
            continue
        stop_routes_checked += 1
        if not shape_failure:
            shape_routes_checked += 1
        else:
            partial_routes.append({"routeId": rid, "displayNumber": route["text"], "checked": "stops_only", "reason": "shape_request_failed"})
        path = old_paths.get(rid)
        old_ids = path["stops"] if path else []
        old_set = set(old_ids)
        old_shape = [[p["lon"], p["lat"]] for p in path["shapes"]] if path else []
        delta = ({"changed": False, "comparisonUnavailable": True, "classification": "shape_request_failed"}
                 if shape_failure else shape_delta(old_shape, shape))
        added_to_route, unknown_to_route, live_ordered = {}, {}, []
        # Reproduce only the scraper's display ordering/deduplication, in memory.
        # Never use this inferred order to mutate the saved sequence.
        for s in stops:
            point = s["coordinates"]
            s["shapeVertexIndex"] = min(range(len(shape)), key=lambda i: distance(point, shape[i])) if shape else None
        stops.sort(key=lambda s: s["shapeVertexIndex"] if s["shapeVertexIndex"] is not None else 0)
        seen = {}
        for s in stops:
            key = name_key(s["name"])
            vertex = s["shapeVertexIndex"] or 0
            if any(abs(vertex-prev) <= max(1, len(shape)*.05) for prev in seen.get(key, [])):
                continue
            seen.setdefault(key, []).append(vertex)
            candidates = by_name.get(key, [])
            nearest = sorted((distance(s["coordinates"], [old["stop_lon"], old["stop_lat"]]), old["stop_id"]) for old in saved_stops)
            match = candidates[0]["stop_id"] if len(candidates) == 1 else None
            method = "saved_name" if match is not None else None
            if match is None and nearest[0][0] <= 40 and (len(nearest) == 1 or nearest[1][0]-nearest[0][0] >= 5):
                match, method = nearest[0][1], "coordinate_only_label_difference"
                label_key = (s["name"], match)
                entry = labels.setdefault(label_key, {"currentName": s["name"], "savedName": by_id[match]["stop_name"],
                    "savedStopId": match, "coordinates": s["coordinates"], "distanceM": round(nearest[0][0], 1), "routes": set()})
                entry["routes"].add(route["text"])
            record = {**s, "savedStopId": match, "matchMethod": method,
                      "nearestSavedStop": {"id": nearest[0][1], "name": by_id[nearest[0][1]]["stop_name"], "distanceM": round(nearest[0][0], 1)}}
            live_ordered.append(record)
            if match is None:
                point_key = (key, round(s["coordinates"][0], 6), round(s["coordinates"][1], 6))
                entry = additions.setdefault(point_key, {**record, "routes": set()})
                entry["routes"].add(route["text"])
                unknown_to_route[point_key] = record
            elif match not in old_set:
                added_to_route[match] = record
        old_occurrence_counts = Counter(old_ids)
        new_occurrence_counts = Counter(s["savedStopId"] for s in live_ordered if s["savedStopId"] is not None)
        removed = [{"savedStopId": sid, "name": by_id[sid]["stop_name"]} for sid in sorted(old_set-set(new_occurrence_counts))]
        if delta["changed"] or added_to_route or unknown_to_route or removed or rid not in old_routes:
            changes.append({"routeId": rid, "displayNumber": route["text"], "currentTitle": route["title"],
                            "savedTitle": old_routes.get(rid, {}).get("title"),
                            "hasSavedPath": path is not None, "geometry": delta,
                            "addedKnownStops": list(added_to_route.values()), "unknownStopCandidates": list(unknown_to_route.values()),
                            "savedStopsNotReturned": removed,
                            "savedOccurrenceCount": sum(old_occurrence_counts.values()), "currentDeduplicatedStopCount": len(live_ordered),
                            "currentStopsInShapeOrder": live_ordered})
    def serializable(items):
        return [{**v, "routes": sorted(v["routes"])} for v in items]
    new_stops = sorted(serializable(additions.values()), key=lambda s: (s["name"], s["coordinates"]))
    report = {"auditDate": out.name, "baselineChecksums": checksums, "sourceBaseUrl": manifest["baseUrl"],
              "counts": {"savedRoutes": len(old_routes), "currentRoutes": len(current_routes),
                         "checkedRouteResponses": len(manifest["responses"])-1, "failedRoutesOrResponses": len(failures),
                         "routesWithStopsChecked": stop_routes_checked,
                         "routesWithStopsAndShapeChecked": shape_routes_checked,
                         "newRouteIds": len(set(current_routes)-set(old_routes)),
                         "changedRoutes": len(changes), "changedShapes": sum(c["geometry"]["changed"] for c in changes),
                         "extensionCandidates": sum(c["geometry"].get("classification") == "endpoint_extension_candidate" for c in changes),
                         "newStopCandidates": len(new_stops), "coordinateMatchedLabelDifferences": len(labels)},
              "newRoutes": [r for rid, r in current_routes.items() if rid not in old_routes],
              "routesNotListed": [r for rid, r in old_routes.items() if rid not in current_routes],
              "newStopCandidates": new_stops, "coordinateMatchedLabelDifferences": serializable(labels.values()),
              "routeChanges": changes, "failures": failures, "partialRouteComparisons": partial_routes,
              "limitations": ["The baseline scraper merged opposite platforms by name; their original individual coordinates are lost.",
                              "Names may have been manually corrected; coordinate-only label differences are not asserted to be new stops.",
                              "A new-stop candidate means absent by saved name and no unambiguous coordinate match within 40m; manual review is required.",
                              "Geometry growth with a moved endpoint is an extension candidate, not proof of current operating schedules.",
                              "The source index can retain stale titles and does not establish service direction from polyline order.",
                              "Only public network GET requests were made; no source/catalog/matching data was modified."]}
    (out / "comparison.json").write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n")
    for path in files:
        assert hashlib.sha256(path.read_bytes()).hexdigest() == checksums[path.name], "Baseline changed during audit"
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE)
    p.add_argument("--base-url", default=DEFAULT_BASE)
    p.add_argument("--reuse", action="store_true", help="Compare archived responses without network requests")
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    manifest_path = args.out / "fetch-manifest.json"
    if not args.reuse and manifest_path.exists():
        raise SystemExit("This audit already has archived evidence. Use --reuse or a new output directory.")
    manifest = json.loads(manifest_path.read_text()) if args.reuse else fetch(args.out, args.base_url)
    if args.reuse:
        for record in manifest["responses"]:
            if not archived_response_matches(record, (args.out / record["file"]).read_bytes()):
                raise ValueError("Archived response changed: " + record["file"])
    report = compare(args.baseline, args.out, manifest)
    print(json.dumps(report["counts"], indent=2), flush=True)


if __name__ == "__main__":
    main()
