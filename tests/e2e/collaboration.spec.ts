import {
  test,
  expect,
  editor,
  button,
  link,
  projectMenu,
  headers,
  save,
  create,
  start,
  menu,
  init,
  pagePath,
  addPage,
} from "./helpers"
import type { Page } from "@playwright/test"

async function renameUser(page: Page, name: string) {
  await button(page, "ユーザーメニュー").click()
  await menu(page, "プロフィール設定").click()
  await page.getByLabel("表示名").fill(name)
  await button(page, "アイコン 4").click()
  await button(page, "保存する").click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
}
test("異なるアカウントでの同時編集、プレゼンス、ローカルの取り消し、再接続", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(85000)
  const {
    projects: [{ slug }],
  } = await start(page)
  await create(page, "共同編集ノート", "最初の行")
  await projectMenu(page, "メンバーを招待")
  const invite = page.getByRole("textbox", { name: "招待リンク" })
  await expect(invite).toHaveValue(/invitations\//)
  const url = await invite.inputValue()
  await button(page, "閉じる").click()
  const partner = await browser.newContext({ baseURL, locale: "ja-JP" })
  const peer = await partner.newPage()
  const exceptions: string[] = []
  peer.on("pageerror", (e) => exceptions.push(e.message))
  await start(peer)
  await renameUser(peer, "佐藤")
  await peer.goto(url)
  await button(peer, "プロジェクトに参加").click()
  await link(peer, "共同編集ノート").click()
  await expect(editor(peer)).toContainText("最初の行")
  await expect(page.locator(".visitors img")).toHaveAttribute("alt", "佐藤")
  await expect(peer.locator(".visitors img")).toHaveCount(1)
  await Promise.all([page.keyboard.press("Control+e"), peer.keyboard.press("Control+e")])
  await expect(editor(peer)).toBeFocused()
  await Promise.all([page.keyboard.insertText("同時-A"), peer.keyboard.insertText("同時-B")])
  for (const p of [page, peer]) {
    await save(p)
    await expect(editor(p)).toContainText("同時-A")
    await expect(editor(p)).toContainText("同時-B")
  }
  await expect(page.locator(".collab-caret").first()).toBeAttached()
  await page.keyboard.press("Control+z")
  await save(page)
  await expect(editor(peer)).not.toContainText("同時-A")
  await expect(editor(peer)).toContainText("同時-B")
  await partner.setOffline(true)
  await peer.keyboard.press("Control+e")
  await peer.keyboard.insertText("オフラインの追記")
  await expect(peer.locator(".save-area")).toContainText("再試行")
  expect(
    await peer.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("nodica:draft:"))),
  ).toBeTruthy()
  await page.keyboard.press("Control+e")
  await page.keyboard.insertText("オンラインの追記")
  await save(page)
  await partner.setOffline(false)
  await expect(editor(page)).toContainText("オフラインの追記", { timeout: 20000 })
  await expect(editor(peer)).toContainText("オンラインの追記", { timeout: 20000 })
  await save(peer)
  const raw = await (
    await page.request.get("/api/pages" + pagePath(slug, "共同編集ノート") + "/text")
  ).text()
  expect(raw).toContain("同時-B")
  expect(raw).not.toContain("同時-A")
  expect(raw.match(/オフラインの追記/g)).toHaveLength(1)
  expect(raw.match(/オンラインの追記/g)).toHaveLength(1)
  await Promise.all([page.reload(), peer.reload()])
  await expect(editor(page)).toContainText("オンラインの追記")
  await expect(editor(peer)).toContainText("オフラインの追記")
  expect(await editor(page).innerText()).toEqual(await editor(peer).innerText())
  expect(exceptions).toEqual([])
  await partner.close()
})

test("閲覧者には編集UIがなく、公開を取り消すと閲覧を終了する", async ({ page, browser, baseURL }) => {
  const {
    projects: [{ slug }],
  } = await init(page.request)
  const api = "/api/projects/" + slug
  await addPage(page.request, slug, "公開ノート\n公開中のテスト")
  await page.request.patch(api + "/settings", { headers, data: { visibility: "public" } })
  const other = await browser.newContext({ baseURL, locale: "ja-JP" })
  const viewer = await other.newPage()
  await viewer.goto(pagePath(slug, "公開ノート"))
  await expect(editor(viewer)).toHaveAttribute("contenteditable", "false")
  await expect(button(viewer, "新規ページ")).toHaveCount(0)
  await expect(button(viewer, "変更履歴")).toHaveCount(0)
  await expect(viewer.locator(".save-area")).toContainText("閲覧のみ")
  await page.request.patch(api + "/settings", { headers, data: { visibility: "private" } })
  await expect(viewer.locator(".empty")).toContainText("非公開", { timeout: 18000 })
  await expect(editor(viewer)).toHaveCount(0)
  await other.close()
})

test("同じ端末の2つのタブをオフラインで閉じても、再訪時に両方の編集を復元する", async ({
  page,
  context,
}) => {
  const {
    projects: [{ slug }],
  } = await start(page)
  const title = "オフラインのメモ"
  await addPage(page.request, slug, title + "\n最初の一行")
  const path = pagePath(slug, title)
  const second = await context.newPage()
  await Promise.all([page.goto(path), second.goto(path)])
  for (const p of [page, second]) await expect(editor(p)).toContainText("最初の一行")
  await context.setOffline(true)
  for (const [p, word] of [
    [page, "下書きＡ"],
    [second, "下書きＢ"],
  ] as const) {
    await p.bringToFront()
    await p.keyboard.press("Control+e")
    await p.keyboard.insertText(word)
    await expect(p.locator(".save-area")).toContainText("再試行")
  }
  const drafts = () => Object.keys(localStorage).filter((k) => k.startsWith("nodica:draft:"))
  expect(await second.evaluate(drafts)).toHaveLength(2)
  const home = await context.newPage()
  await Promise.all([page.close(), second.close()])
  await context.setOffline(false)
  // Simulate an upgrade with one unsent draft written by an older tab.
  await home.goto("/mark.svg")
  await home.evaluate(() => {
    const name = Object.keys(localStorage).find((k) => k.startsWith("nodica:draft:"))!
    localStorage.setItem(name.replace(/^nodica:/, "cs:"), localStorage.getItem(name)!)
    localStorage.removeItem(name)
  })
  expect(await home.evaluate(drafts)).toHaveLength(1)
  await home.goto("/" + slug)
  await home.locator(".unsent").getByRole("link", { name: title }).click()
  await expect(editor(home)).toContainText("下書きＡ")
  await expect(editor(home)).toContainText("下書きＢ")
  await save(home)
  await expect.poll(() => home.evaluate(drafts)).toHaveLength(0)
  expect(
    await home.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("cs:draft:"))),
  ).toBe(false)
  const text = await (await home.request.get("/api/pages" + path + "/text")).text()
  expect(text.match(/下書きＡ/g)).toHaveLength(1)
  expect(text.match(/下書きＢ/g)).toHaveLength(1)
  await home.reload()
  await expect(editor(home)).toContainText("下書きＡ")
  await expect(editor(home)).toContainText("下書きＢ")
})
