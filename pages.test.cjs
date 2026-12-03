const assert = require("node:assert/strict")
const fs = require("node:fs")
const { Readable } = require("node:stream")

delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.SUPABASE_SERVICE_ROLE_KEY
delete process.env.STAFF_ACCESS

const handler = require("./server.cjs")
const pages = require("./pages.cjs")

process.env.SUPABASE_URL = "https://abcdefghijklmnop.supabase.co"
process.env.SUPABASE_ANON_KEY = "abcdefghijklmnopqrstuvwxyz012345"
process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.service.role"
process.env.STAFF_ACCESS = "owner:owner@example.com,editor:editor@example.com,reviewer:reviewer@example.com"

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = raw.method || "POST"
  req.url = raw.url || "/api/pages"
  req.headers = raw.headers || {}
  let body = ""
  const res = {
    statusCode: 0,
    writableEnded: false,
    setHeader() {},
    end(chunk) {
      body += chunk || ""
      this.writableEnded = true
    },
  }
  return new Promise((resolve, reject) => {
    Promise.resolve(handler(req, res))
      .then(() => resolve({ status: res.statusCode, text: body, body: body.startsWith("{") || body.startsWith("[") ? JSON.parse(body) : null }))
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
    cookie: email ? cookie() : "",
    "x-user-email": email || "",
  }
}

function post(action, email, extra = {}) {
  return call({ headers: headers(email), body: JSON.stringify({ action, ...extra }) })
}

async function main() {
  const sql = fs.readFileSync("supabase/marketing-pages.sql", "utf8")
  assert.match(sql, /revoke all on table public.marketing_pages from anon, authenticated/)
  assert.match(sql, /published_content is not null/)
  const grant = sql.slice(sql.indexOf("grant select"), sql.indexOf(") on public.marketing_pages"))
  assert.equal(grant.includes("draft_"), false)

  const script = pages.validateContent({
    content: [{ type: "Hero", props: { id: "Hero-1", heading: "<script>alert(1)</script>", tone: "navy", motion: "still" } }],
  })
  assert.equal(script.ok, false)
  assert.match(script.message, /plain text/)
  const link = structuredClone(pages.examplePage)
  link.content[0].props.buttonLink = "javascript:alert(1)"
  assert.equal(pages.validateContent(link).ok, false)

  const table = []
  let email = "owner@example.com"
  const originalFetch = global.fetch
  global.fetch = async (url, options = {}) => {
    const target = String(url)
    if (target.includes("/auth/v1/user")) return { ok: true, status: 200, async json() { return { email } } }
    if (!target.includes("/rest/v1/marketing_pages")) throw new Error(target)
    const method = options.method || "GET"
    if (method === "POST") {
      const row = JSON.parse(options.body)
      if (table.some((item) => item.draft_slug === row.draft_slug || item.published_slug === row.draft_slug)) {
        return { ok: false, status: 409, async json() { return { code: "23505" } } }
      }
      table.push(row)
      return { ok: true, status: 201, async json() { return [row] } }
    }
    if (method === "PATCH") {
      const row = JSON.parse(options.body)
      const id = (target.match(/id=eq\.([^&]+)/) || [])[1]
      const revision = Number((target.match(/draft_revision=eq\.(\d+)/) || [])[1])
      const current = table.find((item) => item.id === id && item.draft_revision === revision)
      if (!current) return { ok: true, status: 200, async json() { return [] } }
      if (table.some((item) => item.id !== id && (item.draft_slug === row.draft_slug || item.published_slug === row.draft_slug))) {
        return { ok: false, status: 409, async json() { return { code: "23505" } } }
      }
      Object.assign(current, row)
      return { ok: true, status: 200, async json() { return [current] } }
    }
    const id = (target.match(/id=eq\.([^&]+)/) || [])[1]
    const draftSlug = decodeURIComponent((target.match(/draft_slug=eq\.([^&]+)/) || [])[1] || "")
    const publishedSlug = decodeURIComponent((target.match(/published_slug=eq\.([^&]+)/) || [])[1] || "")
    const rows = table.filter((item) => {
      if (id) return item.id === id
      if (draftSlug) return item.draft_slug === draftSlug
      if (publishedSlug) return item.published_slug === publishedSlug
      return true
    })
    return { ok: true, status: 200, async json() { return rows } }
  }

  assert.equal((await post("list")).status, 401)
  email = "member@example.com"
  assert.equal((await post("list", email)).status, 401)
  email = "reviewer@example.com"
  const reviewer = await post("create", email, { title: "Nope", slug: "nope" })
  assert.equal(reviewer.status, 403)
  assert.match(reviewer.body.message, /cannot edit/)

  email = "editor@example.com"
  const reserved = await post("create", email, { title: "Events", slug: "events", example: true })
  assert.equal(reserved.status, 400)
  assert.match(reserved.body.message, /current page/)
  const blocked = await post("create", email, { title: "Staff", slug: "staff" })
  assert.equal(blocked.status, 400)
  assert.match(blocked.body.message, /used by the site/)
  const messy = await post("create", email, { title: "Hello", slug: "Hello World" })
  assert.equal(messy.status, 400)
  assert.match(messy.body.message, /lowercase/)

  const created = await post("create", email, {
    title: "A workshop for the work ahead",
    slug: "workshop-ahead",
    seoTitle: "Workshop",
    seoDescription: "For program leaders.",
    example: true,
  })
  assert.equal(created.body.saved, true)
  const duplicate = await post("create", email, { title: "Another", slug: "workshop-ahead" })
  assert.equal(duplicate.status, 409)
  assert.match(duplicate.body.message, /already used/)

  const about = await call({ method: "GET", url: "/about", headers: { host: "127.0.0.1:3921" } })
  assert.equal(about.status, 200)
  assert.equal(about.text.includes("This page is not published."), false)

  const hidden = await call({ method: "GET", url: "/workshop-ahead", headers: { host: "127.0.0.1:3921" } })
  assert.equal(hidden.status, 404)
  assert.equal(hidden.text.includes("A workshop for the work ahead"), false)
  assert.match(hidden.text, /not published/)

  const preview = await call({ method: "GET", url: `/admin/pages/${created.body.id}/preview`, headers: headers(email) })
  assert.equal(preview.status, 200)
  assert.match(preview.text, /"preview":true/)
  assert.match(preview.text, /A workshop for the work ahead/)
  email = ""
  const locked = await call({ method: "GET", url: `/admin/pages/${created.body.id}/preview`, headers: headers("") })
  assert.equal(locked.status, 401)
  assert.equal(locked.text.includes("A workshop for the work ahead"), false)

  email = "editor@example.com"
  const read = await post("read", email, { id: created.body.id })
  assert.equal(read.body.revision, 1)
  const content = structuredClone(read.body.content)
  content.content[0].props.heading = "Published workshop headline"
  const published = await post("publish", email, {
    id: created.body.id,
    revision: 1,
    title: read.body.title,
    slug: read.body.slug,
    seoTitle: "Workshop",
    seoDescription: "For program leaders.",
    content,
  })
  assert.equal(published.body.saved, true)
  assert.equal(published.body.published, true)

  const live = await call({ method: "GET", url: "/workshop-ahead", headers: { host: "127.0.0.1:3921" } })
  assert.equal(live.status, 200)
  assert.match(live.text, /Published workshop headline/)
  assert.match(live.text, /<title>Workshop<\/title>/)
  assert.equal(live.text.includes("editor@example.com"), false)
  assert.equal(live.text.includes("draft_content"), false)

  content.content[0].props.heading = "A private draft heading"
  const drafted = await post("save", email, {
    id: created.body.id,
    revision: published.body.revision,
    title: read.body.title,
    slug: read.body.slug,
    seoTitle: "Workshop",
    seoDescription: "For program leaders.",
    content,
  })
  assert.equal(drafted.body.saved, true)
  assert.equal(drafted.body.published, false)
  const stillLive = await call({ method: "GET", url: "/workshop-ahead", headers: { host: "127.0.0.1:3921" } })
  assert.match(stillLive.text, /Published workshop headline/)
  assert.equal(stillLive.text.includes("A private draft heading"), false)

  const stale = await post("save", email, {
    id: created.body.id,
    revision: 1,
    title: read.body.title,
    slug: read.body.slug,
    seoTitle: "Workshop",
    seoDescription: "For program leaders.",
    content,
  })
  assert.equal(stale.status, 409)
  assert.match(stale.body.message, /newer draft/)
  const kept = await post("read", email, { id: created.body.id })
  assert.equal(kept.body.content.content[0].props.heading, "A private draft heading")

  const evil = structuredClone(kept.body.content)
  evil.content[0].props.buttonLink = "javascript:alert(1)"
  const rejected = await post("save", email, {
    id: created.body.id,
    revision: kept.body.revision,
    title: kept.body.title,
    slug: kept.body.slug,
    seoTitle: "Workshop",
    seoDescription: "For program leaders.",
    content: evil,
  })
  assert.equal(rejected.status, 400)
  assert.match(rejected.body.message, /https link/)

  const listed = await post("list", email)
  assert.equal(listed.body.site.some((page) => page.slug === "about" && page.path === "/about"), true)
  const opened = await post("site", email, { slug: "about" })
  assert.equal(opened.body.slug, "about")
  assert.equal(opened.body.path, "/about")
  assert.match(opened.body.content.content[0].props.heading, /better programs/)
  const current = await call({ method: "GET", url: "/about", headers: { host: "127.0.0.1:3921" } })
  assert.match(current.text, /ed-story/)

  const made = await post("create", email, { site: true, title: "About CPEXA", slug: "about", seoTitle: "About CPEXA", seoDescription: "The people behind better programs." })
  assert.equal(made.body.saved, true)
  const aboutContent = structuredClone(opened.body.content)
  aboutContent.content[0].props.heading = "Published about heading"
  const aboutLive = await post("publish", email, {
    id: made.body.id,
    revision: 1,
    title: "About CPEXA",
    slug: "about",
    seoTitle: "About CPEXA",
    seoDescription: "The people behind better programs.",
    content: aboutContent,
  })
  assert.equal(aboutLive.body.saved, true)
  const replaced = await call({ method: "GET", url: "/about", headers: { host: "127.0.0.1:3921" } })
  assert.equal(replaced.status, 200)
  assert.match(replaced.text, /Published about heading/)
  assert.equal(replaced.text.includes("ed-story"), false)
  aboutContent.content[0].props.heading = "A private about draft"
  const aboutDraft = await post("save", email, {
    id: made.body.id,
    revision: aboutLive.body.revision,
    title: "About CPEXA",
    slug: "about",
    seoTitle: "About CPEXA",
    seoDescription: "The people behind better programs.",
    content: aboutContent,
  })
  assert.equal(aboutDraft.body.saved, true)
  const aboutStill = await call({ method: "GET", url: "/about", headers: { host: "127.0.0.1:3921" } })
  assert.match(aboutStill.text, /Published about heading/)
  assert.equal(aboutStill.text.includes("A private about draft"), false)
  const restored = await post("unpublish", email, { id: made.body.id, revision: aboutDraft.body.revision })
  assert.equal(restored.body.saved, true)
  const original = await call({ method: "GET", url: "/about", headers: { host: "127.0.0.1:3921" } })
  assert.match(original.text, /ed-story/)
  assert.equal(original.text.includes("Published about heading"), false)
  const home = await call({ method: "GET", url: "/", headers: { host: "127.0.0.1:3921" } })
  assert.match(home.text, /Expertise/)

  global.fetch = originalFetch
  console.log("pages tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
