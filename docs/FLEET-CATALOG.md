# Fleet catalogs and city guides

Visit `/#/cities/novi_sad` or `/#/cities/belgrade` on the web app. Both guides work without an account or network setup. Open a line to see stops and directions. **View map** opens the chosen direction. **Vehicle models** searches model names, operators and body styles. A documented model may have left service. [Sources and scope](https://github.com/milosvuksan/buslogger/blob/main/docs/HUB-SOURCES.md) describe coverage and terminology.

### Personal additions

In the log form enter a new model name, then use the personal model action. This saves a suggestion immediately for that city. The entry itself still needs to be saved. Models can also be managed in Settings. Guest presets live on the device. Account presets sync through the existing settings record. A personal preset never becomes a public directory listing. A saved ride can still contribute its recorded model and size to a user's published statistics if they share that city.

### Server setup

Back up the database and install the combined hooks and migrations as described in the [rollout guide](https://github.com/milosvuksan/buslogger/blob/main/docs/NETWORK-ROLLOUT.md). Migration `1794009606_fleet.js` seeds the public reference data once without changing journals or personal presets. Maintain it in the PocketBase dashboard using a superuser account. Raw collection access is locked. Each public endpoint returns only the reference data for that network.

| Collection | What to edit |
| --- | --- |
| `fleet_sizes` | Add a unique short label for a city. Existing values Single and Double mean rigid and articulated. Keep old labels to avoid fragmenting historical counts. |
| `fleet_models` | Set the network, mode, operator and model name. Select a size in the same city only when known. Provide an HTTPS source for documented and historical models. Use preset for suggestions that should stay out of the public guides. |
| `fleet_vehicles` | Optionally link an exact vehicle number to a model in the same city. Store reviewed aliases as a JSON array of strings. Preserve Cyrillic letters and leading zeros. Do not reuse a number or alias within the same operator and mode. |

Novi Sad uses `bus` for all entries, including electric buses. Belgrade has bus, minibus, electric bus, trolleybus, tram and BG Voz. Existing bus entries for П72002 remain readable. The reviewed listing appears under electric buses.

After editing, verify both public endpoints. Check that only the intended city's version changed. The version is a digest of the response content. The same server data yields the same version. Bundled versions identify a separate build of the offline data.

```sh
curl -fsS "$PB_ORIGIN/api/findmybus/networks/novi_sad/fleet"
curl -fsS "$PB_ORIGIN/api/findmybus/networks/belgrade/fleet"
```

Compare `models`, `sizes` and `vehicles` to the intended update. A cross-city relation or conflicting alias can make the feed unavailable. Restore the affected row and check again. A failed or invalid download leaves the client with its last validated copy or the installed snapshot. Newly installed offline clients see the bundled data until the first successful refresh. Logged models, sizes and vehicle identities stay as recorded. Historical inference for entries missing identity fields uses the existing compatibility mappings.

### Maintaining the offline release

Keep [reviewed source rows](../scripts/fleet_sources.json) current in this repository. Run `python3 scripts/build_fleet.py` for changes to legacy exact-number mappings and `python3 scripts/build_fleet_catalog.py` to refresh both offline snapshots. The generator preserves an existing migration. After the first release, ship subsequent database changes through new migrations or apply them in the admin dashboard. Test new installations and upgrades separately. Include future seed migrations in the fresh-install parity test.

Run `python3 pocketbase/tests/catalog_smoke.py "$PB" --export-dir .` against the pinned local PocketBase executable. The test compares a fresh database to the offline files, adds a model and a new size, checks that ordinary accounts cannot change the shared catalog and rejects a mistaken cross-city reference. The [browser test](https://github.com/milosvuksan/buslogger/blob/main/docs/NETWORK-ROLLOUT.md) checks direct guide links, exact route directions, inline personal models, offline use and sharing.
