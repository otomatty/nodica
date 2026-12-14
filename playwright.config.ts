import { defineConfig } from "@playwright/test"
import { existsSync } from "node:fs"
const baseURL = process.env.TEST_URL ?? "http://127.0.0.1:8792"
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 2,
  timeout: 45000,
  expect: { timeout: 9000 },
  reporter: "list",
  use: {
    baseURL,
    headless: true,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    },
    viewport: { width: 1360, height: 900 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: process.env.TEST_URL
    ? undefined
    : {
        command:
          "wrangler dev --local --ip 127.0.0.1 --port 8792 --inspector-port 9240 --persist-to .wrangler/e2e --show-interactive-dev-session=false",
        url: baseURL,
        timeout: 60000,
        reuseExistingServer: false,
        env: { WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
      },
})
