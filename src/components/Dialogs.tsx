import { lazy, Suspense, useEffect, useState } from "react"
import { Activity as Pulse, ArrowRight, Check, FilePlus2, RotateCcw, Trash2 } from "lucide-react"
import {
  isAdmin,
  mayEdit,
  maxFileBytes,
  pageURL,
  reservedSlugs,
  slugPattern,
  type Activity,
  type ProjectRef,
  type Session,
  type Summary,
} from "../../shared/types"
import { useApp, type Dialog } from "../context"
import { avatarURL, errorText, projectAPI, request } from "../api"
import { go, setProject } from "../router"
import { Avatar, Empty, InlineError, Loading, Modal, Time } from "./ui"
import { Tokens } from "./Tokens"
import { Account } from "./Account"
import { ArchivedProjects } from "./Admin"
import EditorPreferences from "./Preferences"
import Settings from "./Settings"
import "./dialogs.css"
const Graph = lazy(() => import("./Graph"))

export default function Dialogs({ name }: { name: Dialog }) {
  const { open, session, updateSession } = useApp()
  switch (name) {
    case "login":
      return <Account close={() => open(null)} session={session} updateSession={updateSession} />
    case "profile":
      return <Profile />
    case "preferences":
      return <EditorPreferences />
    case "tokens":
      return <Tokens />
    case "project":
      return <NewProject />
    case "archived":
      return <ArchivedProjects />
    case "activity":
    case "trash":
      return <Stream tab={name} />
    case "help":
      return <Help />
    case "graph":
      return (
        <Suspense fallback={null}>
          <Graph />
        </Suspense>
      )
    default:
      return <Settings initial={name} />
  }
}

function Profile() {
  const { session, updateSession, open, refresh, notice } = useApp()
  const [name, setName] = useState(session.user.name)
  const [avatar, setAvatar] = useState(session.user.avatar)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const next = await request<Session>("/api/session", "PATCH", { name, avatar })
      updateSession(next)
      await refresh()
      open(null)
      notice("プロフィールを更新しました")
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="プロフィール設定" close={() => open(null)} className="small">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="dialog-body flow">
          <label>
            表示名
            <input
              data-focus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={32}
            />
          </label>
          <div>
            <h3>アイコン</h3>
            <div className="avatar-options">
              {Array.from({ length: 8 }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={"アイコン " + (i + 1)}
                  aria-pressed={avatar === i}
                  onClick={() => setAvatar(i)}
                >
                  <img className="avatar" src={avatarURL(i)} alt="" width="48" height="48" />
                  {avatar === i && <Check size={15} />}
                </button>
              ))}
            </div>
          </div>
          <p>
            ページ内で <kbd>Ctrl</kbd> + <kbd>I</kbd> を押すと、選んだアイコンを挿入できます。
          </p>
          <InlineError message={error} />
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn" onClick={() => open(null)}>
            キャンセル
          </button>
          <button className="btn primary" disabled={busy || !name.trim() || /[\[\]]/.test(name)}>
            保存する
          </button>
        </div>
      </form>
    </Modal>
  )
}

function NewProject() {
  const { session, updateSession, open, notice } = useApp()
  const [name, setName] = useState("")
  const [slug, setSlug] = useState("")
  const [fallback] = useState(() => "project-" + crypto.randomUUID().slice(0, 8))
  const [samples, setSamples] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const derived = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  const actual = slug || (slugPattern.test(derived) ? derived : fallback)
  const allowed =
    slugPattern.test(actual) && !reservedSlugs.includes(actual) && !actual.startsWith("notes-")
  const save = async () => {
    setBusy(true)
    setError("")
    try {
      const result = await request<ProjectRef>("/api/projects", "POST", { name, slug: actual, samples })
      updateSession({ ...session, projects: [result, ...session.projects] })
      open(null)
      setProject(session.user.id, actual)
      notice("プロジェクトを作成しました")
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="新しいプロジェクト" className="small" close={() => open(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="dialog-body flow">
          <label>
            プロジェクト名
            <input
              data-focus
              required
              placeholder="例　チームのノート"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={64}
            />
          </label>
          <div>
            <label>
              URL
              <input
                placeholder={actual}
                aria-label="プロジェクトURL"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                maxLength={48}
                spellCheck={false}
              />
            </label>
            <p className="field-note">
              {location.origin}/{actual}
            </p>
            {!allowed && (
              <p className="danger-text">
                使用可能な半角英数字とハイフンで3〜48文字のURLを入力してください。
              </p>
            )}
          </div>
          <label>
            <input type="checkbox" checked={samples} onChange={(e) => setSamples(e.target.checked)} />
            サンプルページを追加する
          </label>
          <p>
            新しいプロジェクトは非公開です。作成後にメンバーを招待したり、プロジェクトを公開したりできます。
          </p>
          <InlineError message={error} />
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn" onClick={() => open(null)}>
            キャンセル
          </button>
          <button className="btn primary" disabled={busy || !name.trim() || !allowed}>
            <FilePlus2 />
            作成する
          </button>
        </div>
      </form>
    </Modal>
  )
}
const labels: Record<Activity["type"], string> = {
  create: "作成",
  edit: "編集",
  delete: "削除",
  restore: "復元",
  pin: "ピン留め",
  unpin: "ピン留めを解除",
  lock: "ロック",
  unlock: "ロックを解除",
  import: "インポート",
  revert: "以前の版を復元",
}

function Stream({ tab }: { tab: "activity" | "trash" }) {
  const {
    data: { role, project },
    upsert,
    index,
    who,
    notice,
    open,
  } = useApp()
  const [events, setEvents] = useState<Activity[]>()
  const [deleted, setDeleted] = useState<Summary[]>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const url = projectAPI(project.slug)
  useEffect(() => {
    let active = true
    setError("")
    Promise.all([request<Activity[]>(url + "/activity"), request<Summary[]>(url + "/trash")])
      .then(([events, trash]) => {
        if (active) {
          setEvents(events)
          setDeleted(trash)
        }
      })
      .catch((e) => setError(errorText(e)))
    return () => {
      active = false
    }
  }, [url, tab])
  async function restore(pageId: string) {
    setBusy(true)
    try {
      const page = await request<Summary>(url + "/pages/" + pageId + "/restore", "POST")
      upsert(page)
      open(null)
      notice("「" + page.title + "」を復元しました")
      go(pageURL(project.slug, page.path))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="ストリーム" close={() => open(null)} className="stream-dialog">
      <nav className="dialog-tabs">
        <button onClick={() => open("activity")} aria-pressed={tab === "activity"}>
          <Pulse size={15} />
          更新履歴
        </button>
        <button onClick={() => open("trash")} aria-pressed={tab === "trash"}>
          <Trash2 size={15} />
          最近削除したページ
        </button>
      </nav>
      <div className="dialog-body">
        <InlineError message={error} />
        {(!events || !deleted) && !error && <Loading />}
        {tab === "activity" ? (
          events?.length === 0 ? (
            <Empty icon={<Pulse />} title="まだ更新がありません" />
          ) : (
            events?.map((e) => {
              const page = index.byId.get(e.pageId)
              const user = who(e.user)
              return (
                <button
                  className="stream-row"
                  key={e.id}
                  disabled={!page && !deleted?.some((p) => p.id === e.pageId)}
                  onClick={() => {
                    if (!page) {
                      open("trash")
                      return
                    }
                    go(pageURL(project.slug, page.path))
                    open(null)
                  }}
                >
                  <Avatar user={user} size={32} />
                  <span>
                    <b>{e.title}</b>
                    <small>
                      {user.name} が{labels[e.type]}しました
                    </small>
                  </span>
                  <Time time={e.time} />
                  <ArrowRight size={15} />
                </button>
              )
            })
          )
        ) : deleted?.length === 0 ? (
          <Empty icon={<Trash2 />} title="削除されたページはありません" />
        ) : (
          deleted?.map((p) => (
            <div className="stream-row" key={p.id}>
              <Trash2 size={18} />
              <span>
                <b>{p.title}</b>
                <small>
                  <Time time={p.deleted} />
                  に削除
                </small>
              </span>
              {mayEdit(role, p.locked) && (
                <button className="btn slim" disabled={busy} onClick={() => void restore(p.id)}>
                  <RotateCcw />
                  復元
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </Modal>
  )
}
function Help() {
  const {
    open,
    data: { role },
  } = useApp()
  return (
    <Modal title="使い方・ショートカット" close={() => open(null)}>
      <div className="dialog-body flow help-dialog">
        <div>
          <h3>ページをつなげる</h3>
          <p>
            ページ内をクリックすると編集できます。入力した内容は自動保存されます。リンク先がまだない言葉はオレンジ色、すでにページがある言葉は青色です。
          </p>
        </div>
        <div className="help-grid">
          {[
            ["[ページ名]　#タグ", "ページ間リンク"],
            ["[ページ名.icon]", "ページの最初の画像をアイコン表示"],
            ["[* 太字]　[*** 大きい文字]", "強調と文字サイズ"],
            ["[/ 斜体]　[- 打ち消し]", "文字の装飾"],
            ["[タイトル https://…]", "外部リンク"],
            ["[画像のURL]", "画像、動画の埋め込み"],
            ["`コード`　[$ x^2]", "インラインコードと数式"],
            ["code:main.ts", "次の行を字下げしてコードを記述"],
            ["code:mermaid　code:tex", "図や複数行の数式"],
            ["table:表の名前", "字下げ後にタブ区切りの行を入力"],
            ["Ctrl / ⌘ + G", "ページを検索"],
            ["Ctrl / ⌘ + E", "編集に移動"],
            ["Tab / Shift + Tab", "字下げを増減・リンク候補を選択"],
            ["Ctrl + 矢印", "選択した行を移動"],
            ["Alt + 矢印", "下の階層を含めて移動"],
            ["Ctrl + I", "自分のアイコンを挿入"],
            ["Alt + T", "日時を挿入、再入力で形式を変更"],
            ["Ctrl / ⌘ + Z", "自分の編集を取り消す"],
            ["Escape", "編集中の行を整形表示"],
          ].map(([key, value]) => (
            <div key={key}>
              <code>{key}</code>
              <span>{value}</span>
            </div>
          ))}
        </div>
        <p>
          画像やファイルを本文にドラッグするか貼り付けるとアップロードできます。1ファイルの上限は
          {maxFileBytes / 1024 / 1024} MBです。
        </p>
        {isAdmin(role) && (
          <button className="text-button" onClick={() => open("members")}>
            メンバーを招待して一緒に編集する <ArrowRight size={15} />
          </button>
        )}
        <hr />
        <p>
          Nodica
          に書いたノートは、この環境のプロジェクトに保存されます。ほかのサービスのノートを移すには、プロジェクト設定の「ページデータ」から
          JSON を取り込めます。
        </p>
      </div>
    </Modal>
  )
}
