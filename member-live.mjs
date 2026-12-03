(() => {
async function memberPost(body) {
  const response = await fetch("/api/member", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return response.json().catch(() => ({}))
}

function note(parent, text) {
  let status = parent.querySelector(".form-status")
  if (!status) {
    status = document.createElement("p")
    status.className = "form-status"
    status.setAttribute("aria-live", "polite")
    parent.append(status)
  }
  status.textContent = text
}

function applyIdentity(root, profile) {
  if (!root || !profile || !profile.email) return
  const label = profile.name || profile.email
  const status = profile.member ? "Active membership" : "Membership is not active"
  const header = root.querySelector("header p")
  if (header) header.textContent = `${label} · ${status}`
  root.querySelectorAll(".ed-rail div").forEach((row) => {
    const key = row.querySelector("dt")
    const value = row.querySelector("dd")
    if (!key || !value) return
    if (key.textContent === "Member") value.textContent = label
    if (key.textContent === "Status") value.textContent = profile.member ? "Active" : "Not active"
  })
}

async function paintAccount() {
  const root = document.getElementById("pageView")
  if (!root) return
  const profile = await memberPost({ action: "profile" })
  applyIdentity(root, profile)
  const form = root.querySelector('form[data-demo="profile"]')
  if (!form || form.dataset.member === "yes") return
  const name = form.querySelector("input")
  const button = form.querySelector("button")
  const boxes = root.querySelectorAll('input[type="checkbox"]')
  if (name && profile.name) name.value = profile.name
  if (boxes[0]) boxes[0].checked = Boolean(profile.saveHistory)
  if (boxes[1]) boxes[1].checked = Boolean(profile.study)
  form.dataset.member = "yes"
  if (button) button.textContent = "Save profile"
  form.addEventListener("submit", async (event) => {
    event.preventDefault()
    const saved = await memberPost({
      action: "profile",
      name: name ? name.value : "",
      saveHistory: Boolean(boxes[0] && boxes[0].checked),
      study: Boolean(boxes[1] && boxes[1].checked),
    })
    if (saved.saved) {
      profile.name = saved.name
      profile.saveHistory = saved.saveHistory
      profile.study = saved.study
      applyIdentity(root, profile)
    }
    note(form, saved.saved ? "Saved. History and staff study stay separate." : (saved.message || "That profile could not be saved."))
  })
}

async function paintThreads() {
  const root = document.getElementById("pageView")
  const list = root && root.querySelector(".ed-threads")
  if (!list) return
  const body = await memberPost({ action: "threads" })
  list.replaceChildren()
  const rows = body.rows || []
  if (!body.connected) {
    const copy = document.createElement("p")
    copy.textContent = "Saved conversations are not connected yet."
    list.append(copy)
    return
  }
  if (!rows.length) {
    const copy = document.createElement("p")
    copy.textContent = "No saved conversation yet. Turn on saved history in your account, then ask a question."
    list.append(copy)
    return
  }
  for (const row of rows) {
    const button = document.createElement("button")
    button.type = "button"
    const strong = document.createElement("strong")
    strong.textContent = row.title
    button.append(strong)
    button.addEventListener("click", () => {
      sessionStorage.setItem("cpexa-thread", row.id)
      if (window.fabricOpen) window.fabricOpen(row.title)
    })
    list.append(button)
  }
  const remove = document.createElement("button")
  remove.type = "button"
  remove.className = "btn outline"
  remove.textContent = "Delete saved conversations"
  remove.addEventListener("click", async () => {
    if (!window.confirm("Delete saved conversations on this account? A study copy is removed from the archive too.")) return
    const result = await memberPost({ action: "delete" })
    note(list, result.message || "Saved conversations could not be removed.")
    if (result.ok) paintThreads()
  })
  list.append(remove)
}

async function paintWatch(eventId, slotId) {
  const slot = document.getElementById(slotId || "watchNote")
  if (!slot || !eventId) return
  const body = await memberPost({ action: "watch", eventId })
  if (!body.iframe || !body.iframe.startsWith("https://iframe.videodelivery.net/")) {
    slot.textContent = body.message || "Playback is not ready for this event."
    return
  }
  slot.replaceChildren()
  const frame = document.createElement("iframe")
  frame.src = body.iframe
  frame.title = "Event video"
  frame.allow = "accelerometer; autoplay; encrypted-media; picture-in-picture"
  frame.allowFullscreen = true
  frame.style.width = "100%"
  frame.style.aspectRatio = "16 / 9"
  frame.style.border = "0"
  slot.append(frame)
  const expiry = document.createElement("p")
  expiry.textContent = "This viewing link expires. A hidden recording does not open a new link."
  slot.append(expiry)
}

window.cpexaMember = function cpexaMember(id, arg) {
  if (id === "account" || id === "dashboard") paintAccount()
  if (id === "conversations") paintThreads()
  if (id === "watch") paintWatch(arg)
  if (id === "recording") paintWatch(arg, "recordingNote")
}

window.cpexaPortal = async function cpexaPortal() {
  const body = await fetch("/api/billing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "portal" }),
  }).then((response) => response.json()).catch(() => ({}))
  if (body.url) {
    location.assign(body.url)
    return
  }
  const root = document.getElementById("pageView") || document.body
  note(root, body.message || "The billing page could not be opened.")
}

const originalFetch = window.fetch
window.fetch = function memberFetch(url, options) {
  const address = String(url)
  if (address.includes("/api/ask") && options && typeof options.body === "string") {
    try {
      const data = JSON.parse(options.body)
      const thread = sessionStorage.getItem("cpexa-thread")
      if (thread && !data.thread) {
        data.thread = thread
        options = { ...options, body: JSON.stringify(data) }
      }
    } catch {
      /* The original question still sends. */
    }
  }
  return originalFetch.call(this, url, options)
}
})()
