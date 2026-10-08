/// <reference path="../pb_data/types.d.ts" />

// Route handlers run in isolated contexts, so all helpers live in lib/findmybus_web.js.
const WEB_PREFIX = "/api/findmybus/public"

routerAdd("GET", WEB_PREFIX + "/profiles", (e) => {
  const { community } = require(`${__hooks}/lib/findmybus_web.js`)
  return e.json(200, community(e.app, e.request.url.query().get("search")))
})

routerAdd("GET", WEB_PREFIX + "/profiles/{username}", (e) => {
  const { profile } = require(`${__hooks}/lib/findmybus_web.js`)
  let user
  try { user = e.app.findFirstRecordByFilter("users", "is_public = true && username = {:username}", { username: e.request.pathValue("username").toLowerCase() }) }
  catch (_) { throw new NotFoundError("Public profile not found") }
  return e.json(200, profile(e.app, user))
})

routerAdd("GET", WEB_PREFIX + "/profile", (e) => {
  const user = e.auth
  return e.json(200, { username: user.getString("username"), displayName: user.getString("display_name"), bio: user.getString("bio"), isPublic: user.getBool("is_public") })
}, $apis.requireAuth("users"))

routerAdd("PATCH", WEB_PREFIX + "/profile", (e) => {
  const user = e.auth
  const body = e.requestInfo().body || {}
  const username = String(body.username || "").toLowerCase().trim()
  const isPublic = Boolean(body.isPublic)
  if (username && !/^[a-z0-9_-]{3,30}$/.test(username)) throw new BadRequestError("Username must be 3–30 lowercase letters, numbers, underscores, or dashes.")
  if (isPublic && !username) throw new BadRequestError("Pick a username before making your profile public.")
  if (username) {
    let taken = null
    try { taken = e.app.findFirstRecordByFilter("users", "username = {:username} && id != {:id}", { username, id: user.id }) } catch (_) {}
    if (taken) throw new BadRequestError("That username is already taken.")
  }
  user.set("username", username)
  if (body.displayName !== undefined) user.set("display_name", String(body.displayName || "").trim().slice(0, 100))
  user.set("bio", String(body.bio || "").slice(0, 240))
  user.set("is_public", isPublic)
  e.app.save(user)
  return e.json(200, { username, displayName: user.getString("display_name"), bio: user.getString("bio"), isPublic: user.getBool("is_public") })
}, $apis.requireAuth("users"))
