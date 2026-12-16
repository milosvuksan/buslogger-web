migrate((app) => {
  // Public access is through catalog.pb.js only. Journal collections are independent.
  const versions = new Collection({
    type: "base", name: "transit_catalog_versions",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "version", required: true, max: 100 },
      { type: "text", name: "sha256", required: true, min: 64, max: 64 },
      // Keep original bytes so ETags/checksums are identical locally and on PocketBase.
      { type: "text", name: "catalog_json", required: true, max: 20000000 },
      { type: "json", name: "manifest", required: true, maxSize: 100000 },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_transit_catalog_version ON transit_catalog_versions (version)"],
  })
  app.save(versions)
  app.save(new Collection({
    type: "base", name: "transit_catalog_state",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "key", required: true, max: 30 },
      { type: "relation", name: "active_version", required: true, maxSelect: 1,
        collectionId: versions.id, cascadeDelete: false },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_transit_catalog_state_key ON transit_catalog_state (key)"],
  }))
}, (app) => {
  app.delete(app.findCollectionByNameOrId("transit_catalog_state"))
  app.delete(app.findCollectionByNameOrId("transit_catalog_versions"))
})
