import { DurableObject } from "cloudflare:workers"
import type { ProjectRef, Session } from "../shared/types"
import { randomId } from "../shared/stamps"
import type { Env } from "./http"
import { configured } from "./google"

export const sessionAge = 60 * 60 * 24 * 90

// Only the Worker can call these RPC methods. Raw device tokens and recovery
// keys never enter persistent storage.
export class Directory extends DurableObject<Env> {
  private sql: SqlStorage
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL,avatar INTEGER NOT NULL,recovery TEXT UNIQUE,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,account TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
      CREATE TABLE IF NOT EXISTS projects(account TEXT,slug TEXT,name TEXT,touched INTEGER,PRIMARY KEY(account,slug));
      CREATE TABLE IF NOT EXISTS archived(slug TEXT PRIMARY KEY,owner TEXT,archived INTEGER);
      CREATE TABLE IF NOT EXISTS google(subject TEXT PRIMARY KEY,account TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS oauth(state TEXT PRIMARY KEY,account TEXT NOT NULL,device TEXT NOT NULL,verifier TEXT NOT NULL,returnPath TEXT,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS api_tokens(id TEXT PRIMARY KEY,account TEXT NOT NULL,hash TEXT UNIQUE NOT NULL,name TEXT NOT NULL,created INTEGER,expires INTEGER);
      CREATE INDEX IF NOT EXISTS api_owner ON api_tokens(account);
    `)
  }
  private session(id: string): Session {
    const account = this.sql
      .exec<{ id: string; name: string; avatar: number; hasKey: number }>(
        "SELECT id,name,avatar,recovery IS NOT NULL AS hasKey FROM accounts WHERE id=?",
        id,
      )
      .one()
    const projects = this.sql
      .exec<{ slug: string; name: string }>(
        "SELECT slug,name FROM projects WHERE account=? AND NOT EXISTS(SELECT 1 FROM archived a WHERE a.slug=projects.slug) ORDER BY touched DESC",
        id,
      )
      .toArray()
    const archivedProjects = this.sql
      .exec<{ slug: string; name: string; archived: number }>(
        "SELECT p.slug,p.name,a.archived FROM projects p JOIN archived a ON p.slug=a.slug WHERE p.account=? AND a.owner=p.account ORDER BY a.archived DESC",
        id,
      )
      .toArray()
    const google = configured(this.env)
      ? this.sql.exec("SELECT 1 FROM google WHERE account=?", id).toArray().length
        ? "linked"
        : "available"
      : undefined
    return {
      user: { id, name: account.name, avatar: account.avatar },
      hasKey: !!account.hasKey,
      projects,
      archivedProjects,
      google,
    }
  }
  private addSession(id: string, token: string) {
    this.sql.exec("DELETE FROM sessions WHERE expires<?", Date.now())
    this.sql.exec("INSERT INTO sessions VALUES (?,?,?)", token, id, Date.now() + sessionAge * 1000)
  }
  async create(token: string) {
    const id = randomId()
    this.sql.exec("INSERT INTO accounts VALUES (?, 'わたし',0,NULL,?)", id, Date.now())
    this.addSession(id, token)
    return this.session(id)
  }
  async lookup(token: string) {
    const row = this.sql
      .exec<{ account: string }>(
        "SELECT account FROM sessions WHERE token=? AND expires>?",
        token,
        Date.now(),
      )
      .toArray()[0]
    return row ? this.session(row.account) : null
  }
  async renew(token: string) {
    // Refresh active browser sessions at most once per month.
    const now = Date.now()
    const expires = now + sessionAge * 1000
    return (
      this.sql.exec(
        "UPDATE sessions SET expires=? WHERE token=? AND expires>? AND expires<=?",
        expires,
        token,
        now,
        expires - 30 * 86400_000,
      ).rowsWritten === 1
    )
  }
  async login(keyHash: string, token: string) {
    const account = this.sql
      .exec<{ id: string }>("SELECT id FROM accounts WHERE recovery=?", keyHash)
      .toArray()[0]
    if (!account) return null
    this.addSession(account.id, token)
    return this.session(account.id)
  }
  async beginGoogle(state: string, device: string, id: string, verifier: string, path: string) {
    this.sql.exec("DELETE FROM oauth WHERE expires<? OR device=?", Date.now(), device)
    this.sql.exec(
      "INSERT INTO oauth VALUES(?,?,?,?,?,?)",
      state,
      id,
      device,
      verifier,
      path,
      Date.now() + 10 * 60_000,
    )
  }
  async consumeGoogle(state: string, device: string, id: string) {
    const row = this.sql
      .exec<{ verifier: string; returnPath: string }>(
        "SELECT verifier,returnPath FROM oauth WHERE state=? AND device=? AND account=? AND expires>?",
        state,
        device,
        id,
        Date.now(),
      )
      .toArray()[0]
    if (!row) return null
    this.sql.exec("DELETE FROM oauth WHERE state=?", state)
    return row
  }
  async googleLogin(subject: string, id: string, token: string) {
    const existing = this.sql
      .exec<{ account: string }>("SELECT account FROM google WHERE subject=?", subject)
      .toArray()[0]
    if (!existing) {
      if (this.sql.exec("SELECT 1 FROM google WHERE account=?", id).toArray().length) return false
      this.sql.exec("INSERT INTO google VALUES(?,?)", subject, id)
    }
    this.addSession(existing?.account ?? id, token)
    return true
  }
  async tokens(id: string) {
    return this.sql
      .exec<{ id: string; name: string; created: number; expires: number }>(
        "SELECT id,name,created,expires FROM api_tokens WHERE account=? AND expires>? ORDER BY created DESC",
        id,
        Date.now(),
      )
      .toArray()
  }
  async addToken(id: string, name: string, hash: string, days: number) {
    const now = Date.now()
    this.sql.exec("DELETE FROM api_tokens WHERE account=? AND expires<=?", id, now)
    if (this.sql.exec("SELECT 1 FROM api_tokens WHERE account=?", id).toArray().length >= 10)
      return false
    this.sql.exec(
      "INSERT INTO api_tokens VALUES(?,?,?,?,?,?)",
      randomId(),
      id,
      hash,
      name,
      now,
      now + days * 86400_000,
    )
    return true
  }
  async deleteToken(id: string, tokenId: string) {
    this.sql.exec("DELETE FROM api_tokens WHERE id=? AND account=?", tokenId, id)
  }
  async readToken(hash: string) {
    const row = this.sql
      .exec<{ account: string }>(
        "SELECT account FROM api_tokens WHERE hash=? AND expires>?",
        hash,
        Date.now(),
      )
      .toArray()[0]
    return row ? this.session(row.account) : null
  }
  async issueKey(id: string, keyHash: string) {
    this.sql.exec("UPDATE accounts SET recovery=? WHERE id=?", keyHash, id)
  }
  async logout(token: string) {
    this.sql.exec("DELETE FROM sessions WHERE token=?", token)
  }
  async profile(id: string, name: string, avatar: number) {
    this.sql.exec("UPDATE accounts SET name=?,avatar=? WHERE id=?", name, avatar, id)
    return this.session(id)
  }
  async addProject(id: string, project: ProjectRef) {
    this.sql.exec(
      "INSERT OR REPLACE INTO projects VALUES (?,?,?,?)",
      id,
      project.slug,
      project.name,
      Date.now(),
    )
  }
  async forget(id: string, slug: string) {
    this.sql.exec("DELETE FROM projects WHERE account=? AND slug=?", id, slug)
  }
  async setArchived(slug: string, owner: string, archived: number) {
    if (archived) this.sql.exec("INSERT OR REPLACE INTO archived VALUES(?,?,?)", slug, owner, archived)
    else this.sql.exec("DELETE FROM archived WHERE slug=? AND owner=?", slug, owner)
  }
  async rename(slug: string, name: string) {
    this.sql.exec("UPDATE projects SET name=? WHERE slug=?", name, slug)
  }
}
