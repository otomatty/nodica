import { zipSync } from "fflate"
import {
  archiveFormat,
  archiveLimit,
  archiveName,
  archiveSizeError,
  collectFiles,
  hashBytes,
  withinArchiveLimits,
  validSize,
  type FileInfo,
  type ProjectExport,
} from "../../shared/archive"
import { ApiError, downloadBlob, request, projectAPI } from "../api"

export async function portableBackup(slug: string, onProgress: (status: string) => void) {
  const data = await request<ProjectExport>(projectAPI(slug, "/export"))
  const ids = collectFiles(data)
  if (!withinArchiveLimits(data, ids)) throw new ApiError(413, archiveSizeError)
  const files: FileInfo[] = []
  const entries: Record<string, Uint8Array<ArrayBuffer>> = {}
  let total = 0
  for (const id of ids) {
    onProgress("添付を保存中　" + (files.length + 1) + " / " + ids.length)
    const res = await fetch("/api/files/" + slug + "/" + id)
    if (!res.ok) throw new ApiError(res.status, "取得できない添付があるため、ZIP の作成を中止しました。")
    const bytes = new Uint8Array(await res.arrayBuffer())
    total += bytes.length
    if (total > archiveLimit) throw new ApiError(413, archiveSizeError)
    const encoded = res.headers.get("content-disposition")?.split("filename*=UTF-8''")[1]
    files.push({
      id,
      size: bytes.length,
      name: decodeURIComponent(encoded || id),
      sha256: await hashBytes(bytes),
    })
    entries["files/" + id] = bytes
  }
  const meta = new TextEncoder().encode(JSON.stringify({ ...data, format: archiveFormat, files }))
  if (total + meta.length > archiveLimit || !validSize(archiveName, meta.length))
    throw new ApiError(413, archiveSizeError)
  entries[archiveName] = meta
  // Store bytes verbatim. This keeps imports bounded even for untrusted ZIPs.
  const bytes = zipSync(entries, { level: 0 })
  if (bytes.length > archiveLimit) throw new ApiError(413, archiveSizeError)
  downloadBlob(
    slug + "-" + new Date().toISOString().slice(0, 10) + ".zip",
    new Blob([bytes], { type: "application/zip" }),
  )
  onProgress(data.pages.length + " ページと添付 " + files.length + " 件を書き出しました")
}
