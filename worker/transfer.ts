import { z } from "zod"
import { attachmentRefs } from "../shared/notation"
import { mayEdit, slugPattern } from "../shared/types"
import { stageFile } from "./files"
import { requireThat, type Env } from "./http"
import type { Store } from "./store"

const duplicate = z.object({
  source: z.string().regex(slugPattern),
  pageId: z.string().regex(/^[a-f0-9]{24}$/),
  version: z.number().int().positive(),
  visibility: z.enum(["public", "private"]),
})

// All reads go through the source project's authorization checks. Do not
// forward a URL, arbitrary headers, or credentials supplied in the payload.
export async function copyPage(env: Env, db: Store, request: Request, payload: unknown, userId: string) {
  const { source, pageId, version, visibility } = duplicate.parse(payload)
  const target = db.project()!.slug
  requireThat(source !== target, 400, "複製先は別のプロジェクトを選択してください。")
  const check = () => {
    requireThat(mayEdit(db.member(userId)?.role ?? "guest"), 403, "複製先に書き込む権限がありません。")
    requireThat(
      !db.project()?.archived && db.project()?.visibility === visibility,
      409,
      "複製先の公開範囲が変更されました。もう一度確認してください。",
    )
  }
  check()
  const from = env.PROJECTS.getByName(source)
  const get = (path: string) =>
    from.fetch(new URL(request.url).origin + path, {
      headers: { "x-account": request.headers.get("x-account")! },
    })
  const path = "/api/projects/" + source + "/pages/" + pageId + "/transfer"
  const fetchSource = async () => {
    const response = await get(path)
    requireThat(response.ok, response.status, "複製元のページを読み取れません。権限を確認してください。")
    const data = (await response.json()) as { body: string; version: number }
    requireThat(
      data.version === version,
      409,
      "複製元のページが更新されました。内容を確認してやり直してください。",
    )
    return data.body
  }
  let body = await fetchSource()
  const refs = attachmentRefs(body, source)
  const paths = new Set(refs.map((ref) => ref.path))
  requireThat(paths.size <= 24, 413, "一度に複製できる添付は24個までです。")
  const staged = new Map<string, Awaited<ReturnType<typeof stageFile>>>()
  try {
    let size = 0
    for (const path of paths) {
      const file = await get(path)
      requireThat(file.ok, 409, "添付ファイルが見つからないか、閲覧権限がありません。")
      size += Number(file.headers.get("content-length"))
      requireThat(size <= 20 * 1024 * 1024, 413, "添付ファイルの合計は20 MB以内にしてください。")
      const filename = file.headers.get("content-disposition")?.split("filename*=UTF-8''")[1]
      const data = new Uint8Array(await file.arrayBuffer())
      staged.set(path, await stageFile(data, decodeURIComponent(filename || "file"), env, target))
    }
    if (staged.size) await fetchSource()
    check()
    for (const ref of refs.reverse()) {
      body = body.slice(0, ref.from) + staged.get(ref.path)!.metadata.url + body.slice(ref.to)
    }
    // One SQLite transaction publishes the entire copy. R2 blobs remain
    // private until their file records have been committed.
    return db.transaction(() => {
      for (const entry of staged.values()) entry.commit(db)
      return db.create(body, userId).page
    })
  } catch (e) {
    if (env.FILES && staged.size) await env.FILES.delete([...staged.values()].map((f) => f.key))
    throw e
  }
}
