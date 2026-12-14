import type { EventMessage } from "../shared/types"
import { projectAPI } from "./api"

type Listener = (message: EventMessage) => void
export class Hub {
  private socket: WebSocket | null = null
  private listeners = new Set<Listener>()
  private retry = 0
  private heartbeat = 0
  private attempt = 0
  private page = ""
  private disposed = false
  private last = 0
  private initialized = false
  connected = false
  constructor(private slug: string) {}
  subscribe(fn: Listener) {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private publish(event: EventMessage) {
    for (const fn of this.listeners) fn(event)
  }
  private send(obj: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(obj))
  }
  watch(id: string) {
    this.page = id
    this.send({ type: "watch", id })
  }
  cursor(anchor?: number, head?: number) {
    this.send({ type: "cursor", anchor, head })
  }
  start() {
    this.disposed = false
    this.connect()
    window.addEventListener("online", this.connect)
    this.heartbeat = window.setInterval(() => {
      if (this.connected) {
        if (Date.now() - this.last > 60000) this.socket?.close()
        else this.send({ type: "ping" })
      } else if (document.visibilityState === "visible") {
        this.publish({ type: "refresh" })
        this.connect()
      }
    }, 20000)
  }
  private connect = () => {
    if (this.disposed || (this.socket && this.socket.readyState <= WebSocket.OPEN)) return
    clearTimeout(this.retry)
    const url = new URL(projectAPI(this.slug, "/live"), location.href)
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:"
    const ws = (this.socket = new WebSocket(url))
    ws.onmessage = (e) => {
      if (this.socket !== ws) return
      this.last = Date.now()
      const event: EventMessage = JSON.parse(e.data)
      if (event.type === "ready") {
        this.connected = true
        this.attempt = 0
        this.watch(this.page)
        if (this.initialized) this.publish({ type: "refresh" })
        this.initialized = true
      }
      this.publish(event)
    }
    ws.onclose = (event) => {
      if (this.socket !== ws) return
      const wasConnected = this.connected
      this.connected = false
      // A server-side permission change closes affected connections. Refresh
      // immediately, including when the new role disallows a reconnect.
      if (!this.disposed && (event.code === 4001 || wasConnected || this.attempt === 0))
        this.publish({ type: "refresh" })
      if (!this.disposed)
        this.retry = window.setTimeout(this.connect, Math.min(12000, 600 * 2 ** this.attempt++))
    }
    ws.onerror = () => ws.close()
  }
  stop() {
    this.disposed = true
    this.connected = false
    clearTimeout(this.retry)
    clearInterval(this.heartbeat)
    window.removeEventListener("online", this.connect)
    this.socket?.close()
    this.socket = null
  }
}
