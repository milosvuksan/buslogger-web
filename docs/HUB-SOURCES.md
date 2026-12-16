# City hub sources

Reviewed on 13 December 2026. The city pages describe the offline journal catalogs. A listed route or model is no guarantee that it is running today. The catalog does not count vehicles in service or assign a particular bus to a line.

## Lines and stops

| City | What the bundled numbers count | Where to check changes |
| --- | --- | --- |
| Novi Sad | 196 directional variants and 1,331 stops. For example, JGSP lists 4A and 4B separately for opposite directions. | [JGSP route list](https://gspns.rs/mreza) and the [catalog build notes](../transit/README.md) |
| Belgrade | 538 route choices, 912 variants and 5,566 stops. The choices combine 533 urban and suburban feed records with Vrabac and four BG Voz corridors. | [City service changes](https://www.bgprevoz.rs/linije/aktuelne-izmene), [GSP daytime lines](https://www.gsp.rs/dnevne_linije.aspx) and the [catalog report](../transit/belgrade/report.json) |

Belgrade includes private operators and rail. The city publishes both the [urban](https://data.gov.rs/sr/datasets/gradski-javni-prevoz-u-beogradu-gtfs/) and [suburban](https://data.gov.rs/sr/datasets/prigradski-javni-prevoz-u-u-beogradu-gtfs/) GTFS feeds. Their publishing authority cannot identify the operator of an individual trip. Consult the [source and exception inventory](../transit/belgrade/README.md) for adjustments, coverage limits and attribution. Preserve distinct identifiers such as `860S` and `860Š` when displaying results.

## How to read the fleet

The [reviewed input](../scripts/fleet_sources.json) supplies initial model suggestions for the server. A row identifies a network, mode, operator and model. Several operators may use the same model. A model count should deduplicate names, while an operator list should preserve all appearances. Personal additions are separate from this public evidence.

- **Documented** means an operator, manufacturer, public inventory or vehicle observation records the model. A documented vehicle may since have moved or left service.
- **Historical** identifies a retired or museum example. Keep it available to people recording older trips.
- **Preset** covers a generic family or editable suggestion in the existing app. Such a row alone provides no evidence of an active vehicle.
- **Single** is a rigid vehicle, including a minibus. **Double** is the established storage value for an articulated vehicle. In rider-facing labels use “Articulated” to avoid confusion with a double-decker. A blank size means no verified classification applies. Never infer size from a garage prefix.

## Novi Sad

The [Serbian Wikipedia fleet section](https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк) and [Fotobus JGSP inventory](https://fotobus.me/depot/5932/stats) identify models and generations. The inventory places Ikarbus IK-103 and IK-201 in its former fleet. [English Wikipedia](https://en.wikipedia.org/wiki/JGSP_Novi_Sad) provides network context, but its fleet figure dates to 2016. Several entries on the Serbian page also differ from the app's legacy garage ranges, including numbers 990 and 1040. These sources inform model choices only.

- [Solaris](https://www.solarisbus.com/en/press/solaris-electrifies-the-bus-fleet-in-novi-sad-1984) documents the Urbino 12 electric delivery. The Novi Sad journal retains its single bus mode, including electric and smaller vehicles.
- The city records [both rigid and articulated BMC deliveries](https://novisad.rs/lat/novi-i-moderni-autobusi-od-danas-na-ulicama-grada) and [the 2025 transfer of articulated Solaris and rigid Ikarbus vehicles](https://novisad.rs/lat/jgsp-novi-sad-dobio-25-autobusa-od-grada-beograda). [BMC](https://www.bmc.com.tr/en/bus/procity) lists the Procity lengths and fuel options.
- The [Conecto NGT procurement](https://www.autobusi.net/jos-30-solo-mercedesa-za-novi-sad/), [Feniksbus product range](https://www.feniksbus.com/brand/), [Neobus 405GZ observation](https://phototrans.eu/14%2C71961%2C0%2CNeobus_405GZ_707.html) and [JGSP statement on articulated Scania-Hess donations](https://192.rs/istaknute-vesti/vesti/7428/dobija-li-jgsp-novi-sad-ukupno-15-polovnih-autobusa/vest) help distinguish body styles. The Hess row uses the body designation in the inventory.

## Belgrade

The [2026 GSP plan, pages 29–30](https://www.gsp.rs/dokumenti/finansijski_izvestaji/2026/rebalans_II_program_poslovanja_2026.pdf#page=29) reports municipal fleet families using late-2025 inventory and projected changes. [Serbian Wikipedia](https://sr.wikipedia.org/wiki/ГСП_Београд) and [English Wikipedia](https://en.wikipedia.org/wiki/GSP_Belgrade) cover operator history. Use [Beograđanko's vehicle observations](https://beograd.prometko.si/info/vehicles) for examples of individual model/operator pairings, including suburban operators. The observations do not establish complete operator coverage.

- [Solaris](https://www.solarisbus.com/en/press/pdf/429#page=1) documents GSP's articulated Urbino 18. [Mercedes-Benz Serbia](https://www.mercedes-benz-bus.com/rs/sr/models/conecto.html) distinguishes rigid Conecto and articulated Conecto G. [Otokar](https://commercial.otokar.com.tr/bus/city/kent-c-articulated-bus) confirms the 18 m Kent C body. The [Ikarbus model reference](https://en.wikipedia.org/wiki/Ikarbus) distinguishes the IK-112 and IK-218 families. [GSP's heritage vehicle listing](https://www.gsp.rs/iznajmljivanje_vozila.aspx) identifies the preserved Leyland.
- The journal retains familiar operator identifiers. The source labels Beobus City as “Beobus City 2015” and the Strela observations in this set as “Strela Obrenovac”. The app uses “Strela Beograd” for these records. This label does not imply that all companies trading as Strela are interchangeable.
- [Yutong](https://en.yutong.com/products/U12.shtml) classifies the U12 as a 12 m battery electric bus. The reviewed model row uses electric bus mode. Preserve earlier bus logs and the recorded number `П72002` during upgrades. See the [vehicle identity notes](BELGRADE.md) for the scope of exact mappings.

## Maintenance

Review each source and operator before publishing a model. Preserve historical names in existing journals, avoid guessed ranges and keep the original observation when correcting suggestions. Recheck the current public operator pages before changing route counts. Server edits after the first release belong in the fleet collections. Leave the initial database migration unchanged once deployed.
