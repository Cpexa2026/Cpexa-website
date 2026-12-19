const assert = require("node:assert/strict")
const { Readable } = require("node:stream")

delete process.env.RESEND_API_KEY
delete process.env.RESEND_FROM

const contact = require("./contact.cjs")
const handler = require("./server.cjs")

function call(raw) {
  const req = Readable.from(raw.body ? [Buffer.from(raw.body)] : [])
  req.method = raw.method || "POST"
  req.url = raw.url || "/api/contact"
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
      .then(() => resolve({ status: res.statusCode, body: body ? JSON.parse(body) : {} }))
      .catch(reject)
  })
}

function note(extra = {}) {
  return JSON.stringify({
    name: "Member Example",
    email: "member@example.com",
    category: "General inquiry",
    message: "I would like to talk about a purchasing card program.",
    consent: true,
    ...extra,
  })
}

function headers(extra = {}) {
  return { host: "127.0.0.1:3921", origin: "http://127.0.0.1:3921", "content-type": "application/json", ...extra }
}

async function main() {
  contact.resetContactLimits()
  const foreign = await call({ body: note(), headers: { host: "127.0.0.1:3921", origin: "https://evil.example" } })
  assert.equal(foreign.status, 403)

  const missing = await call({ body: note({ email: "not-an-email" }), headers: headers() })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.sent, false)

  const unconfigured = await call({ body: note(), headers: headers() })
  assert.equal(unconfigured.status, 200)
  assert.equal(unconfigured.body.contact, undefined)
  assert.match(unconfigured.body.message, /could not be sent/)
  assert.equal(JSON.stringify(unconfigured.body).includes("rondadj"), false)
  assert.equal(unconfigured.body.sent, false)

  const originalFetch = global.fetch
  let posted
  global.fetch = async (url, options) => {
    posted = { url, body: JSON.parse(options.body) }
    return { ok: true }
  }
  process.env.RESEND_API_KEY = "re_test_key_12345678"
  process.env.RESEND_FROM = "CPEXA <notices@cpexa.com>"
  contact.resetContactLimits()
  const sent = await call({ body: note(), headers: headers({ "x-real-ip": "198.51.100.20" }) })
  assert.equal(sent.status, 200)
  assert.equal(sent.body.sent, true)
  assert.equal(posted.url, "https://api.resend.com/emails")
  assert.deepEqual(posted.body.to, ["info@cpexa.com"])
  assert.equal(posted.body.reply_to, "member@example.com")
  assert.equal(posted.body.from, "CPEXA <notices@cpexa.com>")
  assert.match(posted.body.text, /purchasing card program/)
  process.env.RESEND_FROM = "mailto:notices@cpexa.com"
  posted = undefined
  const mailto = await call({ body: note({ category: "Expert guidance", message: "Please have a CPEXA program specialist follow up." }), headers: headers({ "x-real-ip": "198.51.100.27" }) })
  assert.equal(mailto.body.sent, true)
  assert.equal(posted.body.from, "notices@cpexa.com")
  assert.deepEqual(posted.body.to, ["myexpert@cpexa.com"])
  process.env.RESEND_FROM = "CPEXA <notices@cpexa.com>"

  posted = undefined
  const expert = await call({
    body: note({ category: "Human assistance", message: "Please have a CPEXA expert follow up." }),
    headers: headers({ "x-real-ip": "198.51.100.24" }),
  })
  assert.equal(expert.body.sent, true)
  assert.deepEqual(posted.body.to, ["myexpert@cpexa.com"])
  const specialist = await call({
    body: note({ category: "Expert guidance", message: "Please have a CPEXA program specialist follow up." }),
    headers: headers({ "x-real-ip": "198.51.100.26" }),
  })
  assert.equal(specialist.body.sent, true)
  assert.deepEqual(posted.body.to, ["myexpert@cpexa.com"])
  assert.match(specialist.body.message, /Thank you for connecting with CPEXA/)
  process.env.CPEXA_INQUIRY_EMAIL = "rondadj@cpexa.com"
  const legacy = await call({ body: note(), headers: headers({ "x-real-ip": "198.51.100.25" }) })
  assert.equal(legacy.body.sent, true)
  assert.deepEqual(posted.body.to, ["info@cpexa.com"])
  delete process.env.CPEXA_INQUIRY_EMAIL

  posted = undefined
  const trap = await call({ body: note({ company: "filled" }), headers: headers({ "x-real-ip": "198.51.100.21" }) })
  assert.equal(trap.status, 200)
  assert.equal(posted, undefined)

  global.fetch = async () => ({ ok: false, status: 422 })
  const failed = await call({ body: note(), headers: headers({ "x-real-ip": "198.51.100.22" }) })
  assert.equal(failed.status, 502)
  assert.equal(failed.body.contact, undefined)
  assert.equal(JSON.stringify(failed.body).includes("rondadj"), false)

  contact.resetContactLimits()
  global.fetch = async () => ({ ok: true })
  for (let i = 0; i < 5; i += 1) {
    const ok = await call({ body: note(), headers: headers({ "x-real-ip": "198.51.100.23" }) })
    assert.equal(ok.status, 200)
  }
  const paused = await call({ body: note(), headers: headers({ "x-real-ip": "198.51.100.23" }) })
  assert.equal(paused.status, 429)

  global.fetch = originalFetch
  delete process.env.RESEND_API_KEY
  delete process.env.RESEND_FROM
  console.log("contact tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
