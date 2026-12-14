import type { EventMessage, Profile, Visitor } from "../shared/types"
import { randomId } from "../shared/stamps"
import { requireThat } from "./http"

type Peer = { user: Profile; page: string; connection: string; since: number }
function peer(ws: WebSocket): Peer {
  return ws.deserializeAttachment() as Peer
}

function send(ws: WebSocket, packet: EventMessage) {
  try {
    ws.send(JSON.stringify(packet))
  } catch {
    ws.close(1011, "connection lost")
  }
}

// Presence and cursors are ephemeral. Page writes are acknowledged over HTTP,
// and committed CRDT changes are broadcast to the currently watching editors.
export class Live {
  constructor(private ctx: DurableObjectState) {}
  open(request: Request, user: Profile) {
    requireThat(
      request.headers.get("upgrade")?.toLowerCase() === "websocket",
      426,
      "WebSocketで接続してください。",
    )
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({
      user,
      page: "",
      connection: randomId(),
      since: Date.now(),
    } satisfies Peer)
    send(server, { type: "ready" })
    return new Response(null, { status: 101, webSocket: client })
  }
  message(ws: WebSocket, data: ArrayBuffer | string) {
    const sender = peer(ws)
    if (Date.now() - sender.since > 30 * 60_000) {
      ws.close(4001, "refresh")
      return
    }
    if (typeof data !== "string" || data.length > 1200) {
      ws.close(1008, "invalid message")
      return
    }
    let message
    try {
      message = JSON.parse(data)
    } catch {
      ws.close(1008, "invalid message")
      return
    }
    if (message?.type === "ping") {
      send(ws, { type: "pong" })
      return
    }
    if (
      message?.type === "watch" &&
      typeof message.id === "string" &&
      /^(?:[a-f0-9]{24})?$/.test(message.id)
    ) {
      const old = sender.page
      sender.page = message.id
      ws.serializeAttachment(sender)
      if (old && old !== sender.page) this.presence(old)
      if (sender.page) this.presence(sender.page)
    }
    if (message?.type === "cursor" && sender.page) {
      const { anchor, head } = message
      const cursor =
        Number.isInteger(anchor) &&
        Number.isInteger(head) &&
        Math.min(anchor, head) >= 0 &&
        Math.max(anchor, head) <= 200000
          ? { anchor, head }
          : null
      for (const dest of this.ctx.getWebSockets()) {
        if (dest !== ws && peer(dest).page === sender.page)
          send(dest, { type: "cursor", pageId: sender.page, connection: sender.connection, cursor })
      }
    }
  }
  private presence(pageId: string, except?: WebSocket) {
    const peers = this.ctx.getWebSockets().filter((ws) => ws !== except && peer(ws).page === pageId)
    const visitors: Visitor[] = peers.map((ws) => {
      const { connection, user } = peer(ws)
      return { ...user, connection }
    })
    for (const ws of peers) send(ws, { type: "presence", pageId, visitors, self: peer(ws).connection })
  }
  close(ws: WebSocket) {
    const p = peer(ws)
    if (p?.page) this.presence(p.page, ws)
  }
  drop(id?: string) {
    for (const ws of this.ctx.getWebSockets())
      if (!id || peer(ws).user.id === id) ws.close(4001, "permissions changed")
  }
  broadcast(msg: Extract<EventMessage, { type: "page" | "refresh" }>) {
    for (const ws of this.ctx.getWebSockets()) {
      if (msg.type === "page" && peer(ws).page !== msg.page.id)
        send(ws, { type: "page", page: msg.page, previous: msg.previous })
      else send(ws, msg)
    }
  }
}
