# Deploy the transit catalog to db.losmi.rs

The catalog is implemented and verified with PocketBase `0.39.11` locally. No
production credentials or SSH deployment access were supplied, so this work has
not changed `https://db.losmi.rs`. These steps publish the completed artifact
without changing journal schemas or releasing station-aware clients.

Use the [combined server rollout](PRODUCTION.md) first. The current Caddy policy allows catalog administration only via a private tunnel. The examples below assume that tunnel is on local port 18090.

## 1. Verify the local artifact

Run from the repository root with Python 3.10+:

```bash
python3 transit/catalog.py build
python3 transit/catalog.py validate
python3 -m unittest discover -s transit/tests -v
python3 pocketbase/tests/catalog_smoke.py /path/to/pocketbase --export-dir .
python3 pocketbase/tests/smoke.py /path/to/pocketbase --export-dir .
```

The current pipeline 3 build is `novi-sad-21f70522cb2788f547c53faa`. It includes
35 reviewed stop codes for the [line 4 pilot](BUS-PLUS-STATIONS.md). Activate
the matching server snapshot before distributing updated clients so an old
selector response cannot hide those codes. Keep the previous version
`novi-sad-bc55ceae8b04411fc49da3c8` available for historical entries. Inspect
`transit/generated/report.json`: 973 original NSmart station IDs are present;
1,623 of 4,077 route stop occurrences remain unresolved. These are known data
limitations, not missing import batches. Review source redistribution terms
before enabling the public catalog on production.

## 2. Deploy schema and hooks

Use the existing PocketBase deployment process and take a backup first. Confirm
the server version matches `pocketbase/VERSION`; this change does not require an
upgrade from the pinned version. If production is older, test the upgrade and
existing sync hooks on staging first.

The combined release includes the following catalog files. Install the complete combined backend for current clients.

```text
pocketbase/pb_migrations/1794009600_transit_catalog.js
pocketbase/pb_hooks/catalog.pb.js
pocketbase/pb_hooks/lib/transit_catalog.js
```

Preserve existing hooks and migrations. With the layout in
`pocketbase/deploy/findmybus-pocketbase.service`, the destination directories are
`/opt/findmybus-pocketbase/pb_migrations` and
`/opt/findmybus-pocketbase/pb_hooks`. Restart the existing service:

```bash
sudo systemctl restart findmybus-pocketbase
sudo systemctl status findmybus-pocketbase --no-pager
```

PocketBase applies the new migration on startup. Verify the service logs and:

```bash
curl --fail --silent --show-error https://db.losmi.rs/api/health
```

`GET /api/findmybus/catalog/manifest` returns 404 until the first activation.
If import responds with a proxy body-size error, allow at least 8 MB JSON request
bodies for this superuser-only route (the application limit is 25 MB). The full
catalog is about 3 MB before the request's string escaping.

For a server that already has the first catalog release, update
`pb_hooks/lib/transit_catalog.js` and restart before importing pipeline 3.
No additional collection migration is needed. It validates and serves GPS
`nsmartIds` arrays, distances, fallback metadata and occurrence coordinates; pipeline 1/2 imports and
existing pinned snapshots remain supported. The new manifest includes
`nsmartLookupPolicy` and `nsmartLookupCounts`: all 767 source stops have lookup
IDs, 738 within 200 metres and 29 marked nearest fallbacks. The new source inputs
include all seven audited additions and four updated paths; existing IDs are
retained. The previous release is archived locally and should remain available
as its own pinned PocketBase snapshot after this import.

## 3. Stage the snapshot

Obtain a superuser authentication token from your existing administrative
workflow. Use it only on your own workstation, never in Android/iOS/web builds,
source files, or shell command arguments. If your admin account enforces MFA,
complete that normal flow first.

In Bash at the repository root:

```bash
read -rsp 'db.losmi.rs PocketBase superuser token: ' PB_SUPERUSER_TOKEN
export PB_SUPERUSER_TOKEN
python3 transit/catalog.py publish --url http://127.0.0.1:18090 --stage-only
```

The response includes the version, exact download SHA-256 and
`activated: false`. The server validates the complete snapshot and stores it in
one transaction. Staged versions are publicly downloadable by their pinned URL;
staging is an activation step, not a private preview.

Verify the pinned remote bytes match the local artifact:

```bash
python3 - <<'PY'
import hashlib
import json
from pathlib import Path
import urllib.request

raw = Path('transit/generated/catalog.json').read_bytes()
version = json.loads(raw)['version']
url = 'https://db.losmi.rs/api/findmybus/catalog/versions/' + version
with urllib.request.urlopen(url, timeout=60) as response:
    downloaded = response.read()
assert downloaded == raw, 'Remote snapshot differs from local artifact'
print(version, hashlib.sha256(downloaded).hexdigest())
PY
```

## 4. Activate and verify

Re-publishing the same bytes without `--stage-only` atomically activates them:

```bash
python3 transit/catalog.py publish --url http://127.0.0.1:18090
unset PB_SUPERUSER_TOKEN
curl --fail --silent --show-error https://db.losmi.rs/api/findmybus/catalog/manifest
```

Confirm the manifest version and SHA-256 match the staging result, and counts
show 973 NSmart stations and 196 routes. The active snapshot is available at
`https://db.losmi.rs/api/findmybus/catalog`. No passenger data or provider API key
is included. Clients should fetch the manifest, download its pinned snapshot,
validate the checksum and references, then activate their local cache.

## Roll back the active version

Keep previous versions; do not delete their records during normal refreshes. To
switch to a previous imported version, set an admin token as above and run:

```bash
read -rp 'Previous imported catalog version: ' PREVIOUS_CATALOG_VERSION
export PREVIOUS_CATALOG_VERSION
python3 - <<'PY'
import json
import os
import urllib.request

request = urllib.request.Request(
    'http://127.0.0.1:18090/api/findmybus/catalog/activate',
    data=json.dumps({'version': os.environ['PREVIOUS_CATALOG_VERSION']}).encode(),
    method='POST',
    headers={'Content-Type': 'application/json', 'Authorization': os.environ['PB_SUPERUSER_TOKEN']},
)
with urllib.request.urlopen(request, timeout=30) as response:
    print(response.read().decode())
PY
unset PB_SUPERUSER_TOKEN PREVIOUS_CATALOG_VERSION
```

On the first deployment there is no earlier catalog to activate. Restore the
pre-deployment database backup and remove these new hooks if you need to remove
the feature entirely. Existing journal sync remains independent of whether an
active catalog exists.
