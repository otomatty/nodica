import { chromium } from "@playwright/test"
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3000"
const out = process.env.SNAPSHOT_DIR || ".build/screenshots"
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  headless: true,
})
const page = await browser.newPage({ baseURL, locale: "ja-JP", viewport: { width: 1440, height: 955 } })
const errors = []
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text().slice(0, 200))
})
page.on("pageerror", (e) => errors.push(e.message))
page.on("response", (r) => {
  if (r.status() >= 400) errors.push(r.status() + " " + r.url())
})
async function capture(name, width, height) {
  await page.setViewportSize({ width, height })
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.querySelectorAll("img[src]")]
        .filter((i) => i.getBoundingClientRect().top < innerHeight)
        .map((i) => i.decode().catch(() => {})),
    )
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await page.screenshot({ path: join(out, name + ".png"), animations: "disabled" })
  const { overflow, broken } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    broken: [...document.querySelectorAll("img[src]")].filter(
      (i) => i.getBoundingClientRect().top < innerHeight && i.complete && !i.naturalWidth,
    ).length,
  }))
  if (overflow > 0 || broken) errors.push(name + ": overflow=" + overflow + ", broken=" + broken)
  console.log(name, width + " × " + height, await page.title())
}
try {
  await page.goto("/")
  await page.locator(".page-card").first().waitFor({ timeout: 10000 })
  await capture("desktop", 1440, 950)
  await capture("medium", 1280, 850)
  await capture("phone", 390, 844)
  await capture("compact", 320, 720)
  await capture("tablet", 768, 1024)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByRole("link", { name: "Nodicaへようこそ", exact: true }).first().click()
  await page.locator(".image-widget img").first().waitFor({ timeout: 10000 })
  await capture("page", 1440, 950)
  await capture("page-mobile", 390, 844)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByRole("button", { name: "プロジェクトを切り替え", exact: true }).click()
  await page.getByRole("menuitem", { name: "リンクグラフ", exact: true }).click()
  await page.locator("g[role=button]").first().waitFor()
  await capture("graph", 1440, 950)
  await page.keyboard.press("Escape")
  await page.locator("dialog").waitFor({ state: "hidden" })
  await page.getByRole("combobox").fill("デザイン")
  await page.locator(".search-hit").first().waitFor()
  await capture("search", 1280, 850)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "ページ一覧", exact: true }).click()
  for (const [name, label] of [
    ["classic", "クラシック"],
    ["summer", "サマー"],
  ]) {
    await page.getByRole("button", { name: "プロジェクトを切り替え" }).click()
    await page.getByRole("menuitem", { name: "テーマを変更" }).click()
    await page.getByRole("button", { name: label, exact: true }).click()
    await page.getByRole("button", { name: "変更を保存" }).click()
    await page.locator("html[data-theme=" + name + "]").waitFor()
    await page.locator(".toast,dialog").first().waitFor({ state: "hidden" })
    await page.mouse.move(4, 4)
    await page.evaluate(() => window.scrollTo(0, 0))
    await capture(name, 1440, 950)
  }
  if (errors.length) throw new Error(errors.join("\n"))
} finally {
  await browser.close()
}
