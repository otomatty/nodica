import * as Y from "yjs"
import {
  fromBase64,
  toBase64,
  type DocumentData,
  type EventMessage,
  type Stamp,
  type Summary,
} from "../../shared/types"
import { ApiError, draftEvent, draftPrefix, errorText, local, projectAPI, request } from "../api"
import type { Hub } from "../live"

export type SaveStatus = "saved" | "saving" | "offline" | "error"
const remote = Symbol("remote")
interface Callbacks {
  saved: (page: Summary, previous?: string) => void
  status: (status: SaveStatus, message?: string) => void
  stamps: (stamps: Stamp[]) => void
}

// Changes are sent from a single queue. Acknowledging an older request never
// clears later edits. On reconnect Yjs merges missed changes by operation id.
export class CollaborativeDocument {
  readonly doc = new Y.Doc()
  readonly content = this.doc.getText("content")
  private url: string
  private key: string
  private prefix: string
  private pending: Uint8Array[] = []
  private inFlight: Promise<boolean> | null = null
  private timer = 0
  private idle = 0
  private retries = 0
  private closed = false
  private restored = new Map<string, string>()
  private unsubscribe?: () => void
  private version = 0
  get savedVersion() {
    return this.version
  }
  private localCopy = ""
  private started = false
  private missed: EventMessage[] = []
  constructor(
    slug: string,
    private id: string,
    user: string,
    private hub: Hub,
    private cb: Callbacks,
  ) {
    this.url = projectAPI(slug, "/pages/" + id)
    this.prefix = draftPrefix(user, slug) + id
    // Different tabs can both be offline. Give each pending branch its own
    // key so navigating away cannot clobber another tab's unpublished edits.
    this.key = this.prefix + ":" + crypto.getRandomValues(new Uint32Array(3)).join("-")
  }
  async start(canEdit: boolean) {
    this.unsubscribe = this.hub.subscribe(this.receive)
    this.hub.watch(this.id)
    await this.pull()
    if (this.closed) return
    for (const key of canEdit ? local.keys(this.prefix) : []) {
      const previous = local.get(key)
      if (!previous) continue
      try {
        const saved = fromBase64(previous)
        Y.applyUpdate(this.doc, saved, remote)
        this.pending.push(saved)
        this.restored.set(key, previous)
      } catch {
        this.cb.status("error", "この端末に残る未送信の編集内容を読み込めません。")
      }
    }
    this.started = true
    this.doc.on("update", this.changed)
    this.missed.splice(0).forEach(this.receive)
    if (this.restored.size) void this.flush()
    window.addEventListener("online", this.online)
    window.addEventListener("pagehide", this.leaving)
    document.addEventListener("visibilitychange", this.hide)
  }
  private online = () => {
    void this.pull()
      .then(() => this.flush())
      .catch(() => {})
  }
  private hide = () => {
    if (document.hidden) this.leaving()
  }
  private leaving = () => {
    if (this.pending.length) void this.flush()
  }
  accept(data: DocumentData, previous?: string) {
    if (this.closed) return
    if (data.update) Y.applyUpdate(this.doc, fromBase64(data.update), remote)
    if (data.page.version >= this.version) {
      this.version = data.page.version
      this.cb.saved(data.page, previous)
      if (data.stamps) this.cb.stamps(data.stamps)
    }
  }
  private async pull() {
    const data = await request<DocumentData>(this.url)
    if (!this.closed) this.accept(data)
  }
  private receive = (event: EventMessage) => {
    if (this.closed) return
    if (!this.started) {
      if (event.type === "page" && event.page.id === this.id) this.missed.push(event)
      return
    }
    if (event.type === "refresh" || (event.type === "ready" && this.doc.store.pendingStructs))
      this.online()
    if (event.type !== "page" || event.page.id !== this.id || event.page.deleted) return
    if (event.update && event.stamps) {
      this.accept({ page: event.page, update: event.update, stamps: event.stamps }, event.previous)
      if (this.doc.store.pendingStructs || this.doc.store.pendingDs) this.online()
    } else if (event.page.version > this.version) this.online()
  }
  private changed = (update: Uint8Array, origin: unknown) => {
    if (origin === remote || this.closed) return
    this.pending.push(update)
    this.cb.status("saving")
    this.persist()
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush(), 170)
    if (!this.idle) this.idle = window.setTimeout(() => void this.flush(), 700)
  }
  private persist() {
    this.localCopy = toBase64(Y.encodeStateAsUpdate(this.doc))
    if (!local.set(this.key, this.localCopy))
      this.cb.status("saving", "この端末の一時保存領域が不足しています。")
  }
  async flush(): Promise<boolean> {
    clearTimeout(this.timer)
    clearTimeout(this.idle)
    this.idle = 0
    if (this.inFlight) {
      const ok = await this.inFlight
      return ok && this.pending.length ? this.flush() : ok
    }
    if (!this.pending.length) return true
    const batch = this.pending.splice(0)
    const update = toBase64(Y.mergeUpdates(batch))
    const vector = toBase64(Y.encodeStateVector(this.doc))
    if (!this.closed) this.cb.status("saving")
    this.inFlight = request<DocumentData & { previous: string }>(
      this.url,
      "PUT",
      { update, vector },
      { keepalive: update.length + vector.length < 55000 },
    )
      .then((result) => {
        this.accept(result, result.previous)
        this.retries = 0
        if (!this.pending.length) {
          if (local.get(this.key) === this.localCopy) local.set(this.key, null)
          // Clear only the exact values that were included in this merge.
          for (const [key, value] of this.restored) if (local.get(key) === value) local.set(key, null)
          this.restored.clear()
          window.dispatchEvent(new Event(draftEvent))
          if (!this.closed) this.cb.status("saved")
        }
        return true
      })
      .catch((err) => {
        this.pending.unshift(...batch)
        const retry = !(err instanceof ApiError) || err.status >= 500 || err.status === 429
        if (!this.closed) {
          this.cb.status(
            retry ? "offline" : "error",
            retry ? "再接続時に未送信の編集を同期します。" : errorText(err),
          )
          if (retry) {
            clearTimeout(this.timer)
            this.timer = window.setTimeout(
              () => void this.flush(),
              Math.min(15000, 1200 * 2 ** this.retries++),
            )
          }
        }
        return false
      })
      .finally(() => {
        this.inFlight = null
      })
    return this.inFlight
  }
  close() {
    this.closed = true
    this.unsubscribe?.()
    this.hub.watch("")
    this.doc.off("update", this.changed)
    void this.flush().finally(() => {
      this.doc.destroy()
    })
    window.removeEventListener("online", this.online)
    window.removeEventListener("pagehide", this.leaving)
    document.removeEventListener("visibilitychange", this.hide)
  }
}
