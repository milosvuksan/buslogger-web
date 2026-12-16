# Boarding and exit stations for logged rides

Status (2026-11-07): the catalog backend and the first optional passenger station implementation are now in the repository. Android, iOS and web have station selectors and private endpoint display; shared storage, sync, exports and history support the new fields. Maps, live announcements and station analytics remain deferred. See [the catalog contract](../transit/README.md), [deployment instructions for db.losmi.rs](TRANSIT-CATALOG-DEPLOYMENT.md), and [the implementation follow-up](STATION-MAPS-AND-ANALYTICS-NEXT.md).

## First passenger implementation (2026-11-07)

Implemented:

- Optional, independent `boardingStation` / `exitStation` snapshots on shared and Swift entries; old exports decode with unknown endpoints. Copy/rekey preserves snapshots.
- SQLDelight migration `3.sqm` adds nullable station JSON and a public catalog cache without changing ride IDs, revisions, clock times or queued legacy mutation JSON.
- PocketBase migration `1794009601_ride_stations.js` adds bounded optional JSON. Sync events, current-state snapshots, conflicts, tombstones and journal versions carry the private selections. An omitted field preserves the current server value; explicit null clears it. Restoring a pre-feature version clears both endpoints.
- Android/iOS use one shared validated catalog repository and atomic SQLite cache replacement. Web validates and caches a whole catalog with an atomic browser storage write. Failed downloads keep the previous cache; refreshes never rewrite journals. There is no bundled new catalog or live NSmart request.
- Search supports Serbian Latin/Cyrillic, accent matching and IDs/codes. Results retain distinct same-name IDs, locality and precision hints. Explicit route selection retains zero-based occurrences, including repeated stations and null direction IDs. All stations remains available. Route order/platform precision is labeled unverified; saving an order warning explicitly keeps the chosen endpoints.
- Android/iOS add and edit forms, home/history summaries, and a web private ride list/editor support adding, replacing and clearing selections. Changing the line preserves selections. Existing clock-time values are independent.
- Public web profiles still use an explicit field allowlist excluding passenger endpoints. Web current-state loading now requests `snapshot: true`, avoiding historical event duplication/stale rides. Public hook helpers are loaded from `lib/findmybus_web.js` in each isolated handler.

Deployment: the already published catalog does **not** need reimporting. Deploy the new journal migration and the updated main hooks before releasing these clients. Include the web hook's new `lib/` helper when deploying the web extension. Sync responses advertise `supportsStationSelections`; clients retain local station edits / the web form rather than silently sending selections to an older catalog-only server. Rides without stations continue working against the older contract.

Verified on this Linux host: shared tests including real SQLite migration/storage/guest merge, Android debug build, web TypeScript/lint/unit tests and production build, combined PocketBase app/web sync/privacy tests, catalog integration tests, and a browser edit of a legacy ride with Cyrillic search, explicit route selection, changed line and wrapping endpoint display at a 390-pixel viewport. SwiftUI host changes require an Xcode/macOS build and device review before release; Android ↔ iOS device sync is not yet manually verified.

Remaining refinements: reliable line-to-variant ranking, downstream exit suggestions, explicit unavailable-station badges, complete native small-screen/keyboard/accessibility review, publication/source-rights review already described in the catalog contract, and the separate maps/admin/live/analytics phases. Web journal saves still require a connection; cached station search does not add an offline web mutation queue. No ride/sighting classification or distance/duration inference is introduced.

## Supplied-data decisions (2026-11-06)

The offline catalog combines JGSPGTFS's generated network files with the supplied NSmart-RE `sample-response-cities-extended.json`; the disabled cities endpoint is never queried. Following the reviewed 2026-11-07 merge, it retains all 973 NSmart station IDs, 767 source stop records (760 original plus seven additions), 196 directional routes and 4,077 ordered occurrences. The 4A/4B extensions and 52A/52B reroutes are included. Original curated stop fields and qualified IDs were preserved; the previous release is archived. JSON/SQLite builds remain reproducible and PocketBase uses immutable snapshots with atomic activation and rollback.

Use `nsmart:station:<numeric-id>` for original NSmart identity. NSmart distinguishes many same-name stops but does not establish a formal platform hierarchy. The scraper collapses equal names and generates local stop IDs; coarse fallback identities are scoped to the exact scraper station snapshot and retain scalar `nsmartId: null`.

Clarification on 2026-11-07: NSmart IDs are used only for nearby-bus requests and later garage/line autofill. Independent GPS-based `nsmartIds` arrays retain all targets within 200 metres or an explicitly marked nearest-distance fallback. The refreshed 767 source stops all have IDs, with multiple IDs on 660 stops. Requests use these arrays; exact platform identity is not a prerequisite. Preserve journal/route identity separately. Original raw scraper data and manual station corrections remain unchanged; the reviewed additions are in the curated catalog inputs.

There are 2,454 automatically inferred occurrence/platform matches and 1,623 unresolved occurrences; none are independently reviewed yet. Route order remains the scraper's unverified geometry-derived order. Two source routes lack paths, four lack geometry, eighteen have non-monotonic projections and eight contain repeated source stops. Keep these limitations visible to later selectors and distance calculations. The follow-up plan now specifies separate Routes/My trips maps, an authenticated hidden web admin draft editor, and personal analytics including peak boarding hours and station visits.

Occurrence indices are zero-based. Save `catalogVersion`, `routeVariantId` and `sequence` together when route context is known. The supplied data has no authoritative `directionId`: it remains null, and must not be required when validating an otherwise complete variant/sequence pair. Full source labels and route groups are retained; do not infer a route from only a numeric prefix. Parent stations, platform labels, public stop codes, capture dates and active-service status are not invented.

The remaining sections retain the full passenger specification. The first implementation above delivers its core station/storage/sync paths; unchecked acceptance items and the refinements listed above still need release verification.

## Intended behavior

A journal entry can optionally record the exact station where the user boarded and the exact station where they left the bus. For example, a ride can read `Railway Station (platform 2) → Liman IV`, alongside its bus, line, date, boarding time, and exit time.

Both stations are optional and independent: a user can save immediately after boarding, then edit the same entry to add the exit station later. Existing entries and sightings where the user did not ride remain valid with neither station selected. Logging still requires only the garage number.

Boarding and exit clock times are already implemented independently of stations. The boarding time uses the existing `timeOfSighting` field for compatibility; the exit time uses `exitTime`. Either can be unknown, and a ride can be saved before the exit time is entered. The date is the ride date; an earlier exit clock time is allowed for overnight rides. No exit date or duration is inferred. When station selections are added, pair `boardingStation` with boarding time and `exitStation` with exit time without replacing or guessing either value.

## Data needed before implementation

Obtain a small representative sample and a complete dataset, then confirm the following contracts. The names below describe the proposed internal adapter, not a promised provider API.

| Input | Required for | Questions to resolve |
| --- | --- | --- |
| Stable station/platform identifier | Exact saved selections | Is an ID a physical platform, a whole station, or a route-specific stop? Can it be reused? |
| Station name and optional public stop code | Search and display | Are Serbian Latin and Cyrillic names present? Which is canonical? |
| Parent-station/platform relationship | Disambiguating opposite directions | Can two opposite platforms share a name? Are platform names available? |
| Coordinates and their reference system | Nearby suggestions and map preview, if shipped | Are latitude/longitude numeric WGS84 values? How accurate are they? |
| Route ID and display number | Restricting suggestions to the selected line | Does `actualLineNumber` identify a route or only its public label? |
| Direction and route-variant IDs | Correct sequence validation | How are short workings, branches, and circular lines represented? |
| Ordered station occurrences for each route variant | Distinguishing repeated visits and validating order | Can a station appear several times on a loop? Is sequence stable between dataset versions? |
| Dataset version, source, and update mechanism | Offline cache updates | Static file, API, or feed? How are deleted/renamed stations represented? |
| Usage and redistribution terms | Shipping the station catalog | May the catalog be bundled and cached? Is attribution required? |

A catalog with stable station IDs and names is enough for a basic searchable selector. Direction filtering, route ordering, distance, and maps must wait for the corresponding data. Missing route data must not block saving a legitimate station selection.

The current `StationInfo` in `shared/.../model/CoreModels.kt` contains only a name, `stationsBetween`, and GPS strings. It does not establish stable station identity, route variant identity, or an ordered catalog. The current live bus `stationName` is the vehicle's reported station; it is not proof of where a passenger boarded. Inspect the real dataset before reusing either model.

## Proposed catalog model

Keep catalog records separate from the user's journal. Use provider-qualified identifiers so a later second data source cannot collide with the first.

```kotlin
@Serializable
data class TransitStation(
    val id: String,                 // provider-qualified stable platform/stop ID
    val name: String,
    val stopCode: String? = null,
    val parentStationId: String? = null,
    val platformLabel: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val active: Boolean = true
)

@Serializable
data class RouteStopOccurrence(
    val routeVariantId: String,
    val directionId: String,
    val stationId: String,
    val sequence: Int
)
```

A route occurrence is identified by variant, direction, and sequence, not station ID alone. Preserve platform IDs even when platforms belong to the same parent station. If the source has only station-level identity, label that limitation in the selector instead of claiming platform precision.

Normalize whitespace and build an accent-insensitive search index for names and codes. Add Cyrillic/Latin matching only with a tested normalization/transliteration rule. Display the provider's original name. Do not use a name as a stable key.

## Proposed journal fields and export format

Add two optional nested values to the shared `JournalEntry` and matching Swift model. Defaults must be null/absent so historical entries decode unchanged.

```kotlin
@Serializable
data class RideStationSelection(
    val stationId: String,
    val nameSnapshot: String,
    val stopCodeSnapshot: String? = null,
    val platformSnapshot: String? = null,
    val catalogVersion: String? = null,
    val routeVariantId: String? = null,
    val directionId: String? = null,
    val sequence: Int? = null
)

// New fields on JournalEntry:
val boardingStation: RideStationSelection? = null
val exitStation: RideStationSelection? = null
```

Save a stable ID plus display snapshots so exports remain readable offline, after a rename, or without the catalog. Route context belongs to the individual selection: an occurrence must never silently change when a catalog updates.

An illustrative future JSON entry (all IDs are placeholders):

```json
{
  "id": "ride-example",
  "garageNumber": "1247",
  "lineNumber": "7A",
  "dateOfSighting": "2026-11-06",
  "timeOfSighting": "08:15:32",
  "exitTime": "08:42:10",
  "boardingStation": {
    "stationId": "provider:platform-001",
    "nameSnapshot": "Railway Station",
    "platformSnapshot": "Platform 2",
    "catalogVersion": "example-v1",
    "routeVariantId": "provider:7a-outbound",
    "directionId": "outbound",
    "sequence": 3
  },
  "exitStation": {
    "stationId": "provider:platform-020",
    "nameSnapshot": "Liman IV",
    "catalogVersion": "example-v1",
    "routeVariantId": "provider:7a-outbound",
    "directionId": "outbound",
    "sequence": 14
  }
}
```

Do not silently convert free text into an authoritative station ID. If custom stations become necessary, explicitly design a separate custom-selection representation before implementation. The initial version should select catalog stations only.

## Add/edit flow

1. Keep the existing bus details, date, boarding time, and exit time fields. Add optional `Boarded at` and `Exited at` selectors in a scrollable form.
2. Opening either selector shows search by station name and stop code. Each result shows a distinguishing platform/direction/code or locality when available.
3. If the selected line maps reliably to route variants, show its stations first. Provide `All stations` for detours, unknown variants, and historical rides.
4. If a direction is known, use route order for results. Otherwise, show direction clearly and ask the user to choose when needed; never guess solely from the public line number.
5. Selecting boarding may suggest downstream exits when the same variant is known. Allow the user to override the suggestion.
6. Each field has a clear action. Save partial selections and support adding an exit later.
7. Show `Boarding station → Exit station` on ride details/history. With one selection show `Boarded at …` or `Exited at …`; with none omit the station row.
8. Changing line or direction preserves existing selections. Show a compatibility hint and let the user replace or clear them; never silently discard saved data.

Opening from a live bus may prefill the bus/line as today. Its reported station may be offered as a clearly marked suggestion requiring user selection. GPS may rank nearby stations only with normal location permission and must not silently assign either endpoint.

## Validation and unusual routes

- Validate nonempty IDs and name snapshots, field lengths, and paired route-occurrence metadata at the shared boundary and on the server.
- Unknown or incomplete route data permits saving with a nonblocking hint.
- When both selections refer to the same known linear variant, flag an exit occurrence before boarding. Allow correction or an explicit override for diversions or imperfect data.
- A repeated station ID on a circular route can represent a valid journey: use occurrences, not just station equality. Without occurrence data, treat equal endpoints as ambiguous rather than impossible.
- A station removed from the current catalog remains visible through its saved snapshot. Mark it unavailable for new selection; do not delete it from old rides.
- Never calculate stop count from identifier differences. Derive it from validated route occurrences. Defer distance and duration statistics from this initial feature.

## Offline storage and catalog lifecycle

Introduce a catalog repository with a local cache, version metadata, and an adapter for the actual supplied format. Download or import into temporary tables, validate identity/reference integrity, then activate the new version atomically. A failed update must keep the previous usable catalog.

The journal needs only the selected station snapshots, not a complete catalog copy. It must remain usable when the catalog is missing or the network is unavailable. Resolve by ID on read when useful, but preserve the original snapshots; catalog refreshes must not mutate journal entries or enqueue thousands of journal sync changes.

## Storage, sync, and backward compatibility

Implement together across these paths:

| Component | Required work |
| --- | --- |
| Shared model and `JournalCodec` | Optional station selections, backward decoding, round-trip export/import |
| SQLDelight `FindMyBus.sq` | Nullable selection JSON columns (or explicit columns after final schema review), forward migration, unchanged IDs/revisions |
| `OfflineJournalStore` | Read/write, change detection, mutation payloads, tombstones, account/guest merge, cloud change application |
| PocketBase migrations | Optional selection JSON fields with bounded, validated content |
| `pb_hooks/lib/findmybus.js` | Record payloads, full snapshots, validation, equality checks, conflicts, journal version snapshots |
| `pb_hooks/findmybus.pb.js` | Version restore includes both station selections; restoring a pre-feature version yields unknown stations |
| Android `JournalEntryDialogs.kt` | Search selectors, editing, clearing, offline/error states |
| Android `JournalScreen.kt` / `HomeScreen.kt` | Station summary with wrapping that leaves time and edit controls readable |
| iOS `Models.swift`, `UI/Sheets.swift`, `UI/LogbookTab.swift`, `UI/HomeTab.swift` | Codable defaults, selectors, display, rekeyed exports and imports |
| Web `lib/types.ts`, `lib/api.ts`, `components/BusPlatform.tsx` | Optional form selections and private ride display, same payload contract |

An omitted field from an older client must preserve the server's current station selection. An explicit null from a newer client clears it. Conflict comparisons should distinguish a real station edit from an older client merely omitting fields. Revisions still protect simultaneous edits; show endpoint differences in `ConflictView` so users can make an informed choice. Avoid catalog-version-only conflicts when the saved selections are unchanged.

Deploy backend schema/hooks before station-aware clients. Test old-client edits and queued pre-upgrade mutations. Imports from old formats leave endpoints unknown; do not infer them from a bus's present location or previous rides.

## Privacy and public surfaces

Endpoints are personal travel details. Keep them within owner-authorized journal sync, backups, and exports. Do not add them automatically to the public community profile/feed. A future public endpoint-sharing feature needs its own explicit opt-in and response-field review. Catalog data can be public; passenger selections remain private journal content.

## Implementation sequence after data arrives

1. Inspect representative records for opposite platforms, duplicate names, branches, loops, and deleted stops. Document provider mapping and unresolved limitations.
2. Build and validate the catalog importer/cache and search. Prove stable identity and route-occurrence handling before touching journal UI.
3. Add shared selection models, SQLDelight and PocketBase migrations, validation, sync, history restore, and export/import support.
4. Implement Android selectors and details first, then matching iOS and web paths. Keep ordinary logging possible without stations.
5. Exercise existing-data upgrades and multi-device sync before release. Document catalog refresh/version policy and source attribution.

## Acceptance and test checklist

- [x] Log with neither endpoint, boarding only, exit only, and both endpoints.
- [ ] Edit, replace, and clear either endpoint without changing the ride ID/date/boarding time/exit time.
- [ ] Search ambiguous names, accented names, codes, and opposite platforms; choose the exact result.
- [ ] Change line/direction without silent data loss; handle unknown lines and detours.
- [x] Distinguish repeated stations on circular routes when occurrence data exists.
- [ ] Log and edit offline with a cached catalog; keep existing selections readable with no catalog.
- [x] Refresh a catalog containing renamed/deleted stops without rewriting historical rides.
- [x] Migrate an existing local database; legacy entries retain unknown endpoints.
- [x] Export/import and copy/rekey a journal with complete selection snapshots.
- [ ] Sync Android ↔ iOS ↔ web; an endpoint-only edit queues a mutation.
- [x] Older clients omit station fields without erasing them; explicit null clears one endpoint.
- [ ] Resolve simultaneous endpoint edits and delete/edit conflicts; show meaningful station differences.
- [x] Restore both pre-feature and station-aware journal versions.
- [x] Enforce owner isolation and confirm public API responses omit passenger endpoints.
- [ ] Verify small-screen layouts, long station names, keyboard navigation, and accessibility labels.

## Decisions to finalize from the supplied data

Confirm platform versus parent-station precision, source format and update rights, route-direction mappings, handling of route loops/branches, availability of historic catalog versions, and whether custom station entry is needed. Record those decisions here before implementation. This plan intentionally does not depend on a guessed station API or invented production station IDs.
