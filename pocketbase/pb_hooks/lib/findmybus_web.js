// Public, privacy-safe statistics for the BusLogger website. Only users who opted in (is_public)
// and picked a username appear; emails, journal names and device data are never returned.

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const DAY = 86400000

function parseDate(value) {
  const text = String(value || "").slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const date = new Date(text + "T00:00:00Z")
  return Number.isNaN(date.getTime()) || iso(date) !== text ? null : date
}

function iso(date) { return date.toISOString().slice(0, 10) }

function todayUtc() { const date = new Date(); date.setUTCHours(0, 0, 0, 0); return date }

function garageNumber(value) { return parseInt(String(value || "").replace(/\D/g, ""), 10) }

/** Same brand ranges as the app's getBusModelFromGarage. */
function modelFromGarage(value) {
  const n = garageNumber(value)
  if (Number.isNaN(n)) return "Unknown"
  if (n >= 700 && n <= 899) return "Neobus"
  if (n >= 900 && n <= 948) return "Irisbus"
  if (n >= 949 && n <= 990) return "Ikarbus"
  if (n >= 991 && n <= 997) return "Feniksbus"
  if (n >= 998 && n <= 1039) return "Mercedes"
  if (n >= 1040 && n <= 1089) return "BMC"
  if (n >= 1090 && n <= 1099) return "Solaris"
  if (n >= 1100 && n <= 1114) return "Hess"
  if (n >= 1115 && n <= 1132) return "Solaris"
  if (n >= 1133 && n <= 1140) return "Ikarbus"
  return "Unknown"
}

function garageRange(value) {
  if (!value) return ""
  if (value.startsWith("BG · ")) return value.split(" · ").slice(0, 2).join(" · ")
  const n = garageNumber(value)
  if (n >= 700 && n <= 799) return "7xx"
  if (n >= 800 && n <= 899) return "8xx"
  if (n >= 900 && n <= 999) return "9xx"
  if (n >= 1000 && n <= 1099) return "10xx"
  if (n >= 1100 && n <= 1199) return "11xx"
  return "Other"
}

// Keep every projection explicit. Private station, time, entry type and journal data
// must never be loaded into the community response, even for a public user.
const { fleet } = typeof __hooks === "undefined" ? require("./fleet.js") : require(`${__hooks}/lib/fleet.js`)

function scopeFor(value) {
  if (!value) return "novi_sad" // Unscoped legacy endpoints only ever show Novi Sad.
  if (!["all", "novi_sad", "belgrade"].includes(value)) throw new BadRequestError("Unknown community network")
  return value
}

function publicNetworks(user) {
  const raw = user.getString("public_networks")
  if (!raw || raw === "null") return ["novi_sad"]
  const values = JSON.parse(raw)
  return Array.isArray(values) ? ["novi_sad", "belgrade"].filter(id => values.includes(id)) : []
}

function saveNetworks(user, networks) {
  if (networks === undefined) return
  if (!Array.isArray(networks) || networks.some(id => id !== "novi_sad" && id !== "belgrade")) {
    throw new BadRequestError("Unknown public network")
  }
  user.set("public_networks", [...new Set(networks)])
}

const NETWORK = "coalesce(nullif(e.network_id,''),'novi_sad')"
function publicRows(scope) {
  const id = scopeFor(scope)
  const target = id === "all" ? "" : " AND " + NETWORK + "='" + id + "'"
  return ` FROM entries e
    JOIN users u ON u.id=e.owner AND u.is_public=1 AND u.username<>''
    JOIN journals j ON j.id=e.journal AND j.owner=e.owner
    WHERE e.deleted_at='' AND j.deleted_at=''` + target + `
    AND EXISTS (SELECT 1 FROM json_each(coalesce(nullif(u.public_networks,'null'),'["novi_sad"]')) AS n
      WHERE n.value=${NETWORK} AND n.value IN ('novi_sad','belgrade'))`
}

// Only bundled fleet constants enter these expressions. Match aliases before
// counting distinct vehicles so a provider ID and its garage number count once.
const literal = value => "'" + value.replace(/'/g, "''") + "'"
const MODE = "(CASE e.mode " + Object.keys(fleet.modes).map(mode =>
  "WHEN " + literal(mode) + " THEN " + literal(fleet.modes[mode])).join(" ") + " ELSE 'Bus' END)"
const PREFIX = "'BG · '||" + MODE + "||' · '"
// SQLite upper() is ASCII-only. Private operators also mark vehicles with Cyrillic П.
const GARAGE = "replace(upper(trim(e.garage_number)),'п','П')"
function fleetValue(column, fallback) {
  return "(CASE " + fleet.vehicles.map(v => {
    const numbers = [v.vehicleId, ...v.aliases].map(literal).join(",")
    return `WHEN e.mode=${literal(v.mode)} AND ${GARAGE} IN (${numbers}) AND upper(trim(e.operator_id)) IN ('',${literal(v.operatorId.toUpperCase())}) THEN ${literal(v[column])}`
  }).join(" ") + " ELSE " + fallback + " END)"
}

const OPERATOR = fleetValue("operatorId", "trim(e.operator_id)")
const VEHICLE = `CASE WHEN e.network_id='belgrade' AND trim(e.garage_number)<>''
  THEN ${PREFIX}||coalesce(nullif(${OPERATOR},'')||' · ','')||coalesce(nullif(e.vehicle_id,''),${fleetValue("vehicleId", GARAGE)})
  ELSE trim(e.garage_number) END`
const LINE = `CASE WHEN e.network_id='belgrade' AND trim(e.line_number)<>''
  THEN ${PREFIX}||upper(trim(e.line_number)) ELSE trim(e.line_number) END`
const MODEL = `CASE WHEN trim(e.bus_model)<>'' THEN 'm'||trim(e.bus_model)
  WHEN e.network_id='belgrade' THEN 'm'||${fleetValue("model", "''")} ELSE 'g'||e.garage_number END`

function query(app, sql, shape, params) {
  const rows = arrayOf(new DynamicModel(shape))
  app.db().newQuery(sql).bind(params || {}).all(rows)
  return rows
}

function recent(app, rowsSql, owner) {
  const rows = query(app, `SELECT ${NETWORK} AS network, e.mode AS mode, e.client_id AS id, e.garage_number AS garage, e.line_number AS line,
    e.line_title AS title, e.bus_model AS model, e.bus_size AS size, substr(e.date_of_sighting,1,10) AS day,
    e.created AS created, u.username AS username, u.display_name AS name` + rowsSql +
    (owner ? " AND e.owner={:owner}" : "") + " ORDER BY e.date_of_sighting DESC,e.created DESC,e.id DESC LIMIT " + (owner ? 25 : 60),
    {network:"",mode:"",id:"",garage:"",line:"",title:"",model:"",size:"",day:"",created:"",username:"",name:""}, owner ? {owner} : {})
  return rows.map(r => {
    const log = { networkId:r.network, mode:r.mode || "bus", id:r.id, garageNumber:r.garage, lineNumber:r.line, lineTitle:r.title,
      busModel:r.model, busSize:r.size, dateOfSighting:r.day, created:r.created }
    if (!owner) Object.assign(log, { username:r.username, displayName:r.name || r.username })
    return log
  })
}

function datesAndCounts(app, rowsSql, owner, start) {
  return query(app, "SELECT substr(e.date_of_sighting,1,10) AS day,count(*) AS n" + rowsSql +
    (owner ? " AND e.owner={:owner}" : " AND e.date_of_sighting >= {:start}") + " GROUP BY day ORDER BY day",
    {day:"",n:0}, owner ? {owner} : {start})
}

function daily(counts, end) {
  const points = new Map(counts.map(r => [r.day, r.n]))
  return Array.from({length:30}, (_, i) => {
    const label = iso(new Date(end - (29-i)*DAY))
    return {label, value:points.get(label) || 0}
  })
}

function periods(end) {
  const today = iso(new Date(end))
  const between = n => ` WHERE e.date_of_sighting >= '${iso(new Date(end-(n-1)*DAY))}' AND substr(e.date_of_sighting,1,10) <= '${today}'`
  return {today:between(1), week:between(7), month:between(30), all:""}
}

// Each dimension requires one grouped scan for all periods. No entry list crosses
// the SQLite/JS boundary. For unlabelled buses apply the same model fallback as mobile.
function counts(app, rowsSql, windows, dimension, owner) {
  const fields = Object.keys(windows).map(key => "count(*)" + (windows[key] ? " FILTER ("+windows[key]+")" : "") + " AS n"+key)
  const shape = {label:""}
  for (const key of Object.keys(windows)) shape["n"+key] = 0
  return query(app, "SELECT "+dimension+" AS label," + fields.join(",") + rowsSql +
    (owner ? " AND e.owner={:owner}" : "") + " GROUP BY label", shape, owner ? {owner} : {})
}

function points(rows, key, limit, transform) {
  const values = new Map()
  for (const row of rows) {
    const n = row["n"+key]
    if (!n) continue
    const label = transform ? transform(row.label) : row.label
    if (label) values.set(label, (values.get(label) || 0) + n)
  }
  return [...values].map(([label,value]) => ({label,value}))
    .sort((a,b) => b.value-a.value || a.label.localeCompare(b.label)).slice(0,limit)
}

function distributions(app, rowsSql, windows, owner) {
  const buses = counts(app, rowsSql, windows, VEHICLE, owner)
  const lines = counts(app, rowsSql, windows, LINE, owner)
  const models = counts(app, rowsSql, windows, MODEL, owner)
  const sizes = counts(app, rowsSql, windows, "e.bus_size", owner)
  const limit = owner ? 6 : 8
  const result = {}
  for (const key of Object.keys(windows)) {
    result[key] = {
      topLines:points(lines,key,limit),
      topBuses:points(buses,key,limit),
      topModels:points(models,key,limit,label => {
        const model = label[0]==="g" ? modelFromGarage(label.slice(1)) : label.slice(1)
        return model === "Unknown" ? "" : model
      }),
      sizes:points(sizes,key,1000,label => label || "Unknown"),
    }
    if (owner) result[key].garageRanges = points(buses,key,12,garageRange)
  }
  return result
}

const SUMMARY = `count(*) AS logs,count(DISTINCT nullif(${VEHICLE},'')) AS buses,count(DISTINCT nullif(${LINE},'')) AS lines`
const SUMMARY_FIELDS = {logs:0,buses:0,lines:0}

function summary(row) {
  return {logs:row.logs,uniqueBuses:row.buses,uniqueLines:row.lines}
}

function community(app, search, scope) {
  const rowsSql = publicRows(scope)
  const end = todayUtc().getTime()
  const windows = periods(end)
  const streaks = new Map()
  // Consecutive days share a Julian day + descending row number. Use only
  // the island ending on this member's latest day, as in the mobile app.
  const streakRows = query(app, `WITH days AS (
    SELECT DISTINCT e.owner AS member, date(e.date_of_sighting) AS day` + rowsSql + `
  ), ranked AS (
    SELECT member, julianday(day) + row_number() OVER (PARTITION BY member ORDER BY day DESC) AS run,
      max(julianday(day)) OVER (PARTITION BY member) AS last FROM days
  ) SELECT member, count(*) AS n FROM ranked WHERE run=last+1 GROUP BY member`, {member:"",n:0})
  for (const row of streakRows) streaks.set(row.member,row.n)

  const term = String(search || "").trim().toLowerCase()
  const items = [], totals = {}, leaderboards = {}
  for (const key of Object.keys(windows)) {
    const filter = rowsSql + windows[key].replace(" WHERE "," AND ")
    const total = query(app, "SELECT " + SUMMARY + ",count(DISTINCT e.owner) AS active" + filter,
      Object.assign({active:0},SUMMARY_FIELDS))[0]
    totals[key] = Object.assign(summary(total), { activeSpotters:total.active })
    const members = query(app, "SELECT " + SUMMARY + `,e.owner AS member,u.username AS username,
      u.display_name AS name,u.bio AS bio,substr(max(e.date_of_sighting),1,10) AS latest` + filter + " GROUP BY e.owner",
      Object.assign({member:"",username:"",name:"",bio:"",latest:""},SUMMARY_FIELDS))
    const rows = members.map(r => {
      const username = r.username, displayName = r.name || username, currentStreak = streaks.get(r.member) || 0
      if (key === "all" && (!term || (displayName+" "+username+" "+r.bio).toLowerCase().includes(term))) {
        items.push({username,displayName,bio:r.bio,totalLogs:r.logs,currentStreak,lastActive:r.latest,uniqueBuses:r.buses,uniqueLines:r.lines})
      }
      return Object.assign({username,displayName,currentStreak},summary(r))
    })
    const leaders = new Set()
    for (const metric of ["logs","uniqueBuses","uniqueLines"]) {
      rows.sort((a,b) => b[metric]-a[metric] || b.logs-a.logs || b.uniqueBuses-a.uniqueBuses || a.username.localeCompare(b.username))
      for (const row of rows.slice(0,25)) leaders.add(row)
    }
    leaderboards[key] = [...leaders]
  }
  items.sort((a,b) => b.lastActive.localeCompare(a.lastActive) || b.totalLogs-a.totalLogs || a.username.localeCompare(b.username))
  return {generatedAt:new Date().toISOString(), periods:totals, leaderboards,
    breakdowns:distributions(app,rowsSql,windows), daily:daily(datesAndCounts(app,rowsSql,null,iso(new Date(end-29*DAY))),end),
    feed:recent(app,rowsSql),items}
}

function profile(app, user, scope) {
  const rowsSql = publicRows(scope)
  const owner = user.id
  const base = query(app,"SELECT "+SUMMARY + ",count(nullif(trim(e.garage_number),'') ) AS numbered" + rowsSql +
    " AND e.owner={:owner}",Object.assign({numbered:0},SUMMARY_FIELDS),{owner})[0]
  const days = datesAndCounts(app,rowsSql,owner)
  const weekdays = WEEKDAYS.map(label => ({label,value:0}))
  const months = new Map()
  let streak = 0, longestGapDays = 0, firstLog = "", previous = null
  for (const r of days) {
    const date = parseDate(r.day)
    if (!date) continue
    if (!firstLog) firstLog = r.day
    const gap = previous ? (date-previous)/DAY : 0
    streak = gap===1 ? streak+1 : 1
    longestGapDays = Math.max(longestGapDays,gap)
    previous = date
    weekdays[(date.getUTCDay()+6)%7].value += r.n
    const month = r.day.slice(0,7)
    months.set(month,(months.get(month)||0)+r.n)
  }
  const monthly = [...months].map(([date,value]) => ({label:MONTHS[Number(date.slice(5))-1],year:date.slice(0,4),value}))
  const busiest = monthly.slice().sort((a,b) => b.value-a.value)[0]
  const {topLines,topBuses,topModels,sizes,garageRanges} = distributions(app,rowsSql,{all:""},owner).all
  const sizeCount = name => sizes.reduce((n,p) => n+(p.label.toLowerCase()===name ? p.value : 0),0)
  const order = ["7xx","8xx","9xx","10xx","11xx","Other"]
  return {
    username:user.getString("username"),displayName:user.getString("display_name") || user.getString("username"),bio:user.getString("bio"),
    totalLogs:base.logs,uniqueBuses:base.buses,uniqueLines:base.lines,currentStreak:streak,
    repeatRatePercent:base.numbered ? Math.floor(Math.max(0,base.numbered-base.buses)/base.numbered*100) : 0,
    sizes,singleBuses:sizeCount("single"),doubleBuses:sizeCount("double"),topLines,topModels,topBuses,
    garageRanges:garageRanges.sort((a,b) => order.indexOf(a.label)-order.indexOf(b.label)),
    weekdayActivity:weekdays,monthlyActivity:monthly.slice(-12).map(({label,value}) => ({label,value})),
    daily:daily(days,todayUtc().getTime()),busiestMonthLabel:busiest ? busiest.label+" "+busiest.year : "No data",
    busiestMonthCount:busiest ? busiest.value : 0,longestGapDays,firstLog,recentLogs:recent(app,rowsSql,owner),
  }
}

module.exports = { community, profile, scopeFor, publicNetworks, saveNetworks }
