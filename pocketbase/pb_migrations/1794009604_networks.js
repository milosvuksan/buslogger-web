// Existing entries and immutable snapshots predate network selection.
migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  for (const [name, max] of [["network_id", 30], ["mode", 30], ["operator_id", 200],
    ["vehicle_id", 200], ["route_id", 200], ["service_number", 200]]) {
    entries.fields.add(new TextField({ name, max }))
  }
  entries.fields.getByName("garage_number").required = false // BG Voz rides may have no visible unit number.
  entries.indexes.push("CREATE INDEX idx_entries_owner_network ON entries (owner, network_id)")
  app.save(entries)
  app.db().newQuery("UPDATE entries SET network_id='novi_sad',mode='bus'").execute()
  const journals = app.findCollectionByNameOrId("journals")
  journals.fields.add(new TextField({ name: "network_id", max: 30 }))
  app.save(journals)
  const settings = app.findCollectionByNameOrId("user_settings")
  settings.fields.add(new TextField({ name: "network_preferences", max: 200000 }))
  app.save(settings)
  const versions = app.findCollectionByNameOrId("transit_catalog_versions")
  versions.fields.add(new TextField({ name: "network_id", max: 30 }))
  app.save(versions)
  app.db().newQuery("UPDATE transit_catalog_versions SET network_id='novi_sad'").execute()
}, (app) => {
  // An older server would publish Belgrade rides under Novi Sad consent.
  const multi = app.findRecordsByFilter("entries", "network_id='belgrade'", "", 1, 0)
  if (multi.length) throw new Error("Restore a pre-network backup before downgrading a multi-network database")
  for (const [table, names] of [
    ["entries", ["network_id", "mode", "operator_id", "vehicle_id", "route_id", "service_number"]],
    ["journals", ["network_id"]], ["user_settings", ["network_preferences"]],
    ["transit_catalog_versions", ["network_id"]]
  ]) {
    const collection = app.findCollectionByNameOrId(table)
    if (table === "entries") collection.fields.getByName("garage_number").required = true
    if (table === "entries") collection.indexes = collection.indexes.filter(x => !x.includes("idx_entries_owner_network"))
    for (const name of names) collection.fields.removeByName(name)
    app.save(collection)
  }
})
