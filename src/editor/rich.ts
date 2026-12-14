import {
  pageKey,
  splitAnchor,
  walkNodes,
  imageURL,
  type PageIndex,
  type ParsedBlock,
  type SyntaxNode,
} from "../../shared/notation"
import { pageURL, type Profile, type Stamp } from "../../shared/types"
import { avatarURL } from "../api"

export interface RenderContext {
  slug: string
  index: PageIndex
  path: string
  stamps: Stamp[]
  profiles: Profile[]
  dots: boolean
  previous: number
  anchor: string
  editable: boolean
}
export function linkInfo(name: string, ctx: RenderContext) {
  const { title, anchor } = splitAnchor(name)
  const local = !title.startsWith("/")
  const target = local ? ctx.index.byName.get(pageKey(title)) : null
  const url = local
    ? pageURL(ctx.slug, target?.path ?? title)
    : pageURL(title.split("/")[1] ?? "", title.split("/").slice(2).join("/"))
  return { href: url + (anchor ? "#" + anchor : ""), target, missing: local && !target }
}
export const el = <K extends keyof HTMLElementTagNameMap>(name: K, cls = "", text?: string) => {
  const node = document.createElement(name)
  if (cls) node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}
export function iconUrl(name: string, ctx: RenderContext) {
  const src = linkInfo(name, ctx).target?.image
  if (src) return src
  const member = ctx.profiles.find((u) => pageKey(u.name) === pageKey(name))
  if (member) return avatarURL(member.avatar)
  if (name.startsWith("/")) {
    const [, slug, ...rest] = name.split("/")
    if (/^[a-z0-9-]+$/.test(slug) && rest.length)
      return "/api/pages/" + slug + "/" + encodeURIComponent(rest.join("/")) + "/icon"
  }
  return ""
}
function makeImage(src: string, alt: string) {
  const image = el("img")
  image.alt = alt
  image.src = src
  image.referrerPolicy = "no-referrer"
  image.loading = "eager"
  image.onerror = () => image.replaceWith(el("span", "media-failed", alt))
  return image
}
export function mediaType(url: string) {
  if (/\.(?:mp4|webm)(?:\?|$)/i.test(url)) return "video"
  if (/\.(?:mp3|wav)(?:\?|$)/i.test(url)) return "audio"
  const yt =
    /^https?:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/.exec(
      url,
    )
  if (yt) return "https://www.youtube-nocookie.com/embed/" + yt[1]
  const vimeo = /^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/.exec(url)
  if (vimeo) return "https://player.vimeo.com/video/" + vimeo[1]
  return ""
}
function external(node: HTMLAnchorElement, href: string) {
  node.href = href
  node.target = "_blank"
  node.rel = "noopener noreferrer"
  return node
}
function mapSrc(node: Extract<SyntaxNode, { type: "googleMap" }>) {
  const { latitude: x, longitude: y, zoom } = node
  const d = 90 / 2 ** Math.min(zoom, 19)
  const url = new URL("https://www.openstreetmap.org/export/embed.html")
  url.searchParams.set("bbox", [y - d * 2, x - d, y + d * 2, x + d].join(","))
  url.searchParams.set("marker", x + "," + y)
  return url.href
}
async function renderMath(target: HTMLElement, formula: string, displayMode = false) {
  try {
    const [{ default: katex }] = await Promise.all([import("katex"), import("katex/dist/katex.min.css")])
    katex.render(formula, target, {
      displayMode,
      throwOnError: false,
      trust: false,
      maxExpand: 800,
      maxSize: 20,
      strict: "ignore",
    })
  } catch {
    target.textContent = formula
  }
}

export function mediaElement(node: SyntaxNode, ctx: RenderContext, count = 1): HTMLElement | null {
  const src = imageURL(node)
  if (src) {
    const wrapper = el("span", "image-widget" + (node.type === "strongImage" ? " full" : ""))
    const anchor = el("a")
    const link = node.type === "image" ? node.link : ""
    if (link) external(anchor, link)
    else {
      anchor.href = src
      anchor.dataset.zoom = src
      anchor.setAttribute("aria-label", "画像を拡大")
    }
    anchor.append(makeImage(src, "画像"))
    wrapper.append(anchor)
    return wrapper
  }
  if (node.type === "icon" || node.type === "strongIcon") {
    const path = node.path
    const link = el("a", "page-icon" + (node.type === "strongIcon" ? " large" : ""))
    link.href = linkInfo(path, ctx).href
    link.dataset.page = path
    link.title = path
    const url = iconUrl(path, ctx)
    for (let i = 0; i < count; i++)
      link.append(url ? makeImage(url, path) : el("span", "fallback-icon", [...path][0] ?? "?"))
    return link
  }
  if (node.type === "formula") {
    const formula = el("span", "formula", node.formula)
    void renderMath(formula, node.formula)
    return formula
  }
  if (node.type === "link" || node.type === "googleMap") {
    const map = node.type === "googleMap"
    const url = map ? node.url : node.href
    const kind = map ? mapSrc(node) : mediaType(url)
    if (kind === "video" || kind === "audio") {
      const media = el(kind, "media-widget")
      media.controls = true
      media.src = url
      media.preload = "metadata"
      return media
    }
    if (kind) {
      const wrapper = el("span", "embed-widget")
      const frame = el("iframe")
      frame.src = kind
      frame.title = map ? node.place || "地図" : "動画プレーヤー"
      frame.loading = "lazy"
      frame.allowFullscreen = true
      frame.referrerPolicy = "no-referrer"
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups")
      wrapper.append(
        frame,
        external(el("a", "embed-label", map ? node.place || "地図を開く" : node.content || url), url),
      )
      return wrapper
    }
  }
  return null
}

export function decoStyle(node: Extract<SyntaxNode, { type: "decoration" }>) {
  const stars = Math.min(7, node.rawDecos.match(/\*/g)?.length ?? 0)
  return [
    stars ? "font-weight:700;font-size:" + (1 + 0.16 * (stars - 1)) + "em" : "",
    node.decos.includes("/") ? "font-style:italic" : "",
    node.decos.includes("-") ? "text-decoration:line-through" : "",
    node.decos.includes("_") ? "text-decoration:underline" : "",
    node.decos.includes("!") ? "color:var(--danger)" : "",
  ].join(";")
}

function fillCell(container: HTMLElement, nodes: SyntaxNode[], ctx: RenderContext) {
  for (const node of nodes) {
    const rich = mediaElement(node, ctx)
    if (rich) {
      container.append(rich)
      continue
    }
    if ("nodes" in node) {
      const span = el("span")
      if (node.type === "strong") span.style.fontWeight = "bold"
      if (node.type === "decoration") span.style.cssText = decoStyle(node)
      fillCell(span, node.nodes, ctx)
      container.append(span)
    } else if (node.type === "link" || node.type === "hashTag") {
      const a = el("a", "page-link", node.type === "link" ? node.content || node.href : node.raw)
      if (node.type === "link" && node.pathType === "absolute") external(a, node.href)
      else {
        const { href, missing } = linkInfo(node.href, ctx)
        a.href = href
        a.dataset.page = node.href
        if (missing) a.classList.add("missing")
      }
      container.append(a)
    } else container.append(document.createTextNode("text" in node ? node.text : node.raw))
  }
}
async function renderDiagram(wrapper: HTMLElement, source: string) {
  try {
    const { default: mermaid } = await import("mermaid")
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "neutral",
      flowchart: { htmlLabels: false },
      maxTextSize: 40000,
      maxEdges: 300,
    })
    const { svg } = await mermaid.render("graph" + crypto.randomUUID().replaceAll("-", ""), source)
    // Diagrams are inert image documents. No event handlers or markup from
    // the source are inserted into the editor's DOM.
    const img = makeImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg), "Mermaid 図")
    wrapper.replaceChildren(img)
  } catch {
    wrapper.replaceChildren(el("pre", "diagram-error", source))
  }
}

export function blockElement(
  block: Extract<ParsedBlock, { type: "codeBlock" | "table" }>,
  ctx: RenderContext,
) {
  const wrapper = el("div", "notebook-block")
  wrapper.style.marginLeft = Math.min(8, block.indent) * 1.4 + "em"
  const label = block.fileName || (block.type === "table" ? "table" : "code")
  const header = el("div", "block-header")
  header.dataset.line = String(block.line)
  wrapper.append(header)
  if (block.type === "table") {
    header.textContent = label
    const table = el("table", "note-table")
    block.cells.forEach((cells, i) => {
      const row = table.insertRow()
      row.dataset.line = String(block.line + i + 1)
      cells.forEach((nodes) => {
        const cell = el(i ? "td" : "th")
        fillCell(cell, nodes, ctx)
        row.append(cell)
      })
    })
    wrapper.append(table)
  } else {
    const link = el("a", "", label)
    link.href =
      "/api/code/" +
      ctx.slug +
      "/" +
      encodeURIComponent(ctx.path) +
      "/" +
      encodeURIComponent(block.fileName)
    link.download = block.fileName
    link.title = "コードをダウンロード"
    header.append(link)
    const copy = el("button", "copy-code", "コピー")
    copy.type = "button"
    copy.dataset.copy = block.content
    header.append(copy)
    const lang = label.split(".").pop()!.toLowerCase()
    if (lang === "tex" || lang === "latex") {
      const math = el("div", "math-block", block.content)
      wrapper.append(math)
      void renderMath(math, block.content, true)
    } else if (lang === "mermaid" || lang === "mmd") {
      const image = el("div", "diagram", "図を描画中…")
      wrapper.append(image)
      void renderDiagram(image, block.content)
    } else {
      const pre = el("pre", "code-view")
      const code = el("code", "hljs")
      pre.append(code)
      const lines = block.content.split("\n").map((s, i) => {
        const row = el("span", "code-row", s || "\u200b")
        row.dataset.line = String(block.line + i + 1)
        code.append(row)
        return row
      })
      wrapper.append(pre)
      void Promise.all([import("highlight.js/lib/common"), import("highlight.js/styles/github.css")])
        .then(([{ default: hl }]) => {
          if (!hl.getLanguage(lang)) return
          for (const row of lines)
            row.innerHTML = hl.highlight(row.textContent ?? "", {
              language: lang,
              ignoreIllegals: true,
            }).value
        })
        .catch(() => {})
    }
  }
  return wrapper
}

export function blockSignature(block: ParsedBlock, ctx: RenderContext) {
  const parts = [ctx.path]
  if (block.type === "table") {
    for (const row of block.cells)
      for (const cell of row)
        walkNodes(cell, 0, (node) => {
          if (node.type === "link" || node.type === "hashTag")
            parts.push(String(linkInfo(node.href, ctx).missing))
          if (node.type === "icon") parts.push(iconUrl(node.path, ctx))
        })
  }
  return parts.join("|")
}
