import * as Y from "yjs"
import { readFile } from "node:fs/promises"
import { test, expect, headers, init, projectData, pagePath, addPage } from "./helpers"
import {
  fromBase64,
  toBase64,
  type DocumentData,
  type ProjectRef,
  type Session,
} from "../../shared/types"

test("非公開プロジェクト、招待の再発行、閲覧権限、ロック、公開範囲をサーバーで強制する", async ({
  request,
  playwright,
  baseURL,
}) => {
  const {
    projects: [{ slug }],
  } = await init(request)
  const api = "/api/projects/" + slug
  const {
    pages: [p],
  } = await projectData(request, slug)
  const other = await playwright.request.newContext({ baseURL })
  const guest = await playwright.request.newContext({ baseURL })
  const user = (await init(other)).user
  expect((await guest.get(api)).status()).toBe(401)
  expect((await other.get(api)).status()).toBe(403)
  expect((await other.get("/api/pages/" + slug)).status()).toBe(403)
  expect((await other.get(api + "/pages/" + p.id)).status()).toBe(403)
  const invite = async (reset = false, role = "viewer") =>
    (await (await request.post(api + "/invite", { headers, data: { role, reset } })).json()).token
  const old = await invite(),
    token = await invite(true)
  expect(old).not.toEqual(token)
  expect((await other.post(api + "/join", { headers, data: { token: old } })).status()).toBe(403)
  expect((await other.post(api + "/join", { headers, data: { token } })).status()).toBe(200)
  expect((await projectData(other, slug)).role).toBe("viewer")
  expect((await other.post(api + "/pages", { headers, data: { text: "viewer" } })).status()).toBe(403)
  expect((await other.delete(api + "/pages/" + p.id, { headers })).status()).toBe(403)
  expect((await other.get(api + "/export")).status()).toBe(403)
  expect((await other.patch(api + "/settings", { headers, data: { name: "unwanted" } })).status()).toBe(
    403,
  )
  const change = async (role: string) =>
    request.patch(api + "/members", { headers, data: { id: user.id, role } })
  expect((await change("editor")).status()).toBe(200)
  await addPage(other, slug, "共同作成\n検証")
  expect((await other.post(api + "/invite", { headers, data: { role: "editor" } })).status()).toBe(403)
  expect(
    (await request.post(api + "/pages/" + p.id + "/lock", { headers, data: { value: true } })).status(),
  ).toBe(200)
  expect((await other.delete(api + "/pages/" + p.id, { headers })).status()).toBe(403)
  expect((await other.get(api + "/audit")).status()).toBe(403)
  expect((await change("remove")).status()).toBe(200)
  expect((await other.post(api + "/join", { headers, data: { token } })).status()).toBe(403)
  const audit = await (await request.get(api + "/audit")).json()
  expect(audit.map((a: { action: string }) => a.action)).toEqual(
    expect.arrayContaining(["invite", "join", "permission", "remove", "lock"]),
  )
  expect(JSON.stringify(audit)).not.toContain(token)
  expect((await other.get(api)).status()).toBe(403)
  expect(
    (await request.patch(api + "/settings", { headers, data: { visibility: "public" } })).status(),
  ).toBe(200)
  expect((await projectData(guest, slug)).role).toBe("guest")
  expect((await guest.get("/api/pages/" + slug)).status()).toBe(200)
  expect((await guest.get(api + "/pages/" + p.id + "/history")).status()).toBe(403)
  expect((await other.post(api + "/pages", { headers, data: { text: "書き込み不可" } })).status()).toBe(
    403,
  )
  expect(
    (await request.patch(api + "/settings", { headers, data: { visibility: "private" } })).status(),
  ).toBe(200)
  expect((await guest.get("/api/pages/" + slug)).status()).toBe(401)
  await other.dispose()
  await guest.dispose()
})

test("ファイルのバイト範囲、シグネチャ、ダウンロード時の権限", async ({
  request,
  playwright,
  baseURL,
}) => {
  const {
    projects: [{ slug }],
  } = await init(request)
  const api = "/api/projects/" + slug
  const input = await readFile("public/covers/lake.jpg")
  const blob = Buffer.concat([input, input, input])
  const post = await request.post(api + "/files?name=photo.jpg", { headers, data: blob })
  expect(post.status()).toBe(201)
  const file = await post.json()
  const full = await request.get(file.url)
  expect(full.headers()["content-type"]).toBe("image/jpeg")
  expect(Buffer.compare(await full.body(), blob)).toEqual(0)
  const range = await request.get(file.url, { headers: { range: "bytes=250000-280000" } })
  expect(range.status()).toBe(206)
  expect(Buffer.compare(await range.body(), blob.subarray(250000, 280001))).toBe(0)
  const suffix = await request.get(file.url, { headers: { range: "bytes=-100" } })
  expect(suffix.status()).toBe(206)
  expect(Buffer.compare(await suffix.body(), blob.subarray(-100))).toBe(0)
  const invalid = await request.get(file.url, { headers: { range: "bytes=" + blob.length + "-" } })
  expect(invalid.status()).toBe(416)
  expect(invalid.headers()["content-range"]).toBe("bytes */" + blob.length)
  const guest = await playwright.request.newContext({ baseURL })
  expect((await guest.get(file.url)).status()).toBe(401)
  await guest.dispose()
  const plain = await (
    await request.post(api + "/files?name=memo.txt", { headers, data: Buffer.from("メモ") })
  ).json()
  const attachment = await request.get(plain.url)
  expect(attachment.headers()["content-disposition"]).toContain("attachment")
  expect(attachment.headers()["x-content-type-options"]).toBe("nosniff")
  expect(await attachment.text()).toBe("メモ")
})

test("サインインキーとセッションの切り替え、CSRF対策", async ({ request, playwright, baseURL }) => {
  const first = await init(request)
  const state = await request.storageState()
  expect(state.cookies.map((cookie) => cookie.name)).toEqual(["nodica_device"])
  const unrelated = await playwright.request.newContext({
    baseURL,
    storageState: {
      ...state,
      cookies: state.cookies.map((cookie) => ({ ...cookie, name: "another_device" })),
    },
  })
  expect((await unrelated.get("/api/session")).status()).toBe(401)
  await unrelated.dispose()
  const res = await request.post("/api/session/key", { headers })
  const { key } = await res.json()
  expect(key).toMatch(/^nodica_[a-f0-9]{64}$/)
  const other = await playwright.request.newContext({ baseURL })
  const invalidKey = await other.post("/api/session/login", {
    headers,
    data: { key: key.replace(/^nodica_/, "another_") },
  })
  expect(invalidKey.status()).toBe(400)
  const login = await other.post("/api/session/login", { headers, data: { key } })
  expect(((await login.json()) as Session).user.id).toBe(first.user.id)
  expect(login.headers()["set-cookie"]).toContain("nodica_device=")
  expect(login.headers()["set-cookie"]).toContain("HttpOnly")
  expect((await other.get("/api/projects/" + first.projects[0].slug)).ok()).toBeTruthy()
  expect((await request.post("/api/session/key")).status()).toBe(403)
  expect(
    (
      await request.post("/api/session/key", { headers: { ...headers, origin: "https://example.org" } })
    ).status(),
  ).toBe(403)
  expect(
    (await request.post("/api/session/key", { headers: { ...headers, origin: "null" } })).status(),
  ).toBe(403)
  await request.post("/api/session/key", { headers })
  expect((await other.post("/api/session/login", { headers, data: { key } })).status()).toBe(401)
  expect((await other.delete("/api/session", { headers })).status()).toBe(200)
  expect((await other.get("/api/session")).status()).toBe(401)
  await other.dispose()
})

test("NodicaのJSON入出力、検索、テキスト・コード・ページAPI、RSS", async ({ request }) => {
  const s = await init(request)
  const ref: ProjectRef = { slug: "spec-" + s.user.id, name: "読み書き & 検索" }
  const made = await request.post("/api/projects", { headers, data: ref })
  expect(made.status()).toBe(201)
  const api = "/api/projects/" + ref.slug
  const pages = [
    { title: "開発", lines: ["開発", "[メモ A] と [メモ B]", "code:hello.js", " console.log(42)"] },
    { title: "メモ A", lines: ["メモ A", "表記ゆれ [開発] ＡＢＣ"] },
    { title: "メモ B", lines: ["メモ B", "[開発] その他"] },
  ]
  const load = async (overwrite = false) =>
    request.post(api + "/import", { headers, data: { pages, overwrite } })
  expect(await (await load()).json()).toEqual({ added: 3, skipped: 0, replaced: 0 })
  expect(await (await load()).json()).toEqual({ added: 0, skipped: 3, replaced: 0 })
  pages[2].lines[1] = "[開発] その後"
  expect(await (await load(true)).json()).toEqual({ added: 0, skipped: 0, replaced: 3 })
  const query = await request.get(api + "/search", { params: { q: "abc 表記" } })
  expect(await query.json()).toHaveLength(1)
  const root = "/api/pages/" + ref.slug
  const list = await (await request.get(root + "?limit=1&skip=1")).json()
  expect(list.count).toBe(3)
  expect(list.pages).toHaveLength(1)
  const p = await (await request.get("/api/pages/v2" + pagePath(ref.slug, "開発"))).json()
  expect(p.lines).toHaveLength(4)
  expect(p.links).toEqual(["メモ A", "メモ B"])
  expect(p.relatedPages.links1hop).toHaveLength(2)
  const text = await request.get("/api/pages" + pagePath(ref.slug, "メモ B") + "/text")
  expect(await text.text()).toBe("メモ B\n[開発] その後")
  const code = await request.get("/api/code" + pagePath(ref.slug, "開発") + "/hello.js")
  expect(await code.text()).toBe("console.log(42)")
  const feed = await request.get("/api/feed/" + ref.slug)
  expect(await feed.text()).toContain("読み書き &amp; 検索")
  const exp = await (await request.get(api + "/export")).json()
  expect(exp.pages).toHaveLength(3)
  for (const page of pages) expect(exp.pages).toContainEqual(expect.objectContaining(page))
  const bad = await request.post(api + "/import", {
    headers,
    data: {
      pages: [
        { title: "追加しない", lines: ["追加しない"] },
        { title: "大きすぎるページ", lines: ["大きすぎるページ", "a".repeat(200000)] },
      ],
    },
  })
  expect(bad.status()).toBe(413)
  expect((await projectData(request, ref.slug)).pages).toHaveLength(3)
})

test("同名ページの欠番、長いタイトル、空白、ピンの順序を移行後も保つ", async ({ request }) => {
  const s = await init(request)
  const slug = "import-" + s.user.id
  const api = "/api/projects/" + slug
  expect(
    (await request.post("/api/projects", { headers, data: { slug, name: "移行先" } })).ok(),
  ).toBeTruthy()
  const long = "旅".repeat(179)
  const pages = [
    { title: "会議", path: "会議 3", lines: ["会議", "第3回"], pin: 1700000000300, updated: 1700000000 },
    { title: "会議", lines: ["会議", "[会議 3]"], pin: 1700000000200, updated: 1700000010 },
    { title: long, lines: [long + "🌸の続き", "長いタイトル"] },
    { title: "余白", lines: ["　余白 ", "本文"] },
  ]
  const load = () => request.post(api + "/import", { headers, data: { pages } })
  expect(await (await load()).json()).toEqual({ added: 4, skipped: 0, replaced: 0 })
  expect(await (await load()).json()).toEqual({ added: 0, skipped: 4, replaced: 0 })
  const list = await (await request.get("/api/pages/" + slug)).json()
  expect(list.pages.slice(0, 2).map((p: { path: string }) => p.path)).toEqual(["会議 3", "会議"])
  const third = await (await request.get("/api/pages/v2" + pagePath(slug, "会議 3"))).json()
  expect(third).toMatchObject({ title: "会議", path: "会議 3", linked: 1 })
  const exp = await (await request.get(api + "/export")).json()
  expect(exp.pages).toHaveLength(pages.length)
  for (const page of pages) expect(exp.pages).toContainEqual(expect.objectContaining(page))
  const page = api + "/pages/" + third.id
  expect((await request.delete(page, { headers })).ok()).toBeTruthy()
  expect(await (await request.post(page + "/restore", { headers })).json()).toMatchObject({
    id: third.id,
    path: "会議 3",
  })
  const unrelated = { title: "別のページ", path: "会議 3", lines: ["別のページ"] }
  const res = await request.post(api + "/import", {
    headers,
    data: { pages: [unrelated], overwrite: true },
  })
  expect(await res.json()).toEqual({ added: 1, skipped: 0, replaced: 0 })
  const text = await request.get("/api/pages" + pagePath(slug, "会議 3") + "/text")
  expect(await text.text()).toBe("会議\n第3回")
})

test("同一バージョンを起点にした編集の順序逆転と重複送信で内容が消えない", async ({ request }) => {
  const {
    projects: [{ slug }],
  } = await init(request)
  const p = await addPage(request, slug, "共同メモ\n前半 / 後半")
  const path = "/api/projects/" + slug + "/pages/" + p.id
  const data = (await (await request.get(path)).json()) as DocumentData
  function edit(phrase: string, offset: number) {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, fromBase64(data.update))
    const original = Y.encodeStateVector(doc)
    doc.getText("content").insert(offset, phrase)
    return {
      update: toBase64(Y.encodeStateAsUpdate(doc, original)),
      vector: toBase64(Y.encodeStateVector(doc)),
    }
  }
  const a = edit("A", 5),
    b = edit("B", 11)
  for (const body of [b, a, b])
    expect((await request.put(path, { headers, data: body })).status()).toBe(200)
  const final = (await (await request.get(path)).json()) as DocumentData
  const version = new Y.Doc()
  Y.applyUpdate(version, fromBase64(final.update))
  const out = version.getText("content").toString()
  expect(out.match(/A/g)).toHaveLength(1)
  expect(out.match(/B/g)).toHaveLength(1)
  expect(final.page.version).toBe(3)
  expect(final.stamps.map((s) => s.id)).toEqual(data.stamps.map((s) => s.id))
})

test("読み取り専用トークンの発行・制限・失効と任意のGoogle連携", async ({
  request,
  playwright,
  baseURL,
}) => {
  const session = await init(request)
  const slug = session.projects[0].slug
  const token = await request.post("/api/session/tokens", { headers, data: { name: "検証用", days: 7 } })
  expect(token.status()).toBe(201)
  const { key } = await token.json()
  expect(key).toMatch(/^nodica_read_[a-f0-9]{64}$/)
  const unknown = { Authorization: "Bearer " + key.replace(/^nodica_/, "another_") }
  // A signed-in browser must not turn an invalid bearer token into an authenticated request.
  expect((await request.get("/api/pages/" + slug, { headers: unknown })).status()).toBe(401)
  expect(
    (await request.post("/api/session/key", { headers: { ...headers, ...unknown } })).status(),
  ).toBe(401)
  const client = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: "Bearer " + key },
  })
  const info = await (await request.get("/api/session/tokens")).json()
  expect(info[0].name).toBe("検証用")
  expect(JSON.stringify(info)).not.toContain(key)
  expect((await client.get("/api/pages/" + slug)).status()).toBe(200)
  expect((await client.get("/api/session")).status()).toBe(403)
  expect(
    (
      await client.post("/api/projects/" + slug + "/pages", { headers, data: { text: "保存禁止" } })
    ).status(),
  ).toBe(403)
  expect((await request.delete("/api/session/tokens/" + info[0].id, { headers })).status()).toBe(200)
  expect((await client.get("/api/pages/" + slug)).status()).toBe(401)
  await client.dispose()
  const google = await request.post("/api/session/google", { headers, data: { path: "/" } })
  if (session.google) {
    expect(new URL((await google.json()).url).host).toBe("accounts.google.com")
    const invalid = await request.get("/api/session/google/callback?code=unused&state=invalid", {
      maxRedirects: 0,
    })
    expect(invalid.status()).toBe(303)
    expect(invalid.headers()["location"]).toBe("/?login=failed")
  } else expect(google.status()).toBe(404)
})

test("プロジェクト間複製で権限と公開範囲を検査し、添付ファイルを独立して保存する", async ({
  request,
  playwright,
  baseURL,
}) => {
  const s = await init(request)
  const source = s.projects[0].slug
  const target = "copy-" + s.user.id
  const api = "/api/projects/" + target
  const other = await playwright.request.newContext({ baseURL })
  await init(other)
  const blob = await readFile("public/covers/lake.jpg")
  const file = await (
    await request.post("/api/projects/" + source + "/files?name=" + encodeURIComponent("湖の写真.jpg"), {
      headers,
      data: blob,
    })
  ).json()
  const note = await addPage(
    request,
    source,
    "複製ノート\n[" + file.url + "]\n[[" + file.url + "]]\ncode:txt\n [" + file.url + "]",
  )
  expect(
    (await other.post("/api/projects", { headers, data: { slug: target, name: "別の場所" } })).status(),
  ).toBe(201)
  const data = { source, pageId: note.id, version: note.version, visibility: "private" }
  const duplicate = api + "/duplicate"
  expect((await request.post(duplicate, { headers, data })).status()).toBe(403)
  expect((await other.post(duplicate, { headers, data })).status()).toBe(403)
  const { token } = await (
    await other.post(api + "/invite", { headers, data: { role: "editor" } })
  ).json()
  expect((await request.post(api + "/join", { headers, data: { token } })).status()).toBe(200)
  expect(
    (await request.post(duplicate, { headers, data: { ...data, version: note.version + 1 } })).status(),
  ).toBe(409)
  expect(
    (await request.post(duplicate, { headers, data: { ...data, visibility: "public" } })).status(),
  ).toBe(409)
  const res = await request.post(duplicate, { headers, data })
  expect(res.status()).toBe(201)
  const copy = await res.json()
  expect(copy.image).toContain("/api/files/" + target + "/")
  expect(copy.image).not.toBe(file.url)
  const image = await other.get(copy.image)
  expect(image.status()).toBe(200)
  expect(Buffer.compare(await image.body(), blob)).toBe(0)
  expect(decodeURIComponent(image.headers()["content-disposition"])).toContain("湖の写真.jpg")
  expect((await other.get(file.url)).status()).toBe(403)
  const body = await (await other.get("/api/pages" + pagePath(target, note.title) + "/text")).text()
  expect(body).toBe(
    "複製ノート\n[" + copy.image + "]\n[[" + copy.image + "]]\ncode:txt\n [" + file.url + "]",
  )
  expect((await projectData(other, target)).pages).toHaveLength(1)
  await other.dispose()
})

test("ZIP の整合性検査と添付ファイルの復元はページ登録前に完了する", async ({ request }) => {
  const { zipSync } = await import("fflate")
  const { hashBytes, archiveFormat } = await import("../../shared/archive")
  const s = await init(request)
  const target = "zip-" + s.user.id
  expect(
    (await request.post("/api/projects", { headers, data: { slug: target, name: "テスト" } })).ok(),
  ).toBeTruthy()
  const url = "/api/projects/" + target + "/import-archive"
  const id = "abcdef012345678901234567.bin"
  const bytes = Buffer.from("引っ越すデータ")
  const data = {
    name: "old",
    pages: [{ title: "添付", lines: ["添付", "[資料 /api/files/old/" + id + "]"] }],
    files: [{ id, name: "資料.txt", size: bytes.length, sha256: await hashBytes(bytes) }],
  }
  const archive = (file: Uint8Array, format: string = archiveFormat) =>
    Buffer.from(
      zipSync(
        {
          "project.json": new TextEncoder().encode(JSON.stringify({ ...data, format })),
          ["files/" + id]: file,
        },
        { level: 0 },
      ),
    )
  const unsupported = await request.post(url, { headers, data: archive(bytes, "another-v1") })
  expect(unsupported.status()).toBe(400)
  const bad = await request.post(url, { headers, data: archive(Buffer.alloc(bytes.length, 1)) })
  expect(bad.status()).toBe(400)
  expect((await projectData(request, target)).pages).toHaveLength(0)
  const good = await request.post(url, { headers, data: archive(bytes) })
  expect(good.status()).toBe(200)
  const { pages } = await projectData(request, target)
  expect(pages).toHaveLength(1)
  const file = pages[0].preview[0].split(" ")[1].slice(0, -1)
  expect(file.startsWith("/api/files/" + target + "/")).toBeTruthy()
  expect(await (await request.get(file)).text()).toBe("引っ越すデータ")
})
