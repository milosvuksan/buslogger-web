# Read-only JGSP network audit · 6 November 2026

The archived network page has one third-party map key replaced with `REDACTED`. The fetch manifest keeps the original response hash because the catalog references that manifest. The verifier also checks the exact redacted page hash. All route and stop responses are unchanged. The comparison lists baseline filenames without local directories. The merge tool recognizes the exact sanitized file and preserves the original comparison hash in the November catalog.

**4A and 4B have been extended to Železnička stanica (Rumenački put).**
52A and 52B also have changed alignments and six new-to-snapshot stop locations
along Dragoslava Srejovića. No existing source file, manual correction, unified
catalog, matching override, or SQLite catalog was updated by this audit.

## Coverage and evidence

Compared the curated files under
`stationstuff/JGSPGTFS/Generator/Generated/` with fresh public GET responses from
[JGSP's network map](http://www.gspns.co.rs/mreza). All 196 listed route IDs were
requested; 194 stop responses and 193 shape responses succeeded. That gives 192
routes with both stops and shape checked, two with stops only, and two without a
usable stop response. Failed requests were retried once.

The route index still has the same IDs and old endpoint titles. That does **not**
mean its routes are unchanged; the shape and stop endpoints provide the actual
evidence below. Capture times in `fetch-manifest.json` are UTC, approximately
23:49–23:51 in Europe/Belgrade. The saved scrape has no authoritative capture date.

Evidence files:

- `comparison.json`: complete comparison, route details, added/absent stops,
  new-stop candidates, coordinates and baseline checksums.
- `fetch-manifest.json`: requested/final URLs, response timestamps, sizes,
  SHA-256 checksums, and exact failed requests.
- `raw/`: archived network page and every successful stop/shape response.

HTTPS on the operator's www and bare domains failed hostname validation at audit
time. Requests used the same public HTTP origin as the supplied scraper; TLS
verification was not disabled. These are published source observations, not an
assertion about today's operating timetable or when the changes took effect.

## Changed routes

Distances below are the lengths of the supplied polylines, calculated with
haversine segment distances. They are not measured passenger travel distances.

| Route | Saved shape | Current shape | Difference | Finding |
| --- | ---: | ---: | ---: | --- |
| 4A · source 7 | 5.808 km | 8.218 km | +2.409 km | Endpoint extended to the Rumenački put railway station; Liman end unchanged |
| 4B · source 8 | 5.434 km | 8.938 km | +3.504 km | Endpoint extended to the same railway station; Liman end unchanged |
| 52A · source 58 | 10.437 km | 9.975 km | −0.462 km | Alignment and served stops changed, with the same geometric termini |
| 52B · source 59 | 10.726 km | 11.567 km | +0.841 km | Alignment and served stops changed, with the same geometric termini |

Among the other 188 routes with a complete comparison, no additional stop-set or
shape changes were detected. This is a snapshot comparison, not a guarantee
that the operator's network data reflects every real-world change.

### 4A additions

Current response adds these already-known stops to the saved 4A path:

- Rumenački put – Avijatičarska
- Rumenački put – Benzinska pumpa
- Rumenačka – Radničko igralište
- Rumenačka – Bulevar Jaše Tomića
- Bulevar Jaše Tomića – Železnički park
- Bulevar Jaše Tomića – Železnička stanica

It also adds the previously absent **Železnička stanica (Rumenački put)**.
The saved `ŽELEZNIČKA STANICA - DOLASCI` entry is not returned in the current 4A
stop response. The saved list has 13 occurrences; the current response has 19
after reproducing the scraper's name/shape-vertex deduplication in memory.
Raw duplicates remain intact in `raw/7-stops.json`.

Sources: [4A stops](http://www.gspns.co.rs/mreza-get-stajalista-tacke?linija=7),
[4A shape](http://www.gspns.co.rs/mreza-get-linija-tacke?linija=7).

### 4B additions

Current response adds these already-known stops to the saved 4B path:

- Rumenački put – Kružni tok
- Rumenački put – Avijatičarska
- Rumenačka – Policijska stanica
- Rumenačka – Kornelija Stankovića
- Bulevar Jaše Tomića – Pariske komune

It also adds **Železnička stanica (Rumenački put)**. All saved 4B stop names are
still represented; its deduplicated count increases from 13 to 19.

Sources: [4B stops](http://www.gspns.co.rs/mreza-get-stajalista-tacke?linija=8),
[4B shape](http://www.gspns.co.rs/mreza-get-linija-tacke?linija=8).

### 52A / 52B changes

Both now include the Novo Naselje connection and Dragoslava Srejovića locations.
52A adds existing stops Bulevar Evrope – Futoška, Raše Radujkova – Stojana
Novakovića, Bulevar Jovana Dučića – Bulevar Kneza Miloša, Novo Naselje – Kružni
tok, and Veternik – Tome Maksimovića – Stadion. 52B adds existing stops
Veternik – Centar, Veternik – Stadion, Novo Naselje – Kružni tok, Bulevar Jovana
Dučića – Igralište, and Raše Radujkova – Vladike Ćirića.

Several previous Futoška/Futoški put/Veternik stop records are no longer returned
for these variants. See `savedStopsNotReturned` in `comparison.json`; these are
route-specific observations, not station-deletion proposals. The geometric
termini are unchanged, so these are recorded as alignment changes rather than
claimed endpoint extensions.

Sources: [52A stops](http://www.gspns.co.rs/mreza-get-stajalista-tacke?linija=58),
[52A shape](http://www.gspns.co.rs/mreza-get-linija-tacke?linija=58),
[52B stops](http://www.gspns.co.rs/mreza-get-stajalista-tacke?linija=59),
[52B shape](http://www.gspns.co.rs/mreza-get-linija-tacke?linija=59).

## Seven new-to-snapshot stop locations

These names are absent from the saved station dictionary, and each location is
more than 400 metres from the nearest saved coordinate. They are strong candidates
for adding in a future reviewed update, rather than nearby label corrections.
They have **not** been assigned new scraper IDs or NSmart IDs.

| Current source label, preserved exactly | Routes | Latitude | Longitude |
| --- | --- | ---: | ---: |
| ŽELEZNIČKA STANICA (RUMENAČKI PUT) | 4A, 4B | 45.273896 | 19.804492 |
| Драгослава Срејовића 22 | 52A | 45.250026 | 19.778776 |
| Драгослава Срејовића - Марка Сервијског | 52A | 45.251650 | 19.771567 |
| Драгослава Срејовића - Стевана Пеци Поповића | 52A | 45.252738 | 19.766958 |
| Драгослава Срејовића - Три багрема | 52B | 45.252622 | 19.766867 |
| Драгослава Срејовића 75 | 52B | 45.251172 | 19.773373 |
| Драгослава Срејовића 37-39 | 52B | 45.249836 | 19.779120 |

“New” here means newly present compared with the supplied saved snapshot; the
source does not establish construction dates or first service dates.

## Incomplete source responses

The following public endpoints consistently returned HTTP 500:

| Source route | Display label | Unavailable data |
| --- | --- | --- |
| 275 | 6ĐB | Stops; its shape response is empty |
| 301 | 13UĐA | Shape; stops were still checked |
| 341 | 54AB | Shape; stops were still checked |
| 344 | 55NKB | Stops and shape |

The first and last were already missing complete route paths in the saved
catalog. The middle two already lack saved geometry. No claim of “unchanged”
geometry is made for these four variants.

## Scraper findings — no edits made

Do not run the original interactive scraper over the curated output as a refresh:

1. It loads `Generated/station_lines.json` but saves
   `Generated/line_lines.json`. The load file is absent in the supplied project.
   A refresh can therefore start the route list empty, overwrite the actual path
   file and lose failed routes or manual route edits.
2. Station identity is keyed by exact `stop_name`. Existing coordinates are kept
   from the first stored occurrence, while a renamed source stop gets a new
   generated ID. This both merges opposite platforms and makes manual spelling/
   labeling fixes vulnerable to duplicate source records.
3. Stop sequence is inferred from nearest shape vertices, then repeated same-name
   occurrences within 5% of shape vertex count are removed. A fresh route shape
   can therefore change stop order/deduplication even without actual service changes.
4. The metadata list alone misses extensions under existing IDs. The audit
   explicitly compares the stop and shape endpoints as well.

`transit/audit_network.py` is a separate read-only workflow. It parses responses
without importing or executing `scraper.py`, checks names **and coordinates**,
and writes only the requested audit directory. Unknown names with an unambiguous
saved-coordinate match within 40 metres are classified as label differences,
not asserted to be new stops. No such coordinate-only differences were found in
this capture. Automatic classifications still require review before merging.

Reproduce this comparison offline from the archived evidence:

```bash
python3 transit/audit_network.py --out transit/audits/2026-11-06 --reuse
```

To check again later, use a **new** audit directory:

```bash
python3 transit/audit_network.py --out transit/audits/YYYY-MM-DD
```

The tool refuses to fetch over an audit directory that already has a manifest.
Existing source/catalog data is never used as an output destination by default.

## Local unmatched-stop map

Open [the local map](../../maps/unmatched-stops.html), or visit
`http://127.0.0.1:8766/unmatched-stops.html` while the local preview is running.
It contains **351** unresolved saved stops: **129** without NSmart candidates and
**222** with unresolved platform assignments, covering all **1,618** unresolved
route occurrences. Search/filter, click-to-inspect candidates, and the embedded
saved geometry were checked in a browser. The new stops above are kept separate
from this map, since they have not been added to the curated catalog.

The map's data and Leaflet runtime are embedded, so it can be opened directly
from disk. Online OpenStreetMap street tiles require internet; embedded saved
bus-route geometry remains usable offline. CSV and GeoJSON siblings are included
for GIS or manual review. Rebuild only those map outputs with:

```bash
python3 transit/build_review_map.py
```
