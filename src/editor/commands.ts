import { EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state"
import { EditorView, keymap, type Command } from "@codemirror/view"
import { defaultKeymap, emacsStyleKeymap } from "@codemirror/commands"
import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  CompletionContext,
  completionStatus,
  currentCompletions,
  moveCompletionSelection,
  pickedCompletion,
  selectedCompletion,
  setSelectedCompletion,
  startCompletion,
  type CompletionResult,
} from "@codemirror/autocomplete"
import { normalize, type PageIndex } from "../../shared/notation"
import type { Preferences } from "../preferences"

export function insert(
  view: EditorView,
  value: string,
  from = view.state.selection.main.from,
  to = view.state.selection.main.to,
  cursor = from + value.length,
) {
  if (view.state.readOnly) return
  view.dispatch({
    changes: { from, to, insert: value },
    selection: { anchor: cursor },
    scrollIntoView: true,
    userEvent: "input",
  })
  view.focus()
}
export function wrap(view: EditorView, left: string, right: string) {
  const { from, to } = view.state.selection.main
  const value = view.state.sliceDoc(from, to)
  const result = value
    .split("\n")
    .map((s) => left + s + right)
    .join("\n")
  insert(view, result, from, to, from + result.length - (value ? 0 : right.length))
}
function indentation(line: string) {
  return line.match(/^[ \t　]*/)?.[0] ?? ""
}
function selectedLines(state: EditorState, block = false) {
  const sel = state.selection.main
  const first = state.doc.lineAt(sel.from)
  let last = state.doc.lineAt(sel.to > sel.from ? sel.to - 1 : sel.to)
  const depth = indentation(first.text).length
  if (block)
    while (last.number < state.doc.lines) {
      const next = state.doc.line(last.number + 1)
      if (indentation(next.text).length <= depth) break
      last = next
    }
  return { first, last, depth }
}
export function indent(view: EditorView, mode: 1 | -1, block = false) {
  if (view.state.readOnly) return false
  const { first, last } = selectedLines(view.state, block)
  const changes = []
  for (let i = Math.max(2, first.number); i <= last.number; i++) {
    const line = view.state.doc.line(i)
    if (mode === 1) changes.push({ from: line.from, insert: "\t" })
    else if (indentation(line.text)) changes.push({ from: line.from, to: line.from + 1, insert: "" })
  }
  const set = view.state.changes(changes)
  const { anchor, head } = view.state.selection.main
  view.dispatch({
    changes: set,
    selection: { anchor: set.mapPos(anchor, 1), head: set.mapPos(head, 1) },
    scrollIntoView: true,
    userEvent: "input.indent",
  })
  return true
}
export function move(view: EditorView, dir: 1 | -1, block = false) {
  if (view.state.readOnly) return false
  const { state } = view
  const { first, last, depth } = selectedLines(state, block)
  if (first.number === 1 || (dir === -1 ? first.number <= 2 : last.number >= state.doc.lines))
    return true
  const moving = state.sliceDoc(first.from, last.to)
  let adjacent = state.doc.line(dir === 1 ? last.number + 1 : first.number - 1)
  if (block) {
    if (dir === -1)
      while (adjacent.number > 2 && indentation(adjacent.text).length > depth)
        adjacent = state.doc.line(adjacent.number - 1)
    if (dir === 1)
      while (adjacent.number < state.doc.lines) {
        const next = state.doc.line(adjacent.number + 1)
        if (indentation(next.text).length <= depth) break
        adjacent = next
      }
  }
  const from = dir === 1 ? first.from : adjacent.from
  const to = dir === 1 ? adjacent.to : last.to
  const chunk = dir === 1 ? state.sliceDoc(last.to + 1, to) : state.sliceDoc(from, first.from - 1)
  const offset = dir * (chunk.length + 1)
  const { anchor, head } = state.selection.main
  const selection = EditorSelection.single(Math.min(to, anchor + offset), Math.min(to, head + offset))
  view.dispatch({
    changes: { from, to, insert: dir === 1 ? chunk + "\n" + moving : moving + "\n" + chunk },
    selection,
    scrollIntoView: true,
    userEvent: "move.line",
  })
  return true
}
function tabKey(view: EditorView, direction: 1 | -1) {
  if (view.state.readOnly) return false
  const {
    doc,
    selection: { main },
  } = view.state
  const row = doc.lineAt(main.head)
  // In an indented table row a tab after content starts a new cell.
  if (main.empty && row.number > 1 && indentation(row.text).length && main.head > row.from) {
    let n = row.number - 1
    const depth = indentation(row.text).length
    while (n > 1 && indentation(doc.line(n).text).length >= depth) n--
    if (/^\s*table:/.test(doc.line(n).text)) {
      if (direction === 1) {
        insert(view, "\t")
        return true
      }
      const left = row.text.lastIndexOf("\t", main.head - row.from - 2)
      if (left >= 0) {
        view.dispatch({ selection: { anchor: row.from + left + 1 } })
        return true
      }
    }
  }
  return indent(view, direction)
}
function newline(view: EditorView) {
  if (view.state.readOnly) return false
  const { from, to } = view.state.selection.main
  const doc = view.state.doc
  const line = doc.lineAt(from)
  // A blank new page already contains an empty body line for the hint.
  if (line.number === 1 && from === to && from === line.to && doc.lines === 2 && !doc.line(2).length) {
    view.dispatch({ selection: { anchor: doc.length }, scrollIntoView: true })
    return true
  }
  let prefix = indentation(line.text.slice(0, from - line.from))
  if (line.text.trim() === "" && prefix && from === to) {
    insert(view, "", line.from, from)
    return true
  }
  if (/^(?:code|table):/.test(line.text.trimStart())) prefix += "\t"
  const counter = line.text.trimStart().match(/^(\d+)\. /)
  if (counter && from === line.to) prefix += String(Number(counter[1]) + 1) + ". "
  insert(view, "\n" + prefix)
  return true
}
export function stampNow(view: EditorView) {
  const { from, to } = view.state.selection.main
  const now = new Date()
  const two = (v: number) => String(v).padStart(2, "0")
  const day = now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate())
  const hm = two(now.getHours()) + ":" + two(now.getMinutes())
  const formats = [
    day + " " + hm,
    day,
    "[" + day + "]",
    hm,
    day + " " + hm + ":" + two(now.getSeconds()),
  ]
  const before = view.state.sliceDoc(Math.max(0, from - 25), from)
  const index = formats.findIndex((s) => before.endsWith(s))
  insert(
    view,
    formats[(index + 1) % formats.length],
    index < 0 ? from : from - formats[index].length,
    to,
  )
}
function icon(view: EditorView, name: string) {
  const { from, to } = view.state.selection.main
  const before = view.state.sliceDoc(Math.max(0, from - 240), from)
  const end = before.match(/\[([^\[\]]+)\.icon(?:\*(\d+))?\]$/)
  const choice = selectedCompletion(view.state)
  const incomplete = before.match(/\[[^\[\]\n]*$/)
  if (incomplete && choice) {
    insert(
      view,
      "[" + choice.label + ".icon]",
      from - incomplete[0].length,
      to + (view.state.sliceDoc(to, to + 1) === "]" ? 1 : 0),
    )
  } else if (end?.[1] === name) {
    insert(
      view,
      "[" + name + ".icon*" + Math.min(99, Number(end[2] ?? 1) + 1) + "]",
      from - end[0].length,
      to,
    )
  } else insert(view, "[" + name + ".icon]")
  closeCompletion(view)
}
const candidates = new WeakMap<PageIndex, { path: string; key: string }[]>()
function suggestions(context: CompletionContext, lookup: () => PageIndex): CompletionResult | null {
  const before = context.matchBefore(/(?:\[[^\[\]\n]*|#[^\s#]*)$/)
  if (
    !before ||
    context.state.doc.lineAt(before.from).number === 1 ||
    /^[*/$-]+\s|^https?:/.test(before.text.slice(1))
  )
    return null
  const tag = before.text.startsWith("#")
  const term = normalize(before.text.slice(1))
  // Keep filtering synchronous while a menu is visible. Otherwise CodeMirror
  // retains a disabled, stale list until the next delayed query is resolved.
  const index = lookup()
  let pages = candidates.get(index)
  if (!pages) {
    pages = [...index.byId.values()]
      .filter((p) => !p.path.startsWith("無題のページ"))
      .sort((a, b) => b.updated - a.updated)
      .map(({ path }) => ({ path, key: normalize(path) }))
    candidates.set(index, pages)
  }
  const prefix: string[] = [],
    partial: string[] = []
  for (const { path, key } of pages) {
    if (tag && path.includes(" ")) continue
    if (key.startsWith(term)) prefix.push(path)
    else if (partial.length < 30 && key.includes(term)) partial.push(path)
    if (prefix.length === 30) break
  }
  return {
    from: before.from + 1,
    filter: false,
    update: (_current, _from, _to, next) => suggestions(next, lookup),
    options: prefix
      .concat(partial)
      .slice(0, 30)
      .map((path) => ({
        label: path,
        type: "text",
        apply: (view: EditorView, completion: { label: string }, from: number, to: number) => {
          const suffix = tag ? "" : "]"
          const through = to + (!tag && view.state.sliceDoc(to, to + 1) === "]" ? 1 : 0)
          view.dispatch({
            changes: { from, to: through, insert: path + suffix },
            selection: { anchor: from + path.length + suffix.length },
            annotations: pickedCompletion.of(completion),
            userEvent: "input.complete",
          })
        },
      })),
  }
}

// The first list opens on a timer. A fast Tab/Enter must target the current
// link even if neither key waits for that first paint.
function linkKeys(lookup: () => PageIndex) {
  let early: { result: CompletionResult; index: number; to: number } | undefined
  const step = (forward: boolean): Command => {
    const move = moveCompletionSelection(forward)
    return (view) => {
      if (move(view)) return true
      const { state } = view
      const { head, empty } = state.selection.main
      if (!empty || state.readOnly || completionStatus(state) !== "pending") return false
      const result =
        early?.result ?? suggestions(new CompletionContext(state, head, false, view), lookup)
      if (!result?.options.length) return false
      const count = result.options.length
      const index = ((early?.index ?? (forward ? -1 : 0)) + (forward ? 1 : -1) + count) % count
      early = { result, index, to: head }
      return true
    }
  }
  const track = EditorView.updateListener.of(({ state, view, docChanged, selectionSet }) => {
    if (!early) return
    const status = completionStatus(state)
    if (!status || selectionSet || docChanged || !view.hasFocus || state.readOnly) early = undefined
    else if (status === "active") {
      const name = early.result.options[early.index].label
      early = undefined
      const i = currentCompletions(state).findIndex((option) => option.label === name)
      if (i >= 0)
        queueMicrotask(() => {
          if (view.state === state && view.hasFocus) view.dispatch({ effects: setSelectedCompletion(i) })
        })
    }
  })
  const accept: Command = (view) => {
    if (early && !view.state.readOnly) {
      const { result, index, to } = early
      early = undefined
      const choice = result.options[index]
      if (typeof choice.apply === "function") {
        choice.apply(view, choice, result.from, to)
        return true
      }
    }
    return acceptCompletion(view)
  }
  return { track, accept, next: step(true), previous: step(false) }
}

const format: Record<string, [string, string]> = {
  "[": ["[", "]"],
  "*": ["[* ", "]"],
  "/": ["[/ ", "]"],
  "-": ["[- ", "]"],
  "`": ["`", "`"],
}
function bracket(view: EditorView, from: number, to: number, char: string) {
  if (view.state.readOnly || view.composing) return false
  if (to > from && Object.hasOwn(format, char)) {
    wrap(view, ...format[char])
    return true
  }
  if (char === "[" && view.state.doc.lineAt(from).number !== 1) {
    insert(view, "[]", from, to, from + 1)
    startCompletion(view)
    return true
  }
  if (char === "]" && view.state.sliceDoc(from, from + 1) === "]") {
    closeCompletion(view)
    view.dispatch({ selection: { anchor: from + 1 } })
    return true
  }
  return false
}
export function formatPaste(text: string, selection: string) {
  const clean = text.trim()
  if (!/^https?:\/\/\S+$/.test(clean)) return null
  if (selection && !selection.includes("\n")) return "[" + selection + " " + clean + "]"
  const map = clean.match(
    /google\.[^/]+\/maps\/(?:place|search)\/([^/]+)\/@(-?[\d.]+),(-?[\d.]+),(\d+)z/,
  )
  if (map) {
    const [, name, lat, lon, zoom] = map
    try {
      return (
        "[" +
        (Number(lat) < 0 ? "S" : "N") +
        Math.abs(Number(lat)) +
        "," +
        (Number(lon) < 0 ? "W" : "E") +
        Math.abs(Number(lon)) +
        ",Z" +
        zoom +
        " " +
        decodeURIComponent(name).replaceAll("+", " ") +
        "]"
      )
    } catch {
      return null
    }
  }
  if (
    /\.(?:png|gif|webp|jpe?g|mp4|webm|svg)(?:\?|$)|^https?:\/\/(?:www\.)?(?:youtu\.be|youtube\.com|gyazo\.com|vimeo\.com)\//i.test(
      clean,
    )
  )
    return "[" + clean + "]"
  return null
}
// Keep the Emacs kill buffer inside this editor. Nothing is sent to the OS
// clipboard without a deliberate clipboard action.
export function emacsBindings(): Extension {
  let killed = ""
  return Prec.highest(
    keymap.of([
      ...emacsStyleKeymap.filter((binding) =>
        ["Ctrl-a", "Ctrl-e", "Ctrl-b", "Ctrl-f", "Ctrl-p", "Ctrl-n", "Ctrl-d", "Ctrl-h"].includes(
          binding.key ?? "",
        ),
      ),
      {
        key: "Ctrl-k",
        run: (v) => {
          if (v.state.readOnly) return false
          const { from, to } = v.state.selection.main
          const end = v.state.doc.lineAt(from).to
          const until = to > from ? to : end > from ? end : Math.min(end + 1, v.state.doc.length)
          if (until > from) {
            killed = v.state.sliceDoc(from, until)
            insert(v, "", from, until)
          }
          return true
        },
      },
      {
        key: "Ctrl-y",
        run: (v) => {
          if (v.state.readOnly) return false
          if (killed) insert(v, killed)
          return true
        },
      },
    ]),
  )
}
export function commands(
  lookup: () => PageIndex,
  ownPage: () => string,
  prefs: () => Preferences,
): Extension {
  const links = linkKeys(lookup)
  const run =
    (fn: (view: EditorView) => void): Command =>
    (view) => {
      if (view.state.readOnly) return false
      fn(view)
      return true
    }
  return [
    autocompletion({
      override: [(context) => suggestions(context, lookup)],
      icons: false,
      maxRenderedOptions: 8,
      activateOnTypingDelay: 50,
      selectOnOpen: false,
      defaultKeymap: false,
      interactionDelay: 0,
    }),
    links.track,
    EditorView.inputHandler.of((view, from, to, input) => bracket(view, from, to, input)),
    keymap.of([
      { key: "Escape", run: (v) => closeCompletion(v) || run((v) => v.contentDOM.blur())(v) },
      { key: "ArrowDown", run: links.next },
      { key: "ArrowUp", run: links.previous },
      { key: "Enter", run: (v) => links.accept(v) || newline(v) },
      { key: "Tab", run: (v) => links.next(v) || tabKey(v, 1) },
      { key: "Shift-Tab", run: (v) => links.previous(v) || tabKey(v, -1) },
      {
        key: "Backspace",
        run: (v) => {
          const { from, to } = v.state.selection.main
          if (v.state.readOnly || from !== to || !from || v.state.sliceDoc(from - 1, from + 1) !== "[]")
            return false
          insert(v, "", from - 1, from + 1)
          return true
        },
      },
      { key: "Mod-b", run: run((v) => wrap(v, "[* ", "]")) },
      { key: "Mod-i", run: run((v) => icon(v, ownPage())) },
      { key: "Ctrl-i", run: run((v) => icon(v, ownPage())) },
      { key: "Alt-t", run: run(stampNow) },
      { key: "Ctrl-t", run: run(stampNow) },
      { key: "Ctrl-ArrowUp", run: (v) => prefs().outline && move(v, -1) },
      { key: "Ctrl-ArrowDown", run: (v) => prefs().outline && move(v, 1) },
      { key: "Ctrl-ArrowRight", run: (v) => prefs().outline && indent(v, 1) },
      { key: "Ctrl-ArrowLeft", run: (v) => prefs().outline && indent(v, -1) },
      { key: "Alt-ArrowUp", run: (v) => prefs().outline && move(v, -1, true) },
      { key: "Alt-ArrowDown", run: (v) => prefs().outline && move(v, 1, true) },
      { key: "Alt-ArrowRight", run: (v) => prefs().outline && indent(v, 1, true) },
      { key: "Alt-ArrowLeft", run: (v) => prefs().outline && indent(v, -1, true) },
    ]),
    Prec.lowest(keymap.of(defaultKeymap)),
  ]
}
