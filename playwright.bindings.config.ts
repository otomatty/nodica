// Exercise optional bindings against local emulators only. The fake Google
// credentials are used to check the redirect and rejected state, with no
// calls to an identity provider or a remote R2 account.
import { defineConfig } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import defaults from "./playwright.config"

const local = JSON.parse(readFileSync("wrangler.jsonc", "utf8"))
local.main = "../worker/index.ts"
local.assets.directory = "../dist"
local.r2_buckets = [{ binding: "FILES", bucket_name: "nodica-local-tests" }]
local.vars = { GOOGLE_CLIENT_ID: "local-tests", GOOGLE_CLIENT_SECRET: "local-tests" }
mkdirSync(".build", { recursive: true })
writeFileSync(".build/bindings.json", JSON.stringify(local))
const baseURL = "http://127.0.0.1:8793"

export default defineConfig({
  ...defaults,
  use: { ...defaults.use, baseURL },
  testMatch: "**/api.spec.ts",
  webServer: {
    command:
      "wrangler dev --local --config .build/bindings.json --ip 127.0.0.1 --port 8793 --inspector-port 9241 --persist-to .wrangler/e2e-bindings --show-interactive-dev-session=false",
    url: baseURL,
    timeout: 60000,
    reuseExistingServer: false,
    env: { WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
  },
})
