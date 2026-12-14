import { test, expect, type APIRequestContext } from "@playwright/test"
import { headers, init, addPage } from "../e2e/helpers"

test("新規作成の制限中もログイン、編集、別アカウントのプロジェクト作成ができる", async ({
  request,
  playwright,
  baseURL,
}) => {
  const second = await playwright.request.newContext({ baseURL })
  const third = await playwright.request.newContext({ baseURL })
  try {
    const first = await init(request)
    await init(second)
    const denied = await third.post("/api/session", { headers })
    expect(denied.status()).toBe(429)
    expect(denied.headers()["retry-after"]).toBe("60")
    expect(denied.headers()["set-cookie"]).toBeUndefined()
    expect((await init(request)).user.id).toBe(first.user.id)
    const { key } = await (await request.post("/api/session/key", { headers })).json()
    const login = await third.post("/api/session/login", { headers, data: { key } })
    expect((await login.json()).user.id).toBe(first.user.id)

    const create = (client: APIRequestContext, suffix: string) =>
      client.post("/api/projects", {
        headers,
        data: { name: "作成上限", slug: "limit-" + first.user.id + "-" + suffix },
      })
    expect((await create(request, "a")).status()).toBe(201)
    expect((await create(request, "b")).status()).toBe(201)
    expect((await create(third, "c")).status()).toBe(429)
    expect((await create(second, "c")).status()).toBe(201)
    await addPage(third, first.projects[0].slug, "作成制限中の編集\n保存できる")
  } finally {
    await second.dispose()
    await third.dispose()
  }
})
