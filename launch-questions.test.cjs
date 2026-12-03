const crypto = require("node:crypto")
const assert = require("node:assert/strict")
const { Readable } = require("node:stream")

process.env.ASK_MIN_INTERVAL_MS = "0"
delete process.env.OPENAI_API_KEY
delete process.env.OPENAI_MODEL
delete process.env.CPEXA_PERSON_EMAIL

const ask = require("./ask.cjs")
const handler = require("./server.cjs")
const faqs = require("./faqs.json")

function solve(ip, hour, question) {
  const seed = ask.seedFor(ip, hour, question)
  for (let n = 0; n < 100000; n += 1) {
    const digest = crypto.createHash("sha256").update(`${seed}:${n}`).digest()
    if (ask.leadingZeroBits(digest) >= ask.BITS) return { n, hour }
  }
  throw new Error("proof not found")
}

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = "POST"
  req.url = "/api/ask"
  req.headers = raw.headers || {}
  let body = ""
  const headers = {}
  const res = {
    statusCode: 0,
    writableEnded: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value
    },
    end(chunk) {
      body += chunk || ""
      this.writableEnded = true
    },
  }
  return new Promise((resolve, reject) => {
    Promise.resolve(handler(req, res))
      .then(() => resolve({ status: res.statusCode, headers, body: body ? JSON.parse(body) : null }))
      .catch(reject)
  })
}

async function askQuestion(question, ip) {
  const headers = { host: "127.0.0.1:3921", origin: "http://127.0.0.1:3921", "x-real-ip": ip }
  const first = await call({ headers, body: JSON.stringify({ question }) })
  assert.equal(first.body.needProof, true)
  const proof = solve(ip, first.body.hour, question.replace(/\s+/g, " ").trim())
  return call({ headers, body: JSON.stringify({ question, proof }) })
}

async function main() {
  ask.resetAskLimits()
  const agreed = faqs.slice(0, 30)
  assert.ok(agreed.length >= 30)
  for (const [index, faq] of agreed.entries()) {
    const ip = `203.0.113.${index + 1}`
    const result = await askQuestion(faq.question, ip)
    assert.equal(result.status, 200, faq.id)
    assert.equal(result.body.mode, "faq", faq.id)
    assert.equal(result.body.sources.some((source) => source.id === faq.id), true, faq.id)
    assert.equal(result.body.answer, faq.answer, faq.id)
  }
  const outside = await askQuestion("Tell me a recipe for sourdough bread", "203.0.113.200")
  assert.equal(outside.body.mode, "handoff")
  assert.equal(outside.body.sources.length, 0)
  console.log(`approved question check passed (${agreed.length})`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
