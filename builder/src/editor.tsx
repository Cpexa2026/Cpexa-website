import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Puck } from "@puckeditor/core"
import "@puckeditor/core/puck.css"
import { pagePost, type PageDraft, type PageRow } from "./api"
import { config, emptyContent, type PageContent } from "./config"
import examplePage from "../example-page.json"
import sitePages from "../site-pages.json"
import protectedRoutes from "./protected-routes.json"
import "./styles.css"

const protectedSlugs = new Set(protectedRoutes.routes.map((route) => route.slug))
const protectedMessage = protectedRoutes.publishMessage

function routeLocked(page: { slug?: string; locked?: boolean }) {
  return Boolean(page.locked) || protectedSlugs.has(page.slug || "")
}

type SiteCatalog = {
  slug: string
  path: string
  title: string
  seoTitle: string
  seoDescription: string
  content: PageContent
}

const catalog = sitePages as SiteCatalog[]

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
  const [site, setSite] = useState<PageRow[]>(catalog.filter((page) => !protectedSlugs.has(page.slug)).map((page) => ({
    id: "",
    title: page.title,
    slug: page.slug,
    path: page.path,
    liveSlug: "",
    published: false,
    updatedAt: "",
    site: true,
  })))
  const [restore, setRestore] = useState<PageRow[]>([])
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => {
    pagePost({ action: "list" }).then((result) => {
      if (!result.ok && result.payload.message) {
        setNotice({ tone: "bad", text: String(result.payload.message) })
        setRows([])
        return
      }
      if (result.payload.connected === false) setNotice({ tone: "warn", text: String(result.payload.message || "Page storage is not connected yet.") })
      if (Array.isArray(result.payload.site)) setSite((result.payload.site as PageRow[]).filter((page) => !protectedSlugs.has(page.slug)))
      if (Array.isArray(result.payload.restore)) setRestore((result.payload.restore as PageRow[]).filter((page) => protectedSlugs.has(page.slug) && page.published))
      setRows((result.payload.rows as PageRow[]) || [])
    }).catch(() => setNotice({ tone: "bad", text: "The page list could not be opened." }))
  }, [])
  return (
    <div className="mk-desk">
      <header>
        <p className="mk-eyebrow">Pages</p>
        <h1>Edit a page</h1>
        <a className="mk-button" href="/admin/pages/new">New page</a>
      </header>
      <NoticeBanner notice={notice} />
      <h2>Current pages</h2>
      <ul className="mk-list">
        {site.map((row) => (
          <li key={row.slug}>
            <div>
              <strong>{row.title}</strong>
              <span>{row.published ? `Published at ${row.path}` : `Current page at ${row.path}`}</span>
            </div>
            <a href={`/admin/pages/site/${row.slug}`}>Edit</a>
          </li>
        ))}
      </ul>
      {restore.length ? (
        <>
          <h2>Restore a tool page</h2>
          <p className="mk-note">Contact, Events, and Ask are edited in the staff screen. Restore clears a designer layout that was published earlier. The staff headline, text, and photo stay in place.</p>
          <ul className="mk-list">
            {restore.map((row) => (
              <li key={row.slug}>
                <div>
                  <strong>{row.title}</strong>
                  <span>Published layout at {row.path}</span>
                </div>
                <a href={`/admin/pages/site/${row.slug}`}>Restore</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h2>Added pages</h2>
      {rows === null ? <p>Loading pages…</p> : null}
      {rows && !rows.length ? <p>No added pages yet.</p> : null}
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

function Editor({ id, site }: { id?: string; site?: string }) {
  const known = site ? catalog.find((page) => page.slug === site) : undefined
  const fresh = known
    ? { id: "", revision: 0, title: known.title, slug: known.slug, seoTitle: known.seoTitle, seoDescription: known.seoDescription, content: known.content, published: false, liveSlug: "", site: true, path: known.path }
    : starter
  const [draft, setDraft] = useState<PageDraft | null>(id || site ? null : starter)
  const [data, setData] = useState<PageContent>(id || site ? emptyContent : examplePage as PageContent)
  const [title, setTitle] = useState(id || site ? "" : starter.title)
  const [slug, setSlug] = useState(id || site ? "" : starter.slug)
  const [seoTitle, setSeoTitle] = useState(id || site ? "" : starter.seoTitle)
  const [seoDescription, setSeoDescription] = useState(id || site ? "" : starter.seoDescription)
  const [saved, setSaved] = useState("")
  const [notice, setNotice] = useState<Notice | null>(null)
  const [pending, setPending] = useState(false)

  function applyPage(page: PageDraft) {
    setDraft(page)
    setData((page.content as PageContent) || emptyContent)
    setTitle(page.title)
    setSlug(page.slug)
    setSeoTitle(page.seoTitle)
    setSeoDescription(page.seoDescription)
    setSaved(JSON.stringify({ title: page.title, slug: page.slug, seoTitle: page.seoTitle, seoDescription: page.seoDescription, content: page.content }))
  }

  useEffect(() => {
    if (site) {
      if (!known) {
        setNotice({ tone: "bad", text: "That page is not on the list." })
        return
      }
      pagePost({ action: "site", slug: site }).then((result) => {
        const page = result.payload as unknown as PageDraft
        if (!result.ok || !page.slug) {
          applyPage(fresh)
          setNotice({ tone: "bad", text: String(result.payload.message || "That page could not be opened.") })
          return
        }
        applyPage(page)
        if (result.payload.message) setNotice({ tone: "warn", text: String(result.payload.message) })
      }).catch(() => {
        applyPage(fresh)
        setNotice({ tone: "warn", text: "The saved draft could not be loaded. This copy starts from the current page." })
      })
      return
    }
    if (!id) return
    pagePost({ action: "read", id }).then((result) => {
      if (!result.ok) {
        setNotice({ tone: "bad", text: String(result.payload.message || "That page could not be opened.") })
        return
      }
      applyPage(result.payload as unknown as PageDraft)
    }).catch(() => setNotice({ tone: "bad", text: "That page could not be opened." }))
  }, [id, site])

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
    if (action === "publish" && routeLocked({ slug, locked: draft.locked })) {
      setNotice({ tone: "bad", text: protectedMessage })
      return
    }
    setPending(true)
    let current = draft
    if (!current.id) {
      const created = await pagePost({ action: "create", title, slug, seoTitle, seoDescription, site: Boolean(draft.site) })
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
      text: action === "publish" ? "Published. Visitors now see this version." : "Draft saved. Visitors still see the current page.",
    })
  }

  async function restore() {
    if (!draft?.id) return
    setPending(true)
    const result = await pagePost({ action: "unpublish", id: draft.id, revision: draft.revision })
    setPending(false)
    if (!result.ok || !result.payload.saved) {
      setNotice({ tone: "bad", text: String(result.payload.message || "The original page could not be restored.") })
      return
    }
    setDraft({ ...draft, revision: Number(result.payload.revision), published: false, liveSlug: "" })
    setNotice({ tone: "ok", text: "Restored. Visitors see the original page again." })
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
        <a href="/admin/pages">Pages</a>
        <label>Page title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>{draft.site ? "Address" : "URL slug"}<input value={draft.site ? draft.path || `/${slug}` : slug} readOnly={Boolean(draft.site)} onChange={(event) => setSlug(event.target.value)} /></label>
        <label>SEO title<input value={seoTitle} onChange={(event) => setSeoTitle(event.target.value)} /></label>
        <label>SEO description<input value={seoDescription} onChange={(event) => setSeoDescription(event.target.value)} /></label>
        {draft.id ? <a href={`/admin/pages/${draft.id}/preview`}>Preview saved draft</a> : <span>Not saved yet</span>}
        {draft.published ? <a href={draft.site ? draft.path || "/" : `/${draft.liveSlug}`}>Open live page</a> : <span>{draft.site ? "Original page is live" : "Not published"}</span>}
        {draft.site && draft.published ? <button type="button" disabled={pending} onClick={restore}>Restore the original page</button> : null}
        {routeLocked(draft) ? <p className="mk-note">This page is edited in the staff screen. The live page keeps its form, event list, or question box. Restore clears a designer layout and leaves the staff headline, text, and photo in place.</p> : draft.site ? <p className="mk-note">Publishing replaces this page with the sections below. The original stays live until you publish.</p> : null}
        <NoticeBanner notice={notice} />
        {dirty ? <p className="mk-notice mk-warn" role="status">Unsaved edits</p> : null}
      </div>
      <Puck
        config={config}
        data={data}
        height="100%"
        headerTitle={title || "Page"}
        headerPath={draft.site ? draft.path || `/${slug}` : `/${slug}`}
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
              {routeLocked(draft) ? null : <button type="button" disabled={pending} onClick={() => save("publish")}>Publish</button>}
            </div>
          ),
        }}
      />
    </div>
  )
}

function App() {
  const path = usePath().replace(/\/$/, "")
  if (path === "/admin/pages/new") return <Editor />
  const site = path.match(/^\/admin\/pages\/site\/([a-z0-9-]+)$/)
  if (site) return <Editor site={site[1]} />
  const edit = path.match(/^\/admin\/pages\/([0-9a-f-]{36})$/i)
  if (edit) return <Editor id={edit[1]} />
  return <PageList />
}

const root = document.getElementById("admin")
if (root) createRoot(root).render(<App />)
