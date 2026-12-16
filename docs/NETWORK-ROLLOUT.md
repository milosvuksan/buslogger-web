# Novi Sad and Belgrade rollout

Use the [production checklist](PRODUCTION.md) for the current Caddy, account and open log deployment. Release the network-aware server first. Old public profiles share only Novi Sad. Existing entries remain Novi Sad bus entries, and existing collections accept either city. The new client sends `supportsNetworks: true` on sync, restore and conflict resolution. Older apps can still write to legacy accounts. The server blocks their journal edits once an account has Belgrade entries or restricted collections.

## 1. Verify a candidate

Run from the repository root. Set `PB` to the absolute path of the executable matching [pocketbase/VERSION](../pocketbase/VERSION). The tests use temporary databases and loopback servers. Ensure ports 18091 and 18137 are available. The catalog smoke test verifies that the retired vehicle routes return 404.

```sh
"$PB" --version
python3 transit/catalog.py validate
python3 transit/belgrade/build.py --check
python3 -m unittest discover -s transit/tests
python3 scripts/export_web.py build/network-release
python3 scripts/export_web.py build/network-release --check
python3 pocketbase/tests/network_upgrade.py "$PB" --export-dir build/network-release
python3 pocketbase/tests/smoke.py "$PB" --export-dir build/network-release
python3 pocketbase/tests/catalog_smoke.py "$PB" --export-dir build/network-release
python3 pocketbase/tests/community_benchmark.py "$PB" --export-dir build/network-release
./gradlew :shared:testDebugUnitTest :app:testDebugUnitTest :app:assembleDebug :app:lintDebug :shared:compileKotlinIosSimulatorArm64 :app:assembleRelease :app:bundleRelease :app:lintRelease
(cd build/network-release && pnpm install --frozen-lockfile && pnpm audit && pnpm test && pnpm lint && pnpm build)
```

The first clean build needs the [pinned GTFS downloads](../transit/belgrade/README.md). Fetch them with `python3 transit/belgrade/build.py --download` before the check. Review any data changes in [the release report](../transit/belgrade/report.json). A refreshed release must keep the maps, selector and line choices on the same version. For fleet changes regenerate the four representations with `python3 scripts/build_fleet.py`, review the aliases and retain manual entry for unverified numbers. Use a fresh export directory for every new candidate.

After the production web build, run `python3 pocketbase/tests/network_browser.py "$PB" --export-dir build/network-release` in the parent repository. The optional browser test requires Playwright on Node's module path and Chromium (or set `CHROME_BIN` to Chrome). It uses loopback ports 18091 and 3218 and a temporary account. Add `--web build/network-release` to test a built standalone checkout.

On macOS generate the project with `./iosApp/generate-project.sh`, build the BusLogger scheme in Xcode, and exercise both cities on a simulator and device. Verify installation over a prior build with a local guest journal, pending changes and a signed-in account. Confirm cached maps, list pickers and journal editing still work in airplane mode on each client.

### Check storage limits on staging

Before opening writes, run these read-only checks on an isolated restored copy of PocketBase. They return aggregate counts only. Leave retained deletions in the result because they still take part in sync.

```sql
SELECT 'collections at history limit', count(*) FROM
  (SELECT owner, journal FROM entries GROUP BY owner, journal HAVING count(*) >= 10000)
UNION ALL SELECT 'accounts at entry limit', count(*) FROM
  (SELECT owner FROM entries GROUP BY owner HAVING count(*) >= 100000)
UNION ALL SELECT 'accounts at collection limit', count(*) FROM
  (SELECT owner FROM journals GROUP BY owner HAVING count(*) >= 100000)
UNION ALL SELECT 'accounts at pending conflict limit', count(*) FROM
  (SELECT owner FROM sync_conflicts WHERE status = 'pending' GROUP BY owner HAVING count(*) >= 100000)
UNION ALL SELECT 'old snapshots with uncertain completeness', count(*) FROM journal_versions
  WHERE json_extract(snapshot, '$.entryCount') IS NULL AND json_array_length(snapshot, '$.entries') >= 10000
UNION ALL SELECT 'largest stored history version in bytes', coalesce(max(length(CAST(snapshot AS BLOB))), 0)
  FROM journal_versions;
```

Investigate any counts at the limits before release. A full sync rejects more than 100,000 rows per account per entity type. Collection history rejects more than 10,000 rows or a serialized snapshot over 5,000,000 bytes. Test the largest representative collections with a real save, full sync and restore on staging. New snapshots can be larger than their predecessors. Restoring a legacy version at exactly 10,000 entries is blocked because older releases could silently truncate it. Preserve the backup and review oversized histories before enabling writes. Never discard pending edits to get under a limit.

## 2. Back up and deploy the server

1. Record the PocketBase version, application revision, installed hook and migration directories, and active catalog manifests and checksums. Keep the encryption key and service configuration available through the existing secret store.
2. Pause writes. Take a PocketBase backup and retain it securely with a copy of the previous server release. Test restoration on an isolated staging instance. Check entry counts, revisions, synced settings, restrictive access rules, retained versions and an existing public profile.
3. On staging, install both combined directories from `build/network-release/pocketbase/` into the service layout in [the backend guide](../pocketbase/README.md). Retain previous migrations and server-specific hooks. Never replace the live data directory with a build directory. Restart PocketBase and confirm the logs show successful migrations `1794009604_networks.js`, `1794009605_public_networks.js`, `1794009606_fleet.js` and `1794009607_open_logs.js`. Verify [both fleet endpoints](FLEET-CATALOG.md) before opening traffic. Repeat on production after staging passes. Keep external traffic paused during migration.
4. Check `GET /api/health` and run a verified test account sync with an empty mutation list. Confirm support for networks, station selections, entry kind, next-day exits and open logs. Compare a pre-upgrade collection and its history with the backup. Verify only the owner can retrieve private data. Use the private tunnel for administrative operations. The web proxy blocks catalog writes.

## 3. Stage and activate the selector

Set `PB_ORIGIN` to `http://127.0.0.1:18090` through the private SSH tunnel in the production checklist. The publisher prompts for a short-lived superuser token unless one is already available as `PB_SUPERUSER_TOKEN`. Keep that token out of shell arguments and app configuration. Run the first command separately on staging and production. Staged versions are publicly readable by their immutable URLs.

```sh
python3 pocketbase/deploy/publish_belgrade.py --url "$PB_ORIGIN"
```

The publisher checks the local report and verifies a byte-for-byte pinned download before returning the version. After review, set `BG_VERSION` to the exact version printed above and run the following checks.

```sh
python3 pocketbase/deploy/publish_belgrade.py --url "$PB_ORIGIN" --activate "$BG_VERSION"
curl -fsS "$PB_ORIGIN/api/findmybus/networks/belgrade/capabilities"
curl -fsS "$PB_ORIGIN/api/findmybus/networks/novi_sad/capabilities"
curl -fsS "$PB_ORIGIN/api/findmybus/catalog/manifest"
```

Confirm Belgrade reports `catalogAvailable: true` and `liveNearby: false`. Both cities retire nearby vehicle lookup. Its endpoints return 404. Novi Sad keeps its original catalog paths. The Belgrade selector refreshes separately from the bundled map and requires no live provider.

## 4. Release gates and rollback

- Deploy the new web build, then release Android and iOS to a small test group. Confirm guest-to-account sync, JSON import, mixed journals, scope changes, conflicts, history restore and cross-device edits. Test the same line and vehicle number in each city, aliases 1506 and 81506 on trams, an unnumbered BG Voz ride and a Cyrillic private vehicle prefix. Hidden entries must survive city and mode changes.
- Verify the legacy public endpoint returns only Novi Sad. Test `networkId=belgrade`, `novi_sad` and `all` against a private account, a legacy public account and an account sharing both. Remove one permission and repeat against a warm cache. Inspect logs, rankings, profiles and counts. No station snapshots, passenger times, service numbers, collection names or entry classifications should appear.
- Compare sync errors, conflicts, community latency, catalog failures and per-city availability to staging. Investigate unexpected changes in counts or permissions before expanding distribution. Exclude credentials, journal contents, passenger coordinates and identifiers from telemetry.
- If only the catalog is faulty, activate the previous pinned version with the same publisher and verify its checksum. Keep bundled assets and saved station snapshots intact. For a client regression, pause distribution and retain the network-aware server. Avoid reinstalling an older app over a migrated local database.
- If server migration fails before writes resume, restore the tested backup together with the corresponding server release. After new writes, keep public endpoints offline if necessary, back up current data and repair forward. A blind downgrade can discard new rides or publish them under obsolete sharing rules. Reconcile subsequent writes before switching to any recovered database.
