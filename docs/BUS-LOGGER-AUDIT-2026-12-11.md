# Bus Logger audit · 11 December 2026

At the start of this review Bus Logger was a journal with optional cloud sync. Android and iOS exposed Overview, Rides, Stats and Settings. The full web client added Community. All three could store local ride times and optional private stations. The old Android live vehicle screen was outside the main navigation.

This review covered the local work in progress. No production server, accounts or data were inspected or changed.

## Highest-impact findings addressed locally

| Area | Failure observed in the code | Change |
| --- | --- | --- |
| Mobile accounts | Saving an outdated list could treat new rides from another device as deletions. An account change could leave a previous collection open. | Check the active account and original journal contents in the same save transaction. Refresh Android views on sync and reset editors on account changes. |
| iOS startup | Global defaults could repopulate an empty guest journal with signed-in data. | Read from the active database and restrict migration to pre-database installs. Ambiguous legacy copies remain untouched. |
| Web accounts | A late refresh could undo sign-out. A previous sync could continue after an account switch. | Ignore replies from superseded sessions and recreate account-specific UI on account changes. |
| Offline edits | Incomplete replies and full refreshes could lose queued changes. Browser storage failures were silent. | Commit each sync page together with its acknowledgements and cursor. Preserve newer edits. Warn about memory-only storage and keep the guest copy if a merge cannot be saved. |
| PocketBase | A new device could miss history after old events expired. Retrying a successful mutation could lose the revision needed for the next edit. | Send a full snapshot when the event history has a gap and return the original revision or conflict on retries. |
| Ride logging | Duplicate imports could reuse IDs. Date windows included one extra day and future rides. Web links could open the wrong collection for a frequently ridden bus. | Import Android copies with new IDs, reject malformed web imports, align date filters with daily charts and remember the selected web collection per account and tab. |
| Community | The web leaderboard omitted some bus and line leaders. The older dashboard showed sample users when the server returned an empty list. | Keep candidates for all three rankings. Show an empty state for zero public users and label offline sample data. |

Mobile users can also recheck email verification from Settings and receive a warning before signing out with pending edits. The full web client now sorts same-day rides by boarding time, prefills the garage number for repeat rides and keeps keyboard focus inside dialogs.

## Follow-up implementation

- **Logging.** The active logbook supplies garage suggestions. The newest nonblank model and size are chosen independently across collections. A suggestion can reuse a previous line and its title. Changing a garage leaves manually edited or cleared details alone. New entries default to Ride. Choose Sighting for a bus you saw. Mobile editors add date and time pickers.
- **Time on board.** Select the calendar week starting Monday, month, year or all time. View the most ridden bus, highest cumulative bus time, average ride, longest trip, active days and bus or line rankings by ride count or duration. Only rides with valid dates through today count. Timed coverage excludes missing or equal clocks and earlier exits until the user confirms Exit next day. Local clock differences ignore daylight saving and time zone changes. Overnight trips count on their boarding date.
- **Editing and navigation.** Open a recent entry from the mobile overview to edit it. Search by station or mixed scripts. The editors preview the duration. Web Stats keeps the selected collection when logging or reviewing entries. The mobile web header keeps the log action clear of the stats. Changing a garage number during editing now updates the history view.
- **History.** Older entries stay unclassified. Filter the Logbook and confirm a bulk change or edit an individual record. The web app also supports individual checkboxes during bulk review. General totals include every log. Only explicit rides contribute to private station rankings and boarding hours. Missing data is shown separately. A station used for both endpoints counts as one visit on that ride.
- **Routes.** All three clients bundle 196 route variants and 1,331 stations from the pinned Novi Sad catalog. Use Near me for a local search within 2 km. Board here opens an editable form for the selected stop. Find buses uses only numeric station IDs, and selecting a result suggests the garage and line. It never infers boarding. The network diagram is a snapshot. Route order and platform matches may be uncertain. The UI shows when responses were fetched and expires results after 90 seconds. No journey distance or arrival time is inferred.
- **Station picker.** Boarding, exit and sighting fields open an offline map scoped to the selected line. A general line shows its combined stops. Choose a variant for individual occurrences and sequence numbers. An exact direction or a compatible saved variant opens directly. A selected boarding direction can guide the exit picker. Location is requested once on opening. Near me recenters, Fit shows the route and All stops permits detours. If location is denied or no stop is within 2 km, the map shows the full route. Manual movement wins over a late location fix. Only confirming a stop changes the field. The List option retains the server-updated catalog.
- **Offline use.** Mobile opens the saved account offline, retries on reconnect and isolates rejected sessions. Browser writes use Web Locks when available. Older browsers reread persisted state before editing and cannot guarantee simultaneous writes. The web shell and station files require one successful online load over HTTPS or localhost. Browser storage restrictions can still prevent saving or offline reopening.
- **Release source.** [web/](../README.md) is the full client. The release script assembles its public profile extension with the parent PocketBase schema, sync and catalog code. The local legacy dashboard backup is in `webdeployed/legacy-dashboard-backup`. The separate `webdeployed/buslogger` checkout is an export target. Both directories stay outside the parent repository.
- **Community.** SQLite aggregates public logs without the old account and entry limits. Entry types, private stops and ride times stay out of the public responses. The server retains a dashboard for up to 30 seconds and invalidates it on successful record writes.

## Verification after the follow-up

| Check | Result |
| --- | --- |
| Android and shared code | 56 shared tests and 6 Android tests passed. The debug APK contains all six network assets. Android lint reported 0 errors and 59 warnings. The emulator failed to start. |
| iOS | Kotlin compiled for the ARM64 simulator. All 14 Swift files passed syntax parsing. An Xcode build and native runtime checks are still needed. |
| Web | 48 tests passed. Chrome verified calendar totals, collection filters, rankings and offline overnight edits at 320, 390 and 1280 pixels. Lint and the production build passed. Chrome verified offline reload, two simultaneous saves, manual autofill overrides, Cyrillic station search, partial bulk review, quota warnings and account switching. Map selection and fixture-based bus prefill passed at 390, 800 and 1280 pixels. Offline endpoint picking passed at 320, 390 and 1280 pixels. Simulated Android and iOS bridges covered location, cancellation and station selection. |
| Release | The source and standalone PocketBase packages passed isolated sync, privacy, history, classification and compatibility tests on 0.39.11. All 24 transit tests and the catalog and nearby smoke suite passed. Provider calls were simulated. |
| Load test | 500,401 synthetic public entries and 1,002 members produced exact totals. One local run took 5.98 seconds cold and 9 ms cached. Opting out the largest profile immediately returned 404 and reduced the public total to 400,400. Cold aggregation remains expensive at this scale. |

## Release checks

1. Back up the existing PocketBase installation. Apply the combined migrations and hooks from the export before clients. Confirm the sync capability flags for entry types, stations and overnight confirmations. Retain the deployed environment and database.
2. Verify guest import, account switching, offline reopening, pending changes and reconnect on Android and iOS hardware. Test location denial and repeat entry on each native platform.
3. For live lookup, activate a compatible catalog and configure an authorized `NSMART_API_KEY` on PocketBase. Check real provider responses before enabling live lookup for users. The local verification used synthetic responses and no production services.

## Reproduce locally

Run backend tests sequentially. The optional second smoke run uses a checkout exported to `webdeployed/buslogger`.

```sh
python3 -m unittest discover -s transit/tests
./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug :shared:testDebugUnitTest :shared:compileKotlinIosSimulatorArm64
(cd web && npm test && npm run lint && npm run build)
python3 scripts/export_web.py
python3 scripts/export_web.py --check
python3 pocketbase/tests/smoke.py /path/to/pocketbase
python3 pocketbase/tests/catalog_smoke.py /path/to/pocketbase
python3 pocketbase/tests/community_benchmark.py /path/to/pocketbase
# Optional if this checkout exists
python3 scripts/export_web.py webdeployed/buslogger --check
python3 pocketbase/tests/smoke.py /path/to/pocketbase --deployed-web
```
