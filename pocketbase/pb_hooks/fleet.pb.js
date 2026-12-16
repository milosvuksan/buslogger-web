/// <reference path="../pb_data/types.d.ts" />

routerAdd("GET", "/api/findmybus/networks/{networkId}/fleet", e => {
  const { pathNetwork } = require(`${__hooks}/lib/networks.js`)
  const networkId = pathNetwork(e)
  const rows = (name, order) => e.app.findRecordsByFilter(name, "network_id={:city}", order, 0, 0, { city:networkId })
  const invalid = () => { throw new ApiError(503, "Fleet catalog unavailable for this city.") }
  const bySize = new Map()
  for (const item of rows("fleet_sizes", "-label")) {
    const label = item.getString("label").trim()
    if (!label) invalid()
    bySize.set(item.id, label)
  }
  const byModel = new Map()
  for (const item of rows("fleet_models", "mode,model,operator_id")) {
    const size = item.getString("vehicle_size")
    const mode = item.getString("mode")
    const name = item.getString("model").trim()
    const url = item.getString("source_url")
    if (!name || (networkId === "novi_sad" && mode !== "bus") || (size && !bySize.has(size)) ||
        (url && !url.startsWith("https://"))) invalid()
    byModel.set(item.id, {name, mode, size:bySize.get(size) || "", operatorId:item.getString("operator_id"),
      source:url, status:item.getString("status")})
  }
  if (!bySize.size || !byModel.size) invalid()
  const vehicles = []
  const seen = new Set()
  for (const item of rows("fleet_vehicles", "vehicle_id,id")) {
    const model = byModel.get(item.getString("vehicle_model"))
    const vehicleId = item.getString("vehicle_id").trim()
    const aliases = JSON.parse(item.getString("aliases") || "null") || []
    if (!model || !Array.isArray(aliases)) invalid()
    for (const value of [vehicleId, ...aliases]) {
      if (typeof value !== "string" || !value.trim() || value.length > 50) invalid()
      const key = JSON.stringify([model.mode, model.operatorId.toUpperCase(), value.trim().toUpperCase()])
      if (seen.has(key)) invalid()
      seen.add(key)
    }
    vehicles.push({vehicleId, mode:model.mode, operatorId:model.operatorId, model:model.name, size:model.size, aliases})
  }
  const payload = { schemaVersion:1, networkId, sizes:Array.from(bySize.values()), models:Array.from(byModel.values()), vehicles }
  payload.version = "fleet-" + $security.sha256(JSON.stringify(payload)).slice(0,20)
  e.response.header().set("Cache-Control", "no-cache")
  return e.json(200, payload)
})
