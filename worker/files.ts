import { clipped, maxFileBytes } from "../shared/types"
import { randomId } from "../shared/stamps"
import { readBytes, requireThat, type Env } from "./http"
import type { Store } from "./store"

const chunkSize = 256 * 1024
const mime: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
}
function kind(bytes: Uint8Array) {
  const head = String.fromCharCode(...bytes.subarray(0, 16))
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "png"
  if (head.startsWith("\xff\xd8\xff")) return "jpg"
  if (/^GIF8[79]a/.test(head)) return "gif"
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "webp"
  if (head.startsWith("%PDF-")) return "pdf"
  if (head.slice(4, 8) === "ftyp" && /^(isom|iso[2-6]|mp4[12]|avc1|M4V )/.test(head.slice(8)))
    return "mp4"
  if (head.startsWith("\x1a\x45\xdf\xa3")) return "webm"
  if (head.startsWith("ID3") || head.startsWith("\xff\xfb")) return "mp3"
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WAVE") return "wav"
  return "bin"
}
export async function stageFile(data: Uint8Array, name: string, env: Env, slug: string) {
  requireThat(
    data.length > 0 && data.length <= maxFileBytes,
    400,
    "ファイルのサイズが正しくありません。",
  )
  name = clipped(name.replace(/[\x00-\x1f/\\]/g, "_"), 180) || "file"
  const ext = kind(data)
  const type = mime[ext] ?? "application/octet-stream"
  const id = randomId() + "." + ext
  const key = slug + "/" + id
  if (env.FILES) await env.FILES.put(key, data, { httpMetadata: { contentType: type } })
  const metadata = { url: "/api/files/" + key, name, type, size: data.length }
  return {
    key,
    metadata,
    commit(store: Store) {
      store.sql.exec(
        "INSERT INTO files VALUES(?,?,?,?,?,?)",
        id,
        name,
        type,
        data.length,
        env.FILES ? "r2" : "sqlite",
        Date.now(),
      )
      if (!env.FILES)
        for (let i = 0; i < data.length; i += chunkSize) {
          store.sql.exec(
            "INSERT INTO chunks VALUES(?,?,?)",
            id,
            i / chunkSize,
            data.slice(i, i + chunkSize).buffer,
          )
        }
    },
  }
}
export async function upload(
  request: Request,
  store: Store,
  env: Env,
  slug: string,
  checkAccess: () => void,
) {
  const data = await readBytes(request, maxFileBytes)
  const name = new URL(request.url).searchParams.get("name") ?? "file"
  checkAccess()
  const staged = await stageFile(data, name, env, slug)
  try {
    checkAccess()
    store.transaction(() => staged.commit(store))
  } catch (e) {
    if (env.FILES) await env.FILES.delete(staged.key)
    throw e
  }
  return staged.metadata
}

export async function download(request: Request, store: Store, env: Env, slug: string, id: string) {
  const file = store.sql
    .exec<{ name: string; type: string; size: number; storage: string }>(
      "SELECT * FROM files WHERE id=?",
      id,
    )
    .toArray()[0]
  requireThat(file, 404, "ファイルが見つかりません。")
  const inline = /^(image|video|audio)\//.test(file.type)
  const headers = new Headers({
    "content-type": file.type,
    "cache-control": "private, no-store",
    "content-disposition":
      (inline ? "inline" : "attachment") +
      "; filename*=UTF-8''" +
      encodeURIComponent(file.name).replaceAll("'", "%27"),
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "accept-ranges": "bytes",
    "cross-origin-resource-policy": "same-origin",
  })
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "")
  const suffix = range && !range[1]
  const from = suffix ? Math.max(0, file.size - Number(range[2])) : Number(range?.[1] ?? 0)
  const to = range?.[2] && !suffix ? Math.min(file.size - 1, Number(range[2])) : file.size - 1
  if (from > to)
    return new Response(null, { status: 416, headers: { "content-range": "bytes */" + file.size } })
  if (range) headers.set("content-range", `bytes ${from}-${to}/${file.size}`)
  headers.set("content-length", String(to - from + 1))
  let body: BodyInit
  if (file.storage === "r2") {
    const object = await env.FILES?.get(slug + "/" + id, {
      range: { offset: from, length: to - from + 1 },
    })
    requireThat(object, 404, "ファイルが見つかりません。")
    body = object.body
  } else {
    const data = new Uint8Array(to - from + 1)
    for (const row of store.sql.exec<{ data: ArrayBuffer; part: number }>(
      "SELECT data,part FROM chunks WHERE file=? AND part BETWEEN ? AND ? ORDER BY part",
      id,
      Math.floor(from / chunkSize),
      Math.floor(to / chunkSize),
    )) {
      const pos = row.part * chunkSize
      const offset = Math.max(from - pos, 0)
      data.set(new Uint8Array(row.data).subarray(offset, to - pos + 1), Math.max(0, pos - from))
    }
    body = data
  }
  return new Response(body, { headers, status: range ? 206 : 200 })
}
