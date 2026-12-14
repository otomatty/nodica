import { unzipSync } from "fflate"
import { z } from "zod"
import {
  archiveError,
  archiveFormat,
  archiveLimit,
  archiveName,
  archiveSizeError,
  collectFiles,
  fileCountLimit,
  fileKey,
  hashBytes,
  validSize,
} from "../shared/archive"
import { attachmentRefs, basePath, pageTitle } from "../shared/notation"
import { maxFileBytes, maxImport, slugPattern } from "../shared/types"
import { Problem, readBytes, requireThat, type Env } from "./http"
import { stageFile } from "./files"
import { checkText, type Store } from "./store"

export const pageImport = z.object({
  pages: z
    .array(
      z.object({
        title: z
          .string()
          .max(1000)
          .regex(/^[^\r\n\0]*$/),
        path: z.string().max(250).optional(),
        created: z.number().optional(),
        updated: z.number().optional(),
        pin: z.number().optional(),
        lines: z.array(z.union([z.string(), z.object({ text: z.string() }).transform((l) => l.text)])),
      }),
    )
    .min(1)
    .max(maxImport),
  overwrite: z.boolean().default(false),
})
const archive = pageImport.extend({
  // Accept existing backups. Exports always carry Nodica's current format.
  format: z.literal([archiveFormat, "cosense-cloudflare-v1"]),
  name: z.string().regex(slugPattern),
  files: z
    .array(
      z.object({
        id: z.string().regex(fileKey),
        name: z.string().min(1).max(180),
        size: z.number().int().positive().max(maxFileBytes),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .max(fileCountLimit),
})

export function unzip(bytes: Uint8Array) {
  requireThat(bytes.byteLength <= archiveLimit, 413, archiveSizeError)
  const seen = new Set<string>()
  let total = 0
  try {
    const entries = unzipSync(bytes, {
      filter({ name, compression, size, originalSize }) {
        total += size
        requireThat(
          !seen.has(name) &&
            seen.size <= fileCountLimit &&
            compression === 0 &&
            size === originalSize &&
            total <= archiveLimit &&
            validSize(name, size),
          400,
          archiveError,
        )
        seen.add(name)
        return true
      },
    })
    requireThat(entries[archiveName], 400, archiveError)
    return entries
  } catch {
    throw new Problem(400, archiveError)
  }
}
export function importTitle(p: { title: string; path?: string }) {
  // The app issues a suffix for duplicate titles. Only accept that specific
  // disambiguation so arbitrary metadata can't redirect an overwrite.
  const title = basePath(pageTitle([p.title]))
  if (p.path?.startsWith(title + " ") && /^(?:[2-9]|[1-9]\d{1,8})$/.test(p.path.slice(title.length + 1)))
    return p.path
  return title
}

export async function importZip(
  request: Request,
  db: Store,
  env: Env,
  check: () => void,
  publish: (data: z.infer<typeof pageImport>, commit: () => void) => Response,
) {
  const bytes = await readBytes(request, archiveLimit)
  const entries = unzip(bytes)
  const parsed = archive.parse(JSON.parse(new TextDecoder().decode(entries[archiveName])))
  const referenced = collectFiles(parsed)
  const metadata = new Map(parsed.files.map((f) => [f.id, f]))
  requireThat(
    referenced.length === metadata.size &&
      metadata.size === parsed.files.length &&
      Object.keys(entries).length === metadata.size + 1,
    400,
    archiveError,
  )
  for (const id of referenced) {
    const file = metadata.get(id)
    const data = entries["files/" + id]
    requireThat(
      file && data && data.length === file.size && (await hashBytes(data)) === file.sha256,
      400,
      archiveError,
    )
  }
  const overwrite = new URL(request.url).searchParams.get("overwrite") === "true"
  const target = db.project()!.slug
  check()
  const candidates = parsed.pages.filter((page) => overwrite || !db.find(importTitle(page), false))
  for (const p of candidates) checkText(p.lines.join("\n").replace(/\r\n?/g, "\n"))
  const needed = collectFiles({ name: parsed.name, pages: candidates })
  const staged = new Map<string, Awaited<ReturnType<typeof stageFile>>>()
  try {
    for (const id of needed) {
      const file = metadata.get(id)!
      staged.set(id, await stageFile(entries["files/" + id], file.name, env, target))
    }
    check()
    // Recheck existence after R2 I/O, keeping the skip/overwrite decision
    // consistent even if a second editor created or deleted a page meanwhile.
    for (const page of parsed.pages) {
      if (!overwrite)
        requireThat(
          candidates.includes(page) === !db.find(importTitle(page), false),
          409,
          "ページ一覧が変わりました。もう一度お試しください。",
        )
      if (!candidates.includes(page)) continue
      let body = page.lines.join("\n")
      for (const ref of attachmentRefs(body, parsed.name).reverse()) {
        const file = staged.get(ref.path.split("/").pop()!)!
        body = body.slice(0, ref.from) + file.metadata.url + body.slice(ref.to)
      }
      page.lines = body.split("\n")
    }
    return publish({ pages: parsed.pages, overwrite }, () => {
      for (const entry of staged.values()) entry.commit(db)
    })
  } catch (e) {
    if (env.FILES && staged.size) await env.FILES.delete([...staged.values()].map((x) => x.key))
    throw e
  }
}
