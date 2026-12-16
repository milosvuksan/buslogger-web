// Shared by all three editors. Keep the scope in memory, out of URLs and request logs.
window.stationPicker = (() => {
  function scope(lines, request, normalize) {
    if (request.networkId === "belgrade") {
      // Route suffixes are meaningful. Accent folding is for search only.
      const number = String(request.lineNumber || "").trim().toUpperCase()
      const matches = lines.filter(l => (!request.transportMode || l.mode === request.transportMode) && l.number.toUpperCase() === number)
      const modeLines = lines.filter(l => l.mode === request.transportMode)
      const variants = matches.length ? matches : !number && modeLines.length ? modeLines : lines
      const initial = number && !matches.length ? null : variants.find(l => l.id === request.value?.routeVariantId)
        || variants.find(l => l.id === request.preferredVariantId) || (variants.length === 1 ? variants[0] : null)
      return { variants, initial, matched: !!matches.length || !number && !!modeLines.length, number: number || request.transportMode }
    }
    const key = number => normalize(String(number || "")).replace(/ /g, "")
    const number = key(request.lineNumber)
    const exact = lines.find(line => key(line.number) === number)
    // An exact direction (e.g. 4A) can still switch to siblings (4B). Some
    // numbers such as 3A are both a direction and a distinct timetable group.
    const groups = new Set([number, ...(exact?.groups || []).map(key)])
    let variants = lines.filter(line => line === exact || line.groups.some(g => groups.has(key(g))))
    // Some numbers lack timetable links (20) or only have directional groups (7).
    if ((!variants.length && /^\d+$/.test(number)) || (exact && !exact.groups.length)) {
      const root = number.match(/^\d+/)?.[0]
      if (root) variants = lines.filter(line => key(line.number).match(/^\d+/)?.[0] === root)
    }
    const matched = variants.length > 0
    if (!matched) variants = lines
    const saved = variants.find(line => line.id === request.value?.routeVariantId)
    const preferred = variants.find(line => line.id === request.preferredVariantId)
    const initial = !matched && number ? null : saved || exact || preferred || (variants.length === 1 ? variants[0] : null)
    return { variants, initial, matched, number: number.toUpperCase() }
  }

  function stops(variants) {
    const unique = new Map()
    for (const line of variants) for (const visit of line.stops) {
      let item = unique.get(visit.station.id)
      if (!item) {
        item = { station:visit.station, xy:visit.xy, numbers:[] }
        unique.set(visit.station.id, item)
      }
      if (!item.numbers.includes(line.number)) item.numbers.push(line.number)
    }
    return [...unique.values()]
  }

  function selection(visit, line, version) {
    const { id, name, stopCode, platform } = visit.station
    return {
      stationId:id, nameSnapshot:name, stopCodeSnapshot:stopCode || null, platformSnapshot:platform || null,
      catalogVersion:version, routeVariantId:line?.id ?? null, directionId:line?.directionId ?? null,
      sequence:line ? visit.sequence : null
    }
  }

  // The saved index is only meaningful within the same version and variant.
  // Local additions, rail corridors and the NS scraper lack verified stop order.
  function exitAfter(line, boarding, version) {
    if (!line || !boarding || !version.startsWith("belgrade-") || line.mode === "bg_voz" ||
        boarding.catalogVersion !== version || boarding.routeVariantId !== line.id || boarding.directionId !== line.directionId ||
        !Number.isInteger(boarding.sequence) || boarding.sequence >= line.stops.length - 1 ||
        line.stops[boarding.sequence]?.station.id !== boarding.stationId ||
        !line.stops.every(v => /^belgrade:stop:[0-9]+$/.test(v.station.id))) return null
    return boarding.sequence
  }

  // Cover at least a few blocks. Leave room for map controls and the nearest
  // stop. Keep the route in view instead of zooming into an empty distant area.
  function camera(width, height, position, nearest) {
    if (!nearest || Math.hypot(position[0]-nearest[0], position[1]-nearest[1]) > 2000) return null
    const dx = Math.abs(position[0]-nearest[0]), dy = Math.abs(position[1]-nearest[1])
    const scale = Math.min((width-116)/Math.max(800,2*dx), (height-72)/Math.max(650,2*dy))
    return { center:position.slice(), scale:Math.max(.001, scale) }
  }
  return { scope, stops, selection, camera, exitAfter }
})()
