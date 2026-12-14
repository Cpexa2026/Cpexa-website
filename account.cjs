const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i
const HOUR_LIMIT = 10
const attempts = new Map()

const SAVED = "Account saved. This does not start a membership or take payment."
const CONFIRM = "Account saved. Check that email for a confirmation link. This does not start a membership or take payment."
const NOT_SAVED = "Account setup is not connected yet. Nothing was saved."
const NOT_SENT = "Account setup is not connected yet. Nothing was sent."
const PAUSE = "Account setup is pausing new attempts. Try again later."
const MISMATCH = "That email or password does not match an account."
const RESET = "If that email has an account, a reset link is on its way. Nothing else was changed."
const SIGNED_OUT = "Signed out."

function resetAccountLimits() {
  attempts.clear()
}

function supabaseUrl() {
  const value = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "")
  return /^https:\/\/[a-z0-9]{8,40}\.supabase\.co$/i.test(value) ? value : ""
}

function supabaseKey() {
  const value = String(process.env.SUPABASE_ANON_KEY || "").trim()
  return /^[\w.-]{20,400}$/.test(value) ? value : ""
}

function serviceKey() {
  const value = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()
  return /^[\w.-]{20,800}$/.test(value) ? value : ""
}

function configured() {
  return Boolean(supabaseUrl() && supabaseKey())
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

function emailOf(value) {
  const email = String(value || "").trim().slice(0, 120)
  return EMAIL_PATTERN.test(email) ? email : ""
}

function staffAssignments() {
  const roles = { owner: "owner", editor: "editor", reviewer: "reviewer" }
  const raw = String(process.env.STAFF_ACCESS || "").trim()
  if (!raw) return []
  const found = []
  for (const part of raw.split(",").slice(0, 20)) {
    const split = String(part).split(":")
    if (split.length !== 2) continue
    const role = roles[split[0].trim().toLowerCase()]
    const address = emailOf(split[1]).toLowerCase()
    if (role && address && !found.some((row) => row.address === address)) found.push({ role, address })
  }
  return found
}

function staffRole(email) {
  const target = emailOf(email).toLowerCase()
  if (!target) return false
  const match = staffAssignments().find((row) => row.address === target)
  return match ? match.role : false
}

async function assignedRole(email) {
  const local = staffRole(email)
  if (local) return local
  try {
    return await require("./workspace.cjs").roleFor(email)
  } catch {
    return false
  }
}

function staffGate() {
  const raw = String(process.env.STAFF_ACCESS || "").trim()
  if (!raw) return "missing"
  return staffAssignments().length ? "ready" : "rejected"
}

function passwordOf(value) {
  const password = String(value || "")
  return password.length >= 8 && password.length <= 72 ? password : ""
}

function nameOf(value) {
  const name = String(value || "").replace(/\s+/g, " ").trim().slice(0, 80)
  return name.length ? name : ""
}

function cookieFlags(req) {
  return req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""
}

function writeSession(res, req, session) {
  const value = Buffer.from(JSON.stringify({
    access: session.access_token,
    refresh: session.refresh_token,
  })).toString("base64url")
  res.setHeader("Set-Cookie", `cpexa_auth=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${cookieFlags(req)}`)
}

function clearSession(res, req) {
  res.setHeader("Set-Cookie", `cpexa_auth=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${cookieFlags(req)}`)
}

function readSession(req) {
  const raw = req.headers.cookie || ""
  const match = raw.match(/(?:^|;\s*)cpexa_auth=([^;]+)/)
  if (!match) return null
  try {
    const data = JSON.parse(Buffer.from(decodeURIComponent(match[1]), "base64url").toString("utf8"))
    if (!data || typeof data.access !== "string" || typeof data.refresh !== "string") return null
    if (!data.access || !data.refresh) return null
    return data
  } catch {
    return null
  }
}

async function supabase(path, { method = "POST", token, body } = {}) {
  const response = await fetch(`${supabaseUrl()}/auth/v1${path}`, {
    method,
    headers: {
      apikey: supabaseKey(),
      Authorization: `Bearer ${token || supabaseKey()}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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

function failureMessage(action, status, payload) {
  const text = `${payload.error_code || ""} ${payload.error || ""} ${payload.msg || ""} ${payload.error_description || ""}`.toLowerCase()
  if (status === 429 || text.includes("rate")) return PAUSE
  if (text.includes("already") || text.includes("exists")) return "That email already has an account. Sign in instead."
  if (text.includes("password")) return "Use a password of at least 8 characters."
  if (action === "signin" && (status === 400 || text.includes("invalid") || text.includes("credential"))) return MISMATCH
  return "Account setup could not be completed. Try again in a moment."
}

function redirectTo(req, path = "/reset-password") {
  const host = String(req.headers.host || "")
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return ""
  const proto = req.headers["x-forwarded-proto"] === "https" ? "https" : "http"
  return `${proto}://${host}${path}`
}

async function createStaffAccount(email, name, redirectTo) {
  if (!supabaseUrl() || !serviceKey()) return { ok: false, message: "Staff accounts are not connected yet. Nothing was created." }
  const response = await fetch(`${supabaseUrl()}/auth/v1/invite`, {
    method: "POST",
    headers: {
      apikey: serviceKey(),
      Authorization: `Bearer ${serviceKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      data: { full_name: name || email },
      redirect_to: redirectTo || undefined,
    }),
    signal: AbortSignal.timeout(12000),
  })
  const payload = await response.json().catch(() => ({}))
  if (response.ok) return { ok: true, invited: true }
  const text = `${payload.error_code || ""} ${payload.msg || ""} ${payload.error || ""} ${payload.error_description || ""} ${payload.message || ""}`.toLowerCase()
  if (text.includes("already") || text.includes("exists") || text.includes("registered")) return { ok: true, invited: false, existing: true }
  return { ok: false, message: "The staff account could not be created. Try again in a moment." }
}

function authRejected(status) {
  return status === 400 || status === 401 || status === 403
}

async function currentUser(req, res) {
  const saved = readSession(req)
  if (!saved || !configured()) return null
  let user
  try {
    user = await supabase("/user", { method: "GET", token: saved.access })
  } catch {
    return null
  }
  if (!user.ok) {
    if (!authRejected(user.status)) return null
    let refreshed
    try {
      refreshed = await supabase("/token?grant_type=refresh_token", { body: { refresh_token: saved.refresh } })
    } catch {
      return null
    }
    if (!refreshed.ok || !refreshed.payload.access_token) {
      if (authRejected(refreshed.status)) clearSession(res, req)
      return null
    }
    writeSession(res, req, refreshed.payload)
    user = await supabase("/user", { method: "GET", token: refreshed.payload.access_token })
  }
  const email = emailOf(user.payload && user.payload.email)
  const id = user.payload && typeof user.payload.id === "string" ? user.payload.id : ""
  return email ? { email, id } : null
}

async function paymentState(email) {
  const billing = require("./billing.cjs")
  if (!billing.paymentsConfigured()) return { payments: false, member: false, offer: "" }
  let member = false
  let grace = false
  if (email) {
    try {
      const standing = await billing.standingFor(email)
      member = standing.member
      grace = standing.grace
    } catch {
      member = false
    }
  }
  return { payments: true, member, grace, offer: billing.offer(), pricing: billing.pricing(), justification: billing.justification() }
}

async function handleAccount(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: "Accounts are only available on this site." })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "Account setup could not read that request." })
  }
  const rawAction = body && body.action
  const action = rawAction === "login" ? "signin" : rawAction === "recovery" ? "recover" : rawAction
  if (action === "session") {
    if (!configured()) {
      const pay = await paymentState("")
      return send(res, 200, { connected: false, signedIn: false, email: "", ...pay, member: false, staff: false, staffGate: staffGate() })
    }
    const user = await currentUser(req, res)
    const pay = await paymentState(user && user.email)
    return send(res, 200, { connected: true, signedIn: Boolean(user), email: user ? user.email : "", ...pay, staff: user ? await assignedRole(user.email) : false, staffGate: staffGate() })
  }
  if (action === "signout") {
    const saved = readSession(req)
    clearSession(res, req)
    if (configured() && saved) {
      try {
        await supabase("/logout", { token: saved.access })
      } catch {
        /* The cookie is already cleared. */
      }
    }
    return send(res, 200, { connected: configured(), signedIn: false, message: SIGNED_OUT })
  }
  if (!["signup", "signin", "recover"].includes(action)) {
    return send(res, 400, { message: "Account setup could not read that request." })
  }
  const ip = clientIp(req)
  if (!allowAttempt(ip)) return send(res, 429, { message: PAUSE })
  const email = emailOf(body.email)
  if (!email) return send(res, 400, { message: "Enter the email address for the account." })
  if (!configured()) {
    return send(res, 200, { connected: false, message: action === "recover" ? NOT_SENT : NOT_SAVED })
  }
  try {
    if (action === "recover") {
      const redirect = redirectTo(req)
      const result = await supabase("/recover", { body: { email, redirect_to: redirect || undefined } })
      if (result.status === 429) return send(res, 429, { message: PAUSE })
      return send(res, 200, { connected: true, message: RESET })
    }
    const password = passwordOf(body.password)
    if (!password) return send(res, 400, { message: "Use a password of at least 8 characters." })
    if (action === "signup") {
      const name = nameOf(body.name)
      if (!name) return send(res, 400, { message: "Enter the name for the account." })
      const confirm = redirectTo(req, "/join/confirmed")
      const path = confirm ? `/signup?redirect_to=${encodeURIComponent(confirm)}` : "/signup"
      const result = await supabase(path, { body: { email, password, data: { full_name: name, display_name: name } } })
      if (!result.ok) return send(res, 200, { connected: true, message: failureMessage(action, result.status, result.payload) })
      if (result.payload.access_token && result.payload.refresh_token) writeSession(res, req, result.payload)
      return send(res, 200, {
        connected: true,
        signedIn: Boolean(result.payload.access_token),
        message: result.payload.access_token ? SAVED : CONFIRM,
      })
    }
    const result = await supabase("/token?grant_type=password", { body: { email, password } })
    if (!result.ok || !result.payload.access_token || !result.payload.refresh_token) {
      return send(res, 200, { connected: true, message: failureMessage(action, result.status, result.payload) })
    }
    writeSession(res, req, result.payload)
    return send(res, 200, { connected: true, signedIn: true, email, message: "Signed in. Member pages stay samples until payment is confirmed." })
  } catch {
    return send(res, 200, { connected: true, message: "Account setup could not be reached. Try again in a moment." })
  }
}

module.exports = {
  handleAccount,
  currentUser,
  paymentState,
  staffRole,
  assignedRole,
  staffAssignments,
  createStaffAccount,
  redirectTo,
  resetAccountLimits,
  configured,
  SAVED,
  CONFIRM,
  NOT_SAVED,
  NOT_SENT,
  RESET,
  SIGNED_OUT,
}
