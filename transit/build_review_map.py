#!/usr/bin/env python3
"""Review GPS lookup IDs for the saved stops with unresolved platform identity."""

from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def build(out=ROOT / "maps"):
    catalog_raw = (ROOT / "generated/catalog.json").read_bytes()
    catalog = json.loads(catalog_raw)
    report = json.loads((ROOT / "generated/report.json").read_text())
    if catalog["version"] != report["version"]:
        raise ValueError("Catalog/report versions differ")
    stations = {s["id"]: s for s in catalog["stations"]}
    source_stops = {s["id"]: s for s in catalog["sourceStops"]}
    routes = {r["id"]: r for r in catalog["routes"]}
    occurrence_issues = defaultdict(list)
    for issue in report["unresolvedOccurrences"]:
        occurrence_issues[(issue["routeVariantId"], issue["sequence"])].append(issue)
    affected = defaultdict(list)
    shapes = []
    for variant in catalog["routeVariants"]:
        label = routes[variant["routeId"]]["displayNumber"]
        geometry = variant["geometry"]["coordinates"]
        if len(geometry) > 1:
            shapes.append({"label": label, "coordinates": [[round(p[0], 6), round(p[1], 6)] for p in geometry]})
        for occurrence in variant["stops"]:
            if occurrence["resolution"] == "unresolved":
                issue = occurrence_issues[(variant["id"], occurrence["sequence"])][0]
                affected[occurrence["sourceStopId"]].append({"route": label, "variantId": variant["id"],
                    "sequence": occurrence["sequence"], "reason": issue["reason"]})
    points = []
    for station in catalog["stations"]:
        if station["nsmartId"] is not None:
            continue
        source = source_stops[station["id"]]
        ids = source["nsmartIds"]
        candidates = [{"id": i, "name": stations[f"nsmart:station:{i}"]["name"],
                       "coordinates": stations[f"nsmart:station:{i}"]["coordinates"],
                       "distanceM": source["nsmartMatches"][index]["distanceM"]} for index, i in enumerate(ids)]
        points.append({"id": station["id"], "sourceStopId": source["sourceStopId"], "name": station["name"],
                       "coordinates": station["coordinates"], "category": source["nsmartMatchMethod"],
                       "nsmartIds": ids, "nsmartMatches": source["nsmartMatches"], "nsmartMatchMethod": source["nsmartMatchMethod"],
                       "candidates": candidates, "occurrences": affected[station["id"]],
                       "routes": sorted({o["route"] for o in affected[station["id"]]}),
                       "reasons": dict(Counter(o["reason"] for o in affected[station["id"]]))})
    missing = [p for p in points if p["coordinates"] is None]
    if missing:
        raise ValueError("A stop lacks coordinates; include it explicitly before calling the map complete")
    assert len(points) == catalog["counts"]["fallbackStations"]
    assert sum(len(p["occurrences"]) for p in points) == catalog["counts"]["unresolvedOccurrences"]
    dataset = {"version": catalog["version"], "catalogSha256": hashlib.sha256(catalog_raw).hexdigest(),
               "points": points, "shapes": shapes,
               "counts": dict(Counter(p["category"] for p in points))}
    out.mkdir(parents=True, exist_ok=True)
    # The entire dataset and pinned Leaflet runtime are embedded; no file fetch is required.
    template = (ROOT / "map-template.html").read_text()
    runtime = (ROOT / "map-assets/leaflet.js").read_text().replace("//# sourceMappingURL=leaflet.js.map", "")
    css = (ROOT / "map-assets/leaflet.css").read_text()
    html = template.replace("__LEAFLET_CSS__", css).replace("__LEAFLET_JS__", runtime).replace(
        "__LEAFLET_LICENSE__", (ROOT / "map-assets/LICENSE").read_text()).replace(
        "__MAP_DATA__", json.dumps(dataset, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c"))
    html = html.replace("__STOP_COUNT__", str(len(points))).replace("__RADIUS_COUNT__", str(dataset["counts"].get("gps_radius",0))).replace(
        "__FALLBACK_COUNT__", str(dataset["counts"].get("gps_nearest_fallback",0)))
    (out / "unmatched-stops.html").write_text(html)
    (out / "unmatched-stops.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": p["coordinates"]},
         "properties": {k: v for k, v in p.items() if k != "coordinates"}} for p in points]}, ensure_ascii=False, indent=2)+"\n")
    with (out / "unmatched-stops.csv").open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["source_stop_id", "name", "longitude", "latitude", "lookup_method", "nsmart_ids", "routes", "unresolved_occurrences"])
        for point in points:
            writer.writerow([point["sourceStopId"], point["name"], *point["coordinates"], point["category"],
                ";".join(str(c["id"]) for c in point["candidates"]), ";".join(point["routes"]), len(point["occurrences"])])
    print(json.dumps({"map": str(out / "unmatched-stops.html"), "points": len(points), **dataset["counts"]}, indent=2))


if __name__ == "__main__":
    build()
