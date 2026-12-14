import { parse, type Node as SyntaxNode, type Block } from "@progfay/scrapbox-parser"
import { clipped, type Summary } from "./types"

export type { SyntaxNode }
export type ParsedBlock = Block & { line: number; end: number; start: number; stop: number }
export const normalize = (s: string) => s.normalize("NFKC").toLowerCase()
export const pageKey = (s: string) =>
  normalize(s)
    .replace(/[\s_]+/g, " ")
    .trim()
export const splitAnchor = (s: string) => {
  const match = s.match(/^(.+?)#([0-9a-f]{8,64})$/i)
  return match ? { title: match[1], anchor: match[2] } : { title: s, anchor: "" }
}
export const isFile = (s: string) => /^\/api\/files\/[a-z0-9-]+\/[a-z0-9-]+(?:\.[a-z0-9]+)?$/i.test(s)
export const isLocalImage = (s: string) =>
  /^\/(?:covers|avatars)\/[\w-]+\.(?:svg|jpe?g|png|webp)$/i.test(s) ||
  (isFile(s) && /\.(?:png|jpe?g|webp|gif|avif)$/i.test(s))
export const linkName = (node: SyntaxNode) => {
  if (node.type === "hashTag") return node.href
  if (node.type === "link" && node.pathType === "relative") return splitAnchor(node.href).title
  if ((node.type === "icon" || node.type === "strongIcon") && node.pathType === "relative")
    return node.path
  return ""
}
export const imageURL = (node: SyntaxNode) => {
  if (node.type === "image" || node.type === "strongImage") return node.src
  if (node.type === "link" && isLocalImage(node.href)) return node.href
  return ""
}

// Keep attachment URLs relative so a deployment can move to a new hostname.
// Both [label /api/files/…] and [/api/files/… label] are accepted.
function localMedia(node: SyntaxNode): SyntaxNode {
  if ("nodes" in node) {
    const children = node.nodes.map(localMedia)
    if (node.type === "strong" && isLocalImage(node.raw.slice(2, -2)))
      return { type: "strongImage", raw: node.raw, src: node.raw.slice(2, -2) }
    return { ...node, nodes: children }
  }
  if (node.type !== "link" || node.pathType === "absolute") return node
  const parts = node.href.split(/ +/)
  const path = [parts[0], parts.at(-1)!].find(isFile)
  if (!path) return node
  return { ...node, href: path, pathType: "root", content: node.href.replace(path, "").trim() }
}

// Cap expansion of icon notation and recursive parsing of exceptional, very
// long source lines. The stored source is always preserved verbatim.
function parseLine(raw: string) {
  const indent = raw.match(/^\s*/)?.[0].length ?? 0
  const value = raw.slice(indent)
  const fallback: Block = {
    type: "line",
    indent,
    nodes: value ? [{ type: "plain", raw: value, text: value }] : [],
  }
  if (
    !value ||
    value.length > 6000 ||
    /\.icon\*\d{3,}/.test(value) ||
    (value.match(/[\[`]/g)?.length ?? 0) > 150 ||
    (value.match(/\[[*/!~-]+ /g)?.length ?? 0) > 12
  )
    return fallback
  try {
    const node = parse(raw, { hasTitle: false })[0] ?? fallback
    return node.type === "line" && raw.includes("/")
      ? { ...node, nodes: node.nodes.map(localMedia) }
      : node
  } catch {
    return fallback
  }
}

export function parseDocument(text: string, title = true): ParsedBlock[] {
  const lines = text.split("\n")
  const blocks: ParsedBlock[] = []
  let start = 0
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const line = i + 1
    let block: Block = i === 0 && title ? { type: "title", text: raw } : parseLine(raw)
    let stop = start + raw.length
    if (block.type === "codeBlock" || block.type === "table") {
      const rows: string[] = []
      while (i + 1 < lines.length && (lines[i + 1].match(/^\s*/)?.[0].length ?? 0) > block.indent) {
        const next = lines[++i]
        rows.push(next.slice(block.indent + 1))
        stop += next.length + 1
      }
      if (block.type === "codeBlock") block = { ...block, content: rows.join("\n") }
      else
        block = {
          ...block,
          cells: rows.map((row) =>
            row.split("\t").map((cell) => {
              const parsed = parseLine(cell)
              return parsed.type === "line"
                ? parsed.nodes
                : [{ type: "plain" as const, text: cell, raw: cell }]
            }),
          ),
        }
    }
    blocks.push({ ...block, line, end: i + 1, start, stop })
    start = stop + 1
  }
  return blocks
}

export function walkNodes(
  nodes: SyntaxNode[],
  start: number,
  visitor: (node: SyntaxNode, offset: number, count: number) => void,
) {
  let offset = start
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const raw = node.raw
    const count =
      node.type === "icon" || node.type === "strongIcon"
        ? Math.min(99, Number(raw.match(/\.icon\*(\d+)/)?.[1] ?? 1))
        : 1
    visitor(node, offset, count)
    if ("nodes" in node) {
      const prefix =
        node.type === "decoration"
          ? node.rawDecos.length + 2
          : node.type === "quote"
            ? 1
            : node.type === "numberList"
              ? node.rawNumber.length + 2
              : 2
      walkNodes(node.nodes, offset + prefix, visitor)
    }
    i += Math.max(0, count - 1)
    offset += raw.length
  }
}

export function pageTitle(lines: readonly string[]) {
  return clipped(lines.find((line) => line.trim())?.trim() ?? "", 180) || "無題のページ"
}
export const basePath = (title: string) =>
  pageKey(title) && title !== "." && title !== ".." ? title : "無題のページ"
export function indexPage(text: string) {
  const source = text.split("\n")
  const title = pageTitle(source)
  const lines = source.slice(1)
  const links = new Map<string, string>()
  let image = ""
  const visit = (node: SyntaxNode) => {
    if (!image) image = imageURL(node)
    const name = linkName(node)
    const key = pageKey(name)
    if (key && name.length <= 180 && !links.has(key)) links.set(key, name)
  }
  for (const block of parseDocument(text)) {
    if (block.type === "line") walkNodes(block.nodes, 0, visit)
    if (block.type === "table")
      for (const cells of block.cells) for (const cell of cells) walkNodes(cell, 0, visit)
  }
  const preview = lines
    .filter((l) => l.trim())
    .slice(0, 6)
    .map((l) => clipped(l, 180))
  return {
    title,
    links: [...links.values()],
    image,
    preview,
    lineCount: lines.length + 1,
    charCount: [...text].length,
  }
}

function walkSource(text: string, visit: (node: SyntaxNode, offset: number) => void) {
  for (const block of parseDocument(text)) {
    if (block.type === "line") walkNodes(block.nodes, block.start + block.indent, visit)
    if (block.type === "table") {
      let start = text.indexOf("\n", block.start) + 1
      for (const row of block.cells) {
        let cellStart = start + block.indent + 1
        for (const cell of row) {
          const rawEnd = text.indexOf("\t", cellStart)
          const whitespace = text.slice(cellStart).match(/^[ 　]*/)?.[0].length ?? 0
          walkNodes(cell, cellStart + whitespace, visit)
          cellStart = rawEnd + 1
        }
        start = text.indexOf("\n", start) + 1
      }
    }
  }
}

// Return the original source spans to avoid changing example code or links
// to files from a different project when making an independent copy.
export function attachmentRefs(text: string, slug: string) {
  const references: { from: number; to: number; path: string }[] = []
  walkSource(text, (node, pos) => {
    const path = node.type === "link" ? node.href : imageURL(node)
    if (!isFile(path) || !path.startsWith("/api/files/" + slug + "/")) return
    const offset = node.raw.indexOf(path)
    if (offset < 0) return
    const from = pos + offset
    if (text.slice(from, from + path.length) === path)
      references.push({ from, to: from + path.length, path })
  })
  return references
}

// Replace only semantic page links. Identical strings in code or external URLs
// must survive a rename, including those inside code blocks.
export function replaceLinks(text: string, oldTitle: string, newTitle: string) {
  const target = pageKey(oldTitle)
  const replacements: { from: number; to: number; insert: string }[] = []
  const visit = (node: SyntaxNode, pos: number) => {
    if (!linkName(node) || pageKey(linkName(node)) !== target) return
    let insert = ""
    if (node.type === "hashTag") insert = /\s/.test(newTitle) ? "[" + newTitle + "]" : "#" + newTitle
    if (node.type === "link") insert = "[" + newTitle + node.href.slice(linkName(node).length) + "]"
    if (node.type === "icon" || node.type === "strongIcon") {
      const left = node.type === "icon" ? 1 : 2
      insert = node.raw.slice(0, left) + newTitle + node.raw.slice(left + node.path.length)
    }
    if (insert) replacements.push({ from: pos, to: pos + node.raw.length, insert })
  }
  walkSource(text, visit)
  return replacements.reverse()
}

export function pageIndex(pages: Summary[], aliases: [string, string][] = []) {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const byName = new Map<string, Summary>()
  for (const [name, id] of aliases) {
    const p = byId.get(id)
    if (p) byName.set(pageKey(name), p)
  }
  for (const p of pages) byName.set(pageKey(p.path), p)
  const inbound = new Map<string, Summary[]>()
  for (const source of pages) {
    const seen = new Set<string>()
    for (const link of source.links) {
      const key = pageKey(link)
      const canonical = pageKey(byName.get(key)?.path ?? key)
      if (seen.has(canonical) || canonical === pageKey(source.path)) continue
      seen.add(canonical)
      const group = inbound.get(canonical)
      if (group) group.push(source)
      else inbound.set(canonical, [source])
    }
  }
  return { byName, byId, inbound }
}
export type PageIndex = ReturnType<typeof pageIndex>
export function relatedPages(index: PageIndex, path: string, links: string[]) {
  const current = pageKey(path)
  const backlinks = (index.inbound.get(current) ?? []).filter((p) => pageKey(p.path) !== current)
  const linked: Summary[] = []
  const missing: string[] = []
  const groups: { label: string; pages: Summary[] }[] = []
  const seen = new Set([current])
  for (const link of links) {
    const page = index.byName.get(pageKey(link))
    const key = pageKey(page?.path ?? link)
    if (!key || seen.has(key)) continue
    seen.add(key)
    if (page) linked.push(page)
    else missing.push(link)
    const pages = (index.inbound.get(key) ?? []).filter((p) => pageKey(p.path) !== current)
    if (pages.length) groups.push({ label: link, pages })
  }
  return { backlinks, linked, missing, groups }
}
export const searchTerms = (s: string) => normalize(s).trim().split(/\s+/).filter(Boolean).slice(0, 12)
export function codeOf(text: string, file: string) {
  const contents: string[] = []
  for (const b of parseDocument(text))
    if (b.type === "codeBlock" && b.fileName === file) contents.push(b.content)
  return contents.length ? contents.join("\n") : null
}
