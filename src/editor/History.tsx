import { useEffect, useMemo, useState } from "react"
import { RotateCcw } from "lucide-react"
import { mayEdit, type DocumentData, type Revision, type Summary } from "../../shared/types"
import { lineDiff } from "../../shared/diff"
import { useApp } from "../context"
import { errorText, projectAPI, request } from "../api"
import { Avatar, Confirm, fullTime, InlineError, Loading, Modal } from "../components/ui"
import type { CollaborativeDocument } from "./sync"

export default function PageHistory({
  page,
  close,
  sync,
}: {
  page: Summary
  close: () => void
  sync: CollaborativeDocument
}) {
  const {
    who,
    data: { project, role },
    notice,
  } = useApp()
  const [versions, setVersions] = useState<Revision[]>([])
  const [version, setVersion] = useState(0)
  const [compare, setCompare] = useState(true)
  const [source, setSource] = useState<{ current: string; previous: string }>()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState("")
  const url = projectAPI(project.slug, "/pages/" + page.id)
  useEffect(() => {
    let present = true
    void sync
      .flush()
      .then(() => request<Revision[]>(url + "/history"))
      .then((results) => {
        if (present) {
          setVersions(results)
          setVersion(results[0].version)
        }
      })
      .catch((e) => setError(errorText(e)))
    return () => {
      present = false
    }
  }, [url, sync])
  useEffect(() => {
    if (!version) return
    let present = true
    setSource(undefined)
    const read = (v: number) =>
      v ? request<{ body: string }>(url + "/history/" + v).then((r) => r.body) : Promise.resolve("")
    Promise.all([read(version), read(version - 1)])
      .then(([current, previous]) => {
        if (present) setSource({ current, previous })
      })
      .catch((e) => setError(errorText(e)))
    return () => {
      present = false
    }
  }, [url, version])
  const diff = useMemo(() => (source ? lineDiff(source.previous, source.current) : []), [source])
  const restore = async () => {
    setConfirm(false)
    try {
      if (!(await sync.flush())) {
        setError("未送信の編集があります。")
        return
      }
      const data = await request<DocumentData>(url + "/revert", "POST", { version })
      sync.accept(data, page.path)
      close()
      notice("バージョン " + version + " を復元しました")
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <Modal title="ページの変更履歴" close={close} className="history-dialog">
      <div className="history-layout">
        <div className="history-nav">
          {versions.map((v, i) => {
            const user = who(v.editedBy)
            return (
              <button
                key={v.version}
                aria-pressed={v.version === version}
                onClick={() => setVersion(v.version)}
              >
                <Avatar user={user} size={23} />
                <span>
                  {fullTime(v.updated)}
                  <small>
                    {user.name} · v{v.version}
                    {i === 0 ? "（最新）" : ""}
                  </small>
                </span>
              </button>
            )
          })}
        </div>
        <div className="history-view">
          <InlineError message={error} />
          {!source && !error ? (
            <Loading />
          ) : compare ? (
            diff.map((line, i) => (
              <div className={"diff " + line.kind} key={i}>
                <span>{line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}</span>
                {line.text || " "}
              </div>
            ))
          ) : (
            <pre>{source?.current}</pre>
          )}
        </div>
      </div>
      <div className="dialog-footer">
        <label>
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
          前の版との差分
        </label>
        {mayEdit(role, page.locked) && (
          <button
            className="btn primary"
            disabled={!source || version === versions[0]?.version}
            onClick={() => setConfirm(true)}
          >
            <RotateCcw />
            この版に戻す
          </button>
        )}
      </div>
      {confirm && (
        <Confirm
          title="この版に戻しますか？"
          close={() => setConfirm(false)}
          danger={false}
          label="復元する"
          onConfirm={() => void restore()}
        >
          <p>現在の内容は履歴に残ります。バージョン {version} の内容を新しい編集として反映します。</p>
        </Confirm>
      )}
    </Modal>
  )
}
