migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  // No previous version recorded whether an incomplete ride was still in progress.
  entries.fields.add(new BoolField({ name: "is_open" }))
  app.save(entries)
}, (app) => {
  const entries = app.findCollectionByNameOrId("entries")
  entries.fields.removeByName("is_open")
  app.save(entries)
})
