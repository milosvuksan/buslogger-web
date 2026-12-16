migrate((app) => {
  const ownerReadRule = '@request.auth.id != "" && @request.auth.verified = true && owner = @request.auth.id'

  const users = app.findCollectionByNameOrId("users")
  users.listRule = "id = @request.auth.id"
  users.viewRule = "id = @request.auth.id"
  users.createRule = ""
  users.updateRule = "id = @request.auth.id"
  users.deleteRule = "id = @request.auth.id"
  users.manageRule = null
  users.passwordAuth.enabled = true
  users.passwordAuth.identityFields = ["email"]
  if (!users.fields.getByName("display_name")) {
    users.fields.add(new TextField({ name: "display_name", max: 100 }))
  }
  app.save(users)

  const ownerField = () => ({
    type: "relation",
    name: "owner",
    required: true,
    maxSelect: 1,
    collectionId: users.id,
    cascadeDelete: true,
  })

  const lockedOwnedCollection = (name, fields, indexes = []) => new Collection({
    type: "base",
    name,
    listRule: ownerReadRule,
    viewRule: ownerReadRule,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      ownerField(),
      ...fields,
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes,
  })

  const devices = lockedOwnedCollection("devices", [
    { type: "text", name: "device_id", required: true, max: 100 },
    { type: "text", name: "display_name", max: 100 },
    { type: "select", name: "platform", required: true, maxSelect: 1, values: ["android", "ios"] },
    { type: "date", name: "last_seen" },
  ], ["CREATE UNIQUE INDEX idx_devices_owner_device ON devices (owner, device_id)"])
  app.save(devices)

  const journals = lockedOwnedCollection("journals", [
    { type: "text", name: "client_id", required: true, max: 100 },
    { type: "text", name: "name", required: true, max: 200 },
    { type: "number", name: "revision", required: true, onlyInt: true, min: 1 },
    { type: "date", name: "deleted_at" },
  ], ["CREATE UNIQUE INDEX idx_journals_owner_client ON journals (owner, client_id)"])
  app.save(journals)

  const entries = lockedOwnedCollection("entries", [
    { type: "relation", name: "journal", required: true, maxSelect: 1, collectionId: journals.id, cascadeDelete: true },
    { type: "text", name: "client_id", required: true, max: 100 },
    { type: "text", name: "garage_number", required: true, max: 50 },
    { type: "text", name: "line_number", max: 50 },
    { type: "text", name: "line_title", max: 300 },
    { type: "text", name: "bus_model", max: 200 },
    { type: "text", name: "bus_size", max: 50 },
    { type: "text", name: "date_of_sighting", required: true, max: 40 },
    { type: "number", name: "revision", required: true, onlyInt: true, min: 1 },
    { type: "date", name: "deleted_at" },
  ], ["CREATE UNIQUE INDEX idx_entries_owner_client ON entries (owner, client_id)"])
  app.save(entries)

  const settings = lockedOwnedCollection("user_settings", [
    { type: "text", name: "default_journal_id", max: 100 },
    { type: "json", name: "line_options", maxSize: 200000 },
    { type: "json", name: "bus_models", maxSize: 200000 },
    { type: "number", name: "revision", required: true, onlyInt: true, min: 1 },
  ], ["CREATE UNIQUE INDEX idx_user_settings_owner ON user_settings (owner)"])
  app.save(settings)

  const versions = lockedOwnedCollection("journal_versions", [
    { type: "text", name: "journal_client_id", required: true, max: 100 },
    { type: "number", name: "version", required: true, onlyInt: true, min: 1 },
    { type: "json", name: "snapshot", required: true, maxSize: 5000000 },
    { type: "text", name: "reason", required: true, max: 100 },
    { type: "text", name: "source_device_id", max: 100 },
    { type: "text", name: "restored_from", max: 30 },
  ], ["CREATE UNIQUE INDEX idx_versions_owner_journal_version ON journal_versions (owner, journal_client_id, version)"])
  app.save(versions)

  const syncState = lockedOwnedCollection("sync_state", [
    { type: "number", name: "sequence", required: true, onlyInt: true, min: 0 },
  ], ["CREATE UNIQUE INDEX idx_sync_state_owner ON sync_state (owner)"])
  app.save(syncState)

  const syncEvents = lockedOwnedCollection("sync_events", [
    { type: "number", name: "sequence", required: true, onlyInt: true, min: 1 },
    { type: "text", name: "mutation_id", required: true, max: 100 },
    { type: "select", name: "entity_type", required: true, maxSelect: 1, values: ["journal", "entry", "settings", "conflict"] },
    { type: "text", name: "entity_id", required: true, max: 100 },
    { type: "select", name: "action", required: true, maxSelect: 1, values: ["upsert", "delete", "conflict"] },
    { type: "number", name: "revision", onlyInt: true, min: 0 },
    { type: "json", name: "payload", maxSize: 5000000 },
  ], [
    "CREATE UNIQUE INDEX idx_sync_events_owner_sequence ON sync_events (owner, sequence)",
    "CREATE UNIQUE INDEX idx_sync_events_owner_mutation ON sync_events (owner, mutation_id)",
  ])
  app.save(syncEvents)

  const conflicts = lockedOwnedCollection("sync_conflicts", [
    { type: "select", name: "entity_type", required: true, maxSelect: 1, values: ["journal", "entry", "settings"] },
    { type: "text", name: "entity_id", required: true, max: 100 },
    { type: "number", name: "base_revision", onlyInt: true, min: 0 },
    { type: "json", name: "local_payload", required: true, maxSize: 5000000 },
    { type: "json", name: "cloud_payload", required: true, maxSize: 5000000 },
    { type: "text", name: "source_device_id", max: 100 },
    { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending", "resolved_local", "resolved_cloud"] },
  ])
  app.save(conflicts)
}, (app) => {
  const names = [
    "sync_conflicts", "sync_events", "sync_state", "journal_versions",
    "user_settings", "entries", "journals", "devices",
  ]
  for (const name of names) {
    try { app.delete(app.findCollectionByNameOrId(name)) } catch (_) {}
  }
  try {
    const users = app.findCollectionByNameOrId("users")
    users.fields.removeByName("display_name")
    app.save(users)
  } catch (_) {}
})
