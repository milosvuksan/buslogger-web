migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  // Existing clock pairs did not specify an exit date. Leave all of them unconfirmed.
  entries.fields.add(new BoolField({ name: "exit_next_day" }))
  app.save(entries)
}, (app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.removeByName("exit_next_day")
  app.save(entries)
})
