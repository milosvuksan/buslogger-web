// Missing fields in pre-network records and queued mutations describe Novi Sad.
// Keep mixed journals distinct from journals explicitly limited to one city.
const MODES = ["bus", "minibus", "electric_bus", "tram", "trolleybus", "bg_voz"]
const FIELDS = [
  ["networkId", "network_id", 30, "novi_sad"], ["mode", "mode", 30, "bus"],
  ["operatorId", "operator_id", 200, ""], ["vehicleId", "vehicle_id", 200, ""],
  ["routeId", "route_id", 200, ""], ["serviceNumber", "service_number", 200, ""]
]

function networkId(value) {
  if (value !== "novi_sad" && value !== "belgrade") throw new BadRequestError("Unknown network")
  return value
}

function pathNetwork(e) {
  return networkId(e.request.pathValue("networkId") || "novi_sad")
}

function networkFields(record) {
  const fields = {}
  for (const [key, column, , fallback] of FIELDS) fields[key] = record && record.getString(column) || fallback
  return fields
}

function bounded(value, limit, key) {
  if (typeof value !== "string" || value.length > limit) throw new BadRequestError("Invalid " + key)
  return value
}

function normalizeEntry(payload, previous) {
  const defaults = networkFields(previous)
  for (const [key, , max] of FIELDS) {
    payload[key] = payload[key] === undefined ? defaults[key] : bounded(payload[key], max, key)
  }
  const bg = networkId(payload.networkId) === "belgrade"
  if (!MODES.includes(payload.mode) || (!bg && payload.mode !== "bus")) throw new BadRequestError("Invalid network mode")
  for (const selection of [payload.boardingStation, payload.exitStation]) {
    if (selection && (selection.stationId.startsWith("belgrade:") !== bg ||
        (selection.routeVariantId && selection.routeVariantId.startsWith("belgrade:") !== bg))) {
      throw new BadRequestError("Station belongs to another network")
    }
  }
  if (payload.routeId && payload.routeId.startsWith("belgrade:") !== bg) throw new BadRequestError("Route belongs to another network")
}

function setEntryNetwork(record, payload, journal, deleted) {
  const scope = journal.getString("network_id")
  if (scope && scope !== payload.networkId && !deleted) throw new BadRequestError("Entry does not belong to this journal's network")
  for (const [key, column] of FIELDS) record.set(column, payload[key])
}

function journalScope(p, record) {
  if (p.networkId === undefined) return record ? record.getString("network_id") : ""
  return p.networkId === "" ? "" : networkId(p.networkId)
}

function checkLogDetail(value) {
  if (!["minimum","recommended","detailed"].includes(value)) throw new BadRequestError("Invalid log details level")
}

function preferences(p, record) {
  if (p.networkPreferences === undefined) return record ? record.getString("network_preferences") : ""
  const raw = bounded(p.networkPreferences, 200000, "networkPreferences")
  if (raw) {
    let parsed
    try { parsed = JSON.parse(raw) } catch (_) { throw new BadRequestError("Invalid network preferences JSON") }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new BadRequestError("Expected network preferences object")
    if (parsed.logDetail !== undefined) checkLogDetail(parsed.logDetail)
    else if (record) {
      // Network-aware clients released before log details omit this field.
      const existing = JSON.parse(record.getString("network_preferences") || "{}")
      if (existing.logDetail) return JSON.stringify({...parsed, logDetail:existing.logDetail})
    }
  }
  return raw
}

// Gate all writes, including destructive journal actions and conflict resolution,
// once an account contains data an old client would silently reinterpret.
function guardWrite(app, owner, body, pending) {
  if (body.supportsNetworks === true) return
  const payloads = pending || (body.mutations || []).map(m => m.payload || {})
  const requiresUpgrade = payloads.some(p => {
    return (p.networkId && p.networkId !== "novi_sad") || (p.mode && p.mode !== "bus") ||
      p.vehicleId || p.operatorId || p.routeId || p.serviceNumber || p.networkPreferences
  }) || app.findRecordsByFilter("entries", "owner={:owner} && network_id='belgrade'", "", 1, 0, {owner}).length ||
    app.findRecordsByFilter("journals", "owner={:owner} && network_id!=''", "", 1, 0, {owner}).length
  if (requiresUpgrade) throw new BadRequestError("Upgrade to a network-aware client before editing this account")
}

module.exports = { MODES, FIELDS, networkId, pathNetwork, networkFields, normalizeEntry, setEntryNetwork, journalScope, preferences, checkLogDetail, guardWrite }
