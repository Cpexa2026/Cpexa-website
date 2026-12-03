const fs = require("node:fs")
const path = require("node:path")
const crypto = require("node:crypto")

const examplePage = require("./builder/example-page.json")
const sitePages = require("./builder/site-pages.json")
const protectedRoutes = require("./builder/src/protected-routes.json")

const SIGN_IN = "Sign in with an assigned staff account."
const DENIED = "This staff role cannot edit marketing pages."
const CLOSED = "The page editor is only available on this site."
const STORAGE = "Page storage is not connected yet. Run supabase/marketing-pages.sql on the Supabase project."
const WRITERS = new Set(["owner", "editor"])
const RESERVED = new Set([
  "about", "account", "admin", "api", "ask", "billing", "consulting", "contact", "conversations",
  "dashboard", "events", "expert", "gallery", "home", "join", "login", "members", "membership",
  "pages", "privacy", "recordings", "recovery", "reset-password", "resources", "signup",
  "sign-in", "staff", "terms", "training", "watch",
])
const TYPES = new Set(["Hero", "RichText", "ImageText", "Video", "FAQ", "CTA"])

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

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character])
}

function plain(value, max, multiline) {
  const text = String(value ?? "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  if (/[<>]/.test(text)) return { ok: false, message: "Use plain text. HTML is not published." }
  const cleaned = multiline ? text.trim() : text.replace(/\s+/g, " ").trim()
  if (cleaned.length > max) return { ok: false, message: "That field is too long." }
  return { ok: true, value: cleaned }
}

function safeUrl(value, label) {
  const text = String(value || "").trim()
  if (!text) return { ok: true, value: "" }
  if (/[<>\s]/.test(text)) return { ok: false, message: `${label} is not an allowed link.` }
  if (text.startsWith("/") && !text.startsWith("//") && /^\/[A-Za-z0-9/_-]{0,160}$/.test(text)) {
    return { ok: true, value: text }
  }
  let url
  try {
    url = new URL(text)
  } catch {
    return { ok: false, message: `${label} is not an allowed link.` }
  }
  if (url.protocol === "https:" || url.protocol === "mailto:" || url.protocol === "tel:") {
    return { ok: true, value: url.toString() }
  }
  return { ok: false, message: "Use an https link, a mailto link, or a page on this site." }
}

function imageUrl(value) {
  const text = String(value || "").trim()
  if (!text) return { ok: true, value: "" }
  let url
  try {
    url = new URL(text)
  } catch {
    return { ok: false, message: "Use an https address for the image." }
  }
  if (url.protocol !== "https:") return { ok: false, message: "Use an https address for the image." }
  return { ok: true, value: url.toString() }
}

function choice(value, allowed, message) {
  return allowed.includes(value) ? { ok: true, value } : { ok: false, message }
}

function siteBySlug(slug) {
  return sitePages.find((page) => page.slug === slug) || null
}

function siteByPath(pathname) {
  const value = pathname && pathname !== "" ? pathname : "/"
  return sitePages.find((page) => page.path === value) || null
}

function protectedSlug(slug) {
  const value = String(slug || "").trim().toLowerCase()
  return protectedRoutes.routes.some((route) => route.slug === value)
}

function protectedPath(pathname) {
  const site = siteByPath(pathname)
  return Boolean(site && protectedSlug(site.slug))
}

function protectedRoute(slug) {
  const value = String(slug || "").trim().toLowerCase()
  if (protectedSlug(value)) return true
  const site = siteBySlug(value)
  return Boolean(site && protectedPath(site.path))
}

function protectedStaffIds() {
  return protectedRoutes.routes.map((route) => route.staff)
}

function protectedMessage() {
  return protectedRoutes.publishMessage
}

function slugOf(value, options = {}) {
  const slug = String(value || "").trim().toLowerCase()
  if (!slug) return { ok: false, message: "Add a page address." }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 48) {
    return { ok: false, message: "Use lowercase letters, numbers, and hyphens, such as spring-workshop." }
  }
  if (siteBySlug(slug)) {
    return options.site
      ? { ok: true, value: slug }
      : { ok: false, message: "That address is a current page. Open it from the page list." }
  }
  if (RESERVED.has(slug)) return { ok: false, message: "That address is used by the site. Choose another." }
  return { ok: true, value: slug }
}

function section(block) {
  if (!block || typeof block !== "object" || Array.isArray(block)) return { ok: false, message: "A section on this page is not valid." }
  if (!TYPES.has(block.type)) return { ok: false, message: "That section is not available on marketing pages." }
  const props = block.props
  if (!props || typeof props !== "object" || Array.isArray(props)) return { ok: false, message: "A section on this page is not valid." }
  const id = String(props.id || "")
  if (!/^[A-Za-z][A-Za-z0-9-]{0,48}$/.test(id)) return { ok: false, message: "A section on this page is not valid." }
  const field = (name, max, multiline = false) => plain(props[name], max, multiline)
  if (block.type === "Hero") {
    const eyebrow = field("eyebrow", 40)
    const heading = field("heading", 120)
    const text = field("text", 400)
    const image = imageUrl(props.image)
    const alt = field("alt", 160)
    const buttonLabel = field("buttonLabel", 40)
    const buttonLink = safeUrl(props.buttonLink, "The button link")
    const tone = choice(props.tone, ["navy", "paper"], "Choose a hero color.")
    const motion = choice(props.motion, ["still", "rise"], "Choose a hero motion.")
    for (const item of [eyebrow, heading, text, image, alt, buttonLabel, buttonLink, tone, motion]) {
      if (!item.ok) return item
    }
    if (image.value && !alt.value) return { ok: false, message: "Add alt text for the hero image." }
    if (!heading.value) return { ok: false, message: "Add a heading." }
    return { ok: true, value: { type: "Hero", props: { id, eyebrow: eyebrow.value, heading: heading.value, text: text.value, image: image.value, alt: alt.value, buttonLabel: buttonLabel.value, buttonLink: buttonLink.value, tone: tone.value, motion: motion.value } } }
  }
  if (block.type === "RichText") {
    const heading = field("heading", 120)
    const text = field("text", 4000, true)
    const width = choice(props.width, ["narrow", "wide"], "Choose a text width.")
    for (const item of [heading, text, width]) if (!item.ok) return item
    if (!text.value) return { ok: false, message: "Add the rich text." }
    return { ok: true, value: { type: "RichText", props: { id, heading: heading.value, text: text.value, width: width.value } } }
  }
  if (block.type === "ImageText") {
    const heading = field("heading", 120)
    const text = field("text", 800, true)
    const image = imageUrl(props.image)
    const alt = field("alt", 160)
    const buttonLabel = field("buttonLabel", 40)
    const buttonLink = safeUrl(props.buttonLink, "The button link")
    const imageSide = choice(props.imageSide, ["left", "right"], "Choose which side the image sits on.")
    for (const item of [heading, text, image, alt, buttonLabel, buttonLink, imageSide]) if (!item.ok) return item
    if (image.value && !alt.value) return { ok: false, message: "Add alt text for the image." }
    if (!heading.value) return { ok: false, message: "Add a heading." }
    return { ok: true, value: { type: "ImageText", props: { id, heading: heading.value, text: text.value, image: image.value, alt: alt.value, buttonLabel: buttonLabel.value, buttonLink: buttonLink.value, imageSide: imageSide.value } } }
  }
  if (block.type === "Video") {
    const heading = field("heading", 120)
    const text = field("text", 300)
    const provider = choice(props.provider, ["youtube", "vimeo"], "Choose YouTube or Vimeo.")
    for (const item of [heading, text, provider]) if (!item.ok) return item
    const videoId = String(props.videoId || "").trim()
    const validId = provider.value === "youtube" ? /^[A-Za-z0-9_-]{6,20}$/.test(videoId) : /^[0-9]{6,12}$/.test(videoId)
    if (!validId) return { ok: false, message: "Use a YouTube or Vimeo video id. Paste the id, not an embed code." }
    return { ok: true, value: { type: "Video", props: { id, heading: heading.value, text: text.value, provider: provider.value, videoId } } }
  }
  const heading = field("heading", 120)
  if (!heading.ok) return heading
  if (block.type === "FAQ") {
    if (!Array.isArray(props.items) || props.items.length < 1 || props.items.length > 12) {
      return { ok: false, message: "Add between 1 and 12 questions." }
    }
    const items = []
    for (const item of props.items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false, message: "A question on this page is not valid." }
      const question = plain(item.question, 160)
      const answer = plain(item.answer, 800, true)
      if (!question.ok || !answer.ok) return question.ok ? answer : question
      if (!question.value || !answer.value) return { ok: false, message: "Each question needs an answer." }
      items.push({ question: question.value, answer: answer.value })
    }
    if (!heading.value) return { ok: false, message: "Add a heading." }
    return { ok: true, value: { type: "FAQ", props: { id, heading: heading.value, items } } }
  }
  const text = field("text", 300)
  const buttonLabel = field("buttonLabel", 40)
  const buttonLink = safeUrl(props.buttonLink, "The button link")
  const tone = choice(props.tone, ["navy", "gold"], "Choose a banner color.")
  for (const item of [text, buttonLabel, buttonLink, tone]) if (!item.ok) return item
  if (!heading.value || !buttonLabel.value || !buttonLink.value) return { ok: false, message: "The closing banner needs a heading, a button label, and a link." }
  return { ok: true, value: { type: "CTA", props: { id, heading: heading.value, text: text.value, buttonLabel: buttonLabel.value, buttonLink: buttonLink.value, tone: tone.value } } }
}

function validateContent(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, message: "The page content is not valid." }
  if (input.zones && (typeof input.zones !== "object" || Object.keys(input.zones).length)) {
    return { ok: false, message: "Nested zones are not used on marketing pages." }
  }
  if (!Array.isArray(input.content) || input.content.length > 40) return { ok: false, message: "Use 40 sections or fewer." }
  const content = []
  for (const block of input.content) {
    const cleaned = section(block)
    if (!cleaned.ok) return cleaned
    content.push(cleaned.value)
  }
  const encoded = JSON.stringify({ root: { props: {} }, content })
  if (encoded.length > 100000) return { ok: false, message: "That page is too large." }
  return { ok: true, value: { root: { props: {} }, content } }
}

function metadataOf(body, options = {}) {
  const title = plain(body && body.title, 120)
  const slug = slugOf(body && body.slug, options)
  const seoTitle = plain(body && body.seoTitle, 70)
  const seoDescription = plain(body && body.seoDescription, 160)
  for (const item of [title, slug, seoTitle, seoDescription]) if (!item.ok) return item
  if (title.value.length < 2) return { ok: false, message: "Add a page title." }
  return { ok: true, value: { title: title.value, slug: slug.value, seoTitle: seoTitle.value, seoDescription: seoDescription.value } }
}

async function request(method, query, body) {
  const response = await fetch(`${supabaseUrl()}/rest/v1/${query}`, {
    method,
    headers: {
      apikey: serviceKey(),
      Authorization: `Bearer ${serviceKey()}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) return { ok: false, status: response.status, payload, rows: [] }
  return { ok: true, status: response.status, payload, rows: Array.isArray(payload) ? payload : [] }
}

async function slugTaken(slug, id) {
  const drafts = await request("GET", `marketing_pages?draft_slug=eq.${encodeURIComponent(slug)}&select=id`)
  const lives = await request("GET", `marketing_pages?published_slug=eq.${encodeURIComponent(slug)}&select=id`)
  if (!drafts.ok || !lives.ok) return { ok: false, message: STORAGE }
  const ids = new Set(drafts.rows.concat(lives.rows).map((row) => row.id))
  ids.delete(id)
  return { ok: true, taken: ids.size > 0 }
}

function draftView(row) {
  const site = siteBySlug(row.draft_slug)
  return {
    id: row.id,
    revision: row.draft_revision,
    title: row.draft_title,
    slug: row.draft_slug,
    seoTitle: row.draft_seo_title,
    seoDescription: row.draft_seo_description,
    content: row.draft_content,
    published: Boolean(row.published_slug),
    liveSlug: row.published_slug || "",
    site: Boolean(site),
    path: site ? site.path : `/${row.draft_slug}`,
    locked: protectedSlug(row.draft_slug),
  }
}

function siteStarter(site) {
  return {
    id: "",
    revision: 0,
    title: site.title,
    slug: site.slug,
    seoTitle: site.seoTitle,
    seoDescription: site.seoDescription,
    content: site.content,
    published: false,
    liveSlug: "",
    site: true,
    path: site.path,
    locked: protectedSlug(site.slug),
  }
}

async function handlePages(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: CLOSED })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "The page editor could not read that request." })
  }
  const account = require("./account.cjs")
  let user
  try {
    user = await account.currentUser(req, res)
  } catch {
    return send(res, 200, { message: STORAGE })
  }
  const role = user && await account.assignedRole(user.email)
  if (!user || !role) return send(res, 401, { message: SIGN_IN })
  if (!WRITERS.has(role)) return send(res, 403, { message: DENIED })
  if (!ready()) return send(res, 200, { saved: false, connected: false, message: STORAGE })
  const action = body && body.action
  try {
    if (action === "list") return await listPages(res)
    if (action === "site") return await openSite(res, body.slug)
    if (action === "read") return await readPage(res, body.id)
    if (action === "create") return await createPage(res, user.email, body)
    if (action === "save" || action === "publish") return await writePage(res, user.email, action, body)
    if (action === "unpublish") return await unpublishPage(res, user.email, body)
  } catch {
    return send(res, 200, { saved: false, message: "That page could not be saved." })
  }
  return send(res, 400, { message: "The page editor could not read that request." })
}

function rowSummary(row) {
  const site = siteBySlug(row.draft_slug)
  return {
    id: row.id,
    title: row.draft_title,
    slug: row.draft_slug,
    path: site ? site.path : `/${row.draft_slug}`,
    liveSlug: row.published_slug || "",
    published: Boolean(row.published_slug),
    updatedAt: row.updated_at || "",
    site: Boolean(site),
  }
}

async function listPages(res) {
  const listed = await request("GET", "marketing_pages?select=id,draft_title,draft_slug,published_slug,published_at,updated_at&order=updated_at.desc&limit=50")
  const rows = listed.ok ? listed.rows : []
  const summaries = sitePages.map((page) => {
    const row = rows.find((item) => item.draft_slug === page.slug)
    return row ? rowSummary(row) : { id: "", title: page.title, slug: page.slug, path: page.path, liveSlug: "", published: false, updatedAt: "", site: true }
  })
  return send(res, 200, {
    connected: listed.ok,
    message: listed.ok ? "" : STORAGE,
    site: summaries.filter((page) => !protectedSlug(page.slug)),
    restore: summaries.filter((page) => protectedSlug(page.slug) && page.published),
    rows: rows.filter((row) => !siteBySlug(row.draft_slug)).map(rowSummary),
  })
}

async function openSite(res, slug) {
  const site = siteBySlug(String(slug || "").trim().toLowerCase())
  if (!site) return send(res, 404, { message: "That page is not on the list." })
  const found = await request("GET", `marketing_pages?draft_slug=eq.${encodeURIComponent(site.slug)}&select=id,draft_title,draft_slug,draft_seo_title,draft_seo_description,draft_content,draft_revision,published_slug&limit=1`)
  if (!found.ok) return send(res, 200, { ...siteStarter(site), message: STORAGE })
  if (!found.rows[0]) return send(res, 200, siteStarter(site))
  return send(res, 200, draftView(found.rows[0]))
}

async function readDraft(id) {
  if (!ready() || !/^[0-9a-f-]{36}$/i.test(String(id || ""))) return null
  const found = await request("GET", `marketing_pages?id=eq.${id}&select=id,draft_title,draft_slug,draft_seo_title,draft_seo_description,draft_content,draft_revision,published_slug&limit=1`)
  if (!found.ok || !found.rows[0]) return null
  return draftView(found.rows[0])
}

async function readPage(res, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return send(res, 404, { message: "That page is not on the list." })
  const found = await request("GET", `marketing_pages?id=eq.${id}&select=id,draft_title,draft_slug,draft_seo_title,draft_seo_description,draft_content,draft_revision,published_slug&limit=1`)
  if (!found.ok) return send(res, 200, { message: STORAGE })
  if (!found.rows[0]) return send(res, 404, { message: "That page is not on the list." })
  return send(res, 200, draftView(found.rows[0]))
}

async function createPage(res, email, body) {
  const site = body && body.site ? siteBySlug(String(body.slug || "").trim().toLowerCase()) : null
  const meta = metadataOf(body, { site: Boolean(site) })
  if (!meta.ok) return send(res, 400, { saved: false, message: meta.message })
  const content = validateContent(body.example && !site ? examplePage : { root: { props: {} }, content: [] })
  if (!content.ok) return send(res, 400, { saved: false, message: content.message })
  const taken = await slugTaken(meta.value.slug, "")
  if (!taken.ok) return send(res, 200, { saved: false, message: taken.message })
  if (taken.taken) return send(res, 409, { saved: false, message: "That address is already used by another page." })
  const id = crypto.randomUUID()
  const saved = await request("POST", "marketing_pages", {
    id,
    draft_title: meta.value.title,
    draft_slug: meta.value.slug,
    draft_seo_title: meta.value.seoTitle,
    draft_seo_description: meta.value.seoDescription,
    draft_content: content.value,
    draft_revision: 1,
    updated_by: email,
    updated_at: new Date().toISOString(),
  })
  if (!saved.ok) {
    if (saved.status === 409) return send(res, 409, { saved: false, message: "That address is already used by another page." })
    return send(res, 200, { saved: false, message: STORAGE })
  }
  return send(res, 200, { saved: true, id, revision: 1 })
}

async function writePage(res, email, action, body) {
  const id = String(body.id || "")
  const revision = Number(body.revision)
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(revision) || revision < 1) {
    return send(res, 400, { saved: false, message: "That page is not on the list." })
  }
  const existing = await request("GET", `marketing_pages?id=eq.${id}&select=draft_slug&limit=1`)
  if (!existing.ok) return send(res, 200, { saved: false, message: STORAGE })
  if (!existing.rows[0]) return send(res, 404, { saved: false, message: "That page is not on the list." })
  const site = siteBySlug(existing.rows[0].draft_slug)
  if (site && String(body.slug || "").trim().toLowerCase() !== site.slug) {
    return send(res, 400, { saved: false, message: "This page keeps its address." })
  }
  const meta = metadataOf(body, { site: Boolean(site) })
  if (!meta.ok) return send(res, 400, { saved: false, message: meta.message })
  if (action === "publish" && (protectedRoute(existing.rows[0].draft_slug) || protectedRoute(meta.value.slug))) {
    return send(res, 400, { saved: false, message: protectedMessage() })
  }
  const content = validateContent(body.content)
  if (!content.ok) return send(res, 400, { saved: false, message: content.message })
  if (action === "publish" && !content.value.content.length) return send(res, 400, { saved: false, message: "Add a section before publishing." })
  const taken = await slugTaken(meta.value.slug, id)
  if (!taken.ok) return send(res, 200, { saved: false, message: taken.message })
  if (taken.taken) return send(res, 409, { saved: false, message: "That address is already used by another page." })
  const next = revision + 1
  const row = {
    draft_title: meta.value.title,
    draft_slug: meta.value.slug,
    draft_seo_title: meta.value.seoTitle,
    draft_seo_description: meta.value.seoDescription,
    draft_content: content.value,
    draft_revision: next,
    updated_by: email,
    updated_at: new Date().toISOString(),
  }
  if (action === "publish") {
    row.published_title = meta.value.title
    row.published_slug = meta.value.slug
    row.published_seo_title = meta.value.seoTitle
    row.published_seo_description = meta.value.seoDescription
    row.published_content = content.value
    row.published_at = row.updated_at
  }
  const saved = await request("PATCH", `marketing_pages?id=eq.${id}&draft_revision=eq.${revision}`, row)
  if (!saved.ok) {
    if (saved.status === 409) return send(res, 409, { saved: false, message: "That address is already used by another page." })
    return send(res, 200, { saved: false, message: STORAGE })
  }
  if (!saved.rows[0]) {
    return send(res, 409, {
      saved: false,
      conflict: true,
      message: "A newer draft was saved in another session. Your unsaved edits are still in this editor.",
    })
  }
  return send(res, 200, { saved: true, revision: next, published: action === "publish", slug: meta.value.slug })
}

async function unpublishPage(res, email, body) {
  const id = String(body.id || "")
  const revision = Number(body.revision)
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(revision) || revision < 1) {
    return send(res, 400, { saved: false, message: "That page is not on the list." })
  }
  const next = revision + 1
  const saved = await request("PATCH", `marketing_pages?id=eq.${id}&draft_revision=eq.${revision}`, {
    published_title: null,
    published_slug: null,
    published_seo_title: null,
    published_seo_description: null,
    published_content: null,
    published_at: null,
    draft_revision: next,
    updated_by: email,
    updated_at: new Date().toISOString(),
  })
  if (!saved.ok) return send(res, 200, { saved: false, message: STORAGE })
  if (!saved.rows[0]) {
    return send(res, 409, {
      saved: false,
      conflict: true,
      message: "A newer draft was saved in another session. Your unsaved edits are still in this editor.",
    })
  }
  return send(res, 200, { saved: true, revision: next, published: false })
}

async function publishedPage(slug) {
  if (!ready()) return { connected: false, page: null }
  const found = await request("GET", `marketing_pages?published_slug=eq.${encodeURIComponent(slug)}&select=published_title,published_slug,published_seo_title,published_seo_description,published_content,published_at&limit=1`)
  if (!found.ok) return { connected: false, page: null }
  const row = found.rows[0]
  if (!row || !row.published_content || !row.published_slug) return { connected: true, page: null }
  return {
    connected: true,
    page: {
      title: row.published_title || "",
      slug: row.published_slug,
      seoTitle: row.published_seo_title || "",
      seoDescription: row.published_seo_description || "",
      content: row.published_content,
      publishedAt: row.published_at || "",
    },
  }
}

async function draftWaiting(slug) {
  if (!ready()) return { connected: false, waiting: false }
  const found = await request("GET", `marketing_pages?draft_slug=eq.${encodeURIComponent(slug)}&select=id,published_slug&limit=1`)
  if (!found.ok) return { connected: false, waiting: false }
  const row = found.rows[0]
  return { connected: true, waiting: Boolean(row && row.published_slug !== slug) }
}

function distPath(...parts) {
  return path.join(__dirname, "builder", "dist", ...parts)
}

function fillDocument(page) {
  const html = fs.readFileSync(distPath("public.html"), "utf8")
  const title = page.seoTitle || page.title || "CPEXA"
  const description = page.seoDescription || ""
  const payload = JSON.stringify({
    title: page.title,
    slug: page.slug,
    seoTitle: title,
    seoDescription: description,
    content: page.content,
    preview: Boolean(page.preview),
  }).replace(/</g, "\\u003c")
  return html
    .replace("PAGE_TITLE_TOKEN", escapeHtml(title))
    .replace("PAGE_DESCRIPTION_TOKEN", escapeHtml(description))
    .replace("PAGE_DATA_TOKEN", payload)
}

function editorDocument() {
  return fs.readFileSync(distPath("editor.html"))
}

function assetFile(pathname) {
  const name = pathname.slice("/admin/assets/".length)
  if (!/^[\w.-]+$/.test(name)) return null
  const file = distPath("assets", name)
  if (!file.startsWith(distPath("assets") + path.sep) || !fs.existsSync(file)) return null
  return file
}

module.exports = {
  RESERVED,
  siteByPath,
  siteBySlug,
  protectedSlug,
  protectedPath,
  protectedRoute,
  protectedStaffIds,
  protectedMessage,
  SIGN_IN,
  DENIED,
  STORAGE,
  ready,
  validateContent,
  handlePages,
  readDraft,
  publishedPage,
  draftWaiting,
  fillDocument,
  editorDocument,
  assetFile,
  examplePage,
}
