import { StateField, StateEffect, type EditorState, type Range, type Extension } from "@codemirror/state"
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view"
import {
  imageURL,
  isFile,
  parseDocument,
  walkNodes,
  type ParsedBlock,
  type SyntaxNode,
} from "../../shared/notation"
import type { Visitor } from "../../shared/types"
import {
  blockElement,
  blockSignature,
  decoStyle,
  el,
  iconUrl,
  linkInfo,
  mediaElement,
  mediaType,
  type RenderContext,
} from "./rich"

export const redraw = StateEffect.define<null>()
export const setPeers = StateEffect.define<Visitor[]>()
const focus = StateEffect.define<boolean>()

class Inline extends WidgetType {
  private signature: string
  constructor(
    private node: SyntaxNode,
    private ctx: RenderContext,
    private count: number,
  ) {
    super()
    this.signature = node.raw + ":" + ctx.slug + ":" + ("path" in node ? iconUrl(node.path, ctx) : "")
  }
  eq(other: Inline) {
    return this.signature === other.signature
  }
  toDOM() {
    return mediaElement(this.node, this.ctx, this.count) ?? el("span", "", this.node.raw)
  }
  ignoreEvent(event: Event) {
    return !!(event.target as HTMLElement).closest("img,a,iframe,video,audio")
  }
}
class Block extends WidgetType {
  private signature: string
  constructor(
    private block: Extract<ParsedBlock, { type: "codeBlock" | "table" }>,
    private ctx: RenderContext,
  ) {
    super()
    this.signature = JSON.stringify(block) + blockSignature(block, ctx)
  }
  eq(other: Block) {
    return this.signature === other.signature
  }
  toDOM(view: EditorView) {
    const dom = blockElement(this.block, this.ctx)
    dom.addEventListener("mousedown", (event) => {
      const target = event.target as HTMLElement
      if (event.button !== 0 || target.closest("button,a") || view.state.readOnly) return
      event.preventDefault()
      const n = Number(target.closest<HTMLElement>("[data-line]")?.dataset.line) || this.block.line
      const line = view.state.doc.line(Math.min(n, view.state.doc.lines))
      view.dispatch({ selection: { anchor: line.to } })
      view.focus()
    })
    return dom
  }
}
class Caret extends WidgetType {
  constructor(
    private name: string,
    private color: string,
  ) {
    super()
  }
  eq(other: Caret) {
    return this.name === other.name && this.color === other.color
  }
  toDOM() {
    const caret = el("span", "collab-caret")
    caret.style.setProperty("--peer", this.color)
    caret.setAttribute("aria-hidden", "true")
    caret.append(el("span", "collab-label", this.name))
    return caret
  }
}
const palette = ["#e56f3e", "#369d81", "#b059b8", "#186acc", "#bd497e", "#548828", "#a77236", "#6769c5"]
function peersExtension() {
  return StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(value, tr) {
      const change = tr.effects.find((e) => e.is(setPeers))
      if (!change) return value.map(tr.changes)
      const marks: Range<Decoration>[] = []
      for (const visitor of change.value) {
        if (!visitor.cursor) continue
        const { anchor, head } = visitor.cursor
        const cursor = Math.min(head, tr.state.doc.length)
        const from = Math.min(anchor, cursor)
        const to = Math.min(tr.state.doc.length, Math.max(anchor, cursor))
        const color = palette[visitor.avatar % palette.length]
        if (from < to)
          marks.push(
            Decoration.mark({ attributes: { style: "background-color:" + color + "28" } }).range(
              from,
              to,
            ),
          )
        marks.push(Decoration.widget({ side: 1, widget: new Caret(visitor.name, color) }).range(cursor))
      }
      return Decoration.set(marks, true)
    },
    provide: (field) => EditorView.decorations.from(field),
  })
}

function inline(
  marks: Range<Decoration>[],
  b: Extract<ParsedBlock, { type: "line" }>,
  ctx: RenderContext,
  source: boolean,
) {
  const hide = (from: number, to: number) => {
    if (to > from && !source) marks.push(Decoration.replace({}).range(from, to))
  }
  walkNodes(b.nodes, b.start + b.indent, (node, from, count) => {
    const to = from + node.raw.length
    if (from >= to || to > b.stop) return
    const mark = (
      cls: string,
      left = 0,
      right = 0,
      style = "",
      tagName = "span",
      attributes: Record<string, string> = {},
    ) => {
      if (left + right >= node.raw.length) return
      const start = from + left,
        end = to - right
      hide(from, start)
      hide(end, to)
      marks.push(
        Decoration.mark({
          class: cls,
          tagName,
          attributes: style ? { style, ...attributes } : attributes,
        }).range(start, end),
      )
    }
    if (node.type === "plain" || node.type === "blank" || node.type === "numberList") return
    if (source) {
      if (
        node.type === "link" ||
        node.type === "hashTag" ||
        node.type === "icon" ||
        node.type === "image"
      )
        mark("raw-link")
      return
    }
    if (
      imageURL(node) ||
      node.type === "formula" ||
      node.type === "googleMap" ||
      node.type === "icon" ||
      node.type === "strongIcon" ||
      (node.type === "link" &&
        node.raw.startsWith("[") &&
        (isFile(node.href) || node.pathType === "absolute") &&
        mediaType(node.href))
    ) {
      marks.push(Decoration.replace({ widget: new Inline(node, ctx, count) }).range(from, to))
      return
    }
    switch (node.type) {
      case "link":
      case "hashTag": {
        const tag = node.type === "hashTag"
        if (!tag && (node.pathType === "absolute" || isFile(node.href))) {
          const label = node.content || node.href
          const left = node.raw.indexOf(label)
          mark("external-link", left, to - from - left - label.length, "", "a", {
            href: node.href,
            target: "_blank",
            rel: "noopener noreferrer",
            title: node.href,
          })
          return
        }
        const { href, missing } = linkInfo(node.href, ctx)
        mark(
          "page-link" + (missing ? " missing" : "") + (tag ? " tag-link" : ""),
          tag ? 0 : 1,
          tag ? 0 : 1,
          "",
          "a",
          { href, "data-page": node.href },
        )
        return
      }
      case "strong":
        mark("note-strong", 2, 2)
        return
      case "decoration":
        mark("note-decoration", node.rawDecos.length + 2, 1, decoStyle(node))
        return
      case "code":
        mark("note-code", 1, 1)
        return
      case "quote":
        hide(from, from + 1)
        return
      case "helpfeel":
        mark("question-line", 2)
        return
      case "commandLine":
        mark("command-line")
        return
    }
  })
}

function decorate(state: EditorState, ctx: RenderContext, focused: boolean, blocks: ParsedBlock[]) {
  const marks: Range<Decoration>[] = []
  const sel = state.selection.main
  const active = focused && ctx.editable
  const begin = active ? state.doc.lineAt(sel.from).number : 0,
    end = active ? state.doc.lineAt(sel.to).number : 0
  const now = Date.now()
  for (const block of blocks) {
    const source = begin <= block.end && end >= block.line
    const grouped = block.type === "codeBlock" || block.type === "table"
    const anchored = ctx.stamps.slice(block.line - 1, block.end).some((s) => s.id === ctx.anchor)
    if (grouped && !source && !anchored && block.end > block.line) {
      marks.push(
        Decoration.replace({ block: true, widget: new Block(block, ctx) }).range(
          block.start,
          block.stop,
        ),
      )
      continue
    }
    for (let i = block.line; i <= block.end; i++) {
      const row = state.doc.line(i)
      const stamp = ctx.stamps[i - 1]
      const attrs: Record<string, string> = { "data-row": String(i) }
      const classes: string[] = []
      const styles: string[] = []
      if (stamp) {
        attrs["data-id"] = stamp.id
        const days = (now - stamp.updated) / 86400000
        styles.push("--age:" + Math.max(1, Math.round(5 - Math.log2(Math.max(1, days)))) + "px")
        if (ctx.previous && stamp.updated > ctx.previous) classes.push("unread-line")
        if (stamp.id === ctx.anchor) classes.push("anchored-line")
      }
      if (i === 1) {
        classes.push("title-row")
        if (!row.length) attrs["data-hint"] = "ページタイトル"
      }
      if (i === 2 && state.doc.lines === 2 && !row.length)
        attrs["data-hint"] = "ここから書き始めましょう"
      if (grouped) classes.push("code-source")
      if (source && i >= begin && i <= end) classes.push("editing-row")
      if (block.type === "line") {
        const quote = block.nodes[0]?.type === "quote"
        if (quote) classes.push("quote-row")
        if (block.indent > 0) {
          const space = Math.min(12, block.indent) * 1.45
          styles.push("--indent:" + space + "em")
          classes.push("indented-row")
          marks.push(
            Decoration.mark({ class: "indent-source" + (ctx.dots && !quote ? " dots" : "") }).range(
              row.from,
              row.from + block.indent,
            ),
          )
        }
      }
      attrs.class = classes.join(" ")
      attrs.style = styles.join(";")
      marks.push(Decoration.line({ attributes: attrs }).range(row.from))
    }
    if (block.type === "line") inline(marks, block, ctx, source)
  }
  return Decoration.set(marks, true)
}

export function renderPage(context: () => RenderContext): Extension {
  const field = StateField.define<{ focused: boolean; blocks: ParsedBlock[]; marks: DecorationSet }>({
    create(state) {
      const blocks = parseDocument(state.doc.toString())
      return { focused: false, blocks, marks: decorate(state, context(), false, blocks) }
    },
    update(value, tr) {
      const changed = tr.effects.find((e) => e.is(focus))
      const focused = changed ? changed.value : value.focused
      const moved =
        tr.selection &&
        (tr.startState.doc.lineAt(tr.startState.selection.main.from).number !==
          tr.state.doc.lineAt(tr.state.selection.main.from).number ||
          tr.startState.doc.lineAt(tr.startState.selection.main.to).number !==
            tr.state.doc.lineAt(tr.state.selection.main.to).number)
      if (!tr.docChanged && !moved && !changed && !tr.effects.some((e) => e.is(redraw))) return value
      const blocks = tr.docChanged ? parseDocument(tr.state.doc.toString()) : value.blocks
      return { focused, blocks, marks: decorate(tr.state, context(), focused, blocks) }
    },
    provide: (field) => EditorView.decorations.from(field, (data) => data.marks),
  })
  // A programmatic focus can be followed by several synchronous transactions
  // (for instance, presence and stamp updates). Read the live focus after they
  // settle, so an older transaction cannot hide the row being edited.
  const checkFocus = (_event: FocusEvent, view: EditorView) => {
    queueMicrotask(() => {
      if (!view.dom.isConnected) return
      const focused = view.root.activeElement === view.contentDOM
      if (view.state.field(field).focused !== focused) view.dispatch({ effects: focus.of(focused) })
    })
  }
  return [EditorView.domEventObservers({ focus: checkFocus, blur: checkFocus }), field, peersExtension()]
}
