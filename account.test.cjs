const assert = require("node:assert/strict")
const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const { Readable } = require("node:stream")

delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.STRIPE_SECRET_KEY
delete process.env.STRIPE_PRICE_ID
delete process.env.STRIPE_COUPON_ID
delete process.env.STRIPE_WEBHOOK_SECRET

const account = require("./account.cjs")
const handler = require("./server.cjs")

const REF = "https://abcdefghijklmnop.supabase.co"
const KEY = "abcdefghijklmnopqrstuvwxyz012345"

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = raw.method || "POST"
  req.url = raw.url || "/api/account"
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

function post(action, extra = {}, headers = {}) {
  return call({
    headers: {
      host: "127.0.0.1:3921",
      origin: "http://127.0.0.1:3921",
      "x-real-ip": "198.51.100.20",
      ...headers,
    },
    body: JSON.stringify({ action, ...extra }),
  })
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

function cookieValue(header) {
  const match = String(header || "").match(/^cpexa_auth=([^;]+)/)
  if (!match) return null
  return JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"))
}

async function main() {
  account.resetAccountLimits()
  const originalFetch = global.fetch
  const calls = []
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : undefined, headers: opts.headers })
    throw new Error("unexpected account request")
  }

  const wrongMethod = await call({ method: "GET", url: "/api/account", headers: { host: "127.0.0.1:3921" } })
  assert.equal(wrongMethod.status, 405)

  const foreign = await post("signup", { email: "member@example.com", password: "long-enough", name: "Member Example" }, { origin: "https://evil.example" })
  assert.equal(foreign.status, 403)

  const badJson = await call({
    headers: { host: "127.0.0.1:3921", origin: "http://127.0.0.1:3921" },
    body: "{",
  })
  assert.equal(badJson.status, 400)

  const unknown = await post("delete")
  assert.equal(unknown.status, 400)

  const idle = await post("signup", { name: "Member Example", email: "member@example.com", password: "long-enough" })
  assert.equal(idle.status, 200)
  assert.equal(idle.body.connected, false)
  assert.equal(idle.body.message, account.NOT_SAVED)
  assert.equal(idle.headers["set-cookie"], undefined)
  assert.equal(calls.length, 0)

  const idleSignin = await post("login", { email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.21" })
  assert.equal(idleSignin.body.message, account.NOT_SAVED)

  const idleRecovery = await post("recovery", { email: "member@example.com" }, { "x-real-ip": "198.51.100.22" })
  assert.equal(idleRecovery.body.message, account.NOT_SENT)

  const idleRecover = await post("recover", { email: "member@example.com" }, { "x-real-ip": "198.51.100.45" })
  assert.equal(idleRecover.body.message, account.NOT_SENT)

  const badEmail = await post("signup", { email: "not-an-email", password: "long-enough", name: "Member Example" }, { "x-real-ip": "198.51.100.23" })
  assert.equal(badEmail.status, 400)

  const sessionIdle = await post("session", {}, { "x-real-ip": "198.51.100.24" })
  assert.deepEqual(sessionIdle.body, { connected: false, signedIn: false, email: "", payments: false, member: false, offer: "", staff: false, staffGate: "missing" })

  const signedOut = await post("signout", {}, { "x-real-ip": "198.51.100.25" })
  assert.equal(signedOut.body.message, account.SIGNED_OUT)
  assert.match(signedOut.headers["set-cookie"], /cpexa_auth=; HttpOnly; SameSite=Lax; Path=\/; Max-Age=0/)

  process.env.SUPABASE_URL = "https://evil.example/supabase.co"
  process.env.SUPABASE_ANON_KEY = KEY
  assert.equal(account.configured(), false)
  const rejectedHost = await post("signup", { name: "Member Example", email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.26" })
  assert.equal(rejectedHost.body.message, account.NOT_SAVED)
  assert.equal(calls.length, 0)

  process.env.SUPABASE_URL = REF
  process.env.SUPABASE_ANON_KEY = "short"
  assert.equal(account.configured(), false)
  delete process.env.SUPABASE_ANON_KEY

  process.env.SUPABASE_URL = REF
  process.env.SUPABASE_ANON_KEY = KEY
  assert.equal(account.configured(), true)

  const shortPassword = await post("signup", { name: "Member Example", email: "member@example.com", password: "short" }, { "x-real-ip": "198.51.100.27" })
  assert.equal(shortPassword.status, 400)
  assert.equal(calls.length, 0)

  const missingName = await post("signup", { name: "   ", email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.28" })
  assert.equal(missingName.status, 400)

  global.fetch = async (url, opts = {}) => {
    const entry = { url: String(url), method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : undefined, headers: opts.headers }
    calls.push(entry)
    if (entry.url.includes("/auth/v1/signup")) {
      return jsonResponse(200, { access_token: "access-token-value", refresh_token: "refresh-token-value" })
    }
    if (entry.url.endsWith("/token?grant_type=password")) {
      if (entry.body.password === "wrong-password") return jsonResponse(400, { error: "invalid_grant", error_description: "Invalid login credentials" })
      return jsonResponse(200, { access_token: "signin-access", refresh_token: "signin-refresh" })
    }
    if (entry.url.endsWith("/recover")) {
      if (entry.body.email === "limited@example.com") return jsonResponse(429, { error: "rate limit" })
      return jsonResponse(500, { error: "user not found" })
    }
    if (entry.url.endsWith("/user")) {
      if (opts.headers.Authorization === "Bearer stale-access") return jsonResponse(401, {})
      if (opts.headers.Authorization === "Bearer refreshed-access") return jsonResponse(200, { email: "member@example.com" })
      return jsonResponse(200, { email: "member@example.com" })
    }
    if (entry.url.endsWith("/token?grant_type=refresh_token")) {
      if (entry.body.refresh_token === "dead-refresh") return jsonResponse(400, { error: "invalid" })
      return jsonResponse(200, { access_token: "refreshed-access", refresh_token: "refreshed-refresh" })
    }
    if (entry.url.endsWith("/logout")) return jsonResponse(204, {})
    return jsonResponse(500, { error: "unexpected" })
  }

  calls.length = 0
  const saved = await post("signup", { name: "  Member   Example ", email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.29" })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.message, account.SAVED)
  assert.equal(saved.body.signedIn, true)
  assert.equal(saved.raw.includes("access-token-value"), false)
  assert.equal(saved.raw.includes("refresh-token-value"), false)
  assert.match(calls[0].url, /\/auth\/v1\/signup\?redirect_to=/)
  assert.match(decodeURIComponent(calls[0].url), /\/join\/confirmed$/)
  assert.deepEqual(calls[0].body, { email: "member@example.com", password: "long-enough", data: { full_name: "Member Example", display_name: "Member Example" } })
  assert.equal(calls[0].headers.apikey, KEY)
  const session = cookieValue(saved.headers["set-cookie"])
  assert.deepEqual(session, { access: "access-token-value", refresh: "refresh-token-value" })
  assert.match(saved.headers["set-cookie"], /HttpOnly/)
  assert.doesNotMatch(saved.headers["set-cookie"], /Secure/)

  calls.length = 0
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : undefined })
    return jsonResponse(200, { user: { email: "member@example.com" } })
  }
  const confirm = await post("signup", { name: "Member Example", email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.30" })
  assert.equal(confirm.body.message, account.CONFIRM)
  assert.equal(confirm.body.signedIn, false)
  assert.equal(confirm.headers["set-cookie"], undefined)

  global.fetch = async () => jsonResponse(400, { error: "User already registered" })
  const exists = await post("signup", { name: "Member Example", email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.31" })
  assert.equal(exists.body.message, "That email already has an account. Sign in instead.")

  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : undefined, headers: opts.headers })
    if (String(url).endsWith("/token?grant_type=password") && opts.body.includes("wrong-password")) {
      return jsonResponse(400, { error_description: "Invalid login credentials" })
    }
    return jsonResponse(200, { access_token: "signin-access", refresh_token: "signin-refresh" })
  }
  calls.length = 0
  const mismatch = await post("signin", { email: "member@example.com", password: "wrong-password" }, { "x-real-ip": "198.51.100.32" })
  assert.equal(mismatch.body.message, "That email or password does not match an account.")
  assert.equal(mismatch.headers["set-cookie"], undefined)

  const signedIn = await post("signin", { email: "member@example.com", password: "long-enough" }, {
    "x-real-ip": "198.51.100.33",
    "x-forwarded-proto": "https",
    host: "cpexa.example",
    origin: "https://cpexa.example",
  })
  assert.equal(signedIn.body.signedIn, true)
  assert.match(signedIn.headers["set-cookie"], /Secure/)
  assert.equal(signedIn.raw.includes("signin-access"), false)

  calls.length = 0
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : undefined })
    if (opts.body && opts.body.includes("limited@example.com")) return jsonResponse(429, { msg: "rate limit" })
    return jsonResponse(500, { error: "user not found" })
  }
  const reset = await post("recover", { email: "missing@example.com" }, { "x-real-ip": "198.51.100.34" })
  assert.equal(reset.status, 200)
  assert.equal(reset.body.message, account.RESET)
  assert.equal(reset.raw.includes("user not found"), false)
  assert.equal(calls[0].body.redirect_to, "http://127.0.0.1:3921/reset-password")

  const paused = await post("recover", { email: "limited@example.com" }, { "x-real-ip": "198.51.100.36" })
  assert.equal(paused.status, 429)
  assert.equal(paused.body.message, "Account setup is pausing new attempts. Try again later.")

  global.fetch = async () => {
    throw new Error("network down")
  }
  const offline = await post("signin", { email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.37" })
  assert.equal(offline.status, 200)
  assert.match(offline.body.message, /could not be reached/)

  const cookie = `cpexa_auth=${Buffer.from(JSON.stringify({ access: "live-access", refresh: "live-refresh" })).toString("base64url")}`
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), authorization: opts.headers.Authorization })
    return jsonResponse(200, { email: "member@example.com" })
  }
  calls.length = 0
  const current = await post("session", {}, { cookie, "x-real-ip": "198.51.100.38" })
  assert.equal(current.body.signedIn, true)
  assert.equal(current.body.email, "member@example.com")
  assert.equal(current.body.staff, false)
  process.env.STAFF_ACCESS = "reviewer:other@example.com, admin:member@example.com, owner: Member@Example.com "
  const assigned = await post("session", {}, { cookie, "x-real-ip": "198.51.100.42" })
  assert.equal(assigned.body.staff, "owner")
  assert.equal(assigned.body.staffGate, "ready")
  assert.equal(assigned.body.email, "member@example.com")
  assert.equal(assigned.raw.includes("other@example.com"), false)
  process.env.STAFF_ACCESS = "editor:not-an-email"
  const unassigned = await post("session", {}, { cookie, "x-real-ip": "198.51.100.43" })
  assert.equal(unassigned.body.staff, false)
  assert.equal(unassigned.body.staffGate, "rejected")
  delete process.env.STAFF_ACCESS
  assert.equal(calls[0].authorization, "Bearer live-access")
  assert.equal(current.raw.includes("live-access"), false)

  const stale = `cpexa_auth=${Buffer.from(JSON.stringify({ access: "stale-access", refresh: "live-refresh" })).toString("base64url")}`
  global.fetch = async (url, opts = {}) => {
    calls.push(String(url))
    if (String(url).endsWith("/user") && opts.headers.Authorization === "Bearer stale-access") return jsonResponse(401, {})
    if (String(url).includes("grant_type=refresh_token")) return jsonResponse(200, { access_token: "refreshed-access", refresh_token: "refreshed-refresh" })
    return jsonResponse(200, { email: "member@example.com" })
  }
  calls.length = 0
  const refreshed = await post("session", {}, { cookie: stale, "x-real-ip": "198.51.100.39" })
  assert.equal(refreshed.body.signedIn, true)
  assert.deepEqual(cookieValue(refreshed.headers["set-cookie"]), { access: "refreshed-access", refresh: "refreshed-refresh" })

  const dead = `cpexa_auth=${Buffer.from(JSON.stringify({ access: "stale-access", refresh: "dead-refresh" })).toString("base64url")}`
  global.fetch = async (url, opts = {}) => {
    if (String(url).endsWith("/user")) return jsonResponse(401, {})
    return jsonResponse(400, { error: "invalid" })
  }
  const dropped = await post("session", {}, { cookie: dead, "x-real-ip": "198.51.100.40" })
  assert.equal(dropped.body.signedIn, false)
  assert.match(dropped.headers["set-cookie"], /Max-Age=0/)

  global.fetch = async () => jsonResponse(204, {})
  const logout = await post("signout", {}, { cookie, "x-real-ip": "198.51.100.41" })
  assert.equal(logout.body.signedIn, false)
  assert.match(logout.headers["set-cookie"], /Max-Age=0/)

  account.resetAccountLimits()
  global.fetch = async () => jsonResponse(200, { access_token: "a", refresh_token: "b" })
  for (let n = 0; n < 10; n += 1) {
    const attempt = await post("signin", { email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.50" })
    assert.equal(attempt.status, 200)
  }
  const blocked = await post("signin", { email: "member@example.com", password: "long-enough" }, { "x-real-ip": "198.51.100.50" })
  assert.equal(blocked.status, 429)

  global.fetch = originalFetch
  delete process.env.SUPABASE_URL
  delete process.env.SUPABASE_ANON_KEY

  const built = spawnSync(process.execPath, ["build.cjs"], {
    cwd: __dirname,
    env: { ...process.env, SUPABASE_URL: `${REF}/`, SUPABASE_ANON_KEY: `"${KEY}"`, OPENAI_API_KEY: "", STAFF_ACCESS: "owner:member@example.com" },
    encoding: "utf8",
  })
  assert.equal(built.status, 0, built.stderr)
  assert.equal(fs.existsSync(".vercel/output/functions/site.func/account.cjs"), true)
  assert.equal(fs.existsSync(".vercel/output/functions/site.func/billing.cjs"), true)
  const config = JSON.parse(fs.readFileSync(".vercel/output/functions/site.func/.vc-config.json", "utf8"))
  assert.equal(config.environment.SUPABASE_URL, REF)
  assert.equal(config.environment.SUPABASE_ANON_KEY, KEY)
  assert.equal(Object.hasOwn(config.environment, "OPENAI_API_KEY"), false)
  assert.equal(config.environment.STAFF_ACCESS, "owner:member@example.com")
  fs.rmSync(".vercel", { recursive: true, force: true })

  console.log("account tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
