const PAGE_KEYS = ["home", "about", "membership", "consulting", "training", "events", "resources", "expert", "contact", "privacy", "terms"]
const KINDS = new Set(["page", "answer", "resource", "gallery", "inquiry", "staff"])
const ROLES = new Set(["owner", "editor", "reviewer"])
const INQUIRY_STATUS = new Set(["New", "Needs follow-up", "Closed"])
const CATEGORIES = new Set(["Program management", "Leadership", "Career growth"])
const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i

const cache = { at: 0, rows: null }

function resetWorkspaceCache() {
  cache.at = 0
  cache.rows = null
}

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

function textOf(value, max) {
  return String(value || "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
}

function slug(value) {
  const text = textOf(value, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
  return text.length >= 2 ? text : ""
}

function clean(row) {
  if (!row) return null
  return {
    kind: textOf(row.kind, 20),
    id: textOf(row.id, 120),
    title: textOf(row.title, 160),
    body: textOf(row.body, 2000),
    status: row.status === "published" ? "published" : "draft",
    extra: textOf(row.extra, 80),
  }
}

function recordId(input) {
  const kind = textOf(input && input.kind, 20)
  const id = textOf(input && input.id, 120)
  if (!KINDS.has(kind) || !id) return { ok: false, message: "That record could not be removed." }
  if (kind === "page" && !PAGE_KEYS.includes(id)) return { ok: false, message: "That record could not be removed." }
  if (kind === "staff" && !EMAIL_PATTERN.test(id)) return { ok: false, message: "That record could not be removed." }
  if (kind === "inquiry" && !/^[0-9a-f-]{16,80}$/i.test(id)) return { ok: false, message: "That record could not be removed." }
  if (!["page", "staff", "inquiry"].includes(kind) && !slug(id)) return { ok: false, message: "That record could not be removed." }
  return { ok: true, row: { kind, id, title: "Record", body: "Record", status: "draft", extra: kind === "staff" ? "reviewer" : "" } }
}

function normalize(input) {
  const kind = textOf(input && input.kind, 20)
  if (!KINDS.has(kind)) return { ok: false, message: "That record could not be saved." }
  const title = textOf(input && input.title, kind === "page" ? 120 : 160)
  const body = textOf(input && input.body, kind === "page" ? 500 : 2000)
  const requested = textOf(input && input.id, 120)
  let id = ""
  let extra = ""
  let status = input && input.status === "published" ? "published" : "draft"
  if (kind === "page") {
    id = PAGE_KEYS.includes(requested) ? requested : ""
    if (!id || title.length < 2) return { ok: false, message: "Choose a page and add a headline." }
  } else if (kind === "answer") {
    id = slug(requested || title)
    if (!id || title.length < 2 || body.length < 2) return { ok: false, message: "Add a title and the approved answer." }
    extra = textOf(input && input.extra, 80).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()
  } else if (kind === "resource") {
    id = slug(requested || title)
    extra = CATEGORIES.has(input && input.extra) ? input.extra : ""
    if (!id || !extra || title.length < 2 || body.length < 2) return { ok: false, message: "Add a title, a category, and the resource text." }
  } else if (kind === "gallery") {
    id = slug(requested || title)
    extra = textOf(input && input.extra, 80)
    if (!id || title.length < 2) return { ok: false, message: "Add a title for the recording note." }
  } else if (kind === "inquiry") {
    id = /^[0-9a-f-]{16,80}$/i.test(requested) ? requested : ""
    extra = INQUIRY_STATUS.has(input && input.extra) ? input.extra : ""
    if (!id || !extra) return { ok: false, message: "Choose a status for that inquiry." }
    status = "published"
  } else {
    id = EMAIL_PATTERN.test(requested) ? requested.toLowerCase() : ""
    extra = ROLES.has(input && input.extra) ? input.extra : ""
    if (!id || !extra) return { ok: false, message: "Enter a staff email and a role." }
    status = "published"
  }
  return { ok: true, row: { kind, id, title, body, status, extra } }
}

async function request(method, path, body) {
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
  return { ok: true, rows: Array.isArray(payload) ? payload.map(clean).filter(Boolean) : [] }
}

async function list(kind) {
  if (!ready() || !KINDS.has(kind)) return { connected: false, rows: [] }
  const result = await request("GET", `staff_workspace?kind=eq.${kind}&select=kind,id,title,body,status,extra&order=updated_at.desc&limit=40`)
  if (!result.ok) return { connected: false, rows: [] }
  return { connected: true, rows: result.rows }
}

async function publishedRows() {
  if (!ready()) return { connected: false, rows: [] }
  if (cache.rows && Date.now() - cache.at < 15000) return { connected: true, rows: cache.rows }
  const result = await request("GET", "staff_workspace?status=eq.published&select=kind,id,title,body,status,extra&limit=80")
  if (!result.ok) return { connected: false, rows: [] }
  cache.rows = result.rows
  cache.at = Date.now()
  return { connected: true, rows: result.rows }
}

function publishedCatalog(rows) {
  const pages = {}
  const answers = []
  const resources = []
  const gallery = []
  for (const row of rows) {
    if (row.kind === "page" && PAGE_KEYS.includes(row.id)) pages[row.id] = { title: row.title, deck: row.body }
    if (row.kind === "answer") answers.push({ id: row.id, title: row.title, question: row.title, answer: row.body, tags: row.extra.split(" ").filter(Boolean) })
    if (row.kind === "resource") resources.push({ id: row.id, title: row.title, desc: row.body.slice(0, 240), body: row.body, category: row.extra })
    if (row.kind === "gallery") gallery.push({ id: row.id, title: row.title, label: row.extra, note: row.body })
  }
  return { pages, answers, resources, gallery }
}

async function published() {
  if (!ready()) return { connected: false, storage: "missing", pages: {}, answers: [], resources: [], gallery: [] }
  const result = await publishedRows()
  if (!result.connected) return { connected: false, storage: "unavailable", pages: {}, answers: [], resources: [], gallery: [] }
  return { connected: true, storage: "ready", ...publishedCatalog(result.rows) }
}

async function roleFor(email) {
  const target = EMAIL_PATTERN.test(email) ? email.toLowerCase() : ""
  if (!target || !ready()) return false
  const result = await request("GET", `staff_workspace?kind=eq.staff&id=eq.${encodeURIComponent(target)}&select=extra&limit=1`)
  if (!result.ok || !result.rows[0]) return false
  return ROLES.has(result.rows[0].extra) ? result.rows[0].extra : false
}

async function save(row, email) {
  if (!ready()) return { connected: false }
  const result = await request("POST", "staff_workspace?on_conflict=kind,id", {
    ...row,
    updated_by: textOf(email, 120),
    updated_at: new Date().toISOString(),
  })
  resetWorkspaceCache()
  if (!result.ok) return { connected: false }
  return { connected: true, row: result.rows[0] || row }
}

async function remove(kind, id) {
  if (!ready() || !KINDS.has(kind)) return { connected: false }
  const key = encodeURIComponent(id)
  const result = await request("DELETE", `staff_workspace?kind=eq.${kind}&id=eq.${key}`)
  resetWorkspaceCache()
  return { connected: result.ok }
}

module.exports = {
  PAGE_KEYS,
  INQUIRY_STATUS,
  ready,
  normalize,
  recordId,
  list,
  published,
  roleFor,
  save,
  remove,
  resetWorkspaceCache,
}
