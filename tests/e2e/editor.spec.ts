import {
  test,
  expect,
  button,
  link,
  editor,
  start,
  save,
  create,
  pageMenu,
  projectMenu,
  projectData,
  pagePath,
  addPage,
} from "./helpers"

test("ページ作成、書式・字下げ、空リンク、共有タグ、被リンク、再読み込み", async ({ page }) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  await create(page, "試験ノート", "思考のメモ [次の資料] [開発メモ] #調査")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Tab")
  await page.keyboard.insertText("サブ項目")
  await page.keyboard.press("Shift+Home")
  await page.keyboard.press("Control+b")
  await page.keyboard.press("Escape")
  await save(page)
  await expect(editor(page).locator("a.missing").first()).toHaveText("次の資料")
  await expect(editor(page).locator("a[data-page='開発メモ']")).toHaveClass("page-link")
  const raw = await (
    await page.request.get("/api/pages" + pagePath(slug, "試験ノート") + "/text")
  ).text()
  expect(raw).toContain("思考のメモ [次の資料] [開発メモ] #調査")
  expect(raw).toContain("サブ項目")
  expect(raw).toContain("[* ")
  await editor(page).getByText("次の資料", { exact: true }).click()
  await expect(editor(page)).toBeFocused()
  await expect(page.locator(".title-row")).toHaveText("次の資料")
  await page.keyboard.insertText("中身のメモ #調査")
  await save(page)
  await expect(page.locator(".related").getByRole("link", { name: "試験ノート" }).first()).toBeVisible()
  await page.reload()
  await expect(editor(page)).toContainText("中身のメモ")
  await page.locator(".related").getByRole("link", { name: "試験ノート" }).first().click()
  await expect(editor(page).locator("a[data-page='次の資料']")).not.toHaveClass(/missing/)
  const contents = await (
    await page.request.get("/api/pages/v2" + pagePath(slug, "試験ノート") + "/links2hop")
  ).json()
  expect(contents.relatedPages.some((g: { title: string }) => g.title === "調査")).toBeTruthy()
})

test("リッチ表示、画像の拡大、コード、表、数式、Mermaid、プレビュー", async ({ page }) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  await link(page, "Nodicaへようこそ").click()
  const media = editor(page).locator(".image-widget img")
  await expect(media).toBeVisible()
  expect((await media.boundingBox())!.width).toBeGreaterThan(200)
  await media.click()
  await expect(page.locator(".zoomed img")).toBeVisible()
  await page.keyboard.press("Escape")
  await editor(page).locator('a[data-page="記法のサンプル"]').hover()
  await expect(page.locator(".link-preview")).toContainText("記法のサンプル")
  await editor(page).locator('a[data-page="記法のサンプル"]').click()
  await expect(page.locator(".note-table")).toContainText("チームポータル")
  await expect(page.locator(".formula .katex")).toBeVisible()
  await expect(page.locator(".code-row").first()).toContainText("const hello")
  await expect(page.locator(".diagram img")).toBeVisible({ timeout: 15000 })
  await page.locator(".code-row").first().click()
  await expect(editor(page)).toContainText("code:example.js")
  await page.keyboard.press("Escape")
  await expect(page.locator(".code-row").first()).toBeVisible()
  await pageMenu(page, "プレゼンテーション")
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  const code = await page.request.get("/api/code" + pagePath(slug, "記法のサンプル") + "/example.js")
  expect(await code.text()).toContain("const hello")
})

test("リンク補完、アウトライン操作、undo/redo、更新履歴の差分と復元", async ({ page }) => {
  await start(page)
  await create(page, "編集検証", "alpha")
  await page.keyboard.press("Enter")
  await page.keyboard.type("[")
  await page.keyboard.insertText("デザインガ")
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("デザインガイド")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await page.keyboard.insertText("beta")
  await page.keyboard.press("Control+ArrowUp")
  await page.keyboard.press("Escape")
  await save(page)
  await expect(editor(page).locator(".cm-line").nth(2)).toHaveText("beta")
  await expect(editor(page).locator('a[data-page="デザインガイド"]')).toBeVisible()
  await page.reload()
  await expect(editor(page)).toBeVisible()
  await page.keyboard.press("Control+e")
  await page.keyboard.insertText("gamma")
  await save(page)
  await page.keyboard.press("Control+z")
  await expect(editor(page)).not.toContainText("gamma")
  await page.keyboard.press("Control+Shift+z")
  await expect(editor(page)).toContainText("gamma")
  await save(page)
  await button(page, "変更履歴").click()
  await expect(page.locator(".history-view")).toContainText("gamma")
  await page.locator(".history-nav button").nth(1).click()
  await expect(page.locator(".history-view")).toContainText("alpha")
  await button(page, "この版に戻す").click()
  await button(page, "復元する").click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(editor(page)).not.toContainText("gamma")
  await expect(editor(page)).toContainText("alpha")
})

test("リンク候補の表示前と絞り込み直後でも Tab と Enter で補完できる", async ({ page }) => {
  await page.clock.install()
  const {
    projects: [{ slug }],
  } = await start(page)
  await create(page, "候補を素早く選択", "開始")
  await page.keyboard.press("Enter")
  // Keep the initial completion timer pending through the first two keys.
  await page.clock.pauseAt(new Date(Date.now() + 3000))
  try {
    await page.keyboard.type("[")
    await page.keyboard.insertText("デザインガ")
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    await page.keyboard.press("Enter")
    // Open the complete list, then refine it and accept within the same tick.
    await page.keyboard.type("[")
    await page.clock.runFor(120)
    await page.keyboard.insertText("チームポータ")
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Enter")
    // Keep a key selection made before the menu appears when it opens.
    await page.keyboard.press("Enter")
    await page.keyboard.type("[")
    await page.keyboard.insertText("読書リス")
    await page.keyboard.press("Tab")
    await page.clock.runFor(120)
    await page.keyboard.press("Enter")
  } finally {
    await page.clock.resume()
  }
  await page.keyboard.press("Escape")
  await save(page)
  const text = await page.request.get("/api/pages" + pagePath(slug, "候補を素早く選択") + "/text")
  expect(await text.text()).toBe(
    "候補を素早く選択\n開始\n[デザインガイド]\n[チームポータル]\n[読書リスト]",
  )
})

test("リンクを保つ改名と一括更新、同名ページの別URL、削除と復元", async ({ page }) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  await addPage(page.request, slug, "元の名前\n中身")
  await addPage(page.request, slug, "参照元\n[元の名前] と #元の名前")
  await page.goto(pagePath(slug, "元の名前"))
  await editor(page).locator(".title-row").click()
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await page.keyboard.insertText("新しい名前")
  await save(page)
  await button(page, "リンクを更新").click()
  await expect(page.locator(".toast")).toContainText("1件")
  const body = await (await page.request.get("/api/pages" + pagePath(slug, "参照元") + "/text")).text()
  expect(body).toContain("[新しい名前] と #新しい名前")
  await page.goto(pagePath(slug, "元の名前"))
  await expect(editor(page).locator(".title-row")).toHaveText("新しい名前")
  await expect(page).toHaveURL(new RegExp(encodeURIComponent("新しい名前")))
  const copy = await addPage(page.request, slug, "新しい名前\n別の内容")
  expect(copy.path).toBe("新しい名前 2")
  await pageMenu(page, "ページを削除")
  await button(page, "削除する").click()
  await expect(page.locator(".page-grid")).toBeVisible()
  await projectMenu(page, "最近削除したページ")
  await button(page, "復元").click()
  await expect(editor(page)).toContainText("中身")
  expect((await projectData(page.request, slug)).pages.length).toBe(33)
})

test("添付ファイル、手描き、リンク共有、プレーンテキストの保存", async ({ page }) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  await create(page, "画像のテスト", "写真を添付")
  await page.locator("input[type=file]").setInputFiles("public/covers/coffee.jpg")
  await expect(editor(page).locator(".image-widget img")).toBeVisible()
  await save(page)
  await button(page, "お絵描き").click()
  const box = (await page.locator("canvas").boundingBox())!
  await page.mouse.move(box.x + 50, box.y + 90)
  await page.mouse.down()
  await page.mouse.move(box.x + 150, box.y + 150, { steps: 7 })
  await page.mouse.up()
  await button(page, "ページに追加").click()
  await expect(editor(page).locator(".image-widget img")).toHaveCount(2)
  await save(page)
  const image = (await projectData(page.request, slug)).pages.find(
    (p) => p.title === "画像のテスト",
  )!.image
  expect(image).toMatch(/\.jpg$/)
  await button(page, "共有").click()
  await expect(page.getByLabel("共有リンク")).toHaveValue(page.url())
  await button(page, "閉じる").click()
  const download = page.waitForEvent("download")
  await pageMenu(page, "テキストを保存")
  expect((await download).suggestedFilename()).toBe("画像のテスト.txt")
})

test("Tab 区切りの表とファイル名付きの添付リンク", async ({ page }) => {
  await start(page)
  await create(page, "表と添付リンク", "table:対応")
  await page.keyboard.press("Enter")
  await page.keyboard.insertText("項目")
  await page.keyboard.press("Tab")
  await page.keyboard.insertText("状態")
  await page.keyboard.press("Enter")
  await page.keyboard.insertText("確認")
  await page.keyboard.press("Tab")
  await page.keyboard.insertText("済み")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(editor(page).locator(".note-table td")).toHaveCount(2)
  await expect(editor(page).locator(".note-table th").last()).toHaveText("状態")
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "資料 01.txt", mimeType: "text/plain", buffer: Buffer.from("添付の本文") })
  const file = editor(page).getByRole("link", { name: "資料 01.txt" })
  await expect(file).toHaveAttribute("href", /\.bin$/)
  await save(page)
  await expect(page.locator(".related")).not.toContainText("資料 01.txt")
})

test("日本語の変換中に表記を切り替え、確定後もリンクと本文を維持する", async ({ page }) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  const cdp = await page.context().newCDPSession(page)
  const typeJapanese = async (reading: string, conversion: string) => {
    for (const s of [reading, conversion]) {
      await cdp.send("Input.imeSetComposition", {
        text: s,
        selectionStart: s.length,
        selectionEnd: s.length,
      })
    }
    await cdp.send("Input.insertText", { text: conversion })
  }
  await button(page, "新規ページ").click()
  await expect(editor(page)).toBeFocused()
  await typeJapanese("にほんごのへんしゅう", "日本語の編集")
  await page.keyboard.press("Enter")
  await typeJapanese("さぎょう", "作業")
  await page.keyboard.type("[")
  await typeJapanese("かいはつ", "開発")
  await typeJapanese("めも", "メモ")
  await page.keyboard.type("]")
  await typeJapanese("のつづき", "の続き")
  // Wait for compositionend and the save acknowledgement before sending a
  // separate shortcut. IMEs can consume the key that commits a candidate.
  await expect(editor(page).locator(".editing-row")).toContainText("作業[開発メモ]の続き")
  await save(page)
  await page.keyboard.press("Escape")
  await expect(editor(page).locator('a[data-page="開発メモ"]')).toBeVisible()
  await save(page)
  await page.reload()
  await expect(editor(page).locator(".title-row")).toHaveText("日本語の編集")
  const raw = await (
    await page.request.get("/api/pages" + pagePath(slug, "日本語の編集") + "/text")
  ).text()
  expect(raw.trimEnd()).toEqual("日本語の編集\n作業[開発メモ]の続き")
  await cdp.detach()
})

test("2 hop 検索で末尾にある語も見つけ、結果だけを重複なく出力する", async ({ page }) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  const from = "検索の出発点"
  await addPage(page.request, slug, from + "\n[直接リンク] #離島 #地誌")
  await addPage(page.request, slug, "直接リンク\n見出し")
  await addPage(
    page.request,
    slug,
    "長い資料\n#離島 #地誌\n日付\n概要\n１\n２\n３\n４\n末尾の集落について",
  )
  await addPage(page.request, slug, "対象外\n#離島")
  await addPage(page.request, slug, "他の文書\n末尾の集落について")
  await page.goto(pagePath(slug, from))
  await expect(editor(page)).toBeVisible()
  const related = page.locator(".related")
  await expect(related).toContainText("対象外")
  await related.getByRole("textbox").fill("末尾 集落")
  await expect(related.getByRole("status")).toHaveText("1 件の関連ページ")
  await expect(related).toContainText("長い資料")
  await expect(related).not.toContainText("対象外")
  const waiting = page.waitForEvent("download")
  await button(page, "このページと検索結果を出力").click()
  const download = await waiting
  expect(download.suggestedFilename()).toBe(from + "-filtered.txt")
  const { readFile } = await import("node:fs/promises")
  const text = await readFile(await download.path(), "utf8")
  expect(text).toContain("# " + from)
  expect(text.match(/# 長い資料/g)).toHaveLength(1)
  expect(text).not.toContain("他の文書")
  expect(text).not.toContain("対象外")
  expect(text).not.toContain("# 直接リンク")
})

test("複製先が公開プロジェクトの場合は確認後にだけ複製できる", async ({ page }) => {
  const { headers, init } = await import("./helpers")
  const s = await init(page.request)
  const target = "open-" + s.user.id
  await page.request.post("/api/projects", { headers, data: { slug: target, name: "公開ノート" } })
  await page.request.patch("/api/projects/" + target + "/settings", {
    headers,
    data: { visibility: "public" },
  })
  await page.goto(pagePath(s.projects[0].slug, "チームポータル"))
  await expect(editor(page)).toBeVisible()
  await pageMenu(page, "別のプロジェクトに複製")
  await expect(page.getByRole("dialog")).toContainText("複製先は公開中")
  const submit = button(page, "複製して開く")
  await expect(submit).toBeDisabled()
  await page.getByLabel("複製する内容を公開してよいことを確認しました").check()
  await submit.click()
  await expect(page).toHaveURL(new RegExp("/" + target + "/"))
  await expect(editor(page).locator(".title-row")).toHaveText("チームポータル")
})

test("個人のアイコンと文字設定、Emacs キーバインドを再読み込み後にも使える", async ({ page }) => {
  const { menu } = await import("./helpers")
  const {
    projects: [{ slug }],
  } = await start(page)
  await create(page, "個人設定テスト", "[開発メモ]")
  await button(page, "ユーザーメニュー").click()
  await menu(page, "エディター設定").click()
  await page.getByLabel(/自分のページ名/).fill("湖畔の旅の記録")
  await page.getByLabel("文字サイズ").selectOption("18")
  await page.getByLabel("Emacs キーバインドを使う").check()
  await page.locator(".preferences-css summary").click()
  await page.getByRole("textbox", { name: "ユーザー CSS" }).fill(".page-link { color: #067c63; }")
  await button(page, "保存する").click()
  await page.reload()
  await expect(editor(page).locator(".page-link")).toHaveCSS("color", "rgb(6, 124, 99)")
  await expect(editor(page)).toHaveCSS("font-size", "18px")
  await page.keyboard.press("Control+e")
  await page.keyboard.press("Enter")
  await page.keyboard.insertText("abcdef")
  await page.keyboard.press("Control+a")
  await page.keyboard.press("Control+f")
  await page.keyboard.press("Control+k")
  await expect(editor(page).locator(".editing-row")).toHaveText("a")
  await page.keyboard.press("Control+y")
  await page.keyboard.press("Control+i")
  await page.keyboard.press("Control+i")
  await save(page)
  const raw = await (
    await page.request.get("/api/pages" + pagePath(slug, "個人設定テスト") + "/text")
  ).text()
  expect(raw).toContain("abcdef[湖畔の旅の記録.icon*2]")
  await page.keyboard.press("Escape")
  await expect(editor(page).locator(".page-icon img")).toHaveCount(2)
  await button(page, "ユーザーメニュー").click()
  await menu(page, "自分のページ").click()
  await expect(editor(page).locator(".title-row")).toHaveText("湖畔の旅の記録")
})
