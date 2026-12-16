# Belgrade in Bus Logger

Choose Novi Sad, Belgrade or both. Existing collections stay mixed and older entries open as Novi Sad buses. There is no automatic reassignment by number. Enable Belgrade, select the older entries and review the destination and mode before confirming a move. Recheck station choices after moving because a Novi Sad stop cannot identify a Belgrade platform. Export a copy first when working offline.

- The network and mode filters change the private view. Sync, backups and edits retain the rest of the collection. Restrict a collection only when all of its entries belong to that city.
- The preferred mode applies to new Belgrade entries. A map selection can supply the line, direction and station. A city can be hidden without deleting data or withdrawing publication.
- BG Voz defaults to Srbijavoz and RVR 412/416. Both physical markings and the train service number are optional. A trip without markings counts toward Belgrade and rail activity, lines and duration. It contributes no vehicle or repeat count.
- Public profiles have a separate city selection. Legacy public profiles start with Novi Sad alone. The server filters by consent before counting. Stations, private journey times, service numbers and entry classifications stay out of Community.
- Novi Sad has optional NSmart lookups. Belgrade maps, selection and logging work offline. Belgrade vehicle lookup is disabled pending authorized, fresh vehicle data with verified identifiers for each mode.

## Catalog dated 13 December 2026

The [source inventory and attribution](../transit/belgrade/README.md) and [generation report](../transit/belgrade/report.json) cover the two official surface feeds, supplements, hashes and exceptions. The 533 surface route records plus Vrabac and four BG Voz corridors yield 538 choices, 5,566 stops and 912 variants. There are 901 simplified paths. The remaining 11 variants have selectable stops only. Twelve stop locations are approximate. Keep suffixes like `860S` and `860Š` distinct.

The rail station lists adapt the earlier timetable to the [four published corridors](https://srbijavoz.rs/novi-red-voznje-srbijavoza-stupa-na-snagu/). Stops vary by train. Check current operator notices for travel. The catalog records services for journaling, including those affected by works or suspensions.

## Fleet observations reviewed 13 December 2026

The [city transport rules, article 31](https://www.bgprevoz.rs/storage/dokumenti/moduli/22/gPS3Vm2H904pfp8UaMJUjsrPlKwFQg4wCGAZjq73.pdf#page=13) distinguish operator and authority identifiers. The [GSP fleet plan](https://www.gsp.rs/dokumenti/finansijski_izvestaji/2026/rebalans_II_program_poslovanja_2026.pdf#page=30) provides fleet context. Individual observations use [Beograđanko](https://beograd.prometko.si/info/vehicles), [GSP roster](https://fotobus.msk.ru/nophotos.php?loid=2330), [private operator roster](https://fotobus.msk.ru/nophotos.php?lang=en&loid=2331) and the [CAF vehicle record](https://transphoto.org/vehicle/202498/?lang=hr). The feeds' authority label BGPREVOZ cannot establish a specific operator.

| Operator | Mode | Recorded identifiers | Model suggestion |
| --- | --- | --- | --- |
| GSP | Bus | 3006 / 93006 | Solaris Urbino 18 |
| GSP | Bus | 3456 / 93456 | Higer KLQ6129GQ2 |
| GSP | Bus | 93666 | BMC Procity Plus 18 CNG |
| GSP | Bus | 93746 | Otokar Kent LF CNG |
| GSP | Trolleybus | 82026, 82172 | BKM 321, BKM 333 respectively |
| GSP | Electric bus | 82101 | Higer KLQ6125GEV |
| GSP | Tram | 80236, 80649 | ČKD Tatra KT4YU, Düwag GT6 respectively |
| GSP | Tram | 1506 / 81506 | CAF Urbos 3 |
| GSP | Tram | 81536 | Bozankaya |
| Beobus City | Bus | П22529 / P22529 | AKIA Ultra LF12 |
| Strela Beograd | Bus | П72002 / P72002 | Yutong U12 |
| Banbus | Bus | 23001 | AKIA |
| Lasta | Bus | 77811 | Otokar Territo U |

The offline snapshot contains 15 vehicle mappings. Observed numbers remain strings. Only the listed aliases collapse to a single vehicle. Unknown numbers, leading zeros and manual corrections are supported. There is no verified complete roster, historical validity interval, operator-wide prefix rule or reliable Belgrade fleet percentage. Review each change against dated evidence before updating `scripts/build_fleet.py` in the parent project. Regenerate the client and server lookups together.

See [rollout and rollback](https://github.com/milosvuksan/buslogger/blob/main/docs/NETWORK-ROLLOUT.md) for release order. In a standalone export run the publisher from the export root. Source regeneration and platform tests use the parent repository.
