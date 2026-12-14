import { ZodError, type ZodType } from "zod"
import type { Directory } from "./directory"
import type { Project } from "./project"

export interface Env {
  ASSETS: Fetcher
  DIRECTORY: DurableObjectNamespace<Directory>
  PROJECTS: DurableObjectNamespace<Project>
  CREATION_LIMITER: RateLimit
  FILES?: R2Bucket
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  SEED_STARTER?: string
  LOCAL_ORIGIN?: string
}
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function requireThat(value: unknown, status: number, message: string): asserts value {
  if (!value) throw new Problem(status, message)
}
export const json = (data: unknown, status = 200, extra: HeadersInit = {}) => {
  const headers = new Headers(extra)
  headers.set("cache-control", "no-store")
  headers.set("x-content-type-options", "nosniff")
  return Response.json(data, { status, headers })
}
export function fail(error: unknown) {
  if (error instanceof Problem) return json({ error: error.message }, error.status)
  if (error instanceof ZodError || error instanceof SyntaxError || error instanceof URIError)
    return json({ error: "入力内容を確認してください。" }, 400)
  console.error(error instanceof Error ? error.stack : "Internal error")
  return json({ error: "処理に失敗しました。もう一度お試しください。" }, 500)
}
export async function read<T>(request: Request, schema: ZodType<T>, maximum = 1_600_000) {
  requireThat(
    request.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
    "JSONを指定してください。",
  )
  const bytes = await readBytes(request, maximum)
  return schema.parse(JSON.parse(new TextDecoder().decode(bytes)))
}
export async function readBytes(request: Request, maximum: number) {
  const reader = request.body?.getReader()
  requireThat(reader, 400, "データが空です。")
  const chunks: Uint8Array[] = []
  const tooLarge = "データのサイズが上限を超えています。"
  requireThat(Number(request.headers.get("content-length") ?? 0) <= maximum, 413, tooLarge)
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maximum) {
      await reader.cancel()
      throw new Problem(413, tooLarge)
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let i = 0
  for (const chunk of chunks) {
    bytes.set(chunk, i)
    i += chunk.byteLength
  }
  return bytes
}
export const secret = () =>
  crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "")
export async function digest(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("")
}
export function requestPath(request: Request) {
  return new URL(request.url).pathname
    .split("/")
    .slice(2)
    .map((s) => decodeURIComponent(s))
}
export function escapeXml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
}
