# Novi Sad unified transit catalog

## Line 4 code review (2026-12-15)

Current version `novi-sad-21f70522cb2788f547c53faa` adds searchable display codes
to 35 existing NSmart stops. The [reviewed values](overrides.json) come from
the final hyphen-delimited token in each local NSmart slug, uppercased with
leading zeros preserved. For this pilot every ID and code also matched the
[bus++ station list](https://bus.agolubovic.cc/data/ns/stations.json).
For example the two Bulevar Kralja Petra I stops have codes `0538B` and `0509A`.
These are provider codes. Signage has not been checked in person.

The compiler checks the source hash, review reason, station ID and code suffix.
Other slugs remain unused. The five source files, all station IDs, coordinates,
nearby lookup targets and 4,077 route occurrences are unchanged. The
[preceding release](releases/novi-sad-bc55ceae8b04411fc49da3c8.zip)
remains available for old entries. The pipeline 3 override checksum gives this
review a new catalog version. Online clients need the new snapshot activated
on PocketBase to receive the codes from the server.

The [JGSP network page](https://gspns.rs/mreza) and its [November
archive](audits/2026-11-06/raw/network.html) identify 4A as running from
Liman 4 to Železnička stanica and 4B in the opposite direction. Both stored
paths start at Železnička stanica (Rumenački put). In the [bus++ path
comparison](https://bus.agolubovic.cc/data/ns/line_paths.json) all 17 linked
4A occurrences align in reverse and all 18 linked 4B occurrences align forward.
The two variants share stop 6937, so these account for 34 distinct provider IDs.
The remaining reviewed code belongs to 6707. It is searchable in All stations,
but assigning it to 4A sequence 9 would require a separate occurrence review.
The two external terminus IDs 16639 and 16640 share a code and position. Neither
was added to the local provider snapshot. Keep original sequences for journals.

To reproduce the [audit record](updates/2026-12-15-line4.json), download the
two linked JSON files into a temporary folder and run from the repository root

```bash
python3 transit/compare_busplus.py ns /tmp/stations.json --line4-paths /tmp/line_paths.json
```

Compare the `line4` section and both source hashes with the record. The tool
only suggests candidate links when there is a single path and orientation of
equal length agreeing with every linked occurrence. The app and the offline
builder never call bus++.

## Merged network refresh (2026-11-07)

Pipeline 3 merges the complete usable change set from the archived 6 November
network audit: seven appended stops (IDs 761–767), the 4A/4B extensions to
Železnička stanica (Rumenački put), and the 52A/52B reroutes along Dragoslava
Srejovića. The original 760 curated stop records are preserved byte-for-byte as
JSON values; 190 unaffected saved paths and all existing source-stop qualified
IDs are preserved. The original `stationstuff` scrape is unchanged.

November version `novi-sad-bc55ceae8b04411fc49da3c8`. See the
[merge record](updates/2026-11-06.json) for evidence and before/after checksums.
The previous release's complete catalog/report/inputs are retained in
`releases/novi-sad-beca069c1034d15c66f4889e.zip`. No unavailable source response
was used to erase or invent a route. The four updated paths additionally retain
their individual stop coordinates as `sourceCoordinates` on occurrences.

`overrides.json.sourceStopNamespace` pins the original identity namespace during
these append-only updates. Existing stop IDs must never be reused for a different
location; new source IDs append above the current maximum. `sourceUpdates`
records the audit, evidence hash, updated route IDs and new stop IDs in the
compiled catalog. The local SQLite metadata retains the same provenance.

The guarded merge tool validates staged data before writing and refuses to apply
an already merged audit twice. For a **new** archived audit:

```bash
python3 transit/merge_audit.py --audit transit/audits/YYYY-MM-DD
python3 transit/merge_audit.py --audit transit/audits/YYYY-MM-DD --apply
python3 transit/catalog.py build
```

Its first command is a dry run. Original input bytes are archived before apply;
the tool preserves unchanged records and does not execute the interactive scraper.

## GPS lookup IDs (updated 2026-11-07)

NSmart IDs serve as **nearby-bus request targets**. Use the new `nsmartIds`
array on a station or `sourceStops` record for that purpose. Every one of the
767 saved scraper stops now has at least one lookup ID; 660 retain multiple IDs.
No name, line, shape, direction or platform constraint is applied to these IDs.

- Keep **all** NSmart IDs within 200 metres, sorted by GPS distance then numeric ID.
- If there are none in that radius, keep the nearest ID and every other ID
  within 10 metres of its distance. Mark this `gps_nearest_fallback`.
- `nsmartMatches` stores the same ordered IDs with their `distanceM` values.
- `nsmartMatchMethod` is `gps_radius`, `gps_nearest_fallback`, or `unavailable`
  when coordinates/provider points are absent.

738 source stops have lookup IDs within 200 metres; 29 use a nearest fallback.
Those 29 are listed with distances in `generated/report.json` under
`nsmartNearestFallbacks` (the furthest is approximately 2.87 km away). A fallback
is useful for nearby requests but does not mean the old NSmart sample contains
the actual stop. All 358 coarse station records have lookup
arrays too; the [local review map](maps/unmatched-stops.html) shows their IDs and
distances, including multiple targets.

The scalar `nsmartId` and the existing `nsmartCandidateIds` describe original
provider identity and older route/platform reconciliation. They remain separate
from GPS request targets. A fallback's scalar `nsmartId` can remain null while
its `nsmartIds` request array is populated. Lookup arrays do not replace station
IDs, change route order, or assert an exact passenger boarding platform.

The future app can take the union of `nsmartIds` from nearby stops, deduplicate
the numbers, query the announcement endpoint once per ID, and deduplicate returned
vehicles by `garageNo`. Use the returned bus/line data to prefill the logging
flow. Multiple request targets do **not** require a platform selection. Live
requests and app autofill remain the next implementation step.

SQLite has indexed `source_stop_nsmart_lookups` and `station_nsmart_lookups`
tables, each with target ID, distance and method. For example:

```sql
SELECT nsmart_id, distance_m, method
FROM source_stop_nsmart_lookups
WHERE source_stop_id = ?
ORDER BY distance_m, nsmart_id;
```

The original manually corrected scraper files and archived raw responses remain
untouched. Curated `transit/sources` now contains the reviewed additions/paths.
Pipeline 2 introduced lookup arrays; pipeline 3 preserves IDs across the merged
refresh and retains new occurrence coordinates. Deploy the updated PocketBase
`pb_hooks/lib/transit_catalog.js` before importing it. The server continues to
accept pipeline 1/2 snapshots and retains their pinned versions.

The backend catalog combines the supplied JGSPGTFS scraper snapshot with the
saved NSmart `get_cities_extended` response. Builds are offline: the disabled
network endpoint is never called. Python 3.10+ and its standard library suffice.
No Android, iOS, web, passenger endpoint fields, analytics, or live provider
requests are changed in this phase.

## Build and inspect locally

From the repository root:

```bash
python3 transit/catalog.py build
python3 transit/catalog.py validate
python3 -m unittest discover -s transit/tests -v
```

Outputs:

| File | Purpose |
| --- | --- |
| `generated/catalog.json` | Complete, deterministic offline/downloadable catalog; checked in |
| `generated/report.json` | Every unresolved occurrence, unmatched stop, route quality flag, and source match coverage; checked in |
| `generated/catalog.sqlite` | Indexed local database with foreign keys; regenerated, ignored by Git |

`build --sources PATH --overrides PATH --out PATH` supports independent releases.
Each SQLite replacement is written in a temporary file, validated and atomically
renamed. Invalid updates keep the previous SQLite database. JSON files are
individually replaced atomically; consumers must compare their versions before
combining artifacts. The published PocketBase snapshot is a single atomic unit.

Example SQLite lookup (Python, with no extra CLI required):

```python
import sqlite3
from contextlib import closing

with closing(sqlite3.connect("transit/generated/catalog.sqlite")) as db:
    print(db.execute("""
        SELECT r.display_number, o.sequence, s.name, s.nsmart_id, o.resolution
        FROM route_stop_occurrences o
        JOIN route_variants v ON v.id = o.variant_id
        JOIN routes r ON r.id = v.route_id
        JOIN stations s ON s.id = o.station_id
        WHERE s.nsmart_id = ? ORDER BY r.display_number, o.sequence
    """, (6532,)).fetchall())
```

## Supplied snapshot coverage

| Entity | Count |
| --- | ---: |
| NSmart stations, each retaining its numeric station ID | 973 |
| Curated scraper stop records (760 original + 7 additions) | 767 |
| Unified selectable station records | 1,331 |
| Of these, coarse scraper fallback identities (now with GPS lookup IDs) | 358 |
| Source directional routes / variants | 196 / 196 |
| Original timetable route groups | 62 |
| Ordered stop occurrences | 4,077 |
| Automatically inferred NSmart platform occurrences | 2,454 |
| Unresolved platform occurrences | 1,623 |
| Independently reviewed occurrence overrides | 0 |

All 41 NSmart localities are retained, including the surrounding network, rather
than dropping suburban stations used by Novi Sad routes. Two routes (`6ĐB`,
source ID `275`, and `55NKB`, source ID `344`) have no path record. Four variants
have no geometry. Eighteen have non-monotonic projections; eight contain repeated
source stop IDs. See the report rather than treating every shape as a validated
passenger path. Missing paths remain present with explicit quality flags.

## Identity and data contract

`catalog.json` contains `schemaVersion`, `pipelineVersion`, `version`, `timezone`,
`sources`, `overridesSha256`, `counts`, `cities`, `stations`, `sourceStops`,
`routes`, `routeVariants`, and `routeGroups`.

| Entity/field | Contract |
| --- | --- |
| `station.id = nsmart:station:6532` | Canonical provider-qualified NSmart identity; `nsmartId: 6532` is preserved unchanged for a future `station_uid` request |
| `station.identityPrecision = provider_stop` | Separate NSmart identity; the source does not establish a formal parent/platform hierarchy or platform number |
| `station.id = jgsp:stop:<station-source-sha-prefix>:<local-id>` | Coarse fallback scoped to the exact scraper station snapshot; scalar `nsmartId: null`; send its numeric `nsmartIds` lookup values to the announcement API |
| `station/sourceStop.nsmartIds` | GPS lookup request targets; retain multiple IDs, independently of station/route identity |
| `nsmartMatches` / `nsmartMatchMethod` | Per-ID GPS distance and radius/nearest-fallback evidence |
| `sourceStops` | Every original scraper stop, original numeric ID, name, coordinate, zone, original location type, candidate NSmart IDs, and match evidence |
| `route.id = jgsp:route:232` | The source network route ID, with its full display label (`1A`), title, color, groups and variant reference |
| `variant.id = jgsp:variant:232` | One supplied directional path per source route; do not merge routes by a numeric prefix |
| `variant.directionId` | Null: no authoritative direction ID is present; the full source label is retained separately |
| `routeGroups` | Original timetable grouping and service/category codes, including their overlapping memberships; these are not inferred trip schedules |
| `variant.stops[].sequence` | Zero-based occurrence index, preserving the supplied order and repeated stops; identity is `(catalog version, variant ID, sequence)` |
| `occurrence.stationId` | One explicit NSmart identity when resolved, otherwise an explicit coarse fallback |
| `occurrence.resolution` | `inferred`, `reviewed`, or `unresolved`; current automatic matches are all inferred |
| `occurrence.projection` | Optional shape segment/fraction, cumulative metres and lateral error; an approximation, not a travelled-distance claim |
| Coordinates/geometry | Numeric WGS84 `[longitude, latitude]`; GeoJSON-shaped `LineString`. Empty coordinate arrays mean unavailable geometry and must not be drawn as valid GeoJSON lines |
| Station lifecycle | `status: snapshot` means present in the supplied file, not proof that a stop is currently in service |

Stop codes, public platform labels and parent relationships are null rather than
invented from names, slugs, or the scraper's `location_type: 1`. NSmart `pairs`
are not treated as ordered lines: their meaning/order is not established by the
sample. Raw provider fields remain available in the source files.

`searchText` includes normalized Latin text, accents removed, Serbian Cyrillic
transliterated, known aliases, locality, and the numeric NSmart ID. Call
`search_text(query)` before searching SQLite with bound parameters. Display the
original `name`, not the normalized search string. Aliases generated by matching
are candidates for search, not independent proof of station identity.

## Reconciliation rules and review

The supplied scraper keys stations by **name** and remembers only the first
coordinate for that name. Opposite platforms can therefore share one scraper ID,
even on different directions. Its stop ordering comes from nearest shape vertices;
it is not an authoritative stop-time sequence.

The builder generates candidates using normalized exact names within 500 metres.
For renamed stops it permits an isolated coordinate anchor within 10 metres with
at least an 8 metre advantage over the next station, then considers nearby
platforms with that NSmart name. No unrestricted nearest-station or fuzzy-name
assignment is made. The supplied snapshot produces 504 name-based crosswalks,
127 coordinate-anchor crosswalks and 129 stops without candidates.

For each route occurrence, candidate coordinates are projected onto route
segments. An automatic assignment requires a lateral error of at most 35 metres
and an 8 metre advantage over every alternative. Everything else remains
unresolved. The source order is preserved even when projection positions decrease.
Automatic matches still need review before any feature promises exact platforms
or travelled kilometres, especially for loops, shared road segments and endpoints.

Record reviewed corrections in `overrides.json` (empty initially):

```json
{
  "stationCandidates": {
    "123": {"nsmartIds": [6532], "reason": "Describe independently checked source evidence"}
  },
  "occurrences": {
    "232:3": {"nsmartId": 6532, "reason": "Describe independently checked route/platform evidence"}
  }
}
```

These are illustrative keys, not proposed real corrections. Candidate overrides
affect a source stop; occurrence overrides affect only one source route and
zero-based sequence. Unknown IDs/sequences or missing reasons fail the build.
Rebuild after changes; never edit generated catalog bytes under an existing
version.

## Versioning and source snapshots

The version hashes the five exact input file checksums, schema/pipeline revision,
and override checksum. There are no build timestamps, random IDs, live requests
or inferred capture dates. Bump `PIPELINE` and the server's accepted pipeline
revision when changing conversion rules. The current snapshot is
`novi-sad-21f70522cb2788f547c53faa` (pipeline 3).

The copied source JSON files are self-contained repository inputs, avoiding a
dependency on the nested Git repositories under `stationstuff`. Their initial
provenance is listed below; stations and route paths now also include the reviewed
refresh in `updates/2026-11-06.json`:

| Input | Supplied source |
| --- | --- |
| `sources/jgsp-stations.json` | `stationstuff/JGSPGTFS/Generator/Generated/stations.json` |
| `sources/jgsp-lines.json` | `stationstuff/JGSPGTFS/Generator/Generated/lines.json` |
| `sources/jgsp-route-paths.json` | `stationstuff/JGSPGTFS/Generator/Generated/line_lines.json` |
| `sources/jgsp-route-groups.json` | `stationstuff/JGSPGTFS/Generator/Generated/option_line_matches.json` |
| `sources/nsmart-cities-extended.json` | `stationstuff/NSmart-RE/sample-response-cities-extended.json` |

Scraper provenance: the supplied JGSPGTFS project scraping JGSP Novi Sad's network
and timetable pages. NSmart provenance: the supplied NSmart-RE sample and its
reverse engineering README, credited there to Nemanja Popović, Anja Ekres and
Dejan Bogosavljev. Neither input establishes a capture date, an update SLA, or a
redistribution license; retain this provenance and resolve publication terms
before distributing the data publicly. No extracted API credential is copied
into the catalog or PocketBase code.

For refreshes, keep the scraper's original station file if its generated numeric
IDs must remain associated with it. Reviewed append-only updates use the pinned
`sourceStopNamespace` to preserve qualified IDs; unrelated clean scrapes must not
reuse that namespace without an explicit identity reconciliation. Never silently
rewrite historical selections to replacement IDs. Preserve old versions for historical
route rendering. Source NSmart IDs also need explicit lifecycle review if a
future provider snapshot reuses or materially relocates one.

## PocketBase

The new migration and separate catalog hook store immutable full JSON snapshots
and a transactional active-version pointer. No journal/sync collection changes
are needed. Collection rules are locked; public reads use only the dedicated
catalog routes. Import and activation use PocketBase superuser auth, following
the [official routing API](https://pocketbase.io/docs/js-routing/).

| Method/path | Behavior |
| --- | --- |
| `GET /api/findmybus/catalog/manifest` | Current version, SHA-256 of exact download bytes, byte count, counts, source checksums and pinned snapshot path; 404 before first activation |
| `GET /api/findmybus/catalog` | Active full snapshot; revalidated with `ETag` |
| `GET /api/findmybus/catalog/versions/{version}` | Pinned immutable public snapshot, including staged versions; supports `If-None-Match` / 304 |
| `POST /api/findmybus/catalog/import` | Superuser only; `{catalogJson: "<exact JSON text>", activate: boolean}`; validates references, sequences, coordinates, counts, resolutions; optional atomic activation |
| `POST /api/findmybus/catalog/activate` | Superuser only; `{version: "..."}`; switches to an existing validated snapshot, including rollback |

The same version and identical bytes can be imported repeatedly. Different bytes
under an existing version are rejected. Staging controls which version is active;
staged snapshots are still public if their version is known. Keep all published
versions while ride history can refer to them. Superusers retain administrative
access to built-in PocketBase record APIs; use this import path to preserve
validation/immutability rather than editing those records in the dashboard.

Local server (binary pinned in `pocketbase/VERSION`):

```bash
./pocketbase/pocketbase serve --http=127.0.0.1:8090 \
  --dir=pocketbase/pb_data --hooksDir=pocketbase/pb_hooks \
  --migrationsDir=pocketbase/pb_migrations
```

Create/sign in as a local superuser using the PocketBase dashboard, obtain a
superuser token, and publish from another terminal:

```bash
read -rsp 'Local PocketBase superuser token: ' PB_SUPERUSER_TOKEN
export PB_SUPERUSER_TOKEN
python3 transit/catalog.py publish --url http://127.0.0.1:8090
unset PB_SUPERUSER_TOKEN
```

See [the db.losmi.rs deployment runbook](https://github.com/milosvuksan/buslogger/blob/main/docs/TRANSIT-CATALOG-DEPLOYMENT.md)
and [the next implementation phase](https://github.com/milosvuksan/buslogger/blob/main/docs/STATION-MAPS-AND-ANALYTICS-NEXT.md).

Integration tests use a temporary database and localhost server, never production:

```bash
python3 pocketbase/tests/catalog_smoke.py /path/to/pocketbase --export-dir .
python3 pocketbase/tests/smoke.py /path/to/pocketbase --export-dir .
```
