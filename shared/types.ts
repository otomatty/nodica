export type Role = "owner" | "admin" | "editor" | "viewer" | "guest"
export type Theme = "blue" | "green" | "violet" | "orange" | "night" | "classic" | "summer"
export interface Profile {
  id: string
  name: string
  avatar: number
}
export interface Member extends Profile {
  role: Exclude<Role, "guest">
  joined: number
}
export interface ProjectRef {
  slug: string
  name: string
}
export interface Session {
  user: Profile
  projects: ProjectRef[]
  archivedProjects?: (ProjectRef & { archived: number })[]
  hasKey: boolean
  google?: "available" | "linked"
}
export interface TokenInfo {
  id: string
  name: string
  created: number
  expires: number
}
export interface AuditEntry {
  id: number
  time: number
  user: string
  name: string
  action:
    | "project"
    | "settings"
    | "invite"
    | "join"
    | "permission"
    | "remove"
    | "archive"
    | "restore"
    | "export"
    | "import"
    | "lock"
    | "unlock"
    | "copy"
  detail: string
}
export interface ProjectInfo extends ProjectRef {
  archived?: number
  visibility: "private" | "public"
  theme: Theme
  created: number
}
export interface Summary {
  id: string
  title: string
  path: string
  preview: string[]
  image: string
  links: string[]
  created: number
  updated: number
  editedBy: string
  createdBy: string
  version: number
  pinned: number
  views: number
  locked: boolean
  deleted: number
  lineCount: number
  charCount: number
}
export interface Workspace {
  project: ProjectInfo
  pages: Summary[]
  aliases: [string, string][]
  members: Member[]
  role: Role
  visits: Record<string, number>
  myEdits: Record<string, number>
}
export interface Stamp {
  id: string
  updated: number
  user: string
}
export interface DocumentData {
  page: Summary
  update: string
  stamps: Stamp[]
}
export interface Activity {
  id: number
  type:
    "create" | "edit" | "delete" | "restore" | "import" | "pin" | "unpin" | "revert" | "lock" | "unlock"
  title: string
  pageId: string
  time: number
  user: string
}
export interface Revision {
  version: number
  updated: number
  editedBy: string
  title: string
  charCount: number
}
export interface Match {
  id: string
  excerpt: string
  title: string
  path: string
  updated: number
}
export interface Visitor extends Profile {
  connection: string
  cursor?: { anchor: number; head: number } | null
}
export type EventMessage =
  | { type: "page"; page: Summary; previous?: string; update?: string; stamps?: Stamp[] }
  | { type: "presence"; pageId: string; visitors: Visitor[]; self: string }
  | { type: "cursor"; pageId: string; connection: string; cursor: Visitor["cursor"] }
  | { type: "refresh" }
  | { type: "ready" }
  | { type: "pong" }
export const isAdmin = (role: Role) => role === "owner" || role === "admin"
export const mayEdit = (role: Role, locked = false) => isAdmin(role) || (!locked && role === "editor")
export const slugPattern = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/
export const reservedSlugs = [
  "api",
  "assets",
  "avatars",
  "covers",
  "projects",
  "files",
  "settings",
  "login",
  "logout",
  "help",
]
export const maxFileBytes = 10 * 1024 * 1024
export const maxTextBytes = 192 * 1024
export const maxDocBytes = 880 * 1024
export const maxLines = 4000
export const maxImport = 500
// URL encoding rejects unpaired surrogates. Keep complete characters at a
// UTF-16 length boundary, including when an emoji spans the last two units.
export const clipped = (value: string, max: number) =>
  value.slice(0, max).replace(/[\ud800-\udfff]/gu, "")
export const pageURL = (slug: string, title?: string) =>
  "/" +
  slug +
  (title
    ? "/" + encodeURIComponent(title.replaceAll(" ", "_")).replace(/^\.{1,2}$/, (m) => "～" + m)
    : "")
export function toBase64(input: Uint8Array) {
  let value = ""
  for (let i = 0; i < input.length; i += 16384)
    value += String.fromCharCode(...input.subarray(i, i + 16384))
  return btoa(value)
}
export function fromBase64(input: string) {
  return Uint8Array.from(atob(input), (c) => c.charCodeAt(0))
}
