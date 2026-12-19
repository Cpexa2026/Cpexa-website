const crypto = require("node:crypto")

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function supabaseUrl() {
  const value = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "")
  return /^https:\/\/[a-z0-9]{8,40}\.supabase\.co$/i.test(value) ? value : ""
}

function serviceKey() {
  const value = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()
  return /^[\w.-]{20,800}$/.test(value) ? value : ""
}

function ready() {
  return Boolean(supabaseUrl() && serviceKey())
}

function resendKey() {
  const value = String(process.env.RESEND_API_KEY || "").trim()
  return /^re_[A-Za-z0-9_]{8,}$/.test(value) ? value : ""
}

function fromAddress() {
  let value = String(process.env.RESEND_FROM || "").trim()
  if (/^mailto:/i.test(value)) value = value.slice(7).split("?")[0].trim()
  const wrapped = value.match(/^([^<>\r\n]{1,60})<([^<>\r\n]+)>$/)
  const email = wrapped ? wrapped[2] : value
  return EMAIL_PATTERN.test(email) ? (wrapped ? `${wrapped[1].trim()} <${email.toLowerCase()}>` : email.toLowerCase()) : ""
}

function dropboxToken() {
  const value = String(process.env.DROPBOX_ACCESS_TOKEN || "").trim()
  return /^[\w.-]{20,800}$/.test(value) ? value : ""
}

function secret() {
  const guard = String(process.env.ASK_GUARD_SECRET || "").trim()
  if (/^[\w.-]{16,200}$/.test(guard)) return guard
  return serviceKey() || "cpexa-owner-step"
}

function textOf(value, max) {
  return String(value || "").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(JSON.stringify(payload))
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

function referenceCode() {
  const bytes = crypto.randomBytes(4)
  let code = "CPEXA-"
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length]
  return code
}

function cookieFlags(req) {
  return req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""
}

function readCookie(req, name) {
  const raw = String(req.headers.cookie || "")
  const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
  if (!match) return null
  try {
    return JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"))
  } catch {
    return null
  }
}

function writeCookie(res, req, name, value, maxAge) {
  const encoded = Buffer.from(JSON.stringify(value)).toString("base64url")
  const next = `${name}=${encoded}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${cookieFlags(req)}`
  const current = typeof res.getHeader === "function" ? res.getHeader("Set-Cookie") : undefined
  const cookies = current ? (Array.isArray(current) ? current : [current]) : []
  res.setHeader("Set-Cookie", cookies.concat(next))
}

async function db(method, path, body) {
  if (!ready()) return { ok: false, rows: [] }
  const response = await fetch(`${supabaseUrl()}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: serviceKey(),
      Authorization: `Bearer ${serviceKey()}`,
      "Content-Type": "application/json",
      Prefer: "return=representation,resolution=merge-duplicates",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) return { ok: false, rows: [] }
  return { ok: true, rows: Array.isArray(payload) ? payload : [] }
}

async function userOf(req, res) {
  try {
    return await require("./account.cjs").currentUser(req, res)
  } catch {
    return null
  }
}

async function memberOf(req, res) {
  const user = await userOf(req, res)
  if (!user) return { user: null, member: false }
  const pay = await require("./account.cjs").paymentState(user.email)
  return { user, member: Boolean(pay.member) }
}

async function preferences(email) {
  const found = await db("GET", `member_preferences?email=eq.${encodeURIComponent(email)}&select=email,display_name,save_history,study_opt_in&limit=1`)
  if (!found.ok) return { connected: false, saveHistory: false, study: false, name: "" }
  const row = found.rows[0]
  return {
    connected: true,
    saveHistory: Boolean(row && row.save_history),
    study: Boolean(row && row.study_opt_in),
    name: row ? textOf(row.display_name, 80) : "",
  }
}

async function savePreferences(email, input) {
  const current = await preferences(email)
  const row = {
    email,
    display_name: input.name === undefined ? current.name : textOf(input.name, 80),
    save_history: input.saveHistory === undefined ? current.saveHistory : Boolean(input.saveHistory),
    study_opt_in: input.study === undefined ? current.study : Boolean(input.study),
    updated_at: new Date().toISOString(),
  }
  if (input.name !== undefined && row.display_name.length < 2) return { ok: false, message: "Enter the name for the account." }
  const saved = await db("POST", "member_preferences?on_conflict=email", row)
  if (!saved.ok) return { ok: false, message: "Account details are not connected yet. Run supabase/member-scope.sql." }
  return { ok: true, name: row.display_name, saveHistory: row.save_history, study: row.study_opt_in }
}

function publicThread(row) {
  const messages = Array.isArray(row.messages) ? row.messages.slice(-12).map((item) => ({
    role: item && item.role === "assistant" ? "assistant" : "user",
    text: textOf(item && item.text, 1200),
  })).filter((item) => item.text) : []
  return { id: row.id, title: textOf(row.title, 160), updatedAt: row.updated_at || "", messages }
}

async function threadsFor(email) {
  const found = await db("GET", `member_threads?email=eq.${encodeURIComponent(email)}&select=id,title,updated_at&order=updated_at.desc&limit=20`)
  if (!found.ok) return { connected: false, rows: [] }
  return { connected: true, rows: found.rows.map((row) => ({ id: row.id, title: textOf(row.title, 160), updatedAt: row.updated_at || "" })) }
}

async function threadFor(email, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return null
  const found = await db("GET", `member_threads?id=eq.${id}&email=eq.${encodeURIComponent(email)}&select=id,title,messages,updated_at&limit=1`)
  if (!found.ok || !found.rows[0]) return null
  return publicThread(found.rows[0])
}

async function recent(req, res, id) {
  const user = await userOf(req, res)
  if (!user) return []
  const thread = await threadFor(user.email, id)
  return thread ? thread.messages.slice(-6) : []
}

async function remember(req, res, question, answer) {
  const user = await userOf(req, res)
  if (!user) return
  const prefs = await preferences(user.email)
  if (!prefs.connected || !prefs.saveHistory) return
  const title = textOf(question, 160)
  const found = await db("GET", `member_threads?email=eq.${encodeURIComponent(user.email)}&title=eq.${encodeURIComponent(title)}&select=id,messages&order=updated_at.desc&limit=1`)
  const prior = found.ok && found.rows[0] && Array.isArray(found.rows[0].messages) ? found.rows[0].messages : []
  const messages = prior.concat([
    { role: "user", text: textOf(question, 1200) },
    { role: "assistant", text: textOf(answer, 1200) },
  ]).slice(-12)
  let threadId = found.ok && found.rows[0] ? found.rows[0].id : ""
  if (threadId) await db("PATCH", `member_threads?id=eq.${threadId}`, { messages, updated_at: new Date().toISOString() })
  else {
    const created = await db("POST", "member_threads", { email: user.email, title, messages, updated_at: new Date().toISOString() })
    threadId = created.rows[0] && created.rows[0].id
  }
  if (prefs.study && threadId) {
    try {
      await archiveThread(user.email, threadId)
    } catch {
      /* Chat continues when the archive is down. The daily pass retries. */
    }
  }
}

function referenceFor(threadId) {
  const digest = crypto.createHash("sha256").update(String(threadId)).digest()
  let code = "CPEXA-"
  for (let i = 0; i < 8; i += 1) code += ALPHABET[digest[i] % ALPHABET.length]
  return code
}

function studyFiles(reference, thread, email) {
  const messages = thread.messages.map((item) => ({
    role: item.role === "assistant" ? "assistant" : "member",
    text: String(item.text || "").split(email).join("a member"),
  }))
  const transcript = [`Reference: ${reference}`, "", ...messages.map((item) => `${item.role === "assistant" ? "CPEXA" : "Member"}: ${item.text}`)].join("\n")
  const record = JSON.stringify({ reference, updatedAt: thread.updatedAt || "", messages })
  return { transcript, record }
}

async function uploadStudy(path, body, mode) {
  const uploaded = await fetch("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${dropboxToken()}`,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": JSON.stringify({ path, mode, autorename: false, mute: true }),
    },
    body,
    signal: AbortSignal.timeout(12000),
  })
  return uploaded.ok || uploaded.status === 409
}

async function recordArchive(reference, email, threadId, status) {
  await db("POST", "member_archives?on_conflict=reference", {
    reference,
    email,
    thread_id: threadId,
    status,
    archived_at: status === "archived" ? new Date().toISOString() : null,
  })
}

async function archiveThread(email, id) {
  const prefs = await preferences(email)
  if (!prefs.study) return { ok: false, message: "Staff study is off for this account." }
  const thread = await threadFor(email, id)
  if (!thread) return { ok: false, message: "That conversation is not on this account." }
  const prior = await db("GET", `member_archives?thread_id=eq.${id}&select=reference,status,archived_at&limit=1`)
  const existing = prior.ok ? prior.rows[0] : null
  if (existing && existing.status === "archived" && existing.archived_at && thread.updatedAt && existing.archived_at >= thread.updatedAt) {
    return { ok: true, already: true, reference: existing.reference }
  }
  const reference = referenceFor(id)
  const files = studyFiles(reference, thread, email)
  if (!dropboxToken()) {
    await recordArchive(reference, email, id, "waiting")
    return { ok: false, waiting: true, reference, message: "The study archive is not connected. The conversation is waiting and can be sent again." }
  }
  const mode = existing && existing.status === "archived" ? "overwrite" : "add"
  try {
    const textOk = await uploadStudy(`/cpexa-study/${reference}.txt`, files.transcript, mode)
    const jsonOk = await uploadStudy(`/cpexa-study/${reference}.json`, files.record, mode)
    if (!textOk || !jsonOk) {
      await recordArchive(reference, email, id, "waiting")
      return { ok: false, waiting: true, reference, message: "The study archive could not be reached. Chat is unchanged and the archive can be sent again." }
    }
  } catch {
    await recordArchive(reference, email, id, "waiting")
    return { ok: false, waiting: true, reference, message: "The study archive could not be reached. Chat is unchanged and the archive can be sent again." }
  }
  await recordArchive(reference, email, id, "archived")
  return { ok: true, reference }
}

async function deleteDropbox(path) {
  if (!dropboxToken()) return false
  const response = await fetch("https://api.dropboxapi.com/2/files/delete_v2", {
    method: "POST",
    headers: { Authorization: `Bearer ${dropboxToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
    signal: AbortSignal.timeout(12000),
  })
  return response.ok || response.status === 409
}

async function removeArchive(row) {
  if (!row || !row.reference || !dropboxToken()) return false
  try {
    const text = await deleteDropbox(`/cpexa-study/${row.reference}.txt`)
    const json = await deleteDropbox(`/cpexa-study/${row.reference}.json`)
    if (!text || !json) return false
  } catch {
    return false
  }
  const removed = await db("DELETE", `member_archives?reference=eq.${encodeURIComponent(row.reference)}`)
  return removed.ok
}

async function deleteHistory(email) {
  const listed = await db("GET", `member_archives?email=eq.${encodeURIComponent(email)}&select=reference,thread_id&limit=40`)
  const removed = await db("DELETE", `member_threads?email=eq.${encodeURIComponent(email)}`)
  if (!removed.ok) return { ok: false, message: "Saved conversations could not be removed yet." }
  let pending = false
  for (const row of listed.ok ? listed.rows : []) {
    if (await removeArchive(row)) continue
    pending = true
    if (row.reference) await recordArchive(row.reference, email, row.thread_id || null, "delete")
  }
  if (pending) return { ok: true, pending: true, message: "Saved conversations were removed from this account. The study copy will be removed on the next archive pass." }
  return { ok: true, message: "Saved conversations were removed from this account and from the study archive." }
}

async function settleArchives() {
  if (!ready()) return { sent: 0, removed: 0 }
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const found = await db("GET", `member_threads?updated_at=lt.${encodeURIComponent(cutoff)}&select=id,email&order=updated_at.asc&limit=20`)
  const waiting = await db("GET", "member_archives?status=eq.waiting&select=thread_id,email&limit=20")
  const jobs = []
  if (found.ok) found.rows.forEach((row) => jobs.push(row))
  if (waiting.ok) waiting.rows.forEach((row) => jobs.push({ id: row.thread_id, email: row.email }))
  let sent = 0
  const seen = new Set()
  for (const job of jobs) {
    if (!job.id || !job.email || seen.has(job.id)) continue
    seen.add(job.id)
    const prefs = await preferences(job.email)
    if (!prefs.study) continue
    try {
      const result = await archiveThread(job.email, job.id)
      if (result.ok && !result.already) sent += 1
    } catch {
      /* The next daily pass retries. */
    }
  }
  const deleting = await db("GET", "member_archives?status=eq.delete&select=reference,email,thread_id&limit=20")
  let removed = 0
  if (deleting.ok) {
    for (const row of deleting.rows) {
      try {
        if (await removeArchive(row)) removed += 1
      } catch {
        /* The next daily pass retries. */
      }
    }
  }
  return { sent, removed }
}

async function countView(pathname) {
  const path = pathname === "/" ? "/" : String(pathname || "").slice(0, 80)
  if (!ready() || !/^\/[a-z0-9/-]*$/.test(path) || path.startsWith("/api") || path.startsWith("/admin")) return
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
  const found = await db("GET", `page_views?path=eq.${encodeURIComponent(path)}&day=eq.${day}&select=views&limit=1`)
  if (!found.ok) return
  const views = (found.rows[0] && Number(found.rows[0].views)) || 0
  await db("POST", "page_views?on_conflict=path,day", { path, day, views: views + 1 })
}

async function visitSummary() {
  const found = await db("GET", "page_views?select=path,views,day&order=day.desc&limit=40")
  if (!found.ok) return []
  const totals = new Map()
  for (const row of found.rows) totals.set(row.path, (totals.get(row.path) || 0) + Number(row.views || 0))
  return [...totals.entries()].map(([path, views]) => ({ path, views })).sort((a, b) => b.views - a.views).slice(0, 12)
}

function stepRequired() {
  return Boolean(resendKey() && fromAddress())
}

function stepValid(req, email) {
  const saved = readCookie(req, "cpexa_owner")
  if (!saved || saved.email !== email || Number(saved.exp) < Date.now()) return false
  const expected = crypto.createHmac("sha256", secret()).update(`${email}:${saved.exp}`).digest("hex")
  return saved.hash === expected
}

async function sendStep(res, req, email) {
  const code = String(crypto.randomInt(100000, 1000000))
  const exp = Date.now() + 10 * 60 * 1000
  const hash = crypto.createHmac("sha256", secret()).update(`${email}:${code}:${exp}`).digest("hex")
  writeCookie(res, req, "cpexa_challenge", { email, exp, hash }, 600)
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromAddress(),
      to: [email],
      subject: "CPEXA owner sign-in code",
      text: `Your CPEXA owner sign-in code is ${code}. It expires in 10 minutes.\n`,
    }),
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) return send(res, 200, { sent: false, message: "The sign-in code could not be sent." })
  return send(res, 200, { sent: true, message: "A sign-in code is on its way to the owner email." })
}

function confirmStep(res, req, email, code) {
  const saved = readCookie(req, "cpexa_challenge")
  const clean = String(code || "").replace(/\D/g, "")
  if (!saved || saved.email !== email || Number(saved.exp) < Date.now() || !/^\d{6}$/.test(clean)) {
    return send(res, 200, { confirmed: false, message: "That sign-in code does not match. Send a new code." })
  }
  const expected = crypto.createHmac("sha256", secret()).update(`${email}:${clean}:${saved.exp}`).digest("hex")
  if (expected !== saved.hash) return send(res, 200, { confirmed: false, message: "That sign-in code does not match. Send a new code." })
  const exp = Date.now() + 12 * 60 * 60 * 1000
  const hash = crypto.createHmac("sha256", secret()).update(`${email}:${exp}`).digest("hex")
  writeCookie(res, req, "cpexa_owner", { email, exp, hash }, 12 * 60 * 60)
  return send(res, 200, { confirmed: true, message: "Owner sign-in confirmed." })
}

async function handleMember(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: "Member access is only available on this site." })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "That request could not be read." })
  }
  const action = body && body.action
  const account = require("./account.cjs")
  const user = await userOf(req, res)
  if (action === "step" || action === "confirm") {
    const role = user && await account.assignedRole(user.email)
    if (!user || role !== "owner") return send(res, 401, { message: "Sign in with the owner account." })
    if (!stepRequired()) return send(res, 200, { confirmed: true, message: "The extra owner check is off until website email is connected." })
    if (action === "step") return sendStep(res, req, user.email)
    return confirmStep(res, req, user.email, body.code)
  }
  if (!user) return send(res, 401, { message: "Sign in to use member access." })
  if (action === "profile") {
    if (body.name !== undefined || body.saveHistory !== undefined || body.study !== undefined) {
      const saved = await savePreferences(user.email, body)
      if (!saved.ok) return send(res, 200, saved)
      return send(res, 200, { saved: true, ...saved })
    }
    const prefs = await preferences(user.email)
    return send(res, 200, { email: user.email, ...(await account.paymentState(user.email)), ...prefs })
  }
  if (action === "threads") return send(res, 200, await threadsFor(user.email))
  if (action === "thread") {
    const thread = await threadFor(user.email, body.id)
    if (!thread) return send(res, 404, { message: "That conversation is not on this account." })
    return send(res, 200, thread)
  }
  if (action === "archive") return send(res, 200, await archiveThread(user.email, body.id))
  if (action === "delete") return send(res, 200, await deleteHistory(user.email))
  if (action === "watch") {
    const access = await memberOf(req, res)
    if (!access.member) return send(res, 403, { message: "An active membership opens event viewing. A ticket does not." })
    try {
      const playback = await require("./events.cjs").playbackFor(body.eventId)
      return send(res, playback.ok ? 200 : 200, playback)
    } catch {
      return send(res, 200, { ok: false, message: "Playback is not ready for this event." })
    }
  }
  if (action === "stats") {
    const role = await account.assignedRole(user.email)
    if (role !== "owner") return send(res, 403, { message: "Visitor statistics stay with the owner." })
    return send(res, 200, { rows: await visitSummary() })
  }
  return send(res, 400, { message: "That request could not be read." })
}

module.exports = {
  handleMember,
  referenceCode,
  remember,
  recent,
  countView,
  visitSummary,
  stepRequired,
  stepValid,
  archiveThread,
  settleArchives,
  deleteHistory,
  preferences,
}
