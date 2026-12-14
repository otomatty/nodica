import { maxFileBytes, maxImport } from "./types"
import { attachmentRefs } from "./notation"

export const archiveFormat = "nodica-v1"
export const archiveLimit = 16 * 1024 * 1024
export const documentLimit = 8 * 1024 * 1024
export const fileCountLimit = 40
export const fileKey = /^[a-f0-9]{24}\.[a-z0-9]+$/
export const archiveName = "project.json"
export const archiveError = "バックアップの形式やファイルの整合性を確認してください。"
export const archiveSizeError = "ZIP は500ページ、添付40個、全体16 MBまでです。"

export interface ProjectExport {
  name: string
  pages: {
    title: string
    path?: string
    created: number
    updated: number
    pin: number
    lines: string[]
  }[]
}
export interface FileInfo {
  id: string
  name: string
  size: number
  sha256: string
}
export async function hashBytes(bytes: Uint8Array) {
  const result = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(result), (n) => n.toString(16).padStart(2, "0")).join("")
}
export function collectFiles(data: Pick<ProjectExport, "name"> & { pages: { lines: string[] }[] }) {
  const ids = new Set<string>()
  for (const p of data.pages) {
    for (const ref of attachmentRefs(p.lines.join("\n"), data.name)) ids.add(ref.path.split("/").pop()!)
  }
  return [...ids]
}
export function withinArchiveLimits(data: ProjectExport, ids: string[]) {
  return (
    data.pages.length <= maxImport &&
    ids.length <= fileCountLimit &&
    ids.every((id) => fileKey.test(id)) &&
    new TextEncoder().encode(JSON.stringify(data)).byteLength <= documentLimit
  )
}
export function validSize(name: string, size: number) {
  if (!Number.isSafeInteger(size) || size <= 0) return false
  if (name === archiveName) return size <= documentLimit
  return name.startsWith("files/") && fileKey.test(name.slice(6)) && size <= maxFileBytes
}
