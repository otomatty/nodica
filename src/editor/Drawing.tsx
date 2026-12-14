import { useEffect, useRef, useState, type PointerEvent } from "react"
import { Eraser, Redo2, Trash2, Undo2 } from "lucide-react"
import { IconButton, Modal } from "../components/ui"
interface Point {
  x: number
  y: number
}
interface Stroke {
  points: Point[]
  color: string
  width: number
}
const choices = ["#232f40", "#2875df", "#2c9d6c", "#f3b529", "#f07838", "#d83d56", "#9754d7"]
function redraw(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  for (const { points, color, width } of strokes) {
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    if (points.length === 1) {
      ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.moveTo(points[0].x, points[0].y)
      for (const p of points.slice(1)) ctx.lineTo(p.x, p.y)
      ctx.stroke()
    }
  }
}
export default function Drawing({ close, save }: { close: () => void; save: (file: File) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [redo, setRedo] = useState<Stroke[]>([])
  const [color, setColor] = useState(choices[0])
  const [width, setWidth] = useState(6)
  const active = useRef<Stroke | null>(null)
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return {
      x: ((e.clientX - box.left) * 1200) / box.width,
      y: ((e.clientY - box.top) * 720) / box.height,
    }
  }
  useEffect(() => {
    if (canvas.current) redraw(canvas.current, strokes)
  }, [strokes])
  const end = () => {
    if (!active.current) return
    setStrokes([...strokes, active.current])
    setRedo([])
    active.current = null
  }
  return (
    <Modal title="お絵描き" close={close} className="drawing-dialog">
      <div className="drawing-tools">
        {choices.map((c, i) => (
          <button
            key={c}
            aria-label={["黒", "青", "緑", "黄", "オレンジ", "赤", "紫"][i]}
            aria-pressed={color === c}
            onClick={() => setColor(c)}
            style={{ background: c }}
          />
        ))}
        <IconButton label="消しゴム" aria-pressed={color === "white"} onClick={() => setColor("white")}>
          <Eraser size={18} />
        </IconButton>
        <input
          type="range"
          min="2"
          max="44"
          value={width}
          aria-label="線の太さ"
          onChange={(e) => setWidth(Number(e.target.value))}
        />
        <IconButton
          label="元に戻す"
          disabled={!strokes.length}
          onClick={() => {
            setRedo([...redo, strokes.at(-1)!])
            setStrokes(strokes.slice(0, -1))
          }}
        >
          <Undo2 size={18} />
        </IconButton>
        <IconButton
          label="やり直す"
          disabled={!redo.length}
          onClick={() => {
            setStrokes([...strokes, redo.at(-1)!])
            setRedo(redo.slice(0, -1))
          }}
        >
          <Redo2 size={18} />
        </IconButton>
        <IconButton
          label="すべて消す"
          onClick={() => {
            setStrokes([])
            setRedo([...strokes].reverse())
          }}
        >
          <Trash2 size={18} />
        </IconButton>
      </div>
      <canvas
        ref={canvas}
        width={1200}
        height={720}
        aria-label="描画エリア"
        onPointerDown={(e) => {
          if (!e.isPrimary) return
          e.currentTarget.setPointerCapture(e.pointerId)
          active.current = {
            points: [point(e)],
            color,
            width: color === "white" ? Math.max(width, 25) : width,
          }
          redraw(e.currentTarget, [...strokes, active.current])
        }}
        onPointerMove={(e) => {
          if (!active.current || !e.isPrimary) return
          active.current.points.push(point(e))
          redraw(e.currentTarget, [...strokes, active.current])
        }}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <div className="dialog-footer">
        <button className="btn" onClick={close}>
          キャンセル
        </button>
        <button
          className="btn primary"
          disabled={!strokes.length}
          onClick={() =>
            canvas.current?.toBlob((blob) => {
              if (blob) save(new File([blob], "drawing.png", { type: "image/png" }))
            })
          }
        >
          ページに追加
        </button>
      </div>
    </Modal>
  )
}
