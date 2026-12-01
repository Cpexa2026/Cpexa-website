const assert = require("node:assert/strict")
const { Readable } = require("node:stream")

delete process.env.TICKETTAILOR_API_KEY
delete process.env.TICKETTAILOR_EVENT_ID
delete process.env.CLOUDFLARE_ACCOUNT_ID
delete process.env.CLOUDFLARE_STREAM_TOKEN

const events = require("./events.cjs")
const handler = require("./server.cjs")

function call(url) {
  const req = Readable.from([])
  req.method = "GET"
  req.url = url
  req.headers = { host: "127.0.0.1:3921" }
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

async function main() {
  events.resetEventsCache()
  let calls = 0
  global.fetch = async () => {
    calls += 1
    return { ok: true, json: async () => ({}) }
  }
  const closed = await call("/api/events?event=houston-workshop")
  assert.equal(closed.status, 200)
  assert.equal(closed.body.tickets, false)
  assert.equal(closed.body.checkoutUrl, "")
  assert.equal(closed.body.broadcast, "off")
  assert.equal(calls, 0)

  const other = await call("/api/events?event=strategic-partner")
  assert.equal(other.body.tickets, false)
  assert.equal(calls, 0)

  process.env.TICKETTAILOR_API_KEY = "sk_test_key_123456"
  process.env.TICKETTAILOR_EVENT_ID = "ev_17022027"
  process.env.CLOUDFLARE_ACCOUNT_ID = "a".repeat(32)
  process.env.CLOUDFLARE_STREAM_TOKEN = "cloudflare_stream_token_123456"
  events.resetEventsCache()
  global.fetch = async (url) => {
    calls += 1
    if (String(url).includes("tickettailor.com")) {
      return {
        ok: true,
        json: async () => ({
          data: {
            status: "published",
            checkout_url: "https://www.tickettailor.com/checkout/view-event/id/17022027/chk/abc",
            secret_notes: "do not leak",
          },
        }),
      }
    }
    return {
      ok: true,
      json: async () => ({
        success: true,
        result: [{ uid: "playback-secret", rtmps: { streamKey: "hidden" }, status: { current: { state: "connected" } } }],
      }),
    }
  }
  calls = 0
  const open = await call("/api/events?event=houston-workshop")
  assert.equal(open.body.tickets, true)
  assert.equal(open.body.checkoutUrl, "https://www.tickettailor.com/checkout/view-event/id/17022027/chk/abc")
  assert.equal(open.body.broadcast, "live")
  assert.equal(JSON.stringify(open.body).includes("playback-secret"), false)
  assert.equal(JSON.stringify(open.body).includes("hidden"), false)
  assert.equal(calls, 2)

  events.resetEventsCache()
  global.fetch = async (url) => {
    if (String(url).includes("tickettailor.com")) {
      return { ok: true, json: async () => ({ status: "published", checkout_url: "https://evil.example/checkout" }) }
    }
    return { ok: true, json: async () => ({ success: true, result: [] }) }
  }
  const rejected = await call("/api/events?event=houston-workshop")
  assert.equal(rejected.body.tickets, false)
  assert.equal(rejected.body.checkoutUrl, "")
  assert.equal(rejected.body.broadcast, "connected")

  events.resetEventsCache()
  global.fetch = async () => ({ ok: true, json: async () => ({ status: "draft", checkout_url: "https://www.tickettailor.com/checkout/view-event/id/1/chk/a" }) })
  const draft = await call("/api/events?event=houston-workshop")
  assert.equal(draft.body.tickets, false)

  delete process.env.TICKETTAILOR_API_KEY
  delete process.env.TICKETTAILOR_EVENT_ID
  delete process.env.CLOUDFLARE_ACCOUNT_ID
  delete process.env.CLOUDFLARE_STREAM_TOKEN
  events.resetEventsCache()
  console.log("events tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
