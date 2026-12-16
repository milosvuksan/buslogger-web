migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  users.fields.add(new JSONField({ name: "public_networks", maxSize: 128 }))
  app.save(users)
  app.db().newQuery(`UPDATE users SET public_networks='["novi_sad"]'`).execute()
}, (app) => {
  const users = app.findCollectionByNameOrId("users")
  users.fields.removeByName("public_networks")
  app.save(users)
  app.db().newQuery("UPDATE users SET is_public=0").execute()
})
