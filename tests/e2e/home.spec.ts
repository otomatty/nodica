import { test, expect, button, link, editor, start, projectMenu, menu } from "./helpers"

test("ホーム、並べ替え、ピン留め、リストと閲覧履歴、グラフ", async ({ page }) => {
  await start(page)
  await expect(page).toHaveTitle(/Nodica$/)
  await expect(link(page, "Nodica ホーム")).toBeVisible()
  const cards = page.locator("article.page-card")
  await expect(cards.nth(0)).toContainText("Nodicaへようこそ")
  await expect(cards.nth(0).locator(".cover img")).toBeVisible()
  await cards.nth(4).hover()
  await cards.nth(4).getByRole("button", { name: "ピン留め", exact: true }).click()
  await expect(cards.first()).toContainText("湖畔の旅の記録")
  await link(page, "ピン留め").click()
  await expect(cards).toHaveCount(4)
  await cards.first().getByRole("button", { name: "ピン留めを解除" }).click()
  await expect(cards).toHaveCount(3)
  await button(page, "リスト表示").click()
  await expect(page.locator(".page-list")).toBeVisible()
  await page.getByRole("link", { name: /すべてのページ/ }).click()
  await button(page, "並び替え").click()
  await menu(page, "タイトル順").click()
  await expect(button(page, "並び替え")).toContainText("タイトル順")
  await link(page, "京都を歩く").click()
  await expect(editor(page)).toBeVisible()
  await expect(page.locator(".embed-widget iframe")).toHaveAttribute("src", /openstreetmap/)
  await button(page, "ページ一覧").click()
  await link(page, "最近見たページ").click()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText("京都を歩く")
  await projectMenu(page, "リンクグラフ")
  await expect(page.locator("g[role=button]")).toHaveCount(30)
  await page.getByRole("button", { name: "おいしいコーヒーの淹れ方", exact: true }).click()
  await button(page, "ページを開く").click()
  await expect(editor(page).locator(".title-row")).toHaveText("おいしいコーヒーの淹れ方")
})

test("本文の検索、日本語を含む複数語のAND検索、検索から新規作成", async ({ page }) => {
  await start(page)
  const search = page.getByRole("combobox", { name: "ページを検索" })
  await page.keyboard.press("/")
  await expect(search).toBeFocused()
  await search.fill("エメラルド ボート")
  await expect(page.locator(".search-results")).toContainText("湖畔の旅の記録")
  await search.press("Enter")
  await expect(page.locator("article.page-card")).toHaveCount(1)
  await expect(page.locator("article.page-card mark").first()).toHaveText("エメラルド")
  await button(page, "検索を終了").click()
  await expect(page.locator("article.page-card")).toHaveCount(30)
  await page.keyboard.press("Control+g")
  await search.fill("自分だけのアイデア集")
  await page.locator(".create-hit").click()
  await expect(editor(page).locator(".title-row")).toHaveText("自分だけのアイデア集")
  await expect(editor(page)).toBeFocused()
})

test("空のプロジェクト、設定変更、インポート・エクスポート、切り替え", async ({ page }) => {
  const s = await start(page)
  await projectMenu(page, "プロジェクトを作成")
  await page.getByLabel("プロジェクト名").fill("空のプロジェクト")
  await page.getByLabel("プロジェクトURL").fill("test-" + s.user.id)
  await button(page, "作成する").click()
  await expect(page.locator(".empty")).toContainText("まだページがありません")
  await projectMenu(page, "テーマを変更")
  await button(page, "グリーン").click()
  await button(page, "変更を保存").click()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "green")
  await projectMenu(page, "プロジェクト設定")
  await page.getByLabel("プロジェクト名").fill("研究ノート")
  await button(page, "変更を保存").click()
  await expect(button(page, "プロジェクトを切り替え")).toContainText("研究ノート")
  await projectMenu(page, "インポート・エクスポート")
  const pages = [
    { title: "家庭菜園", lines: ["家庭菜園", "[トマト]"] },
    { title: "トマト", lines: ["トマト", "水やりは朝"] },
  ]
  await page.getByLabel("JSON または ZIP ファイルを選択").setInputFiles({
    name: "pages.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ pages })),
  })
  await button(page, "インポート").click()
  await expect(page.getByRole("dialog")).toContainText("追加 2 件")
  const download = page.waitForEvent("download")
  await button(page, "2 ページを書き出す").click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.json$/)
  await button(page, "閉じる").click()
  await expect(page.locator("article.page-card")).toHaveCount(2)
  await projectMenu(page, "my-notes")
  await expect(page.locator("article.page-card")).toHaveCount(30)
  await expect(page.locator("html")).toHaveAttribute("data-theme", "blue")
})

test("モバイル幅・タブレット幅でページ一覧と新規作成を操作できる", async ({ page }) => {
  await start(page)
  for (const width of [320, 375, 390, 430, 620, 768, 820, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth), String(width)).toBe(width)
    const overlap = await page.evaluate(
      () =>
        document.querySelector(".tabs a:last-child")!.getBoundingClientRect().right -
        document.querySelector(".home-actions")!.getBoundingClientRect().left,
    )
    expect(overlap, "tabs overlap controls at " + width).toBeLessThanOrEqual(0)
    const cut = await page.locator(".page-grid .page-card:not(.with-image) .preview-text").evaluateAll(
      (nodes) =>
        nodes.filter((node) => {
          const h = node.getBoundingClientRect().height
          const line = parseFloat(getComputedStyle(node).lineHeight)
          return h > 0 && Math.abs(h / line - Math.round(h / line)) > 0.05
        }).length,
    )
    expect(cut, "partial text at " + width).toBe(0)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await link(page, "Nodicaへようこそ").click()
  await expect(editor(page)).toBeVisible()
  await expect(editor(page).locator(".image-widget img")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await button(page, "新規ページ").click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText("小さな画面")
  await page.keyboard.press("Enter")
  await page.keyboard.insertText("本文です")
  await expect(page.locator(".save-area")).toContainText("保存済み")
  await expect(button(page, "字下げ")).toBeVisible()
  await button(page, "ページ一覧").click()
  await expect(link(page, "小さな画面")).toBeVisible()
})

test("別プロジェクトを本文で横断検索して開く", async ({ page }) => {
  const { user } = await start(page)
  await projectMenu(page, "プロジェクトを作成")
  await page.getByLabel("プロジェクト名").fill("別のプロジェクト")
  await page.getByLabel("プロジェクトURL").fill("cross-" + user.id)
  await button(page, "作成する").click()
  await expect(page.locator(".empty")).toContainText("まだページがありません")
  const search = page.getByRole("combobox", { name: "ページを検索" })
  await search.fill("エメラルド")
  await button(page, "全プロジェクトで検索").click()
  await expect(page.locator(".cross-search")).toContainText("湖畔の旅の記録")
  await page.locator(".cross-search a").first().click()
  await expect(editor(page)).toContainText("エメラルド")
})

test("ZIP に書き出した本文と添付を別のプロジェクトに復元する", async ({ page }) => {
  const { headers, init, addPage, projectData } = await import("./helpers")
  const { readFile } = await import("node:fs/promises")
  const s = await init(page.request)
  const source = "archive-" + s.user.id
  const target = "restore-" + s.user.id
  for (const slug of [source, target]) {
    const r = await page.request.post("/api/projects", { headers, data: { slug, name: slug } })
    expect(r.status()).toBe(201)
  }
  const image = await readFile("public/covers/coffee.jpg")
  const res = await page.request.post("/api/projects/" + source + "/files?name=coffee.jpg", {
    headers,
    data: image,
  })
  const { url } = await res.json()
  await addPage(page.request, source, "写真\n[" + url + "]\n画像のバックアップ")
  await addPage(page.request, source, "写真\n同じタイトル\n[" + url + "]")
  await page.goto("/" + source)
  await projectMenu(page, "インポート・エクスポート")
  const waiting = page.waitForEvent("download")
  await button(page, "添付を含む ZIP を保存").click()
  const zip = await waiting
  expect(zip.suggestedFilename()).toMatch(/\.zip$/)
  const { unzipSync, strFromU8 } = await import("fflate")
  const backup = await readFile(await zip.path())
  const meta = JSON.parse(strFromU8(unzipSync(backup)["project.json"]))
  expect(meta.format).toBe("nodica-v1")
  await expect(page.getByRole("dialog")).toContainText("2 ページと添付 1 件")
  await page.goto("/" + target)
  await projectMenu(page, "インポート・エクスポート")
  await page.getByLabel("JSON または ZIP ファイルを選択").setInputFiles({
    name: "backup.zip",
    mimeType: "application/zip",
    buffer: backup,
  })
  await button(page, "インポート").click()
  await expect(page.getByRole("dialog")).toContainText("追加 2 件")
  const { pages } = await projectData(page.request, target)
  expect(pages.map((p) => p.path).sort()).toEqual(["写真", "写真 2"])
  expect(pages[0].image).toContain("/api/files/" + target + "/")
  expect(pages[0].image).toBe(pages[1].image)
  expect(Buffer.compare(await (await page.request.get(pages[0].image)).body(), image)).toBe(0)
  await button(page, "インポート").click()
  await expect(page.getByRole("dialog")).toContainText("スキップ 2 件")
  await button(page, "閉じる").click()
  await expect(page.locator(".page-card")).toHaveCount(2)
})

test("管理操作の記録、アーカイブと非公開での復元、招待の取り消し", async ({
  page,
  playwright,
  baseURL,
}) => {
  const { headers, init, addPage } = await import("./helpers")
  const s = await init(page.request)
  const slug = "archive-ui-" + s.user.id,
    api = "/api/projects/" + slug
  await page.request.post("/api/projects", { headers, data: { slug, name: "書庫の試験" } })
  await addPage(page.request, slug, "永続化の確認\n復元されるデータ")
  await page.request.patch(api + "/settings", { headers, data: { visibility: "public" } })
  const { token } = await (
    await page.request.post(api + "/invite", { headers, data: { role: "editor" } })
  ).json()
  const member = await playwright.request.newContext({ baseURL })
  await init(member)
  await member.post(api + "/join", { headers, data: { token } })
  expect((await member.post(api + "/archive", { headers, data: { value: true } })).status()).toBe(403)
  const guest = await playwright.request.newContext({ baseURL })
  expect((await guest.get(api)).status()).toBe(200)
  await page.goto("/" + slug)
  await projectMenu(page, "プロジェクト設定")
  await button(page, "監査ログ").click()
  await expect(page.locator(".audit-list")).toContainText("一般公開に変更")
  await expect(page.locator(".audit-list")).toContainText("メンバー参加")
  await button(page, "基本設定").click()
  await button(page, "プロジェクトをアーカイブ").click()
  await button(page, "アーカイブする").click()
  await expect(page.locator(".page-grid>.page-card")).toHaveCount(30)
  expect((await guest.get(api)).status()).toBe(403)
  expect((await member.get(api)).status()).toBe(403)
  await projectMenu(page, "アーカイブしたプロジェクト")
  await button(page, "復元").click()
  await button(page, "復元する").click()
  await expect(link(page, "永続化の確認")).toBeVisible()
  expect((await guest.get(api)).status()).toBe(401)
  expect((await member.get(api)).status()).toBe(200)
  expect((await member.post(api + "/join", { headers, data: { token } })).status()).toBe(403)
  await guest.dispose()
  await member.dispose()
})

test("インストール用マニフェストとオフライン画面に機密データを残さず、再接続で開き直す", async ({
  page,
  context,
}) => {
  const s = await start(page)
  const manifest = await (await page.request.get("/manifest.webmanifest")).json()
  expect(manifest).toMatchObject({ name: "Nodica", short_name: "Nodica", display: "standalone" })
  expect(manifest.icons.map((x: { sizes: string }) => x.sizes)).toEqual(
    expect.arrayContaining(["192x192", "512x512"]),
  )
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  expect(await page.evaluate(() => caches.keys())).toEqual(["nodica-offline-v1"])
  await link(page, "チームポータル").click()
  await expect(editor(page)).toContainText("チームポータル")
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys()
    const urls = await Promise.all(
      keys.map(async (key) =>
        (await (await caches.open(key)).keys()).map((r) => new URL(r.url).pathname),
      ),
    )
    return urls.flat().sort()
  })
  expect(cached).toEqual(["/mark.svg", "/offline.html", "/offline.js"])
  await context.setOffline(true)
  await page.reload({ waitUntil: "domcontentloaded" })
  await expect(page).toHaveTitle(/Nodica$/)
  await expect(page.getByRole("heading", { name: "オフラインです" })).toBeVisible()
  await expect(page.locator("body")).not.toContainText(s.projects[0].name)
  let probes = 0
  await page.route("**/manifest.webmanifest?reconnect", async (route) => {
    probes++
    expect(route.request().headers().referer).toBeUndefined()
    if (probes === 1) return route.abort("internetdisconnected")
    await route.continue()
  })
  await context.setOffline(false)
  await expect(editor(page).locator(".title-row")).toHaveText("チームポータル", { timeout: 15000 })
  expect(probes).toBeGreaterThanOrEqual(2)
})

test("タイトル帯つきのテーマを切り替え、スマホ幅とデスクトップでピン留めを表示する", async ({
  page,
}) => {
  await start(page)
  for (const [name, theme] of [
    ["クラシック", "classic"],
    ["サマー", "summer"],
  ]) {
    await projectMenu(page, "テーマを変更")
    await button(page, name).click()
    await button(page, "変更を保存").click()
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
    await expect(page.locator("dialog")).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    const first = page.locator(".page-card").first()
    expect((await first.boundingBox())!.height).toBeGreaterThan(350)
    await page.setViewportSize({ width: 375, height: 800 })
    expect((await first.boundingBox())!.height).toBeLessThan(190)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
    await page.setViewportSize({ width: 1360, height: 900 })
  }
  await link(page, "Nodicaへようこそ").click()
  await expect(editor(page)).toBeVisible()
  await expect(button(page, "共有")).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1360)
})
