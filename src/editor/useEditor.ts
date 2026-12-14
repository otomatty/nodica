import { useEffect, useRef, useState, type RefObject } from "react"
import { Compartment, EditorState, Prec, type StateEffect } from "@codemirror/state"
import { EditorView, drawSelection } from "@codemirror/view"
import { yCollab } from "y-codemirror.next"
import * as Y from "yjs"
import { type Summary, type Visitor, type Stamp, mayEdit } from "../../shared/types"
import { errorText, projectAPI, request } from "../api"
import { useApp } from "../context"
import { CollaborativeDocument, type SaveStatus } from "./sync"
import type { RenderContext } from "./rich"
import { commands, emacsBindings, formatPaste, insert } from "./commands"
import { redraw, renderPage, setPeers } from "./decoration"

export function useDocument(page: Summary) {
  const {
    route: { slug },
    visit,
    session,
    hub,
    upsert,
    data: { role },
  } = useApp()
  const [sync, setSync] = useState<CollaborativeDocument>()
  const [stamps, setStamps] = useState<Stamp[]>([])
  const [previous, setPrevious] = useState(0)
  const [error, setError] = useState("")
  const [status, setStatus] = useState<{ state: SaveStatus; message?: string }>({ state: "saved" })
  const [visitors, setVisitors] = useState<Visitor[]>([])
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setError("")
    let active = true
    const doc = new CollaborativeDocument(slug, page.id, session.user.id, hub, {
      status(state, message) {
        if (active) setStatus({ state, message })
      },
      stamps(s) {
        if (active) setStamps(s)
      },
      saved(p, old) {
        if (active) upsert(p, old)
      },
    })
    const off = hub.subscribe((e) => {
      if (e.type === "presence" && e.pageId === page.id)
        setVisitors((before) =>
          e.visitors
            .filter((v) => v.connection !== e.self)
            .map((v) => ({ ...v, cursor: before.find((p) => p.connection === v.connection)?.cursor })),
        )
      if (e.type === "cursor" && e.pageId === page.id)
        setVisitors((before) =>
          before.map((v) => (v.connection === e.connection ? { ...v, cursor: e.cursor } : v)),
        )
    })
    doc
      .start(mayEdit(role, page.locked))
      .then(() => {
        if (!active) return
        setSync(doc)
        void request<{ time: number; views: number; previous: number }>(
          projectAPI(slug, "/pages/" + page.id + "/visit"),
          "POST",
        )
          .then((v) => {
            if (active) {
              visit(page.id, v.time, v.views)
              setPrevious(v.previous)
            }
          })
          .catch(() => {})
      })
      .catch((e) => {
        if (active) setError(errorText(e))
      })
    return () => {
      active = false
      off()
      doc.close()
    }
  }, [page.id, hub, upsert, visit, session.user.id, slug, retry])
  return { sync, error, status, previous, stamps, visitors, retry: () => setRetry((n) => n + 1) }
}

export interface SelectionBar {
  top: number
  left: number
  from: number
  to: number
}
interface Props {
  parent: RefObject<HTMLDivElement | null>
  sync?: CollaborativeDocument
  context: RenderContext
  page: Summary
  visitors: Visitor[]
  upload: (files: File[], pos?: number) => void
  text: (value: string) => void
}
export const permissions = (editable: boolean) => [
  EditorState.readOnly.of(!editable),
  EditorView.editable.of(editable),
]

export function useEditor(props: Props) {
  const { parent, sync, context, page, visitors } = props
  const { session, hub, route, data, preferences } = useApp()
  const [selection, setSelection] = useState<SelectionBar | null>(null)
  const latest = useRef({ ...props, session, preferences })
  latest.current = { ...props, session, preferences }
  const editor = useRef<EditorView | null>(null)
  const access = useRef(new Compartment())
  const keyboard = useRef(new Compartment())
  const editable = mayEdit(data.role, page.locked)

  useEffect(() => {
    if (!sync || !parent.current) return
    const ctx = () => latest.current.context
    const undo = new Y.UndoManager(sync.content, { trackedOrigins: new Set(), captureTimeout: 500 })
    let frame = 0
    let cursorTimer = 0
    const updateToolbar = (view: EditorView) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const { empty, from, to } = view.state.selection.main
        if (empty || view.state.readOnly || !view.hasFocus) {
          setSelection(null)
          return
        }
        const rect = view.coordsAtPos(from)
        if (!rect) {
          setSelection(null)
          return
        }
        const end = view.coordsAtPos(to) ?? rect
        const x = Math.abs(rect.top - end.top) < 5 ? (rect.left + end.left) / 2 : rect.left + 56
        setSelection({
          from,
          to,
          left: Math.max(144, Math.min(window.innerWidth - 144, x)),
          top: rect.top < 130 ? end.bottom + 8 : rect.top - 49,
        })
      })
    }
    const view = new EditorView({
      parent: parent.current,
      state: EditorState.create({
        doc: sync.content.toString(),
        extensions: [
          access.current.of(permissions(ctx().editable)),
          keyboard.current.of(latest.current.preferences.emacs ? emacsBindings() : []),
          EditorView.lineWrapping,
          EditorState.tabSize.of(2),
          drawSelection(),
          EditorView.contentAttributes.of({
            "aria-label": "ページ本文",
            "aria-multiline": "true",
            spellcheck: "false",
            autocorrect: "off",
            autocapitalize: "off",
          }),
          // Keyboard layouts can report Shift+Z as either "Z" or "z".
          // Route both to Yjs so undo only touches this user's changes.
          Prec.highest(
            EditorView.domEventHandlers({
              keydown(e, view) {
                if (view.state.readOnly || e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey))
                  return false
                const key = e.key.toLowerCase()
                if (
                  (key !== "z" && key !== "y") ||
                  (key === "y" && latest.current.preferences.emacs && !e.metaKey)
                )
                  return false
                e.preventDefault()
                if (e.shiftKey || key === "y") undo.redo()
                else undo.undo()
                return true
              },
            }),
          ),
          yCollab(sync.content, null, { undoManager: undo }),
          renderPage(ctx),
          commands(
            () => ctx().index,
            () => latest.current.preferences.ownPage || latest.current.session.user.name,
            () => latest.current.preferences,
          ),
          EditorView.domEventHandlers({
            paste(e, v) {
              if (v.state.readOnly) return false
              const files = Array.from(e.clipboardData?.files ?? [])
              if (files.length) {
                e.preventDefault()
                latest.current.upload(files)
                return true
              }
              const { from, to } = v.state.selection.main
              const value = formatPaste(
                e.clipboardData?.getData("text/plain") ?? "",
                v.state.sliceDoc(from, to),
              )
              if (value !== null) {
                e.preventDefault()
                insert(v, value)
                return true
              }
              return false
            },
            drop(e, v) {
              if (v.state.readOnly || !e.dataTransfer?.files.length) return false
              e.preventDefault()
              const at = v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? v.state.doc.length
              latest.current.upload(Array.from(e.dataTransfer.files), at)
              return true
            },
            dragover(e, v) {
              if (!v.state.readOnly && e.dataTransfer?.types.includes("Files")) {
                e.preventDefault()
                return true
              }
              return false
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current.text(update.state.doc.toString())
            if (update.selectionSet || update.docChanged || update.focusChanged) {
              updateToolbar(update.view)
              clearTimeout(cursorTimer)
              cursorTimer = window.setTimeout(() => {
                if (!update.view.hasFocus) hub.cursor()
                else {
                  const { anchor, head } = update.view.state.selection.main
                  hub.cursor(anchor, head)
                }
              }, 35)
            }
          }),
        ],
      }),
    })
    editor.current = view
    latest.current.text(view.state.doc.toString())
    const focus = (where: "title" | "body" | "end") => {
      if (view.state.readOnly) return
      const doc = view.state.doc
      const anchor =
        where === "end" ? doc.length : doc.line(where === "title" || doc.lines < 2 ? 1 : 2).from
      view.dispatch({ selection: { anchor }, scrollIntoView: true })
      view.focus()
    }
    if (history.state?.edit) {
      const mode = history.state.edit
      history.replaceState({ ...history.state, edit: undefined }, "", location.href)
      focus(mode)
    }
    const global = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return
      if ((e.metaKey || e.ctrlKey) && e.key === "e") {
        e.preventDefault()
        focus("end")
      }
    }
    const move = () => {
      if (!view.state.selection.main.empty) updateToolbar(view)
    }
    window.addEventListener("keydown", global)
    window.addEventListener("scroll", move, { passive: true })
    window.addEventListener("resize", move)
    return () => {
      window.removeEventListener("keydown", global)
      window.removeEventListener("scroll", move)
      window.removeEventListener("resize", move)
      cancelAnimationFrame(frame)
      clearTimeout(cursorTimer)
      editor.current = null
      view.destroy()
      undo.destroy()
    }
  }, [sync, hub, parent])
  useEffect(() => {
    const view = editor.current
    if (!view) return
    const effects: StateEffect<unknown>[] = [redraw.of(null)]
    if (view.state.readOnly === editable) effects.push(access.current.reconfigure(permissions(editable)))
    view.dispatch({ effects })
  }, [
    context.index,
    context.path,
    context.stamps,
    context.dots,
    context.previous,
    context.anchor,
    editable,
    session.user,
  ])
  useEffect(() => {
    editor.current?.dispatch({
      effects: keyboard.current.reconfigure(preferences.emacs ? emacsBindings() : []),
    })
  }, [preferences.emacs])
  useEffect(() => {
    editor.current?.requestMeasure()
  }, [preferences])
  useEffect(() => {
    editor.current?.dispatch({ effects: setPeers.of(visitors) })
  }, [sync, visitors])
  useEffect(() => {
    const view = editor.current
    if (!view || !route.anchor) return
    const line = latest.current.context.stamps.findIndex((s) => s.id === route.anchor) + 1
    if (!line || line > view.state.doc.lines) return
    view.dispatch({
      effects: EditorView.scrollIntoView(view.state.doc.line(line).from, { y: "center" }),
    })
  }, [sync, route.anchor])
  return { editor, selection }
}
