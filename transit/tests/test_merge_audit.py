import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import catalog
import merge_audit


class MergeAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = catalog.ROOT
        cls.c = json.loads((cls.root / "generated/catalog.json").read_text())
        cls.archive = cls.root / "releases/novi-sad-beca069c1034d15c66f4889e.zip"

    def test_manual_stop_records_and_existing_qualified_ids_are_preserved(self):
        with zipfile.ZipFile(self.archive) as archive:
            old_stations = json.loads(archive.read("sources/jgsp-stations.json"))
            old_catalog = json.loads(archive.read("generated/catalog.json"))
        current = json.loads((self.root / "sources/jgsp-stations.json").read_text())
        self.assertTrue(all(current[key] == value for key,value in old_stations.items()))
        old_ids = {s["sourceStopId"]:s["id"] for s in old_catalog["sourceStops"]}
        new_ids = {s["sourceStopId"]:s["id"] for s in self.c["sourceStops"]}
        self.assertTrue(all(new_ids[key] == value for key,value in old_ids.items()))

    def test_only_four_paths_changed_and_new_route_coordinates_are_retained(self):
        with zipfile.ZipFile(self.archive) as archive:
            old_paths = json.loads(archive.read("sources/jgsp-route-paths.json"))
        current = {p["line_id"]:p for p in json.loads((self.root / "sources/jgsp-route-paths.json").read_text())}
        changed = {p["line_id"] for p in old_paths if p != current[p["line_id"]]}
        self.assertEqual(changed, {"7","8","58","59"})
        for rid in changed:
            v = next(v for v in self.c["routeVariants"] if v["id"] == "jgsp:variant:"+rid)
            self.assertEqual([o["sourceCoordinates"] for o in v["stops"]], current[rid]["stop_coordinates"])
        for rid in ("7","8"):
            self.assertIn(761, current[rid]["stops"])

    def test_new_stops_have_lookup_ids_and_are_referenced(self):
        new = [s for s in self.c["sourceStops"] if s["sourceStopId"] > 760]
        self.assertEqual([s["sourceStopId"] for s in new], list(range(761,768)))
        references = {o["sourceStopId"] for v in self.c["routeVariants"] for o in v["stops"]}
        self.assertTrue(all(s["nsmartIds"] and s["id"] in references for s in new))

    def test_dry_run_is_reproducible_and_does_not_write_inputs(self):
        with tempfile.TemporaryDirectory() as directory:
            temp = Path(directory)
            with zipfile.ZipFile(self.archive) as archive:
                archive.extractall(temp)
            paths = [temp / "sources" / f for f in catalog.FILES]+[temp / "overrides.json"]
            before = {p:p.read_bytes() for p in paths}
            outputs, summary = merge_audit.prepare(self.root / "audits/2026-11-06", temp / "sources", temp / "overrides.json",
                                                  json.loads((temp / "generated/catalog.json").read_text()))
            self.assertEqual({p:p.read_bytes() for p in paths}, before)
            self.assertEqual(len(summary["newStops"]), 7)
            self.assertEqual(summary["preservedRoutes"], 190)
            # Compare with the exact November result, before December's code review.
            with zipfile.ZipFile(self.root / "releases/novi-sad-bc55ceae8b04411fc49da3c8.zip") as merged:
                for path, raw in outputs.items():
                    key = "sources/"+path.name if path.parent.name == "sources" else path.name
                    self.assertEqual(raw, merged.read(key))

    def test_merged_audit_cannot_be_applied_twice(self):
        with self.assertRaisesRegex(ValueError, "already merged"):
            merge_audit.prepare(self.root / "audits/2026-11-06", self.root / "sources", self.root / "overrides.json", self.c)


if __name__ == "__main__":
    unittest.main()
