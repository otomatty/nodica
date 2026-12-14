import { useState } from "react"
import { Check, Copy, KeyRound, LogOut, RefreshCw } from "lucide-react"
import type { Session } from "../../shared/types"
import { copyText, errorText, request } from "../api"
import { InlineError, Modal } from "./ui"

interface Props {
  session: Session
  updateSession: (value: Session) => void
  close: () => void
  keepUrl?: boolean
}
export function Account({ session, updateSession, close, keepUrl }: Props) {
  const [key, setKey] = useState("")
  const [mode, setMode] = useState<"account" | "login" | "refresh" | "logout">("account")
  const [generated, setGenerated] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  async function perform(task: () => Promise<void>) {
    setBusy(true)
    setError("")
    try {
      await task()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const google = () =>
    perform(async () => {
      const { url } = await request<{ url: string }>("/api/session/google", "POST", {
        path: keepUrl ? location.pathname : "/",
      })
      location.assign(url)
    })
  const issue = () =>
    perform(async () => {
      const result = await request<{ key: string }>("/api/session/key", "POST")
      setGenerated(result.key)
      updateSession({ ...session, hasKey: true })
      setMode("account")
      setCopied(false)
    })
  const login = () =>
    perform(async () => {
      const s = await request<Session>("/api/session/login", "POST", { key: key.trim() })
      updateSession(s)
      location.replace(keepUrl ? location.href : "/")
    })
  return (
    <Modal
      title="ログインとアカウント"
      close={close}
      className="small"
      back={
        mode === "account"
          ? undefined
          : () => {
              setMode("account")
              setError("")
            }
      }
    >
      <div className="dialog-body flow">
        {mode === "account" && (
          <>
            <div>
              <h3>{session.user.name}</h3>
              <p>
                この端末でログイン中です。別の端末でも利用するには、ログインキーを発行して安全に保管してください。
              </p>
            </div>
            {session.google && (
              <div className="google-login">
                <button className="btn" disabled={busy} onClick={() => void google()}>
                  Google でログイン
                </button>
                <p>
                  {session.google === "linked"
                    ? "このアカウントは Google と連携済みです。"
                    : "初回は現在のノートを Google アカウントに紐づけます。連携済みのアカウントを選ぶとそちらに切り替わります。"}
                </p>
              </div>
            )}
            {generated ? (
              <div className="sensitive">
                <strong>このキーの表示は一度限りです</strong>
                <p>
                  キーを知っている人は、すべてのプロジェクトにアクセスできます。ほかの人に共有しないでください。
                </p>
                <div className="input-group">
                  <input
                    aria-label="発行されたログインキー"
                    value={generated}
                    readOnly
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    className="btn"
                    onClick={() =>
                      void perform(async () => {
                        await copyText(generated)
                        setCopied(true)
                      })
                    }
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? "完了" : "コピー"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="btn primary"
                onClick={() => (session.hasKey ? setMode("refresh") : void issue())}
                disabled={busy}
              >
                <KeyRound />
                {session.hasKey ? "ログインキーを再発行" : "ログインキーを発行"}
              </button>
            )}
            <hr />
            <button className="btn" onClick={() => setMode("login")}>
              <RefreshCw />
              別のアカウントでログイン
            </button>
            {(session.hasKey || session.google === "linked") && (
              <button className="text-button danger-text" onClick={() => setMode("logout")}>
                <LogOut size={16} />
                ログアウト
              </button>
            )}
          </>
        )}
        {mode === "login" && (
          <form
            className="flow"
            onSubmit={(e) => {
              e.preventDefault()
              void login()
            }}
          >
            {!session.hasKey && (
              <p className="warning">
                現在のノートを再度開くためには、切り替え前に今のアカウントのキーを発行して保管してください。
              </p>
            )}
            <label>
              ログインキー
              <input
                type="password"
                autoComplete="off"
                placeholder="nodica_…"
                autoFocus
                value={key}
                onChange={(e) => setKey(e.target.value)}
                required
              />
            </label>
            <button className="btn primary" disabled={busy || !key.trim()}>
              ログインする
            </button>
          </form>
        )}
        {mode === "refresh" && (
          <>
            <p>以前のログインキーは使えなくなります。ログイン中の端末はそのままご利用いただけます。</p>
            <button className="btn primary" disabled={busy} onClick={() => void issue()}>
              再発行する
            </button>
          </>
        )}
        {mode === "logout" && (
          <>
            <p>
              {session.google === "linked"
                ? "次回は連携した Google アカウントかログインキーを使ってください。"
                : "ログインキーを保存しましたか？ 次回のログインにはキーが必要です。"}
            </p>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await request("/api/session", "DELETE")
                  location.replace("/")
                })
              }
            >
              ログアウトする
            </button>
          </>
        )}
        <InlineError message={error} />
      </div>
    </Modal>
  )
}
