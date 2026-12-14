import * as Y from "yjs"
import {
  fromBase64,
  maxDocBytes,
  maxLines,
  maxTextBytes,
  toBase64,
  type Activity,
  type AuditEntry,
  type DocumentData,
  type Match,
  type Member,
  type Profile,
  type ProjectInfo,
  type Revision,
  type Stamp,
  type Summary,
} from "../shared/types"
import { basePath, indexPage, normalize, pageKey, replaceLinks, searchTerms } from "../shared/notation"
import { randomId, updateStamps } from "../shared/stamps"
import { Problem, requireThat } from "./http"

type Row = { id: string; summary: string; body: string; doc: ArrayBuffer; stamps: string }
type Entry = { summary: Summary; body: string; doc: Y.Doc; stamps: Stamp[] }
type View = { summary: string }
type Details = {
  id?: string
  time?: number
  pin?: number
  created?: number
  event?: Activity["type"]
  importPath?: string
}
const encoder = new TextEncoder()
const asSummary = (row: View): Summary => JSON.parse(row.summary)
const bytes = (data: Uint8Array) =>
  data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
const docUpdate = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc)
const yText = (doc: Y.Doc) => doc.getText("content")
const plain = (doc: Y.Doc) => yText(doc).toString()
export function checkText(text: string) {
  requireThat(
    encoder.encode(text).byteLength <= maxTextBytes && text.split("\n").length <= maxLines,
    413,
    "1ページは192 KiB・4,000行以内にしてください。",
  )
  requireThat(!text.includes("\0") && !text.includes("\r"), 400, "ページに使用できない文字があります。")
}
export function applyPatch(doc: Y.Doc, update: string) {
  try {
    const data = fromBase64(update)
    requireThat(data.byteLength <= maxDocBytes, 413, "変更内容が大きすぎます。")
    Y.applyUpdate(doc, data)
    const content = yText(doc)
    requireThat(
      doc.share.size === 1 &&
        !doc.store.pendingStructs &&
        !doc.store.pendingDs &&
        content.length <= maxTextBytes &&
        content
          .toDelta()
          .every(
            (d: { insert: unknown; attributes?: unknown }) =>
              typeof d.insert === "string" && !d.attributes,
          ) &&
        content.length === content.toString().length,
      400,
      "編集内容を同期できません。ページを開き直してください。",
    )
    checkText(content.toString())
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem(400, "変更内容を読み取れません。")
  }
}

export class Store {
  readonly sql: SqlStorage
  constructor(private storage: DurableObjectStorage) {
    this.sql = storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT, avatar INTEGER, role TEXT, joined INTEGER);
      CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY,pathKey TEXT,summary TEXT NOT NULL,body TEXT NOT NULL,searchText TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
      CREATE UNIQUE INDEX IF NOT EXISTS live_pages ON pages(pathKey) WHERE deleted=0;
      CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY,doc BLOB NOT NULL,stamps TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS aliases (key TEXT PRIMARY KEY, pageId TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS links (source TEXT,target TEXT,PRIMARY KEY(source,target));
      CREATE INDEX IF NOT EXISTS backlinks ON links(target);
      CREATE TABLE IF NOT EXISTS revisions (pageId TEXT,version INTEGER,updated INTEGER,editedBy TEXT,title TEXT,charCount INTEGER,body TEXT,PRIMARY KEY(pageId,version));
      CREATE INDEX IF NOT EXISTS editor_revisions ON revisions(editedBy,pageId,updated);
      CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,time INTEGER,user TEXT,name TEXT,action TEXT,detail TEXT);
      CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT,type TEXT,title TEXT,pageId TEXT,time INTEGER,user TEXT);
      CREATE TABLE IF NOT EXISTS visits (user TEXT,pageId TEXT,time INTEGER,PRIMARY KEY(user,pageId));
      CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY,name TEXT,type TEXT,size INTEGER,storage TEXT,created INTEGER);
      CREATE TABLE IF NOT EXISTS chunks (file TEXT,part INTEGER,data BLOB,PRIMARY KEY(file,part));
    `)
  }
  transaction<T>(fn: () => T) {
    return this.storage.transactionSync(fn)
  }
  get<T>(key: string): T | undefined {
    const value = this.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key=?", key)
      .toArray()[0]
    return value ? JSON.parse(value.value) : undefined
  }
  set(key: string, value: unknown) {
    this.sql.exec("INSERT OR REPLACE INTO meta VALUES (?,?)", key, JSON.stringify(value))
  }
  project() {
    return this.get<ProjectInfo>("project")
  }
  member(id: string) {
    return this.sql
      .exec<Member & Record<string, SqlStorageValue>>("SELECT * FROM members WHERE id=?", id)
      .toArray()[0] as Member | undefined
  }
  members(): Member[] {
    return this.sql
      .exec<Member & Record<string, SqlStorageValue>>("SELECT * FROM members ORDER BY joined")
      .toArray()
  }
  addMember(user: Profile, role: Member["role"]) {
    this.sql.exec(
      "INSERT INTO members VALUES(?,?,?,?,?)",
      user.id,
      user.name,
      user.avatar,
      role,
      Date.now(),
    )
  }
  updateMember(user: Profile) {
    this.sql.exec("UPDATE members SET name=?,avatar=? WHERE id=?", user.name, user.avatar, user.id)
  }
  all(deleted = false) {
    return this.sql
      .exec<View>(
        "SELECT summary FROM pages WHERE " + (deleted ? "deleted>0 ORDER BY deleted DESC" : "deleted=0"),
      )
      .toArray()
      .map(asSummary)
  }
  aliases(): [string, string][] {
    return this.sql
      .exec<{ key: string; pageId: string }>(
        "SELECT a.key,a.pageId FROM aliases a JOIN pages p ON a.pageId=p.id WHERE p.deleted=0",
      )
      .toArray()
      .map((r) => [r.key, r.pageId])
  }
  find(title: string, alias = true) {
    const key = pageKey(title)
    const row =
      this.sql.exec<View>("SELECT summary FROM pages WHERE pathKey=? AND deleted=0", key).toArray()[0] ??
      (alias
        ? this.sql
            .exec<View>(
              "SELECT summary FROM pages p JOIN aliases a ON a.pageId=p.id WHERE a.key=? AND p.deleted=0",
              key,
            )
            .toArray()[0]
        : null)
    return row ? asSummary(row) : undefined
  }
  private path(title: string, id: string) {
    let path = basePath(title)
    const original = path
    for (let i = 2; ; i++) {
      const found = this.find(path, false)
      if (!found || found.id === id) return path
      path = original + " " + i
    }
  }
  summary(id: string, includeDeleted = false): Summary {
    const row = this.sql
      .exec<View>("SELECT summary FROM pages WHERE id=?" + (includeDeleted ? "" : " AND deleted=0"), id)
      .toArray()[0]
    requireThat(row, 404, "ページが見つかりません。")
    return asSummary(row)
  }
  entry(id: string): Entry {
    const row = this.sql
      .exec<Row>(
        "SELECT p.id,p.summary,p.body,d.doc,d.stamps FROM pages p JOIN documents d ON p.id=d.id WHERE p.id=? AND p.deleted=0",
        id,
      )
      .toArray()[0]
    requireThat(row, 404, "このページは削除されたか、存在しません。")
    const doc = new Y.Doc()
    yText(doc)
    Y.applyUpdate(doc, new Uint8Array(row.doc))
    return { summary: asSummary(row), body: row.body, doc, stamps: JSON.parse(row.stamps) }
  }
  snapshot(id: string): DocumentData {
    const entry = this.entry(id)
    return { page: entry.summary, update: toBase64(docUpdate(entry.doc)), stamps: entry.stamps }
  }
  private activity(type: Activity["type"], page: Summary, user: string, time: number) {
    const latest =
      type === "edit"
        ? this.sql
            .exec<{ id: number; time: number }>(
              "SELECT id,time FROM activity WHERE pageId=? AND user=? AND type='edit' ORDER BY id DESC LIMIT 1",
              page.id,
              user,
            )
            .toArray()[0]
        : undefined
    if (latest && time - latest.time < 60000)
      this.sql.exec("UPDATE activity SET time=?,title=? WHERE id=?", time, page.title, latest.id)
    else
      this.sql.exec(
        "INSERT INTO activity(type,title,pageId,time,user) VALUES (?,?,?,?,?)",
        type,
        page.title,
        page.id,
        time,
        user,
      )
  }
  audit(user: string, action: AuditEntry["action"], detail = "") {
    const name = this.member(user)?.name ?? "以前のメンバー"
    this.sql.exec(
      "INSERT INTO audit(time,user,name,action,detail) VALUES (?,?,?,?,?)",
      Date.now(),
      user,
      name,
      action,
      detail.slice(0, 300),
    )
  }
  auditEntries(before: number): AuditEntry[] {
    return this.sql
      .exec<AuditEntry & Record<string, SqlStorageValue>>(
        "SELECT * FROM audit WHERE id<? ORDER BY id DESC LIMIT 100",
        before,
      )
      .toArray()
  }
  activities(): Activity[] {
    return this.sql
      .exec<Activity & Record<string, SqlStorageValue>>(
        "SELECT * FROM activity ORDER BY time DESC LIMIT 250",
      )
      .toArray()
  }
  create(text: string, user: string, options: Details = {}, update?: string) {
    const doc = new Y.Doc()
    if (update) applyPatch(doc, update)
    else yText(doc).insert(0, text)
    return this.save(doc, user, undefined, options)
  }
  save(doc: Y.Doc, user: string, previous?: Entry, options: Details = {}) {
    const body = plain(doc)
    checkText(body)
    const data = docUpdate(doc)
    requireThat(
      data.byteLength <= maxDocBytes,
      413,
      "編集データの上限に達しました。別のページに切り出してください。",
    )
    const prev = previous?.summary
    const time = options.time ?? Date.now()
    const id = prev?.id ?? options.id ?? randomId()
    if (!prev)
      requireThat(
        !this.sql.exec("SELECT 1 FROM pages WHERE id=?", id).toArray().length,
        409,
        "ページのIDが重複しています。",
      )
    if (prev && body === previous?.body) {
      // Equal text can still carry new CRDT identifiers needed by a later update.
      this.sql.exec("UPDATE documents SET doc=? WHERE id=?", bytes(data), id)
      return { page: prev, stamps: previous.stamps }
    }
    const meta = indexPage(body)
    requireThat(meta.links.length <= 1000, 413, "リンクは1ページにつき1,000件までです。")
    const path =
      prev && (meta.title === prev.title || options.event === "import")
        ? prev.path
        : this.path(options.importPath ?? meta.title, id)
    const page: Summary = {
      ...meta,
      id,
      path,
      created: prev?.created ?? options.created ?? time,
      createdBy: prev?.createdBy ?? user,
      updated: time,
      editedBy: user,
      version: (prev?.version ?? 0) + 1,
      pinned: prev?.pinned ?? options.pin ?? 0,
      views: prev?.views ?? 0,
      locked: prev?.locked ?? false,
      deleted: 0,
    }
    const stamps = updateStamps(previous?.body ?? "", previous?.stamps ?? [], body, user, time)
    this.transaction(() => {
      if (prev && pageKey(prev.path) !== pageKey(path))
        this.sql.exec("INSERT OR REPLACE INTO aliases VALUES (?,?)", pageKey(prev.path), id)
      this.sql.exec("DELETE FROM aliases WHERE key=?", pageKey(path))
      this.sql.exec(
        "INSERT OR REPLACE INTO pages VALUES (?,?,?,?,?,0)",
        id,
        pageKey(path),
        JSON.stringify(page),
        body,
        normalize(body),
      )
      this.sql.exec(
        "INSERT OR REPLACE INTO documents VALUES (?,?,?)",
        id,
        bytes(data),
        JSON.stringify(stamps),
      )
      this.sql.exec("DELETE FROM links WHERE source=?", id)
      for (const link of page.links)
        this.sql.exec("INSERT OR IGNORE INTO links VALUES(?,?)", id, pageKey(link))
      this.sql.exec(
        "INSERT INTO revisions VALUES (?,?,?,?,?,?,?)",
        id,
        page.version,
        time,
        user,
        page.title,
        page.charCount,
        body,
      )
      this.activity(options.event ?? (prev ? "edit" : "create"), page, user, time)
    })
    return { page, stamps }
  }
  sync(id: string, user: string, update: string, vector: string) {
    const entry = this.entry(id)
    const previous = entry.summary.path
    applyPatch(entry.doc, update)
    let missing: Uint8Array
    try {
      missing = Y.encodeStateAsUpdate(entry.doc, fromBase64(vector))
    } catch {
      throw new Problem(400, "同期情報が不正です。")
    }
    const saved = this.save(entry.doc, user, entry)
    return { ...saved, previous, update: toBase64(missing) }
  }
  replace(id: string, text: string, user: string, event: Activity["type"]) {
    checkText(text)
    const entry = this.entry(id)
    const content = yText(entry.doc)
    entry.doc.transact(() => {
      content.delete(0, content.length)
      content.insert(0, text)
    })
    return this.save(entry.doc, user, entry, { event })
  }
  rewriteLinks(oldTitle: string, id: string, user: string, admin: boolean) {
    const newTitle = this.summary(id).path
    requireThat(this.find(oldTitle)?.id === id, 409, "変更前のリンク先が一致しません。")
    requireThat(!/[\[\]]/.test(newTitle), 400, "角括弧を含むタイトルにはリンクを置換できません。")
    const matches = this.sql
      .exec<{ source: string }>("SELECT source FROM links WHERE target=?", pageKey(oldTitle))
      .toArray()
    const changed: string[] = []
    this.transaction(() => {
      for (const { source } of matches) {
        const entry = this.entry(source)
        if (entry.summary.locked && !admin) continue
        const edits = replaceLinks(entry.body, oldTitle, newTitle)
        if (!edits.length) continue
        const content = yText(entry.doc)
        entry.doc.transact(() => {
          for (const { from, to, insert } of edits) {
            content.delete(from, to - from)
            content.insert(from, insert)
          }
        })
        this.save(entry.doc, user, entry)
        changed.push(source)
      }
    })
    return changed
  }
  modify(
    page: Summary,
    changes: Partial<Pick<Summary, "pinned" | "locked" | "deleted" | "views">>,
    user: string,
    event?: Activity["type"],
  ) {
    const updated = { ...page, ...changes }
    this.transaction(() => {
      if (event === "restore") {
        if (this.find(updated.path, false)) updated.path = this.path(updated.title, updated.id)
        this.sql.exec("DELETE FROM aliases WHERE key=?", pageKey(updated.path))
        for (const link of updated.links)
          this.sql.exec("INSERT OR IGNORE INTO links VALUES(?,?)", updated.id, pageKey(link))
      }
      if (event === "delete") this.sql.exec("DELETE FROM links WHERE source=?", updated.id)
      this.sql.exec(
        "UPDATE pages SET summary=?,pathKey=?,deleted=? WHERE id=?",
        JSON.stringify(updated),
        pageKey(updated.path),
        updated.deleted,
        updated.id,
      )
      if (event) this.activity(event, updated, user, Date.now())
    })
    return updated
  }
  visit(id: string, user: string) {
    const page = this.summary(id)
    const now = Date.now()
    const previous =
      this.sql
        .exec<{ time: number }>("SELECT time FROM visits WHERE user=? AND pageId=?", user, id)
        .toArray()[0]?.time ?? 0
    if (user) this.sql.exec("INSERT OR REPLACE INTO visits VALUES(?,?,?)", user, id, now)
    const updated = now - previous > 30000 ? this.modify(page, { views: page.views + 1 }, user) : page
    return { time: now, views: updated.views, previous }
  }
  visits(user: string) {
    return Object.fromEntries(
      this.sql
        .exec<{ pageId: string; time: number }>(
          "SELECT pageId,time FROM visits WHERE user=? ORDER BY time DESC LIMIT 2000",
          user,
        )
        .toArray()
        .map((r) => [r.pageId, r.time]),
    )
  }
  edits(user: string) {
    const rows = this.sql.exec<{ pageId: string; time: number }>(
      "SELECT pageId,MAX(updated) AS time FROM revisions WHERE editedBy=? GROUP BY pageId",
      user,
    )
    return Object.fromEntries(Array.from(rows, (r) => [r.pageId, r.time]))
  }
  // The related-page view needs the complete matching set, without the
  // excerpt limit of the search results view.
  matchingIds(query: string) {
    const terms = searchTerms(query)
    if (!terms.length) return []
    const rows = this.sql.exec<{ id: string }>(
      `SELECT id FROM pages WHERE deleted=0 AND ${terms.map(() => "instr(searchText,?)>0").join(" AND ")}`,
      ...terms,
    )
    return Array.from(rows, (row) => row.id)
  }
  search(query: string): Match[] {
    const terms = searchTerms(query)
    if (!terms.length) return []
    const rows = this.sql.exec<{ id: string; body: string; searchText: string; summary: string }>(
      `SELECT id,body,searchText,summary FROM pages WHERE deleted=0 AND ${terms.map(() => "instr(searchText,?)>0").join(" AND ")} ORDER BY json_extract(summary,'$.updated') DESC LIMIT 500`,
      ...terms,
    )
    return Array.from(rows, (row) => {
      const i = Math.max(0, row.searchText.indexOf(terms[0], row.body.indexOf("\n") + 1) - 38)
      const { title, path, updated } = asSummary(row)
      return {
        id: row.id,
        title,
        path,
        updated,
        excerpt: (i ? "…" : "") + row.body.slice(i, i + 130).replaceAll("\n", " "),
      }
    })
  }
  history(id: string): Revision[] {
    return this.sql
      .exec<Revision & Record<string, SqlStorageValue>>(
        "SELECT version,title,updated,editedBy,charCount FROM revisions WHERE pageId=? ORDER BY version DESC",
        id,
      )
      .toArray()
  }
  revision(id: string, version: number) {
    const row = this.sql
      .exec<{ body: string }>("SELECT body FROM revisions WHERE pageId=? AND version=?", id, version)
      .toArray()[0]
    requireThat(row, 404, "指定した履歴がありません。")
    return row.body
  }
  exportPages(ids?: Set<string>) {
    const pages = []
    for (const row of this.sql.exec<{ summary: string; body: string }>(
      "SELECT summary,body FROM pages WHERE deleted=0",
    )) {
      const p = asSummary(row)
      if (!ids || ids.has(p.id))
        pages.push({
          title: p.title,
          ...(p.path !== p.title ? { path: p.path } : {}),
          created: Math.floor(p.created / 1000),
          updated: Math.floor(p.updated / 1000),
          pin: p.pinned || 0,
          lines: row.body.split("\n"),
        })
    }
    return { name: this.project()?.slug, pages }
  }
}
