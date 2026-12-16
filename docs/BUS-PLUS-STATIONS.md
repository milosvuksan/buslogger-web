# How bus++ loads stops

Checked 15 December 2026 against [bus++](https://bus.agolubovic.cc/). The browser downloads a city catalog and finds nearby stops locally. Selecting a stop triggers a separate live request. BusLogger can keep offline search and boarding selection independent of live service availability.

## Expanded implementation brief

Replace live vehicle lookup in the Android, iOS and web [ride editor](../README.md#starting-and-closing-a-ride) with the same offline workflow in Novi Sad and Belgrade. Preserve manual logging, existing map selections and optional stations at every detail level.

1. When starting a log, take one foreground location fix. Display up to five closest stations with distances. Reuse the fix when the line changes. Filter by city, mode and actual route stops before limiting the results. For Novi Sad, line 4 includes both directions while 4A narrows to that direction. Keep platforms distinct. Do not assign a direction or station from location alone.
2. Keep manual search, the map and All stations available when the location is denied or a service is missing. The app should never send rider coordinates to the server or depend on a live provider.
3. Prefill local boarding time. On save, default a new ride for today to open when it has a start time and neither exit field is set. Allow opting out. Sightings, backdated rides and previous records with missing times stay closed. Preserve explicit state across restarts, exports, offline edits, sync and restores.
4. Show open logs on return. Close the selected entry with a fresh location fix and its saved line and mode. Prefill the current local exit time, account for a midnight crossing and leave the stop optional. Save once against the original entry. Cancel must leave the original intact.
5. Remove live controls, host bridges, proxy and server lookup routes. Keep journal realtime sync, private station snapshots and historical catalog versions. Verify upgrade from the earlier schema and default-deny Caddy access, including verification and password resets.

The earlier vehicle lookup proposal and comparison below are historical.

## Earlier product decision · 15 December 2026

Use bus++ as a comparison source for the existing offline catalog. Start with Novi Sad. The first release should help a rider choose the right side of the street and record a trip in the right direction. Keep the current navigation, log detail settings and optional station fields across Android, iOS and web. No new provider setting, background location tracking or runtime requests to bus++.

### Rider experience

1. In **Routes**, search by name, alias or posted code, or use the existing location button. Show the stop name, code when available and lines with verified destinations. Distinguish same-name platforms by destination. If the direction is uncertain, keep the stop selectable without assigning a direction.
2. **Board here** opens an editable entry with the selected stop and any explicitly chosen line and direction. If several lines use the stop, let the rider choose one or continue to the editor. Keep the station visible even in a compact form opened from Routes. A normal quick log still takes just a line or garage number.
3. In **Times and stations**, prioritize the chosen line in the boarding picker. Once a verified boarding occurrence is known, put later stops on that same variant first for exit selection. Keep repeated visits distinct and retain **All stations** for detours. For a sighting, offer **Seen at** only. Location can rank suggestions. Only the rider commits a selection.
4. Keep nearby vehicle lookup an explicit, independent action. A vehicle suggestion can fill the number and line after a tap. Preserve the selected stop and ask before replacing a conflicting line or direction. Missing live data must never block saving. Keep station details private and historical entries tied to their saved catalog version.

### Local pilot · 15 December 2026

The [line 4 audit](../transit/updates/2026-12-15-line4.json) corroborated 35 platform codes from the local NSmart snapshot. Search `0538B` and `0509A` for opposite stops named Bulevar Oslobođenja – Bulevar Kralja Petra I. The [catalog build notes](../transit/README.md) explain the 34 linked stops and one additional code available through All stations. No external stop IDs were imported.

The shared Routes map and native and web pickers use the existing station snapshot format. A conflicting vehicle suggestion offers a choice of line. Switching keeps the stop while dropping the old route occurrence. Exit ranking requires a matching Belgrade surface variant, catalog version, direction, stop ID and sequence. Novi Sad keeps its original order and direction titles. Follow the [deployment runbook](TRANSIT-CATALOG-DEPLOYMENT.md) for the server snapshot. No production changes were made.

### First release and acceptance checks

* Pilot on **Novi Sad line 4**. In the [bus++ paths](https://bus.agolubovic.cc/data/ns/line_paths.json), the 17 resolved IDs on BusLogger 4A appear in reverse order in direction 0. The 18 resolved IDs on 4B appear in the same order in direction 1. Confirm travel order independently with the operator before enabling downstream exit ranking. Never infer A/B from the numeric direction alone. Use stops 16639 and 16640 to test duplicate codes and coincident map points.
* Review the 69 additional IDs and 14 large position differences. Check for existing coarse records, verify new data and record provenance and reuse terms. Add accepted changes to one versioned build for the map, picker and PocketBase. A code belongs on a specific provider stop. A route occurrence needs its own verified link to that stop. Adding a code alone cannot repair the route.
* Test both directions offline, with location denied, and with live lookup unavailable. Verify that a quick log needs no new interaction, an old ride retains its original labels, and manual choices survive changing suggestions. Expand to other Novi Sad lines after this passes.
* Keep Belgrade on its existing GTFS feeds and use the same picker behavior there. Defer Niš until it has its own supported network. Keep the existing Novi Sad vehicle provider. Revisit live bus++ integration only with supported access, verified garage identifiers and freshness data.

## Verified downloads

All three cities returned HTTP 200 for the four GETs below without credentials. Counts describe the files on that date.

| City | Stops | Lines | Path variants | Corrections |
| --- | ---: | ---: | ---: | --- |
| Novi Sad | [1,021](https://bus.agolubovic.cc/data/ns/stations.json) | [101](https://bus.agolubovic.cc/data/ns/lines.json) | [175](https://bus.agolubovic.cc/data/ns/line_paths.json) | [empty](https://bus.agolubovic.cc/fixes/ns) |
| Belgrade | [5,521](https://bus.agolubovic.cc/data/bg/stations.json) | [533](https://bus.agolubovic.cc/data/bg/lines.json) | [901](https://bus.agolubovic.cc/data/bg/line_paths.json) | [empty](https://bus.agolubovic.cc/fixes/bg) |
| Niš | [833](https://bus.agolubovic.cc/data/nis/stations.json) | [56](https://bus.agolubovic.cc/data/nis/lines.json) | [100](https://bus.agolubovic.cc/data/nis/line_paths.json) | [empty](https://bus.agolubovic.cc/fixes/nis) |

The [catalog loader](https://bus.agolubovic.cc/assets/style-DACn3RZL.js) and [worker](https://bus.agolubovic.cc/assets/worker-Gnb3UOOK.js) use the following conventions. Asset hashes may change on redeploy.

* `/data/{city}/stations.json` is an array. A Novi Sad example follows below. Use the city and string `id` together. Preserve `code` as text for display and search. It can be empty, repeated or contain leading zeros and Cyrillic letters. Stops `16639` and `16640` even share the code `0210-1А` and coordinates, with different names.
* `/data/{city}/lines.json` maps line labels to `name`, `type`, `color` and `text`. Keep suffixes and case. A station's `lines` gives membership only.
* `/data/{city}/line_paths.json` maps labels to arrays of variants. Each has `direction`, `headsign`, ordered `stops` (station IDs) and `points` in **[latitude, longitude]** order. Optional `turn` gives the stop and point indices where the client splits a path, sharing the turning point. Preserve repeated visits. Every referenced stop resolved in these files. Some stations lack paths and Belgrade line `860Š` has no path entry.
* `/fixes/{city}` is an optional object. For a value with a `stop` ID and nonempty `points`, the client takes the first point as the corrected position. For a line correction it replaces geometry and turn on the variant matching both line and exact stop sequence. If fixes are unavailable, the base catalog still works.

```json
{"id":"7","code":"0102AT1","name":"Uspenska-Pozorišni trg","lat":45.2551831119,"lon":19.8419745423,"lines":["1","1GL","1J","3","8"]}
```

The [main client](https://bus.agolubovic.cc/assets/main-B5Zn-VxD.js) indexes stations by ID. The nearby list sorts by distance and takes up to eight stops within 1,200 metres. The worker handles search and scheduled departures. No per-keystroke station lookup or location upload is needed for this logic.

## Mapping to BusLogger

| Network | Join to existing records | Comparison with local provider stops |
| --- | --- | --- |
| `ns` → `novi_sad` | Match `id` to the string form of scalar `nsmartId`, e.g. `7` → `nsmart:station:7` | 952 shared, 69 only in bus++, 21 only in the local NSmart snapshot |
| `bg` → `belgrade` | Match GTFS `stop_id`, e.g. `20001` → `belgrade:stop:20001` | All 5,521 IDs and codes agree. Each coordinate pair is within 1 m of the bundled map position. |
| `nis` | No current BusLogger catalog | Requires its own network and ID namespace |

The [Novi Sad catalog](../transit/generated/catalog.json) also includes 358 collapsed scraper records. Its plural `nsmartIds` lists nearby lookup targets, which can span several platforms. Never use those arrays as identity. The [Belgrade bundle](../public/network/belgrade/stations.json) includes 45 additional local stops. Keep those and existing route sequences, journal IDs and snapshots intact.

For Novi Sad, 726 of the 952 shared IDs have identical coordinates. **14 differ by over 100 m**, including `6441` (Čardak) at 1,788 m. These comparisons cannot establish which source is current. Review discrepancies against local evidence before merging. The 69 other IDs are candidates for investigation and may already be represented by scraper records.

If reuse is agreed with the operator, stage changes in the [catalog pipeline](../transit/catalog.py) and convert coordinates to **[longitude, latitude]**. Add reviewed display codes and aliases first. Keep route mapping separate because one bus++ line can cover several BusLogger variants. The [bundle builder](../transit/build_network.py) already carries `stopCode` into map and picker records. Retain the last validated version on fetch or validation failure.

### Reproduce the comparison

Run from the repository root. The [comparison script](../transit/compare_busplus.py) reads the raw snapshots offline, before fixes. It only writes JSON to standard output. The review list includes coordinate differences over 100 m and conflicts with existing nonempty stop codes. The threshold only prioritizes manual review.

```bash
snapshot=$(mktemp -d)
for city in ns bg; do
  curl -fsS --compressed --max-time 30 "https://bus.agolubovic.cc/data/$city/stations.json" \
    -o "$snapshot/$city.json" &&
  python3 transit/compare_busplus.py "$city" "$snapshot/$city.json"
done
```

## Live arrivals and vehicle numbers

The client requests `GET /arrivals/{city}/{encodedStationId}` with the station ID, e.g. `/arrivals/ns/6709`. It refreshes about every 20 seconds while visible, subtracts response age from ETAs in seconds and checks closure headers. On failure or an empty list it can display scheduled departures unless the stop is marked closed. `/arrived/{city}/{id}` is a separate historical view.

Direct requests for arrivals in all three cities and history at Novi Sad stop 6709 returned **HTTP 401**. The following fields come from client code, without a verified live response. The worker's service bus model includes `line`, `to`, `eta`, `garage`, `live`, `lat`, `lng`, `away`, `stops` and `secs`. The UI allows a missing garage number. A scheduled departure cannot identify a vehicle.

The [author's launch post](https://www.reddit.com/r/novisad/comments/1yg6lf8/aplikacija_za_pracenje_autobusa_u_novom_sadu_nisu/) describes a private upstream method. The public JavaScript reveals only the browser-facing service. The static downloads do not establish a supported API or redistribution terms. Confirm access and reuse terms before shipping a dependency. The retired PocketBase adapter expected nested vehicles with `garageNo`, whereas bus++ consumes a flat array with `garage`.
