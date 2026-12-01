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
  .btn, .text-link, .chip, .tab, .service-item, .resource-card, .event-row, .benefit, #nav a {
    transition: transform .2s cubic-bezier(.22,.61,.36,1), background .18s, color .18s, border-color .18s, letter-spacing .2s;
  }
  .btn:hover, .service-item:hover, .resource-card:hover, .event-row:hover, .benefit:hover { transform: translateY(-3px); }
  .btn:active, .chip:active, .tab:active { transform: translateY(0) scale(.98); }
  .btn span, .text-link span { display: inline-block; transition: transform .2s cubic-bezier(.22,.61,.36,1); }
  .btn:hover span, .text-link:hover span { transform: translate(3px, -2px); }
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
  return { destroy() { for (const cleanup of cleanups) cleanup() }, targets }
}
