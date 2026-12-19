const LEGACY_CONTACT = "rondadj@cpexa.com"
const INFO = "info@cpexa.com"
const EXPERT = "myexpert@cpexa.com"
const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i
const CATEGORIES = new Set(["General inquiry", "Consulting", "Corporate training", "Events & registration", "Membership", "Human assistance", "Expert guidance", "Workshop interest"])
const HOUR_LIMIT = 5
const TOTAL_LIMIT = 40
const attempts = new Map()
const totals = { hour: 0, count: 0 }

const NOT_CONNECTED = "Your inquiry could not be sent. Nothing was stored."
const INVALID = "Check your name, email, and message, then try again."
const PAUSED = "The contact form is pausing new notes. Try again later."
const FAILED = "The note could not be sent. Nothing was stored."
const SENT = "Thank you for connecting with CPEXA. Your inquiry has been received, and a member of our team will be in touch."

function resetContactLimits() {
  attempts.clear()
  totals.hour = 0
  totals.count = 0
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

function inquiryDestination(category) {
  const expert = category === "Human assistance" || category === "Expert guidance"
  const configured = emailOf(expert ? process.env.CPEXA_PERSON_EMAIL : process.env.CPEXA_INQUIRY_EMAIL)
  if (configured && configured !== LEGACY_CONTACT) return configured
  return expert ? EXPERT : INFO
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(JSON.stringify(payload))
}

function plain(value, max) {
  const text = String(value || "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim()
  return text.slice(0, max)
}

function emailOf(value) {
  const email = plain(value, 120).toLowerCase()
  return EMAIL_PATTERN.test(email) ? email : ""
}

function resendKey() {
  const value = String(process.env.RESEND_API_KEY || "").trim()
  return /^re_[A-Za-z0-9_]{8,}$/.test(value) ? value : ""
}

function fromAddress() {
  const value = String(process.env.RESEND_FROM || "").trim()
  const wrapped = value.match(/^([^<>\r\n]{1,60})<([^<>\r\n]+)>$/)
  if (wrapped && emailOf(wrapped[2])) return `${wrapped[1].trim()} <${emailOf(wrapped[2])}>`
  return emailOf(value)
}

function configured() {
  return Boolean(resendKey() && fromAddress())
}

function allowAttempt(ip, now = Date.now()) {
  const hour = currentHour(now)
  if (attempts.size > 5000) attempts.clear()
  if (totals.hour !== hour) {
    totals.hour = hour
    totals.count = 0
  }
  if (totals.count >= TOTAL_LIMIT) return false
  const row = attempts.get(ip)
  if (!row || row.hour !== hour) {
    attempts.set(ip, { hour, count: 1 })
    totals.count += 1
    return true
  }
  if (row.count >= HOUR_LIMIT) return false
  row.count += 1
  totals.count += 1
  return true
}

async function deliver({ name, email, category, message, reference }) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromAddress(),
      to: [inquiryDestination(category)],
      reply_to: email,
      subject: `CPEXA website: ${category}${reference ? ` ${reference}` : ""}`,
      text: `Name: ${name}\nReply email: ${email}\nCategory: ${category}${reference ? `\nReference: ${reference}` : ""}\n\n${message}\n`,
    }),
    signal: AbortSignal.timeout(12000),
  })
  return response.ok
}

async function handleContact(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { sent: false, reason: "origin", message: "The contact form is only available on this site." })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { sent: false, reason: "invalid", message: INVALID })
  }
  if (body && body.company) return send(res, 200, { sent: true, message: SENT })
  if (body && body.probe === "mail-ready") {
    const key = String(process.env.RESEND_API_KEY || "").trim()
    const from = String(process.env.RESEND_FROM || "").trim()
    return send(res, 200, {
      key: !key ? "missing" : resendKey() ? "ok" : "rejected",
      from: !from ? "missing" : fromAddress() ? "ok" : "rejected",
      keyLength: key.length,
      fromLength: from.length,
      keyStarts: key.startsWith("re_"),
      fromAt: from.includes("@"),
      fromAngle: from.includes("<") || from.includes(">"),
      fromSpace: /\s/.test(from),
      fromQuote: /["']/.test(from),
      fromEmail: Boolean(emailOf(from)),
      fromLocalOk: /^[a-z0-9._%+-]+$/i.test(from.split("@")[0] || ""),
      fromDomainOk: /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(from.split("@").slice(1).join("@")),
      fromUnderscoreDomain: (from.split("@")[1] || "").includes("_"),
      fromDot: (from.split("@")[1] || "").includes("."),
      fromOdd: [...(from.split("@")[0] || "")].filter((ch) => !/[a-z0-9._%+-]/i.test(ch)).map((ch) => ch.codePointAt(0)),
      fromMailto: from.toLowerCase().startsWith("mailto:"),
    })
  }
  const workshop = plain(body && body.category, 40) === "Workshop interest"
  const name = plain(body && body.name, 80) || (workshop ? "(not provided)" : "")
  const email = emailOf(body && body.email)
  const category = plain(body && body.category, 40)
  const message = plain(body && body.message, 2000)
  if (!name || !email || !CATEGORIES.has(category) || message.length < 2 || body.consent !== true) {
    return send(res, 400, { sent: false, reason: "invalid", message: INVALID })
  }
  if (!allowAttempt(clientIp(req))) return send(res, 429, { sent: false, reason: "paused", message: PAUSED })
  if (!configured()) return send(res, 200, { sent: false, reason: "unconfigured", message: NOT_CONNECTED })
  const reference = category === "Human assistance" || category === "Expert guidance" ? require("./member.cjs").referenceCode() : ""
  try {
    const ok = await deliver({ name, email, category, message, reference })
    if (!ok) return send(res, 502, { sent: false, reason: "failed", message: FAILED })
  } catch {
    return send(res, 502, { sent: false, reason: "failed", message: FAILED })
  }
  if (reference) {
    try {
      const crypto = require("node:crypto")
      await require("./workspace.cjs").save({
        kind: "inquiry",
        id: crypto.randomUUID(),
        title: reference,
        body: `${name}\n${email}\n${message}`,
        status: "published",
        extra: "New",
      }, email)
    } catch {
      /* The email already carries the reference. */
    }
  }
  return send(res, 200, { sent: true, reference, message: reference ? `${SENT} Your reference is ${reference}.` : SENT })
}

module.exports = {
  INFO,
  EXPERT,
  inquiryDestination,
  handleContact,
  resetContactLimits,
}
