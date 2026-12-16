migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.add(new TextField({ name: "exit_time", max: 8, pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$" }))
  app.save(entries)
}, (app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.removeByName("exit_time")
  app.save(entries)
})
