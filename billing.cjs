const crypto = require("node:crypto")

const NOT_OPEN = "Payment is not open yet. Nothing was charged."
const SIGN_IN = "Sign in before payment. Nothing was charged."
const PAUSE = "Payment is pausing new attempts. Try again later."
const UNREACHABLE = "Payment could not be reached. Nothing was charged."
const FAILED = "Payment could not be started. Nothing was charged."
const HOUR_LIMIT = 10
const attempts = new Map()

function secret() {
  const value = String(process.env.STRIPE_SECRET_KEY || "").trim()
  return /^sk_(test|live)_[A-Za-z0-9]{8,200}$/.test(value) ? value : ""
}

function price() {
  const value = String(process.env.STRIPE_PRICE_ID || "").trim()
  return /^price_[A-Za-z0-9]{8,80}$/.test(value) ? value : ""
}

function coupon() {
  const value = String(process.env.STRIPE_COUPON_ID || "").trim()
  return /^[A-Za-z0-9_-]{1,80}$/.test(value) ? value : ""
}

function webhookSecret() {
  const value = String(process.env.STRIPE_WEBHOOK_SECRET || "").trim()
  return /^whsec_[A-Za-z0-9]{8,200}$/.test(value) ? value : ""
}

function paymentsConfigured() {
  return Boolean(secret() && price())
}

function offer() {
  return coupon() ? "charter" : "professional"
}

function resetBillingLimits() {
  attempts.clear()
}

function currentHour(now = Date.now()) {
  return Math.floor(now / 3600000)
}

function clientIp(req) {
  const real = req.headers["x-real-ip"]
  if (typeof real === "string" && real.trim()) return real.trim().slice(0, 80)
  const forwarded = req.headers["x-forwarded-for"]
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim().slice(0, 80)
  return "local"
}

function allowAttempt(ip, now = Date.now()) {
  const hour = currentHour(now)
  if (attempts.size > 5000) attempts.clear()
  const row = attempts.get(ip)
  if (!row || row.hour !== hour) {
    attempts.set(ip, { hour, count: 1 })
    return true
  }
  if (row.count >= HOUR_LIMIT) return false
  row.count += 1
  return true
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return false
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(JSON.stringify(payload))
}

function siteOrigin(req) {
  const host = String(req.headers.host || "")
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return ""
  const proto = req.headers["x-forwarded-proto"] === "https" ? "https" : "http"
  return `${proto}://${host}`
}

function checkoutUrl(value) {
  try {
    const url = new URL(String(value || ""))
    return url.protocol === "https:" && url.hostname === "checkout.stripe.com" ? url.toString() : ""
  } catch {
    return ""
  }
}

async function stripe(path, { method = "GET", body } = {}) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret()}`,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: body ? new URLSearchParams(body).toString() : undefined,
    signal: AbortSignal.timeout(12000),
  })
  let payload = {}
  try {
    payload = await response.json()
  } catch {
    payload = {}
  }
  return { ok: response.ok, status: response.status, payload }
}

async function customerFor(email) {
  const query = new URLSearchParams({ email, limit: "1" })
  const result = await stripe(`/customers?${query}`)
  const row = result.ok && result.payload.data && result.payload.data[0]
  return row && /^cus_[A-Za-z0-9]+$/.test(row.id) ? row.id : ""
}

async function memberFor(email) {
  if (!paymentsConfigured()) return false
  const customer = await customerFor(email)
  if (!customer) return false
  const result = await stripe(`/subscriptions?customer=${encodeURIComponent(customer)}&status=active&limit=1`)
  return Boolean(result.ok && result.payload.data && result.payload.data.length)
}

async function handleBilling(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: "Payment is only available on this site." })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "Payment could not read that request." })
  }
  if (!body || body.action !== "checkout") return send(res, 400, { message: "Payment could not read that request." })
  if (!paymentsConfigured()) return send(res, 200, { connected: false, message: NOT_OPEN })
  if (!allowAttempt(clientIp(req))) return send(res, 429, { message: PAUSE })
  const origin = siteOrigin(req)
  if (!origin) return send(res, 400, { message: FAILED })
  let user
  try {
    user = await require("./account.cjs").currentUser(req, res)
  } catch {
    return send(res, 200, { connected: true, message: UNREACHABLE })
  }
  if (!user || !user.email) return send(res, 200, { connected: true, message: SIGN_IN })
  try {
    const customer = await customerFor(user.email)
    const fields = {
      mode: "subscription",
      "line_items[0][price]": price(),
      "line_items[0][quantity]": "1",
      success_url: `${origin}/membership?paid=1`,
      cancel_url: `${origin}/membership`,
      "metadata[email]": user.email,
      "subscription_data[metadata][email]": user.email,
    }
    if (customer) fields.customer = customer
    else fields.customer_email = user.email
    if (user.id) {
      fields.client_reference_id = user.id.slice(0, 200)
      fields["metadata[user_id]"] = user.id.slice(0, 200)
    }
    if (coupon()) fields["discounts[0][coupon]"] = coupon()
    const result = await stripe("/checkout/sessions", { method: "POST", body: fields })
    const url = checkoutUrl(result.payload && result.payload.url)
    if (!result.ok || !url) return send(res, 200, { connected: true, message: FAILED })
    return send(res, 200, { connected: true, url })
  } catch {
    return send(res, 200, { connected: true, message: UNREACHABLE })
  }
}

function signed(raw, header, key) {
  const parts = String(header || "").split(",")
  let timestamp = ""
  const signatures = []
  for (const part of parts) {
    const eq = part.indexOf("=")
    if (eq < 0) continue
    const name = part.slice(0, eq)
    const value = part.slice(eq + 1)
    if (name === "t") timestamp = value
    if (name === "v1" && value) signatures.push(value)
  }
  if (!/^\d{10}$/.test(timestamp) || !signatures.length) return false
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp))
  if (age > 300) return false
  const expected = crypto.createHmac("sha256", key).update(`${timestamp}.${raw}`).digest("hex")
  const left = Buffer.from(expected)
  return signatures.some((value) => {
    const right = Buffer.from(value)
    return left.length === right.length && crypto.timingSafeEqual(left, right)
  })
}

async function handleWebhook(req, res) {
  const key = webhookSecret()
  if (!key || !paymentsConfigured()) return send(res, 503, { message: "Payment confirmation is not connected yet." })
  const header = req.headers["stripe-signature"]
  if (!signed(req.bodyText || "", header, key)) return send(res, 400, { message: "Payment confirmation could not be read." })
  let event
  try {
    event = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "Payment confirmation could not be read." })
  }
  const object = event && event.data && event.data.object
  if (event.type === "checkout.session.completed" && object && object.mode === "subscription") {
    const customer = typeof object.customer === "string" ? object.customer : ""
    const paid = object.payment_status === "paid" || object.payment_status === "no_payment_required"
    const email = object.customer_details && object.customer_details.email || object.metadata && object.metadata.email || ""
    if (paid && /^cus_[A-Za-z0-9]+$/.test(customer)) {
      try {
        const result = await stripe(`/customers/${customer}`, {
          method: "POST",
          body: { "metadata[email]": String(email).slice(0, 120) },
        })
        if (!result.ok) return send(res, 500, { message: "Payment confirmation could not be saved." })
      } catch {
        return send(res, 500, { message: "Payment confirmation could not be saved." })
      }
    }
  }
  return send(res, 200, { received: true })
}

module.exports = {
  handleBilling,
  handleWebhook,
  paymentsConfigured,
  offer,
  memberFor,
  resetBillingLimits,
  NOT_OPEN,
  SIGN_IN,
  FAILED,
}
