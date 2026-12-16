# Multi-network verification, 13 December 2026

Local release candidate. No production migration, publication, signing or store release has taken place. Use the [rollout guide](NETWORK-ROLLOUT.md) and [coverage notes](BELGRADE.md) together.

| Work | Evidence | Remaining release checks |
| --- | --- | --- |
| A, C, E — services, rail and maps | Both pinned downloads reproduced the packaged files. The Novi Sad validator and 27 transit tests passed. The selector has 912 variants, including 11 with stops only. | Review temporary service changes at release. Verify rail stopping patterns and approximate stops before using them for navigation. |
| B — fleet | 15 individual mappings. Alias, unknown vehicle, leading zero and Cyrillic identifier tests passed. | No complete fleet denominator or dated reassignment history. Keep manual entry available. |
| D, F — data and sync | SQLDelight legacy migration preserves revisions and pending mutations. PocketBase 0.39.11 upgrade, sync, history and catalog smoke checks passed against a combined export. | Stage with a representative backup and test restoration before deployment. |
| G — Android | 11 app and 65 shared tests passed. Debug APK assembled and bundled assets compared byte for byte. Lint reported 0 errors and 53 warnings. Temporary emulator exercised mixed logging, city hiding, matching numbers, map boarding and unmarked BG Voz. | Repeat signed-in workflows on device, including the final sharing controls, which have simulated-server coverage. |
| H — iOS | Shared Kotlin simulator target compiled. Swift grammar and bridge names checked. | Build the SwiftUI host in Xcode. Run the [iOS checklist](https://github.com/milosvuksan/buslogger-app/blob/main/iosApp/README.md) on simulator and hardware. |
| I — browser | 52 tests, lint, TypeScript, production build and independent export build passed. Mobile Chrome exercised rail directions and station picking, 860Š, offline reload and entry, filtered edits, pre-move backup, sync and public sharing. | Check Safari storage constraints during iOS testing. |
| J, L — Community and regression | Separate city consent, combined results, cached visibility changes and older-client restrictions tested against local PocketBase. A 500,401-entry benchmark measured 9.63 seconds cold and 11 ms cached. | Measure cold queries on deployment hardware before expanding access. Community rankings are a web feature. All three clients have sharing controls. |
| K — live lookup | Novi Sad tests used fixture responses. Belgrade reports unavailable and accepts offline logs. | Require operator authorization, fresh positions and verified IDs before enabling live lookup per Belgrade mode. |
| M — release | Source export verified and archived. Migrations, catalog publisher, credits and rollback steps included. | Complete the server-first staging checks and native release gates above. |
