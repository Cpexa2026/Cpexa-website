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

function overview(role) {
  const copy = {
    owner: "You can review the published site, events, resources, recordings, memberships, website inquiries, and staff assignments.",
    editor: "You can review the published pages, events, resources, and recordings. Memberships, inquiries, and staff assignments stay with the owner and reviewer.",
    reviewer: "You can review the inquiries sent from the website. Content, events, and memberships stay with the owner and editor.",
  }
  return { role, sections: SECTIONS[role], summary: copy[role] }
}

async function sectionFor(role, section, id) {
  if (section === "overview") return overview(role)
  if (section === "content") {
    return {
      pages: PAGES,
      answers: answers(),
      note: "These are the pages and approved answers on the live site. Changing a page still happens in the site update, not from this screen.",
    }
  }
  if (section === "resources") return { rows: answers() }
  if (section === "events" || section === "gallery") {
    const catalog = await catalogSection()
    if (section === "events") {
      return {
        boxOffice: catalog.boxOffice,
        rows: catalog.events,
        note: "Create and edit events in Ticket Tailor. A published event appears here and on the public events page.",
      }
    }
    return {
      broadcast: catalog.broadcast,
      rows: catalog.recordings,
      note: "A past online event appears here. This screen does not play the video or accept a new file.",
    }
  }
  if (section === "members") return members()
  if (section === "inquiries") return id ? inquiry(id) : inquiries()
  const account = require("./account.cjs")
  return {
    rows: account.staffAssignments().map((row) => ({ role: row.role, email: row.address })),
    note: "Assignments are stored with the site host. This screen cannot add or remove a staff account yet.",
  }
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
  if (!SECTIONS.owner.includes(section)) return send(res, 400, { message: "The staff workspace could not read that request." })
  let user
  try {
    user = await require("./account.cjs").currentUser(req, res)
  } catch {
    return send(res, 200, { message: UNREACHABLE })
  }
  const role = user && require("./account.cjs").staffRole(user.email)
  if (!user || !role) return send(res, 401, { message: SIGN_IN })
  if (!allowed(role, section)) return send(res, 403, { message: DENIED })
  try {
    const payload = await sectionFor(role, section, textOf(body.id, 80))
    if (!payload) return send(res, 404, { message: "That inquiry is not on the website list." })
    return send(res, 200, payload)
  } catch {
    return send(res, 200, { message: UNREACHABLE })
  }
}

module.exports = {
  handleStaff,
  DENIED,
  SIGN_IN,
}
