migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  if (!users.fields.getByName("username")) users.fields.add(new TextField({ name: "username", max: 30, pattern: "^[a-z0-9_-]{3,30}$" }))
  if (!users.fields.getByName("bio")) users.fields.add(new TextField({ name: "bio", max: 240 }))
  if (!users.fields.getByName("is_public")) users.fields.add(new BoolField({ name: "is_public" }))
  if (!users.indexes.some((index) => index.includes("idx_users_username"))) users.indexes.push("CREATE UNIQUE INDEX idx_users_username ON users (username) WHERE username != ''")
  app.save(users)

  const devices = app.findCollectionByNameOrId("devices")
  const platform = devices.fields.getByName("platform")
  if (platform && !platform.values.includes("web")) platform.values.push("web")
  app.save(devices)
}, (app) => {
  try {
    const users = app.findCollectionByNameOrId("users")
    users.indexes = users.indexes.filter((index) => !index.includes("idx_users_username"))
    users.fields.removeByName("username")
    users.fields.removeByName("bio")
    users.fields.removeByName("is_public")
    app.save(users)
  } catch (_) {}
  try {
    const devices = app.findCollectionByNameOrId("devices")
    devices.fields.getByName("platform").values = devices.fields.getByName("platform").values.filter((value) => value !== "web")
    app.save(devices)
  } catch (_) {}
})
