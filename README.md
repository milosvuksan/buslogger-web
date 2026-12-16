# BusLogger · Web

**Your transit logbook, offline maps and community in one browser tab.** Save rides and sightings in Novi Sad and Belgrade. Use a guest journal on one device, or sign in to sync with the [Android and iOS clients](https://github.com/milosvuksan/FindMyBusApp).

[Quick start](#quick-start) · [Design preview](#design-preview) · [Log details](#log-details) · [Stats](#time-on-board) · [Backend](#backend-and-release)

| Directory | What it contains |
| --- | --- |
| [app](app/) | Next.js App Router, React components and local journal storage |
| [public/network](public/network/) | Offline maps, station selectors and fleet data |
| [pocketbase](pocketbase/) | Combined sync, account, catalog and community backend |
| [tests](tests/) | Journal, network, analytics and sync regression tests |
| [prototype](prototype/) | Separate phone and desktop design review with sample trips |

## Quick start

Use Node.js 22.13 or newer and pnpm 11.19.0, pinned in [package.json](package.json).

```sh
git clone https://github.com/milosvuksan/buslogger.git
cd buslogger
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000) for the guest logbook. To enable accounts, copy `.env.example` to `.env.local`, set the server-side `POCKETBASE_URL` and restart Next.js. The browser uses the same-origin [API proxy](app/api/pocketbase/).

## Design preview

The redesigned interface runs separately from the Next.js app. The preview uses a fictional account, resets trips on reload and remembers only the theme. Try **Repeat commute**, transfer to another line, or open a vehicle's history from Stats.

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
| Minimum | Line, boarding stop, make or model, and size |
| Recommended (default) | Also shows the garage number for suggestions and vehicle history |
| Detailed | Also expands both times and the exit station. |

All levels prefill the current boarding time. For a ride today without exit details, **Keep log open** is on by default. Turn it off to skip the reminder. Choose **Close log** on Overview or Logbook to fill the current exit time and suggest stops again. Confirm to update the same ride. Cancel keeps it open. Older incomplete entries and sightings stay closed.

Expand the other fields whenever you need them. Changing levels preserves saved data. In **Logbook → Entries**, select a row to edit it. Switch to **By vehicle** for vehicle history. Logs without a vehicle number stay separate and count toward activity without adding to the vehicle count.

Deploy the included PocketBase hooks before upgrading clients so line-only entries can sync and account creation can save the preference. The private setting uses the existing network preferences field.

## City guides

Use Routes or Community to open `/#/cities/novi_sad` and `/#/cities/belgrade` directly. Search by line, destination, station, operator or model in Latin or Cyrillic. Open a direction on the map or start a log with a model and size. Personal presets are private suggestions you can manage in Settings. The standalone bundle includes `docs/FLEET-CATALOG.md` and `docs/HUB-SOURCES.md`. Apply the combined server migrations before releasing clients.

## Transport networks

Choose one city or both on first use. Existing journals open in Novi Sad. Set your default city, preferred Belgrade mode and collection per city in Settings. Use All, Novi Sad or Belgrade and the mode selector to filter a private view. Routes remembers a city independently. City restrictions apply to whole collections. Exports and sync include hidden entries. The bulk move previews selected Novi Sad entries and downloads a backup before removing incompatible station links.

Use Community to compare individual cities or all public entries. Choose each city to publish under your profile settings. A hidden private view does not change publication. BG Voz rides with no physical train number contribute to journey totals and durations only where appropriate. Their optional service numbers stay private.

Belgrade map and selector data come from Grad Beograd, Sekretarijat za javni prevoz, [urban](https://data.gov.rs/sr/datasets/gradski-javni-prevoz-u-beogradu-gtfs/) and [suburban](https://data.gov.rs/sr/datasets/prigradski-javni-prevoz-u-u-beogradu-gtfs/) GTFS, 5 November 2026, adapted under the [Serbian Open Data License](https://data.gov.rs/sr/terms/). Supplemental coordinates © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. Standalone exports include the source notes and derived station coordinates under `transit/belgrade/`. See [Belgrade notes](docs/BELGRADE.md) for coverage limits.

## Time on board

In Stats, select a collection and a calendar period. Week totals start Monday. Month and year totals run through today. Rankings group vehicles and lines within networks and modes. Sort either by ride count or by cumulative time. The range under Logbook breakdown applies only to the charts below it.

Only entries marked as rides with valid dates through today contribute. Classify older entries in Logbook. A duration needs both local clock times and a positive span. If the exit is earlier than boarding, confirm **Exit next day** to count the overnight ride on its boarding date. Clock differences do not account for time zone or daylight saving changes. These statistics are private.

## Station picker

Choose a boarding, exit or sighting station to open the bundled map. Select a line in the entry form to restrict the map to that service. For example, Novi Sad line 4 shows both 4A and 4B. Choose a specific variant to save an exact stop occurrence. All stops allows detours. The List tab can fetch a newer catalog and works with the bundled snapshot offline.

The picker asks for one location fix on opening. Use Near me to recenter and Fit for the whole route. When location is unavailable or the closest stop is over 2 km away, the map fits the route. The user confirms the station before the form changes.

Search Novi Sad line 4 by provider code, for example `0538B` or `0509A`. These codes distinguish two stops with the same name. Choose 4A or 4B to record a specific direction. The offline list filters by the entered line. Select All stations to remove that filter. For a Belgrade surface route with a matching boarding visit and verified stop order, later visits appear first in both pickers. Earlier visits remain available for detours.

When logging or closing a ride, the form shows up to five nearby stations. A single foreground location fix stays on this device. Changing the line filters the bundled catalog locally. The station field is optional, including if permission is denied.

## Backend and release

The [PocketBase directory](pocketbase/) contains both the private journal and public profile hooks. Use the version in [VERSION](pocketbase/VERSION) and keep local data, credentials and backups out of Git. For a local server, place the executable in `pocketbase/` and run the following in a separate terminal.

```sh
cd pocketbase
./pocketbase serve --http=127.0.0.1:8090
```

Run the web checks from the repository root.

```sh
pnpm test
pnpm lint
pnpm build
pnpm start
```

For a server upgrade, start with the [backend guide](pocketbase/README.md) and [rollout checklist](docs/PRODUCTION.md). This repository already contains the combined hooks and migrations. The export step in the source project checklist only applies when assembling a release from that checkout. Rehearse migrations on a disposable copy before releasing clients.

## Sources

[City guide references](docs/HUB-SOURCES.md) · [Fleet catalog](docs/FLEET-CATALOG.md) · [Belgrade data credits](docs/BELGRADE.md) · [Novi Sad catalog](transit/README.md)

BusLogger is an independent educational project. Transit operators do not sponsor or endorse it. Routes and fleet observations are snapshots and can change.
