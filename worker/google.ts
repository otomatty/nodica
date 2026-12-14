// Authorization code flow with PKCE. Account matching uses Google's stable
// subject, fetched with the server's access token, never an email supplied
// by the browser. Neither provider tokens nor OpenID grants are persisted.
export const callbackPath = "/api/session/google/callback"
interface GoogleOptions {
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
}
export function configured(env: Partial<GoogleOptions>): env is GoogleOptions {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
}
export async function googleAuthorization(
  client: string,
  redirect: string,
  state: string,
  verifier: string,
) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  const challenge = btoa(String.fromCharCode(...new Uint8Array(result)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "")
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({
    client_id: client,
    redirect_uri: redirect,
    response_type: "code",
    scope: "openid profile",
    prompt: "select_account",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString()
  return url.href
}
export async function googleSubject(
  env: GoogleOptions,
  redirect: string,
  code: string,
  verifier: string,
  http: typeof fetch = fetch,
) {
  const exchange = await http("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirect,
      code,
      code_verifier: verifier,
    }),
  })
  if (!exchange.ok) throw new Error("Authorization failed")
  const result = (await exchange.json()) as { access_token?: string }
  if (!result.access_token) throw new Error("No access token")
  const profile = await http("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: "Bearer " + result.access_token },
    redirect: "error",
  })
  if (!profile.ok) throw new Error("Profile unavailable")
  const { sub } = (await profile.json()) as { sub?: string }
  if (!sub || typeof sub !== "string" || sub.length > 255) throw new Error("No subject")
  return sub
}
