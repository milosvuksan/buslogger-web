/// <reference path="../pb_data/types.d.ts" />

routerAdd("GET", "/api/findmybus/networks/{networkId}/capabilities", e => {
  const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
  const { catalogState } = require(`${__hooks}/lib/transit_catalog.js`)
  const networkId = pathNetwork(e)
  const catalogAvailable = !!catalogState(e.app, networkId)
  e.response.header().set("Cache-Control", "no-store")
  return e.json(200, { networkId, supportsNetworks: true, catalogAvailable,
    liveNearby: false })
})

// Legacy paths always select Novi Sad.
for (const catalogPrefix of ["/api/findmybus/catalog", "/api/findmybus/networks/{networkId}/catalog"]) {
  routerAdd("GET", catalogPrefix + "/manifest", e => {
    const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
    const { activeVersion } = require(`${__hooks}/lib/transit_catalog.js`)
    const record = activeVersion(e.app, pathNetwork(e))
    e.response.header().set("Cache-Control", "public, max-age=0, must-revalidate")
    return e.json(200, JSON.parse(record.getString("manifest")))
  })

  routerAdd("GET", catalogPrefix, e => {
    const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
    const { activeVersion, serveSnapshot } = require(`${__hooks}/lib/transit_catalog.js`)
    return serveSnapshot(e, activeVersion(e.app, pathNetwork(e)), false)
  })

  routerAdd("GET", catalogPrefix + "/versions/{version}", e => {
    const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
    const { findVersion, serveSnapshot } = require(`${__hooks}/lib/transit_catalog.js`)
    const record = findVersion(e.app, e.request.pathValue("version"), pathNetwork(e))
    if (!record) throw new NotFoundError("Catalog version not found")
    return serveSnapshot(e, record, true)
  })

  routerAdd("POST", catalogPrefix + "/import", e => {
    const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
    const { importCatalog } = require(`${__hooks}/lib/transit_catalog.js`)
    const body = e.requestInfo().body
    if (typeof body.activate !== "boolean") throw new BadRequestError("activate must be a boolean")
    return e.json(200, importCatalog(e.app, body.catalogJson, body.activate, pathNetwork(e)))
  }, $apis.requireSuperuserAuth(), $apis.bodyLimit(25000000))

  routerAdd("POST", catalogPrefix + "/activate", e => {
    const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
    const { findVersion, activate } = require(`${__hooks}/lib/transit_catalog.js`)
    const version = e.requestInfo().body.version
    if (typeof version !== "string") throw new BadRequestError("version must be a string")
    e.app.runInTransaction(tx => {
      const record = findVersion(tx, version, pathNetwork(e))
      if (!record) throw new NotFoundError("Catalog version not found")
      activate(tx, record)
    })
    return e.json(200, { version, activated: true })
  }, $apis.requireSuperuserAuth())
}
