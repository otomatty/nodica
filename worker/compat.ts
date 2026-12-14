import { codeOf, pageIndex, pageKey, relatedPages } from "../shared/notation"
import { pageURL, type Summary } from "../shared/types"
import { escapeXml, json, Problem, requireThat, requestPath } from "./http"
import type { Store } from "./store"

const seconds = (value: number) => Math.floor(value / 1000)
function item(p: Summary, linked: number) {
  return {
    id: p.id,
    title: p.title,
    path: p.path,
    image: p.image || null,
    descriptions: p.preview,
    user: { id: p.createdBy },
    lastUpdateUser: { id: p.editedBy },
    pin: p.pinned || 0,
    views: p.views,
    linked,
    created: seconds(p.created),
    updated: seconds(p.updated),
    linesCount: p.lineCount,
    charsCount: p.charCount,
  }
}
const plain = (body: string) =>
  new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  })

export function compatibleAPI(request: Request, store: Store, slug: string) {
  const [resource, ...parts] = requestPath(request)
  const url = new URL(request.url)
  if (resource === "pages" && parts[0] === "v2") parts.shift()
  const [, title, part] = parts
  const all = store.all().sort((a, b) => b.pinned - a.pinned || b.updated - a.updated)
  const index = pageIndex(all, store.aliases())
  const map = (p: Summary) => item(p, index.inbound.get(pageKey(p.path))?.length ?? 0)
  if (resource === "feed") {
    const project = store.project()!
    const home = url.origin + pageURL(slug)
    const items = all
      .sort((a, b) => b.updated - a.updated)
      .slice(0, 30)
      .map(
        (p) =>
          `<item><title>${escapeXml(p.title)}</title><link>${escapeXml(url.origin + pageURL(slug, p.path))}</link><guid isPermaLink="false">${p.id}</guid><pubDate>${new Date(p.updated).toUTCString()}</pubDate><description>${escapeXml(p.preview.join("\n"))}</description></item>`,
      )
      .join("")
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${escapeXml(project.name)}</title><link>${home}</link><description>${escapeXml(project.name)}</description>${items}</channel></rss>`,
      {
        headers: {
          "content-type": "application/rss+xml; charset=utf-8",
          "cache-control": "private, no-store",
        },
      },
    )
  }
  if (!title && resource === "pages") {
    const skip = Math.max(0, parseInt(url.searchParams.get("skip") ?? "0", 10) || 0)
    const limit = Math.min(1000, Math.max(0, parseInt(url.searchParams.get("limit") ?? "100", 10) || 0))
    return json({
      projectName: slug,
      skip,
      limit,
      count: all.length,
      pages: all.slice(skip, skip + limit).map(map),
    })
  }
  const page = store.find(title ?? "")
  requireThat(page, 404, "ページが見つかりません。")
  const { body, stamps } = store.entry(page.id)
  if (resource === "code") {
    const code = codeOf(body, parts.slice(2).join("/"))
    requireThat(code !== null, 404, "コードが見つかりません。")
    return plain(code)
  }
  if (part === "text") return plain(body)
  if (part === "icon") {
    requireThat(page.image, 404, "このページに画像はありません。")
    return Response.redirect(new URL(page.image, url.origin).href, 302)
  }
  const { backlinks, linked, missing, groups } = relatedPages(index, page.path, page.links)
  const relatedPages1hop = [...new Set([...backlinks, ...linked])].map(map)
  const relatedPages2hop = groups.map((g) => ({ title: g.label, pages: g.pages.map(map) }))
  if (part === "links1hop")
    return json({ links: page.links, relatedPages: relatedPages1hop, missingLinks: missing })
  if (part === "links2hop") return json({ relatedPages: relatedPages2hop })
  if (part) throw new Problem(404, "データが見つかりません。")
  return json({
    ...map(page),
    projectName: slug,
    links: page.links,
    lines: body.split("\n").map((text, i) => ({
      id: stamps[i]?.id,
      text,
      userId: stamps[i]?.user,
      updated: seconds(stamps[i]?.updated ?? page.updated),
    })),
    relatedPages: { links1hop: relatedPages1hop, links2hop: relatedPages2hop },
  })
}
