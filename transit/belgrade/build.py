"""Build the offline Belgrade selector, line list and compact map from pinned inputs."""
import argparse
import csv
import hashlib
import io
import json
from collections import Counter, defaultdict
from pathlib import Path
import re
import urllib.request
from zipfile import ZipFile

BASE = Path(__file__).resolve().parent
SRC = BASE / "sources"
DEST = BASE.parents[1] / "public/network/belgrade"


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def rows(archive, table):
    with archive.open(table + ".txt") as stream:
        yield from csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig", newline=""))


def point(lon, lat):
    p = [round(float(lon), 6), round(float(lat), 6)]
    if not (19 < p[0] < 22 and 43 < p[1] < 46):
        raise ValueError(f"Unexpected Belgrade coordinates {p}")
    return p


def simplify(points, metres=3):
    """Douglas-Peucker in a local metre projection. Retain endpoints and bends."""
    xy = [(x * 79000, y * 111195) for x, y in points]
    keep = {0, len(points)-1}
    stack = [(0, len(points)-1)]
    while stack:
        lo, hi = stack.pop()
        ax, ay = xy[lo]
        dx, dy = xy[hi][0]-ax, xy[hi][1]-ay
        length = dx*dx + dy*dy
        worst, split = metres**2, None
        for i in range(lo + 1, hi):
            x, y = xy[i][0]-ax, xy[i][1]-ay
            t = max(0, min(1, (x*dx + y*dy)/length)) if length else 0
            error = (x-dx*t)**2 + (y-dy*t)**2
            if error > worst:
                worst, split = error, i
        if split is not None:
            keep.add(split)
            stack.extend(((lo, split), (split, hi)))
    return [points[i] for i in sorted(keep)]


def classification(row):
    if row["route_short_name"] in {"EKO1", "EKO2"}:
        return "electric_bus"
    if row["route_short_name"] in {"A1", "E2", "E6", "E9"}:
        return "minibus"
    return {"3": "bus", "0": "tram", "11": "trolleybus"}[row["route_type"]]


def patterns(z):
    """Group departures by the complete path, including repeated visits."""
    trips = {r["trip_id"]: (r["route_id"], r["direction_id"], r["shape_id"]) for r in rows(z, "trips")}
    visits = defaultdict(list)
    with z.open("stop_times.txt") as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
        header = next(reader)
        tid, seq, sid = (header.index(key) for key in ("trip_id", "stop_sequence", "stop_id"))
        for r in reader:
            if not r:
                continue
            visits[r[tid]].append((int(r[seq]), r[sid]))
    if visits.keys() != trips.keys():
        raise ValueError("Inconsistent GTFS trip IDs")
    unique = set()
    for trip, stops in visits.items():
        ordered = sorted(stops)
        if any(a[0] == b[0] for a, b in zip(ordered, ordered[1:])):
            raise ValueError("Duplicate sequence on " + trip)
        unique.add((*trips[trip], tuple(s for _, s in ordered)))
    return sorted(unique)


def load_gtfs(z, stops, routes, paths):
    for row in rows(z, "stops"):
        sid = row["stop_id"]
        value = (row["stop_name"].strip(), point(row["stop_lon"], row["stop_lat"]),
                 row["stop_code"], "provider_stop")
        if stops.setdefault(sid, value) != value:
            raise ValueError(f"Conflicting shared stop {sid}")
    for row in rows(z, "routes"):
        rid = row["route_id"]
        if rid in routes:
            raise ValueError("Duplicate route " + rid)
        routes[rid] = (row["route_short_name"].strip(), row["route_long_name"].strip(),
                       classification(row), "#" + row["route_color"])
    groups = patterns(z)
    shapes = defaultdict(list)
    for row in rows(z, "shapes"):
        shapes[row["shape_id"]].append((int(row["shape_pt_sequence"]),
                                       point(row["shape_pt_lon"], row["shape_pt_lat"])))
    for rid, direction, shape, visits in groups:
        geometry = simplify([p for _, p in sorted(shapes[shape])])
        paths[rid].append((direction, visits, geometry))


def supplement(stops, routes, paths, extra):
    with (SRC / "points.csv").open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            key = row["key"]
            sid = "local-" + key
            stops[sid] = (row["name"], point(row["longitude"], row["latitude"]),
                          key if key.isdigit() else None, "approximate_point")
    by_code = {v[2]: sid for sid, v in stops.items() if v[2]}
    if len(by_code) != sum(bool(v[2]) for v in stops.values()):
        raise ValueError("Review ambiguous public stop codes")
    missing = extra["860Š"]
    rid = missing["routeId"]
    if paths[rid] or routes[rid][0] != "860Š":
        raise ValueError("Review manual 860Š stop lists against the updated feed")
    for direction, codes in enumerate(missing["stopCodes"]):
        paths[rid].append((str(direction), [by_code[c] for c in codes.split()], []))
    routes["vrabac"] = ("Vrabac", "Obilićev venac – Kneza Mihaila – Kosančićev venac – Obilićev venac",
                         "electric_bus", "#158158")
    paths["vrabac"].append(("0", ["local-" + s for s in extra["Vrabac"]["stops"].split()], []))
    for key, pattern in extra["BG Voz"]["corridors"].items():
        visits = ["local-" + s for s in pattern.split()]
        rid = "rail-" + key
        title = stops[visits[0]][0] + "–" + stops[visits[-1]][0]
        routes[rid] = ("BG Voz " + title, title, "bg_voz", "#975ac7")
        paths[rid].extend([("0", visits, []), ("1", visits[::-1], [])])


def build(download=False):
    feeds = json.loads((SRC / "feeds.json").read_text(encoding="utf-8"))
    extra = json.loads((SRC / "exceptions.json").read_text(encoding="utf-8"))
    stops, routes, paths = {}, {}, defaultdict(list)
    for name, info in feeds.items():
        file = SRC / (name + ".zip")
        if download and not file.exists():
            with urllib.request.urlopen(info["url"], timeout=90) as stream:
                data = stream.read()
            if sha(data) != info["sha256"]:
                raise ValueError(f"Unexpected download for {name}")
            file.write_bytes(data)
        if sha(file.read_bytes()) != info["sha256"]:
            raise ValueError(f"Checksum mismatch for {name}")
        with ZipFile(file) as z:
            if next(rows(z, "feed_info"))["feed_version"] != info["version"]:
                raise ValueError(f"Unexpected version of {name}")
            load_gtfs(z, stops, routes, paths)
    supplement(stops, routes, paths, extra)
    if set(routes) != set(paths):
        raise ValueError("Review missing routes or patterns")
    credits = {
        "publisher": "Grad Beograd – Sekretarijat za javni prevoz",
        "license": "https://data.gov.rs/sr/terms/",
        "feeds": feeds,
        "changes": "Merged identical stops, grouped trips by path, simplified shapes, added service and station data.",
        "points": "© OpenStreetMap contributors, https://www.openstreetmap.org/copyright",
        "notices": extra["notices"],
    }
    common = dict(schemaVersion=1, networkId="belgrade", attribution=credits)
    selector = dict(stations=[], routes=[], routeVariants=[])
    compact = dict(stations=[], lines=[])
    lines = []
    for sid, (name, xy, code, precision) in sorted(stops.items()):
        station_id = "belgrade:stop:" + sid
        search = name.lower().translate(str.maketrans({"ć":"c","č":"c","š":"s","ž":"z","đ":"dj"}))
        search = re.sub("[^a-z0-9]+", " ", search + " " + (code or "")).strip()
        if sid == "local-centar":
            search += " prokop"
        selector["stations"].append(dict(id=station_id, name=name, searchText=search, stopCode=code,
                                         cityName="Beograd", identityPrecision=precision, coordinates=xy))
        compact["stations"].append([station_id, name, xy, [], False, search, code, None])
    def order(rid):
        return [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", routes[rid][0])]
    for rid in sorted(routes, key=order):
        number, name, mode, color = routes[rid]
        route_id = "belgrade:route:" + rid
        lines.append(dict(number=number, title=name, mode=mode, routeId=route_id))
        variants = []
        for direction, sequence, geom in paths[rid]:
            sig = sha(encode(sequence).encode())[:12]
            vid = f"belgrade:variant:{rid}:{direction}:{sig}"
            if vid in variants or not sequence or any(s not in stops for s in sequence):
                raise ValueError(f"Review duplicate or invalid variant {vid}")
            variants.append(vid)
            visits = ["belgrade:stop:" + s for s in sequence]
            selector["routeVariants"].append(dict(id=vid, routeId=route_id, directionId=direction,
                stops=[dict(stationId=s, sequence=i) for i, s in enumerate(visits)]))
            title = stops[sequence[0]][0] + " → " + stops[sequence[-1]][0]
            if sequence[0] == sequence[-1]:
                title = name
            compact["lines"].append([vid, number, title, color, geom, [[s, None] for s in visits],
                                     [number], direction, mode, route_id])
        selector["routes"].append(dict(id=route_id, displayNumber=number, name=name, mode=mode, variantIds=variants))
    version = "belgrade-" + sha(encode([common, selector, compact, lines]).encode())[:24]
    common["version"] = version
    files = {
        "stations.json": encode({**common, **selector}) + "\n",
        "catalog.js": "window.busNetwork=" + encode({**common, **compact}) + ";\n",
        "lines.json": encode({**common, "lines": lines}) + "\n",
    }
    if len(files["stations.json"].encode()) >= 20_000_000:
        raise ValueError("Selector exceeds PocketBase limit")
    audit = dict(version=version, stops=len(stops), modes=Counter(l["mode"] for l in lines),
                 routes=len(routes), variants=len(compact["lines"]),
                 withoutGeometry=[l[0] for l in compact["lines"] if not l[4]],
                 files={name:dict(bytes=len(data.encode()), sha256=sha(data.encode())) for name, data in files.items()})
    return files, json.dumps(audit, ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="Fetch absent pinned ZIPs and verify checksums")
    parser.add_argument("--check", action="store_true", help="Verify checked-in outputs without writing them")
    args = parser.parse_args()
    files, audit = build(args.download)
    artifacts = {DEST / n: text for n, text in files.items()}
    artifacts[BASE / "report.json"] = audit
    for path, text in artifacts.items():
        if args.check:
            if path.read_bytes() != text.encode():
                raise SystemExit(f"Outdated {path}")
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            temp = path.with_suffix(path.suffix + ".tmp")
            temp.write_bytes(text.encode())
            temp.replace(path)
    print(audit)
