const cache = { at: 0, body: null }
const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]

function resetEventsCache() {
  cache.at = 0
  cache.body = null
}

function apiKey() {
  const value = String(process.env.TICKETTAILOR_API_KEY || "").trim()
  if (!value) return ""
  return /^sk_[A-Za-z0-9_+/=-]{8,240}$/.test(value) ? value : ""
}

function keyState() {
  const value = String(process.env.TICKETTAILOR_API_KEY || "").trim()
  if (!value) return "missing"
  return apiKey() ? "ready" : "rejected"
}

function accountId() {
  const value = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim()
  return /^[a-f0-9]{32}$/i.test(value) ? value : ""
}

function streamToken() {
  const value = String(process.env.CLOUDFLARE_STREAM_TOKEN || "").trim()
  return /^[A-Za-z0-9_-]{20,400}$/.test(value) ? value : ""
}

function streamGate() {
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim()
  const token = String(process.env.CLOUDFLARE_STREAM_TOKEN || "").trim()
  if (!account && !token) return "missing"
  return accountId() && streamToken() ? "ready" : "rejected"
}

function checkoutUrl(value) {
  try {
    const url = new URL(String(value || ""))
    if (url.protocol !== "https:") return ""
    const host = url.hostname.toLowerCase()
    if (host !== "tickettailor.com" && !host.endsWith(".tickettailor.com")) return ""
    return url.toString()
  } catch {
    return ""
  }
}

function publicId(value) {
  const id = String(value || "").trim()
  return /^(ev_)?[0-9]{1,20}$/.test(id) ? id : ""
}

function eventName(value) {
  return String(value || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140)
}

function startDate(event) {
  const start = event && event.start
  const raw = (start && start.date) || (event && event.start_date) || (event && event.date) || ""
  const value = String(raw).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""
}

function dateLabel(value) {
  if (!value) return ""
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)))
}

function chicagoToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
}

function nextLink(payload) {
  try {
    const url = new URL(String(payload && payload.links && payload.links.next || ""))
    if (url.protocol !== "https:" || url.hostname !== "api.tickettailor.com") return ""
    if (!url.pathname.startsWith("/v1/events")) return ""
    return url.toString()
  } catch {
    return ""
  }
}

function eventFormat(event) {
  return event && event.online_event === true ? "online" : "in-person"
}

function publishedEvent(event, today) {
  if (!event || String(event.status || "").toLowerCase() !== "published") return null
  const id = publicId(event.id)
  const name = eventName(event.name || event.title)
  if (!id || !name) return null
  const date = startDate(event)
  const format = eventFormat(event)
  const month = date ? months[Number(date.slice(5, 7)) - 1] : "DATE"
  const day = date ? String(Number(date.slice(8, 10))) : "TBD"
  const item = { id, name, date, label: dateLabel(date), month, day, format }
  if (date && date < today) return format === "online" ? { kind: "recording", item } : null
  return { kind: "upcoming", item: { ...item, checkoutUrl: checkoutUrl(event.checkout_url) } }
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(JSON.stringify(payload))
}

async function ticketEvents() {
  if (!apiKey()) return { events: [], recordings: [] }
  const today = chicagoToday()
  const upcoming = []
  const recordings = []
  let next = "https://api.tickettailor.com/v1/events?limit=100"
  for (let page = 0; page < 5 && next; page += 1) {
    const response = await fetch(next, {
      headers: { Authorization: `Basic ${Buffer.from(`${apiKey()}:`).toString("base64")}` },
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) throw new Error("ticket tailor")
    const payload = await response.json().catch(() => ({}))
    const rows = Array.isArray(payload.data) ? payload.data : Array.isArray(payload) ? payload : []
    for (const row of rows) {
      const entry = publishedEvent(row, today)
      if (!entry) continue
      if (entry.kind === "recording") recordings.push(entry.item)
      else upcoming.push(entry.item)
    }
    next = nextLink(payload)
  }
  const byDate = (a, b) => {
    if (a.date && b.date && a.date !== b.date) return a.date < b.date ? -1 : 1
    if (a.date !== b.date) return a.date ? -1 : 1
    return a.name.localeCompare(b.name)
  }
  upcoming.sort(byDate)
  recordings.sort((a, b) => byDate(b, a))
  return { events: upcoming.slice(0, 24), recordings: recordings.slice(0, 24) }
}

function liveInputs(payload) {
  if (!payload || payload.success !== true) return null
  if (Array.isArray(payload.result)) return payload.result
  if (payload.result && Array.isArray(payload.result.liveInputs)) return payload.result.liveInputs
  return null
}

async function broadcastState() {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId()}/stream/live_inputs?per_page=20`, {
    headers: { Authorization: `Bearer ${streamToken()}` },
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new Error("cloudflare")
  const rows = liveInputs(await response.json().catch(() => null))
  if (!rows) throw new Error("cloudflare")
  const live = rows.some((item) => item && item.status && item.status.current && item.status.current.state === "connected")
  return live ? "live" : "connected"
}

async function loadCatalog() {
  const now = Date.now()
  if (cache.body && now - cache.at < 60000) return cache.body
  let events = []
  let recordings = []
  let broadcast = "off"
  let boxOffice = keyState()
  let stream = streamGate()
  let cacheable = true
  if (boxOffice === "ready") {
    try {
      const listed = await ticketEvents()
      events = listed.events
      recordings = listed.recordings
    } catch {
      events = []
      recordings = []
      boxOffice = "unreachable"
      cacheable = false
    }
  }
  if (stream === "ready") {
    try {
      broadcast = await broadcastState()
    } catch {
      broadcast = "off"
      stream = "unreachable"
      cacheable = false
    }
  }
  const body = { events, recordings, broadcast, boxOffice, stream }
  if (cacheable) {
    cache.at = now
    cache.body = body
  }
  return body
}

async function handleEvents(req, res) {
  return send(res, 200, await loadCatalog())
}

module.exports = { handleEvents, loadCatalog, resetEventsCache }
