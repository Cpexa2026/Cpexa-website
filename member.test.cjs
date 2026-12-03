const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const { Readable } = require("node:stream")

delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.SUPABASE_SERVICE_ROLE_KEY
delete process.env.STRIPE_SECRET_KEY
delete process.env.RESEND_API_KEY
delete process.env.RESEND_FROM
delete process.env.CLOUDFLARE_ACCOUNT_ID
delete process.env.CLOUDFLARE_STREAM_TOKEN
delete process.env.DROPBOX_ACCESS_TOKEN
delete process.env.TICKETTAILOR_API_KEY
delete process.env.STAFF_ACCESS

const handler = require("./server.cjs")
const events = require("./events.cjs")
const memberApi = require("./member.cjs")

process.env.SUPABASE_URL = "https://abcdefghijklmnop.supabase.co"
process.env.SUPABASE_ANON_KEY = "abcdefghijklmnopqrstuvwxyz012345"
process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.service.role"
process.env.STRIPE_SECRET_KEY = "sk_test_1234567890abcd"
process.env.STRIPE_PRICE_ID = "price_12345678"
process.env.STAFF_ACCESS = "owner:owner@example.com"

const preferences = new Map()
const threads = []
const archives = []
const views = []
const workspace = []
const dropbox = []
const mail = []
let email = ""
let member = false

function authCookie() {
  const value = Buffer.from(JSON.stringify({ access: "live-access", refresh: "live-refresh" })).toString("base64url")
  return `cpexa_auth=${value}`
}

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = raw.method || "POST"
  req.url = raw.url || "/api/member"
  req.headers = raw.headers || {}
  let body = ""
  const sent = {}
  const res = {
    statusCode: 0,
    writableEnded: false,
    setHeader(name, value) {
      sent[String(name).toLowerCase()] = value
    },
    getHeader(name) {
      return sent[String(name).toLowerCase()]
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
        body: body && body.startsWith("{") ? JSON.parse(body) : body,
        headers: sent,
      }))
      .catch(reject)
  })
}

function removeRows(target, table) {
  const address = new URL(target)
  for (let index = table.length - 1; index >= 0; index -= 1) {
    let match = true
    for (const [key, value] of address.searchParams) {
      if (!value.startsWith("eq.")) continue
      if (String(table[index][key] ?? "") !== decodeURIComponent(value.slice(3))) match = false
    }
    if (match) table.splice(index, 1)
  }
}

function rowsFor(target, table) {
  const address = new URL(target)
  return table.filter((row) => {
    for (const [key, value] of address.searchParams) {
      if (!value.startsWith("eq.")) continue
      const expected = decodeURIComponent(value.slice(3))
      if (String(row[key] ?? "") !== expected) return false
    }
    return true
  })
}

global.fetch = async (url, options = {}) => {
  const target = String(url)
  const method = options.method || "GET"
  if (target.includes("/auth/v1/user")) {
    return { ok: Boolean(email), status: email ? 200 : 401, async json() { return email ? { email } : {} } }
  }
  if (target.includes("/v1/customers")) {
    return { ok: true, status: 200, async json() { return { data: member ? [{ id: "cus_member", email }] : [] } } }
  }
  if (target.includes("/v1/billing_portal/sessions")) {
    const body = new URLSearchParams(String(options.body || ""))
    assert.equal(body.get("customer"), "cus_member")
    assert.match(body.get("return_url"), /\/members\/account$/)
    return { ok: true, status: 200, async json() { return { url: "https://billing.stripe.com/session/test" } } }
  }
  if (target.includes("/v1/subscriptions")) {
    return { ok: true, status: 200, async json() { return { data: member ? [{ status: "active" }] : [] } } }
  }
  if (target.includes("api.tickettailor.com")) {
    return { ok: true, status: 200, async json() { return { data: [{ id: "ev_9", status: "published", name: "Houston Workshop", start: { date: "2027-06-01" }, checkout_url: "https://www.tickettailor.com/checkout/view" }] } } }
  }
  if (target.includes("/stream/live_inputs")) {
    return { ok: true, status: 200, async json() { return { success: true, result: [] } } }
  }
  if (target.includes("/stream?") || target.endsWith("/stream")) {
    return { ok: true, status: 200, async json() { return { success: true, result: [{ uid: "0123456789abcdef0123456789abcdef", readyToStream: true, meta: { name: "Houston Workshop" }, duration: 3661, thumbnail: "https://customer.example/thumb.jpg" }] } } }
  }
  if (target.includes("/token")) {
    const body = JSON.parse(options.body || "{}")
    assert.ok(body.exp > Math.floor(Date.now() / 1000))
    return { ok: true, status: 200, async json() { return { result: { token: "signed-view-token-ok-extra" } } } }
  }
  if (target.includes("api.dropboxapi.com/2/files/delete_v2")) {
    const body = JSON.parse(options.body || "{}")
    const index = dropbox.findIndex((file) => file.path === body.path)
    if (index < 0) return { ok: false, status: 409, async json() { return { error_summary: "not_found" } } }
    dropbox.splice(index, 1)
    return { ok: true, status: 200, async json() { return { metadata: { path_display: body.path } } } }
  }
  if (target.includes("content.dropboxapi.com")) {
    const arg = JSON.parse(options.headers["Dropbox-API-Arg"])
    const contents = String(options.body)
    const index = dropbox.findIndex((file) => file.path === arg.path)
    if (index >= 0 && arg.mode !== "overwrite") return { ok: false, status: 409, async text() { return "conflict" } }
    const file = { path: arg.path, contents }
    if (index >= 0) dropbox[index] = file
    else dropbox.push(file)
    return { ok: true, status: 200, async json() { return { path_display: arg.path } } }
  }
  if (target.includes("api.resend.com/emails")) {
    const body = JSON.parse(options.body)
    mail.push(body)
    return { ok: true, status: 200, async json() { return { id: "mail" } } }
  }
  if (target.includes("/rest/v1/member_preferences")) {
    if (method === "GET") return { ok: true, status: 200, async json() { return rowsFor(target, [...preferences.values()]) } }
    const row = JSON.parse(options.body)
    preferences.set(row.email, row)
    return { ok: true, status: 201, async json() { return [row] } }
  }
  if (target.includes("/rest/v1/member_threads")) {
    if (method === "GET") return { ok: true, status: 200, async json() { return rowsFor(target, threads) } }
    if (method === "DELETE") {
      removeRows(target, threads)
      return { ok: true, status: 204, async json() { return [] } }
    }
    const row = JSON.parse(options.body)
    if (!row.id) row.id = crypto.randomUUID()
    const index = threads.findIndex((item) => item.id === row.id || (item.email === row.email && item.title === row.title))
    if (index >= 0) threads[index] = { ...threads[index], ...row }
    else threads.push(row)
    return { ok: true, status: 201, async json() { return [threads[index >= 0 ? index : threads.length - 1]] } }
  }
  if (target.includes("/rest/v1/member_archives")) {
    if (method === "GET") return { ok: true, status: 200, async json() { return rowsFor(target, archives) } }
    if (method === "DELETE") {
      removeRows(target, archives)
      return { ok: true, status: 204, async json() { return [] } }
    }
    const row = JSON.parse(options.body)
    const index = archives.findIndex((item) => item.reference === row.reference || (row.thread_id && item.thread_id === row.thread_id))
    if (index >= 0) archives[index] = { ...archives[index], ...row }
    else archives.push(row)
    return { ok: true, status: 201, async json() { return [index >= 0 ? archives[index] : row] } }
  }
  if (target.includes("/rest/v1/page_views")) {
    if (method === "GET") return { ok: true, status: 200, async json() { return rowsFor(target, views) } }
    const row = JSON.parse(options.body)
    const index = views.findIndex((item) => item.path === row.path && item.day === row.day)
    if (index >= 0) views[index] = row
    else views.push(row)
    return { ok: true, status: 201, async json() { return [row] } }
  }
  if (target.includes("/rest/v1/staff_workspace")) {
    if (method === "GET") return { ok: true, status: 200, async json() { return rowsFor(target, workspace) } }
    const row = JSON.parse(options.body)
    const index = workspace.findIndex((item) => item.kind === row.kind && item.id === row.id)
    if (index >= 0) workspace[index] = row
    else workspace.push(row)
    return { ok: true, status: 201, async json() { return [row] } }
  }
  if (target.includes("/rest/v1/marketing_pages")) {
    return { ok: true, status: 200, async json() { return [] } }
  }
  throw new Error(target)
}

async function memberCall(action, extra = {}, header = {}) {
  return call({
    headers: {
      host: "127.0.0.1:3955",
      origin: "http://127.0.0.1:3955",
      cookie: authCookie(),
      ...header,
    },
    body: JSON.stringify({ action, ...extra }),
  })
}

function fakeRes() {
  const sent = {}
  return {
    setHeader(name, value) { sent[String(name).toLowerCase()] = value },
    getHeader(name) { return sent[String(name).toLowerCase()] },
    end() {},
  }
}

async function main() {
  email = ""
  const signedOut = await memberCall("watch", { eventId: "ev_9" }, { cookie: "" })
  assert.equal(signedOut.status, 401)

  email = "guest@example.com"
  member = false
  const blocked = await memberCall("watch", { eventId: "ev_9" })
  assert.equal(blocked.status, 403)
  assert.match(blocked.body.message, /ticket does not/)

  member = true
  events.resetEventsCache()
  process.env.TICKETTAILOR_API_KEY = "sk_testkey123"
  process.env.CLOUDFLARE_ACCOUNT_ID = "0123456789abcdef0123456789abcdef"
  process.env.CLOUDFLARE_STREAM_TOKEN = "cf-stream-token-0123456789"
  const watched = await memberCall("watch", { eventId: "ev_9" })
  assert.equal(watched.body.iframe, "https://iframe.videodelivery.net/signed-view-token-ok-extra")
  assert.equal(JSON.stringify(watched.body).includes("0123456789abcdef"), false)

  const added = await events.syncGallery()
  assert.equal(added.added, 1)
  const again = await events.syncGallery()
  assert.equal(again.added, 0)

  const hidden = await require("./workspace.cjs").save({
    kind: "gallery",
    id: "replay-0123456789ab",
    title: "Houston Workshop",
    body: "Hidden",
    status: "draft",
    extra: "Recording",
  }, email)
  assert.equal(hidden.connected, true)
  events.resetEventsCache()
  const stopped = await events.playbackFor("ev_9")
  assert.equal(stopped.iframe, undefined)
  assert.match(stopped.message, /hidden/)

  const req = { headers: { cookie: authCookie(), host: "127.0.0.1:3955", origin: "http://127.0.0.1:3955" } }
  await memberApi.remember(req, fakeRes(), "What is CPEXA?", "CPEXA is a membership for program leaders.")
  assert.equal(threads.length, 0)
  const off = await memberCall("profile", { name: "Ada", saveHistory: false, study: false })
  assert.equal(off.body.saved, true)
  const on = await memberCall("profile", { saveHistory: true, study: true })
  assert.equal(on.body.study, true)
  await memberApi.remember(req, fakeRes(), "What is CPEXA?", "CPEXA is a membership for program leaders.")
  assert.equal(threads.length, 1)
  assert.equal(threads[0].email, "guest@example.com")
  email = "other@example.com"
  const foreign = await memberCall("threads")
  assert.equal(foreign.body.rows.length, 0)
  email = "guest@example.com"
  const own = await memberCall("threads")
  assert.equal(own.body.rows.length, 1)

  process.env.DROPBOX_ACCESS_TOKEN = "sl.dropbox-test-token"
  const archived = await memberCall("archive", { id: threads[0].id })
  assert.equal(archived.body.ok, true)
  assert.match(archived.body.reference, /^CPEXA-/)
  assert.equal(dropbox.length, 2)
  const transcript = dropbox.find((file) => file.path.endsWith(".txt"))
  const record = dropbox.find((file) => file.path.endsWith(".json"))
  assert.equal(transcript.contents.includes("guest@example.com"), false)
  assert.equal(record.contents.includes("guest@example.com"), false)
  assert.match(transcript.contents, /CPEXA-/)
  assert.equal(JSON.parse(record.contents).reference, archived.body.reference)
  assert.equal(archives.at(-1).email, "guest@example.com")
  const duplicate = await memberCall("archive", { id: threads[0].id })
  assert.equal(duplicate.body.ok, true)
  assert.equal(duplicate.body.already, true)
  assert.equal(dropbox.length, 2)
  threads[0].updated_at = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
  archives[0].status = "waiting"
  archives[0].archived_at = null
  const settled = await memberApi.settleArchives()
  assert.equal(settled.sent, 1)
  assert.equal(dropbox.length, 2)
  const cron = await call({ method: "GET", url: "/api/member-archive", headers: { host: "127.0.0.1:3955" } })
  assert.equal(cron.status, 200)
  assert.equal(cron.body.sent, 0)
  threads.push({ id: crypto.randomUUID(), email: "other@example.com", title: "Other", messages: [], updated_at: new Date().toISOString() })
  const deleted = await memberCall("delete")
  assert.equal(deleted.body.ok, true)
  assert.equal(threads.some((row) => row.email === "guest@example.com"), false)
  assert.equal(threads.some((row) => row.email === "other@example.com"), true)
  assert.equal(dropbox.length, 0)
  assert.equal(archives.length, 0)

  const portal = await call({
    url: "/api/billing",
    headers: { host: "127.0.0.1:3955", origin: "http://127.0.0.1:3955", cookie: authCookie() },
    body: JSON.stringify({ action: "portal" }),
  })
  assert.equal(portal.body.url, "https://billing.stripe.com/session/test")

  process.env.RESEND_API_KEY = "re_testkeyvalue"
  process.env.RESEND_FROM = "CPEXA <notes@example.com>"
  const contact = await call({
    url: "/api/contact",
    headers: { host: "127.0.0.1:3955", origin: "http://127.0.0.1:3955" },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", category: "Human assistance", message: "Please call me about the Houston workshop.", consent: true }),
  })
  assert.equal(contact.status, 200)
  assert.match(contact.body.reference, /^CPEXA-/)
  assert.match(mail.at(-1).text, new RegExp(contact.body.reference))
  assert.equal(workspace.some((row) => row.kind === "inquiry" && row.title === contact.body.reference), true)

  email = "owner@example.com"
  const step = await memberCall("step")
  assert.equal(step.body.sent, true)
  const code = (mail.at(-1).text.match(/\d{6}/) || [])[0]
  const cookies = step.headers["set-cookie"]
  const list = Array.isArray(cookies) ? cookies : [cookies]
  const challenge = list.find((item) => String(item).startsWith("cpexa_challenge=")).split(";")[0]
  const wrong = await memberCall("confirm", { code: "000000" }, { cookie: `${authCookie()}; ${challenge}` })
  assert.equal(wrong.body.confirmed, false)
  const confirmed = await memberCall("confirm", { code }, { cookie: `${authCookie()}; ${challenge}` })
  assert.equal(confirmed.body.confirmed, true)

  const page = await call({ method: "GET", url: "/about", headers: { host: "127.0.0.1:3955" } })
  assert.equal(page.status, 200)
  assert.match(String(page.body), /About/)
  await memberApi.countView("/about")
  const summary = await memberApi.visitSummary()
  assert.ok(summary.some((row) => row.path === "/about" && row.views >= 1))

  console.log("member checks passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
