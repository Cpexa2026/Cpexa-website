const assert = require("node:assert/strict")
const { Readable } = require("node:stream")

delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.STRIPE_SECRET_KEY
delete process.env.RESEND_API_KEY
delete process.env.TICKETTAILOR_API_KEY
delete process.env.STAFF_ACCESS

const handler = require("./server.cjs")
const events = require("./events.cjs")

process.env.SUPABASE_URL = "https://abcdefghijklmnop.supabase.co"
process.env.SUPABASE_ANON_KEY = "abcdefghijklmnopqrstuvwxyz012345"
process.env.STAFF_ACCESS = "owner:owner@example.com,editor:editor@example.com,reviewer:reviewer@example.com"

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = raw.method || "POST"
  req.url = raw.url || "/api/staff"
  req.headers = raw.headers || {}
  let body = ""
  const sent = {}
  const res = {
    statusCode: 0,
    writableEnded: false,
    setHeader(name, value) {
      sent[String(name).toLowerCase()] = value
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
        text: body,
        headers: sent,
        body: body.startsWith("{") || body.startsWith("[") ? JSON.parse(body) : null,
      }))
      .catch(reject)
  })
}

function cookie() {
  const value = Buffer.from(JSON.stringify({ access: "live-access", refresh: "live-refresh" })).toString("base64url")
  return `cpexa_auth=${value}`
}

function headers(email) {
  return {
    host: "127.0.0.1:3921",
    origin: "http://127.0.0.1:3921",
    "x-forwarded-proto": "http",
    cookie: cookie(),
    "x-user-email": email,
  }
}

async function post(action, email, extra = {}) {
  return call({
    headers: headers(email),
    body: JSON.stringify({ action, ...extra }),
  })
}

async function main() {
  const originalFetch = global.fetch
  let email = "owner@example.com"
  global.fetch = async (url) => {
    const target = String(url)
    if (target.includes("/auth/v1/user")) return { ok: true, status: 200, async json() { return { email } } }
    if (target.includes("/v1/subscriptions")) {
      return { ok: true, status: 200, async json() { return { data: [{ status: "active", customer: { id: "cus_secret", email: "member@example.com" } }] } } }
    }
    if (target.includes("/emails/4ef9a417-02e9-4d39-ad75-9611e0fcc33c")) {
      return { ok: true, status: 200, async json() { return { subject: "CPEXA website: Membership", text: "Name: Member Example\nReply email: member@example.com\n\nHow do I join?\n", created_at: "2026-12-02T00:00:00.000Z" } } }
    }
    if (target.includes("api.resend.com/emails")) {
      return { ok: true, status: 200, async json() { return { data: [
        { id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c", subject: "CPEXA website: Membership", created_at: "2026-12-02T00:00:00.000Z", last_event: "delivered" },
        { id: "11111111-1111-1111-1111-111111111111", subject: "Private mailbox note", created_at: "2026-12-02T00:00:00.000Z", last_event: "delivered" },
      ] } } }
    }
    if (target.includes("api.tickettailor.com")) {
      return { ok: true, status: 200, async json() { return { data: [{ id: "ev_9", status: "published", name: "Houston Workshop", start: { date: "2027-06-01" }, checkout_url: "https://www.tickettailor.com/checkout/secret" }] } } }
    }
    throw new Error(`unexpected ${target}`)
  }

  const signedOut = await call({
    headers: { host: "127.0.0.1:3921", origin: "http://127.0.0.1:3921" },
    body: JSON.stringify({ action: "overview" }),
  })
  assert.equal(signedOut.status, 401)

  email = "member@example.com"
  const stranger = await post("members", email)
  assert.equal(stranger.status, 401)

  email = "reviewer@example.com"
  const blocked = await post("members", email)
  assert.equal(blocked.status, 403)

  process.env.STRIPE_SECRET_KEY = "sk_test_1234567890abcd"
  process.env.RESEND_API_KEY = "re_testkeyvalue"
  email = "owner@example.com"
  const roster = await post("members", email)
  assert.equal(roster.status, 200)
  assert.equal(roster.body.rows[0].email, "member@example.com")
  assert.equal(roster.body.rows[0].status, "active")
  assert.equal(JSON.stringify(roster.body).includes("cus_secret"), false)

  email = "reviewer@example.com"
  const notes = await post("inquiries", email)
  assert.equal(notes.body.rows.length, 1)
  assert.equal(notes.body.rows[0].subject, "CPEXA website: Membership")
  const one = await post("inquiries", email, { id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" })
  assert.match(one.body.message, /How do I join/)
  const hidden = await post("inquiries", email, { id: "11111111-1111-1111-1111-111111111111" })
  assert.equal(hidden.status, 404)

  events.resetEventsCache()
  process.env.TICKETTAILOR_API_KEY = "sk_testkey123"
  email = "editor@example.com"
  const listed = await post("events", email)
  assert.equal(listed.body.rows[0].name, "Houston Workshop")
  assert.equal(JSON.stringify(listed.body).includes("secret"), false)
  const deniedEvents = await post("staff", email)
  assert.equal(deniedEvents.status, 403)

  email = "owner@example.com"
  const offline = await post("save", email, { kind: "page", id: "about", title: "About CPEXA", status: "draft" })
  assert.equal(offline.status, 200)
  assert.equal(offline.body.saved, false)

  const table = []
  const invites = []
  process.env.SUPABASE_URL = "https://abcdefghijklmnop.supabase.co"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.service.role"
  require("./workspace.cjs").resetWorkspaceCache()
  global.fetch = async (url, options = {}) => {
    const target = String(url)
    if (target.includes("/auth/v1/invite")) {
      const sent = JSON.parse(options.body)
      invites.push({ email: sent.email, redirect: sent.redirect_to, password: sent.password, authorization: options.headers.Authorization })
      if (sent.email === "extra@example.com") return { ok: false, status: 422, async json() { return { msg: "A user with this email address has already been registered" } } }
      return { ok: true, status: 200, async json() { return { id: "user-1" } } }
    }
    if (target.includes("/auth/v1/user")) return { ok: true, status: 200, async json() { return { email } } }
    if (target.includes("/storage/v1/")) return { ok: true, status: 200, async json() { return {} } }
    if (!target.includes("/rest/v1/staff_workspace")) throw new Error(target)
    const method = options.method || "GET"
    if (method === "POST") {
      const row = JSON.parse(options.body)
      const index = table.findIndex((item) => item.kind === row.kind && item.id === row.id)
      if (index >= 0) table[index] = row
      else table.push(row)
      return { ok: true, status: 201, async json() { return [row] } }
    }
    if (method === "DELETE") {
      const id = decodeURIComponent(target.split("id=eq.")[1] || "")
      const kind = (target.match(/kind=eq\.([a-z]+)/) || [])[1]
      for (let index = table.length - 1; index >= 0; index -= 1) {
        if (table[index].kind === kind && table[index].id === id) table.splice(index, 1)
      }
      return { ok: true, status: 200, async json() { return [] } }
    }
    if (target.includes("id=eq.")) {
      const id = decodeURIComponent(target.split("id=eq.")[1].split("&")[0])
      return { ok: true, status: 200, async json() { return table.filter((item) => item.kind === "staff" && item.id === id) } }
    }
    if (target.includes("status=eq.published")) {
      return { ok: true, status: 200, async json() { return table.filter((item) => item.status === "published") } }
    }
    const kind = (target.match(/kind=eq\.([a-z]+)/) || [])[1]
    return { ok: true, status: 200, async json() { return table.filter((item) => item.kind === kind) } }
  }

  email = "reviewer@example.com"
  const blockedSave = await post("save", email, { kind: "page", id: "home", title: "New home", status: "published" })
  assert.equal(blockedSave.status, 403)
  email = "editor@example.com"
  const deniedAnswer = await post("save", email, { kind: "answer", title: "Nope", body: "This answer should not publish.", status: "published" })
  assert.equal(deniedAnswer.status, 403)
  const saved = await post("save", email, { kind: "page", id: "home", title: "Expertise that moves", body: "A published deck.", status: "published" })
  assert.equal(saved.body.saved, true)
  assert.equal(saved.body.row.updated_by, undefined)
  email = "editor@example.com"
  const editorAccount = await post("save", email, { kind: "staff", id: "nope@example.com", extra: "editor", title: "Nope" })
  assert.equal(editorAccount.status, 403)
  assert.equal(invites.length, 0)
  email = "owner@example.com"
  const answer = await post("save", email, { kind: "answer", title: "Card controls", body: "Every program needs a written policy for purchases.", status: "published" })
  assert.equal(answer.body.saved, true)
  const added = await post("save", email, { kind: "staff", id: "extra@example.com", extra: "editor", title: "Ada Editor" })
  assert.equal(added.body.saved, true)
  assert.match(added.body.message, /already has an account/)
  assert.equal(invites[0].email, "extra@example.com")
  assert.equal(invites[0].password, undefined)
  assert.match(invites[0].authorization, /^Bearer eyJ/)
  assert.equal(invites[0].redirect, "http://127.0.0.1:3921/reset-password")
  const hostLocked = await post("remove", email, { kind: "staff", id: "owner@example.com" })
  assert.equal(hostLocked.status, 400)
  const invited = await post("save", email, { kind: "staff", id: "new1@example.com", extra: "reviewer", title: "New Reviewer" })
  assert.equal(invited.body.saved, true)
  assert.match(invited.body.message, /set a password/)
  const full = await post("save", email, { kind: "staff", id: "new2@example.com", extra: "reviewer", title: "new2@example.com" })
  assert.equal(full.status, 400)
  const removed = await post("remove", email, { kind: "staff", id: "new1@example.com" })
  assert.equal(removed.body.saved, true)
  const role = await require("./account.cjs").assignedRole("extra@example.com")
  assert.equal(role, "editor")
  const content = await call({ method: "GET", url: "/api/content", headers: { host: "127.0.0.1:3921" } })
  assert.equal(content.body.storage, "ready")
  assert.equal(content.body.pages.home.title, "Expertise that moves")
  assert.equal(JSON.stringify(content.body).includes("extra@example.com"), false)
  assert.equal(JSON.stringify(content.body).includes("written policy"), false)
  const published = await require("./workspace.cjs").published()
  assert.equal(published.answers[0].answer.includes("written policy"), true)
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString("base64")
  email = "reviewer@example.com"
  assert.equal((await post("image", email, { folder: "pages", data: jpeg })).status, 403)
  email = "editor@example.com"
  assert.match((await post("image", email, { folder: "pages", data: Buffer.from("not-a-photo").toString("base64") })).body.message, /JPEG/)
  const photo = await post("image", email, { folder: "pages", data: jpeg })
  assert.match(photo.body.url, /\/site-media\/pages\//)
  const owned = await post("content", email)
  assert.deepEqual(owned.body.pages.map((page) => page.id), ["events", "expert", "contact"])
  assert.match(owned.body.note, /Contact, Events, and Ask/)
  assert.equal((await post("save", email, { kind: "page", id: "about", title: "About the work", body: "A new about paragraph.", image: photo.body.url, status: "published" })).body.saved, true)
  assert.equal((await post("save", email, { kind: "page", id: "contact", title: "Staff contact headline", body: "Staff contact text.", image: photo.body.url, status: "published" })).body.saved, true)
  assert.equal((await post("save", email, { kind: "page", id: "events", title: "Staff events headline", body: "Staff events text.", status: "published" })).body.saved, true)
  assert.equal((await post("save", email, { kind: "page", id: "expert", title: "Staff ask headline", body: "Staff ask text.", status: "published" })).body.saved, true)
  assert.equal((await post("save", email, { kind: "page", id: "about", title: "About the work", body: "A new about paragraph.", image: "https://evil.example/a.jpg", status: "published" })).status, 400)
  assert.equal((await post("save", email, { kind: "event", title: "Spring forum", body: "A conversation for program leaders.", checkout: "https://evil.example/tickets", status: "published" })).status, 400)
  assert.equal((await post("save", email, { kind: "event", title: "Spring forum", body: "A conversation for program leaders.", date: "2027-04-12", image: photo.body.url, checkout: "https://www.tickettailor.com/checkout/view-event/1", status: "published" })).body.saved, true)
  require("./workspace.cjs").resetWorkspaceCache()
  const built = await call({ method: "GET", url: "/api/content", headers: { host: "127.0.0.1:3921" } })
  assert.equal(built.body.pages.about.deck, "A new about paragraph.")
  assert.match(built.body.pages.about.image, /site-media/)
  assert.equal(built.body.pages.contact.title, "Staff contact headline")
  assert.equal(built.body.pages.contact.deck, "Staff contact text.")
  assert.match(built.body.pages.contact.image, /site-media/)
  assert.equal(built.body.pages.events.title, "Staff events headline")
  assert.equal(built.body.pages.events.deck, "Staff events text.")
  assert.equal(built.body.pages.expert.title, "Staff ask headline")
  assert.equal(built.body.pages.expert.deck, "Staff ask text.")
  assert.equal(built.body.events[0].name, "Spring forum")
  const contactPage = await call({ method: "GET", url: "/contact", headers: { host: "127.0.0.1:3921" } })
  assert.match(contactPage.text, /inquiryForm/)
  assert.match(contactPage.text, /Design pages such as Home, About, and Membership/)
  assert.equal(contactPage.headers["cache-control"], "no-store")
  const eventsPage = await call({ method: "GET", url: "/events", headers: { host: "127.0.0.1:3921" } })
  assert.match(eventsPage.text, /event-stack/)
  const askPage = await call({ method: "GET", url: "/ask", headers: { host: "127.0.0.1:3921" } })
  assert.match(askPage.text, /workspaceSlot/)
  assert.equal(built.body.events[0].summary, "A conversation for program leaders.")
  assert.match(built.body.events[0].checkout, /tickettailor\.com/)

  global.fetch = originalFetch
  console.log("staff tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
