import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const registry = JSON.parse(readFileSync("package-lock.json", "utf-8")).packages
const byLicense = new Map()
for (const [folder, meta] of Object.entries(registry)) {
  if (!folder || meta.dev) continue
  const id = folder.split("node_modules/").at(-1)
  const licenses = readdirSync(folder).filter(
    (f) => /^(licen[cs]es?|copying|notice)(\.|$)/i.test(f) && statSync(join(folder, f)).isFile(),
  )
  if (!licenses.length) throw new Error("License file missing for " + id)
  const content = licenses
    .sort()
    .map((f) => readFileSync(join(folder, f), "utf8").trim())
    .join("\n\n")
  const list = byLicense.get(content) ?? []
  list.push(
    id +
      "@" +
      meta.version +
      " (" +
      meta.license +
      ")\nhttps://www.npmjs.com/package/" +
      id +
      "/v/" +
      meta.version,
  )
  byLicense.set(content, list)
}
const entries = [
  "Third-party software notices\n\nThese notices cover the installed production dependencies in the lockfile. Each component remains under its own license.",
]
for (const [content, names] of byLicense) entries.push(names.join("\n") + "\n\n" + content)
writeFileSync("public/THIRD-PARTY-NOTICES.txt", entries.join("\n\n" + "=".repeat(72) + "\n\n") + "\n")
console.log("Generated notices for", Array.from(byLicense.values()).flat().length, "packages")
