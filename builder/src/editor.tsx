import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Puck } from "@puckeditor/core"
import "@puckeditor/core/puck.css"
import { pagePost, type PageDraft, type PageRow } from "./api"
import { config, emptyContent, type PageContent } from "./config"
import examplePage from "../example-page.json"
import "./styles.css"

const starter: PageDraft = {
  id: "",
  revision: 0,
  title: "A workshop for the work ahead",
  slug: "workshop-ahead",
  seoTitle: "A workshop for the work ahead",
  seoDescription: "A landing page for program leaders.",
  content: examplePage,
  published: false,
  liveSlug: "",
}

type Notice = { tone: "ok" | "warn" | "bad"; text: string }

function usePath() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const onChange = () => setPath(location.pathname)
    window.addEventListener("popstate", onChange)
    return () => window.removeEventListener("popstate", onChange)
  }, [])
  return path
}

function NoticeBanner({ notice }: { notice: Notice | null }) {
  if (!notice) return null
  return <p className={`mk-notice mk-${notice.tone}`} role={notice.tone === "bad" ? "alert" : "status"}>{notice.text}</p>
}

function PageList() {
  const [rows, setRows] = useState<PageRow[] | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => {
    pagePost({ action: "list" }).then((result) => {
      if (!result.ok && result.payload.message) {
        setNotice({ tone: "bad", text: String(result.payload.message) })
        setRows([])
        return
      }
      if (result.payload.connected === false) setNotice({ tone: "warn", text: String(result.payload.message || "Page storage is not connected yet.") })
      setRows((result.payload.rows as PageRow[]) || [])
    }).catch(() => setNotice({ tone: "bad", text: "The page list could not be opened." }))
  }, [])
  return (
    <div className="mk-desk">
      <header>
        <p className="mk-eyebrow">Marketing pages</p>
        <h1>Pages</h1>
        <a className="mk-button" href="/admin/pages">Open the editor</a>
      </header>
      <NoticeBanner notice={notice} />
      {rows === null ? <p>Loading pages…</p> : null}
      {rows && !rows.length ? <p>No marketing pages yet.</p> : null}
      <ul className="mk-list">
        {(rows || []).map((row) => (
          <li key={row.id}>
            <div>
              <strong>{row.title}</strong>
              <span>{row.published ? `Live at /${row.liveSlug}` : "Draft"} · /{row.slug}</span>
            </div>
            <a href={`/admin/pages/${row.id}`}>Edit</a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Editor({ id }: { id?: string }) {
  const [draft, setDraft] = useState<PageDraft | null>(id ? null : starter)
  const [data, setData] = useState<PageContent>(id ? emptyContent : examplePage as PageContent)
  const [title, setTitle] = useState(id ? "" : starter.title)
  const [slug, setSlug] = useState(id ? "" : starter.slug)
  const [seoTitle, setSeoTitle] = useState(id ? "" : starter.seoTitle)
  const [seoDescription, setSeoDescription] = useState(id ? "" : starter.seoDescription)
  const [saved, setSaved] = useState("")
  const [notice, setNotice] = useState<Notice | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!id) return
    pagePost({ action: "read", id }).then((result) => {
      if (!result.ok) {
        setNotice({ tone: "bad", text: String(result.payload.message || "That page could not be opened.") })
        return
      }
      const page = result.payload as unknown as PageDraft
      setDraft(page)
      setData((page.content as PageContent) || emptyContent)
      setTitle(page.title)
      setSlug(page.slug)
      setSeoTitle(page.seoTitle)
      setSeoDescription(page.seoDescription)
      setSaved(JSON.stringify({ title: page.title, slug: page.slug, seoTitle: page.seoTitle, seoDescription: page.seoDescription, content: page.content }))
    }).catch(() => setNotice({ tone: "bad", text: "That page could not be opened." }))
  }, [id])

  const snapshot = JSON.stringify({ title, slug, seoTitle, seoDescription, content: data })
  const dirty = Boolean(saved) && snapshot !== saved

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return
      event.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  async function save(action: "save" | "publish") {
    if (!draft) return
    setPending(true)
    let current = draft
    if (!current.id) {
      const created = await pagePost({ action: "create", title, slug, seoTitle, seoDescription })
      if (!created.ok || !created.payload.saved) {
        setPending(false)
        setNotice({ tone: "bad", text: String(created.payload.message || "That page could not be created.") })
        return
      }
      current = { ...current, id: String(created.payload.id), revision: Number(created.payload.revision) || 1 }
    }
    const result = await pagePost({
      action,
      id: current.id,
      revision: current.revision,
      title,
      slug,
      seoTitle,
      seoDescription,
      content: data,
    })
    setPending(false)
    if (result.status === 409 && result.payload.conflict) {
      setNotice({ tone: "bad", text: String(result.payload.message) })
      return
    }
    if (!result.ok || !result.payload.saved) {
      setNotice({ tone: "bad", text: String(result.payload.message || "That page could not be saved.") })
      return
    }
    const revision = Number(result.payload.revision)
    const next = { ...current, revision, published: action === "publish" ? true : current.published, liveSlug: action === "publish" ? slug : current.liveSlug }
    setDraft(next)
    history.replaceState(null, "", `/admin/pages/${current.id}`)
    setSaved(JSON.stringify({ title, slug, seoTitle, seoDescription, content: data }))
    setNotice({
      tone: "ok",
      text: action === "publish" ? "Published. The live page now uses this version." : "Draft saved. The live page is unchanged.",
    })
  }

  if (!draft) {
    return (
      <div className="mk-desk">
        <NoticeBanner notice={notice} />
        <p>{notice ? "" : "Loading the editor…"}</p>
      </div>
    )
  }

  return (
    <div className="mk-editor">
      <div className="mk-meta">
        <a href="/admin/pages/list">Pages</a>
        <label>Page title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>URL slug<input value={slug} onChange={(event) => setSlug(event.target.value)} /></label>
        <label>SEO title<input value={seoTitle} onChange={(event) => setSeoTitle(event.target.value)} /></label>
        <label>SEO description<input value={seoDescription} onChange={(event) => setSeoDescription(event.target.value)} /></label>
        {draft.id ? <a href={`/admin/pages/${draft.id}/preview`}>Preview saved draft</a> : <span>Not saved yet</span>}
        {draft.published ? <a href={`/${draft.liveSlug}`}>Open live page</a> : <span>Not published</span>}
        <NoticeBanner notice={notice} />
        {dirty ? <p className="mk-notice mk-warn" role="status">Unsaved edits</p> : null}
      </div>
      <Puck
        config={config}
        data={data}
        height="100%"
        headerTitle={title || "Page"}
        headerPath={`/${slug}`}
        iframe={{ enabled: true, waitForStyles: true, syncHostStyles: true }}
        viewports={[
          { width: 1280, height: "auto", label: "Desktop", icon: "Monitor" },
          { width: 390, height: "auto", label: "Mobile", icon: "Smartphone" },
        ]}
        onChange={setData}
        overrides={{
          headerActions: () => (
            <div className="mk-actions">
              <button type="button" disabled={pending} onClick={() => save("save")}>Save draft</button>
              <button type="button" disabled={pending} onClick={() => save("publish")}>Publish</button>
            </div>
          ),
        }}
      />
    </div>
  )
}

function App() {
  const path = usePath().replace(/\/$/, "")
  if (path === "/admin/pages/list") return <PageList />
  const edit = path.match(/^\/admin\/pages\/([0-9a-f-]{36})$/i)
  if (edit) return <Editor id={edit[1]} />
  return <Editor />
}

const root = document.getElementById("admin")
if (root) createRoot(root).render(<App />)
