const crypto = require("node:crypto")
const rates = require("./rates.cjs")

const NOT_OPEN = "Payment is not open yet. Nothing was charged."
const SIGN_IN = "Sign in before payment. Nothing was charged."
const PAUSE = "Payment is pausing new attempts. Try again later."
const UNREACHABLE = "Payment could not be reached. Nothing was charged."
const FAILED = "Payment could not be started. Nothing was charged."
const ALREADY = "This account already has membership. Nothing new was charged."
const GRACE_OPEN = "Your renewal payment is in the 30-day grace period. Update the payment method to keep membership. Nothing new was charged."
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

function offer(now = new Date()) {
  return rates.charterOpen(now) ? "charter" : "standard"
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

function plainEmail(value) {
  const email = String(value || "").trim().toLowerCase()
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) ? email : ""
}

function openMembership(status) {
  return status === "active" || status === "trialing"
}

function entitled(subscription, now = Date.now()) {
  return openMembership(subscription && subscription.status) || rates.inGrace(subscription, now)
}

function lapsedStatus(subscription, now = Date.now()) {
  if (!subscription) return false
  if (subscription.status === "canceled" || subscription.status === "unpaid") return true
  if (subscription.status !== "past_due" || !rates.graceStart(subscription)) return false
  return !rates.inGrace(subscription, now)
}

async function customersFor(email) {
  const query = new URLSearchParams({ email, limit: "10" })
  const result = await stripe(`/customers?${query}`)
  const rows = result.ok && Array.isArray(result.payload.data) ? result.payload.data : []
  return rows.map((row) => row.id).filter((id) => /^cus_[A-Za-z0-9]+$/.test(id))
}

async function customerFor(email) {
  const found = await customersFor(email)
  return found[0] || ""
}

async function subscriptionsFor(customer) {
  const query = new URLSearchParams({ customer, status: "all", limit: "10" })
  query.append("expand[]", "data.latest_invoice")
  const result = await stripe(`/subscriptions?${query}`)
  if (!result.ok) throw new Error("subscriptions")
  return Array.isArray(result.payload.data) ? result.payload.data : []
}

async function subscriptionsByMetadata(email) {
  const query = `metadata['email']:'${email}'`
  const result = await stripe(`/subscriptions/search?${new URLSearchParams({ query, limit: "10" })}`)
  if (!result.ok) return []
  return Array.isArray(result.payload.data) ? result.payload.data : []
}

async function standingFor(email, now = Date.now()) {
  if (!paymentsConfigured()) return { member: false, grace: false, lapsed: false, closeIds: [] }
  const normalized = plainEmail(email)
  if (!normalized) return { member: false, grace: false, lapsed: false, closeIds: [] }
  const customers = await customersFor(normalized)
  const rows = []
  for (const customer of customers) rows.push(...await subscriptionsFor(customer))
  if (!rows.length) rows.push(...await subscriptionsByMetadata(normalized))
  let lapsed = false
  const closeIds = []
  for (const row of rows) {
    if (entitled(row, now)) return { member: true, grace: rates.inGrace(row, now), lapsed: false, closeIds: [] }
    if (lapsedStatus(row, now)) {
      lapsed = true
      if (row.status === "past_due" && /^sub_[A-Za-z0-9]+$/.test(row.id)) closeIds.push(row.id)
    }
  }
  return { member: false, grace: false, lapsed, closeIds }
}

async function memberFor(email) {
  return (await standingFor(email)).member
}

async function ensurePrice(lookupKey, unitAmount, productName) {
  const query = new URLSearchParams({ limit: "1" })
  query.append("lookup_keys[]", lookupKey)
  const found = await stripe(`/prices?${query}`)
  const row = found.ok && Array.isArray(found.payload.data) ? found.payload.data[0] : null
  if (row && row.unit_amount === unitAmount && row.active !== false && /^price_[A-Za-z0-9]+$/.test(row.id)) return row.id
  const created = await stripe("/prices", {
    method: "POST",
    body: {
      currency: "usd",
      unit_amount: String(unitAmount),
      "recurring[interval]": "year",
      lookup_key: lookupKey,
      transfer_lookup_key: "true",
      "product_data[name]": productName,
    },
  })
  const id = created.payload && created.payload.id
  return created.ok && /^price_[A-Za-z0-9]+$/.test(id) ? id : ""
}

async function scheduleRenewal(subscriptionId) {
  if (!/^sub_[A-Za-z0-9]+$/.test(String(subscriptionId || ""))) return false
  const current = await stripe(`/subscriptions/${subscriptionId}`)
  if (!current.ok || !current.payload) return false
  if (current.payload.schedule) return true
  const item = current.payload.items && current.payload.items.data && current.payload.items.data[0]
  const currentPrice = item && (typeof item.price === "string" ? item.price : item.price && item.price.id)
  const periodEnd = Number(current.payload.current_period_end)
  if (!/^price_[A-Za-z0-9]+$/.test(String(currentPrice || "")) || !periodEnd) return false
  const renewalPrice = await ensurePrice("cpexa-renewal-299", rates.AMOUNTS.renewal, "CPEXA Membership renewal")
  if (!renewalPrice || renewalPrice === currentPrice) return Boolean(renewalPrice)
  const created = await stripe("/subscription_schedules", { method: "POST", body: { from_subscription: subscriptionId } })
  const phase = created.ok && created.payload && Array.isArray(created.payload.phases) ? created.payload.phases[0] : null
  const phasePrice = phase && phase.items && phase.items[0] && (typeof phase.items[0].price === "string" ? phase.items[0].price : phase.items[0].price && phase.items[0].price.id)
  if (!created.ok || !phase || !phase.start_date || !/^price_[A-Za-z0-9]+$/.test(String(phasePrice || ""))) return false
  const updated = await stripe(`/subscription_schedules/${created.payload.id}`, {
    method: "POST",
    body: {
      end_behavior: "release",
      "phases[0][items][0][price]": phasePrice,
      "phases[0][items][0][quantity]": "1",
      "phases[0][start_date]": String(phase.start_date),
      "phases[0][end_date]": String(periodEnd),
      "phases[1][items][0][price]": renewalPrice,
      "phases[1][items][0][quantity]": "1",
    },
  })
  return updated.ok
}

function sessionIdOf(value) {
  const id = String(value || "")
  return /^cs_(test|live)_[A-Za-z0-9]+$/.test(id) ? id : ""
}

async function confirmCheckout(user, sessionId) {
  const id = sessionIdOf(sessionId)
  const email = plainEmail(user && user.email)
  if (!id || !email) return false
  const result = await stripe(`/checkout/sessions/${id}`)
  const session = result.payload
  if (!result.ok || !session || session.mode !== "subscription") return false
  const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required"
  const sessionEmail = plainEmail(session.metadata && session.metadata.email)
  const reference = String(session.client_reference_id || "")
  const owns = sessionEmail === email || (reference && user.id && reference === user.id)
  if (!paid || !owns) return false
  const customer = typeof session.customer === "string" ? session.customer : ""
  const subscription = typeof session.subscription === "string" ? session.subscription : ""
  if (!/^cus_[A-Za-z0-9]+$/.test(customer) || !/^sub_[A-Za-z0-9]+$/.test(subscription)) return false
  const current = await stripe(`/subscriptions/${subscription}`)
  if (!current.ok || !entitled(current.payload)) return false
  const saved = await stripe(`/customers/${customer}`, {
    method: "POST",
    body: { email, "metadata[email]": email },
  })
  if (!saved.ok) return false
  try {
    await scheduleRenewal(subscription)
  } catch {
    /* The payment is already recorded. The renewal schedule can be repaired. */
  }
  return true
}

async function handleBilling(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: "Payment is only available on this site." })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "Payment could not read that request." })
  }
  if (!body || (body.action !== "checkout" && body.action !== "confirm" && body.action !== "portal")) return send(res, 400, { message: "Payment could not read that request." })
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
  if (body.action === "portal") {
    try {
      const customer = await customerFor(user.email)
      if (!customer) return send(res, 200, { connected: true, message: "Payment is confirmed before the billing page opens." })
      const result = await stripe("/billing_portal/sessions", { method: "POST", body: { customer, return_url: `${origin}/members/account` } })
      const portal = result.payload && result.payload.url
      if (!result.ok || !/^https:\/\/billing\.stripe\.com\//.test(String(portal || ""))) return send(res, 200, { connected: true, message: FAILED })
      return send(res, 200, { connected: true, url: portal })
    } catch {
      return send(res, 200, { connected: true, message: UNREACHABLE })
    }
  }
  if (body.action === "confirm") {
    try {
      const member = await confirmCheckout(user, body.sessionId)
      return send(res, 200, { connected: true, member })
    } catch {
      return send(res, 200, { connected: true, member: false })
    }
  }
  try {
    const standing = await standingFor(user.email)
    if (standing.member) return send(res, 200, { connected: true, member: true, grace: standing.grace, message: standing.grace ? GRACE_OPEN : ALREADY })
    for (const id of standing.closeIds) {
      const closed = await stripe(`/subscriptions/${id}`, { method: "DELETE" })
      if (!closed.ok) return send(res, 200, { connected: true, message: FAILED })
    }
    let customer = await customerFor(user.email)
    if (!customer) {
      const created = await stripe("/customers", {
        method: "POST",
        body: { email: user.email, "metadata[email]": user.email },
      })
      const id = created.payload && created.payload.id
      if (created.ok && /^cus_[A-Za-z0-9]+$/.test(id)) customer = id
    }
    const quote = rates.enrollmentQuote({ lapsed: standing.lapsed })
    const charge = await ensurePrice(quote.lookupKey, quote.firstCents, quote.productName)
    if (!charge) return send(res, 200, { connected: true, message: FAILED })
    const fields = {
      mode: "subscription",
      "line_items[0][price]": charge,
      "line_items[0][quantity]": "1",
      success_url: `${origin}/membership?paid=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/membership`,
      "metadata[email]": user.email,
      "metadata[rate]": quote.kind,
      "metadata[renewal_cents]": String(quote.renewalCents),
      "subscription_data[metadata][email]": user.email,
      "subscription_data[metadata][rate]": quote.kind,
      "custom_text[submit][message]": rates.publicPricing().renewalSentence,
    }
    if (customer) fields.customer = customer
    else fields.customer_email = user.email
    if (user.id) {
      fields.client_reference_id = user.id.slice(0, 200)
      fields["metadata[user_id]"] = user.id.slice(0, 200)
    }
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
    const email = plainEmail(object.metadata && object.metadata.email || object.customer_details && object.customer_details.email || "")
    if (paid && email && /^cus_[A-Za-z0-9]+$/.test(customer)) {
      try {
        const result = await stripe(`/customers/${customer}`, {
          method: "POST",
          body: { email, "metadata[email]": email },
        })
        if (!result.ok) return send(res, 500, { message: "Payment confirmation could not be saved." })
        const subscription = typeof object.subscription === "string" ? object.subscription : ""
        if (subscription) await scheduleRenewal(subscription)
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
  standingFor,
  pricing: rates.publicPricing,
  justification: rates.justification,
  resetBillingLimits,
  NOT_OPEN,
  SIGN_IN,
  FAILED,
}
