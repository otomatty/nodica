import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowRight, Link2, Minus, Plus, RotateCcw, Search } from "lucide-react"
import { pageKey, type PageIndex } from "../../shared/notation"
import type { Summary } from "../../shared/types"
import { useApp } from "../context"
import { Empty, IconButton, Modal } from "./ui"

type Point = { id: string; name: string; x: number; y: number; vx: number; vy: number; degree: number }
function layout(index: PageIndex, current?: Summary) {
  const nodes: Point[] = [],
    edges: { a: Point; b: Point }[] = []
  const sorted = [...index.byId.values()].sort((a, b) => b.links.length - a.links.length)
  if (current) {
    const ids = new Set([
      ...(index.inbound.get(pageKey(current.path)) ?? []).map((p) => p.id),
      ...current.links.map((l) => index.byName.get(pageKey(l))?.id),
    ])
    const score = (p: Summary) => (p.id === current.id ? 2 : ids.has(p.id) ? 1 : 0)
    sorted.sort((a, b) => score(b) - score(a))
  }
  for (const p of sorted.slice(0, 80)) {
    const i = nodes.length
    nodes.push({
      id: p.id,
      name: p.path,
      x: Math.sin(i * 2.4) * Math.sqrt(i) * 45,
      y: Math.cos(i * 2.4) * Math.sqrt(i) * 31,
      vx: 0,
      vy: 0,
      degree: 0,
    })
  }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const seen = new Set<string>()
  for (const a of nodes) {
    for (const link of index.byId.get(a.id)!.links) {
      const b = byId.get(index.byName.get(pageKey(link))?.id ?? "")
      if (!b || b === a) continue
      const pair = [a.id, b.id].sort().join(":")
      if (seen.has(pair)) continue
      seen.add(pair)
      a.degree++
      b.degree++
      edges.push({ a, b })
    }
  }
  for (let tick = 0; tick < 160; tick++) {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      for (let j = 0; j < i; j++) {
        const b = nodes[j]
        const dx = a.x - b.x,
          dy = a.y - b.y
        const d2 = Math.max(1, dx * dx + dy * dy)
        const f = 700 / (d2 * Math.sqrt(d2))
        a.vx += dx * f
        a.vy += dy * f
        b.vx -= dx * f
        b.vy -= dy * f
        if (Math.abs(dx) < 110 && Math.abs(dy) < 50) {
          const force = (50 - Math.abs(dy)) * 0.055 * (dy > 0 ? 1 : -1)
          a.vy += force
          b.vy -= force
        }
      }
    }
    for (const { a, b } of edges) {
      const dx = a.x - b.x,
        dy = a.y - b.y
      const f = (1 - 122 / Math.max(1, Math.hypot(dx, dy))) * 0.016
      a.vx -= dx * f
      a.vy -= dy * f
      b.vx += dx * f
      b.vy += dy * f
    }
    for (const a of nodes) {
      a.vx = (a.vx - a.x * 0.0027) * 0.72
      a.vy = (a.vy - a.y * 0.006) * 0.72
      a.x = Math.max(-380, Math.min(380, a.x + a.vx))
      a.y = Math.max(-205, Math.min(195, a.y + a.vy))
    }
  }
  // Fit the layout to the available space, then separate label boxes in
  // screen units. The spring forces alone let caption text hit nearby nodes.
  const fit = (axis: "x" | "y", span: number) => {
    const values = nodes.map((n) => n[axis])
    const left = Math.min(...values),
      width = Math.max(...values) - left
    if (width > 1) for (const n of nodes) n[axis] = ((n[axis] - left) / width - 0.5) * span
  }
  fit("x", Math.min(770, Math.sqrt(nodes.length) * 145))
  fit("y", Math.min(378, Math.sqrt(nodes.length) * 75))
  const labelWidth = (n: Point) => Math.min(11, [...n.name].length) * 11.5 + 12
  for (let step = 0; step < 40; step++) {
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i]
      for (let j = 0; j < i; j++) {
        const b = nodes[j]
        const dx = a.x - b.x,
          dy = a.y - b.y
        const w = (labelWidth(a) + labelWidth(b)) / 2 - Math.abs(dx)
        const h = 54 - Math.abs(dy)
        if (w <= 0 || h <= 0) continue
        if (w < h * 1.6) {
          const tx = (dx < 0 ? -1 : 1) * w * 0.51
          a.x += tx
          b.x -= tx
        } else {
          const ty = (dy < 0 ? -1 : 1) * h * 0.51
          a.y += ty
          b.y -= ty
        }
      }
    }
    for (const p of nodes) {
      p.x = Math.max(-396, Math.min(396, p.x))
      p.y = Math.max(-210, Math.min(186, p.y))
    }
  }
  return { nodes, edges }
}
export default function Graph() {
  const { index, open, openLink, route } = useApp()
  const current = index.byName.get(pageKey(route.title))
  const [id, setId] = useState(current?.id)
  const [hover, highlight] = useState("")
  const [query, setQuery] = useState("")
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState<{ x: number; y: number }>()
  const drag = useRef<{ mx: number; my: number; x: number; y: number; id: number } | undefined>(
    undefined,
  )
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = container.current
      if (el) el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const { nodes, edges } = useMemo(() => layout(index, current), [index, current])
  const selected = nodes.find((n) => n.id === id)
  const active = hover || id
  const neighbors = new Set(
    edges.flatMap(({ a, b }) => (a.id === active ? [b.id] : b.id === active ? [a.id] : [])),
  )
  const x = pan?.x ?? (zoom === 1 ? 0 : (selected?.x ?? 0) * 0.68)
  const y = pan?.y ?? (zoom === 1 ? 0 : (selected?.y ?? 0) * 0.75)
  const queryKey = pageKey(query)
  const visit = (name: string) => {
    open(null)
    openLink(name)
  }
  const reset = () => {
    setId(undefined)
    setQuery("")
    setZoom(1)
    setPan(undefined)
  }
  return (
    <Modal title="リンクグラフ" className="graph-dialog" close={() => open(null)}>
      {!nodes.length ? (
        <Empty icon={<Link2 />} title="ページがありません" />
      ) : (
        <>
          <div className="graph-tools">
            <div className="input-group">
              <Search size={16} />
              <input
                aria-label="グラフを検索"
                placeholder="ページ名を絞り込み"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setId(undefined)
                }}
              />
            </div>
            <IconButton
              label="縮小"
              disabled={zoom <= 1}
              onClick={() => {
                if (zoom <= 1.36) setPan(undefined)
                setZoom((z) => Math.max(1, z - 0.35))
              }}
            >
              <Minus />
            </IconButton>
            <IconButton label="拡大" disabled={zoom >= 2.4} onClick={() => setZoom((z) => z + 0.35)}>
              <Plus />
            </IconButton>
            <IconButton label="表示をリセット" onClick={reset}>
              <RotateCcw />
            </IconButton>
          </div>
          <div className="graph-container" ref={container}>
            <svg
              viewBox={`${x - 470 / zoom} ${y - 240 / zoom} ${940 / zoom} ${480 / zoom}`}
              style={{ touchAction: zoom > 1 ? "none" : "auto", cursor: zoom > 1 ? "grab" : "default" }}
              onPointerDown={(e) => {
                if (zoom <= 1 || e.button !== 0 || (e.target as Element).closest("g")) return
                drag.current = { mx: e.clientX, my: e.clientY, x, y, id: e.pointerId }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                const start = drag.current
                if (!start || start.id !== e.pointerId) return
                const unit = 940 / (zoom * e.currentTarget.getBoundingClientRect().width)
                const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))
                setPan({
                  x: clamp(start.x + (start.mx - e.clientX) * unit, 390),
                  y: clamp(start.y + (start.my - e.clientY) * unit, 205),
                })
              }}
              onLostPointerCapture={() => {
                drag.current = undefined
              }}
              onClick={(e) => {
                if (zoom === 1 && e.target === e.currentTarget) reset()
              }}
            >
              {edges.map(({ a, b }) => (
                <line
                  key={a.id + b.id}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  className={a.id === active || b.id === active ? "on" : ""}
                />
              ))}
              {nodes.map((node) => {
                const dim =
                  (active && active !== node.id && !neighbors.has(node.id)) ||
                  (queryKey && !pageKey(node.name).includes(queryKey))
                const r = 5 + Math.sqrt(node.degree) * 2.3
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x},${node.y})`}
                    opacity={dim ? 0.38 : 1}
                    className={active === node.id ? "selected" : ""}
                    tabIndex={0}
                    role="button"
                    aria-label={node.name}
                    onClick={() => {
                      setPan(undefined)
                      setId(node.id)
                    }}
                    onDoubleClick={() => visit(node.name)}
                    onMouseEnter={() => highlight(node.id)}
                    onMouseLeave={() => highlight("")}
                    onFocus={() => highlight(node.id)}
                    onBlur={() => highlight("")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") visit(node.name)
                      if (e.key === " ") setId(node.id)
                    }}
                  >
                    <title>{node.name}</title>
                    <circle r={r} />
                    <text y={r + 15}>
                      {[...node.name].length > 10
                        ? [...node.name].slice(0, 10).join("") + "…"
                        : node.name}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>
          <div className="graph-foot">
            {selected ? (
              <>
                <b>{selected.name}</b>
                <span>{selected.degree} リンク</span>
                <button className="btn primary slim" onClick={() => visit(selected.name)}>
                  ページを開く
                  <ArrowRight />
                </button>
              </>
            ) : (
              <span>
                {nodes.length} ページ ・ {edges.length} リンク
                {index.byId.size > 80 ? "（最大80ページ）" : ""}　丸を選ぶと関連ページが強調されます。
              </span>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
