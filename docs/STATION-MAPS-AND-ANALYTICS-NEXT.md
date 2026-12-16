# Station selection, ride maps, statistics, and nearby buses

> **December 2026 status** — This is a historical plan. See the [local delivery record](BUS-LOGGER-AUDIT-2026-12-11.md#follow-up-implementation) for maps, station selection, ride duration, analytics and live lookup support.

This is the follow-up implementation plan for the completed catalog backend. The first optional station selection/storage/sync implementation is now in the repository; see the delivery record in [the station plan](STATION-ENTRY-EXIT-PLAN.md#first-passenger-implementation-2026-11-07). Maps, the guarded admin editor, live requests and analytics remain future phases.
Station selection, app maps, ride statistics, and live NSmart requests were
are the next implementation work. This update merges the audited data now and
specifies the user maps, authenticated hidden admin panel and analytics below;
it does not implement those application screens yet. Use this document alongside
[the original station/sync specification](STATION-ENTRY-EXIT-PLAN.md),
[the implemented catalog contract](../transit/README.md), and
[the production deployment runbook](TRANSIT-CATALOG-DEPLOYMENT.md).

## Current delivery: merged network refresh (2026-11-07)

Catalog `novi-sad-bc55ceae8b04411fc49da3c8` (pipeline 3) includes all seven
new-to-snapshot stops from the 6 November audit and the updated 4A/4B extensions
and 52A/52B alignments. There are now 767 source stops, 196 routes/variants and
4,077 stop occurrences. New source stop IDs are 761–767. All 760 existing stop
records, their curated names/coordinates and qualified IDs were preserved; only
the four changed paths were replaced. The other 190 saved paths remain intact,
including source gaps where endpoints failed. Original `stationstuff` files and
raw audit evidence remain unchanged.

The refresh retains per-occurrence `sourceCoordinates` for the four changed
paths, in addition to the first/collapsed source station coordinate. It does not
claim that the scraper's shape-derived order is independently verified. Use the
current quality flags before reconstructing passenger paths.

`transit/updates/2026-11-06.json` records the merge, evidence hashes, added IDs,
changed routes and before/after checksums. The previous full catalog, report,
inputs and overrides are archived at
`transit/releases/novi-sad-beca069c1034d15c66f4889e.zip`. Keep that version on
PocketBase after publication as well: a historical trip must retain the geometry
it references even after an admin changes today's route.

## NSmart purpose clarified (2026-11-07)

NSmart IDs are nearby-bus request targets used to obtain garage number and line
data for autofill. GPS association may be one-to-many and does not require exact
platform or route identity. Pipeline 2 introduced `nsmartIds`, `nsmartMatches`
with distances, and `nsmartMatchMethod` on all stations and scraper stop records.
The refreshed 767 source stops all have IDs: 738 have targets within 200 metres;
29 have an explicit nearest-distance fallback. 660 source stops have multiple
targets. The old NSmart sample lacks nearby points for the seven new locations,
so their lookup targets are marked nearest fallbacks rather than exact identities.

Use those arrays for requests. Keep existing station/variant/occurrence identities
for journals and route maps. The route/platform-review limitations below do not
block nearby queries or force a platform choice before fetching buses.

## Available foundation

`transit/generated/catalog.json` and its rebuildable SQLite sibling contain all
973 NSmart station IDs, every scraper stop, all 196 directional routes and 4,077
stop occurrences. PocketBase serves the same exact snapshot through
`/api/findmybus/catalog/manifest` and version-pinned downloads. Each release
contains provenance, checksums, geometry, search text, candidate crosswalks and
quality flags. NSmart station `6532`, for example, is
`nsmart:station:6532` (Narodnog Fronta - Šekspirova), with separate occurrence
references on source variants `4B`, `7A`, and `11B`.

This foundation supports later precise selections, but it does not yet prove
every route/platform match. There are 1,623 unresolved occurrences, two missing
route paths, four variants without geometry, eighteen variants with decreasing
shape projections and eight with repeated source stops. All 2,454 automatic
matches are inferred rather than independently reviewed. The scraper merged
same-name platforms and inferred order from geometry; the catalog cannot recover
lost information with certainty. No complete timetable, authoritative direction
IDs, platform numbers, parent grouping or passenger GPS track is available.

## Phase 1: review data and cache it in the apps

1. Deploy the backend and first version using the runbook. Keep old versions for
   historical ride reconstruction.
2. Review route/platform candidates in `transit/generated/report.json`, starting
   with high-use city routes, loops and both endpoint occurrences. Record only
   evidence-backed corrections in `transit/overrides.json`, then rebuild/import a
   new immutable version. Obtain missing source paths rather than inventing them.
3. Add a shared catalog repository. Fetch the manifest, download its pinned
   snapshot, verify exact-byte SHA-256 and schema/reference integrity, populate
   temporary SQLite tables, then atomically switch active versions. Preserve the
   old usable cache on any failure. Keep loading/error states independent of
   ordinary garage-number ride logging.
4. Search names/aliases/codes using the tested Serbian Cyrillic/Latin and accent
   normalization. Preserve original display names. Use coordinates only to rank
   suggestions after normal location permission; do not auto-select a station.
5. Treat fallback station identities as coarse source stops. Their GPS `nsmartIds`
   arrays are available for bus requests even while their physical platform
   identity is unresolved. Their snapshot-scoped journal IDs must never be
   interpreted as exact physical platforms.

Completion criteria: offline search works, update interruption keeps the prior
cache, repeated occurrences survive loading, and an unknown/removed stop remains
readable through a saved selection snapshot.

## Phase 2: persist optional ride endpoints end to end

Implement the original plan's shared models, SQLDelight migration, sync equality
and conflict logic, server validation, version snapshots/restores, and export/
import changes together before station-aware clients are released. Add Android
selectors, followed by equivalent iOS and web flows.

Use the existing proposed `RideStationSelection` shape, with these supplied-data
decisions:

- Save the provider-qualified `stationId`, name snapshot, catalog version and
  optional variant/occurrence sequence. The stable identity for a repeated route
  visit is `(catalogVersion, routeVariantId, sequence)`.
- Validate `sequence` as zero-based against the pinned variant and chosen station.
  A source `directionId` is unavailable and remains null. Require variant and
  sequence together when recording an occurrence; do not invent a direction ID
  from an A/B suffix or require a non-null direction to save valid context.
- Keep `nameSnapshot` even when a station later disappears. A fallback station
  selection has coarse precision, independent of whether its source stop lists
  some candidate NSmart IDs.
- If no unique variant/occurrence can be chosen, allow an endpoint-only selection
  and mark route traversal unknown. An NSmart platform selection can be precise
  while its relationship to a route is still uncertain.
- Keep boarding and exit optional and independently editable. Preserve older
  clients' omitted station fields; explicit null clears a selection. Preserve
  existing date, boarding time and exit time behavior, including overnight rides.
- Keep endpoint data private in owner-authorized journals and backups. The public
  catalog and community feed must never acquire passenger journey endpoints.

Line search must retain the complete source label: `1A`, `1GLA`, and `1JA` are
different source paths; `3AA` is not safely reduced to public line `3`.
`routeGroups` preserve supplied timetable memberships, but some overlap (such as
7A/7B). The app's `actualLineNumber` and journal free-text line labels need an
explicit adapter and user disambiguation; a numeric-prefix match is insufficient.
Changing the line must preserve saved station selections and show an optional
compatibility hint.

Completion criteria: the original station plan's compatibility, privacy,
restore, old-client, offline and cross-device checklist passes. Test ambiguous
platform names, one endpoint only, clearing, wrong variants, repeated stops and
historical versions explicitly.

## Phase 3: network map and personal trip map

Provide two connected map views on Android, iOS and web:

| View | What users see | Data and interactions |
| --- | --- | --- |
| Routes | All available catalog routes, variants and stops, even before logging a ride | Search full line labels/names, select a direction/branch explicitly, highlight its supplied polyline and ordered stop list, tap a stop for its name and serving lines |
| My trips | The journeys the signed-in user or local guest actually recorded | Day/week/month/year/custom-date filter, journal filter, trip list synchronized with map selection, line-colored journey sections and boarding/exit markers, tap to open or edit the saved ride |

The network map opens with the current active catalog. Show the data version and
missing-shape state where useful, retain route color, distinguish opposite/branch
variants without reducing their full labels, and allow switching between variants.
For routes without shapes, show the known stops/list without inventing a road
path. Empty route shapes must not crash the map. Selecting a station lists all
serving variants and can later open nearby buses; it does not create a journal entry.

The trip map opens with the selected period's private rides, fits to visible
journeys, and keeps its trip list and map in sync. A line tap shows which rides
used that section; a ride tap shows bus/garage number, recorded line, date/times,
endpoints and mapping completeness. Retain readable markers for repeated stations
and overlapping rides rather than stacking indistinguishable click targets.
Provide route selection, date controls and accessible list alternatives on small
screens; never require dragging a map to access trip details.

An optional "ridden" overlay in the Routes view can show the user's covered
sections and remaining network. Count only validated traversed sections as ridden;
logging one trip must not mark an entire line or branch complete. A station marker
must distinguish a boarding/exit from a station merely passed along a route.
This overlay stays private and disappears on sign-out/account switch.

Cache the network and needed historical snapshots for offline use. Journal
details and date filters must work without tiles or a provider API; show cached
geometry and a clear tile-unavailable state. Do not couple the map to live-bus
availability. Obtain map-tile attribution/caching permissions appropriate to the
selected provider rather than assuming public tiles allow unlimited offline packs.

The intended experience is to view rides for a chosen period with the lines,
stations and traversed sections, then inspect totals and most visited stations.
Build it from private saved rides and pinned catalog occurrences, not a bus's
present location or today's route geometry substituted into historical rides.

1. Filter ride records by their existing local ride date in `Europe/Belgrade`.
   Define day as a calendar day, week as Monday–Sunday (ISO week-year), month as
   calendar month, and year as calendar year. State that an overnight ride belongs
   to its recorded ride date; do not infer an exit date from clock times.
2. For each ride, resolve the saved catalog version and explicit route variant.
   Show precise endpoints independently of whether the whole path can be drawn.
3. Only draw a traversed segment when both occurrences are explicit, on a
   compatible verified route traversal, and the shape clipping positions are
   unambiguous and correctly ordered. Clip using projected segment/fraction
   positions, preserving intervening road vertices. Do not connect endpoints by
   a straight line and label it as the route taken.
4. Repeated stop IDs and loops require occurrence indices and, where needed,
   a reviewed unwrapped/lap-aware projection. Current nearest-segment projection
   alone cannot distinguish repeated passages. Do not silently choose the shortest
   arc, wrap a route, reverse a shape, or fix non-monotonic source order.
5. For a detour, incomplete endpoints, unavailable historical geometry, unresolved
   variant or unreviewed traversal, show the recorded facts with an incomplete-path
   status. Do not include an invented segment in distance totals.
6. Aggregate ride count, known selected stop occurrences, line usage, and most
   visited stations. Define boarding/exiting separately; count a station at most
   once per ride for a combined "rides involving this station" ranking. Keep
   same-name NSmart platforms distinct; add grouping only after parent relationships
   are explicitly reviewed. Do not merge coarse fallback IDs into exact platforms
   automatically.
7. Compute route-distance estimates from validated clipped polylines, never from
   station-ID differences, stop count or endpoint straight-line distance. Show
   coverage, e.g. "8 of 12 rides have a mapped path", alongside distance. These are
   route estimates; actual distance travelled requires additional evidence such
   as an explicitly designed GPS recording feature. Unknown rides are not zero km.
8. Keep non-ride sightings out of passenger-travel totals once the product has an
   explicit ride/sighting discriminator. The current journal model does not supply
   enough evidence to infer that distinction merely from garage number or endpoints;
   finalize this model decision before shipping totals.

Test month/year and ISO-week boundaries, leap dates, overnight rides, equal
endpoints on loops, partial journeys, merged/deleted rides, stale catalog versions,
sync conflicts and privacy. Product/UI work should agree on metric definitions
before labeling a value "distance ridden" or "stations visited". Phase 6 below
defines the analytics metrics; it can ship alongside this map once Phase 2 is ready.

Map acceptance: route browsing works with no rides; historical trips use their
pinned catalog; 4A/4B reach the refreshed Rumenački put station; 52A/52B show the
new alignment; partial rides remain useful; all period filters work offline;
overlapping/repeated stops are selectable; sign-out clears private overlays.

## Phase 4: hidden admin route and station editor

Build a web admin screen at `/admin/transit`, omitted from ordinary app navigation
and indexed search. It is for the owner's authorized account and any explicitly
appointed catalog editors. Hiding the link is a product choice; **server-enforced
administrator authorization is required for every admin read/write/publish route**.
No admin controls are needed in the passenger Android/iOS UI for the first release.

### Access model

- Use the normal verified user login and a separate locked `catalog_admins`
  collection keyed to that user. The bootstrap membership is created through the
  trusted PocketBase dashboard/operations workflow. Public signup/profile updates
  must never grant catalog roles or edit this collection.
- Begin with owner/publisher access; editor access can save drafts but cannot
  publish or manage roles. A viewer role is optional. Check membership server-side
  on every request; the browser must not enforce permissions on its own.
- Keep the current superuser-only catalog import as an operations path. The admin
  UI must use dedicated membership-guarded draft/publish handlers, which call
  trusted server internals after validation. Never put a PocketBase superuser
  token, provider credential or service-account credential in browser storage or
  client code. Ordinary user record APIs remain locked against direct catalog writes.
- Expired login, role removal and account switching must stop editing/publishing.
  Return 401/403 to unauthorized requests and a guarded screen when opening the
  hidden URL directly. If cookie auth is chosen, include CSRF protection;
  keep bearer-token administration on the application's trusted origin.

### Editing workflow

1. Open the current published catalog as the base for a **draft**. Show its
   version, provenance and outstanding data gaps. Draft changes never mutate the
   active downloadable snapshot or the version used by saved trips.
2. Edit bus stops on a map and in a searchable list: original/display name,
   aliases, coordinates, locality, optional public code, active/retired state and
   reviewed platform/parent metadata. Allow adding a stop or moving its marker,
   with numeric coordinate input and undo. Preserve immutable station IDs for
   edits; allocate new IDs for new stops and never recycle retired IDs.
3. Keep the existing curated source ID namespace across append-only refreshes.
   An explicit merge of duplicates needs a reviewed alias/redirect map, impact
   preview and retained old identities, never a destructive name-based merge.
4. Edit route labels, titles, colors and availability; create/edit variants,
   branches and directions; add/remove/reorder stop **occurrences**, including
   repeated stop IDs on a loop. Changing one variant must not alter its opposite
   direction or every route sharing a stop.
5. View/edit the route polyline, move/add/remove vertices, and import/export
   GeoJSON. Show stop projections and lateral errors so the admin can review the
   actual road path and ordering. Keep explicit occurrence coordinates when they
   differ from the old name-collapsed station point. No inferred route is silently
   marked verified merely because geometry was saved.
6. Recalculate GPS `nsmartIds` lookup targets and distances after coordinate edits.
   They remain independent of station identity and passenger routes. The first
   editor uses the current derived radius/fallback policy. A later manual lookup
   override needs an explicit versioned contract and server validation; do not
   label hand-picked IDs as if they were computed by the current GPS rule.
7. Keep imported provider fields and manual corrections distinguishable. A future
   scrape enters a change-review inbox with field-level before/after differences;
   the admin chooses which additions/changes to accept. Never run an upstream
   scrape directly over the edited active network.
8. Show a preview with changed stops/routes, affected variants, missing geometry,
   deleted/retired references, GPS fallback distances, count changes and ID changes.
   Require a publish action on that concrete preview. Save an audit event with
   actor, base version, change reason, timestamp and change summary.

### Draft, validation and publication contract

Plan locked `catalog_drafts`, `catalog_admins`, and `catalog_edit_events`
collections. A draft stores a base catalog version, editor revision, structured
changes and state (`draft`, `validated`, `published`, `discarded`). Use server-side
optimistic concurrency on the draft revision; a stale editor receives a conflict
instead of overwriting another draft. If the active base changed, require an
explicit rebase/review of the intervening differences before publication.

Suggested guarded routes are `GET/POST /api/findmybus/admin/catalog/drafts`,
`PATCH /drafts/{id}`, `POST /drafts/{id}/validate`,
`POST /drafts/{id}/publish`, and `POST /rollback`. Publish takes the validated
draft revision and expected active version, and rechecks both inside the
transaction; a browser's prior validation result is not authorization to bypass
current validation.

The draft compiler must produce the same station/route/occurrence/lookup contract
as the repository builder, with parity fixtures rather than a divergent format.
Validate unique/stable IDs, references, WGS84 values, occurrence order/repetition,
geometry validity and known quality flags, lookup targets/distances, counts and
source provenance. Retiring a stop must not leave dangling current route refs;
changing a name/coordinate must not rewrite historical trip snapshots. A failed
compile or publish keeps the active version intact.

Publish an immutable version, then atomically switch the existing active-version
pointer. Retain every published version referenced by ride history. Rollback
switches that pointer to an existing validated version and records who/why;
it does not rewrite journals, delete later versions or silently discard drafts.
Back up drafts, admin membership, audit events and published versions together.

Admin acceptance: direct URL and raw API calls are denied to ordinary users;
signup/profile edits cannot self-promote; an editor cannot publish; role removal
takes effect; stale revisions/rebases fail safely; invalid geometry/references
cannot publish; a moved/renamed stop keeps its ID; repeated stop occurrences
survive editing; publishing/rollback is atomic; all changes are attributable.

## Phase 5: nearby stations and live bus autofill

The first NSmart request (`networkextended.php?action=get_cities_extended`) is
disabled. Continue using the static unified catalog for discovery and station
identity. The supplied NSmart-RE README documents the separate announcement
request, which was **not called or implemented in this phase**:

```text
GET https://online.nsmart.rs/publicapi/v1/announcement/announcement.php
    ?ibfm=TM00000&station_uid=<numeric nsmartId>
Header: X-Api-Authentication: <server-configured credential>
```

Use **each numeric ID in `station.nsmartIds` or `sourceStop.nsmartIds`**, never a
qualified string ID, scraper stop number, city ID or route ID. Select nearby
catalog coordinates using device GPS, union/deduplicate their lookup IDs, and
request the announcement data for each target. Multiple IDs are intentional and
do not require a platform choice. Prefer targets with `gps_radius`; retain
`gps_nearest_fallback` distance evidence so the UI can explain less local results
when the old provider snapshot has no nearby stop. With unavailable coordinates
and an empty array, keep ordinary logging usable.

Combine results by garage number (the sample uses `vehicles[].garageNo`), retain
the contributing request station IDs and response freshness, and use provider
vehicle coordinates plus line data to rank nearby buses. Deduplicate a bus seen
from several queried stations. Populate garage number/line from the selected bus;
do not derive route identity or passenger endpoints merely from the lookup ID.
The actual live-query/autofill flow is still a future app/backend adapter task.

The supplied `stationstuff/NSmart-RE/sample-response-announcment-6532.json` contains
four announcement rows, including a repeated 7A row, per-row `vehicles`,
`all_stations`, `seconds_left`, and flags such as `just_coordinates`, `arrival`
and `departure`. In that sample `line_number: "7A"` corresponds to
`actual_line_number: "70"`, while `line_number: "4"` has
`actual_line_number: "40B"`; neither numeric value should be joined directly to
JGSP scraper route IDs. The per-row `id`/`stations_number` (such as `5085`) is
also different from the queried station UID `6532`. Preserve these distinct
identifier domains in the future adapter. `all_stations` is useful static
evidence for those few sample lines but does not establish today's full network.

Before integration, validate the current response contract and provider access.
The sample may be old; response predictions and vehicle coordinates must carry source observation/
fetch timestamps and explicit stale/unavailable states. Determine whether each
vehicle is approaching versus merely associated with a station before claiming
an imminent arrival.

Prefer a backend adapter with a server-configured credential, bounded timeouts,
station-ID validation against the catalog, short caching, request coalescing and
rate limits. Do not ship the reverse-engineered README key in apps or commit it
into this backend. Nearby lookup can run locally over station coordinates; only
selected numeric station IDs need to go to the server. Do not transmit a user's
raw location unless the final feature actually requires it.

Test zero buses, malformed responses, unavailable credentials, retired/unknown
stations, timeout/offline mode, freshness, nearby opposite platforms, and no
automatic journal endpoint assignment from live vehicle locations.

## Phase 6: personal travel analytics

Analytics describe the selected user's recorded rides, for the same day/week/
month/year/custom range and journal filters as My trips. "Popular" means most
frequent in that user's records. Do not introduce community-wide travel patterns
or expose personal endpoints through public catalog/admin responses.

### Metrics and definitions

| Metric | Calculation and unknown-data behavior |
| --- | --- |
| Most popular time of day | Count rides by **recorded boarding hour**, 00–23 local time. Return all tied peak hours. Allow a weekday/hour heatmap; optionally group into clearly labeled morning/afternoon/evening/night periods |
| Time coverage | Show known boarding-time count and unknown count next to the time chart. Never use server creation time or exit time as a substitute; unknown times are excluded from hourly bins |
| Most visited stations | Separate boarding counts, exit counts and combined "rides involving this station" counts. The combined count includes a station at most once per ride, even if both endpoints are equal. Show all ties and total recorded endpoint coverage |
| Station diversity | Unique explicitly selected boarding/exit station IDs. Do not automatically group opposite platforms by name or count pass-through stops as visits |
| Most used lines/variants | Ride counts by selected source route/variant; preserve full labels. Keep unknown/free-text line labels in a separate visible bucket until a reliable adapter/user mapping exists |
| Ride totals and active days | Total rides, calendar days with a ride, average rides per calendar day and per active day (denominators shown), weekday distribution and daily/weekly/monthly trends |
| Frequent origin–destination pairs | Directional pairs of explicit endpoints on the same ride, with both known. A→B and B→A are separate; missing endpoints are excluded and counted as incomplete |
| Buses ridden | Unique garage numbers and most frequently ridden vehicles. Model/size breakdowns may use the ride's saved metadata; missing metadata remains unknown |
| Mapped distance and network coverage | Sum validated clipped route-distance estimates, include the number/percentage of rides with usable geometry, and show unique covered sections. Count a repeated ride's distance again, but only count a network section once for coverage |
| Ride duration, later | Only after the model records an explicit end date/time or a user-confirmed overnight relationship. Current independent clock times are insufficient; do not invent durations or average speed |
| Data completeness | Boarding/exit/time/route-context/map coverage and counts of partial rides. Unknown distance is not zero, and a nearest NSmart lookup fallback is not exact route evidence |

Hourly charts use `timeOfSighting` because that legacy field already stores local
boarding time. Keep midnight in hour 00. Do not convert those date-free local
clock strings through UTC or infer the user's boarding hour from device/server
timezones. A ride belongs to its recorded ride date; ISO weeks start Monday and
use ISO week-year at December/January boundaries. Explicitly label whether a
"morning" grouping is used; the default peak-hour result needs no arbitrary bands.

Finalize the ride/sighting model before shipping totals: add an explicit
`entryKind` contract (`ride`, `sighting`, `unknown`) across clients/sync/export.
Existing records cannot be reliably classified from a garage number alone. Offer
a user-reviewed bulk classification/import choice for legacy entries and report
unclassified entries separately, rather than silently counting every sighting as
passenger travel. This is future model work, not a catalog migration.

### Filtering, comparison and implementation

- Reuse one owner-scoped aggregation contract on Android, iOS and web; compute
  from the private synced journal state, not analytics events that could double
  count retries. Prefer local/offline aggregation where practical; any server
  analytics API requires the same verified owner authorization as journal sync.
- Use date ranges `[fromDate, toDateExclusive)` and selected journal IDs. Return
  metric definitions/version, total eligible rides, excluded unknowns and coverage
  alongside values, so all clients explain the same result.
- Recalculate after endpoint/time/line edits, deletes, restores, conflict resolution,
  imports and account/guest merge. Count a synced ride once by its stable record
  identity. Do not deduplicate different legitimate rides solely because garage
  number and date match; make copied/rekeyed imported journals understandable in
  the selected-journal filter.
- Catalog publication/rollback alone must not change historical ride counts or
  mutate selections. Resolve each ride against its pinned version; a distance
  improvement requires an explicit reviewed repair/recalculation policy.
- Permit a previous equal-length period comparison with clear dates. Handle no
  previous rides as "no prior data" rather than an infinite percentage. Separate
  actual zero counts from unavailable metrics.
- Selecting a time bucket, line or station filters the trip list/map; every chart
  has an accessible exact-value list/table. Export the owner's filtered rides/
  summary as CSV/JSON with metric definitions and completeness counts.
- Do not infer transfers, an unrecorded return ride, dwell time, home/work locations,
  fares, emissions, speed or a complete GPS track from sparse journal endpoints.
  Multi-leg journeys/transfers can be added later with explicit leg/group identity.

Analytics acceptance: known/unknown boarding times, midnight, ties, equal endpoints,
opposite platforms, loops, duplicate sync mutations, deleted/restored rides,
legacy sightings, journal filters, DST/date boundaries, leap days and ISO-week
boundaries produce consistent results across clients. Test that a different user
cannot read analytics or that user's endpoint data. Distance and duration charts
must display their coverage rules and never fill missing rides with zero.

## Delivery order

1. Publish this refreshed catalog backend (pipeline 3); keep older snapshots.
2. Build client catalog caches and optional endpoint/route-context sync, including
   ride/sighting classification and cross-client compatibility.
3. Deliver Routes and My trips maps with offline/partial-history support.
4. Deliver the guarded web admin draft editor and publish/rollback workflow;
   this can proceed in parallel with client work once the draft contract is stable.
5. Deliver nearby-bus lookup/autofill and personal analytics. Analytics can ship
   with the trip map and does not depend on the live NSmart endpoint succeeding.

UI work should verify Android/iOS/web small screens, keyboard navigation, contrast,
long Serbian names, and a usable list alternative for each map/chart. The current
local GPS review map is a data-review tool, not the shipped passenger or admin UI.
