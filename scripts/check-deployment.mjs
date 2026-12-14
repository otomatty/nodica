// Verify a deployment without creating an account, a note or an attachment.
import assert from "node:assert/strict"
import { hash } from "node:crypto"
import { readFile } from "node:fs/promises"

if (process.argv.length !== 3) throw new Error("Nodica を配信する URL を1つ指定してください。")
const origin = new URL(process.argv[2])
const local = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)
assert(
  origin.protocol === "https:" || (local && origin.protocol === "http:"),
  "HTTPS の URL を指定してください。",
)
assert(
  origin.pathname === "/" && !(origin.username || origin.password || origin.search || origin.hash),
  "認証情報、パス、クエリを含まない URL を指定してください。",
)

async function get(path, type, status = 200) {
  assert(path.startsWith("/") && new URL(path, origin).origin === origin.origin)
  const res = await fetch(new URL(path, origin), {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Accept: type, "Cache-Control": "no-cache" },
  })
  assert.equal(res.status, status, path + " HTTP " + res.status)
  const contentType = res.headers.get("content-type")?.split(";")[0]
  assert(
    contentType === type || (type === "text/javascript" && contentType === "application/javascript"),
    path + " の配信形式が異なります。",
  )
  return res
}

async function checkAsset(path, type) {
  const [response, file] = await Promise.all([get(path, type), readFile("dist" + path)])
  const actual = hash("sha256", new Uint8Array(await response.arrayBuffer()))
  assert.equal(actual, hash("sha256", file), path + " が今回のビルドと異なります。")
}

const html = await (await get("/", "text/html")).text()
assert(html.includes("<title>Nodica</title>"), "Nodica が見つかりません。")
const localIndex = await readFile("dist/index.html", "utf8")
const assets = Array.from(
  localIndex.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g),
  (m) => m[1],
)
assert(assets.some((path) => path.endsWith(".js")) && assets.some((path) => path.endsWith(".css")))
for (const path of assets) {
  assert(html.includes('"' + path + '"'), "ローカルのビルドと配信中のファイル名が異なります。")
  await checkAsset(path, path.endsWith(".js") ? "text/javascript" : "text/css")
}
console.log("✓ Nodica の HTML を確認し、配信中の JavaScript と CSS の SHA-256 が一致しました。")
const manifest = await (await get("/manifest.webmanifest", "application/manifest+json")).json()
assert.equal(manifest.name, "Nodica")
assert.equal(manifest.short_name, "Nodica")
assert.equal(manifest.start_url, "/")
await checkAsset("/sw.js", "text/javascript")
console.log("✓ インストール用マニフェストと Service Worker を確認しました。")
const anonymous = await get("/api/session", "application/json", 401)
assert.match(anonymous.headers.get("cache-control") ?? "", /\bno-store\b/)
assert(!anonymous.headers.has("set-cookie"))
assert.equal(typeof (await anonymous.json()).error, "string")
console.log("✓ 未ログイン時の API は HTTP 401 を返し、セッションを発行しません。")
