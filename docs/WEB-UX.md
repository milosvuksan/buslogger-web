# Web UX review

13 December 2026 · Bus Logger

## Log details · 14 December 2026

The [three levels](../README.md#log-details) use labelled radio buttons with a description for each option. Entries opens first and each row is a single edit button. Switching to By vehicle keeps the grouped history available. The browser remembers the view for each account.

Chrome checks against the standalone production build covered a guest using a 360 px screen to save a line alone and a garage number alone, editing the line-only log from Entries, registering with Detailed and retaining times after switching back to Minimum. The complete browser run included 20 accessibility scans, offline station selection, keyboard focus restoration, syncing and public profile isolation. Automated scans complement manual screen reader checks.

## Accessibility review · 14 December 2026

| Location | Finding and change |
| --- | --- |
| [BusLoggerApp.tsx:122](../app/components/BusLoggerApp.tsx#L122) | Enlarged navigation labels could cover controls. The page tracks the bottom bar height. Keyboard users can skip to content, and the current destination is announced. |
| [BusLoggerApp.tsx:195](../app/components/BusLoggerApp.tsx#L195) | The floating Overview action covered today's data at 320 px. The mobile header now holds the log action. Confirmations remain legible during transitions and clear on tab changes. |
| [ui.tsx:88](../app/components/ui.tsx#L88) | Each chart value now has a corresponding label for screen readers. Loading more results from the keyboard moves focus to the first new item. |
| [ui.tsx:205](../app/components/ui.tsx#L205) | Dialogs isolate background content and cycle focus. Escape closes the innermost chooser before the editor. Short screens can scroll past the editor heading to reach the fields. |
| [network.js:218](../public/network/network.js#L218) | A fixed stop panel could obscure the next connection. The panel stays pinned while a connection can fit below it. At larger sizes it scrolls with the list. |
| [network.js:240](../public/network/network.js#L240) | Search, then press Enter or choose **Stop list** to reach the results without crossing the map controls. Enter opens the stop. Escape returns to the same result, including stops beyond the first 60. |

Both shared map documents use the same list and focus logic. Each stop exposes its name, code or distance, and order when known. The boarding button describes the selected stop and platform uncertainty. Routes distinguishes offline maps from live service and links to Belgrade service changes.

## What changed in the city guides

The city guides give visitors a public way to inspect [Novi Sad](../app/components/CityHubs.tsx) and Belgrade without changing a private journal. Open `#/cities/novi_sad` or `#/cities/belgrade` on the website. Each city has a distinct skyline and vehicle illustration. The city name stays visible so color is never the only cue.

- **Lines** searches numbers, destinations and intermediate stops. Novi Sad counts directional variants. Belgrade groups the directions of a line. Search accepts Serbian Cyrillic and Latin, while preserving distinctions like `860S` and `860Š`. Expand a row to see the actual stop order, including repeated visits, and select another direction before opening its map.
- **Vehicle models** shows public catalog records by operator. Listings show the source domain, documented size where known and historical status where applicable. Use the source link to open or copy the reference. Model counts refer to listings. An operator may share a model with another operator.
- Logging a model or line prefills the form. If the city is disabled, visitors can still browse the catalog and open the map. Settings controls whether they can log rides there. Personal additions have no place in the public directory.
- A visible result count, clear action, paged expansion, native disclosure controls and a station list keep both directories usable on small screens and from a keyboard. The public guide avoids an overlapping floating button on mobile.

## Selected improvements

- **Share a direction or model.** Expand a line, choose a direction and copy its link. Open a model's link to share that public listing. The fragments use `#/cities/{city}/line/{route}/{variant}` and `#/cities/{city}/model/{mode}/{operator}/{name}`. Personal models, typed searches and private trip data stay out of these links.
- **Return to the same place.** Back from the map restores the guide's search, filter, loaded rows, expanded directions, scroll position and focus. This state lives in memory for up to 16 guide visits and clears on reload or account change.
- **Check a suggestion.** The editor explains where each model and size came from. Each has its own reset action when a suggestion is available. Removing a personal model in Settings offers Undo in the same row for ten seconds. Keyboard focus on Undo pauses the timer.
- **Board at a busy stop.** The stop name and Board here stay together while connections scroll. Station search remains available when the device declines location access.

## Design findings and follow-up checks

The integrated web build now shows hidden counts before exporting or deleting a filtered collection, calls out locally hidden cities that remain public and links to the sharing controls. Logbook and guides no longer display the overlapping floating action. Only the latest confirmation stays visible. The entry form indicates a fleet match, previous history or suggested size. The standalone browser smoke test exercised the filtered export warning, sharing warning, city links, map direction, private preset and offline model selection. The table records the original findings and further checks.

| Priority | Observed risk | Recommended change and acceptance check |
| --- | --- | --- |
| High | Filtering Logbook hides entries while collection actions operate on the full collection. A user can mistake a deletion or export for an action on visible rows only. | In `Rides.tsx`, show total and hidden counts immediately beside destructive and export actions. Filter a mixed collection to 2 of 17 entries. Confirm that the action describes all 17, including the 15 hidden entries, before proceeding. |
| High | Public visibility and local city selection are independent. Users can hide a city locally and assume it also disappeared from Community. | In Settings, show the current publication scope alongside network preferences, with a shortcut to the separate sharing controls. Hiding a shared city should leave consent intact and explicitly state that the city is still public. Check guest, private, one-city and two-city accounts. |
| High | A fixed mobile log button can cover a row’s count, date or actions. Logbook also has a second add button in its page header. | Keep one visible primary action per mobile screen. Verify the last and penultimate rows, keyboard focus and safe areas at 320 px, 390 px and 200% zoom. |
| Medium | Six bottom navigation destinations already compress labels on narrow screens. | Keep city guides within Routes and link them from Community. Give both links city-specific accessible names. Verify the links open from a fresh browser without forcing journal setup and Back returns to the starting screen. |
| Medium | A model family, an exact vehicle observation and a personal correction can all look like the same suggestion. | Label the basis of autofill beside the editor field. Preserve edits across later catalog refreshes. Test identical numbers on two operators and ensure a manual selection wins. |
| Medium | Map availability, cached station data and current operations differ. A list of stops can imply a service is running today. | Keep the official notices link close to affected routes, indicate offline fallback and keep list selection available after location denial. Check rail corridors and temporary diversions against the source release. |
| Medium | The city hash identifies the guide but a visitor may want to share one line or model and retain the same search after returning from a map. | Add stable public route identifiers and preserve the last expanded row when returning. Keep search terms, garage history, custom presets and station selections out of public URLs. |

## Verification

An isolated Chrome render used both shipped station catalogs and source-backed model rows. At 320, 360, 390, 480, 760, 900, 1024 and 1240 px the guide had no document-level horizontal overflow. At 390 px, tests selected `4A`, distinguished `860S` from Cyrillic `860Ш`, searched `СОЛАРИС`, expanded line 95, changed its direction and checked the exact variant passed to the map callback. TypeScript and targeted ESLint passed.

The [browser regression test](../pocketbase/tests/network_browser.cjs) exercises the production export with a temporary PocketBase database. It checks shared links, Back navigation, model sources, reset and Undo, account isolation and offline use. At 320 × 568, 844 × 390, 390 × 510 and 390 × 840 it scrolls to the final connection at Blok 45 and checks that both the stop name and boarding action fit between the app header and navigation.

The compact browser checks include 320 × 512 layouts, a 320 × 480 station chooser and a route map with its default text size doubled. The keyboard test opens and closes the nested picker, pages both station lists, restores focus and boards at Batajnica. To enable automated accessibility checks, set `QA_AXE` to the local path of `axe-core/axe.min.js` before running `pocketbase/tests/network_browser.py`. The harness scans pages and local map frames separately. Automated checks do not establish full WCAG conformance. Physical iOS Safari and Android browser tests with screen readers and software keyboards remain useful.

The 14 December production export passed 58 web tests and 14 axe-core scans across 12 views and two embedded map documents. The browser run used a disposable local PocketBase instance and also checked offline logging, sync and public visibility.
