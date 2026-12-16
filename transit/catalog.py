#!/usr/bin/env python3
"""Offline Novi Sad catalog builder, SQLite cache, and PocketBase publisher (stdlib only)."""

import argparse
import collections
from contextlib import closing
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import unicodedata
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent
SCHEMA = 1
# Bump when reconciliation/serialization rules change, even with identical inputs.
PIPELINE = 3
NSMART_LOOKUP_RADIUS_M = 200
NSMART_NEAREST_TIE_M = 10
FILES = ("jgsp-stations.json", "jgsp-lines.json", "jgsp-route-paths.json",
         "jgsp-route-groups.json", "nsmart-cities-extended.json")
CYRILLIC = dict(zip(
    "абвгдђежзијклљмнњопрстћуфхцчџш",
    ("a", "b", "v", "g", "d", "dj", "e", "z", "z", "i", "j", "k", "l", "lj",
     "m", "n", "nj", "o", "p", "r", "s", "t", "c", "u", "f", "h", "c", "c", "dz", "s")))


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def search_text(value):
    value = "".join(CYRILLIC.get(c, c) for c in value.lower()).replace("đ", "dj").replace("ð", "dj")
    value = unicodedata.normalize("NFKD", value)
    return " ".join(re.sub(r"[^a-z0-9]+", " ", value.encode("ascii", "ignore").decode()).split())


def name_key(value):
    return search_text(value).replace(" ", "")


def coordinate(lat, lon):
    lat, lon = float(lat), float(lon)
    if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("Invalid WGS84 coordinate")
    return None if lat == lon == 0 else [lon, lat]


def distance(a, b):
    """Haversine distance in metres; GeoJSON coordinate order throughout."""
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 6371008.8 * 2 * math.asin(min(1, math.sqrt(h)))


def gps_lookup(point, provider_stations):
    """Announcement request targets, deliberately independent of station identity.

    Keep all IDs in the nearby radius. Where the old provider snapshot has no
    nearby stop, return the nearest distance group with an explicit fallback tag.
    """
    ranked = sorted((distance(point, s["coordinates"]), s["nsmartId"])
                    for s in provider_stations if point is not None and s["coordinates"] is not None)
    if not ranked:
        return {"nsmartIds": [], "nsmartMatches": [], "nsmartMatchMethod": "unavailable"}
    nearby = [(d, i) for d, i in ranked if d <= NSMART_LOOKUP_RADIUS_M]
    method = "gps_radius" if nearby else "gps_nearest_fallback"
    selected = nearby or [(d, i) for d, i in ranked if d <= ranked[0][0]+NSMART_NEAREST_TIE_M]
    return {"nsmartIds": [i for d, i in selected],
            "nsmartMatches": [{"nsmartId": i, "distanceM": round(d, 2)} for d, i in selected],
            "nsmartMatchMethod": method}


def project(point, shape):
    """Closest segment projection, retaining along-shape position for later clipping."""
    if len(shape) < 2 or point is None:
        return None
    scale_x = 111195 * math.cos(math.radians(point[1]))
    scale_y = 111195
    best, travelled = None, 0.0
    for i, (a, b) in enumerate(zip(shape, shape[1:])):
        ax, ay = (a[0]-point[0])*scale_x, (a[1]-point[1])*scale_y
        bx, by = (b[0]-point[0])*scale_x, (b[1]-point[1])*scale_y
        dx, dy = bx-ax, by-ay
        t = max(0, min(1, -(ax*dx+ay*dy)/(dx*dx+dy*dy))) if dx or dy else 0
        lateral = math.hypot(ax+t*dx, ay+t*dy)
        segment_length = distance(a, b)
        if best is None or lateral < best[0]:
            best = (lateral, {"segmentIndex": i, "fraction": round(t, 6),
                              "distanceAlongShapeM": round(travelled+t*segment_length, 2),
                              "distanceFromShapeM": round(lateral, 2)})
        travelled += segment_length
    return best[1]


def unique(items, key, label):
    result = {}
    for item in items:
        value = item[key]
        if value in result:
            raise ValueError(f"Duplicate {label}: {value}")
        result[value] = item
    return result


def reviewed_stop_codes(review, ns, source_hash):
    """Allow only explicitly reviewed codes backed by the pinned NSmart station."""
    if review is None:
        return {}
    if (not isinstance(review, dict) or not isinstance(review.get("reason"), str)
            or not review["reason"].strip() or not isinstance(review.get("codes"), dict)
            or not review["codes"]):
        raise ValueError("A stop code review needs codes and a reason")
    if review.get("nsmartSourceSha256") != source_hash:
        raise ValueError("NSmart source changed since the stop code review")
    codes = {}
    for key, code in review["codes"].items():
        if not re.fullmatch(r"[1-9][0-9]*", key) or int(key) not in ns:
            raise ValueError(f"Unknown NSmart stop code target {key}")
        slug = ns[int(key)].get("slugs") or ""
        if (not isinstance(code, str) or not re.fullmatch(r"[0-9]{4}[A-Z]{1,2}", code)
                or not slug.endswith("-" + code.lower())):
            raise ValueError(f"Stop code does not match NSmart slug for {key}")
        codes[int(key)] = code
    return codes


def build(source_dir=ROOT / "sources", overrides_path=ROOT / "overrides.json"):
    sources, data = [], {}
    for filename in FILES:
        raw = (source_dir / filename).read_bytes()
        sources.append({"file": filename, "sha256": hashlib.sha256(raw).hexdigest(),
                        "provider": "nsmart" if filename.startswith("nsmart") else "jgsp",
                        "snapshotDate": None})
        data[filename] = json.loads(raw)
    override_bytes = overrides_path.read_bytes()
    overrides = json.loads(override_bytes)
    inputs = {"schema": SCHEMA, "pipeline": PIPELINE, "sources": sources,
              "overridesSha256": hashlib.sha256(override_bytes).hexdigest()}
    version = "novi-sad-" + hashlib.sha256(encoded(inputs)).hexdigest()[:24]
    # Scraper stop IDs are locally generated. Scope them to the station snapshot so
    # a clean re-scrape cannot silently reuse a historical selection's identity.
    stop_namespace = overrides.get("sourceStopNamespace") or next(s["sha256"][:12] for s in sources if s["file"] == "jgsp-stations.json")
    if not re.fullmatch(r"[a-f0-9]{12}", stop_namespace):
        raise ValueError("Invalid persistent source stop namespace")
    network = data["nsmart-cities-extended.json"]
    ns = unique(network["stations"], "id", "NSmart station")
    codes = reviewed_stop_codes(overrides.get("reviewedStopCodes"), ns,
                                next(s["sha256"] for s in sources if s["provider"] == "nsmart"))
    source_stops = unique(data["jgsp-stations.json"].values(), "stop_id", "scraper stop")
    source_lines = unique(data["jgsp-lines.json"], "id", "scraper route")
    paths = unique(data["jgsp-route-paths.json"], "line_id", "route path")
    if set(paths) - set(source_lines):
        raise ValueError("Route path references an unknown line")
    cities = unique(network["cities"], "id", "city")
    by_name = collections.defaultdict(list)
    stations = []
    for sid, station in sorted(ns.items()):
        if station["city_id"] not in cities:
            raise ValueError(f"Station {sid} references an unknown city")
        coords = station["coordinates"]
        stations.append({"id": f"nsmart:station:{sid}", "nsmartId": sid, "name": station["name"].strip(),
                         "coordinates": coordinate(coords["latitude"], coords["longitude"]),
                         "cityId": f"nsmart:city:{station['city_id']}", "cityName": station["city_name"],
                         "identityPrecision": "provider_stop", "stopCode": codes.get(sid), "parentStationId": None,
                         "platformLabel": None, "status": "snapshot", "aliases": [],
                         "searchText": search_text(station["name"] + " " + station["city_name"] + " " + str(sid))})
        by_name[name_key(station["name"])].append(sid)
    station_by_id = {s["nsmartId"]: s for s in stations}

    crosswalk = []
    for sid, stop in sorted(source_stops.items()):
        point = coordinate(stop["stop_lat"], stop["stop_lon"])
        candidates = [i for i in by_name[name_key(stop["stop_name"])]
                      if point and station_by_id[i]["coordinates"] and distance(point, station_by_id[i]["coordinates"]) <= 500]
        method = "normalized_name_and_proximity" if candidates else "none"
        # A close, isolated coordinate anchor can supply an alias, but is never a verified identity.
        if not candidates and point:
            near = sorted((distance(point, s["coordinates"]), s["nsmartId"]) for s in stations if s["coordinates"])
            if near and near[0][0] <= 10 and (len(near) == 1 or near[1][0] - near[0][0] >= 8):
                anchor = station_by_id[near[0][1]]
                candidates = [i for i in by_name[name_key(anchor["name"])]
                              if station_by_id[i]["coordinates"] and distance(point, station_by_id[i]["coordinates"]) <= 500]
                method = "coordinate_anchor_alias"
        override = overrides.get("stationCandidates", {}).get(str(sid))
        if override:
            if not override.get("reason") or not override.get("nsmartIds"):
                raise ValueError("A station override needs nsmartIds and a review reason")
            candidates, method = override["nsmartIds"], "reviewed_override"
        if any(i not in ns for i in candidates):
            raise ValueError(f"Unknown NSmart station in override for {sid}")
        crosswalk.append({"id": f"jgsp:stop:{stop_namespace}:{sid}", "sourceStopId": sid, "name": stop["stop_name"],
                          "coordinates": point, "zone": stop.get("zone"),
                          "sourceLocationType": stop.get("location_type"),
                          "nsmartCandidateIds": sorted(set(candidates)), "matchMethod": method,
                          "reviewReason": override["reason"] if override else None})
    if set(overrides.get("stationCandidates", {})) - {str(s) for s in source_stops}:
        raise ValueError("Station override refers to an unknown scraper stop")
    cw = {s["sourceStopId"]: s for s in crosswalk}
    routes, variants, issues, used_overrides = [], [], [], set()
    group_data = data["jgsp-route-groups.json"]
    groups = []
    memberships = collections.defaultdict(list)
    for group_key, group in sorted(group_data.items()):
        gid = "jgsp:group:" + group_key
        route_ids = sorted({str(line["id"]) for line in group["lines"]})
        if set(route_ids) - set(source_lines):
            raise ValueError(f"Unknown route in group {group_key}")
        groups.append({"id": gid, "sourceKey": group_key, "display": group["display"],
                       "serviceDayCodes": group["days"], "timetableCategoryCodes": group["rv"],
                       "routeIds": ["jgsp:route:"+i for i in route_ids]})
        for rid in route_ids:
            memberships[rid].append(gid)
    fallback_used = set()
    for rid, line in sorted(source_lines.items(), key=lambda item: int(item[0])):
        route_id, variant_id = f"jgsp:route:{rid}", f"jgsp:variant:{rid}"
        routes.append({"id": route_id, "sourceRouteId": rid, "displayNumber": line["text"],
                       "name": line["title"], "color": line.get("color"), "groupIds": memberships[rid],
                       "variantIds": [variant_id], "searchText": search_text(line["text"]+" "+line["title"])})
        path = paths.get(rid, {"stops": [], "shapes": []})
        stop_coordinates = path.get("stop_coordinates")
        if stop_coordinates is not None and len(stop_coordinates) != len(path["stops"]):
            raise ValueError("Route occurrence coordinate count mismatch")
        shape = [coordinate(p["lat"], p["lon"]) for p in path["shapes"]]
        if any(p is None for p in shape):
            raise ValueError(f"Zero coordinate in shape {rid}")
        occurrences = []
        projections = {}
        for sequence, stop_id in enumerate(path["stops"]):
            if stop_id not in cw:
                raise ValueError(f"Route {rid} references unknown stop {stop_id}")
            stop = cw[stop_id]
            key = f"{rid}:{sequence}"
            review = overrides.get("occurrences", {}).get(key)
            candidates = stop["nsmartCandidateIds"]
            ranked = []
            for candidate in candidates:
                if candidate not in projections:
                    projections[candidate] = project(station_by_id[candidate]["coordinates"], shape)
                projection = projections[candidate]
                if projection:
                    ranked.append((projection["distanceFromShapeM"], candidate, projection))
            ranked.sort(key=lambda x: (x[0], x[1]))
            selected, resolution, projection = None, "unresolved", None
            if review:
                selected = review["nsmartId"]
                if selected not in ns or not review.get("reason"):
                    raise ValueError(f"Invalid reviewed occurrence {key}")
                resolution = "reviewed"
                projection = project(station_by_id[selected]["coordinates"], shape)
                used_overrides.add(key)
            elif ranked and ranked[0][0] <= 35 and (len(ranked) == 1 or ranked[1][0]-ranked[0][0] >= 8):
                _, selected, projection = ranked[0]
                resolution = "inferred"
            if selected is None:
                fallback_used.add(stop_id)
                reason = ("no_candidate" if not candidates else "missing_geometry" if len(shape) < 2
                          else "no_candidate_coordinates" if not ranked else "candidate_off_shape" if ranked[0][0] > 35
                          else "platform_ambiguous")
                issues.append({"routeVariantId": variant_id, "sequence": sequence, "sourceStopId": stop["id"],
                               "sourceName": stop["name"], "reason": reason,
                               "nsmartCandidateIds": candidates,
                               "candidateProjections": [{"nsmartId": i, **p} for _, i, p in ranked]})
            occurrences.append({"sequence": sequence, "sourceStopId": stop["id"],
                                "stationId": f"nsmart:station:{selected}" if selected is not None else stop["id"],
                                "resolution": resolution, "matchMethod": "reviewed_override" if review else stop["matchMethod"],
                                "projection": projection, "reviewReason": review["reason"] if review else None})
            if stop_coordinates is not None:
                point = stop_coordinates[sequence]
                if coordinate(point[1], point[0]) is None:
                    raise ValueError("Invalid route occurrence coordinate")
                occurrences[-1]["sourceCoordinates"] = point
        # Never quietly fix the scraper's inferred ordering or collapse repeated occurrences.
        along = [o["projection"]["distanceAlongShapeM"] for o in occurrences if o["projection"]]
        monotonic = all(a <= b for a, b in zip(along, along[1:]))
        flags = []
        if rid not in paths:
            flags.append("missing_route_path")
        if not shape:
            flags.append("missing_geometry")
        if not monotonic:
            flags.append("non_monotonic_projections")
        if len(path["stops"]) != len(set(path["stops"])):
            flags.append("repeated_source_stops")
        if any(o["resolution"] == "unresolved" for o in occurrences):
            flags.append("unresolved_platforms")
        variants.append({"id": variant_id, "routeId": route_id, "directionId": None,
                         "sourceDirectionLabel": line["text"], "geometry": {"type": "LineString", "coordinates": shape},
                         "geometryLengthM": round(sum(distance(a, b) for a, b in zip(shape, shape[1:])), 2),
                         "orderQuality": "scraper_shape_sorted_unverified", "qualityFlags": flags,
                         "stops": occurrences})
    if set(overrides.get("occurrences", {})) != used_overrides:
        raise ValueError("Occurrence override refers to a missing route/sequence")
    # Keep every scraper stop available, including stops not referenced by a route snapshot.
    for stop in crosswalk:
        sid = stop["sourceStopId"]
        aliases = stop["nsmartCandidateIds"]
        for i in aliases:
            station_by_id[i]["aliases"].append(stop["name"])
        if sid in fallback_used or not aliases:
            stations.append({"id": stop["id"], "nsmartId": None, "name": stop["name"],
                             "coordinates": stop["coordinates"], "cityId": None, "cityName": None,
                             "identityPrecision": "scraper_name_collapsed", "stopCode": None,
                             "parentStationId": None, "platformLabel": None, "status": "snapshot", "aliases": [],
                             "searchText": search_text(stop["name"]),
                             "nsmartCandidateIds": aliases})
    for station in stations:
        station["aliases"] = sorted(set(station["aliases"]))
        station["searchText"] = search_text(" ".join([station["searchText"], *station["aliases"],
                                                      station["stopCode"] or ""]))
    provider_stations = list(station_by_id.values())
    lookup_by_point = {}
    for item in [*stations, *crosswalk]:
        key = tuple(item["coordinates"]) if item["coordinates"] is not None else None
        if key not in lookup_by_point:
            lookup_by_point[key] = gps_lookup(item["coordinates"], provider_stations)
        item.update(lookup_by_point[key])
    lookup_counts = {"sourceStopsWithIds": sum(bool(s["nsmartIds"]) for s in crosswalk),
                     "sourceStopsWithMultipleIds": sum(len(s["nsmartIds"]) > 1 for s in crosswalk),
                     "sourceStopsWithNearbyIds": sum(s["nsmartMatchMethod"] == "gps_radius" for s in crosswalk),
                     "sourceStopsWithNearestFallback": sum(s["nsmartMatchMethod"] == "gps_nearest_fallback" for s in crosswalk),
                     "sourceStopsWithoutIds": sum(not s["nsmartIds"] for s in crosswalk)}
    counts = {"stations": len(stations), "nsmartStations": len(ns), "sourceStops": len(crosswalk),
              "fallbackStations": len(stations)-len(ns), "routes": len(routes), "routeVariants": len(variants),
              "routeGroups": len(groups), "occurrences": sum(len(v["stops"]) for v in variants),
              "unresolvedOccurrences": len(issues),
              "inferredOccurrences": sum(o["resolution"] == "inferred" for v in variants for o in v["stops"]),
              "reviewedOccurrences": sum(o["resolution"] == "reviewed" for v in variants for o in v["stops"])}
    catalog = {"schemaVersion": SCHEMA, "pipelineVersion": PIPELINE, "version": version,
               "timezone": "Europe/Belgrade", "sources": sources, "overridesSha256": inputs["overridesSha256"],
               "counts": counts, "nsmartLookupPolicy": {"purpose": "nearby_bus_requests", "radiusM": NSMART_LOOKUP_RADIUS_M,
                   "nearestTieM": NSMART_NEAREST_TIE_M, "fallback": "nearest_distance_group"},
               "nsmartLookupCounts": lookup_counts, "sourceUpdates": overrides.get("sourceUpdates", []),
               "stations": sorted(stations, key=lambda s: s["id"]), "sourceStops": crosswalk,
               "cities": [{"id": f"nsmart:city:{c['id']}", "name": c["name"]} for c in sorted(cities.values(), key=lambda c: c["id"])],
               "routes": routes, "routeVariants": variants, "routeGroups": groups}
    report = {"version": version, "counts": counts, "nsmartLookupCounts": lookup_counts,
              "nsmartNearestFallbacks": [{"id": s["id"], "sourceStopId": s["sourceStopId"], "name": s["name"],
                                         "coordinates": s["coordinates"], "nsmartMatches": s["nsmartMatches"]}
                                        for s in crosswalk if s["nsmartMatchMethod"] == "gps_nearest_fallback"],
              "sourceMatchMethods": dict(collections.Counter(s["matchMethod"] for s in crosswalk)),
              "sourceStopsWithoutCandidates": [{"id": s["id"], "name": s["name"], "coordinates": s["coordinates"]}
                                               for s in crosswalk if not s["nsmartCandidateIds"]],
              "routeQuality": [{"id": v["id"], "displayNumber": v["sourceDirectionLabel"], "flags": v["qualityFlags"],
                                "occurrences": len(v["stops"]),
                                "unresolvedOccurrences": sum(o["resolution"] == "unresolved" for o in v["stops"])}
                               for v in variants if v["qualityFlags"]],
              "unresolvedOccurrences": issues,
              "limitations": ["NSmart snapshot date and current station activity are unknown.",
                              "Scraper IDs are generated locally and merge equal stop names across platforms.",
                              "Route order is inferred by the scraper; repeated/lap geometry projections may be ambiguous.",
                              "Automatic platform matches are inferred, not independently verified.",
                              "No timetabled trips, authoritative directions, or actual passenger GPS traces are supplied."]}
    if codes:
        report["stopCodeReview"] = {"count": len(codes), "reason": overrides["reviewedStopCodes"]["reason"]}
    validate(catalog)
    return catalog, report


def validate(catalog):
    if catalog.get("schemaVersion") != SCHEMA or not re.fullmatch(r"novi-sad-[a-f0-9]{24}", catalog.get("version", "")):
        raise ValueError("Unsupported catalog schema/version")
    if catalog.get("pipelineVersion") != PIPELINE or catalog.get("timezone") != "Europe/Belgrade":
        raise ValueError("Unsupported pipeline/timezone")
    if catalog.get("nsmartLookupPolicy") != {"purpose": "nearby_bus_requests", "radiusM": NSMART_LOOKUP_RADIUS_M,
                                           "nearestTieM": NSMART_NEAREST_TIE_M, "fallback": "nearest_distance_group"}:
        raise ValueError("Invalid NSmart lookup policy")
    stations = unique(catalog["stations"], "id", "station")
    routes = unique(catalog["routes"], "id", "route")
    variants = unique(catalog["routeVariants"], "id", "variant")
    source_stops = unique(catalog["sourceStops"], "id", "source stop")
    cities = unique(catalog["cities"], "id", "city")
    groups = unique(catalog["routeGroups"], "id", "route group")
    provider_stations = [s for s in stations.values() if s["nsmartId"] is not None]
    lookups = {}
    for item in [*stations.values(), *source_stops.values()]:
        point = tuple(item["coordinates"]) if item["coordinates"] is not None else None
        if point not in lookups:
            lookups[point] = gps_lookup(item["coordinates"], provider_stations)
        if any(item.get(key) != value for key, value in lookups[point].items()):
            raise ValueError("Invalid NSmart GPS lookup IDs, distances or method")
    lookup_counts = {"sourceStopsWithIds": sum(bool(s["nsmartIds"]) for s in source_stops.values()),
                     "sourceStopsWithMultipleIds": sum(len(s["nsmartIds"]) > 1 for s in source_stops.values()),
                     "sourceStopsWithNearbyIds": sum(s["nsmartMatchMethod"] == "gps_radius" for s in source_stops.values()),
                     "sourceStopsWithNearestFallback": sum(s["nsmartMatchMethod"] == "gps_nearest_fallback" for s in source_stops.values()),
                     "sourceStopsWithoutIds": sum(not s["nsmartIds"] for s in source_stops.values())}
    if catalog.get("nsmartLookupCounts") != lookup_counts:
        raise ValueError("Invalid NSmart lookup counts")
    for station in stations.values():
        if not station["name"].strip():
            raise ValueError("Empty station name")
        if station["nsmartId"] is not None and station["id"] != f"nsmart:station:{station['nsmartId']}":
            raise ValueError("NSmart ID mismatch")
        if station["nsmartId"] is not None and (station["identityPrecision"] != "provider_stop" or station["cityId"] not in cities):
            raise ValueError("Invalid NSmart station identity/city")
        if station["nsmartId"] is None and (station["id"] not in source_stops or station["identityPrecision"] != "scraper_name_collapsed"):
            raise ValueError("Invalid fallback station")
        if station["coordinates"] is not None:
            coordinate(station["coordinates"][1], station["coordinates"][0])
    for route in routes.values():
        if any(v not in variants or variants[v]["routeId"] != route["id"] for v in route["variantIds"]):
            raise ValueError("Invalid route variant reference")
        if any(g not in groups or route["id"] not in groups[g]["routeIds"] for g in route["groupIds"]):
            raise ValueError("Invalid route group reference")
    for group in groups.values():
        if any(r not in routes or group["id"] not in routes[r]["groupIds"] for r in group["routeIds"]):
            raise ValueError("Invalid group route reference")
    for source_stop in source_stops.values():
        if any(f"nsmart:station:{i}" not in stations for i in source_stop["nsmartCandidateIds"]):
            raise ValueError("Invalid NSmart crosswalk candidate")
    for variant in variants.values():
        if variant["routeId"] not in routes:
            raise ValueError("Invalid route reference")
        if variant["id"] not in routes[variant["routeId"]]["variantIds"]:
            raise ValueError("Unlisted route variant")
        if variant["directionId"] is not None or variant["orderQuality"] != "scraper_shape_sorted_unverified":
            raise ValueError("Unsupported direction/order guarantee")
        shape = variant["geometry"]["coordinates"]
        if variant["geometry"]["type"] != "LineString" or len(shape) == 1:
            raise ValueError("Invalid route geometry")
        for point in shape:
            if coordinate(point[1], point[0]) is None:
                raise ValueError("Zero shape coordinate")
        for index, stop in enumerate(variant["stops"]):
            if stop["sequence"] != index or stop["stationId"] not in stations or stop["sourceStopId"] not in source_stops:
                raise ValueError("Invalid stop occurrence reference or sequence")
            if stop["resolution"] not in ("inferred", "reviewed", "unresolved"):
                raise ValueError("Invalid match resolution")
            if "sourceCoordinates" in stop and coordinate(stop["sourceCoordinates"][1], stop["sourceCoordinates"][0]) is None:
                raise ValueError("Invalid occurrence source coordinate")
            if stop["resolution"] != "unresolved" and stations[stop["stationId"]]["nsmartId"] is None:
                raise ValueError("Resolved occurrence needs an NSmart station")
            ns_id = stations[stop["stationId"]]["nsmartId"]
            if stop["resolution"] == "unresolved" and (stop["stationId"] != stop["sourceStopId"] or ns_id is not None or stop["projection"] is not None):
                raise ValueError("Invalid unresolved occurrence")
            if stop["resolution"] == "inferred" and ns_id not in source_stops[stop["sourceStopId"]]["nsmartCandidateIds"]:
                raise ValueError("Inferred station absent from crosswalk")
            if stop["resolution"] == "reviewed" and not stop.get("reviewReason", "").strip():
                raise ValueError("Reviewed match requires a reason")
            p = stop["projection"]
            if p is not None and not (isinstance(p["segmentIndex"], int) and 0 <= p["segmentIndex"] < len(shape)-1
                                      and 0 <= p["fraction"] <= 1 and math.isfinite(p["fraction"])
                                      and math.isfinite(p["distanceAlongShapeM"]) and p["distanceAlongShapeM"] >= 0
                                      and math.isfinite(p["distanceFromShapeM"]) and p["distanceFromShapeM"] >= 0):
                raise ValueError("Invalid occurrence projection")
    occurrence_counts = collections.Counter(o["resolution"] for v in variants.values() for o in v["stops"])
    counts = {"stations": len(stations), "nsmartStations": sum(s["nsmartId"] is not None for s in stations.values()),
              "sourceStops": len(source_stops), "fallbackStations": sum(s["nsmartId"] is None for s in stations.values()),
              "routes": len(routes), "routeVariants": len(variants), "routeGroups": len(groups),
              "occurrences": sum(occurrence_counts.values()), "unresolvedOccurrences": occurrence_counts["unresolved"],
              "inferredOccurrences": occurrence_counts["inferred"], "reviewedOccurrences": occurrence_counts["reviewed"]}
    if counts != catalog["counts"]:
        raise ValueError("Incorrect catalog counts")


def atomic_write(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, name = tempfile.mkstemp(dir=path.parent, prefix=".catalog-")
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(raw)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def write_sqlite(catalog, path):
    validate(catalog)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, name = tempfile.mkstemp(dir=path.parent, prefix=".catalog-", suffix=".sqlite")
    os.close(handle)
    try:
        with closing(sqlite3.connect(name)) as db, db:
            db.executescript("""
                PRAGMA foreign_keys=ON;
                CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL);
                CREATE TABLE stations(id TEXT PRIMARY KEY, nsmart_id INTEGER UNIQUE, name TEXT NOT NULL,
                    search_text TEXT NOT NULL, longitude REAL, latitude REAL, payload TEXT NOT NULL);
                CREATE TABLE source_stops(id TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE routes(id TEXT PRIMARY KEY, display_number TEXT NOT NULL, payload TEXT NOT NULL);
                CREATE TABLE route_variants(id TEXT PRIMARY KEY, route_id TEXT NOT NULL REFERENCES routes(id), payload TEXT NOT NULL);
                CREATE TABLE route_stop_occurrences(variant_id TEXT NOT NULL REFERENCES route_variants(id),
                    sequence INTEGER NOT NULL, station_id TEXT NOT NULL REFERENCES stations(id),
                    source_stop_id TEXT NOT NULL REFERENCES source_stops(id), resolution TEXT NOT NULL, payload TEXT NOT NULL,
                    PRIMARY KEY(variant_id, sequence));
                CREATE INDEX occurrences_station ON route_stop_occurrences(station_id);
                CREATE INDEX station_name ON stations(search_text);
                CREATE TABLE station_nsmart_lookups(station_id TEXT NOT NULL REFERENCES stations(id),
                    nsmart_id INTEGER NOT NULL REFERENCES stations(nsmart_id), distance_m REAL NOT NULL,
                    method TEXT NOT NULL, PRIMARY KEY(station_id, nsmart_id));
                CREATE TABLE source_stop_nsmart_lookups(source_stop_id TEXT NOT NULL REFERENCES source_stops(id),
                    nsmart_id INTEGER NOT NULL REFERENCES stations(nsmart_id), distance_m REAL NOT NULL,
                    method TEXT NOT NULL, PRIMARY KEY(source_stop_id, nsmart_id));
                CREATE INDEX source_stop_lookup_provider ON source_stop_nsmart_lookups(nsmart_id);
            """)
            for key in ("version", "schemaVersion", "pipelineVersion", "timezone", "counts", "sources", "overridesSha256",
                        "sourceUpdates", "routeGroups", "cities", "nsmartLookupPolicy", "nsmartLookupCounts"):
                db.execute("INSERT INTO metadata VALUES (?,?)", (key, encoded(catalog[key]).decode()))
            for s in catalog["stations"]:
                coords = s["coordinates"] or [None, None]
                db.execute("INSERT INTO stations VALUES (?,?,?,?,?,?,?)", (s["id"], s["nsmartId"], s["name"], s["searchText"], *coords, encoded(s).decode()))
            db.executemany("INSERT INTO source_stops VALUES (?,?)", [(s["id"], encoded(s).decode()) for s in catalog["sourceStops"]])
            for table, items in (("station_nsmart_lookups", catalog["stations"]), ("source_stop_nsmart_lookups", catalog["sourceStops"])):
                db.executemany(f"INSERT INTO {table} VALUES (?,?,?,?)", [(s["id"], m["nsmartId"], m["distanceM"], s["nsmartMatchMethod"])
                                                                      for s in items for m in s["nsmartMatches"]])
            db.executemany("INSERT INTO routes VALUES (?,?,?)", [(r["id"], r["displayNumber"], encoded(r).decode()) for r in catalog["routes"]])
            for v in catalog["routeVariants"]:
                db.execute("INSERT INTO route_variants VALUES (?,?,?)", (v["id"], v["routeId"], encoded({k: value for k, value in v.items() if k != "stops"}).decode()))
                db.executemany("INSERT INTO route_stop_occurrences VALUES (?,?,?,?,?,?)", [(v["id"], o["sequence"], o["stationId"], o["sourceStopId"], o["resolution"], encoded(o).decode()) for o in v["stops"]])
            if db.execute("PRAGMA foreign_key_check").fetchall():
                raise ValueError("SQLite referential integrity failed")
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def publish(catalog_path, url, token, activate=True):
    raw = catalog_path.read_text()
    catalog = json.loads(raw)
    validate(catalog)
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1", "::1")):
        raise ValueError("Use HTTPS for remote publication")
    if not token:
        raise ValueError("Set PB_SUPERUSER_TOKEN; credentials never belong in the catalog")
    request = urllib.request.Request(url.rstrip("/") + "/api/findmybus/catalog/import",
                                     data=encoded({"catalogJson": raw, "activate": activate}), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": token})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("build")
    p.add_argument("--sources", type=Path, default=ROOT / "sources")
    p.add_argument("--overrides", type=Path, default=ROOT / "overrides.json")
    p.add_argument("--out", type=Path, default=ROOT / "generated")
    p = sub.add_parser("validate")
    p.add_argument("catalog", type=Path, nargs="?", default=ROOT / "generated/catalog.json")
    p = sub.add_parser("publish")
    p.add_argument("--url", required=True)
    p.add_argument("--catalog", type=Path, default=ROOT / "generated/catalog.json")
    p.add_argument("--stage-only", action="store_true")
    args = parser.parse_args()
    if args.command == "build":
        catalog, report = build(args.sources, args.overrides)
        write_sqlite(catalog, args.out / "catalog.sqlite")
        atomic_write(args.out / "report.json", json.dumps(report, ensure_ascii=False, indent=2).encode()+b"\n")
        atomic_write(args.out / "catalog.json", encoded(catalog)+b"\n")
        print(json.dumps({"version": catalog["version"], **catalog["counts"], "nsmartLookupCounts": catalog["nsmartLookupCounts"]}, indent=2))
    elif args.command == "validate":
        catalog = json.loads(args.catalog.read_text())
        validate(catalog)
        print("Valid:", catalog["version"])
    elif args.command == "publish":
        print(json.dumps(publish(args.catalog, args.url, os.environ.get("PB_SUPERUSER_TOKEN"), not args.stage_only), indent=2))


if __name__ == "__main__":
    main()
