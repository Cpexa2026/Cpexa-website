import assert from "node:assert/strict"
import fs from "node:fs"
import { motionCss, mountInteractMotion } from "./interact-motion.mjs"

const site = fs.readFileSync(new URL("./site.html", import.meta.url), "utf8")
const arrival = site.slice(site.indexOf("@media(prefers-reduced-motion:no-preference)"), site.indexOf("@keyframes arrive"))
assert.match(arrival, /#pageView>\*\{animation:arrive \.6s ease-out both\}/)
const published = fs.readFileSync(new URL("./builder/src/styles.css", import.meta.url), "utf8")
assert.match(published, /@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*\.mk-site main > \* \{ animation: mk-rise/)

assert.match(motionCss, /prefers-reduced-motion: no-preference/)
assert.match(motionCss, /#pageView\.is-arriving/)
assert.match(motionCss, /\.dialog-backdrop\.open\.is-closing/)
assert.match(motionCss, /a:hover, a:focus-visible, a\.is-pointed/)
assert.match(motionCss, /box-shadow: inset 0 -2px 0 #b99342/)
assert.match(motionCss, /\.ed-list li:hover/)
assert.match(motionCss, /\.ed-rail div:hover/)
assert.match(motionCss, /\.ed-below > div:hover/)
assert.match(motionCss, /\.feature-event:hover/)
assert.match(motionCss, /\.ed-policy article > section:hover/)
assert.match(motionCss, /\.ed-resources #resourceGrid \.resource-card:is\(:hover, :focus-visible, \.is-pointed\) \{ animation: none; transform: translateY\(-3px\); \}/)
assert.match(motionCss, /\.ed-rail div:is\(:hover, :focus-visible, \.is-pointed\) dt \{ color: #8a713d; \}/)
assert.match(site, /\.ed-policy article>section,\.ed-sample\):hover :is\(h2,h3\)/)
assert.doesNotMatch(motionCss, /0 0 18px 2px rgba\(230,199,131,\.55\)/)
assert.doesNotMatch(motionCss, /\.benefit:hover/)
assert.doesNotMatch(motionCss, /\.benefit:is\(:hover/)
assert.match(motionCss, /button:hover, button:focus-visible, button\.is-pointed/)
assert.match(published, /\.mk-site :is\(a, button\):is\(:hover, :focus-visible\)/)
assert.doesNotMatch(motionCss, /prefers-reduced-motion:\s*reduce/)

const idle = mountInteractMotion({ getElementById() { return null }, querySelectorAll() { return [] } })
assert.equal(typeof idle.destroy, "function")
idle.destroy()

function list() {
  const names = new Set()
  return {
    add(name) { names.add(name) },
    remove(name) { names.delete(name) },
    contains(name) { return names.has(name) },
  }
}
const observed = []
const instances = []
class MutationObserver {
  constructor(callback) { this.callback = callback; instances.push(this) }
  observe(node) { observed.push(node) }
  disconnect() {}
}
class IntersectionObserver {
  constructor(callback) { this.callback = callback }
  observe(node) { this.callback([{ target: node, isIntersecting: true }]) }
  unobserve() {}
  disconnect() {}
}
const page = { id: "pageView", hidden: false, childElementCount: 1, classList: list(), getBoundingClientRect() {} }
const events = { id: "eventContent", classList: list(), getBoundingClientRect() {} }
const section = { classList: list() }
const style = { id: "", textContent: "" }
const head = { append() {} }
const body = {}
const doc = {
  head,
  body,
  documentElement: head,
  createElement() { return style },
  getElementById(id) {
    if (id === "cpexa-interact-motion") return null
    if (id === "pageView") return page
    if (id === "eventContent") return events
    return null
  },
  querySelectorAll() { return [section] },
  defaultView: {
    MutationObserver,
    IntersectionObserver,
    matchMedia() { return { matches: false } },
  },
}
const motion = mountInteractMotion(doc)
assert.equal(style.id, "cpexa-interact-motion")
assert.equal(page.classList.contains("is-arriving"), false)
assert.equal(section.classList.contains("is-seen"), true)
assert.equal(observed[0], body)
instances[0].callback([{ target: page, addedNodes: [] }])
assert.equal(page.classList.contains("is-arriving"), true)
instances[0].callback([{ target: events, addedNodes: [] }])
assert.equal(events.classList.contains("is-arriving"), true)
const status = { classList: list(), textContent: "Signed in.", querySelector() { return null } }
status.classList.add("form-status")
instances[0].callback([{ target: status, addedNodes: [] }])
assert.equal(status.classList.contains("is-speaking"), true)
motion.destroy()

const listeners = {}
const remember = (bucket, name, fn) => { (listeners[bucket + name] ||= []).push(fn) }
const link = { classList: list(), closest(sel) { return sel.includes("a, button") ? link : null }, matches() { return false } }
const empty = { closest() { return null }, matches() { return false } }
let under = link
const pointerDoc = {
  head,
  body,
  documentElement: head,
  createElement() { return { id: "", textContent: "" } },
  getElementById() { return null },
  querySelectorAll() { return [] },
  elementFromPoint() { return under },
  addEventListener(name, fn) { remember("doc", name, fn) },
  removeEventListener() {},
  defaultView: {
    MutationObserver,
    IntersectionObserver,
    matchMedia() { return { matches: false } },
    addEventListener(name, fn) { remember("view", name, fn) },
    removeEventListener() {},
  },
}
const pointing = mountInteractMotion(pointerDoc)
listeners.viewpointermove[0]({ clientX: 12, clientY: 24 })
assert.equal(link.classList.contains("is-pointed"), true)
listeners.viewpointermove[0]({ clientX: 12, clientY: 24 })
assert.equal(link.classList.contains("is-pointed"), true)
under = empty
listeners.viewscroll[0]()
assert.equal(link.classList.contains("is-pointed"), false)
pointing.destroy()

const reduced = mountInteractMotion({
  ...doc,
  getElementById() { return null },
  defaultView: { ...doc.defaultView, matchMedia() { return { matches: true } } },
})
assert.equal(reduced.destroy(), undefined)
console.log("interact motion tests passed")
