import copy
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import catalog


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.overrides = self.root / "overrides.json"
        self.overrides.write_text('{"stationCandidates":{},"occurrences":{}}')
        # One name-collapsed scraper stop, two distinct platforms 31m apart.
        self.data = {
            "jgsp-stations.json": {"EXAMPLE": {"stop_id": 1, "stop_name": "Železnička - Škola",
                "stop_lat": 45.005, "stop_lon": 19.0, "zone": "I", "location_type": "1"}},
            "jgsp-lines.json": [{"id": "1", "text": "1A", "title": "Outbound"},
                                {"id": "2", "text": "1B", "title": "Inbound"},
                                {"id": "3", "text": "2A", "title": "Missing path"}],
            "jgsp-route-paths.json": [
                {"line_id": "1", "stops": [1, 1], "shapes": [{"lat": 45, "lon": 19}, {"lat": 45.01, "lon": 19}]},
                {"line_id": "2", "stops": [1], "shapes": [{"lat": 45.01, "lon": 19.0004}, {"lat": 45, "lon": 19.0004}]}],
            "jgsp-route-groups.json": {"1": {"display": "Line 1", "days": ["R"], "rv": ["rvg"], "lines": [{"id": "1"}, {"id": "2"}]}},
            "nsmart-cities-extended.json": {"cities": [{"id": 72, "name": "Novi Sad"}], "stations": [
                {"id": 6532, "name": "Železnička - Škola", "coordinates": {"latitude": "45.005", "longitude": "19"}, "city_id": 72, "city_name": "Novi Sad"},
                {"id": 6533, "name": "Železnička - Škola", "coordinates": {"latitude": "45.005", "longitude": "19.0004"}, "city_id": 72, "city_name": "Novi Sad"}]} }

    def build(self):
        for filename, value in self.data.items():
            (self.root / filename).write_bytes(catalog.encoded(value))
        return catalog.build(self.root, self.overrides)

    def test_opposite_platforms_use_route_geometry_and_keep_repetitions(self):
        c, _ = self.build()
        a, b, missing = c["routeVariants"]
        self.assertEqual([o["stationId"] for o in a["stops"]], ["nsmart:station:6532"] * 2)
        self.assertEqual(b["stops"][0]["stationId"], "nsmart:station:6533")
        self.assertEqual([o["sequence"] for o in a["stops"]], [0, 1])
        self.assertIn("repeated_source_stops", a["qualityFlags"])
        self.assertIn("missing_route_path", missing["qualityFlags"])
        self.assertTrue(all(v["directionId"] is None for v in c["routeVariants"]))

    def test_tied_platforms_stay_unresolved(self):
        for point in self.data["jgsp-route-paths.json"][0]["shapes"]:
            point["lon"] = 19.0002
        c, report = self.build()
        o = c["routeVariants"][0]["stops"][0]
        self.assertEqual(o["resolution"], "unresolved")
        self.assertTrue(o["stationId"].startswith("jgsp:stop:"))
        self.assertIsNone(next(s for s in c["stations"] if s["id"] == o["stationId"])["nsmartId"])
        self.assertEqual(len(report["unresolvedOccurrences"]), 2)

    def test_missing_station_never_gets_a_nearest_but_unrelated_id(self):
        self.data["jgsp-stations.json"]["EXAMPLE"]["stop_name"] = "Different stop"
        self.data["jgsp-stations.json"]["EXAMPLE"]["stop_lon"] = 19.0002
        c, _ = self.build()
        self.assertEqual(c["sourceStops"][0]["nsmartCandidateIds"], [])
        self.assertTrue(all(o["resolution"] == "unresolved" for v in c["routeVariants"] for o in v["stops"]))
        # Nearby request IDs may include both, without claiming either as identity.
        self.assertEqual(set(c["sourceStops"][0]["nsmartIds"]), {6532, 6533})

    def test_gps_lookups_ignore_names_and_keep_all_nearby_ids(self):
        self.data["nsmart-cities-extended.json"]["stations"][1]["name"] = "Different label across the street"
        c, _ = self.build()
        stop = c["sourceStops"][0]
        self.assertEqual(stop["nsmartIds"], [6532, 6533])
        self.assertEqual(stop["nsmartMatchMethod"], "gps_radius")
        self.assertEqual(stop["nsmartMatches"][0], {"nsmartId":6532, "distanceM":0.0})
        self.assertGreater(stop["nsmartMatches"][1]["distanceM"], 30)

    def test_gps_nearest_fallback_keeps_ties_and_reports_distance(self):
        self.data["jgsp-stations.json"]["EXAMPLE"]["stop_lat"] = 45.02
        self.data["jgsp-stations.json"]["EXAMPLE"]["stop_lon"] = 19.0002
        c, report = self.build()
        stop = c["sourceStops"][0]
        self.assertEqual(stop["nsmartMatchMethod"], "gps_nearest_fallback")
        self.assertEqual(set(stop["nsmartIds"]), {6532, 6533})
        self.assertTrue(all(m["distanceM"] > 1600 for m in stop["nsmartMatches"]))
        self.assertEqual(report["nsmartLookupCounts"]["sourceStopsWithNearestFallback"], 1)

    def test_invalid_gps_ids_or_distances_fail_validation(self):
        c, _ = self.build()
        bad = copy.deepcopy(c)
        bad["sourceStops"][0]["nsmartIds"].pop()
        with self.assertRaisesRegex(ValueError, "GPS lookup"):
            catalog.validate(bad)
        c["sourceStops"][0]["nsmartMatches"][0]["distanceM"] = 999
        with self.assertRaisesRegex(ValueError, "GPS lookup"):
            catalog.validate(c)

    def test_reviewed_override_requires_existing_id_and_reason(self):
        self.overrides.write_text(json.dumps({"occurrences": {"1:0": {"nsmartId": 999, "reason": "review"}}}))
        with self.assertRaises(ValueError):
            self.build()
        self.overrides.write_text(json.dumps({"occurrences": {"1:0": {"nsmartId": 6533, "reason": "Checked platform in source"}}}))
        c, _ = self.build()
        self.assertEqual(c["routeVariants"][0]["stops"][0]["resolution"], "reviewed")

    def test_versions_reproducibility_and_fallback_identity(self):
        c, report = self.build()
        same, same_report = self.build()
        self.assertEqual(catalog.encoded(c), catalog.encoded(same))
        self.assertEqual(report, same_report)
        self.data["jgsp-stations.json"]["EXAMPLE"]["stop_name"] = "Replacement"
        updated, _ = self.build()
        self.assertNotEqual(c["version"], updated["version"])
        self.assertNotEqual(c["sourceStops"][0]["id"], updated["sourceStops"][0]["id"])

    def test_invalid_update_preserves_previous_sqlite(self):
        c, _ = self.build()
        path = self.root / "catalog.sqlite"
        catalog.write_sqlite(c, path)
        old = path.read_bytes()
        c["routeVariants"][0]["stops"][0]["stationId"] = "missing"
        with self.assertRaises(ValueError):
            catalog.write_sqlite(c, path)
        self.assertEqual(old, path.read_bytes())

    def test_search_serbian_scripts_accents_and_spaces(self):
        self.assertEqual(catalog.search_text("ЖЕЛЕЗНИЧКА — Школа"), catalog.search_text("Železnička - Škola"))
        self.assertEqual(catalog.search_text("  Љубљана Ђорђе Његош Џак  "), "ljubljana djordje njegos dzak")

    def test_duplicate_source_id_and_dangling_reference_fail(self):
        self.data["nsmart-cities-extended.json"]["stations"].append(copy.deepcopy(self.data["nsmart-cities-extended.json"]["stations"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.build()
        self.data["nsmart-cities-extended.json"]["stations"].pop()
        self.data["jgsp-route-paths.json"][0]["stops"].append(999)
        with self.assertRaisesRegex(ValueError, "unknown stop"):
            self.build()


class SuppliedSnapshotTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.c, cls.report = catalog.build()

    def test_preserves_every_nsmart_id_and_all_route_occurrences(self):
        source = json.loads((catalog.ROOT / "sources/nsmart-cities-extended.json").read_text())
        self.assertEqual({s["id"] for s in source["stations"]}, {s["nsmartId"] for s in self.c["stations"] if s["nsmartId"] is not None})
        paths = json.loads((catalog.ROOT / "sources/jgsp-route-paths.json").read_text())
        self.assertEqual(sum(len(p["stops"]) for p in paths), self.c["counts"]["occurrences"])
        self.assertEqual(len(self.c["routes"]), 196)
        self.assertEqual(len(self.c["sourceStops"]), 767)
        station = next(s for s in self.c["stations"] if s["nsmartId"] == 6532)
        self.assertEqual(station["name"], "Narodnog Fronta - Šekspirova")

    def test_checked_in_artifacts_match_source_checksums(self):
        self.assertEqual((catalog.ROOT / "generated/catalog.json").read_bytes(), catalog.encoded(self.c)+b"\n")
        for s in self.c["sources"]:
            self.assertEqual(s["sha256"], hashlib.sha256((catalog.ROOT / "sources" / s["file"]).read_bytes()).hexdigest())

    def test_sqlite_reference_integrity_and_reverse_station_lookup(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "catalog.sqlite"
            catalog.write_sqlite(self.c, path)
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
                self.assertEqual(db.execute("SELECT count(*) FROM stations WHERE nsmart_id IS NOT NULL").fetchone()[0], 973)
                self.assertGreater(db.execute("SELECT count(*) FROM route_stop_occurrences WHERE station_id='nsmart:station:6532'").fetchone()[0], 0)
                self.assertEqual(db.execute("SELECT count(DISTINCT source_stop_id) FROM source_stop_nsmart_lookups").fetchone()[0], 767)
                self.assertEqual(self.c["nsmartLookupCounts"]["sourceStopsWithoutIds"], 0)


if __name__ == "__main__":
    unittest.main()
