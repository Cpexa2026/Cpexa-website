export type PageRow = {
  id: string
  title: string
  slug: string
  liveSlug: string
  published: boolean
  updatedAt: string
}

export type PageDraft = {
  id: string
  revision: number
  title: string
  slug: string
  seoTitle: string
  seoDescription: string
  content: unknown
  published: boolean
  liveSlug: string
}

export async function pagePost(body: Record<string, unknown>) {
  const response = await fetch("/api/pages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, payload: payload as Record<string, unknown> }
}
