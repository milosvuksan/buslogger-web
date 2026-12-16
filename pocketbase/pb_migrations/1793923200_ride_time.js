migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.add(new TextField({ name: "time_of_sighting", max: 8, pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$" }))
  app.save(entries)
}, (app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.removeByName("time_of_sighting")
  app.save(entries)
})
