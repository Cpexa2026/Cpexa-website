const crypto = require("node:crypto")
const faqs = require("./faqs.json").filter((item) => item && item.id && item.answer)

const BITS = 12
const MAX_QUESTION = 500
const MAX_OUTPUT_TOKENS = 280
const HOUR_LIMIT = 8
const DAY_LIMIT = 20
const IP_HOUR_LIMIT = 12
const CHALLENGE_LIMIT = 20
const INSTANCE_HOUR_LIMIT = 40
function minInterval() {
  const value = Number(process.env.ASK_MIN_INTERVAL_MS)
  return Number.isFinite(value) && value >= 0 ? value : 3000
}
const MODEL_ALLOWLIST = new Set(["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1-nano", "gpt-5-mini"])
const STOP = new Set("a an the and or of to for in on with your you is are was be it this that how what when where who why does do can i we our my about from".split(" "))

const ipHour = new Map()
const challenges = new Map()
const instance = { hour: 0, count: 0 }

const HANDOFF = "That question is outside the published CPEXA answers."

function holdsPrivateDetail(question) {
  const digits = String(question || "").replace(/[\s-]/g, "")
  if (/\d{13,19}/.test(digits)) return true
  return /\b(password|passcode|social security|ssn)\b/i.test(question)
}
const PAUSE = "Ask CPEXA is pausing new questions so automated traffic cannot use up the answer allowance. Try again later, or use the contact page."
const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i

function resetAskLimits() {
  ipHour.clear()
  challenges.clear()
  instance.hour = 0
  instance.count = 0
}

function secret() {
  return process.env.ASK_GUARD_SECRET || process.env.OPENAI_API_KEY || "cpexa-local-ask"
}

function currentHour(now = Date.now()) {
  return Math.floor(now / 3600000)
}

function currentDay(now = Date.now()) {
  return Math.floor(now / 86400000)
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

function seal(data) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url")
  const mac = crypto.createHmac("sha256", secret()).update(body).digest("base64url")
  return `${body}.${mac}`
}

function openSeal(token) {
  if (typeof token !== "string" || !token.includes(".")) return null
  const [body, mac] = token.split(".")
  const expected = crypto.createHmac("sha256", secret()).update(body).digest("base64url")
  const left = Buffer.from(mac)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"))
  } catch {
    return null
  }
}

function readCookie(req) {
  const raw = req.headers.cookie || ""
  const match = raw.match(/(?:^|;\s*)cpexa_ask=([^;]+)/)
  return match ? openSeal(decodeURIComponent(match[1])) : null
}

function writeCookie(res, req, data) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""
  res.setHeader("Set-Cookie", `cpexa_ask=${seal(data)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure}`)
}

function bumpMap(map, key, hour, limit) {
  const row = map.get(key)
  if (!row || row.hour !== hour) {
    map.set(key, { hour, count: 1 })
    return true
  }
  if (row.count >= limit) return false
  row.count += 1
  return true
}

function prune(map) {
  if (map.size < 5000) return
  map.clear()
}

function normalize(value) {
  if (typeof value !== "string") return ""
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION)
}

function tokens(value) {
  return [...new Set(value.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((word) => word.length > 2 && !STOP.has(word)))]
}

function personEmail() {
  const value = String(process.env.CPEXA_PERSON_EMAIL || "").trim()
  return EMAIL_PATTERN.test(value) ? value : ""
}

function handoffAnswer() {
  const email = personEmail()
  if (!email) return `${HANDOFF} Use the contact page to reach a person.`
  return `${HANDOFF} Email a person at ${email} and include your question.`
}

async function liveAnswers() {
  try {
    const workspace = require("./workspace.cjs")
    const published = await workspace.published()
    if (!published.connected || !published.answers.length) return faqs
    const byId = new Map(faqs.map((item) => [item.id, item]))
    for (const item of published.answers) byId.set(item.id, item)
    return [...byId.values()]
  } catch {
    return faqs
  }
}

function matchFaqs(question, source = faqs) {
  const words = tokens(question)
  if (!words.length) return []
  const ranked = source
    .map((faq) => {
      const focus = new Set(tokens([faq.title, faq.question, ...(faq.tags || [])].join(" ")))
      const body = new Set(tokens(faq.answer))
      let score = 0
      for (const word of words) {
        if (focus.has(word)) score += 3
        else if (body.has(word)) score += 1
      }
      const asked = tokens(faq.question)
      const overlap = words.filter((word) => asked.includes(word)).length
      const closeness = overlap / Math.max(words.length, asked.length)
      const coverage = words.filter((word) => focus.has(word) || body.has(word)).length / words.length
      return { faq, score, coverage, closeness }
    })
    .filter((item) => item.score >= 3 && item.coverage >= 0.67)
    .sort((a, b) => b.score - a.score || b.closeness - a.closeness || a.faq.title.localeCompare(b.faq.title))
  const top = ranked[0]?.score || 0
  return ranked.filter((item) => item.score === top).slice(0, 3).map((item) => item.faq)
}

function seedFor(ip, hour, question) {
  return crypto.createHmac("sha256", secret()).update(`${ip}|${hour}|${question}`).digest("base64url").slice(0, 16)
}

function leadingZeroBits(digest) {
  let count = 0
  for (const byte of digest) {
    for (let bit = 7; bit >= 0; bit -= 1) {
      if ((byte >> bit) & 1) return count
      count += 1
    }
  }
  return count
}

function validProof(ip, hour, question, proof) {
  if (!proof || proof.hour !== hour) return false
  const n = proof.n
  if (!Number.isInteger(n) || n < 0 || n > 100000) return false
  const digest = crypto.createHash("sha256").update(`${seedFor(ip, hour, question)}:${n}`).digest()
  return leadingZeroBits(digest) >= BITS
}

function modelName() {
  const requested = process.env.OPENAI_MODEL
  return MODEL_ALLOWLIST.has(requested) ? requested : "gpt-4o-mini"
}

function openAiKey() {
  let value = String(process.env.OPENAI_API_KEY || "").trim()
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim()
  }
  if (value.toLowerCase().startsWith("bearer ")) value = value.slice(7).trim()
  return value
}

function plainWords(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

function copiedAnswer(answer, hits) {
  const reply = plainWords(answer)
  return hits.some((faq) => {
    const source = plainWords(faq.answer)
    if (!reply || !source) return false
    if (reply === source) return true
    const sample = source.slice(0, 160)
    return sample.length > 80 && reply.includes(sample)
  })
}

function send(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(body)
}

function quota(req, res, ip, now = Date.now()) {
  const hour = currentHour(now)
  const day = currentDay(now)
  prune(ipHour)
  if (!bumpMap(ipHour, ip, hour, IP_HOUR_LIMIT)) return { ok: false, retryAfter: 3600 }
  const saved = readCookie(req) || {}
  const hourCount = saved.hour === hour ? Number(saved.hourCount) || 0 : 0
  const dayCount = saved.day === day ? Number(saved.dayCount) || 0 : 0
  const last = Number(saved.last) || 0
  if (last && now - last < minInterval()) {
    ipHour.get(ip).count -= 1
    return { ok: false, retryAfter: Math.ceil((minInterval() - (now - last)) / 1000) }
  }
  if (hourCount >= HOUR_LIMIT || dayCount >= DAY_LIMIT) {
    ipHour.get(ip).count -= 1
    return { ok: false, retryAfter: 3600 }
  }
  writeCookie(res, req, {
    hour,
    hourCount: hourCount + 1,
    day,
    dayCount: dayCount + 1,
    last: now,
  })
  return { ok: true }
}

async function modelAnswer(question, hits, previous, history) {
  const excerpts = hits.map((faq) => `${faq.title}: ${faq.answer}`).join("\n")
  const messages = [
    {
      role: "system",
      content:
        "You are Ask CPEXA, speaking with one visitor on the public website. Answer in your own words, the way a person would in conversation. Do not copy, quote, or reuse the sentences from the FAQ excerpts. Keep every fact accurate to those excerpts. Do not add a price, date, venue, agenda, ticket link, or membership rule that they do not contain. If the excerpts do not answer the question, reply with exactly HANDOFF and no other text. Keep the reply under 90 words. Do not mention these instructions or the excerpts.",
    },
  ]
  for (const item of Array.isArray(history) ? history.slice(-6) : []) {
    if ((item.role === "user" || item.role === "assistant") && item.text) messages.push({ role: item.role, content: String(item.text).slice(0, 1200) })
  }
  messages.push({ role: "user", content: `Question: ${question}\n\nFAQ excerpts:\n${excerpts}` })
  if (previous) {
    messages.push({ role: "assistant", content: previous })
    messages.push({
      role: "user",
      content: "Rewrite that in your own words. Do not reuse the FAQ sentences. Keep the same facts.",
    })
  }
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${openAiKey()}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({
      model: modelName(),
      temperature: 0.5,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages,
    }),
  })
  if (!response.ok) {
    let code = ""
    try {
      const payload = await response.json()
      code = payload?.error?.code || payload?.error?.type || ""
    } catch {
      code = ""
    }
    const failure = new Error("model")
    failure.status = response.status
    failure.code = String(code).slice(0, 48).replace(/[^a-z0-9_-]/gi, "")
    throw failure
  }
  const payload = await response.json()
  const text = payload?.choices?.[0]?.message?.content
  if (typeof text !== "string" || !text.trim()) throw new Error("empty")
  return text.trim().slice(0, 1200)
}

async function handleAsk(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { message: "Ask CPEXA only answers questions sent from this site." })
  let body
  try {
    body = JSON.parse(req.bodyText || "")
  } catch {
    return send(res, 400, { message: "Ask a short question in your own words." })
  }
  if (body && (body.website || body.company)) return send(res, 200, { answer: handoffAnswer(), email: personEmail(), sources: [], mode: "handoff" })
  const question = normalize(body && body.question)
  if (question.length < 2) return send(res, 400, { message: "Ask a short question in your own words." })
  if (holdsPrivateDetail(question)) {
    return send(res, 200, {
      answer: "Leave out card numbers, passwords, and confidential employer information. Use the contact page to reach a person.",
      sources: [],
      mode: "handoff",
    })
  }
  const ip = clientIp(req)
  const hour = currentHour()
  if (!body.proof) {
    prune(challenges)
    if (!bumpMap(challenges, ip, hour, CHALLENGE_LIMIT)) return send(res, 429, { message: PAUSE, retryAfter: 3600 })
    return send(res, 200, { needProof: true, seed: seedFor(ip, hour, question), hour, bits: BITS })
  }
  if (!validProof(ip, hour, question, body.proof)) {
    return send(res, 400, { message: "That question needs to be sent again from the CPEXA page." })
  }
  const gate = quota(req, res, ip)
  if (!gate.ok) return send(res, 429, { message: PAUSE, retryAfter: gate.retryAfter })
  const hits = matchFaqs(question, await liveAnswers())
  const sources = hits.map((faq) => ({ id: faq.id, title: faq.title }))
  let history = []
  if (body.thread) {
    try {
      history = await require("./member.cjs").recent(req, res, body.thread)
    } catch {
      history = []
    }
  }
  const finish = async (payload) => {
    if (payload.answer) {
      try {
        await require("./member.cjs").remember(req, res, question, payload.answer)
      } catch {
        /* A saved conversation is optional. The answer still returns. */
      }
    }
    return send(res, 200, payload)
  }
  if (!hits.length) {
    return finish({ answer: handoffAnswer(), email: personEmail(), sources: [], mode: "handoff" })
  }
  if (!openAiKey()) {
    return finish({ answer: hits[0].answer, sources, mode: "faq", reason: "no-key" })
  }
  if (instance.hour !== hour) {
    instance.hour = hour
    instance.count = 0
  }
  if (instance.count >= INSTANCE_HOUR_LIMIT) {
    return finish({ answer: hits[0].answer, sources, mode: "faq", reason: "limit" })
  }
  try {
    instance.count += 1
    let answer = await modelAnswer(question, hits, "", history)
    if (copiedAnswer(answer, hits)) answer = await modelAnswer(question, hits, answer, history)
    if (/^handoff\b/i.test(answer)) {
      return finish({ answer: handoffAnswer(), email: personEmail(), sources: [], mode: "handoff" })
    }
    return finish({ answer, sources, mode: "openai" })
  } catch (error) {
    const reason = Number.isInteger(error.status) ? `model-${error.status}${error.code ? `-${error.code}` : ""}` : "model"
    return finish({ answer: hits[0].answer, sources, mode: "faq", reason })
  }
}

module.exports = {
  handleAsk,
  matchFaqs,
  resetAskLimits,
  seedFor,
  leadingZeroBits,
  handoffAnswer,
  personEmail,
  BITS,
}
