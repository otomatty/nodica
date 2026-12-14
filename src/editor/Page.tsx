import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import * as Y from "yjs"
import {
  AlertTriangle,
  ArrowLeft,
  Bold,
  Brackets,
  Camera,
  Check,
  ChevronRight,
  Clipboard,
  CloudCheck,
  CloudOff,
  Code2,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  FilePlus2,
  FileText,
  History,
  IndentDecrease,
  IndentIncrease,
  Info,
  Italic,
  Link2,
  ListTree,
  LoaderCircle,
  LockKeyhole,
  LockKeyholeOpen,
  MonitorPlay,
  Paperclip,
  PenLine,
  Pin,
  PinOff,
  Share2,
  Shuffle,
  Strikethrough,
  Trash2,
  Upload,
  X,
} from "lucide-react"
import { indexPage, pageKey, parseDocument, splitAnchor } from "../../shared/notation"
import { isAdmin, mayEdit, maxFileBytes, pageURL, type Summary } from "../../shared/types"
import { ApiError, copyText, downloadBlob, errorText, local, projectAPI, request } from "../api"
import { useApp } from "../context"
import { go, normalClick } from "../router"
import {
  Avatar,
  Confirm,
  Empty,
  fullTime,
  IconButton,
  Loading,
  MenuItem,
  Modal,
  Popover,
  Time,
} from "../components/ui"
import { indent, insert, wrap } from "./commands"
import { useDocument, useEditor } from "./useEditor"
import { Related, relatedIds } from "./Related"
import type { RenderContext } from "./rich"
import "./page.css"

const PageHistory = lazy(() => import("./History"))
const Drawing = lazy(() => import("./Drawing"))
const Duplicate = lazy(() => import("./Duplicate"))
const Presentation = lazy(() => import("./Presentation"))
type Panel =
  "duplicate" | "history" | "drawing" | "present" | "delete" | "info" | "split" | "toc" | "share"
type HoverLine = { id: string; top: number; index: number }
type LinkHover = { page: Summary; top: number; left: number }

export default function Page({ page }: { page: Summary }) {
  const app = useApp()
  const {
    session,
    data: { role, project, members },
    index,
    who,
    route,
    notice,
    openLink,
    upsert,
    create,
    pin,
  } = app
  const { sync, error, status, previous, stamps, visitors, retry } = useDocument(page)
  const [text, setText] = useState("")
  const later = useDeferredValue(text)
  const links = useMemo(() => (later ? indexPage(later).links : page.links), [later, page.links])
  const [panel, setPanel] = useState<Panel>()
  const [zoom, setZoom] = useState("")
  const [hoverLine, setHoverLine] = useState<HoverLine>()
  const hoverTimer = useRef(0)
  const [linkPreview, setLinkPreview] = useState<LinkHover>()
  const [splitTitle, setSplitTitle] = useState("")
  const [splitText, setSplitText] = useState("")
  const selectedText = useRef({ from: 0, to: 0 })
  const [dots, setDots] = useState(local.get("dots") !== "0")
  const [uploading, setUploading] = useState(false)
  const [oldTitle, setOldTitle] = useState(page.path)
  const uploader = useRef<HTMLInputElement>(null)
  const parent = useRef<HTMLDivElement>(null)
  const url = projectAPI(project.slug, "/pages/" + page.id)
  const editable = mayEdit(role, page.locked)
  const close = () => setPanel(undefined)
  const context: RenderContext = {
    slug: project.slug,
    index,
    path: page.path,
    stamps,
    profiles: members.map((m) => (m.id === session.user.id ? session.user : m)),
    previous,
    anchor: route.anchor,
    dots,
    editable,
  }
  const { editor, selection } = useEditor({
    sync,
    parent,
    page,
    context,
    visitors,
    text: setText,
    upload: (files, pos) => void upload(files, pos),
  })
  const author = who(page.editedBy)
  const returnHome = () => go(pageURL(project.slug))
  const titleChanged =
    pageKey(oldTitle) !== pageKey(page.path) &&
    editable &&
    !oldTitle.startsWith("無題のページ") &&
    app.data.pages.some((other) => other.links.some((link) => pageKey(link) === pageKey(oldTitle)))
  const save = async () => {
    const ok = await sync?.flush()
    if (!ok) throw new ApiError(503, "未保存の編集があります。接続を確認してから再試行してください。")
  }
  useEffect(() => {
    const esc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLinkPreview(undefined)
    }
    window.addEventListener("keydown", esc)
    return () => {
      window.removeEventListener("keydown", esc)
      clearTimeout(hoverTimer.current)
    }
  }, [])
  async function action(fn: () => Promise<void>) {
    try {
      await fn()
    } catch (e) {
      notice(errorText(e), true)
    }
  }
  async function upload(files: File[], pos?: number) {
    const view = editor.current
    if (!view || !editable || !sync || !files.length) return
    setUploading(true)
    let at = pos ?? view.state.selection.main.head
    if (view.state.doc.lineAt(at).number === 1) at = view.state.doc.length
    const relative = Y.createRelativePositionFromTypeIndex(sync.content, at)
    try {
      const lines = []
      for (const file of files) {
        if (file.size > maxFileBytes) throw new ApiError(413, "1ファイルは10 MB以内にしてください。")
        const result = await request<{ url: string; type: string; name: string }>(
          projectAPI(project.slug, "/files?name=" + encodeURIComponent(file.name)),
          "POST",
          file,
        )
        const label = result.type.startsWith("application/")
          ? result.name.replace(/[\[\]]/g, "") + " "
          : ""
        lines.push("[" + label + result.url + "]")
      }
      if (!editor.current) return
      const to =
        Y.createAbsolutePositionFromRelativePosition(relative, sync.doc)?.index ?? view.state.doc.length
      const line = view.state.doc.lineAt(to)
      const addition =
        (line.number === 1 || (to !== line.from && line.text.trim()) ? "\n" : "") +
        lines.join("\n") +
        "\n"
      insert(view, addition, to, to)
      notice("ファイルを追加しました")
    } catch (e) {
      notice(errorText(e), true)
    } finally {
      setUploading(false)
    }
  }
  function copyLink(anchor = "", readable = false) {
    const base = location.origin + pageURL(project.slug, page.path)
    void action(async () => {
      await copyText((readable ? decodeURI(base) : base) + (anchor ? "#" + anchor : ""))
      notice(anchor ? "行へのリンクをコピーしました" : "リンクをコピーしました")
    })
  }
  async function updateLinks() {
    await save()
    const r = await request<{ count: number }>(url + "/rewrite", "POST", { from: oldTitle })
    setOldTitle(page.path)
    await app.refresh()
    notice(r.count + "件のページのリンクを更新しました")
  }
  async function lock() {
    await save()
    const changed = await request<Summary>(url + "/lock", "POST", { value: !page.locked })
    upsert(changed)
    notice(changed.locked ? "管理者のみ編集できるようにしました" : "編集ロックを解除しました")
  }
  async function remove() {
    await save()
    const deleted = await request<Summary>(url, "DELETE")
    upsert(deleted)
    returnHome()
    notice("ページを削除しました。最近削除したページから復元できます")
  }
  function split() {
    if (!selection || !editor.current) return
    selectedText.current = selection
    const source = editor.current.state.sliceDoc(selection.from, selection.to)
    setSplitText(source)
    setSplitTitle(
      source
        .trim()
        .split("\n")[0]
        .replace(/[\[\]]/g, "")
        .slice(0, 80),
    )
    setPanel("split")
  }
  async function doSplit() {
    if (!editor.current) return
    const view = editor.current
    const { from, to } = selectedText.current
    if (view.state.sliceDoc(from, to) !== splitText)
      throw new ApiError(409, "選択箇所が変更されました。もう一度選択してください。")
    const title = splitTitle.trim()
    if (index.byName.has(pageKey(title)))
      throw new ApiError(409, "同じタイトルのページがすでにあります。")
    const body = splitText.trim().startsWith(title)
      ? splitText.trim().slice(title.length).trimStart()
      : splitText
    const result = await request<{ page: Summary }>(projectAPI(project.slug, "/pages"), "POST", {
      text: title + "\n" + body + "\n\n[" + page.path + "]",
    })
    upsert(result.page)
    if (view.state.sliceDoc(from, to) === splitText) insert(view, "[" + result.page.path + "]", from, to)
    close()
    notice("「" + result.page.path + "」に切り出しました")
  }
  async function exportAI(hops: 1 | 2, filtered?: string[]) {
    await save()
    const ids = filtered ? [page.id, ...filtered] : relatedIds(index, { ...page, links }, hops)
    const pages: { title: string; lines: string[] }[] = []
    // Batch ids to keep the request URL short even for large link graphs.
    for (let start = 0; start < ids.length; start += 100) {
      const data = await request<{ pages: typeof pages }>(
        projectAPI(project.slug, "/export?ids=" + ids.slice(start, start + 100).join(",")),
      )
      pages.push(...data.pages)
    }
    const result = pages
      .sort((a, b) => Number(b.title === page.title) - Number(a.title === page.title))
      .map((p) => "# " + p.title + "\n" + p.lines.slice(1).join("\n"))
      .join("\n\n---\n\n")
    downloadBlob(page.title + "-" + (filtered ? "filtered" : hops + "hop") + ".txt", result)
  }
  function setBody() {
    const view = editor.current
    if (view && route.body)
      insert(view, (text.endsWith("\n") ? "" : "\n") + route.body, text.length, text.length)
    go(route.path, true, false)
  }
  const jump = (line: number) => {
    close()
    const stamp = stamps[line - 1]
    if (stamp) go(route.path + "#" + stamp.id, false, false)
  }
  function hoverAnchor(a: HTMLElement) {
    clearTimeout(hoverTimer.current)
    const name = a.dataset.page
    if (!name) return
    const linked = index.byName.get(pageKey(splitAnchor(name).title))
    if (!linked || linked.id === page.id) return
    const rect = a.getBoundingClientRect()
    hoverTimer.current = window.setTimeout(
      () =>
        setLinkPreview({
          page: linked,
          top: rect.bottom + 9,
          left: Math.min(rect.left, window.innerWidth - 286),
        }),
      390,
    )
  }
  function leaveLink() {
    clearTimeout(hoverTimer.current)
    hoverTimer.current = window.setTimeout(() => setLinkPreview(undefined), 120)
  }
  const pageMenu = (
    <Popover label="ページメニュー" className="page-menu" button={<Ellipsis size={21} />}>
      <MenuItem icon={<Link2 />} onClick={() => copyLink()}>
        リンクをコピー
      </MenuItem>
      <MenuItem icon={<Clipboard />} onClick={() => copyLink("", true)}>
        日本語のリンクをコピー
      </MenuItem>
      {editable && (
        <>
          <hr />
          <MenuItem icon={<Upload />} onClick={() => uploader.current?.click()}>
            ファイルをアップロード
          </MenuItem>
          <MenuItem icon={<PenLine />} onClick={() => setPanel("drawing")}>
            お絵描き
          </MenuItem>
          <MenuItem
            icon={<Copy />}
            onClick={() =>
              void create(page.title + " のコピー", text.split("\n").slice(1).join("\n"), false)
            }
          >
            ページを複製
          </MenuItem>
          {session.projects.some((p) => p.slug !== project.slug) && (
            <MenuItem icon={<FilePlus2 />} onClick={() => setPanel("duplicate")}>
              別のプロジェクトに複製
            </MenuItem>
          )}
          <MenuItem icon={page.pinned ? <PinOff /> : <Pin />} onClick={() => void pin(page)}>
            {page.pinned ? "ピン留めを解除" : "ホームにピン留め"}
          </MenuItem>
        </>
      )}
      <hr />
      <MenuItem icon={<Info />} onClick={() => setPanel("info")}>
        ページ情報
      </MenuItem>
      <MenuItem icon={<ListTree />} onClick={() => setPanel("toc")}>
        アウトライン
      </MenuItem>
      {role !== "guest" && (
        <MenuItem icon={<History />} onClick={() => setPanel("history")}>
          変更履歴
        </MenuItem>
      )}
      <MenuItem icon={<MonitorPlay />} onClick={() => setPanel("present")}>
        プレゼンテーション
      </MenuItem>
      <MenuItem
        icon={<Eye />}
        onClick={() => {
          setDots(!dots)
          local.set("dots", dots ? "0" : "1")
        }}
      >
        {dots ? "箇条書きの点を隠す" : "箇条書きの点を表示"}
      </MenuItem>
      <MenuItem
        icon={<Shuffle />}
        onClick={() => {
          const rest = app.data.pages.filter((p) => p.id !== page.id)
          if (rest.length) openLink(rest[Math.floor(Math.random() * rest.length)].path)
          else notice("ほかのページがありません")
        }}
      >
        ランダムなページ
      </MenuItem>
      <hr />
      <MenuItem icon={<FileText />} onClick={() => downloadBlob(page.title + ".txt", text)}>
        テキストを保存
      </MenuItem>
      {mayEdit(role) && (
        <>
          <MenuItem icon={<Download />} onClick={() => void action(() => exportAI(1))}>
            AI用に出力（1 hop）
          </MenuItem>
          <MenuItem icon={<Download />} onClick={() => void action(() => exportAI(2))}>
            AI用に出力（2 hop）
          </MenuItem>
        </>
      )}
      {isAdmin(role) && (
        <>
          <hr />
          <MenuItem
            icon={page.locked ? <LockKeyholeOpen /> : <LockKeyhole />}
            onClick={() => void action(lock)}
          >
            {page.locked ? "ロックを解除" : "編集をロック"}
          </MenuItem>
        </>
      )}
      {editable && (
        <MenuItem icon={<Trash2 />} danger onClick={() => setPanel("delete")}>
          ページを削除
        </MenuItem>
      )}
    </Popover>
  )
  if (error)
    return (
      <Empty icon={<AlertTriangle />} title={error}>
        <button className="btn primary" onClick={retry}>
          もう一度読み込む
        </button>
        <button className="text-button" onClick={returnHome}>
          一覧へ戻る
        </button>
      </Empty>
    )
  if (!sync) return <Loading />
  const visibleLine = hoverLine && stamps[hoverLine.index]
  return (
    <main className="page-layout">
      <input
        hidden
        style={{ display: "none" }}
        type="file"
        multiple
        aria-label="ファイルを選択"
        ref={uploader}
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []))
          e.target.value = ""
        }}
      />
      <div className="page-actions">
        <button className="page-back" onClick={returnHome}>
          <ArrowLeft size={18} />
          ページ一覧
        </button>
        <div className="save-area" role="status" title={status.message}>
          {!editable ? (
            <>
              <LockKeyhole />
              閲覧のみ
            </>
          ) : uploading ? (
            <>
              <LoaderCircle className="spin" />
              アップロード中
            </>
          ) : status.state === "saved" ? (
            <>
              <CloudCheck />
              保存済み
            </>
          ) : status.state === "saving" ? (
            <>
              <LoaderCircle className="spin" />
              保存中
            </>
          ) : (
            <button className="text-button warning" onClick={() => void sync.flush()}>
              <CloudOff />
              再試行
            </button>
          )}
        </div>
        <div className="page-tools">
          {!!visitors.length && (
            <div className="visitors" title={visitors.map((v) => v.name).join("、") + " が閲覧中"}>
              {visitors.slice(0, 5).map((v) => (
                <Avatar key={v.connection} user={v} size={27} />
              ))}
            </div>
          )}
          {editable && (
            <IconButton
              label={page.pinned ? "ピン留めを解除" : "ピン留め"}
              className={page.pinned ? "accent" : ""}
              onClick={() => void pin(page)}
            >
              <Pin fill={page.pinned ? "currentColor" : "none"} />
            </IconButton>
          )}
          {role !== "guest" && (
            <IconButton label="変更履歴" onClick={() => setPanel("history")}>
              <History />
            </IconButton>
          )}
          <IconButton label="共有" onClick={() => setPanel("share")}>
            <Share2 />
          </IconButton>
          {pageMenu}
        </div>
      </div>
      {status.message && (
        <div className="page-alert">
          <CloudOff />
          {status.message}
          <button className="text-button" onClick={() => downloadBlob(page.title + ".txt", text)}>
            本文を保存
          </button>
        </div>
      )}
      {editable && route.body && (
        <div className="page-alert">
          <span>
            URLの本文を追加しますか？
            <br />
            {route.body.slice(0, 120)}
          </span>
          <button className="btn primary slim" onClick={setBody}>
            追加する
          </button>
          <IconButton label="キャンセル" onClick={() => go(route.path, true, false)}>
            <X />
          </IconButton>
        </div>
      )}
      {titleChanged && (
        <div className="page-alert">
          <span>「{oldTitle}」を参照するリンクがあります。</span>
          <button className="btn slim" onClick={() => void action(updateLinks)}>
            リンクを更新
          </button>
          <IconButton label="閉じる" onClick={() => setOldTitle(page.path)}>
            <X />
          </IconButton>
        </div>
      )}
      <section
        className="paper"
        aria-label={page.title}
        onMouseLeave={() => setHoverLine(undefined)}
        onMouseMove={(e) => {
          const row = (e.target as Element).closest<HTMLElement>(".cm-line[data-id]")
          if (!row || hoverLine?.id === row.dataset.id) return
          setHoverLine({
            id: row.dataset.id!,
            index: Number(row.dataset.row) - 1,
            top: row.getBoundingClientRect().top - e.currentTarget.getBoundingClientRect().top,
          })
        }}
      >
        <div
          className="editor-shell"
          ref={parent}
          onMouseDownCapture={(e) => {
            if ((e.target as HTMLElement).closest("a,button") && !e.altKey) e.preventDefault()
          }}
          onClick={(e) => {
            const target = e.target as HTMLElement
            const link = target.closest<HTMLElement>("a,button")
            if (!link || e.altKey) {
              if (link) e.preventDefault()
              return
            }
            if (link.dataset.page && normalClick(e)) {
              e.preventDefault()
              openLink(link.dataset.page)
            }
            if (link.dataset.zoom && normalClick(e)) {
              e.preventDefault()
              setZoom(link.dataset.zoom)
            }
            if (link.dataset.copy !== undefined) {
              void action(async () => {
                await copyText(link.dataset.copy!)
                notice("コードをコピーしました")
              })
            }
          }}
          onMouseOver={(e) => {
            const a = (e.target as Element).closest<HTMLElement>("a[data-page]")
            if (a) hoverAnchor(a)
          }}
          onMouseOut={(e) => {
            if ((e.target as Element).closest("a[data-page]")) leaveLink()
          }}
        />
        {visibleLine && hoverLine && (
          <button
            className="line-stamp"
            style={{ top: hoverLine.top }}
            title={
              who(visibleLine.user).name +
              " · " +
              fullTime(visibleLine.updated) +
              " ／ クリックで行リンクをコピー"
            }
            onClick={() => copyLink(visibleLine.id)}
          >
            <Link2 size={14} />
            <Time time={visibleLine.updated} />
          </button>
        )}
        <footer className="paper-foot">
          <button className="page-author" onClick={() => setPanel("info")}>
            <Avatar user={author} size={23} />
            {author.name} が<Time time={page.updated} /> に更新
          </button>
          {editable && (
            <div className="paper-buttons">
              <IconButton label="画像・ファイルを挿入" onClick={() => uploader.current?.click()}>
                <Paperclip />
              </IconButton>
              <IconButton label="お絵描き" onClick={() => setPanel("drawing")}>
                <PenLine />
              </IconButton>
              <IconButton label="書き方を確認" onClick={() => app.open("help")}>
                <Brackets />
              </IconButton>
            </div>
          )}
        </footer>
      </section>
      {editable && (
        <div className="mobile-edit-tools" onMouseDown={(e) => e.preventDefault()}>
          <IconButton label="字下げを戻す" onClick={() => editor.current && indent(editor.current, -1)}>
            <IndentDecrease />
          </IconButton>
          <IconButton label="字下げ" onClick={() => editor.current && indent(editor.current, 1)}>
            <IndentIncrease />
          </IconButton>
          <IconButton
            label="リンクを挿入"
            onClick={() => editor.current && wrap(editor.current, "[", "]")}
          >
            <Brackets />
          </IconButton>
          <IconButton label="強調" onClick={() => editor.current && wrap(editor.current, "[* ", "]")}>
            <Bold />
          </IconButton>
          <IconButton label="写真を追加" onClick={() => uploader.current?.click()}>
            <Camera />
          </IconButton>
        </div>
      )}
      <Related page={page} links={links} exportFiltered={(ids) => action(() => exportAI(2, ids))} />
      {selection && editor.current && !panel && (
        <div
          className="selection-tools"
          style={{ left: selection.left, top: selection.top }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {(
            [
              ["リンク", "[", "]", <Link2 />],
              ["強調", "[* ", "]", <Bold />],
              ["斜体", "[/ ", "]", <Italic />],
              ["打ち消し", "[- ", "]", <Strikethrough />],
              ["コード", "`", "`", <Code2 />],
            ] as const
          ).map(([label, left, right, icon]) => (
            <IconButton key={label} label={label} onClick={() => wrap(editor.current!, left, right)}>
              {icon}
            </IconButton>
          ))}
          <IconButton label="別のページに切り出す" onClick={split}>
            <FilePlus2 />
          </IconButton>
        </div>
      )}
      {linkPreview && (
        <button
          className="link-preview"
          style={{ left: linkPreview.left, top: linkPreview.top }}
          onMouseEnter={() => clearTimeout(hoverTimer.current)}
          onMouseLeave={leaveLink}
          onClick={() => openLink(linkPreview.page.path)}
        >
          {linkPreview.page.image && <img src={linkPreview.page.image} alt="" />}
          <strong>{linkPreview.page.title}</strong>
          <span>
            {linkPreview.page.preview
              .filter((p) => !p.includes(linkPreview.page.image || "\n"))
              .slice(0, 3)
              .join(" ")}
          </span>
        </button>
      )}
      {!!zoom && (
        <Modal close={() => setZoom("")} title="画像" className="lightbox">
          <div className="zoomed">
            <img src={zoom} alt="拡大表示" />
            <a href={zoom} target="_blank" rel="noreferrer">
              <ExternalLink size={16} />
              原寸で開く
            </a>
          </div>
        </Modal>
      )}
      {panel === "delete" && (
        <Confirm
          title="ページを削除しますか？"
          close={close}
          onConfirm={() => {
            close()
            void action(remove)
          }}
        >
          <p>
            「{page.title}」を削除します。プロジェクトメニューの「最近削除したページ」から復元できます。
          </p>
        </Confirm>
      )}
      {panel === "info" && (
        <Modal title="ページ情報" close={close} className="small">
          <dl className="dialog-body info-table">
            <dt>作成</dt>
            <dd>
              {who(page.createdBy).name} ・ {fullTime(page.created)}
            </dd>
            <dt>最終更新</dt>
            <dd>
              {author.name} ・ {fullTime(page.updated)}
            </dd>
            <dt>閲覧数</dt>
            <dd>{page.views.toLocaleString()} 回</dd>
            <dt>本文</dt>
            <dd>
              {page.lineCount} 行 ・ {page.charCount.toLocaleString()} 文字
            </dd>
            <dt>リンク元</dt>
            <dd>{index.inbound.get(pageKey(page.path))?.length ?? 0} ページ</dd>
            <dt>履歴</dt>
            <dd>バージョン {page.version}</dd>
          </dl>
        </Modal>
      )}
      {panel === "share" && (
        <Modal title="ページを共有" close={close} className="small">
          <div className="dialog-body flow">
            <h3>{page.title}</h3>
            <p>
              {project.visibility === "private"
                ? "このページはプロジェクトのメンバーだけが閲覧できます。"
                : "リンクを知っている人は誰でも閲覧できます。"}
            </p>
            <div className="input-group">
              <input
                readOnly
                aria-label="共有リンク"
                value={location.origin + pageURL(project.slug, page.path)}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="btn primary"
                onClick={() => {
                  copyLink()
                  close()
                }}
              >
                <Copy />
                コピー
              </button>
            </div>
            {isAdmin(role) && (
              <button
                className="text-button"
                onClick={() => {
                  close()
                  app.open("members")
                }}
              >
                メンバーを招待する <ChevronRight size={16} />
              </button>
            )}
          </div>
        </Modal>
      )}
      {panel === "split" && (
        <Modal title="別のページに切り出す" close={close} className="small">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void action(doSplit)
            }}
          >
            <div className="dialog-body flow">
              <label>
                新しいページのタイトル
                <input
                  data-focus
                  value={splitTitle}
                  onChange={(e) => setSplitTitle(e.target.value)}
                  maxLength={180}
                />
              </label>
              <p>選択した文章を新しいページに移動して、相互にリンクします。</p>
            </div>
            <div className="dialog-footer">
              <button type="button" className="btn" onClick={close}>
                キャンセル
              </button>
              <button className="btn primary" disabled={!splitTitle.trim() || /[\[\]]/.test(splitTitle)}>
                <Check />
                切り出す
              </button>
            </div>
          </form>
        </Modal>
      )}
      {panel === "toc" && (
        <Modal title="アウトライン" close={close}>
          <div className="dialog-body outline">
            {parseDocument(text).map((b) =>
              b.type === "title" || (b.type === "line" && b.indent === 0 && b.nodes.length > 0) ? (
                <button key={b.line} onClick={() => jump(b.line)}>
                  <span>{b.line}</span>
                  {text.split("\n")[b.line - 1]}
                </button>
              ) : null,
            )}
          </div>
        </Modal>
      )}
      <Suspense fallback={null}>
        {panel === "duplicate" && (
          <Duplicate
            page={page}
            text={text}
            close={close}
            save={async () => {
              await save()
              return sync.savedVersion
            }}
          />
        )}
        {panel === "history" && <PageHistory page={page} close={close} sync={sync} />}
        {panel === "drawing" && (
          <Drawing
            close={close}
            save={(file) => {
              close()
              void upload([file])
            }}
          />
        )}
        {panel === "present" && <Presentation text={text} context={context} close={close} />}
      </Suspense>
    </main>
  )
}
