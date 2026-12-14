// Exercise optional bindings against local emulators only. The fake Google
// credentials are used to check the redirect and rejected state, with no
// calls to an identity provider or a remote R2 account.
import { defineConfig } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import defaults from "./playwright.config"

mkdirSync(".build", { recursive: true })

function server(name: "bindings" | "limits", port: number, inspector: number) {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"))
  config.main = "../worker/index.ts"
  config.assets.directory = "../dist"
  if (name === "bindings") {
    config.r2_buckets = [{ binding: "FILES", bucket_name: "nodica-local-tests" }]
    config.vars = { GOOGLE_CLIENT_ID: "local-tests", GOOGLE_CLIENT_SECRET: "local-tests" }
  } else {
    config.ratelimits[0].simple.limit = 2
    config.vars = { SEED_STARTER: "false" }
  }
  writeFileSync(`.build/${name}.json`, JSON.stringify(config))
  return {
    command: `wrangler dev --local --config .build/${name}.json --ip 127.0.0.1 --port ${port} --inspector-port ${inspector} --persist-to .wrangler/e2e-${name} --show-interactive-dev-session=false`,
    url: `http://127.0.0.1:${port}`,
    timeout: 60000,
    reuseExistingServer: false,
    env: { WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
  }
}
const bindings = server("bindings", 8793, 9241)
const limits = server("limits", 8794, 9244)
export default defineConfig({
  ...defaults,
  testDir: "./tests",
  projects: [
    { name: "bindings", testMatch: "**/e2e/api.spec.ts", use: { baseURL: bindings.url } },
    { name: "limits", testMatch: "**/bindings/creation.spec.ts", use: { baseURL: limits.url } },
  ],
  webServer: [bindings, limits],
})
