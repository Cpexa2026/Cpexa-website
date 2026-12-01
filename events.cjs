const HOUSTON = "houston-workshop"
const cache = { at: 0, body: null }

function resetEventsCache() {
  cache.at = 0
  cache.body = null
}

function apiKey() {
  const value = String(process.env.TICKETTAILOR_API_KEY || "").trim()
  return /^sk_[A-Za-z0-9_]{8,160}$/.test(value) ? value : ""
}

function eventId() {
  const value = String(process.env.TICKETTAILOR_EVENT_ID || "").trim()
  return /^(ev_)?[0-9]{1,20}$/.test(value) ? value : ""
}

function accountId() {
  const value = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim()
  return /^[a-f0-9]{32}$/i.test(value) ? value : ""
}

function streamToken() {
  const value = String(process.env.CLOUDFLARE_STREAM_TOKEN || "").trim()
  return /^[A-Za-z0-9_-]{20,200}$/.test(value) ? value : ""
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

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(JSON.stringify(payload))
}

async function ticketState() {
  if (!apiKey() || !eventId()) return { tickets: false, checkoutUrl: "" }
  const response = await fetch(`https://api.tickettailor.com/v1/events/${encodeURIComponent(eventId())}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${apiKey()}:`).toString("base64")}` },
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) return { tickets: false, checkoutUrl: "" }
  const payload = await response.json().catch(() => ({}))
  const event = payload && payload.data && !Array.isArray(payload.data) ? payload.data : payload
  if (!event || event.status !== "published") return { tickets: false, checkoutUrl: "" }
  const url = checkoutUrl(event.checkout_url)
  return url ? { tickets: true, checkoutUrl: url } : { tickets: false, checkoutUrl: "" }
}

async function broadcastState() {
  if (!accountId() || !streamToken()) return "off"
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId()}/stream/live_inputs?per_page=20`, {
    headers: { Authorization: `Bearer ${streamToken()}` },
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) return "off"
  const payload = await response.json().catch(() => ({}))
  if (!payload || payload.success !== true || !Array.isArray(payload.result)) return "off"
  const live = payload.result.some((item) => item && item.status && item.status.current && item.status.current.state === "connected")
  return live ? "live" : "connected"
}

async function handleEvents(req, res) {
  const url = new URL(req.url, "https://cpexa.invalid")
  if (url.searchParams.get("event") !== HOUSTON) return send(res, 200, { tickets: false, checkoutUrl: "", broadcast: "off" })
  const now = Date.now()
  if (cache.body && now - cache.at < 60000) return send(res, 200, cache.body)
  let tickets = { tickets: false, checkoutUrl: "" }
  let broadcast = "off"
  try {
    tickets = await ticketState()
  } catch {
    tickets = { tickets: false, checkoutUrl: "" }
  }
  try {
    broadcast = await broadcastState()
  } catch {
    broadcast = "off"
  }
  const body = { tickets: tickets.tickets, checkoutUrl: tickets.checkoutUrl, broadcast }
  cache.at = now
  cache.body = body
  return send(res, 200, body)
}

module.exports = {
  handleEvents,
  resetEventsCache,
}
