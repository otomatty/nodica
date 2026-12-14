import test from "node:test"
import assert from "node:assert/strict"
import { googleAuthorization, googleSubject, configured } from "../worker/google.ts"

test("Google sign-in stays hidden until both configuration values exist", () => {
  assert.equal(configured({}), false)
  assert.equal(configured({ GOOGLE_CLIENT_ID: "app" }), false)
  assert.equal(configured({ GOOGLE_CLIENT_ID: "app", GOOGLE_CLIENT_SECRET: "test" }), true)
})
test("PKCE uses S256 challenge and state and never embeds the verifier in the login URL", async () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
  const callback = "https://notes.example/api/session/google/callback"
  const url = new URL(await googleAuthorization("app", callback, "state", verifier))
  assert.equal(url.origin, "https://accounts.google.com")
  assert.equal(url.searchParams.get("state"), "state")
  assert.equal(url.searchParams.get("code_challenge_method"), "S256")
  assert.equal(url.searchParams.get("code_challenge"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
  assert.equal(url.searchParams.get("redirect_uri"), callback)
  assert.equal(url.href.includes(verifier), false)
})
test("mock provider responses resolve stable account subject and reject failed exchanges", async () => {
  const settings = { GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "test" }
  const callback = "https://notes.example/api/session/google/callback"
  const http: typeof fetch = async (url, options) => {
    assert.equal(options?.redirect, "error")
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options?.method, "POST")
      const form = options.body as URLSearchParams
      assert.equal(form.get("code_verifier"), "verifier")
      assert.equal(form.get("redirect_uri"), callback)
      return Response.json({ access_token: "test-value" })
    }
    assert.equal(url, "https://openidconnect.googleapis.com/v1/userinfo")
    assert.equal(new Headers(options?.headers).get("authorization"), "Bearer test-value")
    return Response.json({ sub: "provider-subject" })
  }
  assert.equal(await googleSubject(settings, callback, "code", "verifier", http), "provider-subject")
  await assert.rejects(() =>
    googleSubject(
      settings,
      callback,
      "bad",
      "verifier",
      async () => new Response(null, { status: 400 }),
    ),
  )
  await assert.rejects(() =>
    googleSubject(settings, callback, "bad", "verifier", async () => Response.json({})),
  )
})
