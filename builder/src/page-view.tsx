import { useState } from "react"
import { Render } from "@puckeditor/core"
import { config, type PageContent } from "./config"

export type LivePage = {
  title: string
  slug: string
  seoTitle: string
  seoDescription: string
  content: PageContent
  preview?: boolean
}

export function PageView({ page }: { page: LivePage }) {
  const [width, setWidth] = useState<"desktop" | "mobile">("desktop")
  return (
    <div className="mk-site">
      {page.preview ? (
        <div className="mk-preview-bar">
          <p>Draft preview. Visitors cannot see this until you publish.</p>
          <div>
            <button type="button" aria-pressed={width === "desktop"} onClick={() => setWidth("desktop")}>Desktop</button>
            <button type="button" aria-pressed={width === "mobile"} onClick={() => setWidth("mobile")}>Mobile</button>
          </div>
        </div>
      ) : null}
      <div className={width === "mobile" ? "mk-device" : undefined}>
        <header className="mk-bar">
          <a className="mk-brand" href="/">CPEXA</a>
          <nav>
            <a href="/about">About</a>
            <a href="/events">Events</a>
            <a href="/resources">Resources</a>
            <a href="/contact">Contact</a>
          </nav>
        </header>
        <main>
          <Render config={config} data={page.content} />
        </main>
        <footer className="mk-foot">CPEXA</footer>
      </div>
    </div>
  )
}
