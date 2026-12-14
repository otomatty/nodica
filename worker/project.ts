import { DurableObject } from "cloudflare:workers"
import { z } from "zod"
import {
  mayEdit,
  isAdmin,
  type Profile,
  type ProjectInfo,
  type ProjectRef,
  type Role,
  type Summary,
  type Workspace,
} from "../shared/types"
import { Problem, read, requestPath, requireThat, fail, json, secret, type Env } from "./http"
import { Store, checkText } from "./store"
import { contributors, samples } from "./seed"
import { Live } from "./live"
import { download, upload } from "./files"
import { importZip, importTitle, pageImport } from "./archive"
import { copyPage } from "./transfer"
import { compatibleAPI } from "./compat"
import { pageTitle } from "../shared/notation"

const pageId = z.string().regex(/^[a-f0-9]{24}$/)
const text = z.string().transform((t) => t.replace(/\r\n?/g, "\n"))
const config = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  theme: z.enum(["blue", "green", "violet", "orange", "night", "classic", "summer"]).optional(),
  visibility: z.enum(["private", "public"]).optional(),
})
const patch = z.object({ update: z.string().min(1), vector: z.string().max(100000) })
const creation = z.object({
  text: text.optional(),
  id: pageId.optional(),
  update: z.string().optional(),
  unique: z.boolean().optional(),
})
const invitation = z.object({ role: z.enum(["editor", "viewer"]), reset: z.boolean().optional() })
const access = z.object({ id: pageId, role: z.enum(["admin", "editor", "viewer", "remove"]) })
const roleLabel = {
  owner: "オーナー",
  admin: "管理者",
  editor: "編集者",
  viewer: "閲覧者",
  remove: "除外",
}
const ownerOnly = "オーナーのみが操作できます。"
const adminOnly = "管理者権限が必要です。"
const memberOnly = "プロジェクトメンバーのみ利用できます。"
const editorOnly = "このページを編集する権限がありません。"
const notFound = "操作が見つかりません。"

export class Project extends DurableObject<Env> {
  private db: Store
  private live: Live
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.db = new Store(ctx.storage)
    this.live = new Live(ctx)
  }
  async initialize(ref: ProjectRef, user: Profile, seed: boolean) {
    const db = this.db
    if (db.project()) return db.member(user.id)?.role === "owner" && ref.slug.startsWith("notes-")
    const now = Date.now()
    db.transaction(() => {
      db.set("project", {
        ...ref,
        created: now,
        theme: "blue",
        visibility: "private",
      } satisfies ProjectInfo)
      db.addMember(user, "owner")
      db.audit(user.id, "project", ref.name)
      if (seed) {
        const list = samples(now)
        for (const [i, s] of list.entries()) {
          const time = now - s.age * 60000
          const author = s.author === 0 ? user.id : contributors[s.author - 1].id
          db.create(s.text, author, {
            time,
            created: time - (list.length - i) * 86400000,
            pin: s.pin ? now - s.pin : 0,
          })
        }
      }
    })
    return true
  }
  webSocketMessage(ws: WebSocket, message: ArrayBuffer | string) {
    this.live.message(ws, message)
  }
  webSocketClose(ws: WebSocket) {
    this.live.close(ws)
    // Never echo a reserved close status such as 1005 or 1006.
    if (ws.readyState === WebSocket.OPEN) ws.close(1000, "closed")
  }
  webSocketError(ws: WebSocket) {
    this.live.close(ws)
  }
  private refresh() {
    this.live.broadcast({ type: "refresh" })
  }
  private announce(page: Summary, previous?: string) {
    this.live.broadcast({ type: "page", page, previous })
  }
  private resend(id: string, previous?: string) {
    const full = this.db.snapshot(id)
    this.live.broadcast({ type: "page", previous, ...full })
    return full
  }
  async fetch(request: Request) {
    try {
      return await this.route(request)
    } catch (error) {
      return fail(error)
    }
  }
  private async route(request: Request) {
    const { method } = request
    const [resource, , action, id, sub, detail] = requestPath(request)
    const url = new URL(request.url)
    const encoded = request.headers.get("x-account")
    const user: Profile = encoded
      ? JSON.parse(decodeURIComponent(encoded))
      : { id: "", name: "ゲスト", avatar: 0 }
    const db = this.db
    // Read JSON before the last authorization check. A slow request must not
    // be able to commit using a role or page lock from before the last await.
    const needsBody =
      resource === "projects" &&
      (method === "PATCH" ||
        method === "PUT" ||
        (method === "POST" &&
          action !== "files" &&
          action !== "import-archive" &&
          sub !== "visit" &&
          sub !== "restore"))
    const payload = needsBody
      ? await read(request, z.unknown(), action === "import" ? 8 * 1024 * 1024 : undefined)
      : undefined
    const project = db.project()
    requireThat(project, 404, "このプロジェクトは存在しません。")
    const directory = this.env.DIRECTORY.getByName("users-v1")
    const member = user.id ? db.member(user.id) : undefined
    if (resource === "projects" && action === "archive" && method === "POST") {
      requireThat(member?.role === "owner", 403, ownerOnly)
      requireThat(!project.slug.startsWith("notes-"), 409, "最初のプロジェクトはアーカイブできません。")
      const { value } = z.object({ value: z.boolean() }).parse(payload)
      const archived = value ? Date.now() : 0
      if (Boolean(project.archived) !== value) {
        db.transaction(() => {
          db.set("project", { ...project, visibility: "private", archived })
          db.sql.exec("DELETE FROM meta WHERE key IN ('invite-editor','invite-viewer')")
          db.audit(user.id, value ? "archive" : "restore", project.name)
        })
        this.live.drop()
      }
      await directory.setArchived(project.slug, user.id, archived)
      return json({ ok: true })
    }
    requireThat(!project.archived, 403, "このプロジェクトはアーカイブされています。")
    if (resource === "projects" && action === "join" && method === "POST") {
      requireThat(user.id, 401, "ログインしてください。")
      const { token } = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).parse(payload)
      const role =
        token === db.get<string>("invite-editor")
          ? "editor"
          : token === db.get<string>("invite-viewer")
            ? "viewer"
            : null
      requireThat(role, 403, "この招待リンクは無効です。新しい招待リンクを取得してください。")
      if (!member) db.addMember(user, role)
      else if (member.role === "viewer" && role === "editor")
        db.sql.exec("UPDATE members SET role='editor' WHERE id=?", user.id)
      if (!member || (member.role === "viewer" && role === "editor"))
        db.audit(user.id, "join", roleLabel[role])
      await directory.addProject(user.id, { slug: project.slug, name: project.name })
      this.refresh()
      return json({ slug: project.slug, name: project.name })
    }
    requireThat(
      member || project.visibility === "public",
      user.id ? 403 : 401,
      "このプロジェクトは非公開です。招待リンクを使うか、ログインしてください。",
    )
    const role: Role = member?.role ?? "guest"
    const admin = isAdmin(role)
    if (resource !== "projects") {
      requireThat(method === "GET", 405, notFound)
      if (resource === "files") return download(request, db, this.env, project.slug, action)
      return compatibleAPI(request, db, project.slug)
    }
    if (method === "GET") {
      if (!action) {
        if (member && (member.name !== user.name || member.avatar !== user.avatar)) db.updateMember(user)
        const data: Workspace = {
          project,
          role,
          pages: db.all(),
          members: db.members(),
          aliases: db.aliases(),
          visits: user.id ? db.visits(user.id) : {},
          myEdits: member ? db.edits(user.id) : {},
        }
        return json(data)
      }
      if (action === "info") return json({ role, project })
      if (action === "live") {
        requireThat(user.id, 401, "ログインしてください。")
        return this.live.open(request, user)
      }
      if (action === "search") {
        const q = (url.searchParams.get("q") ?? "").slice(0, 512)
        return json(url.searchParams.get("ids") === "1" ? db.matchingIds(q) : db.search(q))
      }
      if (action === "pages" && id && !sub) return json(db.snapshot(id))
      requireThat(member, 403, memberOnly)
      if (action === "pages" && id && sub === "transfer") {
        const { summary, body } = db.entry(id)
        requireThat(mayEdit(role, summary.locked), 403, editorOnly)
        return json({ body, version: summary.version })
      }
      if (action === "pages" && id && sub === "history") {
        db.summary(id)
        return detail ? json({ body: db.revision(id, Number(detail)) }) : json(db.history(id))
      }
      if (action === "audit") {
        requireThat(admin, 403, adminOnly)
        const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER)
        requireThat(Number.isSafeInteger(before) && before > 0, 400, "表示範囲が正しくありません。")
        return json(db.auditEntries(before))
      }
      if (action === "activity") return json(db.activities())
      if (action === "trash") return json(db.all(true))
      if (action === "export") {
        const filter = url.searchParams.get("ids")?.split(",").filter(Boolean)
        requireThat(admin || (filter?.length && mayEdit(role)), 403, adminOnly)
        const data = db.exportPages(filter?.length ? new Set(filter) : undefined)
        db.audit(user.id, "export", data.pages.length + " ページ")
        return json(data, 200, { "content-disposition": `attachment; filename="${project.slug}.json"` })
      }
      throw new Problem(404, notFound)
    }
    requireThat(user.id, 401, "ログインしてください。")
    if (action === "pages" && id && sub === "visit" && method === "POST")
      return json(db.visit(id, user.id))
    requireThat(member, 403, memberOnly)
    if (method === "PATCH" && action === "settings") {
      requireThat(admin, 403, adminOnly)
      const changes = config.parse(payload)
      const next = { ...project, ...changes }
      const details = [
        changes.name && changes.name !== project.name ? "名称を「" + changes.name + "」に変更" : "",
        changes.visibility && changes.visibility !== project.visibility
          ? changes.visibility === "private"
            ? "非公開に変更"
            : "一般公開に変更"
          : "",
        changes.theme && changes.theme !== project.theme ? "テーマを変更" : "",
      ].filter(Boolean)
      if (details.length) db.audit(user.id, "settings", details.join("、"))
      db.set("project", next)
      if (changes.visibility === "private" && project.visibility !== "private") this.live.drop()
      if (changes.name) await directory.rename(project.slug, changes.name)
      this.refresh()
      return json(next)
    }
    if (method === "POST" && action === "invite") {
      requireThat(admin, 403, adminOnly)
      const { role: inviteRole, reset } = invitation.parse(payload)
      const key = "invite-" + inviteRole
      let token = db.get<string>(key)
      if (!token || reset) {
        token = secret()
        db.set(key, token)
        db.audit(user.id, "invite", roleLabel[inviteRole] + "用リンクを" + (reset ? "再発行" : "発行"))
      }
      return json({ token })
    }
    if (method === "PATCH" && action === "members") {
      const change = access.parse(payload)
      const target = db.member(change.id)
      requireThat(target && target.role !== "owner", 403, "オーナーの権限は変更できません。")
      const leave = target.id === user.id && change.role === "remove"
      requireThat(admin || leave, 403, adminOnly)
      if (!leave && (target.role === "admin" || change.role === "admin"))
        requireThat(role === "owner", 403, ownerOnly)
      db.audit(
        user.id,
        change.role === "remove" ? "remove" : "permission",
        target.name + " （" + roleLabel[target.role] + " → " + roleLabel[change.role] + "）",
      )
      if (change.role === "remove") {
        if (!leave) db.sql.exec("DELETE FROM meta WHERE key IN ('invite-editor','invite-viewer')")
        db.sql.exec("DELETE FROM members WHERE id=?", target.id)
        this.live.drop(target.id)
        await directory.forget(target.id, project.slug)
      } else {
        db.sql.exec("UPDATE members SET role=? WHERE id=?", change.role, target.id)
        this.live.drop(target.id)
      }
      this.refresh()
      return json({ ok: true })
    }
    if (method === "POST" && action === "import-archive") {
      requireThat(admin, 403, adminOnly)
      return importZip(
        request,
        db,
        this.env,
        () => {
          requireThat(isAdmin(db.member(user.id)?.role ?? "guest"), 403, adminOnly)
          requireThat(
            !db.project()?.archived && db.project()?.visibility === project.visibility,
            409,
            "公開範囲が変わりました。もう一度お試しください。",
          )
        },
        (data, commit) => this.import(data, user.id, commit),
      )
    }
    if (method === "POST" && action === "import") {
      requireThat(admin, 403, adminOnly)
      const data = pageImport.parse(payload)
      return this.import(data, user.id)
    }
    requireThat(mayEdit(role), 403, editorOnly)
    if (method === "POST" && action === "duplicate") {
      const copied = await copyPage(this.env, db, request, payload, user.id)
      db.audit(user.id, "copy", copied.title)
      this.announce(copied)
      return json(copied, 201)
    }
    if (method === "POST" && action === "files")
      return json(
        await upload(request, db, this.env, project.slug, () => {
          requireThat(
            !db.project()?.archived && mayEdit(db.member(user.id)?.role ?? "guest"),
            403,
            editorOnly,
          )
        }),
        201,
      )
    requireThat(action === "pages", 404, notFound)
    if (!id && method === "POST") {
      const body = creation.parse(payload)
      if (body.unique && body.text) {
        const existing = db.find(body.text.split("\n")[0])
        if (existing) return json(db.snapshot(existing.id))
      }
      const saved = db.create(body.text ?? "", user.id, { id: body.id }, body.update)
      this.announce(saved.page)
      return json(db.snapshot(saved.page.id), 201)
    }
    requireThat(id, 404, notFound)
    if (method === "POST" && sub === "restore") {
      const deleted = db.summary(id, true)
      requireThat(deleted.deleted, 409, "このページはすでに復元されています。")
      requireThat(mayEdit(role, deleted.locked), 403, editorOnly)
      const restored = db.modify(deleted, { deleted: 0 }, user.id, "restore")
      this.announce(restored)
      return json(restored)
    }
    const page = db.summary(id)
    requireThat(mayEdit(role, page.locked), 403, editorOnly)
    if (!sub && method === "PUT") {
      const { update, vector } = patch.parse(payload)
      const saved = db.sync(id, user.id, update, vector)
      this.live.broadcast({ type: "page", ...saved, update })
      return json(saved)
    }
    if (!sub && method === "DELETE") {
      const deleted = db.modify(page, { deleted: Date.now(), pinned: 0 }, user.id, "delete")
      this.announce(deleted)
      return json(deleted)
    }
    if (method === "POST" && (sub === "pin" || sub === "lock")) {
      if (sub === "lock") requireThat(admin, 403, adminOnly)
      const { value } = z.object({ value: z.boolean() }).parse(payload)
      const changed =
        sub === "pin"
          ? db.modify(
              db.summary(id),
              { pinned: value ? Date.now() : 0 },
              user.id,
              value ? "pin" : "unpin",
            )
          : db.modify(db.summary(id), { locked: value }, user.id, value ? "lock" : "unlock")
      if (sub === "lock") db.audit(user.id, value ? "lock" : "unlock", changed.title)
      this.announce(changed)
      return json(changed)
    }
    if (method === "POST" && sub === "revert") {
      const { version } = z.object({ version: z.number().int().positive() }).parse(payload)
      const body = db.revision(id, version)
      db.replace(id, body, user.id, "revert")
      return json(this.resend(id, page.path))
    }
    if (method === "POST" && sub === "rewrite") {
      const { from } = z.object({ from: z.string().min(1).max(200) }).parse(payload)
      const ids = db.rewriteLinks(from, id, user.id, admin)
      for (const changed of ids) this.resend(changed)
      return json({ count: ids.length })
    }
    throw new Problem(404, notFound)
  }
  private import(data: z.infer<typeof pageImport>, user: string, commit?: () => void) {
    let added = 0,
      skipped = 0,
      replaced = 0
    const changed: string[] = []
    this.db.transaction(() => {
      commit?.()
      for (const p of data.pages) {
        const lines = p.lines.slice()
        if (lines[0] !== p.title && pageTitle(lines) !== pageTitle([p.title])) lines.unshift(p.title)
        const body = lines.join("\n").replace(/\r\n?/g, "\n")
        checkText(body)
        const importPath = importTitle(p)
        const existing = this.db.find(importPath, false)
        if (existing) {
          if (!data.overwrite) {
            skipped++
            continue
          }
          this.db.replace(existing.id, body, user, "import")
          changed.push(existing.id)
          replaced++
        } else {
          const now = Date.now()
          const time = p.updated ? Math.min(now, Math.max(0, p.updated * 1000)) : now
          const created = p.created ? Math.min(time, Math.max(0, p.created * 1000)) : time
          // Preserve the order in which pins were applied, independent of edits.
          const pin = p.pin && p.pin > 1 ? Math.min(now, p.pin) : p.pin === 1 ? time : 0
          this.db.create(body, user, { time, created, pin, event: "import", importPath })
          added++
        }
      }
    })
    this.db.audit(
      user,
      "import",
      "追加 " + added + " 件、更新 " + replaced + " 件、スキップ " + skipped + " 件",
    )
    for (const id of changed) this.resend(id)
    this.refresh()
    return json({ added, skipped, replaced })
  }
}
