const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const { Readable } = require("node:stream")

delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.STRIPE_SECRET_KEY
delete process.env.STRIPE_PRICE_ID
delete process.env.STRIPE_COUPON_ID
delete process.env.STRIPE_WEBHOOK_SECRET

const billing = require("./billing.cjs")
const handler = require("./server.cjs")

const KEY = "abcdefghijklmnopqrstuvwxyz012345"
const SECRET = "sk_test_1234567890abcd"
const PRICE = "price_1234567890"
const COUPON = "charter-first-year"
const WEBHOOK = "whsec_testsecretvalue"

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = raw.method || "POST"
  req.url = raw.url || "/api/billing"
  req.headers = raw.headers || {}
  let body = ""
  const headers = {}
  const res = {
    statusCode: 0,
    writableEnded: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value
    },
    end(chunk) {
      body += chunk || ""
      this.writableEnded = true
    },
  }
  return new Promise((resolve, reject) => {
    Promise.resolve(handler(req, res))
      .then(() => resolve({
        status: res.statusCode,
        headers,
        body: body ? JSON.parse(body) : null,
        raw: body,
      }))
      .catch(reject)
  })
}

function headers(extra = {}) {
  return {
    host: "127.0.0.1:3921",
    origin: "http://127.0.0.1:3921",
    "x-forwarded-proto": "http",
    "x-real-ip": "198.51.100.60",
    ...extra,
  }
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload
    },
  }
}

function sessionCookie() {
  const value = Buffer.from(JSON.stringify({ access: "live-access", refresh: "live-refresh" })).toString("base64url")
  return `cpexa_auth=${value}`
}

async function main() {
  billing.resetBillingLimits()
  const originalFetch = global.fetch
  global.fetch = async () => {
    throw new Error("unexpected billing request")
  }

  const closed = await call({
    headers: headers(),
    body: JSON.stringify({ action: "checkout" }),
  })
  assert.equal(closed.status, 200)
  assert.equal(closed.body.message, billing.NOT_OPEN)
  assert.equal(closed.body.url, undefined)

  const foreign = await call({
    headers: headers({ origin: "https://evil.example" }),
    body: JSON.stringify({ action: "checkout" }),
  })
  assert.equal(foreign.status, 403)

  const wrong = await call({ method: "GET", url: "/api/billing", headers: headers() })
  assert.equal(wrong.status, 405)

  process.env.SUPABASE_URL = "https://abcdefghijklmnop.supabase.co"
  process.env.SUPABASE_ANON_KEY = KEY
  process.env.STRIPE_SECRET_KEY = SECRET
  process.env.STRIPE_PRICE_ID = PRICE
  process.env.STRIPE_COUPON_ID = COUPON
  assert.equal(billing.paymentsConfigured(), true)
  assert.equal(billing.offer(), "charter")

  global.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return jsonResponse(401, {})
    throw new Error("unexpected billing request")
  }
  const signedOut = await call({
    headers: headers({ "x-real-ip": "198.51.100.61" }),
    body: JSON.stringify({ action: "checkout" }),
  })
  assert.equal(signedOut.body.message, billing.SIGN_IN)

  const calls = []
  global.fetch = async (url, opts = {}) => {
    const target = String(url)
    calls.push({ url: target, body: opts.body, method: opts.method || "GET" })
    if (target.includes("/auth/v1/user")) return jsonResponse(200, { email: "member@example.com", id: "user-1" })
    if (target.includes("/v1/customers?")) return jsonResponse(200, { data: [] })
    if (target.includes("/v1/subscriptions/search")) return jsonResponse(200, { data: [] })
    if (target.includes("/v1/prices")) return jsonResponse(200, { data: [{ id: "price_charter240", unit_amount: 24000, active: true }] })
    if (target.endsWith("/v1/customers")) return jsonResponse(200, { id: "cus_new" })
    if (target.endsWith("/v1/checkout/sessions")) {
      return jsonResponse(200, { url: "https://checkout.stripe.com/c/pay/cs_test_a" })
    }
    throw new Error(`unexpected ${target}`)
  }
  calls.length = 0
  const opened = await call({
    headers: headers({ cookie: sessionCookie(), "x-real-ip": "198.51.100.62" }),
    body: JSON.stringify({ action: "checkout", price: "price_evil" }),
  })
  assert.equal(opened.status, 200)
  assert.equal(opened.body.url, "https://checkout.stripe.com/c/pay/cs_test_a")
  const sent = calls.find((row) => row.url.endsWith("/v1/checkout/sessions"))
  assert.match(sent.body, /line_items%5B0%5D%5Bprice%5D=price_charter240/)
  assert.doesNotMatch(sent.body, /discounts%5B0%5D/)
  assert.match(sent.body, /metadata%5Brate%5D=charter/)
  assert.doesNotMatch(sent.body, /price_evil/)
  assert.match(sent.body, /customer=cus_new/)
  assert.doesNotMatch(sent.body, /customer_email/)
  assert.match(sent.body, /success_url=http%3A%2F%2F127.0.0.1%3A3921%2Fmembership%3Fpaid%3D1%26session_id%3D%7BCHECKOUT_SESSION_ID%7D/)

  global.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return jsonResponse(200, { email: "member@example.com", id: "user-1" })
    if (String(url).includes("/v1/customers?")) return jsonResponse(200, { data: [] })
    return jsonResponse(200, { url: "https://evil.example/pay" })
  }
  const rejected = await call({
    headers: headers({ cookie: sessionCookie(), "x-real-ip": "198.51.100.63" }),
    body: JSON.stringify({ action: "checkout" }),
  })
  assert.equal(rejected.body.message, billing.FAILED)
  assert.equal(rejected.body.url, undefined)

  global.fetch = async (url) => {
    if (String(url).includes("/v1/customers?")) return jsonResponse(200, { data: [{ id: "cus_123" }] })
    if (String(url).includes("/v1/subscriptions?")) return jsonResponse(200, { data: [{ id: "sub_123", status: "active" }] })
    throw new Error("unexpected membership request")
  }
  assert.equal(await billing.memberFor("member@example.com"), true)
  global.fetch = async (url) => {
    if (String(url).includes("/v1/customers?")) return jsonResponse(200, { data: [{ id: "cus_123" }] })
    return jsonResponse(200, { data: [] })
  }
  assert.equal(await billing.memberFor("member@example.com"), false)
  global.fetch = async (url) => {
    if (String(url).includes("/v1/customers?")) return jsonResponse(200, { data: [{ id: "cus_trial" }] })
    if (String(url).includes("/v1/subscriptions?")) return jsonResponse(200, { data: [{ id: "sub_trial", status: "trialing" }] })
    throw new Error(`unexpected membership request ${url}`)
  }
  assert.equal(await billing.memberFor("member@example.com"), true)
  global.fetch = async (url) => {
    const target = String(url)
    if (target.includes("/v1/customers?")) return jsonResponse(200, { data: [] })
    if (target.includes("/v1/subscriptions/search")) return jsonResponse(200, { data: [{ id: "sub_meta", status: "active" }] })
    throw new Error(`unexpected membership request ${target}`)
  }
  assert.equal(await billing.memberFor("member@example.com"), true)
  const recent = Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60
  global.fetch = async (url) => {
    const target = String(url)
    if (target.includes("/v1/customers?")) return jsonResponse(200, { data: [{ id: "cus_grace" }] })
    if (target.includes("/v1/subscriptions?")) {
      return jsonResponse(200, { data: [{ id: "sub_grace", status: "past_due", latest_invoice: { created: recent, status_transitions: { finalized_at: recent } } }] })
    }
    throw new Error(`unexpected membership request ${target}`)
  }
  assert.equal(await billing.memberFor("member@example.com"), true)
  const expired = Math.floor(Date.now() / 1000) - 40 * 24 * 60 * 60
  global.fetch = async (url) => {
    const target = String(url)
    if (target.includes("/v1/customers?")) return jsonResponse(200, { data: [{ id: "cus_lapsed" }] })
    if (target.includes("/v1/subscriptions?")) return jsonResponse(200, { data: [{ id: "sub_old", status: "past_due", latest_invoice: { created: expired } }] })
    throw new Error(`unexpected membership request ${target}`)
  }
  assert.equal(await billing.memberFor("member@example.com"), false)
  const confirmCalls = []
  global.fetch = async (url, opts = {}) => {
    const target = String(url)
    confirmCalls.push({ url: target, body: opts.body })
    if (target.includes("/auth/v1/user")) return jsonResponse(200, { email: "member@example.com", id: "user-1" })
    if (target.endsWith("/v1/checkout/sessions/cs_test_paid")) {
      return jsonResponse(200, {
        mode: "subscription",
        payment_status: "paid",
        customer: "cus_paid",
        subscription: "sub_paid",
        metadata: { email: "member@example.com" },
        client_reference_id: "user-1",
      })
    }
    if (target.endsWith("/v1/checkout/sessions/cs_test_other")) {
      return jsonResponse(200, {
        mode: "subscription",
        payment_status: "paid",
        customer: "cus_other",
        subscription: "sub_other",
        metadata: { email: "other@example.com" },
        client_reference_id: "other-user",
      })
    }
    if (target.endsWith("/v1/subscriptions/sub_paid")) return jsonResponse(200, { id: "sub_paid", status: "trialing" })
    if (target.endsWith("/v1/customers/cus_paid")) return jsonResponse(200, { id: "cus_paid" })
    throw new Error(`unexpected confirm request ${target}`)
  }
  const confirmedAccess = await call({
    headers: headers({ cookie: sessionCookie(), "x-real-ip": "198.51.100.80" }),
    body: JSON.stringify({ action: "confirm", sessionId: "cs_test_paid" }),
  })
  assert.equal(confirmedAccess.status, 200)
  assert.equal(confirmedAccess.body.member, true)
  assert.match(confirmCalls.find((row) => row.url.endsWith("/v1/customers/cus_paid")).body, /email=member%40example.com/)
  const foreignAccess = await call({
    headers: headers({ cookie: sessionCookie(), "x-real-ip": "198.51.100.81" }),
    body: JSON.stringify({ action: "confirm", sessionId: "cs_test_other" }),
  })
  assert.equal(foreignAccess.body.member, false)

  const raw = JSON.stringify({
    id: "evt_1",
    type: "checkout.session.completed",
    data: {
      object: {
        customer: "cus_123",
        mode: "subscription",
        payment_status: "paid",
        metadata: { email: "member@example.com" },
        customer_details: { email: "member@example.com" },
      },
    },
  })
  const unsigned = await call({
    url: "/api/stripe-webhook",
    headers: headers({ "stripe-signature": "t=1700000000,v1=abcd" }),
    body: raw,
  })
  assert.equal(unsigned.status, 503)

  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK
  const stale = await call({
    url: "/api/stripe-webhook",
    headers: headers({ "stripe-signature": "t=1700000000,v1=abcd" }),
    body: raw,
  })
  assert.equal(stale.status, 400)

  const timestamp = Math.floor(Date.now() / 1000)
  const signature = crypto.createHmac("sha256", WEBHOOK).update(`${timestamp}.${raw}`).digest("hex")
  const updates = []
  global.fetch = async (url, opts = {}) => {
    updates.push({ url: String(url), body: opts.body })
    return jsonResponse(200, { id: "cus_123" })
  }
  const confirmed = await call({
    url: "/api/stripe-webhook",
    headers: headers({ "stripe-signature": `t=${timestamp},v1=${signature}` }),
    body: raw,
  })
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.body.received, true)
  assert.match(updates[0].url, /\/v1\/customers\/cus_123$/)
  assert.match(updates[0].body, /metadata%5Bemail%5D=member%40example.com/)
  assert.match(updates[0].body, /email=member%40example.com/)

  billing.resetBillingLimits()
  global.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return jsonResponse(200, { email: "member@example.com", id: "user-1" })
    if (String(url).includes("/v1/customers?")) return jsonResponse(200, { data: [] })
    return jsonResponse(200, { url: "https://checkout.stripe.com/c/pay/cs_test_b" })
  }
  for (let n = 0; n < 10; n += 1) {
    const attempt = await call({
      headers: headers({ cookie: sessionCookie(), "x-real-ip": "198.51.100.70" }),
      body: JSON.stringify({ action: "checkout" }),
    })
    assert.equal(attempt.status, 200)
  }
  const paused = await call({
    headers: headers({ cookie: sessionCookie(), "x-real-ip": "198.51.100.70" }),
    body: JSON.stringify({ action: "checkout" }),
  })
  assert.equal(paused.status, 429)

  global.fetch = originalFetch
  delete process.env.STRIPE_COUPON_ID
  assert.equal(billing.offer(), "charter")
  const rates = require("./rates.cjs")
  assert.equal(rates.charterOpen(new Date("2027-12-31T18:00:00Z")), true)
  assert.equal(rates.charterOpen(new Date("2028-01-01T06:00:00Z")), false)
  assert.equal(rates.enrollmentQuote({ now: new Date("2028-01-02T18:00:00Z"), lapsed: false }).firstCents, 39900)
  assert.equal(rates.enrollmentQuote({ now: new Date("2026-12-14T18:00:00Z"), lapsed: true }).firstCents, 39900)
  assert.equal(rates.enrollmentQuote({ now: new Date("2026-12-14T18:00:00Z"), lapsed: false }).renewalCents, 29900)

  const built = spawnSync(process.execPath, ["build.cjs"], {
    cwd: __dirname,
    env: {
      ...process.env,
      STRIPE_SECRET_KEY: SECRET,
      STRIPE_PRICE_ID: PRICE,
      STRIPE_COUPON_ID: COUPON,
      STRIPE_WEBHOOK_SECRET: WEBHOOK,
      OPENAI_API_KEY: "",
    },
    encoding: "utf8",
  })
  assert.equal(built.status, 0, built.stderr)
  const config = JSON.parse(fs.readFileSync(".vercel/output/functions/site.func/.vc-config.json", "utf8"))
  assert.equal(config.environment.STRIPE_SECRET_KEY, SECRET)
  assert.equal(config.environment.STRIPE_PRICE_ID, PRICE)
  assert.equal(config.environment.STRIPE_COUPON_ID, COUPON)
  assert.equal(config.environment.STRIPE_WEBHOOK_SECRET, WEBHOOK)
  fs.rmSync(".vercel", { recursive: true, force: true })

  console.log("billing tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
