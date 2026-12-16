// A read-only public projection is served by fleet.pb.js. Administrators manage
// model records and the size vocabulary without requiring client updates.
migrate(app => {
  const locked = { type: "base", listRule:null, viewRule:null, createRule:null, updateRule:null, deleteRule:null }
  const city = () => ({type:"select", name:"network_id", values:["novi_sad","belgrade"], maxSelect:1, required:true})
  const sizes = new Collection({ ...locked, name:"fleet_sizes", fields:[
    city(), {type:"text", name:"label", required:true, max:50}
  ], indexes:["CREATE UNIQUE INDEX idx_size_network ON fleet_sizes(network_id,label COLLATE NOCASE)"] })
  app.save(sizes)
  const models = new Collection({ ...locked, name:"fleet_models", fields:[
    city(), {type:"text", name:"model", required:true, max:200},
    {type:"select", name:"mode", values:["bus","tram","trolleybus","minibus","electric_bus","bg_voz"], maxSelect:1, required:true},
    {type:"relation", name:"vehicle_size", collectionId:sizes.id, maxSelect:1, cascadeDelete:false},
    {type:"text", name:"operator_id", max:100},
    {type:"url", name:"source_url"},
    {type:"select", name:"status", values:["documented","historical","preset"], maxSelect:1, required:true}
  ], indexes:["CREATE UNIQUE INDEX idx_model_network ON fleet_models(network_id,mode,model COLLATE NOCASE,operator_id COLLATE NOCASE)"] })
  app.save(models)
  const vehicles = new Collection({ ...locked, name:"fleet_vehicles", fields:[
    city(), {type:"text", name:"vehicle_id", required:true, max:50},
    {type:"relation", name:"vehicle_model", collectionId:models.id, maxSelect:1, required:true, cascadeDelete:false},
    {type:"json", name:"aliases", maxSize:2048}
  ] })
  app.save(vehicles)
  const seed = [
  {
    "schemaVersion": 1,
    "networkId": "novi_sad",
    "sizes": [
      "Single",
      "Double"
    ],
    "models": [
      {
        "name": "BMC Procity 12 CNG",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "BMC Procity 18 CNG",
        "size": "Double",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Feniksbus FBI 83M",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Hess CO-BOLT 3",
        "size": "Double",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-112LE",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-112N",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-218N",
        "size": "Double",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "documented"
      },
      {
        "name": "Irisbus Citelis 12 CNG",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Irisbus Crossway LE 12M",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Conecto NGT",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Neobus 405G",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Neobus 405GZ",
        "size": "Double",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Neobus 501G",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Solaris Urbino 12 CNG",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Solaris Urbino 12 electric",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://www.solarisbus.com/en/press/solaris-electrifies-the-bus-fleet-in-novi-sad-1984",
        "status": "documented"
      },
      {
        "name": "Solaris Urbino 18",
        "size": "Double",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://sr.wikipedia.org/wiki/ЈГСП_Нови_Сад#Возни_парк",
        "status": "documented"
      },
      {
        "name": "Volvo 7000",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-103",
        "size": "Single",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "historical"
      },
      {
        "name": "Ikarbus IK-201",
        "size": "Double",
        "operatorId": "JGSP",
        "mode": "bus",
        "source": "https://fotobus.me/depot/5932/stats",
        "status": "historical"
      },
      {
        "name": "Neobus",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "BMC",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Mercedes",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Ikarbus",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Solaris",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Irisbus",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Hess",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Feniksbus",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      }
    ],
    "vehicles": [],
    "version": "fleet-84b0fd69d7f816d602e6"
  },
  {
    "schemaVersion": 1,
    "networkId": "belgrade",
    "sizes": [
      "Single",
      "Double"
    ],
    "models": [
      {
        "name": "BMC Procity 12",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "BMC Procity Plus 18 CNG",
        "size": "Double",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Higer KLQ6129GQ2",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-112LE",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-112M",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Ikarbus IK-218M",
        "size": "Double",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Otokar Kent LF CNG",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Solaris Urbino 18",
        "size": "Double",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://www.solarisbus.com/en/press/pdf/429#page=1",
        "status": "documented"
      },
      {
        "name": "Higer KLQ6125GEV",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "electric_bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Iveco Daily",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Sprinter",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "AKIA Ultra LF12",
        "size": "Single",
        "operatorId": "Banbus",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Conecto",
        "size": "Single",
        "operatorId": "Banbus",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Iveco Daily",
        "size": "Single",
        "operatorId": "Banbus",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Sprinter",
        "size": "Single",
        "operatorId": "Banbus",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "AKIA Ultra LF12",
        "size": "Single",
        "operatorId": "Beobus City",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Sprinter",
        "size": "Single",
        "operatorId": "Beobus City",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "BMC Procity 12",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "BMC Procity 18",
        "size": "Double",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Iveco Crossway LE Hybrid",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Intouro",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Otokar Kent C 18",
        "size": "Double",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Otokar Territo U",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "SOR C 12",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Temsa Avenue LF 12",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Temsa LD 12 SB Plus",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Temsa LD 13 SB Plus",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Iveco Daily",
        "size": "Single",
        "operatorId": "Lasta",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Iveco Crossway LE Hybrid",
        "size": "Single",
        "operatorId": "Lastra Lazarevac",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Otokar Kent C 18",
        "size": "Double",
        "operatorId": "Lastra Lazarevac",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Otokar Territo U",
        "size": "Single",
        "operatorId": "Lastra Lazarevac",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Conecto G LF",
        "size": "Double",
        "operatorId": "Strela Beograd",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Intouro Hybrid",
        "size": "Single",
        "operatorId": "Strela Beograd",
        "mode": "bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Yutong U12",
        "size": "Single",
        "operatorId": "Strela Beograd",
        "mode": "electric_bus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Mercedes-Benz Sprinter",
        "size": "Single",
        "operatorId": "Strela Beograd",
        "mode": "minibus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Leyland",
        "size": "Single",
        "operatorId": "GSP",
        "mode": "bus",
        "source": "https://www.gsp.rs/iznajmljivanje_vozila.aspx",
        "status": "historical"
      },
      {
        "name": "BKM 321",
        "mode": "trolleybus",
        "size": "Single",
        "operatorId": "GSP",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "BKM 333",
        "mode": "trolleybus",
        "size": "Double",
        "operatorId": "GSP",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "ČKD Tatra KT4YU",
        "mode": "tram",
        "size": "",
        "operatorId": "GSP",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Düwag GT6",
        "mode": "tram",
        "size": "",
        "operatorId": "GSP",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "CAF Urbos 3",
        "mode": "tram",
        "size": "",
        "operatorId": "GSP",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Bozankaya",
        "mode": "tram",
        "size": "",
        "operatorId": "GSP",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Yutong U12",
        "mode": "bus",
        "size": "Single",
        "operatorId": "Strela Beograd",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "preset"
      },
      {
        "name": "AKIA",
        "mode": "bus",
        "size": "",
        "operatorId": "Banbus",
        "source": "https://beograd.prometko.si/info/vehicles",
        "status": "documented"
      },
      {
        "name": "Ikarbus",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Mercedes-Benz",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Higer",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Solaris",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "BMC",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Otokar",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "MAN",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "MAZ",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Yutong",
        "mode": "bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Higer-Chariot",
        "mode": "electric_bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "Higer",
        "mode": "electric_bus",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      },
      {
        "name": "RVR 412/416",
        "mode": "bg_voz",
        "size": "",
        "operatorId": "",
        "source": "",
        "status": "preset"
      }
    ],
    "vehicles": [
      {
        "mode": "bus",
        "operatorId": "GSP",
        "vehicleId": "3006",
        "model": "Solaris Urbino 18",
        "size": "Double",
        "aliases": [
          "93006"
        ]
      },
      {
        "mode": "bus",
        "operatorId": "GSP",
        "vehicleId": "3456",
        "model": "Higer KLQ6129GQ2",
        "size": "Single",
        "aliases": [
          "93456"
        ]
      },
      {
        "mode": "bus",
        "operatorId": "GSP",
        "vehicleId": "93666",
        "model": "BMC Procity Plus 18 CNG",
        "size": "Double",
        "aliases": []
      },
      {
        "mode": "bus",
        "operatorId": "GSP",
        "vehicleId": "93746",
        "model": "Otokar Kent LF CNG",
        "size": "Single",
        "aliases": []
      },
      {
        "mode": "trolleybus",
        "operatorId": "GSP",
        "vehicleId": "82026",
        "model": "BKM 321",
        "size": "Single",
        "aliases": []
      },
      {
        "mode": "trolleybus",
        "operatorId": "GSP",
        "vehicleId": "82172",
        "model": "BKM 333",
        "size": "Double",
        "aliases": []
      },
      {
        "mode": "electric_bus",
        "operatorId": "GSP",
        "vehicleId": "82101",
        "model": "Higer KLQ6125GEV",
        "size": "Single",
        "aliases": []
      },
      {
        "mode": "tram",
        "operatorId": "GSP",
        "vehicleId": "80236",
        "model": "ČKD Tatra KT4YU",
        "size": "",
        "aliases": []
      },
      {
        "mode": "tram",
        "operatorId": "GSP",
        "vehicleId": "80649",
        "model": "Düwag GT6",
        "size": "",
        "aliases": []
      },
      {
        "mode": "tram",
        "operatorId": "GSP",
        "vehicleId": "1506",
        "model": "CAF Urbos 3",
        "size": "",
        "aliases": [
          "81506"
        ]
      },
      {
        "mode": "tram",
        "operatorId": "GSP",
        "vehicleId": "81536",
        "model": "Bozankaya",
        "size": "",
        "aliases": []
      },
      {
        "mode": "bus",
        "operatorId": "Beobus City",
        "vehicleId": "П22529",
        "model": "AKIA Ultra LF12",
        "size": "Single",
        "aliases": [
          "P22529"
        ]
      },
      {
        "mode": "bus",
        "operatorId": "Strela Beograd",
        "vehicleId": "П72002",
        "model": "Yutong U12",
        "size": "Single",
        "aliases": [
          "P72002"
        ]
      },
      {
        "mode": "bus",
        "operatorId": "Banbus",
        "vehicleId": "23001",
        "model": "AKIA",
        "size": "",
        "aliases": []
      },
      {
        "mode": "bus",
        "operatorId": "Lasta",
        "vehicleId": "77811",
        "model": "Otokar Territo U",
        "size": "Single",
        "aliases": []
      },
      {
        "mode": "electric_bus",
        "operatorId": "Strela Beograd",
        "vehicleId": "П72002",
        "model": "Yutong U12",
        "size": "Single",
        "aliases": [
          "P72002"
        ]
      }
    ],
    "version": "fleet-33c2482fe494c6e1a6d6"
  }
]
  for (const catalog of seed) {
    const save = (table, fields) => {
      const item = new Record(table)
      item.set("network_id", catalog.networkId)
      for (const key in fields) item.set(key, fields[key])
      app.save(item)
      return item.id
    }
    const refs = {}
    for (const label of catalog.sizes) refs[label] = save(sizes, {label})
    for (const m of catalog.models) {
      m.id = save(models, {model:m.name, mode:m.mode, operator_id:m.operatorId,
        source_url:m.source, status:m.status, vehicle_size:refs[m.size] || ""})
    }
    for (const v of catalog.vehicles) {
      const model = catalog.models.find(m => m.name === v.model && m.operatorId === v.operatorId && m.mode === v.mode)
      save(vehicles, {vehicle_id:v.vehicleId, vehicle_model:model.id, aliases:v.aliases})
    }
  }
}, app => {
  for (const name of ["fleet_vehicles", "fleet_models", "fleet_sizes"]) app.delete(app.findCollectionByNameOrId(name))
})
