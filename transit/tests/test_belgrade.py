import hashlib
import json
from pathlib import Path
import unittest


class BelgradeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[2]
        cls.report = json.loads((root / 'transit/belgrade/report.json').read_text())
        cls.base = root / 'public/network/belgrade'
        cls.selector = json.loads((cls.base / 'stations.json').read_text())
        cls.map = json.loads((cls.base / 'catalog.js').read_text().removeprefix('window.busNetwork=').strip().removesuffix(';'))
        cls.lines = json.loads((cls.base / 'lines.json').read_text())

    def test_snapshot(self):
        for output in (self.selector, self.map, self.lines):
            self.assertEqual(output['networkId'], 'belgrade')
            self.assertEqual(output['version'], self.report['version'])
        for name, row in self.report['files'].items():
            self.assertEqual(hashlib.sha256((self.base / name).read_bytes()).hexdigest(), row['sha256'])
        self.assertLess(self.report['files']['stations.json']['bytes'], 20_000_000)

    def test_parity(self):
        routes = {r['id']: r for r in self.selector['routes']}
        stations = {s['id']: s for s in self.selector['stations']}
        variants = {v['id']: v for v in self.selector['routeVariants']}
        self.assertEqual((len(routes), len(stations), len(variants)), (538, 5566, 912))
        self.assertEqual({l['routeId'] for l in self.lines['lines']}, set(routes))
        self.assertEqual({l[0] for l in self.map['lines']}, set(variants))
        for sid, name, (x, y), targets, fallback, _, code, _ in self.map['stations']:
            self.assertEqual((stations[sid]['name'], stations[sid]['stopCode']), (name, code))
            self.assertTrue(19 < x < 22 and 43 < y < 46)
            self.assertEqual((targets, fallback), ([], False))
        for vid, number, _, _, path, stops, _, direction, mode, rid in self.map['lines']:
            self.assertEqual(variants[vid]['routeId'], rid)
            self.assertIn(vid, routes[rid]['variantIds'])
            self.assertEqual((routes[rid]['mode'], routes[rid]['displayNumber']), (mode, number))
            self.assertEqual(direction, variants[vid]['directionId'])
            self.assertTrue(stops and all(s in stations for s, _ in stops))
            self.assertEqual(variants[vid]['stops'], [dict(stationId=s, sequence=i) for i, (s, _) in enumerate(stops)])
            self.assertEqual(not path, vid in self.report['withoutGeometry'])

    def test_exceptions(self):
        ids = {l['number']: l['routeId'] for l in self.lines['lines']}
        self.assertNotEqual(ids['860S'], ids['860Š'])
        self.assertIn('4413', ids)
        self.assertEqual([len(l[5]) for l in self.map['lines'] if l[1] == '860Š'], [49, 49])
        self.assertEqual(len([l for l in self.map['lines'] if l[8] == 'bg_voz']), 8)
        self.assertEqual(len(self.report['withoutGeometry']), 11)
        self.assertEqual(len([s for s in self.selector['stations'] if s['stopCode'] == '222']), 1)
        self.assertEqual(next(s['stopCode'] for s in self.selector['stations'] if s['id'] == 'belgrade:stop:20001'), '1')
