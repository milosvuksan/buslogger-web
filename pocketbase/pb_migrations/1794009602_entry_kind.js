migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.add(new SelectField({ name: "entry_kind", values: ["unknown", "ride", "sighting"], maxSelect: 1 }))
  app.save(entries)
  app.db().newQuery("UPDATE entries SET entry_kind = 'unknown' WHERE entry_kind = ''").execute()
}, (app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.removeByName("entry_kind")
  app.save(entries)
})
