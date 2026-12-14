import { useState } from "react"
import { useApp } from "../context"
import { customCSS, defaults, targets } from "../preferences"
import { InlineError, Modal } from "./ui"

export default function EditorPreferences() {
  const {
    session,
    data: { project },
    preferences,
    changePreferences,
    open,
    notice,
  } = useApp()
  const [draft, setDraft] = useState(preferences)
  const valid = customCSS(draft.css) !== null
  const close = () => open(null)
  return (
    <Modal title="エディター設定" className="preferences-dialog" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          const ok = changePreferences({ ...draft, ownPage: draft.ownPage.trim() })
          close()
          notice(
            ok
              ? "エディター設定を保存しました"
              : "この端末に設定を保存できませんでした。今回だけ適用します。",
            !ok,
          )
        }}
      >
        <div className="dialog-body flow">
          <p>このブラウザの「{project.name}」にだけ適用します。</p>
          <label>
            自分のページ名
            <input
              data-focus
              maxLength={180}
              placeholder={session.user.name}
              value={draft.ownPage}
              onChange={(e) => setDraft({ ...draft, ownPage: e.target.value })}
            />
            <span className="field-note">
              Ctrl + I でこのページのアイコンを挿入します。空欄の場合は表示名を使用します。
            </span>
          </label>
          <div className="preferences-pair">
            <label>
              文字サイズ
              <select
                value={draft.size}
                onChange={(e) => setDraft({ ...draft, size: Number(e.target.value) })}
              >
                {[14, 16, 18, 20, 22].map((n) => (
                  <option key={n} value={n}>
                    {n} px
                  </option>
                ))}
              </select>
            </label>
            <label>
              行間
              <select
                value={draft.spacing}
                onChange={(e) => setDraft({ ...draft, spacing: Number(e.target.value) })}
              >
                <option value="1.6">狭め</option>
                <option value="1.96">標準</option>
                <option value="2.3">広め</option>
              </select>
            </label>
          </div>
          <div
            className="preferences-preview"
            style={{ fontSize: draft.size, lineHeight: draft.spacing }}
          >
            発見したことをメモする
            <br />　<span className="accent">思考の整理</span>　#アイデア
          </div>
          <label>
            <input
              type="checkbox"
              checked={draft.outline}
              onChange={(e) => setDraft({ ...draft, outline: e.target.checked })}
            />
            Ctrl・Alt と矢印キーでアウトライン編集を優先する
          </label>
          <div>
            <label>
              <input
                type="checkbox"
                checked={draft.emacs}
                onChange={(e) => setDraft({ ...draft, emacs: e.target.checked })}
              />
              Emacs キーバインドを使う
            </label>
            <p className="field-note">
              Ctrl + A / E で行頭・行末、P / N / B / F で移動、K で行末まで切り取り、Y で貼り付けます。
            </p>
          </div>
          <details className="preferences-css">
            <summary>ユーザー CSS</summary>
            <p>
              色、文字、行間、下線、枠のスタイルを変更できます。指定できるセレクターは次のとおりです。
            </p>
            <code>{targets.join("　")}</code>
            <textarea
              value={draft.css}
              rows={4}
              maxLength={4096}
              spellCheck={false}
              aria-label="ユーザー CSS"
              onChange={(e) => setDraft({ ...draft, css: e.target.value })}
              placeholder=".page-link { color: #067c63; }"
            />
            <InlineError
              message={valid ? "" : "セレクターや値を確認してください。外部リソースや関数は使えません。"}
            />
          </details>
        </div>
        <div className="dialog-footer">
          <button className="text-button" type="button" onClick={() => setDraft(defaults())}>
            初期値に戻す
          </button>
          <button type="button" className="btn" onClick={close}>
            キャンセル
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={!valid || /[\[\]\n\r]/.test(draft.ownPage)}
          >
            保存する
          </button>
        </div>
      </form>
    </Modal>
  )
}
