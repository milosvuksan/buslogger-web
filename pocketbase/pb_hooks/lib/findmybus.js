const networks = require(`${__hooks}/lib/networks.js`)

function requireVerifiedUser(e) {
  if (!e.auth || e.auth.collection().name !== "users") throw new UnauthorizedError("Sign in required")
  if (!e.auth.getBool("verified")) throw new ForbiddenError("Verify your email before enabling sync")
  return e.auth
}

function bodyOf(e) { return e.requestInfo().body || {} }

/** JSON fields come back from record.get() as raw bytes; parse them before reading properties. */
function jsonField(record, field, fallback) {
  const empty = fallback === undefined ? {} : fallback
  try { return JSON.parse(record.getString(field) || "null") || empty } catch (_) { return empty }
}

function findOwned(app, collection, ownerId, field, value) {
  try {
    return app.findFirstRecordByFilter(collection, "owner = {:owner} && " + field + " = {:value}", { owner: ownerId, value })
  } catch (_) { return null }
}

function collectionFor(type) {
  return type === "journal" ? "journals" : type === "entry" ? "entries" : type === "settings" ? "user_settings" : ""
}

function findEntity(app, ownerId, type, entityId) {
  return type === "settings"
    ? findOwned(app, "user_settings", ownerId, "owner", ownerId)
    : findOwned(app, collectionFor(type), ownerId, "client_id", entityId)
}

function recordPayload(record, entityType, app, journalIds) {
  if (!record) return {}
  if (entityType === "journal") return {
    id: record.getString("client_id"), networkId: record.getString("network_id"), name: record.getString("name"),
    revision: record.getInt("revision"), deletedAt: record.getString("deleted_at"),
  }
  if (entityType === "entry") {
    let journalId = ""
    if (journalIds) journalId = journalIds[record.getString("journal")] || ""
    else try { journalId = app.findRecordById("journals", record.getString("journal")).getString("client_id") } catch (_) {}
    return {
      id: record.getString("client_id"), journalId,
      ...networks.networkFields(record),
      entryKind: record.getString("entry_kind") || "unknown",
      garageNumber: record.getString("garage_number"), lineNumber: record.getString("line_number"),
      lineTitle: record.getString("line_title"), busModel: record.getString("bus_model"),
      busSize: record.getString("bus_size"), dateOfSighting: record.getString("date_of_sighting"),
      timeOfSighting: record.getString("time_of_sighting"), exitTime: record.getString("exit_time"),
      exitNextDay: record.getBool("exit_next_day"), isOpen: record.getBool("is_open"),
      boardingStation: jsonField(record, "boarding_station", null), exitStation: jsonField(record, "exit_station", null),
      revision: record.getInt("revision"), deletedAt: record.getString("deleted_at"),
    }
  }
  return {
    networkPreferences: record.getString("network_preferences"),
    defaultJournalId: record.getString("default_journal_id"),
    lineOptions: jsonField(record, "line_options", []), busModels: jsonField(record, "bus_models", []),
    revision: record.getInt("revision"),
  }
}

/** The user-visible fields of each entity type; revision and deletedAt are bookkeeping. */
const CONTENT_FIELDS = {
  journal: ["name", "networkId"],
  entry: [...networks.FIELDS.map(field => field[0]), "journalId", "entryKind", "garageNumber", "lineNumber", "lineTitle", "busModel", "busSize", "dateOfSighting", "timeOfSighting", "exitTime", "exitNextDay", "isOpen", "boardingStation", "exitStation"],
  settings: ["networkPreferences", "defaultJournalId", "lineOptions", "busModels"],
}

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]"
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}"
  return JSON.stringify(value)
}

function sameContent(type, a, b) {
  for (const field of CONTENT_FIELDS[type] || []) {
    if (field === "boardingStation" || field === "exitStation") {
      const left = stationSelection(a[field]), right = stationSelection(b[field])
      // A catalog refresh alone has no effect on an unscoped station snapshot.
      if (left && right && !left.routeVariantId && !right.routeVariantId) {
        left.catalogVersion = null; right.catalogVersion = null
      }
      if (canonicalJson(left) !== canonicalJson(right)) return false
      continue
    }
    const left = a[field] === undefined || a[field] === null ? "" : a[field]
    const right = b[field] === undefined || b[field] === null ? "" : b[field]
    // Swift sorts JSON keys. Web and Android use insertion order.
    if (field === "networkPreferences" && left && right) {
      if (canonicalJson(JSON.parse(left)) !== canonicalJson(JSON.parse(right))) return false
    } else if (canonicalJson(left) !== canonicalJson(right)) return false
  }
  return true
}

function nextSequence(app, ownerId) {
  let state = findOwned(app, "sync_state", ownerId, "owner", ownerId)
  if (!state) {
    state = new Record(app.findCollectionByNameOrId("sync_state"))
    state.set("owner", ownerId); state.set("sequence", 0)
  }
  const sequence = state.getInt("sequence") + 1
  state.set("sequence", sequence); app.save(state)
  return sequence
}

function addEvent(app, ownerId, mutationId, entityType, entityId, action, revision, payload) {
  const event = new Record(app.findCollectionByNameOrId("sync_events"))
  event.set("owner", ownerId); event.set("sequence", nextSequence(app, ownerId))
  event.set("mutation_id", mutationId); event.set("entity_type", entityType)
  event.set("entity_id", entityId); event.set("action", action)
  event.set("revision", revision); event.set("payload", payload || {})
  app.save(event)
  return event
}

function emitRecord(app, ownerId, mutationId, type, entityId, record) {
  const payload = recordPayload(record, type, app)
  addEvent(app, ownerId, mutationId, type, entityId, payload.deletedAt ? "delete" : "upsert", record.getInt("revision"), payload)
  return payload
}

// History restore and full resync replace existing data. Never treat a
// truncated query as a complete result, including when tombstones are present.
const JOURNAL_LIMIT = 10000
const ACCOUNT_LIMIT = 100000

function completeRows(app, collection, filter, order, params, limit) {
  const rows = app.findRecordsByFilter(collection, filter, order, limit + 1, 0, params)
  if (rows.length > limit) {
    throw new BadRequestError("Cannot build a complete snapshot. The limit is " + limit + " " + collection + " including deleted records.")
  }
  return rows
}

function journalRows(app, ownerId, journal) {
  return completeRows(app, "entries", "owner = {:owner} && journal = {:journal}", "date_of_sighting,client_id",
    { owner: ownerId, journal: journal.id }, JOURNAL_LIMIT)
}

function restoreEntries(snapshot) {
  const entries = snapshot.entries
  // Older snapshots recorded exactly JOURNAL_LIMIT rows even for larger collections.
  if (!Array.isArray(entries) || entries.length > JOURNAL_LIMIT ||
      (snapshot.entryCount === undefined ? entries.length === JOURNAL_LIMIT : entries.length !== snapshot.entryCount)) {
    throw new BadRequestError("Cannot restore a possibly incomplete collection version.")
  }
  const ids = new Set()
  for (const entry of entries) {
    if (!entry || !entry.id || ids.has(entry.id)) throw new BadRequestError("Invalid collection version.")
    ids.add(entry.id)
  }
  return entries
}

function snapshotJournal(app, ownerId, journalClientId, reason, deviceId, restoredFrom) {
  const journal = findOwned(app, "journals", ownerId, "client_id", journalClientId)
  if (!journal) return null
  const entries = journalRows(app, ownerId, journal)
  const previous = app.findRecordsByFilter(
    "journal_versions", "owner = {:owner} && journal_client_id = {:journal}", "-version", 1, 0,
    { owner: ownerId, journal: journalClientId },
  )
  const version = new Record(app.findCollectionByNameOrId("journal_versions"))
  version.set("owner", ownerId); version.set("journal_client_id", journalClientId)
  version.set("version", previous.length ? previous[0].getInt("version") + 1 : 1)
  const ids = { [journal.id]: journalClientId }
  version.set("snapshot", { journal: recordPayload(journal, "journal", app), entryCount: entries.length,
    entries: entries.map((x) => recordPayload(x, "entry", app, ids)) })
  const maxSize = version.collection().fields.getByName("snapshot").maxSize
  if (maxSize && toBytes(version.getString("snapshot")).length > maxSize) {
    throw new BadRequestError("Collection history exceeds " + maxSize + " bytes. Split the collection before syncing.")
  }
  version.set("reason", reason || "save"); version.set("source_device_id", deviceId || "")
  version.set("restored_from", restoredFrom || ""); app.save(version)
  return version
}

function conflictPayload(conflict) {
  const local = jsonField(conflict, "local_payload")
  return {
    id: conflict.id, entityType: conflict.getString("entity_type"), entityId: conflict.getString("entity_id"),
    baseRevision: conflict.getInt("base_revision"), localPayload: local,
    cloudPayload: jsonField(conflict, "cloud_payload"), sourceDeviceId: conflict.getString("source_device_id"),
    localOperation: local.deletedAt ? "delete" : "upsert", status: conflict.getString("status"),
  }
}

function createConflict(app, ownerId, mutation, cloudPayload, deviceId) {
  const local = Object.assign({}, mutation.payload || {})
  // Deletes carry no deletedAt of their own; record it so "keep mine" deletes instead of restoring.
  if (mutation.operation === "delete" && !local.deletedAt) local.deletedAt = new Date().toISOString()
  const conflict = new Record(app.findCollectionByNameOrId("sync_conflicts"))
  conflict.set("owner", ownerId); conflict.set("entity_type", mutation.entityType)
  conflict.set("entity_id", mutation.entityId); conflict.set("base_revision", Number(mutation.baseRevision || 0))
  conflict.set("local_payload", local); conflict.set("cloud_payload", cloudPayload || {})
  conflict.set("source_device_id", deviceId || ""); conflict.set("status", "pending"); app.save(conflict)
  addEvent(app, ownerId, mutation.mutationId, "conflict", conflict.id, "conflict", 0, conflictPayload(conflict))
  return conflict
}

/** Bounded snapshots, independent of current catalog availability. Missing direction is valid. */
function stationSelection(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== "object" || Array.isArray(value)) throw new BadRequestError("Invalid station selection")
  const out = {}
  for (const [key, max, required] of [["stationId", 200, true], ["nameSnapshot", 300, true], ["stopCodeSnapshot", 200], ["platformSnapshot", 200], ["catalogVersion", 200], ["routeVariantId", 200], ["directionId", 200]]) {
    const v = value[key]
    if (v === undefined || v === null) {
      if (required) throw new BadRequestError("Station ID and name are required")
      out[key] = null
    } else {
      if (typeof v !== "string" || !v.trim() || v.length > max) throw new BadRequestError("Invalid station " + key)
      out[key] = v
    }
  }
  out.sequence = value.sequence === undefined ? null : value.sequence
  if (out.sequence !== null && (!Number.isInteger(out.sequence) || out.sequence < 0 || out.sequence > 2147483647)) throw new BadRequestError("Invalid station sequence")
  if ((out.routeVariantId === null) !== (out.sequence === null) || (out.sequence !== null && !out.catalogVersion) || (out.directionId && !out.routeVariantId)) throw new BadRequestError("Incomplete station occurrence")
  return out
}

function entryKind(value) {
  if (value === undefined) return "unknown"
  if (value !== "unknown" && value !== "ride" && value !== "sighting") throw new BadRequestError("Invalid entry kind")
  return value
}

// Old clients omit isOpen. Keep the state on ordinary edits, but adding an exit
// or reclassifying a ride always ends it. Never infer an open ride from blank fields.
function openLog(p, record) {
  if (p.isOpen !== undefined && typeof p.isOpen !== "boolean") throw new BadRequestError("Invalid open log flag")
  const eligible = p.entryKind === "ride" && !!p.timeOfSighting && !p.exitTime && !p.exitStation
  if (p.isOpen && !eligible) throw new BadRequestError("An open ride needs a boarding time and no exit")
  return eligible && (p.isOpen === undefined ? !!record && record.getBool("is_open") : p.isOpen)
}

function exitNextDay(value) {
  if (value === undefined) return false
  if (typeof value !== "boolean") throw new BadRequestError("Next-day confirmation must be a boolean")
  return value
}

function text(value, max) { return String(value === undefined || value === null ? "" : value).slice(0, max) }

/** Returns the journal an entry belongs to, recreating a missing one and reviving a deleted one. */
function journalForEntry(app, ownerId, journalId, mutationId) {
  if (!journalId) throw new BadRequestError("Entry journalId is required")
  let journal = findOwned(app, "journals", ownerId, "client_id", journalId)
  if (journal && !journal.getString("deleted_at")) return journal
  if (!journal) {
    journal = new Record(app.findCollectionByNameOrId("journals"))
    journal.set("owner", ownerId); journal.set("client_id", journalId)
    journal.set("name", "Recovered rides"); journal.set("revision", 0)
  }
  journal.set("deleted_at", "")
  journal.set("revision", journal.getInt("revision") + 1)
  app.save(journal)
  emitRecord(app, ownerId, mutationId + ":journal", "journal", journalId, journal)
  return journal
}

/**
 * Applies one client mutation. A revision mismatch only becomes a conflict when both sides really
 * disagree: deleting something already deleted, re-sending identical content, or touching a record
 * the cloud no longer has are accepted silently. `force` skips the revision check (conflict resolution).
 */
function applyMutation(app, ownerId, mutation, deviceId, force) {
  if (!mutation.mutationId || !mutation.entityType || !mutation.entityId) throw new BadRequestError("Each mutation requires mutationId, entityType, and entityId")
  const prior = findOwned(app, "sync_events", ownerId, "mutation_id", mutation.mutationId)
  if (prior) {
    // Replay the original result after a dropped response. Using today's record
    // revision could overwrite an intervening edit from another device.
    if (prior.getString("entity_type") === "conflict") return { duplicate: true, conflict: prior.getString("entity_id") }
    return { duplicate: true, revision: prior.getInt("revision") }
  }
  const type = mutation.entityType
  const collectionName = collectionFor(type)
  if (!collectionName) throw new BadRequestError("Unsupported entityType")
  const p = Object.assign({}, mutation.payload || {})
  const deleting = mutation.operation === "delete" && type !== "settings"
  let record = findEntity(app, ownerId, type, mutation.entityId)
  const currentRevision = record ? record.getInt("revision") : 0
  if (type === "entry") {
    // Old clients omit entryKind. Only an explicit "unknown" clears a choice.
    p.entryKind = p.entryKind === undefined && record ? record.getString("entry_kind") || "unknown" : entryKind(p.entryKind)
    p.exitNextDay = p.exitNextDay === undefined && record ? record.getBool("exit_next_day") : exitNextDay(p.exitNextDay)
    for (const [key, column] of [["boardingStation", "boarding_station"], ["exitStation", "exit_station"]]) {
      p[key] = p[key] === undefined ? (record ? jsonField(record, column, null) : null) : stationSelection(p[key])
    }
    for (const [key, column] of [["timeOfSighting", "time_of_sighting"], ["exitTime", "exit_time"]]) {
      // Older clients omit these fields: preserve the cloud values during their edits.
      if (p[key] === undefined) p[key] = record ? record.getString(column) : ""
      if (!deleting) {
        const time = String(p[key] || "").trim()
        if (time && !/^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/.test(time)) throw new BadRequestError("Time must be HH:mm or HH:mm:ss")
        p[key] = time.length === 5 ? time + ":00" : time
      }
    }
  }

  if (!deleting) {
    if (type === "entry") {
      networks.normalizeEntry(p, record)
      p.isOpen = openLog(p, record)
    }
    if (type === "journal") p.networkId = networks.journalScope(p, record)
    if (type === "settings") p.networkPreferences = networks.preferences(p, record)
  }

  if (deleting && !record) return { revision: 0, skipped: "missing" }
  if (record && !force && currentRevision !== Number(mutation.baseRevision || 0)) {
    const cloud = recordPayload(record, type, app)
    if (deleting && cloud.deletedAt) return { revision: currentRevision, skipped: "already_deleted" }
    if (!deleting && !cloud.deletedAt && sameContent(type, p, cloud)) return { revision: currentRevision, skipped: "unchanged" }
    return { conflict: createConflict(app, ownerId, mutation, cloud, deviceId).id }
  }

  if (!record) {
    record = new Record(app.findCollectionByNameOrId(collectionName)); record.set("owner", ownerId)
    if (type !== "settings") record.set("client_id", mutation.entityId)
  }
  if (deleting) {
    record.set("deleted_at", p.deletedAt || new Date().toISOString())
  } else if (type === "journal") {
    if (p.networkId && currentRevision && p.networkId !== record.getString("network_id")) {
      const incompatible = app.findRecordsByFilter("entries",
        "owner={:owner} && journal={:journal} && deleted_at='' && network_id!={:scope}",
        "", 1, 0, {owner: ownerId, journal: record.id, scope: p.networkId})
      if (incompatible.length) throw new BadRequestError("Collection still contains entries from another network")
    }
    record.set("network_id", p.networkId)
    record.set("name", text(p.name, 200).trim() || record.getString("name") || "Untitled journal")
    record.set("deleted_at", "")
  } else if (type === "entry") {
    const garage = String(p.garageNumber || "").trim()
    if (garage.length > 50) throw new BadRequestError("Garage number is too long")
    if (!garage && !text(p.lineNumber, 50).trim() && p.mode !== "bg_voz") throw new BadRequestError("Enter a line or vehicle number")
    if (!garage) p.vehicleId = ""
    const journal = journalForEntry(app, ownerId, p.journalId, mutation.mutationId)
    networks.setEntryNetwork(record, p, journal)
    record.set("journal", journal.id)
    record.set("entry_kind", p.entryKind)
    record.set("garage_number", garage); record.set("line_number", text(p.lineNumber, 50))
    record.set("line_title", text(p.lineTitle, 300)); record.set("bus_model", text(p.busModel, 200))
    record.set("bus_size", text(p.busSize, 50))
    record.set("date_of_sighting", text(p.dateOfSighting, 40) || new Date().toISOString().slice(0, 10))
    record.set("time_of_sighting", p.timeOfSighting)
    record.set("exit_time", p.exitTime)
    record.set("exit_next_day", p.exitNextDay)
    record.set("is_open", p.isOpen)
    record.set("boarding_station", p.boardingStation)
    record.set("exit_station", p.exitStation)
    record.set("deleted_at", "")
  } else {
    record.set("network_preferences", p.networkPreferences)
    record.set("default_journal_id", text(p.defaultJournalId, 100))
    record.set("line_options", p.lineOptions || []); record.set("bus_models", p.busModels || [])
  }
  const revision = currentRevision + 1; record.set("revision", revision); app.save(record)
  const payload = emitRecord(app, ownerId, mutation.mutationId, type, mutation.entityId, record)
  const journalId = type === "journal" ? mutation.entityId : type === "entry" ? payload.journalId : ""
  if (journalId) snapshotJournal(app, ownerId, journalId, deleting ? "delete" : "save", deviceId, "")
  return { revision }
}

/**
 * Resolves a conflict. "local" re-applies this device's version (including deletes), "cloud" keeps
 * what the server has now, and "delete" removes the record either way. Other pending conflicts for
 * the same record are closed too, and every client is told so the conflict disappears everywhere.
 */
function resolveConflict(app, ownerId, conflictId, choice, deviceId, body) {
  if (choice !== "local" && choice !== "cloud" && choice !== "delete") throw new BadRequestError("choice must be local, cloud or delete")
  let conflict
  try { conflict = app.findRecordById("sync_conflicts", conflictId) } catch (_) { throw new NotFoundError("Conflict not found") }
  if (conflict.getString("owner") !== ownerId) throw new NotFoundError("Conflict not found")
  if (conflict.getString("status") !== "pending") return { success: true, alreadyResolved: true, status: conflict.getString("status") }

  const type = conflict.getString("entity_type")
  const entityId = conflict.getString("entity_id")
  const source = deviceId || conflict.getString("source_device_id")
  const stamp = "resolve:" + conflictId + ":" + Date.now()
  app.runInTransaction((tx) => {
    const record = findEntity(tx, ownerId, type, entityId)
    const local = jsonField(conflict, "local_payload")
    networks.guardWrite(tx, ownerId, body, [local, jsonField(conflict, "cloud_payload")])
    if (choice === "local") {
      applyMutation(tx, ownerId, { mutationId: stamp, entityType: type, entityId, operation: local.deletedAt ? "delete" : "upsert", payload: local }, source, true)
    } else if (!record) {
      // The cloud has no copy at all: tell every device to drop its local one too.
      if (type !== "settings") addEvent(tx, ownerId, stamp, type, entityId, "delete", 0, Object.assign({}, local, { revision: 0, deletedAt: local.deletedAt || new Date().toISOString() }))
    } else if (choice === "delete" && type !== "settings" && !record.getString("deleted_at")) {
      applyMutation(tx, ownerId, { mutationId: stamp, entityType: type, entityId, operation: "delete", payload: {} }, source, true)
    } else {
      // Re-announce the cloud copy so the device that conflicted overwrites its local version.
      emitRecord(tx, ownerId, stamp, type, entityId, record)
    }
    const status = choice === "cloud" ? "resolved_cloud" : "resolved_local"
    const pending = tx.findRecordsByFilter(
      "sync_conflicts", "owner = {:owner} && entity_type = {:type} && entity_id = {:entity} && status = 'pending'", "created", 1000, 0,
      { owner: ownerId, type, entity: entityId },
    )
    for (const item of pending) {
      item.set("status", status); tx.save(item)
      addEvent(tx, ownerId, stamp + ":" + item.id, "conflict", item.id, "conflict", 0, conflictPayload(item))
    }
  })
  return { success: true }
}

function touchDevice(app, ownerId, deviceId, platform, displayName) {
  if (!deviceId) throw new BadRequestError("deviceId is required")
  let device = findOwned(app, "devices", ownerId, "device_id", deviceId)
  if (!device) {
    device = new Record(app.findCollectionByNameOrId("devices")); device.set("owner", ownerId); device.set("device_id", text(deviceId, 100))
  }
  const field = device.collection().fields.getByName("platform")
  const allowed = field && field.values ? field.values : ["android", "ios"]
  device.set("platform", allowed.includes(platform) ? platform : platform === "ios" ? "ios" : "android")
  device.set("display_name", text(displayName, 100)); device.set("last_seen", new Date().toISOString()); app.save(device)
}

function serializeEvent(event) {
  return { cursor: event.getInt("sequence"), entityType: event.getString("entity_type"), entityId: event.getString("entity_id"), action: event.getString("action"), revision: event.getInt("revision"), payload: event.get("payload") || {} }
}

/** Every current journal, entry, setting and pending conflict, for clients starting from scratch. */
function fullState(app, ownerId, cursor) {
  const changes = []
  const journals = completeRows(app, "journals", "owner = {:owner}", "client_id", { owner: ownerId }, ACCOUNT_LIMIT)
  const journalIds = {}
  for (const record of journals) {
    journalIds[record.id] = record.getString("client_id")
    const payload = recordPayload(record, "journal", app)
    changes.push({ cursor, entityType: "journal", entityId: payload.id, action: payload.deletedAt ? "delete" : "upsert", revision: payload.revision, payload })
  }
  const entries = completeRows(app, "entries", "owner = {:owner}", "created,client_id", { owner: ownerId }, ACCOUNT_LIMIT)
  for (const record of entries) {
    const payload = recordPayload(record, "entry", app, journalIds)
    changes.push({ cursor, entityType: "entry", entityId: payload.id, action: payload.deletedAt ? "delete" : "upsert", revision: payload.revision, payload })
  }
  const settings = app.findRecordsByFilter("user_settings", "owner = {:owner}", "", 1, 0, { owner: ownerId })
  for (const record of settings) changes.push({ cursor, entityType: "settings", entityId: ownerId, action: "upsert", revision: record.getInt("revision"), payload: recordPayload(record, "settings", app) })
  const conflicts = completeRows(app, "sync_conflicts", "owner = {:owner} && status = 'pending'", "created", { owner: ownerId }, ACCOUNT_LIMIT)
  for (const record of conflicts) changes.push({ cursor, entityType: "conflict", entityId: record.id, action: "conflict", revision: 0, payload: conflictPayload(record) })
  return changes
}

module.exports = {
  stationSelection, entryKind, exitNextDay, openLog, requireVerifiedUser, bodyOf, jsonField, findOwned, recordPayload, addEvent,
  journalRows, restoreEntries, snapshotJournal, applyMutation,
  resolveConflict, touchDevice, serializeEvent, fullState,
}
