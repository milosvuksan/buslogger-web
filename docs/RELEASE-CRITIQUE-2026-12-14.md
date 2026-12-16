# Bus Logger design, UI and UX review

14 December 2026 · Three independent critics reviewed the [tested candidate](PRODUCTION-READINESS-2026-12-14.md). The evidence comes from current Chrome captures, recent Android emulator captures and source inspection across the three clients. The review did not include a user study, native screen reader traversal or an iOS device run. These are recommendations for the next revision.

## Protect the journal first

| Finding and evidence | Recommended change | Acceptance check |
| --- | --- | --- |
| **Guest ownership and publication.** Verified sign-in automatically moves device logs into the account. The web sign-in form mentions the merge. On a shared device, another person’s activity could then contribute to public statistics for an already shared city. [cloud.ts:180](../app/lib/cloud.ts#L180) · [CloudSyncRepository.kt:106](https://github.com/milosvuksan/FindMyBusApp/blob/main/shared/src/commonMain/kotlin/com/losmi/findmybus/cloud/CloudSyncRepository.kt#L106) | Preview the destination account, entry count per city including hidden cities, and publication status. Offer **Merge** and **Keep on this device**. | With two guest cities and one public account city, decline the merge. Reconnect and restart. The guest journal must remain available and no guest records should reach the account or public totals. |
| **Bulk moves clear station and route links.** Mobile shows a warning. Web requests a download but cannot guarantee that the user retained it. [JournalScreen.kt:416](https://github.com/milosvuksan/FindMyBusApp/blob/main/app/src/main/java/com/losmi/findmybus/ui/screens/JournalScreen.kt#L416) · [NetworkSettings.swift:185](https://github.com/milosvuksan/FindMyBusApp/blob/main/iosApp/Sources/UI/NetworkSettings.swift#L185) · [Networks.tsx:118](../app/components/Networks.tsx#L118) | Save a private recoverable copy before the move and offer undo. Explain how long the copy stays available. | Move a filtered set offline. Restart, undo and compare all entries, stop IDs, directions, and hidden records with the original. |
| **Accidental dismissal can discard edits.** [RideDialog.tsx:210](../app/components/RideDialog.tsx#L210) · [JournalEntryDialogs.kt:217](https://github.com/milosvuksan/FindMyBusApp/blob/main/app/src/main/java/com/losmi/findmybus/ui/screens/JournalEntryDialogs.kt#L217) · [Sheets.swift:612](https://github.com/milosvuksan/FindMyBusApp/blob/main/iosApp/Sources/UI/Sheets.swift#L612) | Preserve an edited draft or confirm before discarding it. Keep dismissal immediate on an untouched form. | Test Escape, outside tap, Android Back and iOS swipe. Closing a station picker should return focus to the invoking button and retain the ride. |
| **Android bulk-selection labels.** Checkbox and adjacent text are separate controls. [NetworkControls.kt:211](https://github.com/milosvuksan/FindMyBusApp/blob/main/app/src/main/java/com/losmi/findmybus/ui/screens/NetworkControls.kt#L211) | Give the entire row a single checkbox action and accessible name. | Tapping the text toggles selection. TalkBack reads date, line, vehicle and checked state in one stop. |

## Make short screens useful

| Evidence | Recommended change and acceptance check |
| --- | --- |
| [320 × 512 Logbook](../build/prod-check/screens/logbook-320.png) · [Rides.tsx:130](../app/components/Rides.tsx#L130) | All three critics flagged the space above the results. The first card starts around pixel 419. Collapse city and mode filters into a one-tap summary on short screens, shorten the hint to “Search entries” and remove the redundant divider. Keep 44 px targets and show one complete result above the navigation bar. |
| [Station results](../build/prod-check/screens/stations-320.png) · [StationField.tsx:140](../app/components/StationField.tsx#L140) | Show public stop code and locality or direction alongside each name. Put shared platform uncertainty above the results and keep internal keys in secondary details. The two “1. Nova” choices should remain distinguishable by 2894 and 2895, including by screen reader. |
| [Android mixed entries](../build/mobile-ux/details-entries.png) · [Web entries](../build/prod-check/screens/logbook.png) · [Rides.tsx:193](../app/components/Rides.tsx#L193) | Bring city and mode into the first line of mixed journals. Use a consistent vehicle prefix such as #1102. Two entries for line 7A should be distinguishable in grayscale without reading a third line. |
| [Fleet guide](../build/prod-check/screens/fleet.png) · [CityHubs.tsx:36](../app/components/CityHubs.tsx#L36) | Use Standard and Articulated consistently in the guide, editor and logbook. Preserve Single and Double on disk and leave custom labels alone. Check guide → log → edit on another client. |

## Reduce setup friction

- [Networks.tsx:69](../app/components/Networks.tsx#L69) — Close, backdrop and Escape currently save the setup draft. Make Continue the deliberate save action. Test cancellation with an unsaved change to both city and detail level.
- [Settings.tsx:140](../app/components/Settings.tsx#L140) — Explain the eight-character registration minimum in accessible inline text. Check that seven characters gives a reason and eight allows submission with other valid inputs.
- [Overview.tsx:50](../app/components/Overview.tsx#L50) — Offer a first ride directly, with an editable default collection. Return to the editor after creating the collection on web and iOS. Verify that a new guest can save a line without returning to an empty overview.

Keep the stacked detail choices, editable optional fields, distinct city illustrations and direct entry editing. These give users familiar ways to recognize the city and control how much they record.
