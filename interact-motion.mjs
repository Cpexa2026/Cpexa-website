/**
 * Motion for page changes, dialogs, event lists, and the sections below the hero.
 * The hero canvas stays in hero-motion.mjs. Reduced motion skips every animation.
 */
export const motionCss = `
@media (prefers-reduced-motion: no-preference) {
  #pageView.is-arriving .ed { animation: cpexa-rise .52s cubic-bezier(.22,.61,.36,1) both; }
  #eventContent.is-arriving > * { animation: cpexa-rise .42s cubic-bezier(.22,.61,.36,1) both; }
  #staffView.is-arriving > *, #recordList.is-arriving > * { animation: cpexa-rise .38s cubic-bezier(.22,.61,.36,1) both; }
  #staffView.is-arriving > *:nth-child(2), #recordList.is-arriving > *:nth-child(2) { animation-delay: .05s; }
  main > .section.is-seen, .pathways.is-seen { animation: cpexa-rise .62s cubic-bezier(.22,.61,.36,1) both; }
  .dialog-backdrop.open { animation: cpexa-fade .28s ease both; }
  .dialog-backdrop.open .dialog { animation: cpexa-dialog-in .36s cubic-bezier(.22,.61,.36,1) both; }
  .dialog-backdrop.open.is-closing { animation: cpexa-fade-out .22s ease both; pointer-events: none; }
  .dialog-backdrop.open.is-closing .dialog { animation: cpexa-dialog-out .22s ease both; }
  a, button, summary, [role="button"], .text-link, .chip, .tab, .service-item, .resource-card, .event-row, .feature-event, .benefit, .tile, .page-callout, .ed-list li, .ed-rail div, .ed-below > div, .ed-policy article > section, .ed-sample {
    transition: transform .2s cubic-bezier(.22,.61,.36,1), background-color .18s, color .18s, border-color .18s, box-shadow .18s, letter-spacing .2s;
  }
  a:hover, a:focus-visible, a.is-pointed,
  button:hover, button:focus-visible, button.is-pointed,
  summary:hover, summary:focus-visible, summary.is-pointed { transform: translateY(-2px); }
  .btn:hover, .btn:focus-visible, .btn.is-pointed,
  .service-item:hover, .service-item:focus-visible, .service-item.is-pointed,
  .resource-card:hover, .resource-card:focus-visible, .resource-card.is-pointed,
  .event-row:hover, .event-row:focus-visible, .event-row.is-pointed,
  .feature-event:hover, .feature-event:focus-visible, .feature-event.is-pointed,
  .benefit:hover, .benefit:focus-visible, .benefit.is-pointed,
  .tile:hover, .tile:focus-visible, .tile.is-pointed,
  .page-callout:hover, .page-callout:focus-visible, .page-callout.is-pointed,
  .ed-list li:hover, .ed-list li:focus-visible, .ed-list li.is-pointed,
  .ed-rail div:hover, .ed-rail div:focus-visible, .ed-rail div.is-pointed,
  .ed-below > div:hover, .ed-below > div:focus-visible, .ed-below > div.is-pointed,
  .ed-policy article > section:hover, .ed-policy article > section:focus-visible, .ed-policy article > section.is-pointed,
  .ed-sample:hover, .ed-sample:focus-visible, .ed-sample.is-pointed { transform: translateY(-3px); }
  .ed-resources #resourceGrid .resource-card:is(:hover, :focus-visible, .is-pointed) { animation: none; transform: translateY(-3px); }
  :is(.service-item, .resource-card, .event-row, .feature-event, .tile, .page-callout, .ed-list li, .ed-below > div, .ed-policy article > section, .ed-sample):is(:hover, :focus-visible, .is-pointed) :is(h2, h3),
  .ed-rail div:is(:hover, :focus-visible, .is-pointed) dt { color: #8a713d; }
  .benefit:is(:hover, :focus-visible, .is-pointed) h3 { color: #e6c783; }
  :is(.service-item, .benefit, .resource-card, .event-row, .feature-event, .tile, .page-callout, .ed-list li, .ed-rail div, .ed-below > div, .ed-policy article > section, .ed-sample):is(:hover, :focus-visible, .is-pointed) .text-link { letter-spacing: .3px; }
  .flip-card:hover, .flip-card:focus-visible, .flip-card.is-pointed,
  .flip-toggle:hover, .flip-toggle:focus-visible, .flip-toggle.is-pointed,
  .flip-return:hover, .flip-return:focus-visible, .flip-return.is-pointed { transform: none; }
  a:active, button:active, .btn:active, .chip:active, .tab:active { transform: translateY(0) scale(.98); }
  .btn span, .text-link span { display: inline-block; transition: transform .2s cubic-bezier(.22,.61,.36,1); }
  .btn:hover span, .btn.is-pointed span, .text-link:hover span, .text-link.is-pointed span { transform: translate(3px, -2px); }
  :is(#nav a, .footer-links a, .utility a, .text-link):is(:hover, :focus-visible, .is-pointed),
  #nav a[aria-current="page"] { box-shadow: inset 0 -2px 0 #b99342; }
  .form-status.is-speaking:not(:empty) { animation: cpexa-fade .32s ease both; }
}
@keyframes cpexa-rise { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
@keyframes cpexa-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes cpexa-fade-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes cpexa-dialog-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@keyframes cpexa-dialog-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(8px); } }
`

export function mountInteractMotion(doc = globalThis.document) {
  const view = doc?.defaultView || globalThis
  if (!doc?.getElementById || !view.MutationObserver || !view.IntersectionObserver) return { destroy() {} }
  const reduce = view.matchMedia ? view.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false }
  if (reduce.matches) return { destroy() {} }
  if (!doc.getElementById("cpexa-interact-motion")) {
    const style = doc.createElement("style")
    style.id = "cpexa-interact-motion"
    style.textContent = motionCss
    ;(doc.head || doc.documentElement).append(style)
  }
  const cleanups = []
  const pulse = (node) => {
    if (!node?.classList) return
    node.classList.remove("is-arriving")
    if (typeof node.getBoundingClientRect === "function") node.getBoundingClientRect()
    node.classList.add("is-arriving")
  }
  const page = doc.getElementById("pageView")
  const events = doc.getElementById("eventContent")
  const targets = new Set([page, events].filter(Boolean))
  const watch = new view.MutationObserver((records) => {
    for (const record of records) {
      const node = record.target?.nodeType === 3 ? record.target.parentElement : record.target
      if (node === page) {
        if (page.hidden || !page.childElementCount) page.classList.remove("is-arriving")
        else pulse(page)
      } else if (node === events || node?.id === "staffView" || node?.id === "recordList") {
        pulse(node)
      } else if (node?.classList?.contains("form-status")) {
        node.classList.remove("is-speaking")
        if (node.textContent) node.classList.add("is-speaking")
      }
      for (const added of record.addedNodes) {
        if (added?.id === "staffView" || added?.id === "recordList") pulse(added)
        const status = added?.classList?.contains("form-status") ? added : added?.querySelector?.(".form-status")
        if (status?.textContent) status.classList.add("is-speaking")
      }
    }
  })
  const root = doc.body || doc.documentElement
  if (root) watch.observe(root, { childList: true, subtree: true, characterData: true })
  cleanups.push(() => watch.disconnect())
  const sections = [...doc.querySelectorAll("main > .section, .pathways")]
  if (sections.length) {
    const seen = new view.IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add("is-seen")
        seen.unobserve(entry.target)
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 })
    for (const section of sections) seen.observe(section)
    cleanups.push(() => seen.disconnect())
  }
  let pointed = null
  let pointer = null
  const pointable = (node) => {
    const el = node?.closest?.("a, button, summary, [role='button']")
    if (!el || el.matches?.(".skip, .flip-card, .flip-toggle, .flip-return") || el.closest?.(".flip-card")) return null
    return el
  }
  const follow = () => {
    if (!pointer || typeof doc.elementFromPoint !== "function") return
    const hit = pointable(doc.elementFromPoint(pointer.x, pointer.y))
    if (hit === pointed) return
    pointed?.classList?.remove("is-pointed")
    hit?.classList?.add("is-pointed")
    pointed = hit
  }
  const onMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY }
    follow()
  }
  const onLeave = () => {
    pointer = null
    pointed?.classList?.remove("is-pointed")
    pointed = null
  }
  if (typeof view.addEventListener === "function") {
    view.addEventListener("pointermove", onMove, { passive: true })
    view.addEventListener("scroll", follow, { passive: true })
    doc.addEventListener?.("scroll", follow, { capture: true, passive: true })
    doc.addEventListener?.("pointerleave", onLeave)
    cleanups.push(() => {
      view.removeEventListener("pointermove", onMove)
      view.removeEventListener("scroll", follow)
      doc.removeEventListener?.("scroll", follow, { capture: true })
      doc.removeEventListener?.("pointerleave", onLeave)
      onLeave()
    })
  }
  return { destroy() { for (const cleanup of cleanups) cleanup() }, targets }
}
