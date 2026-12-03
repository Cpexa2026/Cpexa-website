const faqs = require("./faqs.json")

const DENIED = "This staff role cannot open that section."
const SIGN_IN = "Sign in with an assigned staff account."
const CLOSED = "The staff workspace is closed."
const UNREACHABLE = "That staff record could not be reached."

const SECTIONS = {
  owner: ["overview", "content", "events", "resources", "gallery", "members", "inquiries", "staff"],
  editor: ["overview", "content", "events", "resources", "gallery"],
  reviewer: ["overview", "inquiries"],
}

const PAGES = ["Home", "About", "Membership", "Consulting", "Corporate training", "Events", "Resources", "Ask the Expert", "Contact", "Privacy", "Terms"]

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

function stripeKey() {
  const value = String(process.env.STRIPE_SECRET_KEY || "").trim()
  return /^sk_(test|live)_[A-Za-z0-9]{8,200}$/.test(value) ? value : ""
}

function resendKey() {
  const value = String(process.env.RESEND_API_KEY || "").trim()
  return /^re_[A-Za-z0-9_]{8,}$/.test(value) ? value : ""
}

function textOf(value, max) {
  return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
}

function allowed(role, section) {
  return Boolean(SECTIONS[role] && SECTIONS[role].includes(section))
}

async function stripeGet(path) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    headers: { Authorization: `Bearer ${stripeKey()}` },
    signal: AbortSignal.timeout(12000),
  })
  const payload = await response.json().catch(() => ({}))
  return response.ok ? payload : null
}

async function resendGet(path) {
  const response = await fetch(`https://api.resend.com${path}`, {
    headers: { Authorization: `Bearer ${resendKey()}` },
    signal: AbortSignal.timeout(12000),
  })
  const payload = await response.json().catch(() => ({}))
  return response.ok ? payload : null
}

function answers() {
  return (Array.isArray(faqs) ? faqs : []).slice(0, 40).map((item) => ({
    id: textOf(item.id, 80),
    title: textOf(item.title, 120),
  })).filter((item) => item.id && item.title)
}

async function members() {
  if (!stripeKey()) return { connected: false, rows: [] }
  const payload = await stripeGet("/subscriptions?limit=20&status=all&expand[]=data.customer")
  const rows = payload && Array.isArray(payload.data) ? payload.data : null
  if (!rows) return { connected: false, rows: [] }
  return {
    connected: true,
    rows: rows.slice(0, 20).map((row) => {
      const customer = row.customer && typeof row.customer === "object" ? row.customer : {}
      return {
        email: textOf(customer.email, 120),
        status: textOf(row.status, 40),
      }
    }),
  }
}

async function inquiries() {
  if (!resendKey()) return { connected: false, rows: [] }
  const payload = await resendGet("/emails?limit=20")
  const rows = payload && Array.isArray(payload.data) ? payload.data : null
  if (!rows) return { connected: false, rows: [] }
  return {
    connected: true,
    rows: rows.filter((row) => textOf(row.subject, 160).startsWith("CPEXA website:")).slice(0, 20).map((row) => ({
      id: /^[0-9a-f-]{16,80}$/i.test(row.id) ? row.id : "",
      subject: textOf(row.subject, 160),
      created: textOf(row.created_at, 40),
      status: textOf(row.last_event, 40),
    })).filter((row) => row.id),
  }
}

async function inquiry(id) {
  if (!/^[0-9a-f-]{16,80}$/i.test(id)) return null
  if (!resendKey()) return { connected: false }
  const payload = await resendGet(`/emails/${id}`)
  if (!payload) return { connected: false }
  const subject = textOf(payload.subject, 160)
  if (!subject.startsWith("CPEXA website:")) return null
  return {
    connected: true,
    subject,
    created: textOf(payload.created_at, 40),
    message: textOf(payload.text, 2000),
  }
}

async function catalogSection() {
  const events = require("./events.cjs")
  const body = await events.loadCatalog()
  const row = (item) => ({
    name: textOf(item.name, 160),
    label: textOf(item.label, 80),
    format: item.format === "online" ? "online" : "in-person",
  })
  return {
    boxOffice: body.boxOffice,
    broadcast: body.broadcast,
    events: (body.events || []).map(row),
    recordings: (body.recordings || []).map(row),
  }
}

const WRITE = {
  page: ["owner", "editor"],
  event: ["owner", "editor"],
  resource: ["owner", "editor"],
  gallery: ["owner", "editor"],
  answer: ["owner"],
  inquiry: ["owner", "reviewer"],
  staff: ["owner"],
}

const STORAGE = "Workspace storage is not connected yet. Saving stays off until the host has the workspace key and the staff table."

function overview(role) {
  const copy = {
    owner: "You can change page text and photos, publish events and resources, and review memberships, inquiries, and staff assignments.",
    editor: "You can change page text and photos, and publish events and resources. Inquiries and staff assignments stay with the owner.",
    reviewer: "You can review the inquiries sent from the website and set a follow-up status. Content, events, and memberships stay with the owner and editor.",
  }
  return { role, sections: SECTIONS[role], summary: copy[role] }
}

function canWrite(role, kind) {
  return Boolean(WRITE[kind] && WRITE[kind].includes(role))
}

async function sectionFor(role, section, id) {
  const workspace = require("./workspace.cjs")
  if (section === "overview") {
    const home = overview(role)
    if (role === "owner") home.visits = await require("./member.cjs").visitSummary()
    return home
  }
  if (section === "content") {
    const saved = await workspace.list("page")
    const answersSaved = role === "owner" ? await workspace.list("answer") : { connected: saved.connected, rows: [] }
    const owned = new Set(require("./pages.cjs").protectedStaffIds())
    const pages = workspace.PAGE_KEYS.filter((key) => owned.has(key)).map((key) => {
      const row = (saved.rows || []).find((item) => item.id === key)
      const shown = row ? workspace.present(row) : null
      return { id: key, label: PAGES[workspace.PAGE_KEYS.indexOf(key)], title: shown ? shown.title : "", deck: shown ? shown.deck : "", image: shown ? shown.image : "", status: shown ? shown.status : "" }
    })
    return {
      connected: saved.connected,
      pages,
      answers: answers(),
      savedAnswers: answersSaved.rows || [],
      canEditAnswers: role === "owner",
      note: saved.connected ? "Contact, Events, and Ask are edited here. Publish replaces the live headline, text, and photo. The form, event list, and question box stay on the page." : STORAGE,
    }
  }
  if (section === "resources") {
    const saved = await workspace.list("resource")
    return {
      connected: saved.connected,
      rows: answers(),
      saved: (saved.rows || []).map((row) => {
        const shown = workspace.present(row)
        return { id: shown.id, title: shown.title, body: shown.text, image: shown.image, extra: shown.extra, status: shown.status }
      }),
      note: saved.connected ? "A published resource, including its photo, is added to the library." : STORAGE,
    }
  }
  if (section === "events" || section === "gallery") {
    const catalog = await catalogSection()
    if (section === "events") {
      const saved = await workspace.list("event")
      return {
        connected: saved.connected,
        boxOffice: catalog.boxOffice,
        rows: catalog.events,
        saved: (saved.rows || []).map((row) => {
          const shown = workspace.present(row)
          return { id: shown.id, title: shown.title, summary: shown.summary, date: shown.date, image: shown.image, checkout: shown.checkout, format: shown.extra, status: shown.status }
        }),
        note: saved.connected ? "Build an event here. It appears on the events page with the Ticket Tailor list. Registration still uses a Ticket Tailor link." : STORAGE,
      }
    }
    const saved = await workspace.list("gallery")
    let sync = { added: 0, message: "" }
    try {
      sync = await require("./events.cjs").syncGallery()
    } catch {
      sync = { added: 0, message: "" }
    }
    return {
      connected: saved.connected,
      broadcast: catalog.broadcast,
      rows: catalog.recordings,
      saved: saved.rows || [],
      note: saved.connected ? `Finished recordings are checked when this section opens. ${sync.message || "A hidden recording stays hidden."}` : STORAGE,
    }
  }
  if (section === "members") return members()
  if (section === "inquiries") {
    if (id) return inquiry(id)
    const listed = await inquiries()
    const saved = await workspace.list("inquiry")
    const status = new Map((saved.rows || []).map((row) => [row.id, row.extra]))
    return {
      ...listed,
      rows: (listed.rows || []).map((row) => ({ ...row, followUp: status.get(row.id) || "New" })),
    }
  }
  const account = require("./account.cjs")
  const saved = await workspace.list("staff")
  const host = account.staffAssignments().map((row) => ({ role: row.role, email: row.address, source: "host" }))
  const extra = (saved.rows || [])
    .filter((row) => !host.some((item) => item.email === row.id))
    .map((row) => ({ role: row.extra, email: row.id, name: row.title && row.title !== row.id ? row.title : "", source: "workspace" }))
  return {
    connected: saved.connected,
    rows: host.concat(extra).slice(0, 5),
    limit: 5,
    note: saved.connected ? "Create the account here. The person gets an email to set a password and then signs in on this site. Removing someone takes away staff access and leaves the sign-in in place. The list holds five accounts." : STORAGE,
  }
}

function staffRows(account) {
  return account.staffAssignments()
}

async function guardStaffChange(row) {
  const account = require("./account.cjs")
  const host = staffRows(account)
  if (host.some((item) => item.address === row.id)) return "That assignment is stored with the site host."
  const workspace = require("./workspace.cjs")
  const saved = await workspace.list("staff")
  if (!saved.connected) return ""
  const emails = new Set(host.map((item) => item.address))
  for (const item of saved.rows) emails.add(item.id)
  if (!emails.has(row.id) && emails.size >= 5) return "The staff list holds five accounts."
  const owners = new Set(host.filter((item) => item.role === "owner").map((item) => item.address))
  for (const item of saved.rows) if (item.extra === "owner") owners.add(item.id)
  if (owners.size === 1 && owners.has(row.id) && row.extra !== "owner") return "The staff list needs an owner."
  return ""
}

async function handleStaff(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: CLOSED })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "The staff workspace could not read that request." })
  }
  const section = body && body.action
  if (section !== "save" && section !== "remove" && section !== "image" && !SECTIONS.owner.includes(section)) return send(res, 400, { message: "The staff workspace could not read that request." })
  let user
  try {
    user = await require("./account.cjs").currentUser(req, res)
  } catch {
    return send(res, 200, { message: UNREACHABLE })
  }
  const role = user && await require("./account.cjs").assignedRole(user.email)
  if (!user || !role) return send(res, 401, { message: SIGN_IN })
  const member = require("./member.cjs")
  if (role === "owner" && member.stepRequired() && !member.stepValid(req, user.email)) {
    return send(res, 200, { step: true, message: "Enter the sign-in code sent to the owner email." })
  }
  if (section === "image") {
    if (role !== "owner" && role !== "editor") return send(res, 403, { message: DENIED })
    try {
      const uploaded = await require("./workspace.cjs").storeImage(body.data, body.folder)
      if (!uploaded.ok) return send(res, 200, { message: uploaded.message })
      return send(res, 200, { url: uploaded.url })
    } catch {
      return send(res, 200, { message: "That photo could not be saved." })
    }
  }
  if (section === "save" || section === "remove") {
    try {
      return await changeRecord(res, req, role, user.email, section, body)
    } catch {
      return send(res, 200, { saved: false, message: UNREACHABLE })
    }
  }
  if (!allowed(role, section)) return send(res, 403, { message: DENIED })
  try {
    const payload = await sectionFor(role, section, textOf(body.id, 80))
    if (!payload) return send(res, 404, { message: "That inquiry is not on the website list." })
    return send(res, 200, payload)
  } catch {
    return send(res, 200, { message: UNREACHABLE })
  }
}

async function changeRecord(res, req, role, email, action, body) {
  const workspace = require("./workspace.cjs")
  const parsed = action === "remove" ? workspace.recordId(body) : workspace.normalize(body)
  if (!parsed.ok) return send(res, 400, { saved: false, message: parsed.message })
  if (!canWrite(role, parsed.row.kind)) return send(res, 403, { saved: false, message: DENIED })
  if (parsed.row.kind === "staff") {
    const reason = await guardStaffChange(parsed.row)
    if (reason) return send(res, 400, { saved: false, message: reason })
  }
  if (!workspace.ready()) return send(res, 200, { saved: false, connected: false, message: STORAGE })
  let accountMessage = ""
  if (parsed.row.kind === "staff" && action === "save") {
    const account = require("./account.cjs")
    const created = await account.createStaffAccount(parsed.row.id, parsed.row.title, account.redirectTo(req))
    if (!created.ok) return send(res, 200, { saved: false, message: created.message })
    accountMessage = created.invited
      ? "An email is on its way so they can set a password and sign in."
      : "That email already has an account. They can sign in with it, and this role is saved."
  }
  if (action === "remove") {
    const removed = await workspace.remove(parsed.row.kind, parsed.row.id)
    if (!removed.connected) return send(res, 200, { saved: false, connected: false, message: STORAGE })
    return send(res, 200, { saved: true })
  }
  const saved = await workspace.save(parsed.row, email)
  if (!saved.connected) return send(res, 200, { saved: false, connected: false, message: STORAGE })
  return send(res, 200, { saved: true, row: saved.row, message: accountMessage })
}

module.exports = {
  handleStaff,
  DENIED,
  SIGN_IN,
}
