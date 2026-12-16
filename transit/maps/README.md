# GPS lookup review map

Open `unmatched-stops.html` directly in a browser. No build, account, database
server or API credential is needed. The page includes 358 coarse station records,
including all seven recent additions, with GPS-based NSmart lookup IDs:

- 329 have one or more request targets within 200 metres.
- 29 have explicitly marked nearest-distance fallback targets beyond 200 metres.

Together they represent all 1,623 unresolved route occurrences. A saved stop may
have some resolved occurrences on other routes; the page shows only its unresolved
ones. Pins use saved scraper coordinates, which may collapse opposite platforms.
All now have request IDs. Lookup associations do not claim exact platform identity.

Search by name, scraper ID or line, filter by match category, and click a pin or
list entry to inspect every numeric lookup ID, GPS distance, affected routes and
target points. All decisions stay within the page; it cannot edit source data.

The embedded saved route geometry provides an offline reference. The optional
OpenStreetMap street tiles need internet. Leaflet 1.9.4 and its BSD-2-Clause license
are bundled into the HTML; source library files and license are in `../map-assets/`.

`unmatched-stops.csv` and `unmatched-stops.geojson` contain the same 358 locations
for manual/GIS review. GeoJSON retains candidate and occurrence details.

Rebuild these new outputs without changing the catalog:

```bash
python3 transit/build_review_map.py
```

Serve just this directory if desired (from the repository root):

```bash
python3 -m http.server 8766 --bind 127.0.0.1 --directory transit/maps
```

Then open <http://127.0.0.1:8766/unmatched-stops.html>.

The separate [network audit](../audits/2026-11-06/README.md) covers live route
extensions and new stops. The reviewed changes are now merged into this map and
the catalog; the original audit remains an immutable comparison against the old
snapshot. See `../updates/2026-11-06.json` for the merge record.
