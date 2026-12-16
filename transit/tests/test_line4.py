"""Guard the reviewed stop code pilot and the offline comparison against ID drift."""
import json
from pathlib import Path
import sys
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import catalog
from compare_busplus import align_path, line4_review


class Line4Review(unittest.TestCase):
    def test_only_allowlisted_codes_from_the_reviewed_source(self):
        raw = {10: {"slugs": "foo-0420b"}, 11: {"slugs": "bar-0420b"}}
        review = dict(reason="Checked both platforms", nsmartSourceSha256="abc", codes={"10": "0420B"})
        self.assertEqual(catalog.reviewed_stop_codes(review, raw, "abc"), {10: "0420B"})
        for bad in [dict(reason=" "), dict(nsmartSourceSha256="stale"), dict(codes={"10": "420B"}),
                    dict(codes={"10": 420}), dict(codes={"10": "0420A"}), dict(codes={"99": "0420B"})]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                catalog.reviewed_stop_codes({**review, **bad}, raw, "abc")

    def test_review_is_only_a_code_and_search_change(self):
        base = catalog.ROOT / "releases/novi-sad-bc55ceae8b04411fc49da3c8.zip"
        with zipfile.ZipFile(base) as archive:
            before = json.loads(archive.read("generated/catalog.json"))
        after = json.loads((catalog.ROOT / "generated/catalog.json").read_text())
        self.assertNotEqual(before.pop("version"), after.pop("version"))
        self.assertNotEqual(before.pop("overridesSha256"), after.pop("overridesSha256"))
        codes = {}
        for station in after["stations"]:
            code = station["stopCode"]
            if code:
                self.assertIsNotNone(station["nsmartId"])
                codes[station["nsmartId"]] = code
                self.assertTrue(station["searchText"].endswith(" " + code.lower()))
                station["searchText"] = station["searchText"].removesuffix(" " + code.lower())
                station["stopCode"] = None
        self.assertEqual(len(codes), 35)
        self.assertEqual((codes[6709], codes[6712]), ("0538B", "0509A"))
        self.assertEqual(before, after)

    def test_alignment_keeps_repeated_visits_and_requires_one_solution(self):
        known = ["a", "b", "a", None, "c"]
        path = {"stops": ["c", "d", "a", "b", "a"]}
        self.assertEqual(align_path(known, [path])[1:], ("reverse", ["a", "b", "a", "d", "c"]))
        self.assertIsNone(align_path(known, [path, path]))
        self.assertIsNone(align_path(known, [{"stops": ["a", "b", "d", "c"]}]))
        self.assertIsNone(align_path(known, [{"stops": ["a", "b", "x", "d", "c"]}]))
        self.assertIsNone(align_path(["a", None], [{"stops": ["a", "b"]}]))

    def test_distinct_terminal_candidates_with_the_same_code(self):
        local = json.loads((catalog.ROOT / "generated/catalog.json").read_text())
        rows, paths = {}, []
        for variant in local["routeVariants"]:
            label = variant["sourceDirectionLabel"]
            if label not in ("4A", "4B"):
                continue
            keys = []
            for o in variant["stops"]:
                key = o["stationId"].removeprefix("nsmart:station:")
                if o["resolution"] == "unresolved":
                    key = label + str(o["sequence"])
                keys.append(key)
                lon, lat = o["sourceCoordinates"]
                rows[key] = dict(id=key, lat=lat, lon=lon, code="001A" if o["sequence"] == 0 else "")
            paths.append(dict(direction=1 if label == "4A" else 0, headsign=label,
                              stops=keys[::-1] if label == "4A" else keys))
        report = line4_review(rows.values(), {"4": paths})
        self.assertEqual(report["sharedCodes"], {"001A": ["4A0", "4B0"]})
        for label, order in [("4A", "reverse"), ("4B", "forward")]:
            result = report["variants"][label]
            self.assertEqual(result["matchedOrder"], order)
            self.assertEqual(result["candidates"][0]["externalId"], label + "0")
            self.assertIsNone(result["candidates"][0]["providerStopId"])
        del rows["4A0"]
        with self.assertRaisesRegex(ValueError, "missing"):
            line4_review(rows.values(), {"4": paths})
