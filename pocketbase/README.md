# BusLogger · PocketBase

This directory contains the reproducible schema, sync API, history/restore API,
conflict handling, retention job, and production deployment examples. Runtime
data and credentials are intentionally excluded from Git.

## Local development

1. Download the pinned PocketBase release listed in `VERSION`, extract the
   `pocketbase` executable into this directory, and make it executable.
2. Run `./pocketbase serve --http=127.0.0.1:8090`.
3. Open `http://127.0.0.1:8090/_/`, create the first superuser, and configure
   the application URL and SMTP sender.
4. In the repository root, copy [`.env.example`](../.env.example) to
   `.env.local` and restart Next.js. The [web proxy](../app/api/pocketbase/)
   reads `POCKETBASE_URL` on the server.

The migration runs automatically and creates all collections. Synced
collections allow owner-scoped reads/realtime subscriptions but lock direct
writes. All writes go through `/api/findmybus/*` so revision checks, events,
and journal snapshots are atomic.

## Production

For the current service, use the [db.losmi.rs checklist](../docs/PRODUCTION.md) and the hooks and migrations in this directory.

1. Create an unprivileged `pocketbase` system user, `/opt/findmybus-pocketbase`
   for the binary/hooks/migrations, and `/var/lib/findmybus-pocketbase/pb_data`
   for writable state.
2. Install the pinned executable plus `pb_hooks` and `pb_migrations` under
   `/opt/findmybus-pocketbase`.
3. Install the environment and systemd examples, replace the encryption key,
   then enable and start the service.
4. Install the account page and validate the [Caddy site block](deploy/Caddyfile.example) before reloading Caddy. Do not expose port 8090 publicly.
5. In the dashboard configure SMTP, require verification, enable rate limits,
   restrict superuser IPs, and enable superuser MFA.
6. In Settings > Backups configure a dedicated S3-compatible bucket with cron
   `0 3 * * *` and `cronMaxKeep` 30. Perform restore drills against a separate
   staging instance.

Before every PocketBase upgrade, create a backup, read all changelog entries
between the pinned and target versions, test migrations/hooks on staging, and
only then replace the production binary.

## API summary

- `POST /api/findmybus/sync` — pass `snapshot: true` to get the full current state
  instead of the event log (the web client does this on first sync)
- `GET /api/findmybus/history/{journalId}`
- `POST /api/findmybus/history/{versionId}/restore`
- `POST /api/findmybus/conflicts/{conflictId}/resolve` — `choice` is `local`
  (re-apply this device's version, including deletes), `cloud` (keep the
  server copy) or `delete`; resolving an already-resolved conflict succeeds

A revision mismatch only becomes a conflict when the versions really differ:
deleting an already-deleted or missing record, or re-sending identical
content, is accepted silently. Resolving a conflict emits a `conflict` event
with the new status so every device drops it.

If a client misses events that have expired, sync sends the current account
snapshot, including when a new device starts at cursor zero. Retrying a
mutation whose event is still available returns its original revision or
conflict ID. A newer queued edit can then use the acknowledged revision without
overwriting a subsequent change from another device.

The sync/history/conflict routes above require a verified `users` auth token in the `Authorization` header.
Never distribute superuser credentials or impersonation tokens in a client app.

## Unified transit catalog

The independent migration `1794009600_transit_catalog.js` and `catalog.pb.js`
add immutable station/route snapshots and an atomic active-version pointer.
Public read routes are `/api/findmybus/catalog/manifest`,
`/api/findmybus/catalog`, and `/api/findmybus/catalog/versions/{version}`.
Import/activation routes require superuser authentication. These collections
contain catalog data only and do not change passenger journal sync.

Build the local JSON/SQLite source with `python3 transit/catalog.py build` from
the repository root. The disabled NSmart cities endpoint is not used. See the
[catalog contract and coverage report](../transit/README.md),
[db.losmi.rs deployment runbook](../docs/TRANSIT-CATALOG-DEPLOYMENT.md), and
[station data notes](../docs/BUS-PLUS-STATIONS.md).
Run `python3 pocketbase/tests/catalog_smoke.py /path/to/pocketbase --export-dir .` for isolated
real-server import, checksum, access-control, activation and rollback checks.

## Ride time upgrade

Deploy `pb_migrations/1793923200_ride_time.js` and
`pb_migrations/1793923201_exit_time.js` with the updated hooks before releasing
clients with boarding and exit times. PocketBase applies optional
`time_of_sighting` (boarding time, legacy field name) and `exit_time` fields
on startup. Existing rides retain unknown values for missing times.
Sync accepts blank, `HH:mm`, or `HH:mm:ss` for each field and stores
second-precision local clock times. Older clients that omit either field
preserve its current value; a blank value explicitly clears that field.
History restores include both times. No exit date or duration is inferred.


### Overnight rides

Apply `1794009603_exit_next_day.js` with the main sync hooks. Verify
`supportsExitNextDay: true` in a signed-in sync response. The private
`exitNextDay` boolean records a rider's confirmation that the exit is on
the following day. Existing rows default to false even when the exit clock
is earlier than boarding. Omitted fields preserve the saved value on edits.
Explicit false clears it. Restoring a version created before this field
resets it to false. The two clocks remain independently optional.

### Optional passenger stations

Deploy `1794009601_ride_stations.js` and the updated `findmybus.pb.js` /
`lib/findmybus.js` before station-aware app/web releases. The existing catalog
snapshot needs no reimport. `entries.boarding_station` and `exit_station` are
owner-only bounded JSON; public profiles must continue to omit them.

A station snapshot contains `stationId`, `nameSnapshot`, optional display fields
and optional catalog/variant/sequence context. Direction may be null. Sync
omission preserves the current value; explicit null clears it. Full snapshots,
events, conflicts and journal version restore retain station values; restoring a
version that predates these fields resets them to null. Catalog refreshes never
rewrite passenger records. `supportsStationSelections` in sync responses guards
station-aware clients against a catalog-only or rolled-back journal server.

## Rides and sightings

Apply `pb_migrations/1794009602_entry_kind.js` with the matching
`pb_hooks/findmybus.pb.js` and `pb_hooks/lib/findmybus.js`. Verify that a
signed-in sync response reports `supportsEntryKind: true` before releasing
clients that classify entries.

The `entryKind` field accepts `ride`, `sighting` or `unknown`. Existing entries
start as `unknown`. An older client that omits the field preserves the stored
choice on edits. An explicit `unknown` clears the classification. Restoring
a version from before the migration restores its entries as unclassified.
The local SQLite migration leaves previous mutation payloads unchanged.

Mobile clients load the encrypted session and local account before they
contact PocketBase. A connection failure keeps that account available
offline. A rejected session hides its local data and keeps pending edits
for the same owner to resume after signing in. Explicit sign-out clears
the local account after a warning if changes are still pending.

## Open logs and web community

Install `1794009607_open_logs.js` and the matching hooks. Sync advertises `supportsOpenLogs`. An explicit `isOpen: true` requires a ride with a start time and no exit details. Legacy edits preserve the flag unless they remove the boarding time, add exit details or change the entry type. Restoring old snapshots defaults to closed. Public responses omit the flag. Retire the old nearby hooks and provider key as described in the [production checklist](../docs/PRODUCTION.md).

Deploy [pb_hooks](pb_hooks/) and [pb_migrations](pb_migrations/) together. Public aggregates include all entry types and exclude deleted entries, deleted collections and private profiles. Public responses omit passenger times, stations and classification. The dashboard caches a page locally for up to 30 seconds with invalidation on successful user, journal or entry writes. Restart PocketBase after any direct database maintenance that bypasses record hooks.

## Regression tests

The smoke suite loads the sync and public profile hooks into a temporary test
server and verifies legacy queued edits, explicit clears, endpoint-only conflicts,
old-version restore, owner isolation and public profile response privacy.
It also checks dropped responses and recovery after event retention. Run these
commands from the repository root, one at a time. Set `PB` to the pinned executable.
Use `--export-dir .` to load the backend and public catalogs from this checkout.

```sh
PB="$PWD/pocketbase/pocketbase"
python3 pocketbase/tests/network_upgrade.py "$PB" --export-dir .
python3 pocketbase/tests/smoke.py "$PB" --export-dir .
python3 pocketbase/tests/catalog_smoke.py "$PB" --export-dir .
python3 pocketbase/tests/community_benchmark.py "$PB" --export-dir .
```

## City fleet catalogs

Install `1794009606_fleet.js` and `fleet.pb.js` together. See [catalog administration and verification](../docs/FLEET-CATALOG.md) for the two public GET endpoints, operator and alias rules, editable records, and offline fallback behavior.
