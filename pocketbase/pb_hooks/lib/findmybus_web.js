// Public, privacy-safe statistics for the BusLogger website. Only users who opted in (is_public)
// and picked a username appear; emails, journal names and device data are never returned.

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const DAY = 86400000

function parseDate(value) {
  const text = String(value || "").slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const date = new Date(text + "T00:00:00Z")
  return Number.isNaN(date.getTime()) ? null : date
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
  const n = garageNumber(value)
  if (n >= 700 && n <= 799) return "7xx"
  if (n >= 800 && n <= 899) return "8xx"
  if (n >= 900 && n <= 999) return "9xx"
  if (n >= 1000 && n <= 1099) return "10xx"
  if (n >= 1100 && n <= 1199) return "11xx"
  return "Other"
}

function countPoints(values, limit) {
  const counts = {}
  for (const value of values) if (value) counts[value] = (counts[value] || 0) + 1
  return Object.keys(counts).map((label) => ({ label, value: counts[label] }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, limit || 1000)
}

function toLog(entry) {
  return {
    id: entry.getString("client_id"), garageNumber: entry.getString("garage_number"),
    lineNumber: entry.getString("line_number"), lineTitle: entry.getString("line_title"),
    busModel: entry.getString("bus_model"), busSize: entry.getString("bus_size"),
    dateOfSighting: entry.getString("date_of_sighting").slice(0, 10), created: entry.getString("created"),
  }
}

function currentStreak(logs) {
  const dates = [...new Set(logs.map((log) => log.dateOfSighting).filter((d) => parseDate(d)))].sort().reverse()
  if (!dates.length) return 0
  let streak = 1
  for (let i = 0; i < dates.length - 1; i++) {
    if (parseDate(dates[i]) - parseDate(dates[i + 1]) !== DAY) break
    streak++
  }
  return streak
}

function inLastDays(log, days) {
  if (!days) return true
  const date = parseDate(log.dateOfSighting)
  return !!date && date >= new Date(todayUtc().getTime() - (days - 1) * DAY)
}

function summary(logs) {
  return {
    logs: logs.length,
    uniqueBuses: new Set(logs.map((log) => log.garageNumber).filter(Boolean)).size,
    uniqueLines: new Set(logs.map((log) => log.lineNumber).filter(Boolean)).size,
  }
}

function daily(logs, days) {
  const counts = {}
  for (const log of logs) counts[log.dateOfSighting] = (counts[log.dateOfSighting] || 0) + 1
  const start = todayUtc().getTime() - (days - 1) * DAY
  return Array.from({ length: days }, (_, i) => { const label = iso(new Date(start + i * DAY)); return { label, value: counts[label] || 0 } })
}

function displayNameOf(user) { return user.getString("display_name") || user.getString("username") }

/** Live entries of every public user (deleted entries and entries in deleted collections excluded). */
function publicLogs(app, ownerId) {
  const filter = "deleted_at = '' && journal.deleted_at = '' && owner.is_public = true && owner.username != ''" + (ownerId ? " && owner = {:owner}" : "")
  return app.findRecordsByFilter("entries", filter, "-date_of_sighting,-created", 500000, 0, ownerId ? { owner: ownerId } : {})
}

const PERIODS = { today: 1, week: 7, month: 30, all: 0 }

function community(app, search) {
  const users = app.findRecordsByFilter("users", "is_public = true && username != ''", "username", 1000, 0)
  const byOwner = {}
  for (const user of users) byOwner[user.id] = { user, logs: [] }
  const all = []
  for (const entry of publicLogs(app)) {
    const owner = byOwner[entry.getString("owner")]
    if (!owner) continue
    const log = toLog(entry)
    owner.logs.push(log)
    all.push({ log, owner: owner.user })
  }

  const periods = {}
  const leaderboards = {}
  const breakdowns = {}
  for (const key of Object.keys(PERIODS)) {
    const scoped = all.filter((item) => inLastDays(item.log, PERIODS[key]))
    periods[key] = Object.assign(summary(scoped.map((item) => item.log)), { activeSpotters: new Set(scoped.map((item) => item.owner.id)).size })
    leaderboards[key] = Object.keys(byOwner).map((id) => {
      const { user, logs } = byOwner[id]
      const mine = logs.filter((log) => inLastDays(log, PERIODS[key]))
      return Object.assign({ username: user.getString("username"), displayName: displayNameOf(user), currentStreak: currentStreak(logs) }, summary(mine))
    }).filter((row) => row.logs > 0).sort((a, b) => b.logs - a.logs || b.uniqueBuses - a.uniqueBuses || a.username.localeCompare(b.username)).slice(0, 25)
    const logs = scoped.map((item) => item.log)
    breakdowns[key] = {
      topLines: countPoints(logs.map((log) => log.lineNumber), 8),
      topModels: countPoints(logs.map((log) => log.busModel || modelFromGarage(log.garageNumber)).filter((m) => m !== "Unknown"), 8),
      topBuses: countPoints(logs.map((log) => log.garageNumber), 8),
      sizes: countPoints(logs.map((log) => log.busSize || "Unknown")),
    }
  }

  const term = String(search || "").toLowerCase().trim()
  const items = Object.keys(byOwner).map((id) => {
    const { user, logs } = byOwner[id]
    return Object.assign({
      username: user.getString("username"), displayName: displayNameOf(user), bio: user.getString("bio"),
      totalLogs: logs.length, currentStreak: currentStreak(logs), lastActive: logs.length ? logs[0].dateOfSighting : "",
    }, { uniqueBuses: summary(logs).uniqueBuses, uniqueLines: summary(logs).uniqueLines })
  }).filter((p) => p.totalLogs > 0 && (!term || `${p.displayName} ${p.username} ${p.bio}`.toLowerCase().includes(term)))
    .sort((a, b) => (b.lastActive || "").localeCompare(a.lastActive || "") || b.totalLogs - a.totalLogs)

  const feed = all.slice(0, 60).map((item) => Object.assign({}, item.log, { username: item.owner.getString("username"), displayName: displayNameOf(item.owner) }))
  return { generatedAt: new Date().toISOString(), periods, leaderboards, breakdowns, daily: daily(all.map((item) => item.log), 30), feed, items }
}

/** Mirrors the app's Stats screen (buildInsightsSummary) for one public user. */
function profile(app, user) {
  const logs = publicLogs(app, user.id).map(toLog)
  const base = summary(logs)
  const dates = logs.map((log) => parseDate(log.dateOfSighting)).filter(Boolean).sort((a, b) => a - b)
  const weekdayCounts = countPoints(dates.map((date) => WEEKDAYS[(date.getUTCDay() + 6) % 7])).reduce((map, p) => { map[p.label] = p.value; return map }, {})
  const months = countPoints(dates.map((date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`)).sort((a, b) => a.label.localeCompare(b.label))
  const busiest = months.slice().sort((a, b) => b.value - a.value)[0]
  let longestGapDays = 0
  for (let i = 1; i < dates.length; i++) longestGapDays = Math.max(longestGapDays, Math.round((dates[i] - dates[i - 1]) / DAY))
  const topModels = countPoints(logs.map((log) => log.busModel || modelFromGarage(log.garageNumber)).filter((m) => m !== "Unknown"), 6)
  const topLines = countPoints(logs.map((log) => log.lineNumber), 6)
  const rangeOrder = ["7xx", "8xx", "9xx", "10xx", "11xx", "Other"]
  return {
    username: user.getString("username"), displayName: displayNameOf(user), bio: user.getString("bio"),
    totalLogs: base.logs, uniqueBuses: base.uniqueBuses, uniqueLines: base.uniqueLines,
    currentStreak: currentStreak(logs),
    repeatRatePercent: base.logs ? Math.floor(Math.max(0, base.logs - base.uniqueBuses) / base.logs * 100) : 0,
    singleBuses: logs.filter((log) => log.busSize.toLowerCase() === "single").length,
    doubleBuses: logs.filter((log) => log.busSize.toLowerCase() === "double").length,
    topLines, topModels,
    topBuses: countPoints(logs.map((log) => log.garageNumber), 6),
    garageRanges: countPoints(logs.map((log) => garageRange(log.garageNumber))).sort((a, b) => rangeOrder.indexOf(a.label) - rangeOrder.indexOf(b.label)),
    weekdayActivity: WEEKDAYS.map((label) => ({ label, value: weekdayCounts[label] || 0 })),
    monthlyActivity: months.slice(-12).map((p) => ({ label: MONTHS[Number(p.label.slice(5)) - 1], value: p.value })),
    daily: daily(logs, 30),
    busiestMonthLabel: busiest ? `${MONTHS[Number(busiest.label.slice(5)) - 1]} ${busiest.label.slice(0, 4)}` : "No data",
    busiestMonthCount: busiest ? busiest.value : 0,
    longestGapDays,
    firstLog: dates.length ? iso(dates[0]) : "",
    recentLogs: logs.slice(0, 25),
  }
}

module.exports = { community, profile }
