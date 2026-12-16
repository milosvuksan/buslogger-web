import json
import hashlib
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from audit_network import archived_response_matches, NetworkParser, parse_shape, parse_stops, shape_delta


class NetworkAuditTests(unittest.TestCase):
    def test_archived_map_page_is_redacted_and_pinned(self):
        base = Path(__file__).resolve().parents[1] / "audits/2026-11-06"
        manifest = json.loads((base / "fetch-manifest.json").read_text())
        record = next(r for r in manifest["responses"] if r["file"] == "raw/network.html")
        page = (base / record["file"]).read_bytes()
        self.assertIn(b"key=REDACTED", page)
        self.assertTrue(archived_response_matches(record, page))
        self.assertFalse(archived_response_matches(record, page + b" "))
        self.assertFalse(archived_response_matches({**record, "file": "other"}, page))
        normal = {"file": "other", "sha256": hashlib.sha256(b"abc").hexdigest()}
        self.assertTrue(archived_response_matches(normal, b"abc"))
        self.assertFalse(archived_response_matches(normal, b"abcd"))

    def test_extension_detected_under_same_route_id(self):
        parser = NetworkParser()
        parser.feed('<a class="button-linija grad" id="7" title="Same route"> 4A </a>')
        self.assertEqual(parser.routes["7"]["text"], "4A")
        old = [[19.8, 45.25], [19.81, 45.25]]
        extended = [[19.78, 45.25], *old]
        self.assertEqual(shape_delta(old, extended)["classification"], "endpoint_extension_candidate")

    def test_reroute_is_not_called_an_endpoint_extension(self):
        old = [[19.8, 45.25], [19.81, 45.25]]
        current = [old[0], [19.805, 45.26], old[-1]]
        self.assertEqual(shape_delta(old, current)["classification"], "route_geometry_change")
        self.assertEqual(shape_delta(old, old), {"changed": False})

    def test_badly_labeled_stop_name_is_preserved_in_raw_parser(self):
        raw = json.dumps(['[4A],[4B]|19.804492|45.273896|ŽELEZNIČKA STANICA (RUMENAČKI PUT)|image|I'])
        stops = parse_stops(raw)
        self.assertEqual(stops[0]["name"], "ŽELEZNIČKA STANICA (RUMENAČKI PUT)")
        self.assertEqual(stops[0]["sourceLineLabels"], ["4A", "4B"])
        self.assertEqual(parse_shape(json.dumps(["45.273896, 19.804492", "\r\n"])), [[19.804492, 45.273896]])

    def test_archived_known_extensions_and_reroutes(self):
        root = Path(__file__).resolve().parents[1]
        path = root / "audits/2026-11-06/comparison.json"
        report = json.loads(path.read_text())
        routes = {r["displayNumber"]: r for r in report["routeChanges"]}
        for label in ("4A", "4B"):
            self.assertEqual(routes[label]["geometry"]["classification"], "endpoint_extension_candidate")
            self.assertIn("ŽELEZNIČKA STANICA (RUMENAČKI PUT)", [s["name"] for s in routes[label]["unknownStopCandidates"]])
        for label in ("52A", "52B"):
            self.assertEqual(routes[label]["geometry"]["classification"], "route_geometry_change")
        self.assertEqual(report["counts"]["newStopCandidates"], 7)


if __name__ == "__main__":
    unittest.main()
