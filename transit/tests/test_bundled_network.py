"""Verify the offline clients all use the same pinned stop occurrences."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_network import files, ROOT


class BundledNetworkTest(unittest.TestCase):
    def test_assets_match_catalog(self):
        catalog = json.loads((ROOT / "transit/generated/catalog.json").read_text())
        for name, expected in files(catalog).items():
            self.assertTrue((ROOT / "public/network" / name).read_text() == expected,
                            "Run python3 transit/build_network.py to refresh " + name)
        for variant in catalog["routeVariants"]:
            for index, visit in enumerate(variant["stops"]):
                self.assertEqual(index, visit["sequence"])
        for stop in catalog["stations"]:
            self.assertLessEqual(len(set(stop.get("nsmartIds", []))), 12)
            for target in stop.get("nsmartIds", []):
                self.assertIs(type(target), int)
                self.assertTrue(0 < target < 1_000_000_000)
