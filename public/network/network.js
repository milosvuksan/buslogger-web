// Shared local renderer for the web, Android and iOS. Coordinates are [longitude, latitude].
// The host handles permission prompts and opening the native entry form.
(() => {
  "use strict"
  const $ = id => document.getElementById(id)
  const canvas = document.querySelector("canvas")
  const ctx = canvas.getContext("2d")
  const data = window.busNetwork
  const bg = data.networkId === "belgrade" || data.version.startsWith("belgrade-")
  const modeNames = {tram:"Tram", trolleybus:"Trolleybus", electric_bus:"Electric bus", bus:"Bus", minibus:"Minibus", bg_voz:"BG Voz"}
  const lineLabel = l => [l.number, bg && modeNames[l.mode], l.name].filter(Boolean).join(" · ")
  // NS names describe the direction even when the scraper stored a reversed path.
  const connectionLabel = l => bg ? l.number + " → " + l.stops.at(-1).station.name
    : l.number + " · " + l.name
  const letters = [..."абвгдђежзијклљмнњопрстћуфхцчџш"]
  const translit = "a b v g d dj e z z i j k l lj m n nj o p r s t c u f h c c dz s".split(" ")
  const normalize = s => [...s.toLowerCase()].map(c => translit[letters.indexOf(c)] || (c === "đ" ? "dj" : c))
    .join("").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  const valid = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90
  const project = p => bg ? [(p[0]-20.46)*79050,(44.81-p[1])*111195] : [(p[0] - 19.84) * 78350, (45.25 - p[1]) * 111195]
  const stations = data.stations.map(([id, name, point, , , text, stopCode, platform]) => ({
    id, name, stopCode, platform, text: normalize([name, id, text, stopCode, platform].join(" ")), xy: valid(point) ? project(point) : null, lines: []
  }))
  const byId = new Map(stations.map(s => [s.id, s]))
  const lines = data.lines.map(([id, number, name, color, path, visits, groups, directionId, mode, routeId]) => {
    const line = { mode, routeId, id, number, name, groups, directionId, color: /^#[a-f0-9]{6}$/i.test(color) ? color : "#698aff",
      path: path.filter(valid).map(project), stops: [], text: normalize([number, name, modeNames[mode]].join(" ")) }
    line.stops = visits.map(([stationId, point], sequence) => {
      const station = byId.get(stationId)
      if (!station.lines.includes(line)) station.lines.push(line)
      return { station, xy: valid(point) ? project(point) : station.xy, sequence }
    })
    return line
  })
  const filter = $("transport")
  const inMode = l => !filter?.value || l.mode === filter.value
  const entries = stations.map(station => ({ station, xy: station.xy }))
  let active = null, selected = null, visible = [], nearby = false, position = null
  let service = null
  let width, height, scale, center, baseScale, frame
  let picker = null
  const send = message => {
    if (window.BusLoggerMap) window.BusLoggerMap.send(JSON.stringify(message))
    else if (window.webkit?.messageHandlers?.busMap) window.webkit.messageHandlers.busMap.postMessage(JSON.parse(JSON.stringify(message)))
    else if (parent !== window) parent.postMessage(message, location.origin)
  }
  const distance = xy => Math.hypot(position[0] - xy[0], position[1] - xy[1])
  const meters = d => d >= 1000 ? (d / 1000).toFixed(1) + " km" : Math.round(d) + " m"
  const screen = xy => [width / 2 + (xy[0] - center[0]) * scale, height / 2 + (xy[1] - center[1]) * scale]
  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function fit() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const ratio = Math.min(3, window.devicePixelRatio || 1)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const points = visible.map(v => v.xy).filter(Boolean)
    for (const line of highlighted()) points.push(...line.path)
    if (nearby && position) points.push(position)
    if (!points.length) points.push([-4000, -3000], [4000, 3000])
    let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
    for (const [px,py] of points) {
      x = Math.min(x,px); y = Math.min(y,py)
      right = Math.max(right,px); bottom = Math.max(bottom,py)
    }
    const w = right - x, h = bottom - y
    center = [x + w / 2, y + h / 2]
    scale = baseScale = Math.max(.001, Math.min((width - 88) / Math.max(500, w), (height - 54) / Math.max(500, h)))
    if (picker && position && picker.view === "location") focusPosition()
    redraw()
  }
  function highlighted() { return picker ? picker.routes : active ? [active] : [] }
  function path(points, color, weight) {
    ctx.strokeStyle = color
    ctx.lineWidth = weight
    ctx.beginPath()
    for (const p of points) ctx.lineTo(...screen(p))
    ctx.stroke()
  }
  function dot(point, r, fill, stroke) {
    const [x, y] = screen(point)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1.7
    ctx.stroke()
  }
  // Place nearby labels without covering another marker, control, or the user.
  function labelStops(markers) {
    const occupied = markers.map(({x,y}) => [x-10,y-10,x+10,y+10])
    occupied.push([width-60,0,width,150], [0,height-40,165,height])
    if (position) {
      const [x,y] = screen(position)
      occupied.push([x-22,y-22,x+22,y+22])
    }
    ctx.font = "600 12px system-ui"
    ctx.lineWidth = 4
    ctx.strokeStyle = "#101a27"
    ctx.fillStyle = "#e0eaff"
    const drawn = new Set()
    for (const {x,y,name} of markers) {
      if (drawn.has(name)) continue
      const w = ctx.measureText(name).width
      for (const [left,top] of [[x+12,y-9],[x-12-w,y-9],[x-w/2,y-32],[x-w/2,y+14]]) {
        if (left<8 || left+w>width-8 || top<6 || top+18>height-6) continue
        if (occupied.some(([a,b,c,d]) => left<c && left+w>a && top<d && top+18>b)) continue
        ctx.strokeText(name,left,top+13)
        ctx.fillText(name,left,top+13)
        occupied.push([left-4,top-4,left+w+4,top+22])
        drawn.add(name)
        break
      }
    }
  }
  function draw() {
    frame = 0
    ctx.clearRect(0, 0, width, height)
    ctx.lineJoin = ctx.lineCap = "round"
    // Faint lines are the rest of the supplied network, never inferred road connections.
    for (const line of lines) if (!bg || !active && !picker) path(line.path, active || nearby || picker ? "#233345" : line.color + "72", 1.4)
    for (const route of highlighted()) {
      path(route.path, "#d5e6f9", 6)
      path(route.path, route.color, 3.5)
    }
    const markers = []
    for (const v of visible) {
      if (!v.xy) continue
      const [x,y] = screen(v.xy)
      if (x < -10 || x > width+10 || y < -10 || y > height+10) continue
      if (picker && scale > .12) markers.push({x,y,name:v.station.name})
      dot(v.xy, picker && scale > .04 ? 6 : active || visible.length < 60 ? 4.5 : 1.8, "#e2eefe", "#355477")
    }
    if (markers.length && $("selection").hidden) labelStops(markers)
    if (position) {
      if (picker) dot(position, 18, "#529bff33", "#529bff66")
      dot(position, 7, "#549cff", "white")
    }
    if (picker && selected?.xy && $("selection").hidden) dot(selected.xy, 10, "transparent", "#44e6d4")
    if (selected?.xy && (!picker || !$("selection").hidden)) {
      dot(selected.xy, 9, "#44e6d4", "#0c2326")
      const [x,y] = screen(selected.xy)
      const name = selected.station.name
      ctx.font = "600 12px system-ui"
      const w = Math.min(width - 64, ctx.measureText(name).width + 18)
      const left = Math.max(6, Math.min(width - w - 58, x - w / 2))
      const top = y < 49 ? y + 14 : y - 41
      ctx.fillStyle = "#061119ed"
      ctx.fillRect(left, top, w, 26)
      ctx.fillStyle = "#b4fff5"
      ctx.fillText(name, left + 8, top + 17, w - 16)
    }
    $("scale").textContent = "N ↑  ·  " + meters(width / scale) + " across"
  }
  function zoom(factor, x = width/2, y = height/2) {
    if (picker) picker.view = "manual"
    const next = Math.min(8, Math.max(Math.min(scale, baseScale * .5), scale * factor))
    center[0] += (x - width / 2) * (1 / scale - 1 / next)
    center[1] += (y - height / 2) * (1 / scale - 1 / next)
    scale = next
    redraw()
  }
  $("zoomIn").onclick = () => zoom(1.65)
  $("zoomOut").onclick = () => zoom(1 / 1.65)
  $("fit").onclick = () => { if (picker) picker.view = "route"; fit() }
  // Keep page scrolling and browser zoom available over the diagram.
  canvas.onwheel = e => {
    if (e.ctrlKey || e.metaKey || document.documentElement.scrollHeight > innerHeight) return
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * .002), e.offsetX, e.offsetY)
  }
  const fingers = new Map()
  let moved = false, start
  const span = () => {
    const [a,b] = fingers.values()
    return Math.hypot(a[0] - b[0], a[1] - b[1])
  }
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId)
    start = [e.offsetX, e.offsetY]
    fingers.set(e.pointerId, start)
    moved = fingers.size > 1
  }
  canvas.onpointermove = e => {
    const prev = fingers.get(e.pointerId)
    if (!prev) return
    const next = [e.offsetX, e.offsetY], before = fingers.size === 2 ? span() : 0
    fingers.set(e.pointerId, next)
    if (before) return zoom(span() / before, ...next)
    if (Math.hypot(next[0]-start[0], next[1]-start[1]) > 5) moved = true
    if (!moved) return
    if (picker) picker.view = "manual"
    center = center.map((value, i) => value - (next[i] - prev[i]) / scale)
    redraw()
  }
  canvas.onpointercancel = e => { moved = true; fingers.delete(e.pointerId) }
  canvas.onpointerup = e => {
    fingers.delete(e.pointerId)
    if (moved) return
    let best = 24, match
    for (const v of visible) if (v.xy) {
      const [x,y] = screen(v.xy)
      const d = Math.hypot(e.offsetX - x, e.offsetY - y)
      if (d < best) { best = d; match = v }
    }
    if (match) choose(match)
  }
  function button(label, action, parent) {
    const el = document.createElement("button")
    el.textContent = label
    el.onclick = action
    parent.append(el)
    return el
  }
  const stationButtons = new Map()
  function sizeSelection() {
    if (picker) return
    const panel = $("selection").offsetHeight
    const available = Math.min(innerHeight, $("details").clientHeight)
    // Leave room for a focused connection. Larger text can make a pinned
    // panel taller than the viewport, in which case it must scroll normally.
    const pin = panel > 0 && panel + 96 <= available
    document.body.classList.toggle("pinned", pin)
    document.documentElement.style.setProperty("--panel", (pin ? panel : 0) + "px")
  }
  new ResizeObserver(sizeSelection).observe($("selection"))
  window.addEventListener("resize", sizeSelection)
  function focusBoard() {
    sizeSelection()
    $("boardHere").focus({preventScroll:true})
    $("selection").scrollIntoView({block:picker ? "nearest" : "start"})
    if ($("selection").offsetHeight > innerHeight) $("boardHere").scrollIntoView({block:"center"})
  }
  function reveal(el) {
    el.focus({preventScroll:true})
    el.scrollIntoView({block:"center"})
  }
  function jumpToStops() {
    const first = $("stops").querySelector("button")
    if (first) reveal(first)
  }
  $("jump").onclick = jumpToStops
  $("backSearch").onclick = () => reveal($("search"))
  $("search").onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault()
      jumpToStops()
    }
  }
  function resetSelection() {
    stationButtons.get(selected)?.setAttribute("aria-pressed", "false")
    selected = null
    $("selection").hidden = true
    redraw()
  }
  function list() {
    const terms = picker ? normalize($("search").value).split(" ").filter(Boolean) : []
    const rows = terms.length ? visible.filter(v => terms.every(term => v.station.text.includes(term))) : visible.slice()
    const after = picker?.exitAfter
    const later = v => after != null && v.sequence > after
    if (after != null) rows.sort((a,b) => Number(later(b)) - Number(later(a)))
    else if (picker && position) rows.sort((a,b) => (a.xy ? distance(a.xy) : Infinity) - (b.xy ? distance(b.xy) : Infinity))
    const query = normalize($("search").value)
    if (query && !active) {
      const exact = v => normalize(v.station.stopCode || "") === query
      rows.sort((a,b) => Number(exact(b)) - Number(exact(a)))
    }
    $("count").textContent = (terms.length ? rows.length + " of " : "") + visible.length + (visible.length === 1 ? " stop" : " stops")
    $("jump").disabled = !rows.length
    const container = $("stops")
    const focused = [...stationButtons].find(([,btn]) => btn === document.activeElement)?.[0]
    stationButtons.clear()
    container.replaceChildren()
    container.scrollTop = 0
    if (!rows.length) container.textContent = "No matching stops. Try a different name or variant."
    let limit = 0
    const append = () => {
      for (const v of rows.slice(limit, limit + 60)) {
        const btn = button(v.station.name, () => choose(v), container)
        stationButtons.set(v,btn)
        const n = document.createElement("b")
        n.textContent = v.numbers ? v.numbers.join(" · ") : v.sequence == null ? "○" : String(v.sequence + 1).padStart(2,"0")
        btn.prepend(n)
        const detail = document.createElement("small")
        const away = position && v.xy ? meters(distance(v.xy)) : ""
        detail.textContent = [later(v) && "After boarding", v.station.stopCode, away].filter(Boolean).join(" · ")
          || v.station.id.split(":").pop()
        btn.append(detail)
        const order = v.sequence == null ? "" : "Stop " + (v.sequence + 1) + ", "
        btn.setAttribute("aria-label", [order + v.station.name, v.numbers?.join(", "), later(v) && "After boarding",
          v.station.stopCode ? "code " + v.station.stopCode : "ID " + v.station.id.split(":").pop(), away && away + " away"].filter(Boolean).join(", "))
        btn.setAttribute("aria-pressed", String(selected === v))
      }
      limit += 60
      if (limit < rows.length) {
        const more = button("More stations", () => {
          const next = rows[limit]
          more.remove()
          append()
          reveal(stationButtons.get(next))
        }, container)
      }
    }
    append()
    // A delayed location update can re-sort stops under a keyboard user.
    if (focused && rows.includes(focused)) revealStation(focused)
    function revealStation(visit) {
      while (limit < rows.length && !stationButtons.has(visit)) {
        container.lastElementChild.remove()
        append()
      }
      reveal(stationButtons.get(visit))
    }
  }
  function choose(v) {
    resetSelection()
    selected = v
    stationButtons.get(v)?.setAttribute("aria-pressed","true")
    const s = v.station
    $("selection").hidden = false
    $("name").textContent = (v.sequence == null ? "" : (v.sequence + 1) + " · ") + s.name
    if (picker) return choosePicker(v)
    $("search").blur()
    $("precision").textContent = [active && connectionLabel(active), s.stopCode ? "Code " + s.stopCode : s.id,
      "Platform unverified"].filter(Boolean).join(" · ")
    $("connections").replaceChildren()
    const onService = line => Number(!!v.numbers?.includes(line.number))
    for (const line of s.lines.filter(inMode).sort((a,b) => onService(b) - onService(a))) {
      const visits = line.stops.filter(stop => stop.station === s)
      for (const visit of visits) {
        const label = connectionLabel(line) + (visits.length > 1 ? " · Stop " + (visit.sequence + 1) : "")
        const btn = button(label, () => {
          $("search").value = ""
          options("")
          show(line)
          choose(visit)
        }, $("connections"))
        btn.setAttribute("aria-pressed", String(line === active && visit === v))
      }
    }
    if (v.xy) center = v.xy.slice()
    $("details").scrollTop = 0
    focusBoard()
    if (parent !== window) send({type:"stopSelected"})
    redraw()
  }
  $("close").onclick = () => {
    const previous = stationButtons.get(selected) || $("line")
    resetSelection()
    if (!picker) fit()
    reveal(previous)
  }
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.isComposing || e.defaultPrevented || (e.target === $("search") && $("search").value)) return
    if (!$("selection").hidden) {
      e.preventDefault()
      $("close").click()
    } else if (picker) {
      e.preventDefault()
      send({type:"cancel"})
    }
  })
  function show(line, near = false) {
    resetSelection()
    active = line
    nearby = near
    const terms = normalize($("search").value).split(" ").filter(Boolean)
    const available = filter?.value ? entries.filter(v => v.station.lines.some(inMode)) : entries
    const group = !bg && !active && !nearby && terms.length === 1
      ? lines.filter(l => l.groups.includes(terms[0].toUpperCase())) : []
    service = group.length ? { number:terms[0].toUpperCase(), groups:[] } : null
    visible = active ? active.stops : group.length ? window.stationPicker.stops(group)
      : nearby ? available.filter(v => v.xy && distance(v.xy) <= 2000)
      .sort((a,b) => distance(a.xy) - distance(b.xy)).slice(0,12)
      : available.filter(v => terms.every(term => v.station.text.includes(term)))
    $("line").value = active?.id || ""
    $("title").textContent = active ? active.number + " · " + active.name : group.length ? "Line " + terms[0].toUpperCase() + " · All directions" : nearby ? "Nearest stops" : "All stations"
    $("status").textContent = active ? (!active.path.length ? "Route shape unavailable. Showing known stops." : "Stop order and platform matches are unverified.")
      : nearby ? (visible.length ? "Choose a stop to log a journey. Your location stays on this device." : "No catalog stops within 2 km. Search by name or choose a line.")
      : (!visible.length ? "No matching stops. Check the line list or change your search." : "Select a line or tap a station.")
    const notice = data.attribution?.notices?.find(n => n.number === active?.number || (active?.mode === "bg_voz" && n.number === "BG Voz"))
    if (notice) $("status").textContent = notice.notice + " · " + $("status").textContent
    $("details").scrollTop = 0
    list()
    fit()
  }
  function options(value) {
    const terms = normalize(value).split(" ").filter(Boolean)
    const choices = lines.filter(l => inMode(l) && terms.every(term => l.text.includes(term)))
    $("line").replaceChildren(new Option(choices.length + " routes · choose a direction", ""))
    for (const l of choices) $("line").add(new Option(lineLabel(l), l.id))
    return choices
  }
  if (filter) {
    for (const [id,name] of Object.entries(modeNames)) filter.add(new Option(name, id))
    filter.onchange = () => { $("search").value = ""; const choices = options(""); show(choices[0]) }
  }
  $("line").onchange = e => show(lines.find(l => l.id === e.target.value))
  $("swap").onclick = () => { $("search").value = ""; options(""); show(null) }
  $("search").oninput = e => {
    const text = e.target.value
    const choices = options(text)
    show(choices.find(l => l.number.toUpperCase() === text.trim().toUpperCase()) || choices.find(l => normalize(l.number) === normalize(text)) || null)
  }
  $("boardHere").onclick = () => {
    if (!selected) return
    send({ type:"log", networkId:bg ? "belgrade" : "novi_sad", mode:active?.mode || filter?.value || undefined,
      routeId:active?.routeId, lineNumber:active?.number || service?.number || "", lineTitle:active?.name || "",
      boardingStation:window.stationPicker.selection(selected, active, data.version) })
  }
  $("locate").onclick = () => {
    $("status").textContent = "Looking for nearby stops…"
    send({ type:"locate" })
  }
  // Picker mode is activated only by the host editor. The Routes tab retains
  // its own controls and does not request location on opening.
  function startPicker(request) {
    if (picker) return
    if (filter) filter.hidden = true
    picker = { ...window.stationPicker.scope(lines, {...request, networkId:bg ? "belgrade" : "novi_sad"}, normalize), endpoint:request.endpoint,
      boarding:request.endpoint === "exit" ? request.boardingStation : null, lineNumber:request.lineNumber?.trim().toUpperCase(),
      view:"location", all:false, pending:false }
    document.body.classList.add("picker")
    $("line").setAttribute("aria-label", "Line variant")
    $("search").setAttribute("aria-label", "Search stops by name or code")
    $("search").placeholder = "Name or stop code…"
    $("search").value = ""
    $("boardHere").textContent = request.endpoint === "exit" ? "Use exit stop" :
      request.endpoint === "sighting" ? "Use sighting stop" : "Use boarding stop"
    $("boardHere").onclick = () => {
      if (selected) send({ type:"station", station:window.stationPicker.selection(selected, active, data.version) })
    }
    $("line").onchange = e => {
      $("search").value = ""
      showPicker(lines.find(line => line.id === e.target.value))
    }
    $("swap").onclick = () => {
      picker.all = !picker.all
      $("search").value = ""
      showPicker(picker.all ? null : picker.initial)
    }
    $("search").oninput = () => {
      resetSelection()
      list()
      $("details").scrollTop = 0
    }
    $("locate").onclick = locatePicker
    showPicker(picker.initial)
    // Mark the existing selection if it still exists. Don't manufacture a
    // sequence when a repeated occurrence moved between catalog versions.
    const value = request.value
    const current = value && visible.find(v => v.station.id === value.stationId &&
      (!active || (value.routeVariantId === active.id && value.sequence === v.sequence && value.catalogVersion === data.version)))
    if (current) { selected = current; list(); redraw() }
    locatePicker()
  }

  function showPicker(line) {
    resetSelection()
    active = line || null
    picker.exitAfter = !picker.lineNumber || picker.lineNumber === active?.number.toUpperCase()
      ? window.stationPicker.exitAfter(active, picker.boarding, data.version) : null
    const scoped = picker.matched && !picker.all
    const group = scoped ? picker.variants : lines
    const label = scoped ? (modeNames[picker.number] || "Line " + picker.number) + " · All variants" : "All stations"
    $("line").replaceChildren(new Option(label, ""))
    for (const l of group) $("line").add(new Option(lineLabel(l), l.id))
    $("line").value = active?.id || ""
    $("swap").hidden = !picker.matched
    $("swap").textContent = picker.all ? modeNames[picker.number] || "Line " + picker.number : "All stops"
    $("swap").title = picker.all ? "Return to selected line" : "Show all stations for detours"
    picker.routes = active ? [active] : scoped ? group : []
    visible = active ? active.stops : scoped ? window.stationPicker.stops(group) : entries
    $("title").textContent = active ? active.number + " · " + active.name : label
    picker.view = "location"
    $("details").scrollTop = 0
    list()
    fit()
    pickerStatus()
  }

  function pickerStatus() {
    const status = !visible.length ? "No stops recorded for this variant. Choose another variant or All stops."
      : !picker.matched && picker.number && !active ? "Line not found. Showing all stations."
      : picker.pending ? "Finding your location…"
      : !position ? "Location unavailable. Tap a stop or search by name."
      : picker.far ? "You’re over 2 km from these stops. Showing the full route."
      : "Blue dot · You   /   White dots · Stops"
    $("status").textContent = picker.exitAfter != null && picker.exitAfter < visible.length - 1
      ? "Stops after boarding shown first. " + status : status
  }

  function locatePicker() {
    if (picker.pending) return
    picker.view = "location"
    picker.pending = true
    clearTimeout(picker.timeout)
    picker.timeout = setTimeout(() => receive({type:"location"}), 20000)
    pickerStatus()
    send({type:"locate"})
  }

  function focusPosition() {
    const nearest = visible.filter(v => v.xy).reduce((best,v) =>
      !best || distance(v.xy) < distance(best.xy) ? v : best, null)
    const camera = window.stationPicker.camera(width, height, position, nearest?.xy)
    picker.far = !camera
    if (camera) {
      center = camera.center
      scale = camera.scale
    }
  }

  function choosePicker(v) {
    picker.view = "manual"
    if (v.xy) {
      center = v.xy.slice()
      scale = Math.max(scale, Math.min(width, height) / 800)
    }
    $("search").blur()
    $("precision").textContent = [active?.number || v.numbers?.join(" / "), v.station.stopCode || v.station.id.split(":").pop(),
      position && v.xy ? meters(distance(v.xy)) : "", "Platform unverified"].filter(Boolean).join(" · ")
    $("details").scrollTop = 0
    focusBoard()
    redraw()
  }

  function receive(msg) {
    if (msg?.type === "picker") return startPicker(msg)
    if (picker) {
      if (msg?.type !== "location" || !picker.pending) return
      clearTimeout(picker.timeout)
      picker.pending = false
      if (valid(msg.point)) {
        position = project(msg.point)
        if (picker.view === "location") fit()
        else redraw()
        list()
      }
      pickerStatus()
      return
    }
    if (!msg) return
    if (msg.type === "showLine") {
      if (msg.preview) $("boardHere").textContent = "Enable logging in Settings"
      const matching = lines.filter(l => l.number === msg.lineNumber && (!bg || !msg.mode || l.mode === msg.mode))
      const line = matching.find(l => l.id === msg.variant) || matching[0]
      if (!line) {
        show(null)
        $("status").textContent = "Line unavailable on this offline map."
        return
      }
      if (filter) filter.value = line.mode
      $("search").value = line.number
      options(line.number)
      show(line)
      return
    }
    if (msg.type === "location") {
      if (!valid(msg.point)) { $("status").textContent = "Location unavailable. Search for a station instead."; return }
      position = project(msg.point)
      $("search").value = ""
      options("")
      show(null, true)
    }
  }
  window.receiveBusMap = receive
  window.addEventListener("message", e => { if (e.origin === location.origin && e.source === parent) receive(e.data) })
  $("version").textContent = (bg ? "Belgrade · Grad Beograd / data.gov.rs · © OpenStreetMap contributors · " : "Novi Sad · Offline network · ") + data.version
  options("")
  show(lines.find(l => l.number === (bg ? "95" : "4A")) || lines[0])
  new ResizeObserver(() => {
    if (picker?.view === "manual") {
      const previous = {center, scale}
      fit()
      center = previous.center
      scale = previous.scale
    } else fit()
  }).observe(canvas)
})()
