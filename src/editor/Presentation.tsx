import { useEffect, useMemo, useRef, useState } from "react"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react"
import { IconButton, Modal } from "../components/ui"
import { renderPage } from "./decoration"
import type { RenderContext } from "./rich"

export default function Presentation({
  text,
  context,
  close,
}: {
  text: string
  context: RenderContext
  close: () => void
}) {
  const [number, setNumber] = useState(0)
  const parent = useRef<HTMLDivElement>(null)
  const slides = useMemo(() => {
    const [title, ...lines] = text.split("\n")
    const parts = lines
      .join("\n")
      .split(/\n(?:---+\s*\n|(?=\[\*\*+ ))/)
      .map((s) => s.trimEnd())
      .filter(Boolean)
    return parts.length ? parts.map((s, i) => (i ? "" : title) + "\n" + s) : [title]
  }, [text])
  const next = (step: number) => setNumber((n) => Math.max(0, Math.min(slides.length - 1, n + step)))
  const ctx = useRef(context)
  useEffect(() => {
    const view = new EditorView({
      parent: parent.current!,
      state: EditorState.create({
        doc: slides[number],
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.lineWrapping,
          renderPage(() => ({ ...ctx.current, stamps: [], editable: false })),
        ],
      }),
    })
    parent.current!.scrollTop = 0
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault()
        next(1)
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        next(-1)
      }
    }
    window.addEventListener("keydown", key)
    return () => {
      view.destroy()
      window.removeEventListener("keydown", key)
    }
  }, [number, slides])
  return (
    <Modal title="プレゼンテーション" close={close} className="presentation">
      <div className="slide-body editor-shell" ref={parent} />
      <div className="slide-actions">
        <IconButton label="前へ" onClick={() => next(-1)} disabled={number <= 0}>
          <ChevronLeft />
        </IconButton>
        {number + 1} / {slides.length}
        <IconButton label="次へ" onClick={() => next(1)} disabled={number >= slides.length - 1}>
          <ChevronRight />
        </IconButton>
        {document.fullscreenEnabled && (
          <IconButton label="全画面" onClick={() => void parent.current?.requestFullscreen()}>
            <Maximize2 size={19} />
          </IconButton>
        )}
      </div>
    </Modal>
  )
}
