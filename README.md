# BusLogger · Web

**Your transit logbook, offline maps and community in one browser tab.** Save rides in Novi Sad and Belgrade. Start with a guest journal or sign in to sync across devices.

This repository contains the **Next.js website, PocketBase backend and transit data tools**. The [Android and iOS apps](https://github.com/milosvuksan/buslogger-app) live in a separate repository. You can build and test the website from this checkout alone.

[Quick start](#quick-start) · [Design preview](#design-preview) · [Log details](#log-details) · [Stats](#time-on-board) · [Backend](#backend-and-release)

| Directory | What it contains |
| --- | --- |
| [app](app/) | Next.js App Router, React components and local journal storage |
| [public/network](public/network/) | Offline maps, station selectors and fleet data |
| [pocketbase](pocketbase/) | Account and sync APIs, public profiles, hooks and migrations |
| [transit](transit/) and [scripts](scripts/) | Source data, catalog validation and fleet generators |
| [tests](tests/) | Journal, network, analytics and sync regression tests |
| [prototype](prototype/) | Browser previews for phone and desktop layouts with sample trips |

## Quick start

Use Node.js 22.13 or newer and pnpm 11.19.0 as specified in [package.json](package.json). Run the Next.js commands from the repository root.

```sh
git clone https://github.com/milosvuksan/buslogger-web.git
cd buslogger-web
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). The guest logbook works without PocketBase.

For accounts and sync, [start PocketBase locally](#backend-and-release), copy [`.env.example`](.env.example) to `.env.local` and restart Next.js. The template points to `http://127.0.0.1:8090`. Keep `POCKETBASE_URL` server-side. The browser uses the same-origin [API proxy](app/api/pocketbase/).

## Design preview

This optional static preview runs in a browser independently of Next.js. The preview uses a fictional account, resets trips on reload and remembers only the theme. Try **Repeat commute**, transfer to another line, or open a vehicle's history from Stats.

```sh
python3 -m http.server 4277 --bind 127.0.0.1 --directory prototype
```

[Desktop](http://127.0.0.1:4277/) · [Phone](http://127.0.0.1:4277/mobile.html) · [Review walkthrough](prototype/README.md) · [Light theme](prototype/preview-light.png)

![Dark theme preview of the web and phone layouts](prototype/preview.png)

## Offline storage

After the first successful production load over HTTPS or localhost, the service worker saves the public app shell, icons and network data. Private journal data stays in browser storage. API responses are excluded from the shell cache. Export important guest collections before clearing site data. Where Web Locks are unavailable, edit in one tab at a time.

## Log details

Choose a level during setup, when creating an account or under **Settings → Log details**. The choice controls which fields appear first. A line or a garage number is enough to save a new entry. For BG Voz, use a corridor or a train marking.

| Level | Fields shown first |
| --- | --- |
| Minimum | Line, make or model, and size |
| Recommended (default) | Adds garage number and boarding stop |
| Detailed | Also expands both times and the exit station |

A fresh **Minimum** ride shows no station picker and requests no location until you expand the station fields. Stops chosen in Routes or saved on an existing entry stay visible.

All levels prefill the current boarding time. For a ride today without exit details, **Keep log open** is on by default. Turn it off to skip the reminder. Choose **Close log** on Overview or Logbook to fill the current exit time and suggest stops again. Confirm to update the same ride. Cancel keeps it open. Older incomplete entries stay closed.

Use **Repeat commute** to start with the line and boarding stop of a completed ride. When boarding another bus, transfer to close the previous ride at the new boarding time, or keep both open. Close overnight rides separately.

Expand the other fields whenever you need them. Changing levels preserves saved data. In **Logbook → Entries**, select a row to edit it. Switch to **By vehicle** for vehicle history. Logs without a vehicle number stay separate and count toward activity without adding to the vehicle count.

Deploy the included PocketBase hooks before upgrading clients so line-only entries can sync and account creation can save the preference. The private setting uses the existing network preferences field.

## City guides

Use Routes or Community to open `/#/cities/novi_sad` and `/#/cities/belgrade` directly. Search by line, destination, station, operator or model in Latin or Cyrillic. Open a direction on the map or start a log with a model and size. Personal presets are private suggestions you can manage in Settings. See the [fleet catalog](docs/FLEET-CATALOG.md) and [city guide sources](docs/HUB-SOURCES.md).

## Transport networks

Choose one city or both on first use. Existing journals open in Novi Sad. Set your default city, preferred Belgrade mode and collection per city in Settings. Use All, Novi Sad or Belgrade and the mode selector to filter a private view. Routes remembers a city independently. City restrictions apply to whole collections. Exports and sync include hidden entries. The bulk move previews selected Novi Sad entries and downloads a backup before removing incompatible station links.

Use Community to compare individual cities or all public entries. Choose each city to publish under your profile settings. A hidden private view does not change publication. BG Voz rides with no physical train number contribute to journey totals and durations only where appropriate. Their optional service numbers stay private.

Belgrade map and selector data come from Grad Beograd, Sekretarijat za javni prevoz, [urban](https://data.gov.rs/sr/datasets/gradski-javni-prevoz-u-beogradu-gtfs/) and [suburban](https://data.gov.rs/sr/datasets/prigradski-javni-prevoz-u-u-beogradu-gtfs/) GTFS, 5 November 2026, adapted under the [Serbian Open Data License](https://data.gov.rs/sr/terms/). Supplemental coordinates © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. The [Belgrade data directory](transit/belgrade/) includes source notes and derived station coordinates. See [Belgrade notes](docs/BELGRADE.md) for coverage limits.

## Time on board

In Stats, select a collection and a calendar period or rolling range. Week totals start Monday. Month and year totals run through today. Rankings group vehicles and lines within networks and modes. Sort either by ride count or by cumulative time. The same range applies to ride totals, rankings, stop pairs and the logbook breakdown. Check your busiest month, weekday and boarding hour, or compare median and average ride times. Select a vehicle in Rankings for its full history in the chosen collections.

On Overview, **Last 7 days** counts all entries, including historical entries. **Top lines** ranks all entries with a line through today. In **Logbook**, filter the collection, choose **Mark as rides**, review the selection and confirm the rides. For a single collection, you can also classify the selected date range in Stats. New entries are always rides. Existing classifications stay unchanged.

Only rides with valid dates through today contribute to time on board. A duration needs both local clock times and a positive span. If the exit is earlier than boarding, confirm **Exit next day** to count the overnight ride on its boarding date. Clock differences do not account for time zone or daylight saving changes. These statistics are private.

## Station picker

Choose a boarding or exit station to open the bundled map. Select a line in the entry form to restrict the map to that service. For example, Novi Sad line 4 shows both 4A and 4B. Choose a specific variant to save an exact stop occurrence. All stops allows detours. The List tab can fetch a newer catalog and works with the bundled snapshot offline.

The picker asks for one location fix on opening. Use Near me to recenter and Fit for the whole route. When location is unavailable or the closest stop is over 2 km away, the map fits the route. The user confirms the station before the form changes.

Search Novi Sad line 4 by provider code, for example `0538B` or `0509A`. These codes distinguish two stops with the same name. Choose 4A or 4B to record a specific direction. The offline list filters by the entered line. Select All stations to remove that filter. For a Belgrade surface route with a matching boarding visit and verified stop order, later visits appear first in both pickers. Earlier visits remain available for detours.

When a station field is open, the form shows up to five nearby stations. A single foreground location fix stays on this device. Changing the line filters the bundled catalog locally. The station field is optional, including if permission is denied.

## Backend and release

The [PocketBase directory](pocketbase/) contains the [hooks](pocketbase/pb_hooks/) and [migrations](pocketbase/pb_migrations/) for private journals, public profiles and transit catalogs. Download the [pinned version](pocketbase/VERSION), place the executable in `pocketbase/` and start it in a separate terminal.

```sh
cd pocketbase
./pocketbase serve --http=127.0.0.1:8090
```

Follow the [local setup guide](pocketbase/README.md#local-development) for the first administrator and email configuration. Keep runtime data, credentials and backups out of Git.

### Verify the checkout

Run the web checks from the repository root. Use `pnpm start` to serve the production build after stopping the dev server.

```sh
pnpm test
pnpm lint
pnpm build
```

To validate the bundled catalogs and test sync with a disposable database, use Python 3.10+ and the pinned PocketBase executable. The `--export-dir .` argument points the test harness at this checkout.

```sh
python3 transit/catalog.py validate
python3 -m unittest discover -s transit/tests
python3 pocketbase/tests/smoke.py ./pocketbase/pocketbase --export-dir .
```

For a server upgrade, follow the [backend checks](pocketbase/README.md#regression-tests) and [rollout checklist](docs/PRODUCTION.md). Rehearse migrations on a disposable copy before releasing clients.

## Sources

[City guide references](docs/HUB-SOURCES.md) · [Fleet catalog](docs/FLEET-CATALOG.md) · [Belgrade data credits](docs/BELGRADE.md) · [Novi Sad catalog](transit/README.md)

BusLogger is an independent educational project. Transit operators do not sponsor or endorse it. Routes and fleet observations are snapshots and can change.

## License

BusLogger’s original source code is available under the [MIT License](LICENSE). Third-party code, data and assets retain their respective licenses and attribution requirements.
