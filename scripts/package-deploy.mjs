import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { strToU8, zipSync } from "fflate"

const read = (file) => readFileSync(file, "utf8")
const settings = JSON.parse(read("wrangler.jsonc"))
const { name, compatibility_date, assets, durable_objects, migrations, ratelimits, observability } =
  settings
// Keep the built distribution independent from account-specific variables,
// routes, secrets, dev state and any locally configured external buckets.
const config = {
  name,
  main: "worker/index.mjs",
  no_bundle: true,
  compatibility_date,
  assets,
  durable_objects,
  migrations,
  ratelimits,
  observability,
}
const worker = read(".build/worker/index.js").replace(/^\/\/# sourceMappingURL=.*$/gm, "")
const readme = read("docs/quick-deploy.md").replaceAll(
  /wrangler@[0-9.]+/g,
  "wrangler@" + JSON.parse(read("node_modules/wrangler/package.json")).version,
)
const credits = read("docs/credits.md")
  .replace("[概要](../README.md)", "[使い方](README.md)")
  .replaceAll("public/", "dist/")
  .replaceAll("../dist/", "dist/")
  .replace("[package-lock.json](../package-lock.json)", "ソース版の package-lock.json")
  .replace(/依存関係の更新時は.*/, "")
const files = {
  "README.md": strToU8(readme),
  "CREDITS.md": strToU8(credits),
  "check-deployment.mjs": strToU8(read("scripts/check-deployment.mjs")),
  "wrangler.jsonc": strToU8(JSON.stringify(config, null, 2) + "\n"),
  [config.main]: strToU8(worker),
}
function addAssets(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) addAssets(path)
    else if (entry.isFile() && !entry.name.endsWith(".map"))
      files[path.replaceAll("\\", "/")] = readFileSync(path)
  }
}
addAssets("dist")
if (!files["dist/index.html"] || !files["dist/_headers"] || !worker.includes("cloudflare:workers"))
  throw new Error("ビルド結果を確認してください。")
const base = "nodica-deploy"
const out = ".build/" + base + ".zip"
const bytes = zipSync({ [base]: files }, { level: 8, mtime: new Date(2000, 0, 1) })
writeFileSync(out, bytes)
console.log(out, Object.keys(files).length, "files,", bytes.length, "bytes")
