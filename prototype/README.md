# BusLogger design preview

Open the [web preview](index.html) or [mobile preview](mobile.html) in a browser. Both also run from disk. Each starts with an independent sample logbook. Reload or choose **Reset preview** to restore the trips.

Use the sun or moon in the header to switch themes. The preview starts in dark mode and remembers the preference when browser storage is available. The wordmark, page rules and dark palette follow the existing [web theme](../app/globals.css) and [mobile title treatment](https://github.com/milosvuksan/buslogger-app/blob/main/app/src/main/java/com/losmi/findmybus/ui/components/Telemetry.kt).

[Dark comparison](preview.png) • [Light comparison](preview-light.png)

## A short walkthrough

1. Select the route map on Overview, then **Exit here** at Pozorišni trg. Cancel once to check that the ride stays open. Save the exit and look for the 18-minute entry in Logbook.
2. In Routes, open 3A and choose **Board here** at Dunavski park. Save the entry. The sample clock stays at 08:36, so closing a newly started ride suggests an exit 15 minutes later.
3. Search Logbook for a stop or vehicle. Open an entry, enter 23:55 and 00:10, and confirm **Exit next day**. Check its 15-minute duration in Logbook and review the totals in Stats.
4. Switch to Belgrade and try BG Voz. Open Settings to compare Minimum, Recommended and Detailed logging. On phones, Community is also in Settings.

## Which details appear first

Choose **Minimum** to start with the line, make or model, and size. **Add garage number** opens an optional vehicle field. Expand **Time and stops** for boarding or sighting locations, nearby suggestions, the map, or times. A stop chosen in Routes or Repeat commute stays visible.

**Recommended** also shows the garage number and boarding or sighting stop. **Detailed** expands time and exit fields for rides. You can save with just a line or a vehicle number at any level.

## Repeat, transfer and review

- Choose **Repeat commute** on Overview. The list groups previous rides by line, direction and boarding stop. Wide screens also have direct shortcuts to the two most frequent choices. A repeat uses today's date and time and leaves the vehicle and exit blank.
- With the sample 3A ride open, repeat 4B and choose **Start ride**. **Transfer** ends 3A at the new boarding time. **Keep both open** leaves the two rides running. Go back to change the draft. If several rides are active, select the one to close. Transfer records the exit time only. Earlier boarding times require correction or a separate ride.
- A new sighting leaves rides running. Changing an existing open ride to a sighting warns before saving.
- Search Routes for **Dunavski** or **Дунавски**. The matching stop appears in the results and is highlighted in the stop list. Frequent stops counts the short guide name and the catalog name together for known aliases.
- In **Stats → Rankings → Vehicles**, choose **#1122** to see its ride and sighting. History includes all dates for the vehicle in that city and transport mode. Select **Stats** to return to the previous period and ranking.

## Stats and stop selection

Open **Stats** to compare all 66 sample rides. Line 3A leads with 20 rides. November 2026 has 22 rides and Tuesday has 20. Switch the date range or city to recalculate all panels. The Stats shortcut on Overview opens the last seven days.

- **Ride patterns** switches between weekday, month and hour. Expand the hourly table to compare days.
- **Rankings** compares lines or vehicles by rides or time. **Frequent stops** counts recorded visits, boardings, exits or directional pairs. These use recorded names and merge spelling differences in case, script and accents.
- **Ride time** shows time coverage, the median, vehicle records and the longest ride. Durations require both times and a positive interval. An overnight ride counts once on its boarding date.
- **Logbook** includes the extra sample sighting and expands to show fleet, model and activity breakdowns. Other panels count rides only.

In **Log entry**, enter **3** for the Novi Sad line group or **3A** for one direction. Nearby lists the closest stops first. Search by stop name or code, or open **Map**, pan, zoom and choose a marker or list item. Confirm with **Use stop**. Changing the line updates the choices. Selecting **All stops** in the map can override the line filter and the form flags a mismatch. The picker also works for exit stops and sightings.

The default distance is from a sample position in the chosen city. **Use my location** requests a single browser fix for the open form. The prototype does not save or send coordinates. Denying permission keeps the sample position. Distances are approximate straight-line estimates.

## Deleting an entry

In **Logbook**, choose **Sightings** and open the 3B sighting for vehicle #1122. **Delete** stays in the editor footer. Cancel or press Escape to keep the draft, or confirm **Delete sighting**. Use **Undo** in the confirmation message to restore the saved entry. The message stays for 12 seconds and pauses while Undo has focus or the pointer is over it. A new message or a tab change can replace it.

The separate ride on #1122 remains in the journal. Every saved ride, including each open ride, has the same controls. Switching a ride to a sighting keeps its exit details for later reclassification.

Run `node prototype/test.cjs`, `node prototype/insights-test.cjs` and `node prototype/commute-test.cjs` from the checkout with Playwright on the Node module path and `CHROME_BIN` pointing to Chrome. The tests use local files and fresh browser contexts. Location checks use simulated responses. Set `PREVIEW_URL` to test a local preview server instead.

## Map sources and scope

The blue trace and stop markers use projected line shapes and station coordinates from the bundled Novi Sad and Belgrade catalogs. Muted paths show a subset of nearby transit lines. The route guide uses selected, shortened stop names. The picker uses catalog stops for the supported modes. BG Voz shows stop markers without a route trace where the catalog lacks geometry. There are no street tiles or live vehicle positions.

Run `node prototype/build-network.cjs` from the repository root to rebuild the local extract. It reads [the Novi Sad snapshot](../public/network/catalog.js) and [the Belgrade snapshot](../public/network/belgrade/catalog.js). See [Novi Sad source notes](../transit/README.md) and [Belgrade data credits](../docs/BELGRADE.md). Belgrade transit data is from Grad Beograd, Sekretarijat za javni prevoz. Supplemental coordinates © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

This browser prototype uses a fictional profile and synthetic trips. There is no live service feed, publishing, account access or sync. Only the theme preference persists. Native and production code remain separate.

[Inter license](assets/Inter-license.txt) • [Lucide license](assets/Lucide-license.txt)
