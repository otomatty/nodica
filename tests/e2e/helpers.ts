import { test as base, expect, type Page, type APIRequestContext } from "@playwright/test"
import {
  pageURL,
  type Session,
  type Workspace,
  type DocumentData,
  type Summary,
} from "../../shared/types"

export const test = base.extend<{ verifyErrors: void }>({
  verifyErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on("pageerror", (e) => errors.push(e.message))
      await use()
      expect.soft(errors).toEqual([])
    },
    { auto: true },
  ],
})
export { expect }
export const headers = { "x-nodica": "1" }
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
export const menu = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true })
export const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true })
export const editor = (page: Page) => page.locator(".paper .cm-content")
export const save = async (page: Page) => {
  await expect(page.locator(".save-area")).toContainText("保存済み")
}
export async function start(page: Page) {
  await page.goto("/")
  await expect(page.locator(".page-grid>.page-card")).toHaveCount(30)
  return (await (await page.request.get("/api/session")).json()) as Session
}
export async function init(request: APIRequestContext): Promise<Session> {
  const res = await request.post("/api/session", { headers })
  expect(res.status()).toBe(200)
  return res.json()
}
export async function projectData(request: APIRequestContext, slug: string): Promise<Workspace> {
  const res = await request.get("/api/projects/" + slug)
  expect(res.status()).toBe(200)
  return res.json()
}
export async function addPage(request: APIRequestContext, slug: string, text: string): Promise<Summary> {
  const response = await request.post("/api/projects/" + slug + "/pages", { headers, data: { text } })
  expect(response.status()).toBe(201)
  return ((await response.json()) as DocumentData).page
}
export async function create(page: Page, name: string, body: string) {
  await button(page, "新規ページ").click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText(name)
  await page.keyboard.press("Enter")
  if (body) await page.keyboard.insertText(body)
  await save(page)
  expect(decodeURIComponent(page.url())).toContain(name.replaceAll(" ", "_"))
}
export function pagePath(slug: string, name: string) {
  return pageURL(slug, name)
}
export async function projectMenu(page: Page, item: string) {
  await button(page, "プロジェクトを切り替え").click()
  await menu(page, item).click()
}
export async function pageMenu(page: Page, item: string) {
  await button(page, "ページメニュー").click()
  await menu(page, item).click()
}
