migrate((app) => {
  const entries = app.findCollectionByNameOrId("entries")
  for (const name of ["boarding_station", "exit_station"]) {
    entries.fields.add(new JSONField({ name, maxSize: 4096 }))
  }
  app.save(entries)
}, (app) => {
  const entries = app.findCollectionByNameOrId("entries")
  for (const name of ["boarding_station", "exit_station"]) entries.fields.removeByName(name)
  app.save(entries)
})
