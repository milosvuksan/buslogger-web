// Immutable, whole-network offline snapshots. No provider requests or passenger data.
function assert(condition, message) {
  if (!condition) throw new BadRequestError(message)
}

function index(items, label) {
  assert(Array.isArray(items), label + " must be an array")
  const result = Object.create(null)
  for (const item of items) {
    assert(item && typeof item.id === "string" && item.id.length > 0 && !result[item.id], "Invalid/duplicate " + label + " ID")
    result[item.id] = item
  }
  return result
}

function coords(point) {
  return point === null || (Array.isArray(point) && point.length === 2 &&
    Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90 && (point[0] !== 0 || point[1] !== 0))
}

function gpsDistance(a, b) {
  const rad = Math.PI / 180
  const lat1 = a[1]*rad, lat2 = b[1]*rad, lon1 = a[0]*rad, lon2 = b[0]*rad
  const h = Math.sin((lat2-lat1)/2)**2 + Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2
  return 6371008.8*2*Math.asin(Math.min(1, Math.sqrt(h)))
}

function validateLookups(c, stations) {
  const policy = c.nsmartLookupPolicy
  assert(policy && policy.purpose === "nearby_bus_requests" && policy.radiusM === 200 && policy.nearestTieM === 10 &&
    policy.fallback === "nearest_distance_group", "Invalid NSmart lookup policy")
  const providers = c.stations.filter(s => s.nsmartId !== null && s.coordinates !== null)
  const cache = Object.create(null)
  for (const s of c.stations.concat(c.sourceStops)) {
    assert(coords(s.coordinates), "Invalid lookup coordinates")
    const key = JSON.stringify(s.coordinates)
    if (!cache[key]) {
      const ranked = s.coordinates === null ? [] : providers.map(p => ({nsmartId:p.nsmartId, distance:gpsDistance(s.coordinates,p.coordinates)}))
        .sort((a,b) => a.distance-b.distance || a.nsmartId-b.nsmartId)
      const nearby = ranked.filter(m => m.distance <= policy.radiusM)
      const selected = nearby.length ? nearby : ranked.filter(m => m.distance <= ranked[0].distance+policy.nearestTieM)
      cache[key] = { method: nearby.length ? "gps_radius" : ranked.length ? "gps_nearest_fallback" : "unavailable", matches:selected }
    }
    const expected = cache[key]
    assert(Array.isArray(s.nsmartIds) && Array.isArray(s.nsmartMatches) &&
      s.nsmartIds.length === expected.matches.length && s.nsmartMatches.length === expected.matches.length &&
      s.nsmartMatchMethod === expected.method, "Invalid NSmart lookup IDs/method")
    for (let i=0; i<expected.matches.length; i++) {
      const m=s.nsmartMatches[i], e=expected.matches[i]
      assert(m && m.nsmartId === e.nsmartId && s.nsmartIds[i] === e.nsmartId && stations["nsmart:station:"+e.nsmartId] &&
        Number.isFinite(m.distanceM) && Math.abs(m.distanceM-e.distance) <= .00501, "Invalid NSmart GPS lookup match/distance")
    }
  }
  const counts = { sourceStopsWithIds: c.sourceStops.filter(s=>s.nsmartIds.length).length,
    sourceStopsWithMultipleIds: c.sourceStops.filter(s=>s.nsmartIds.length>1).length,
    sourceStopsWithNearbyIds: c.sourceStops.filter(s=>s.nsmartMatchMethod === "gps_radius").length,
    sourceStopsWithNearestFallback: c.sourceStops.filter(s=>s.nsmartMatchMethod === "gps_nearest_fallback").length,
    sourceStopsWithoutIds: c.sourceStops.filter(s=>!s.nsmartIds.length).length }
  for (const key of Object.keys(counts)) assert(c.nsmartLookupCounts && c.nsmartLookupCounts[key] === counts[key], "Invalid NSmart lookup count: "+key)
}

function validate(c) {
  assert(c && c.schemaVersion === 1 && [1,2,3].includes(c.pipelineVersion), "Unsupported catalog schema/pipeline")
  assert(/^novi-sad-[a-f0-9]{24}$/.test(c.version), "Invalid catalog version")
  assert(c.timezone === "Europe/Belgrade" && Array.isArray(c.sources) && c.sources.length === 5, "Invalid source metadata")
  for (const s of c.sources) assert(s && typeof s.file === "string" && /^[a-f0-9]{64}$/.test(s.sha256), "Invalid source checksum")
  const stations = index(c.stations, "station"), routes = index(c.routes, "route")
  const variants = index(c.routeVariants, "variant"), sourceStops = index(c.sourceStops, "source stop")
  const cities = index(c.cities, "city"), groups = index(c.routeGroups, "route group")
  assert(c.stations.length > 0 && c.routes.length > 0, "Empty catalog")
  let nsCount = 0, occurrenceCount = 0, unresolved = 0, inferred = 0, reviewed = 0
  for (const s of c.stations) {
    assert(typeof s.name === "string" && s.name.trim().length > 0 && s.name.length <= 1000 && coords(s.coordinates), "Invalid station name/coordinates")
    assert(typeof s.searchText === "string" && Array.isArray(s.aliases), "Invalid station search data")
    if (s.nsmartId !== null) {
      assert(Number.isSafeInteger(s.nsmartId) && s.nsmartId > 0 && s.id === "nsmart:station:" + s.nsmartId, "NSmart ID mismatch")
      assert(s.identityPrecision === "provider_stop" && cities[s.cityId], "Invalid NSmart station identity/city")
      nsCount++
    } else {
      assert(s.identityPrecision === "scraper_name_collapsed" && sourceStops[s.id], "Invalid fallback station")
    }
  }
  for (const s of c.sourceStops) {
    assert(coords(s.coordinates) && Array.isArray(s.nsmartCandidateIds), "Invalid source stop")
    for (const id of s.nsmartCandidateIds) assert(stations["nsmart:station:" + id], "Unknown NSmart candidate")
  }
  for (const r of c.routes) {
    assert(typeof r.displayNumber === "string" && r.displayNumber.length > 0 && Array.isArray(r.variantIds) && r.variantIds.length > 0, "Invalid route")
    for (const id of r.variantIds) assert(variants[id] && variants[id].routeId === r.id, "Invalid route/variant reference")
    assert(Array.isArray(r.groupIds), "Invalid route groups")
    for (const id of r.groupIds) assert(groups[id] && groups[id].routeIds.includes(r.id), "Invalid route/group membership")
  }
  for (const g of c.routeGroups) {
    assert(Array.isArray(g.routeIds), "Invalid route group")
    for (const id of g.routeIds) assert(routes[id] && routes[id].groupIds.includes(g.id), "Invalid group/route membership")
  }
  for (const v of c.routeVariants) {
    assert(routes[v.routeId] && routes[v.routeId].variantIds.includes(v.id), "Invalid variant/route reference")
    assert(v.directionId === null && v.orderQuality === "scraper_shape_sorted_unverified", "Unsupported direction/order guarantee")
    assert(v.geometry && v.geometry.type === "LineString" && Array.isArray(v.geometry.coordinates), "Invalid geometry")
    assert(v.geometry.coordinates.length !== 1 && v.geometry.coordinates.every(p => p !== null && coords(p)), "Invalid shape coordinates")
    assert(Array.isArray(v.stops) && Array.isArray(v.qualityFlags), "Invalid occurrences/quality flags")
    for (let i = 0; i < v.stops.length; i++) {
      const o = v.stops[i]
      assert(o.sequence === i && stations[o.stationId] && sourceStops[o.sourceStopId], "Invalid occurrence sequence/reference")
      if (o.sourceCoordinates !== undefined) assert(o.sourceCoordinates !== null && coords(o.sourceCoordinates), "Invalid source occurrence coordinates")
      assert(["unresolved", "inferred", "reviewed"].includes(o.resolution), "Invalid occurrence resolution")
      const nsId = stations[o.stationId].nsmartId
      if (o.resolution === "unresolved") {
        assert(o.stationId === o.sourceStopId && nsId === null && o.projection === null, "Invalid unresolved occurrence")
        unresolved++
      } else {
        assert(nsId !== null, "Resolved occurrence has no NSmart ID")
        if (o.resolution === "inferred") {
          assert(sourceStops[o.sourceStopId].nsmartCandidateIds.includes(nsId), "Inferred station absent from crosswalk")
          inferred++
        } else {
          assert(typeof o.reviewReason === "string" && o.reviewReason.trim().length > 0, "Reviewed match requires a reason")
          reviewed++
        }
      }
      if (o.projection !== null) {
        const p = o.projection
        assert(p && Number.isInteger(p.segmentIndex) && p.segmentIndex >= 0 && p.segmentIndex < v.geometry.coordinates.length-1 &&
          Number.isFinite(p.fraction) && p.fraction >= 0 && p.fraction <= 1 &&
          Number.isFinite(p.distanceAlongShapeM) && p.distanceAlongShapeM >= 0 &&
          Number.isFinite(p.distanceFromShapeM) && p.distanceFromShapeM >= 0, "Invalid occurrence projection")
      }
      occurrenceCount++
    }
  }
  const counts = { stations: c.stations.length, nsmartStations: nsCount, sourceStops: c.sourceStops.length,
    fallbackStations: c.stations.length-nsCount, routes: c.routes.length, routeVariants: c.routeVariants.length,
    routeGroups: c.routeGroups.length, occurrences: occurrenceCount, unresolvedOccurrences: unresolved,
    inferredOccurrences: inferred, reviewedOccurrences: reviewed }
  for (const key of Object.keys(counts)) assert(c.counts && c.counts[key] === counts[key], "Incorrect count: " + key)
  if (c.pipelineVersion >= 2) validateLookups(c, stations)
  return c
}

// Belgrade imports the same compact selection snapshot bundled by each client.
// Station order and direction come from GTFS. No NSmart IDs are inferred here.
function validateBelgrade(c) {
  const { MODES } = require(`${__hooks}/lib/networks.js`)
  assert(c && c.networkId === "belgrade" && c.schemaVersion === 1 &&
    /^belgrade-[a-f0-9]{24}$/.test(c.version), "Invalid Belgrade catalog")
  const stations = index(c.stations, "station"), routes = index(c.routes, "route")
  const variants = index(c.routeVariants, "variant")
  assert(c.stations.length && c.routes.length && c.routeVariants.length, "Empty catalog")
  for (const s of c.stations) {
    assert(s.id.startsWith("belgrade:stop:") && typeof s.name === "string" && s.name.trim() &&
      typeof s.searchText === "string" && !s.nsmartId && !s.nsmartIds, "Invalid Belgrade station")
  }
  let occurrences = 0
  for (const r of c.routes) {
    assert(r.id.startsWith("belgrade:route:") && MODES.includes(r.mode) && typeof r.displayNumber === "string" &&
      r.displayNumber.trim() && Array.isArray(r.variantIds) && r.variantIds.length, "Invalid Belgrade route")
    for (const id of r.variantIds) assert(variants[id] && variants[id].routeId === r.id, "Invalid route/variant reference")
  }
  for (const v of c.routeVariants) {
    assert(v.id.startsWith("belgrade:variant:") && routes[v.routeId] && routes[v.routeId].variantIds.includes(v.id) &&
      [null, "0", "1"].includes(v.directionId) && Array.isArray(v.stops) && v.stops.length, "Invalid Belgrade variant")
    for (let i = 0; i < v.stops.length; i++) {
      const stop = v.stops[i]
      assert(stop && stop.sequence === i && stations[stop.stationId], "Invalid Belgrade stop occurrence")
      occurrences++
    }
  }
  return { stations: c.stations.length, routes: c.routes.length, routeVariants: c.routeVariants.length, occurrences }
}

function findVersion(app, version, networkId) {
  const rows = app.findRecordsByFilter("transit_catalog_versions", "version = {:version} && network_id = {:networkId}",
    "", 1, 0, { version, networkId: networkId || "novi_sad" })
  return rows.length ? rows[0] : null
}

function stateKey(networkId) { return networkId === "belgrade" ? "active:belgrade" : "active" }

function catalogState(app, networkId) {
  return app.findRecordsByFilter("transit_catalog_state", "key = {:key}", "", 1, 0, { key: stateKey(networkId) })[0]
}

function activeVersion(app, networkId) {
  const state = catalogState(app, networkId)
  if (!state) throw new NotFoundError("No active transit catalog")
  const record = app.findRecordById("transit_catalog_versions", state.getString("active_version"))
  if (record.getString("network_id") !== (networkId || "novi_sad")) throw new NotFoundError("Wrong network catalog")
  return record
}

function activate(app, record) {
  const networkId = record.getString("network_id")
  const state = catalogState(app, networkId) || new Record(app.findCollectionByNameOrId("transit_catalog_state"))
  state.set("key", stateKey(networkId))
  state.set("active_version", record.id)
  app.save(state)
}

function importCatalog(app, raw, shouldActivate, networkId) {
  assert(typeof raw === "string" && raw.length > 0 && raw.length <= 20000000, "catalogJson must contain at most 20MB of JSON text")
  let catalog
  try { catalog = JSON.parse(raw) } catch (_) { throw new BadRequestError("Invalid catalog JSON") }
  const bg = networkId === "belgrade"
  const counts = bg ? validateBelgrade(catalog) : validate(catalog).counts
  const sha256 = $security.sha256(raw)
  const manifest = { networkId, version: catalog.version, schemaVersion: catalog.schemaVersion, pipelineVersion: catalog.pipelineVersion,
    timezone: catalog.timezone || "Europe/Belgrade", sha256, byteLength: toBytes(raw).length, counts, sources: catalog.sources || [],
    snapshotPath: "/api/findmybus/" + (bg ? "networks/belgrade/" : "") + "catalog/versions/" + catalog.version }
  if (bg && catalog.attribution) manifest.attribution = catalog.attribution
  if (!bg && catalog.pipelineVersion >= 2) {
    manifest.nsmartLookupPolicy = catalog.nsmartLookupPolicy
    manifest.nsmartLookupCounts = catalog.nsmartLookupCounts
  }
  let result
  app.runInTransaction(tx => {
    let record = findVersion(tx, catalog.version, networkId)
    const existed = !!record
    if (record) {
      assert(record.getString("sha256") === sha256, "This version already exists with different bytes; build a new version")
    } else {
      record = new Record(tx.findCollectionByNameOrId("transit_catalog_versions"))
      record.set("network_id", networkId)
      record.set("version", catalog.version)
      record.set("sha256", sha256)
      record.set("catalog_json", raw)
      record.set("manifest", manifest)
      tx.save(record)
    }
    if (shouldActivate) activate(tx, record)
    result = { version: catalog.version, sha256, activated: shouldActivate, alreadyImported: existed }
  })
  return result
}

function serveSnapshot(e, record, immutable) {
  const etag = '"' + record.getString("sha256") + '"'
  e.response.header().set("ETag", etag)
  e.response.header().set("Cache-Control", immutable ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate")
  if (e.request.header.get("If-None-Match") === etag) return e.noContent(304)
  e.response.header().set("Content-Type", "application/json; charset=utf-8")
  return e.string(200, record.getString("catalog_json"))
}

module.exports = { validate, validateBelgrade, catalogState, findVersion, activeVersion, activate, importCatalog, serveSnapshot }
