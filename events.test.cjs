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
  const closed = await call("/api/events")
  assert.equal(closed.status, 200)
  assert.deepEqual(closed.body.events, [])
  assert.deepEqual(closed.body.recordings, [])
  assert.equal(closed.body.broadcast, "off")
  assert.equal(closed.body.boxOffice, "missing")
  assert.equal(closed.body.stream, "missing")
  assert.equal(calls, 0)

  process.env.TICKETTAILOR_API_KEY = "not a key"
  events.resetEventsCache()
  const rejected = await call("/api/events")
  assert.equal(rejected.body.boxOffice, "rejected")
  assert.equal(calls, 0)
  delete process.env.TICKETTAILOR_API_KEY

  process.env.TICKETTAILOR_API_KEY = "sk_test_key_123456"
  process.env.CLOUDFLARE_ACCOUNT_ID = "a".repeat(32)
  process.env.CLOUDFLARE_STREAM_TOKEN = "cloudflare_stream_token_123456"
  events.resetEventsCache()
  global.fetch = async (url) => {
    calls += 1
    const address = String(url)
    if (address.includes("tickettailor.com") && !address.includes("starting_after")) {
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              id: "ev_17022027",
              status: "published",
              name: "Houston Workshop <script>",
              start: { date: "2027-02-17" },
              checkout_url: "https://www.tickettailor.com/checkout/view-event/id/17022027/chk/abc",
              secret_notes: "do not leak",
            },
            {
              id: "ev_8",
              status: "draft",
              name: "Draft session",
              start: { date: "2027-03-01" },
              checkout_url: "https://www.tickettailor.com/checkout/view-event/id/8/chk/draft",
            },
            {
              id: "ev_70",
              status: "published",
              name: "Online roundtable",
              online_event: true,
              start: { date: "2027-03-20" },
              checkout_url: "https://www.tickettailor.com/checkout/view-event/id/70/chk/live",
            },
            {
              id: "ev_9",
              status: "published",
              name: "Spring roundtable",
              start: { date: "2027-04-02" },
              checkout_url: "https://evil.example/checkout",
            },
            {
              id: "ev_12",
              status: "published",
              name: "Past online session <bad>",
              online_event: true,
              start: { date: "2020-06-01" },
              checkout_url: "https://www.tickettailor.com/checkout/view-event/id/12/chk/old",
              playback: { hls: "https://example.invalid/secret.m3u8" },
            },
            {
              id: "ev_1",
              status: "published",
              name: "Last year",
              start: { date: "2020-01-01" },
              checkout_url: "https://www.tickettailor.com/checkout/view-event/id/1/chk/old",
            },
            { id: "not-an-id", status: "published", name: "Skipped", start: { date: "2027-05-01" } },
          ],
          links: { next: "https://api.tickettailor.com/v1/events?limit=100&starting_after=ev_9" },
        }),
      }
    }
    if (address.includes("starting_after")) {
      return {
        ok: true,
        json: async () => ({
          data: [{
            id: "ev_44",
            status: "published",
            name: "Office hours",
            start: { date: "2027-06-11" },
            checkout_url: "https://www.tickettailor.com/checkout/view-event/id/44/chk/ok",
          }],
          links: { next: "https://evil.example/v1/events?starting_after=ev_44" },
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
  const open = await call("/api/events")
  assert.equal(open.body.broadcast, "live")
  assert.equal(open.body.boxOffice, "ready")
  assert.equal(open.body.stream, "ready")
  assert.deepEqual(open.body.events, [])
  assert.deepEqual(open.body.recordings, [])
  assert.equal(open.body.workshop.coming, "Coming in 2027")
  assert.equal(open.body.workshop.headline, "Good ideas. Better together.")
  assert.equal(open.body.testing, false)
  assert.equal(JSON.stringify(open.body).includes("checkout"), false)
  assert.equal(JSON.stringify(open.body).includes("February"), false)
  const full = await events.loadCatalog()
  assert.deepEqual(full.events.map((item) => item.id), ["ev_17022027", "ev_70", "ev_9", "ev_44"])
  assert.equal(full.events[0].name, "Houston Workshop script")
  assert.equal(full.events[0].format, "in-person")
  assert.equal(full.events[0].label, "February 17, 2027")
  assert.equal(full.events[0].month, "FEB")
  assert.equal(full.events[0].day, "17")
  assert.equal(full.events[0].checkoutUrl, "https://www.tickettailor.com/checkout/view-event/id/17022027/chk/abc")
  assert.equal(full.events[1].format, "online")
  assert.equal(full.events[1].checkoutUrl, "https://www.tickettailor.com/checkout/view-event/id/70/chk/live")
  assert.equal(full.events[2].checkoutUrl, "")
  assert.deepEqual(full.recordings.map((item) => item.id), ["ev_12"])
  assert.equal(full.recordings[0].name, "Past online session bad")
  assert.equal(full.recordings[0].format, "online")
  assert.equal(full.recordings[0].checkoutUrl, undefined)
  assert.equal(JSON.stringify(open.body).includes("secret.m3u8"), false)
  assert.equal(JSON.stringify(open.body).includes("playback-secret"), false)
  assert.equal(JSON.stringify(open.body).includes("hidden"), false)
  assert.equal(JSON.stringify(open.body).includes("do not leak"), false)
  assert.equal(JSON.stringify(open.body).includes("<"), false)
  assert.equal(calls, 3)
  const cached = await call("/api/events?event=houston-workshop")
  assert.equal(cached.body.events.length, 0)
  assert.equal(cached.body.recordings.length, 0)
  assert.equal(calls, 3)

  events.resetEventsCache()
  global.fetch = async () => {
    throw new Error("down")
  }
  const failed = await call("/api/events")
  assert.deepEqual(failed.body.events, [])
  assert.deepEqual(failed.body.recordings, [])
  assert.equal(failed.body.broadcast, "off")
  assert.equal(failed.body.boxOffice, "unreachable")
  assert.equal(failed.body.stream, "unreachable")

  delete process.env.TICKETTAILOR_API_KEY
  delete process.env.CLOUDFLARE_ACCOUNT_ID
  delete process.env.CLOUDFLARE_STREAM_TOKEN
  events.resetEventsCache()
  console.log("events tests passed")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
