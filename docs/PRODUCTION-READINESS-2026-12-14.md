# Bus Logger 3.0.0 release check

14 December 2026 · **Ready for staging. Hold production rollout.**

The checks used a local candidate built from the working tree based on `c2a8aa0`. That commit alone does not contain the candidate. The source tree includes uncommitted and untracked application files. Record the reviewed source revision before using a clean checkout for release. No production service, account, signing key or production database was used.

## Verification

| Area | Result | Local evidence |
| --- | --- | --- |
| Web | 62 tests passed. ESLint, TypeScript, production compilation and frozen installation passed. The archive was extracted and built again under Node 24.22.3 and pinned pnpm 11.19.0. | [Archive build](../build/prod-check/pin.log) |
| Dependencies | Updated Next.js and its lint plugin to 16.4.5, TypeScript ESLint to 8.75.0 and affected transitive packages. Both production and full pnpm audits returned zero known findings. These audits cover the web dependency tree. | [Source checks](../build/prod-check/web-source-final.log) |
| Browser | Chrome and disposable PocketBase passed offline reload, account sync, city consent, log detail levels, keyboard navigation, station picking and 20 axe scans. The small-screen editor also ran without AbortSignal.any. | [Browser log](../build/prod-check/recheck.log) · [Captures](../build/prod-check/screens/) |
| Mobile | 22 Android and 73 shared tests passed. Release APK and AAB assembled with 13 matching network assets each. Release lint had 33 warnings and debug lint had 53, both with zero errors. APK alignment and both archive integrity checks passed. | [Gradle log](../build/prod-check/gradle-final.log) · [Release lint](https://github.com/milosvuksan/FindMyBusApp/blob/main/app/build/reports/lint-results-release.html) |
| iOS | Shared Kotlin simulator compilation, 18 Swift syntax checks, plist validation and XcodeGen resource inspection passed. Updated the Swift language setting, added an app preferences privacy manifest and checked input limits. SwiftUI type checking, signing and runtime behavior still require Xcode. | [Host checklist](https://github.com/milosvuksan/FindMyBusApp/blob/main/iosApp/README.md) |
| Transport | Novi Sad validation, Belgrade reproducibility and 27 Python tests passed. Belgrade has 538 lines, 5,566 stops and 912 variants. Only fixture responses were used for live lookup. | [Catalog checks](../build/prod-check/transit.log) · [Data limitations](BELGRADE.md) |
| PocketBase 0.39.11 | Pre-network upgrade, retries, conflict/history handling, oversized snapshot rollback, private data isolation, catalog activation and rollback passed on temporary databases. | [Backend results](../build/prod-check/pocketbase.log) |
| Community | 500,401 synthetic public logs. First response took 8.488 s, cached response 0.007 s and first response after opting out 7.317 s. The opted-out profile became unavailable and its logs disappeared from totals. | [Benchmark](../build/prod-check/pocketbase.log) |

## Before production

The [independent design, UI and UX review](RELEASE-CRITIQUE-2026-12-14.md) identified two additional decisions for rollout. Guest data merges automatically into the verified account, where existing publication choices apply. A bulk city move can clear station links without a guaranteed recovery copy. I recommend addressing these before broad release.

1. **Data safety.** Rehearse backup and restore on isolated staging. Run the [aggregate checks](NETWORK-ROLLOUT.md#check-storage-limits-on-staging) and save, sync and restore large representative collections. Full snapshots now reject oversized results atomically. The limits remain 100,000 rows per entity type per account and 10,000 entries or 5,000,000 serialized bytes for collection history. Retained deletions count. Legacy versions at the old 10,000-row boundary cannot prove completeness.
2. **Backend and web.** Deploy the combined hooks and migrations on staging first. Verify the actual HTTPS configuration, email verification and recovery, sync from older clients, profile permissions, warm and cold Community latency and both catalog endpoints. Confirm the planned rollout can tolerate the measured cold load. Keep Belgrade live lookup disabled until separately verified.
3. **Mobile.** Confirm store build numbers. Both clients currently use build 1. Sign the Android release and repeat upgrade, offline and account checks on devices. Exercise the Android 7–9 export picker and modern Downloads handling. Build and archive iOS on macOS, inspect privacy declarations, and run the iOS checklist including VoiceOver, Safari and storage limits. Back up guest collections before bulk moves that clear station links.
4. **Release provenance.** Use the verified [web and PocketBase source archive](../build/buslogger-rc-20261214.zip) and [checksums](../build/prod-check/SHA256SUMS). The [Android bundle](https://github.com/milosvuksan/FindMyBusApp/blob/main/app/build/outputs/bundle/release/app-release.aab) and APK are unsigned. Earlier exports and the separate deployment checkout remain unchanged.
