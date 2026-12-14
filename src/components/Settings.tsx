import { useEffect, useState } from "react"
import {
  Archive,
  Check,
  Copy,
  Download,
  Eye,
  Globe2,
  Link2,
  LockKeyhole,
  RefreshCw,
  Rss,
  Upload,
  UserMinus,
} from "lucide-react"
import { archiveLimit, archiveSizeError } from "../../shared/archive"
import {
  isAdmin,
  maxImport,
  pageURL,
  type Member,
  type ProjectInfo,
  type Session,
} from "../../shared/types"
import { copyText, downloadBlob, errorText, projectAPI, request } from "../api"
import { roleName, themes, useApp, type SettingsTab } from "../context"
import { go } from "../router"
import { ArchiveAction, AuditLog } from "./Admin"
import { Avatar, Confirm, IconButton, InlineError, Modal } from "./ui"

const names: Record<SettingsTab, string> = {
  general: "基本設定",
  members: "メンバー",
  theme: "テーマ",
  data: "ページデータ",
  audit: "監査ログ",
}
export default function Settings({ initial }: { initial: SettingsTab }) {
  const {
    open,
    data: { role },
  } = useApp()
  const [tab, setTab] = useState(initial)
  return (
    <Modal title="プロジェクト設定" close={() => open(null)} className="settings-dialog">
      {isAdmin(role) && (
        <nav className="dialog-tabs" aria-label="設定項目">
          {(Object.keys(names) as SettingsTab[]).map((key) => (
            <button key={key} aria-pressed={key === tab} onClick={() => setTab(key)}>
              {names[key]}
            </button>
          ))}
        </nav>
      )}
      {tab === "members" ? (
        <Members />
      ) : tab === "data" ? (
        <PageData />
      ) : tab === "audit" ? (
        <AuditLog />
      ) : (
        <Configure key={tab} tab={tab} />
      )}
    </Modal>
  )
}
function Configure({ tab }: { tab: "general" | "theme" }) {
  const {
    open,
    data: { project },
    refresh,
    notice,
    session,
    updateSession,
  } = useApp()
  const [name, setName] = useState(project.name)
  const [visibility, setVisibility] = useState(project.visibility)
  const [theme, setTheme] = useState(project.theme)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState(false)
  async function save() {
    setBusy(true)
    setConfirm(false)
    try {
      const next = await request<ProjectInfo>(
        projectAPI(project.slug, "/settings"),
        "PATCH",
        tab === "theme" ? { theme } : { name, visibility },
      )
      updateSession({
        ...session,
        projects: session.projects.map((p) =>
          p.slug === next.slug ? { slug: p.slug, name: next.name } : p,
        ),
      })
      await refresh()
      open(null)
      notice("設定を保存しました")
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (visibility === "public" && project.visibility === "private") setConfirm(true)
        else void save()
      }}
    >
      <div className="dialog-body flow">
        {tab === "general" ? (
          <>
            <div>
              <label>
                プロジェクト名
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required />
              </label>
              <p className="field-note">
                {location.origin}
                {pageURL(project.slug)}
              </p>
            </div>
            <div>
              <h3>公開範囲</h3>
              <div className="option-stack">
                <button
                  type="button"
                  className="option"
                  onClick={() => setVisibility("private")}
                  aria-pressed={visibility === "private"}
                >
                  <LockKeyhole />
                  <span>
                    非公開<small>メンバーだけがページとファイルを閲覧できます。</small>
                  </span>
                  {visibility === "private" && <Check />}
                </button>
                <button
                  type="button"
                  className="option"
                  onClick={() => setVisibility("public")}
                  aria-pressed={visibility === "public"}
                >
                  <Globe2 />
                  <span>
                    公開<small>リンクを知っている人は誰でも閲覧できます。編集はメンバー限定です。</small>
                  </span>
                  {visibility === "public" && <Check />}
                </button>
              </div>
            </div>
            <ArchiveAction />
          </>
        ) : (
          <div>
            <h3>プロジェクトのカラーテーマ</h3>
            <div className="theme-grid">
              {(Object.keys(themes) as ProjectInfo["theme"][]).map((value) => (
                <button
                  type="button"
                  key={value}
                  className="theme-option"
                  data-swatch={value}
                  aria-pressed={theme === value}
                  onClick={() => setTheme(value)}
                >
                  <div className="theme-preview">
                    <i />
                    <i />
                    <i />
                  </div>
                  <span>
                    {themes[value]}
                    {theme === value && <Check size={17} />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        <InlineError message={error} />
      </div>
      <div className="dialog-footer">
        <button type="button" className="btn" onClick={() => open(null)}>
          キャンセル
        </button>
        <button className="btn primary" disabled={!name.trim() || busy}>
          変更を保存
        </button>
      </div>
      {confirm && (
        <Confirm
          title="プロジェクトを公開しますか？"
          label="公開する"
          danger={false}
          close={() => setConfirm(false)}
          onConfirm={() => void save()}
        >
          <p>
            すべてのページと添付ファイルが、リンクを知っている人から閲覧できるようになります。機密情報が含まれていないことをご確認ください。
          </p>
        </Confirm>
      )}
    </form>
  )
}

function Members() {
  const {
    session,
    updateSession,
    data: { project, members, role },
    refresh,
    open,
  } = useApp()
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor")
  const [invite, setInvite] = useState("")
  const [refreshInvite, setRefreshInvite] = useState(0)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState<Member | "reset">()
  const admin = isAdmin(role)
  const api = projectAPI(project.slug)
  useEffect(() => {
    if (!admin) return
    let active = true
    setCopied(false)
    setInvite("")
    request<{ token: string }>(api + "/invite", "POST", { role: inviteRole })
      .then((r) => {
        if (active) setInvite(location.origin + "/projects/" + project.slug + "/invitations/" + r.token)
      })
      .catch((e) => {
        if (active) setError(errorText(e))
      })
    return () => {
      active = false
    }
  }, [api, inviteRole, project.slug, admin, refreshInvite])
  async function reset() {
    setConfirm(undefined)
    setBusy(true)
    setError("")
    try {
      const { token } = await request<{ token: string }>(api + "/invite", "POST", {
        role: inviteRole,
        reset: true,
      })
      setInvite(location.origin + "/projects/" + project.slug + "/invitations/" + token)
      setCopied(false)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function update(id: string, next: string) {
    setBusy(true)
    setError("")
    setConfirm(undefined)
    try {
      await request(api + "/members", "PATCH", { id, role: next })
      if (id === session.user.id && next === "remove") {
        const other = await request<Session>("/api/session")
        updateSession(other)
        open(null)
        go(pageURL(other.projects[0].slug))
      } else {
        if (next === "remove") setRefreshInvite((n) => n + 1)
        await refresh()
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dialog-body flow members">
      {admin && (
        <div className="invite-panel">
          <div className="row">
            <h3>招待リンク</h3>
            <select
              aria-label="招待する権限"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
            >
              <option value="editor">編集者として招待</option>
              <option value="viewer">閲覧者として招待</option>
            </select>
          </div>
          <div className="input-group">
            <input readOnly aria-label="招待リンク" onFocus={(e) => e.target.select()} value={invite} />
            <button
              className="btn primary"
              disabled={!invite || busy}
              onClick={() =>
                void copyText(invite)
                  .then(() => setCopied(true))
                  .catch((e) => setError(errorText(e)))
              }
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "コピー済み" : "コピー"}
            </button>
          </div>
          <p>このリンクを受け取った人は{roleName[inviteRole]}として参加できます。</p>
          <button className="text-button" onClick={() => setConfirm("reset")} disabled={busy}>
            <RefreshCw size={14} />
            リンクを再発行
          </button>
        </div>
      )}
      <InlineError message={error} />
      <div>
        <h3>メンバー（{members.length}）</h3>
        {members.map((m) => {
          const me = m.id === session.user.id
          const canChange =
            admin && m.role !== "owner" && !me && (role === "owner" || m.role !== "admin")
          return (
            <div className="member-row" key={m.id}>
              <Avatar user={me ? session.user : m} size={35} />
              <b>
                {me ? session.user.name : m.name}
                {me ? <em>自分</em> : null}
              </b>
              {canChange ? (
                <select
                  aria-label={m.name + " の権限"}
                  value={m.role}
                  disabled={busy}
                  onChange={(e) => void update(m.id, e.target.value)}
                >
                  {role === "owner" && <option value="admin">管理者</option>}
                  <option value="editor">編集者</option>
                  <option value="viewer">閲覧者</option>
                </select>
              ) : (
                <span>{roleName[m.role]}</span>
              )}
              {(canChange || (me && m.role !== "owner")) && (
                <IconButton label={me ? "退出する" : m.name + " を除外"} onClick={() => setConfirm(m)}>
                  <UserMinus size={17} />
                </IconButton>
              )}
            </div>
          )
        })}
      </div>
      {confirm === "reset" && (
        <Confirm
          title="リンクを再発行しますか？"
          close={() => setConfirm(undefined)}
          onConfirm={() => void reset()}
          label="再発行"
          danger={false}
        >
          <p>
            現在の{roleName[inviteRole]}
            用の招待リンクは使えなくなります。すでに参加している人には影響しません。
          </p>
        </Confirm>
      )}
      {confirm && confirm !== "reset" && (
        <Confirm
          title={
            confirm.id === session.user.id
              ? "プロジェクトから退出しますか？"
              : confirm.name + " さんを除外しますか？"
          }
          close={() => setConfirm(undefined)}
          label="実行する"
          onConfirm={() => void update(confirm.id, "remove")}
        >
          <p>
            再参加するには招待リンクが必要です。
            {confirm.id !== session.user.id && "以前の招待リンクもすべて無効になります。"}
          </p>
        </Confirm>
      )}
    </div>
  )
}
function PageData() {
  const {
    data: { project, pages },
    refresh,
  } = useApp()
  const [file, setFile] = useState<File>()
  const [overwrite, setOverwrite] = useState(false)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const path = projectAPI(project.slug)
  async function exportData() {
    setError("")
    setBusy(true)
    try {
      const data = await request(path + "/export")
      downloadBlob(
        project.slug + "-" + new Date().toISOString().slice(0, 10) + ".json",
        JSON.stringify(data, null, 2),
        "application/json",
      )
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function exportZip() {
    setError("")
    setStatus("バックアップを準備中…")
    setBusy(true)
    try {
      const { portableBackup } = await import("./backup")
      await portableBackup(project.slug, setStatus)
    } catch (e) {
      setError(errorText(e))
      setStatus("")
    } finally {
      setBusy(false)
    }
  }
  async function importData() {
    setConfirm(false)
    if (!file) return
    setBusy(true)
    setError("")
    setStatus("")
    try {
      type Result = { added: number; skipped: number; replaced: number }
      let result: Result
      if (/\.zip$/i.test(file.name)) {
        if (file.size > archiveLimit) {
          setError(archiveSizeError)
          return
        }
        result = await request<Result>(
          path + "/import-archive?overwrite=" + String(overwrite),
          "POST",
          file,
        )
      } else {
        if (file.size > 8 * 1024 * 1024) {
          setError("8 MB以内のJSONを選んでください。")
          return
        }
        const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ""))
        if (!Array.isArray(data.pages) || !data.pages.length || data.pages.length > maxImport) {
          setError("1〜" + maxImport + "ページを含むNodica形式のJSONを指定してください。")
          return
        }
        result = await request<Result>(path + "/import", "POST", { pages: data.pages, overwrite })
      }
      setStatus(`追加 ${result.added} 件、更新 ${result.replaced} 件、スキップ ${result.skipped} 件`)
      await refresh()
    } catch (e) {
      setError(e instanceof SyntaxError ? "JSONを読み込めませんでした。" : errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dialog-body flow">
      <div>
        <h3>ページをエクスポート</h3>
        <p>
          すべてのページのタイトルと本文を Nodica の JSON
          で保存します。編集履歴と添付ファイル本体は含まれません。
        </p>
      </div>
      <button className="btn" disabled={busy} onClick={() => void exportData()}>
        <Download />
        {pages.length} ページを書き出す
      </button>
      <button className="btn" disabled={busy || !pages.length} onClick={() => void exportZip()}>
        <Archive />
        添付を含む ZIP を保存
      </button>
      <p>
        ZIP
        には本文で使われている、このプロジェクトの添付も含めます。外部サイトの画像や変更履歴は含まれません。
      </p>
      <hr />
      <div>
        <h3>ページをインポート</h3>
        <p>
          ページデータの JSON（8 MBまで）か、Nodica で保存した ZIP（16
          MB、添付40個まで）を選んでください。1回に{maxImport}ページまで読み込めます。
        </p>
      </div>
      <input
        type="file"
        accept=".json,.zip,application/json,application/zip"
        aria-label="JSON または ZIP ファイルを選択"
        onChange={(e) => {
          setFile(e.target.files?.[0])
          setStatus("")
          setError("")
        }}
      />
      <label>
        <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
        同じタイトルのページを上書きする
      </label>
      <button
        className="btn primary"
        disabled={!file || busy}
        onClick={() => (overwrite ? setConfirm(true) : void importData())}
      >
        <Upload />
        インポート
      </button>
      {status && (
        <div className="accent" role="status">
          {status}
        </div>
      )}
      <InlineError message={error} />
      <hr />
      <div className="data-links">
        <a href={"/api/feed/" + project.slug} target="_blank" rel="noreferrer">
          <Rss size={15} />
          RSS
        </a>
        <a href={"/api/pages/" + project.slug} target="_blank" rel="noreferrer">
          <Link2 size={16} />
          ページ一覧 API
        </a>
        <span>
          <Eye size={16} /> {project.visibility === "private" ? "メンバー限定" : "公開中"}
        </span>
      </div>
      {confirm && (
        <Confirm
          title="既存のページを上書きしますか？"
          label="上書きして読み込む"
          close={() => setConfirm(false)}
          onConfirm={() => void importData()}
        >
          <p>同名のページがある場合、現在の内容を編集履歴に残して置き換えます。</p>
        </Confirm>
      )}
    </div>
  )
}
