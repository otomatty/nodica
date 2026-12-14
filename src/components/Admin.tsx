import { useEffect, useState } from "react"
import { Archive, Download, RotateCcw } from "lucide-react"
import type { AuditEntry, ProjectRef, Session } from "../../shared/types"
import { downloadBlob, errorText, projectAPI, request } from "../api"
import { useApp } from "../context"
import { setProject } from "../router"
import { Confirm, fullTime, InlineError, Loading, Modal } from "./ui"

const actions: Record<AuditEntry["action"], string> = {
  project: "プロジェクト作成",
  settings: "設定変更",
  invite: "招待リンク",
  join: "メンバー参加",
  permission: "権限変更",
  remove: "退出・除外",
  archive: "アーカイブ",
  restore: "アーカイブ解除",
  export: "エクスポート",
  import: "インポート",
  lock: "編集ロック",
  unlock: "ロック解除",
  copy: "ページの複製",
}
export function AuditLog() {
  const {
    data: { project },
  } = useApp()
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [before, setBefore] = useState<number>()
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    setError("")
    request<AuditEntry[]>(
      projectAPI(project.slug, "/audit" + (before ? "?before=" + before : "")),
      "GET",
      undefined,
      { signal: ctrl.signal },
    )
      .then((batch) => {
        if (ctrl.signal.aborted) return
        setRows((old) => (before ? [...old, ...batch] : batch))
        setMore(batch.length === 100)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(errorText(e))
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })
    return () => ctrl.abort()
  }, [project.slug, before])
  return (
    <div className="dialog-body flow">
      <div>
        <h3>管理操作の記録</h3>
        <p>管理者とオーナーだけが閲覧できます。本文の編集は各ページの変更履歴で確認できます。</p>
      </div>
      {rows.length > 0 && (
        <button
          className="btn slim"
          onClick={() =>
            downloadBlob(project.slug + "-audit.json", JSON.stringify(rows, null, 2), "application/json")
          }
        >
          <Download />
          表示中の {rows.length} 件を保存
        </button>
      )}
      <ol className="audit-list">
        {rows.map((entry) => (
          <li key={entry.id}>
            <b>{actions[entry.action]}</b>
            <span>{entry.detail}</span>
            <small title={entry.user}>
              {entry.name}　{fullTime(entry.time)}
            </small>
          </li>
        ))}
      </ol>
      <InlineError message={error} />
      {loading ? (
        <Loading />
      ) : more ? (
        <button className="btn" onClick={() => setBefore(rows.at(-1)?.id)}>
          さらに読み込む
        </button>
      ) : !rows.length && !error ? (
        <p>記録された操作はありません。</p>
      ) : null}
    </div>
  )
}
export function ArchiveAction() {
  const {
    data: { role, project },
  } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (role !== "owner" || project.slug.startsWith("notes-")) return null
  const archive = async () => {
    setConfirm(false)
    setBusy(true)
    try {
      await request(projectAPI(project.slug, "/archive"), "POST", { value: true })
      location.replace("/")
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <>
      <hr />
      <div className="flow">
        <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(true)}>
          <Archive size={16} />
          プロジェクトをアーカイブ
        </button>
        <InlineError message={error} />
      </div>
      {confirm && (
        <Confirm
          close={() => setConfirm(false)}
          title="プロジェクトをアーカイブしますか？"
          label="アーカイブする"
          onConfirm={() => void archive()}
        >
          <p>
            「{project.name}
            」の公開を終了し、すべてのメンバーのアクセスと招待リンクを無効にします。本文と添付は保存され、オーナーのみが復元できます。
          </p>
        </Confirm>
      )}
    </>
  )
}
export function ArchivedProjects() {
  const { session, open, updateSession } = useApp()
  const [target, setTarget] = useState<ProjectRef>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const restore = async (ref: ProjectRef) => {
    setTarget(undefined)
    setBusy(true)
    try {
      await request(projectAPI(ref.slug, "/archive"), "POST", { value: false })
      updateSession(await request<Session>("/api/session"))
      open(null)
      setProject(session.user.id, ref.slug)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="アーカイブしたプロジェクト" close={() => open(null)}>
      <div className="dialog-body flow">
        <p>
          オーナーとして管理しているプロジェクトです。復元すると元のメンバーが再び利用できるようになります。
        </p>
        <InlineError message={error} />
        {session.archivedProjects?.map((p) => (
          <div className="stream-row" key={p.slug}>
            <Archive size={18} />
            <span>
              <b>{p.name}</b>
              <small>
                /{p.slug} ・ {fullTime(p.archived)}
              </small>
            </span>
            <button className="btn slim" disabled={busy} onClick={() => setTarget(p)}>
              <RotateCcw />
              復元
            </button>
          </div>
        ))}
      </div>
      {target && (
        <Confirm
          close={() => setTarget(undefined)}
          title="プロジェクトを復元しますか？"
          label="復元する"
          danger={false}
          onConfirm={() => void restore(target)}
        >
          <p>「{target.name}」を非公開で復元します。古い招待リンクは引き続き無効です。</p>
        </Confirm>
      )}
    </Modal>
  )
}
