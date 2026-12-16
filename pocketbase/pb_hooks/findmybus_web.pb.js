/// <reference path="../pb_data/types.d.ts" />

// Route handlers run in isolated contexts, so all helpers live in lib/findmybus_web.js.
const WEB_PREFIX = "/api/findmybus/public"

// Normal account edits must never change visibility outside the profile
// endpoint, which validates the network list and checks legacy reactivation.
for (const onAccountWrite of [onRecordCreateRequest, onRecordUpdateRequest]) {
  onAccountWrite(e => {
    const body = e.requestInfo().body || {}
    if (!e.hasSuperuserAuth() && (body.is_public !== undefined || body.public_networks !== undefined)) {
      throw new BadRequestError("Use the public profile endpoint to change sharing")
    }
    e.next()
  }, "users")
}

// An update that commits while the aggregates are being computed must also
// invalidate that in-flight result. Keep one short-lived page per PB process.
for (const afterWrite of [onRecordAfterCreateSuccess, onRecordAfterUpdateSuccess, onRecordAfterDeleteSuccess]) {
  afterWrite(e => {
    e.app.store().setFunc("buslogger.community.version", v => (v || 0) + 1)
    e.next()
  }, "entries", "journals", "users")
}

routerAdd("GET", WEB_PREFIX + "/profiles", (e) => {
  const { community, scopeFor } = require(`${__hooks}/lib/findmybus_web.js`)
  e.response.header().set("Cache-Control", "no-store")
  const scope = scopeFor(e.request.url.query().get("networkId"))
  const cacheKey = "buslogger.community.page." + scope
  const store = e.app.store()
  const version = store.get("buslogger.community.version") || 0
  const now = Date.now()
  const cached = JSON.parse(store.get(cacheKey) || "null")
  let page
  if (cached && cached.version === version && cached.until > now &&
      cached.page.generatedAt.slice(0,10) === new Date(now).toISOString().slice(0,10)) {
    page = cached.page
  } else {
    page = community(e.app, "", scope)
    if ((store.get("buslogger.community.version") || 0) === version) {
      store.set(cacheKey, JSON.stringify({version, until: Date.now() + 30000, page}))
    }
  }
  const term = e.request.url.query().get("search").trim().toLowerCase()
  if (term) page.items = page.items.filter(p => (p.displayName+" "+p.username+" "+p.bio).toLowerCase().includes(term))
  return e.json(200, page)
})

routerAdd("GET", WEB_PREFIX + "/profiles/{username}", (e) => {
  e.response.header().set("Cache-Control", "no-store")
  const { profile, scopeFor, publicNetworks } = require(`${__hooks}/lib/findmybus_web.js`)
  let user
  try { user = e.app.findFirstRecordByFilter("users", "is_public = true && username = {:username}", { username: e.request.pathValue("username").toLowerCase() }) }
  catch (_) { throw new NotFoundError("Public profile not found") }
  const scope = scopeFor(e.request.url.query().get("networkId"))
  const shared = publicNetworks(user)
  if (!shared.length || (scope !== "all" && !shared.includes(scope))) throw new NotFoundError("Public profile not found")
  return e.json(200, profile(e.app, user, scope))
})

routerAdd("GET", WEB_PREFIX + "/profile", (e) => {
  e.response.header().set("Cache-Control", "no-store")
  const { publicNetworks } = require(`${__hooks}/lib/findmybus_web.js`)
  const user = e.auth
  return e.json(200, { username: user.getString("username"), displayName: user.getString("display_name"), bio: user.getString("bio"), publicNetworks: publicNetworks(user), isPublic: user.getBool("is_public") })
}, $apis.requireAuth("users"))

routerAdd("PATCH", WEB_PREFIX + "/profile", (e) => {
  e.response.header().set("Cache-Control", "no-store")
  const { publicNetworks, saveNetworks } = require(`${__hooks}/lib/findmybus_web.js`)
  const user = e.auth
  const body = e.requestInfo().body || {}
  const username = String(body.username || "").toLowerCase().trim()
  if (body.isPublic !== undefined && typeof body.isPublic !== "boolean") throw new BadRequestError("Invalid profile visibility")
  const isPublic = body.isPublic === true
  if (isPublic && !user.getBool("is_public") && body.publicNetworks === undefined && publicNetworks(user).includes("belgrade")) {
    throw new BadRequestError("Choose networks before making this profile public")
  }
  if (username && !/^[a-z0-9_-]{3,30}$/.test(username)) throw new BadRequestError("Username must be 3–30 lowercase letters, numbers, underscores, or dashes.")
  if (isPublic && !username) throw new BadRequestError("Pick a username before making your profile public.")
  if (username) {
    let taken = null
    try { taken = e.app.findFirstRecordByFilter("users", "username = {:username} && id != {:id}", { username, id: user.id }) } catch (_) {}
    if (taken) throw new BadRequestError("That username is already taken.")
  }
  saveNetworks(user, body.publicNetworks)
  user.set("username", username)
  if (body.displayName !== undefined) user.set("display_name", String(body.displayName || "").trim().slice(0, 100))
  user.set("bio", String(body.bio || "").slice(0, 240))
  user.set("is_public", isPublic)
  e.app.save(user)
  return e.json(200, { username, displayName: user.getString("display_name"), bio: user.getString("bio"), publicNetworks: publicNetworks(user), isPublic: user.getBool("is_public") })
}, $apis.requireAuth("users"))
