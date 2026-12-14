import { z } from "zod"
import { reservedSlugs, slugPattern, type Session } from "../shared/types"
import { sessionAge } from "./directory"
import { callbackPath, configured, googleAuthorization, googleSubject } from "./google"
import { digest, fail, json, Problem, read, requestPath, requireThat, secret, type Env } from "./http"

export { Directory } from "./directory"
export { Project } from "./project"

function cookie(request: Request, value: string) {
  const secure =
    new URL(request.url).protocol === "https:" || request.headers.get("origin")?.startsWith("https://")
  const flags = `HttpOnly; SameSite=Lax; Path=/${secure ? "; Secure" : ""}`
  return new Headers({
    "Set-Cookie": `nodica_device=${value}; ${flags}; Max-Age=${value ? sessionAge : 0}`,
  })
}
const settings = z.object({
  name: z.string().trim().min(1).max(64),
  slug: z.string().regex(slugPattern),
  samples: z.boolean().default(false),
})

// Only provisioning consumes this quota. Opening an existing workspace,
// using a login key, and syncing edits must continue to work at the limit.
async function checkCreation(env: Env, kind: "account" | "project", subject: string) {
  const key = await digest(`nodica:${kind}:${subject}`)
  const { success } = await env.CREATION_LIMITER.limit({ key })
  if (!success)
    return json({ error: "作成リクエストが集中しています。1分ほど待ってからお試しください。" }, 429, {
      "Retry-After": "60",
    })
}

async function api(request: Request, env: Env) {
  const { method } = request
  const url = new URL(request.url)
  const [resource, second, third] = requestPath(request)
  const ws = request.headers.get("upgrade")?.toLowerCase() === "websocket"
  if (method !== "GET" || ws) {
    const origin = request.headers.get("origin")
    // A local reverse proxy can terminate TLS and rewrite Host. Its exact
    // external origin is opt-in and only relevant to the HTTP dev server.
    const proxied = url.protocol === "http:" && origin === "https://" + url.host
    const devProxy =
      url.protocol === "http:" && env.LOCAL_ORIGIN?.startsWith("https://") && origin === env.LOCAL_ORIGIN
    requireThat(
      !origin || origin === url.origin || proxied || devProxy,
      403,
      "別のサイトから操作することはできません。",
    )
    requireThat(
      ws ? !!origin : request.headers.get("x-nodica") === "1",
      403,
      "この操作はアプリから実行してください。",
    )
  }
  const directory = env.DIRECTORY.getByName("users-v1")
  const cookies = request.headers.get("cookie") ?? ""
  const token = cookies.match(/(?:^|;\s*)nodica_device=([a-f0-9]{64})(?:;|$)/)?.[1]
  const hash = token ? await digest(token) : ""
  let session: Session | null = null
  const authorization = request.headers.get("authorization")
  if (authorization !== null) {
    // Never fall back to the browser session when an API credential is invalid.
    const key = authorization.match(/^Bearer (nodica_read_[a-f0-9]{64})$/i)?.[1]
    requireThat(key, 401, "APIトークンが無効か期限切れです。")
    const allowed =
      ["pages", "files", "code", "feed"].includes(resource) ||
      (resource === "projects" && third === "search")
    requireThat(method === "GET" && allowed && !ws, 403, "読み取り専用のAPIトークンです。")
    session = await directory.readToken(await digest(key))
    requireThat(session, 401, "APIトークンが無効か期限切れです。")
  } else if (hash) session = await directory.lookup(hash)
  if (resource === "session") {
    if (second === "google") {
      requireThat(configured(env), 404, "Google ログインは設定されていません。")
      requireThat(session && hash, 401, "セッションを確認できません。")
      const callback = url.origin + callbackPath
      if (method === "POST" && !third) {
        const { path } = await read(request, z.object({ path: z.string().max(255).optional() }))
        const back =
          path && /^\/projects\/[a-z0-9-]+\/invitations\/[a-f0-9]{64}$/.test(path) ? path : "/"
        const state = secret(),
          verifier = secret()
        await directory.beginGoogle(await digest(state), hash, session.user.id, verifier, back)
        return json({ url: await googleAuthorization(env.GOOGLE_CLIENT_ID, callback, state, verifier) })
      }
      if (method === "GET" && third === "callback") {
        const state = url.searchParams.get("state") ?? ""
        const code = url.searchParams.get("code") ?? ""
        const record = await directory.consumeGoogle(await digest(state), hash, session.user.id)
        const failure = () =>
          new Response(null, {
            status: 303,
            headers: { Location: "/?login=failed", "cache-control": "no-store" },
          })
        if (!record || !code) return failure()
        try {
          const sub = await googleSubject(env, callback, code, record.verifier)
          const raw = secret()
          const ok = await directory.googleLogin(
            await digest("google:" + sub),
            session.user.id,
            await digest(raw),
          )
          if (!ok) return failure()
          await directory.logout(hash)
          const headers = cookie(request, raw)
          headers.set("Location", record.returnPath)
          headers.set("cache-control", "no-store")
          return new Response(null, { status: 303, headers })
        } catch {
          return failure()
        }
      }
      throw new Problem(404, "操作が見つかりません。")
    }
    if (method === "POST" && second === "login") {
      const { key } = await read(
        request,
        z.object({
          key: z
            .string()
            .trim()
            .regex(/^nodica_[a-f0-9]{64}$/),
        }),
      )
      const raw = secret()
      session = await directory.login(await digest(key), await digest(raw))
      requireThat(session, 401, "ログインキーを確認してください。")
      if (hash) await directory.logout(hash)
      return json(session, 200, cookie(request, raw))
    }
    if (method === "POST" && !second) {
      let raw = ""
      if (!session) {
        const limited = await checkCreation(
          env,
          "account",
          request.headers.get("CF-Connecting-IP") ?? "local",
        )
        if (limited) return limited
        raw = secret()
        session = await directory.create(await digest(raw))
      } else if (token && (await directory.renew(hash))) raw = token
      if (!session.projects.length) {
        const slug = "notes-" + session.user.id.slice(0, 12)
        const ref = { name: "my-notes", slug }
        const result = await env.PROJECTS.getByName(slug).initialize(
          ref,
          session.user,
          env.SEED_STARTER !== "false",
        )
        requireThat(result, 409, "プロジェクトを準備できませんでした。")
        await directory.addProject(session.user.id, ref)
        session.projects = [ref]
      }
      return json(session, 200, raw ? cookie(request, raw) : {})
    }
    if (method === "DELETE" && !second) {
      if (hash) await directory.logout(hash)
      return json({ ok: true }, 200, cookie(request, ""))
    }
    requireThat(session, 401, "セッションの有効期限が切れました。")
    if (method === "GET" && !second) return json(session)
    if (second === "tokens") {
      if (method === "GET") return json(await directory.tokens(session.user.id))
      if (method === "POST") {
        const data = await read(
          request,
          z.object({ name: z.string().trim().min(1).max(48), days: z.number().int().min(1).max(365) }),
        )
        const key = "nodica_read_" + secret()
        requireThat(
          await directory.addToken(session.user.id, data.name, await digest(key), data.days),
          409,
          "有効なトークンは10個までです。",
        )
        return json({ key }, 201)
      }
      if (method === "DELETE" && third) {
        await directory.deleteToken(session.user.id, third)
        return json({ ok: true })
      }
    }
    if (method === "POST" && second === "key") {
      const key = "nodica_" + secret()
      await directory.issueKey(session.user.id, await digest(key))
      return json({ key })
    }
    if (method === "PATCH" && !second) {
      const { name, avatar } = await read(
        request,
        z.object({
          name: z
            .string()
            .trim()
            .min(1)
            .max(32)
            .regex(/^[^\[\]\n\r]+$/),
          avatar: z.number().int().min(0).max(7),
        }),
      )
      return json(await directory.profile(session.user.id, name, avatar))
    }
    throw new Problem(404, "操作が見つかりません。")
  }
  if (resource === "projects" && !second && method === "POST") {
    requireThat(session, 401, "ログインしてください。")
    const { slug, name, samples } = await read(request, settings)
    requireThat(
      !reservedSlugs.includes(slug) && !slug.startsWith("notes-"),
      400,
      "このURLは使えません。",
    )
    const limited = await checkCreation(env, "project", session.user.id)
    if (limited) return limited
    const ok = await env.PROJECTS.getByName(slug).initialize({ slug, name }, session.user, samples)
    requireThat(ok, 409, "このURLはすでに使われています。")
    await directory.addProject(session.user.id, { slug, name })
    return json({ slug, name }, 201)
  }
  const slug = resource === "pages" && second === "v2" ? third : second
  requireThat(
    ["projects", "pages", "code", "files", "feed"].includes(resource) && slugPattern.test(slug ?? ""),
    404,
    "プロジェクトが見つかりません。",
  )
  const headers = new Headers(request.headers)
  headers.delete("cookie")
  headers.delete("authorization")
  headers.delete("x-account")
  if (session) headers.set("x-account", encodeURIComponent(JSON.stringify(session.user)))
  return env.PROJECTS.getByName(slug).fetch(new Request(request, { headers }))
}
export default {
  async fetch(request: Request, env: Env) {
    try {
      if (!new URL(request.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(request)
      return await api(request, env)
    } catch (error) {
      return fail(error)
    }
  },
} satisfies ExportedHandler<Env>
