const fs = require("node:fs")
const path = require("node:path")

const siteHtml = fs.readFileSync(path.join(__dirname, "site.html"), "utf8").replace(
  'data-protected-staff=""',
  `data-protected-staff="${encodeURIComponent(JSON.stringify(require("./pages.cjs").protectedStaffIds()))}"`,
)
const motion = fs.readFileSync(path.join(__dirname, "hero-motion.mjs"))
const interact = fs.readFileSync(path.join(__dirname, "interact-motion.mjs"))
const faviconIco = fs.readFileSync(path.join(__dirname, "favicon.ico"))
const faviconPng = fs.readFileSync(path.join(__dirname, "favicon.png"))

const headers = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "Content-Type": "text/html; charset=utf-8",
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error("too large"), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

module.exports = async (req, res) => {
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
  const url = new URL(req.url, "https://cpexa.invalid")
  if (url.pathname === "/api/ask") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, 2000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ message: "Ask a short question in your own words." }))
      return
    }
    try {
      await require("./ask.cjs").handleAsk(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ message: "The published answers could not be reached. Use the contact page, or try again in a moment." }))
      }
    }
    return
  }
  if (url.pathname === "/api/member") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, 8000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ message: "That request could not be read." }))
      return
    }
    try {
      await require("./member.cjs").handleMember(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ message: "Member access could not be reached." }))
      }
    }
    return
  }
  if (url.pathname === "/api/member-archive") {
    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", "GET, POST")
      res.statusCode = 405
      res.end()
      return
    }
    const cronSecret = String(process.env.CRON_SECRET || "").trim()
    if (cronSecret && req.headers.authorization !== `Bearer ${cronSecret}`) {
      res.statusCode = 401
      res.end()
      return
    }
    try {
      const result = await require("./member.cjs").settleArchives()
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.setHeader("Cache-Control", "no-store")
      res.statusCode = 200
      res.end(JSON.stringify(result))
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 200
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ sent: 0 }))
      }
    }
    return
  }
  if (url.pathname === "/api/account") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, 2000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ message: "Account setup could not read that request." }))
      return
    }
    try {
      await require("./account.cjs").handleAccount(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ message: "Account setup could not be reached. Try again in a moment." }))
      }
    }
    return
  }
  if (url.pathname === "/api/contact") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, 8000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ sent: false, message: "The contact form could not read that request." }))
      return
    }
    try {
      await require("./contact.cjs").handleContact(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ sent: false, contact: "rondadj@cpexa.com", message: "The note could not be sent. Email rondadj@cpexa.com directly." }))
      }
    }
    return
  }
  if (url.pathname === "/api/content") {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      const workspace = require("./workspace.cjs")
      const published = await workspace.published()
      const body = JSON.stringify({
        storage: published.storage || "unavailable",
        pages: published.pages,
        resources: published.resources,
        gallery: published.gallery,
        events: published.events || [],
      })
      res.statusCode = 200
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.setHeader("Cache-Control", "no-store")
      if (req.method === "HEAD") res.end()
      else res.end(body)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 200
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ storage: "unavailable", pages: {}, resources: [], gallery: [], events: [] }))
      }
    }
    return
  }
  if (url.pathname === "/api/staff") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, 2200000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ message: "The staff workspace could not read that request." }))
      return
    }
    try {
      await require("./staff.cjs").handleStaff(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ message: "The staff workspace could not be reached." }))
      }
    }
    return
  }
  if (url.pathname === "/api/pages") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, 200000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ message: "The page editor could not read that request." }))
      return
    }
    try {
      await require("./pages.cjs").handlePages(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ message: "The page editor could not be reached." }))
      }
    }
    return
  }
  if (url.pathname === "/api/billing" || url.pathname === "/api/stripe-webhook") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST")
      res.statusCode = 405
      res.end()
      return
    }
    try {
      req.bodyText = await readBody(req, url.pathname === "/api/stripe-webhook" ? 65536 : 2000)
    } catch (error) {
      res.statusCode = error.status || 400
      res.setHeader("Content-Type", "application/json; charset=utf-8")
      res.end(JSON.stringify({ message: "Payment could not read that request." }))
      return
    }
    try {
      const billing = require("./billing.cjs")
      if (url.pathname === "/api/stripe-webhook") await billing.handleWebhook(req, res)
      else await billing.handleBilling(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 500
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.end(JSON.stringify({ message: "Payment could not be reached. Nothing was charged." }))
      }
    }
    return
  }
  if (url.pathname === "/api/events") {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET")
      res.statusCode = 405
      res.end()
      return
    }
    if (req.method === "HEAD") {
      res.statusCode = 200
      res.end()
      return
    }
    try {
      await require("./events.cjs").handleEvents(req, res)
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 200
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.setHeader("Cache-Control", "no-store")
        res.end(JSON.stringify({ events: [], recordings: [], broadcast: "off", boxOffice: "unreachable", stream: "unreachable" }))
      }
    }
    return
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405
    res.end()
    return
  }
  if (url.pathname.startsWith("/admin/assets/")) {
    const pages = require("./pages.cjs")
    const file = pages.assetFile(url.pathname)
    if (!file) {
      res.statusCode = 404
      res.end()
      return
    }
    const type = file.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8"
    res.setHeader("Content-Type", type)
    res.setHeader("Cache-Control", "public, max-age=3600")
    res.statusCode = 200
    if (req.method === "HEAD") res.end()
    else res.end(fs.readFileSync(file))
    return
  }
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/pages")) {
    const pages = require("./pages.cjs")
    let user = null
    try {
      user = await require("./account.cjs").currentUser(req, res)
    } catch {
      user = null
    }
    const role = user && await require("./account.cjs").assignedRole(user.email)
    res.setHeader("Cache-Control", "no-store")
    if (!user) {
      res.statusCode = 401
      res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Pages | CPEXA</title><p>${pages.SIGN_IN}</p><p><a href="/sign-in?next=/admin/pages">Sign in</a></p>`)
      return
    }
    if (role !== "owner" && role !== "editor") {
      res.statusCode = 403
      res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Pages | CPEXA</title><p>${pages.DENIED}</p>`)
      return
    }
    const preview = url.pathname.match(/^\/admin\/pages\/([0-9a-f-]{36})\/preview$/i)
    if (preview) {
      const payload = await pages.readDraft(preview[1])
      if (!payload) {
        res.statusCode = 404
        res.end("<!doctype html><html lang=\"en\"><title>Page not found | CPEXA</title><p>That page is not on the list.</p>")
        return
      }
      res.statusCode = 200
      res.end(pages.fillDocument({ ...payload, preview: true }))
      return
    }
    try {
      res.statusCode = 200
      if (req.method === "HEAD") res.end()
      else res.end(pages.editorDocument())
    } catch {
      res.statusCode = 503
      res.end("<!doctype html><html lang=\"en\"><title>Pages | CPEXA</title><p>The page editor has not been built.</p>")
    }
    return
  }
  const pages = require("./pages.cjs")
  const site = pages.siteByPath(url.pathname)
  if ((req.method === "GET" || req.method === "HEAD") && site && !pages.protectedPath(url.pathname)) {
    try {
      const live = await pages.publishedPage(site.slug)
      if (live.page) {
        res.setHeader("Cache-Control", "no-store")
        res.statusCode = 200
        if (req.method === "HEAD") res.end()
        else res.end(pages.fillDocument(live.page))
        return
      }
    } catch {
      // The current page stays available when page storage cannot be read.
    }
  }
  const marketingSlug = url.pathname.slice(1)
  if (req.method === "GET" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(marketingSlug) && !pages.RESERVED.has(marketingSlug)) {
    try {
      const live = await pages.publishedPage(marketingSlug)
      if (live.page) {
        res.setHeader("Cache-Control", "no-store")
        res.statusCode = 200
        if (req.method === "HEAD") res.end()
        else res.end(pages.fillDocument(live.page))
        return
      }
      const waiting = live.connected ? await pages.draftWaiting(marketingSlug) : { waiting: false }
      if (waiting.waiting) {
        res.setHeader("Cache-Control", "no-store")
        res.statusCode = 404
        res.end("<!doctype html><html lang=\"en\"><title>Page not found | CPEXA</title><p>This page is not published.</p>")
        return
      }
    } catch {
      res.statusCode = 503
      res.end("<!doctype html><html lang=\"en\"><title>Page unavailable | CPEXA</title><p>That page could not be loaded.</p>")
      return
    }
  }
  if (url.pathname === "/member-live.mjs") {
    res.setHeader("Content-Type", "text/javascript; charset=utf-8")
    res.statusCode = 200
    if (req.method === "HEAD") res.end()
    else res.end(fs.readFileSync(path.join(__dirname, "member-live.mjs")))
    return
  }
  if (url.pathname === "/favicon.ico" || url.pathname === "/favicon.png" || url.pathname === "/apple-touch-icon.png") {
    const ico = url.pathname === "/favicon.ico"
    res.setHeader("Content-Type", ico ? "image/x-icon" : "image/png")
    res.statusCode = 200
    if (req.method === "HEAD") res.end()
    else res.end(ico ? faviconIco : faviconPng)
    return
  }
  if (url.pathname === "/hero-motion.mjs" || url.pathname === "/interact-motion.mjs") {
    res.setHeader("Content-Type", "text/javascript; charset=utf-8")
    res.statusCode = 200
    if (req.method === "HEAD") res.end()
    else res.end(url.pathname === "/hero-motion.mjs" ? motion : interact)
    return
  }
  res.statusCode = 200
  if (req.method === "GET") {
    require("./member.cjs").countView(url.pathname).catch(() => {})
  }
  if (pages.protectedPath(url.pathname)) res.setHeader("Cache-Control", "no-store")
  if (req.method === "HEAD") {
    res.end()
    return
  }
  res.end(siteHtml)
}
