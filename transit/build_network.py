"""Build the small public network layer bundled with all three clients."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def compact(catalog):
    def coord(point):
        return [round(v, 6) for v in point] if point else None

    routes = {r["id"]: r for r in catalog["routes"]}
    # Timetable groups distinguish services such as 5 and 5N, including routes
    # with overlapping membership. Do not derive groups by prefix matching.
    groups = {g["id"]: g["display"].split()[0] for g in catalog["routeGroups"]}
    return {
        "version": catalog["version"],
        "stations": [
            [s["id"], s["name"], coord(s["coordinates"]), [], False, s.get("searchText", ""),
             s.get("stopCode"), s.get("platformLabel")]
            for s in catalog["stations"]
        ],
        "lines": [
            [v["id"], r["displayNumber"], r["name"], r.get("color"),
             [coord(p) for p in (v["geometry"] or {}).get("coordinates", [])],
             [[s["stationId"], coord(s.get("sourceCoordinates"))] for s in v["stops"]],
             [groups[g] for g in r["groupIds"]], v.get("directionId")]
            for v in catalog["routeVariants"] for r in [routes[v["routeId"]]]
        ],
    }


def selector(catalog):
    """Only public picker fields. Same schema as the server, without geometry."""
    def keep(row, keys):
        return {k: row[k] for k in keys.split() if k in row}

    groups = {g["id"]: g["display"].split()[0] for g in catalog["routeGroups"]}
    return {
        **keep(catalog, "schemaVersion version"),
        "stations": [keep(s, "id name searchText stopCode platformLabel cityName identityPrecision coordinates")
                     for s in catalog["stations"]],
        "routes": [{**keep(r, "id displayNumber name variantIds"), "groups": [groups[g] for g in r["groupIds"]]}
                   for r in catalog["routes"]],
        "routeVariants": [
            {**keep(v, "id routeId directionId"), "stops": [keep(s, "stationId sequence") for s in v["stops"]]}
            for v in catalog["routeVariants"]
        ],
    }


def files(catalog):
    def encode(value):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

    return {
        "catalog.js": "window.busNetwork=" + encode(compact(catalog)) + ";\n",
        "stations.json": encode(selector(catalog)) + "\n",
    }


if __name__ == "__main__":
    source = ROOT / "transit/generated/catalog.json"
    dest = ROOT / "public/network"
    dest.mkdir(exist_ok=True, parents=True)
    for name, content in files(json.loads(source.read_text())).items():
        (dest / name).write_text(content)
