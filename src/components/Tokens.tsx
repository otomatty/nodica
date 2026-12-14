import { useEffect, useState } from "react"
import { Check, Copy, KeyRound, Trash2 } from "lucide-react"
import type { TokenInfo } from "../../shared/types"
import { copyText, errorText, request } from "../api"
import { useApp } from "../context"
import { Confirm, IconButton, InlineError, Modal } from "./ui"

export function Tokens() {
  const { open } = useApp()
  const [tokens, setTokens] = useState<TokenInfo[]>([])
  const [key, setKey] = useState("")
  const [name, setName] = useState("")
  const [days, setDays] = useState(30)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [target, setTarget] = useState<TokenInfo>()
  const endpoint = "/api/session/tokens"
  const load = async () => setTokens(await request<TokenInfo[]>(endpoint))
  useEffect(() => {
    void load().catch((e) => setError(errorText(e)))
  }, [])
  async function change(target?: TokenInfo) {
    setError("")
    setBusy(true)
    setTarget(undefined)
    try {
      if (target) {
        await request(endpoint + "/" + target.id, "DELETE")
        setKey("")
      } else {
        const result = await request<{ key: string }>(endpoint, "POST", { name, days })
        setKey(result.key)
        setCopied(false)
        setName("")
      }
      await load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal close={() => open(null)} title="APIトークン">
      <div className="dialog-body flow tokens-dialog">
        <div>
          <h3>読み取り専用トークン</h3>
          <p>
            自分が閲覧できるプロジェクトのページ、コード、添付ファイル、RSS、検索結果を取得できます。リクエストの{" "}
            <code>Authorization: Bearer</code> に続けてトークンを指定します。
          </p>
        </div>
        {key ? (
          <div className="sensitive">
            <strong>トークンの表示は今回限りです</strong>
            <p>信頼できる場所に保存して、ほかの人に共有しないでください。</p>
            <div className="input-group">
              <input
                readOnly
                type="password"
                aria-label="発行されたトークン"
                value={key}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="btn"
                onClick={() =>
                  void copyText(key)
                    .then(() => setCopied(true))
                    .catch((e) => setError(errorText(e)))
                }
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "完了" : "コピー"}
              </button>
            </div>
            <button className="text-button" onClick={() => setKey("")}>
              表示を閉じる
            </button>
          </div>
        ) : (
          <form
            className="flow"
            onSubmit={(e) => {
              e.preventDefault()
              void change()
            }}
          >
            <div className="input-group">
              <input
                data-focus
                aria-label="トークン名"
                value={name}
                required
                maxLength={48}
                placeholder="トークン名"
                onChange={(e) => setName(e.target.value)}
              />
              <select
                aria-label="有効期間"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              >
                {[7, 30, 90, 365].map((n) => (
                  <option key={n} value={n}>
                    {n}日間
                  </option>
                ))}
              </select>
            </div>
            <button className="btn primary" disabled={!name.trim() || busy}>
              <KeyRound />
              トークンを発行
            </button>
          </form>
        )}
        <InlineError message={error} />
        {tokens.length > 0 && (
          <div>
            <h3>有効なトークン</h3>
            {tokens.map((token) => (
              <div className="member-row" key={token.id}>
                <b>{token.name}</b>
                <span>{new Date(token.expires).toLocaleDateString("ja-JP")} まで</span>
                <IconButton label={token.name + " を失効"} onClick={() => setTarget(token)}>
                  <Trash2 size={17} />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </div>
      {target && (
        <Confirm
          title="トークンを失効させますか？"
          label="失効させる"
          close={() => setTarget(undefined)}
          onConfirm={() => void change(target)}
        >
          <p>「{target.name}」を使ったアクセスはすぐに停止されます。</p>
        </Confirm>
      )}
    </Modal>
  )
}
