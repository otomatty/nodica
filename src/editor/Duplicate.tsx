import { useEffect, useMemo, useState } from "react"
import { Copy, Globe2, LockKeyhole } from "lucide-react"
import { attachmentRefs } from "../../shared/notation"
import { mayEdit, pageURL, type Summary, type Workspace } from "../../shared/types"
import { errorText, local, projectAPI, request } from "../api"
import { useApp } from "../context"
import { go } from "../router"
import { InlineError, Loading, Modal } from "../components/ui"

type Info = Pick<Workspace, "project" | "role">
interface Props {
  page: Summary
  text: string
  save: () => Promise<number>
  close: () => void
}
export default function Duplicate({ page, text, save, close }: Props) {
  const {
    data: { project },
    session,
  } = useApp()
  const projects = session.projects.filter((p) => p.slug !== project.slug)
  const [slug, setSlug] = useState(projects[0]?.slug ?? "")
  const [choice, setChoice] = useState<Info>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [approved, setApproved] = useState(false)
  const files = useMemo(
    () => new Set(attachmentRefs(text, project.slug).map((f) => f.path)).size,
    [text, project.slug],
  )
  const target = choice?.project.slug === slug ? choice : undefined
  const isPublic = target?.project.visibility === "public"
  const allowed = !!target && mayEdit(target.role)
  useEffect(() => {
    const ctrl = new AbortController()
    setError("")
    setApproved(false)
    request<Info>(projectAPI(slug, "/info"), "GET", undefined, { signal: ctrl.signal })
      .then(setChoice)
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(errorText(e))
      })
    return () => ctrl.abort()
  }, [slug])
  const copy = async () => {
    if (!allowed || busy || (isPublic && !approved)) return
    setError("")
    setBusy(true)
    try {
      const version = await save()
      const made = await request<Summary>(projectAPI(slug, "/duplicate"), "POST", {
        source: project.slug,
        pageId: page.id,
        version,
        visibility: target.project.visibility,
      })
      local.set("project:" + session.user.id, slug)
      close()
      go(pageURL(slug, made.path))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="別のプロジェクトに複製"
      className="small"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="dialog-body flow">
        <div>
          <h3>{page.title}</h3>
          <p>
            本文とこのプロジェクトの添付ファイル {files}{" "}
            件を複製します。変更履歴は含まれません。ページリンクは複製先で同じ名前のページにつながります。
          </p>
        </div>
        <label>
          複製先
          <select data-focus value={slug} onChange={(e) => setSlug(e.target.value)} disabled={busy}>
            {projects.map((p) => (
              <option value={p.slug} key={p.slug}>
                {p.name} （/{p.slug}）
              </option>
            ))}
          </select>
        </label>
        {target && (
          <div>
            {isPublic ? (
              <p className="warning">
                <Globe2 size={15} /> 複製先は公開中です。誰でも本文と添付ファイルを閲覧できます。
              </p>
            ) : (
              <p>
                <LockKeyhole size={15} /> 複製先のメンバーだけが閲覧できます。
              </p>
            )}
            {allowed && isPublic && (
              <label>
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(e) => setApproved(e.target.checked)}
                  disabled={busy}
                />
                複製する内容を公開してよいことを確認しました
              </label>
            )}
            {!allowed && <InlineError message="このプロジェクトには書き込めません。" />}
          </div>
        )}
        {!target && !error && <Loading />}
        <InlineError message={error} />
      </div>
      <div className="dialog-footer">
        <button className="btn" onClick={close} disabled={busy}>
          キャンセル
        </button>
        <button
          className="btn primary"
          disabled={!allowed || busy || (isPublic && !approved)}
          onClick={() => void copy()}
        >
          <Copy />
          {busy ? "複製中…" : "複製して開く"}
        </button>
      </div>
    </Modal>
  )
}
