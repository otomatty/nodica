import { useEffect, useMemo, useState } from "react"
import {
  ArrowDownWideNarrow,
  Check,
  ChevronDown,
  Clock3,
  CloudOff,
  Files,
  FileText,
  LayoutGrid,
  Link2,
  List,
  LockKeyhole,
  Pin,
  Plus,
  SearchX,
  Shuffle,
  X,
} from "lucide-react"
import { mayEdit, pageURL, type Summary, type Match, type ProjectRef } from "../../shared/types"
import { normalize, pageKey, parseDocument, searchTerms, type SyntaxNode } from "../../shared/notation"
import { useApp } from "../context"
import { draftPrefix, draftEvent, local, projectAPI, request } from "../api"
import { go, normalClick } from "../router"
import { Avatar, Empty, IconButton, Loading, MenuItem, Popover, Time } from "./ui"
import { useSearch } from "./Header"

function previewText(nodes: SyntaxNode[]): React.ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "link":
        return node.pathType === "root" ? null : (
          <span className="card-link" key={i}>
            {node.content || node.href}
          </span>
        )
      case "hashTag":
        return (
          <span className="card-link" key={i}>
            {node.raw}
          </span>
        )
      case "decoration":
      case "strong":
        return <b key={i}>{previewText(node.nodes)}</b>
      case "numberList":
      case "quote":
        return <span key={i}>{previewText(node.nodes)}</span>
      case "image":
      case "strongImage":
      case "icon":
      case "strongIcon":
        return null
      case "formula":
        return node.formula
      case "googleMap":
        return node.place
      default:
        return node.text
    }
  })
}

function Preview({ lines }: { lines: string[] }) {
  const blocks = useMemo(() => parseDocument(lines.join("\n"), false), [lines])
  return (
    <div className="preview-text">
      {blocks.map((line, i) => {
        if (line.type === "line")
          return (
            <div key={i} className={line.indent ? "card-bullet" : ""}>
              {previewText(line.nodes)}
            </div>
          )
        if (line.type === "codeBlock")
          return (
            <code key={i}>
              {line.fileName} {line.content}
            </code>
          )
        if (line.type === "table") return <b key={i}>{line.fileName}</b>
        return null
      })}
    </div>
  )
}
function FragmentMatch({ excerpt, query }: { excerpt: string; query: string }) {
  const terms = searchTerms(query)
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean)
  if (!escaped.length) return <>{excerpt}</>
  return (
    <>
      {excerpt
        .split(new RegExp("(" + escaped.join("|") + ")", "ig"))
        .map((s, i) => (terms.includes(normalize(s)) ? <mark key={i}>{s}</mark> : s))}
    </>
  )
}
export function PageCard({
  page,
  query = "",
  excerpt,
  compact = false,
}: {
  page: Summary
  query?: string
  excerpt?: string
  compact?: boolean
}) {
  const {
    data: { project, role },
    index,
    who,
    pin,
  } = useApp()
  const [failed, setFailed] = useState(false)
  const url = pageURL(project.slug, page.path)
  const media = page.image && !failed && !excerpt
  const inbound = index.inbound.get(pageKey(page.path)) ?? []
  const count = new Set([...page.links.map(pageKey), ...inbound.map((p) => pageKey(p.path))]).size
  const editable = mayEdit(role, page.locked)
  const author = who(page.editedBy)
  return (
    <article
      className={
        "page-card" +
        (media ? " with-image" : "") +
        (compact ? " compact" : "") +
        (page.pinned ? " is-pinned" : "")
      }
    >
      <a
        className="card-anchor"
        href={url}
        aria-label={page.title}
        onClick={(e) => {
          if (normalClick(e)) {
            e.preventDefault()
            go(url)
          }
        }}
      >
        {media ? (
          <div className="cover">
            <img
              src={page.image}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
            />
          </div>
        ) : (
          <div className="list-file">
            <FileText />
          </div>
        )}
        <div className="card-contents">
          <h3 title={page.title}>
            {page.locked && <LockKeyhole size={13} />}
            <FragmentMatch excerpt={page.title} query={query} />
          </h3>
          {(!media || !compact) &&
            (excerpt ? (
              <div className="preview-text">
                <FragmentMatch excerpt={excerpt} query={query} />
              </div>
            ) : (
              <Preview lines={page.preview} />
            ))}
        </div>
        {!compact && (
          <div className="card-footer">
            <div className="card-author">
              <Avatar user={author} size={21} />
              <span className="author-name">{author.name}</span>
              <Time time={page.updated} />
            </div>
            <div className="link-count" title={"関連リンク " + count + "件"}>
              <Link2 size={15} strokeWidth={1.9} />
              {count}
            </div>
          </div>
        )}
      </a>
      {!compact && (page.pinned > 0 || editable) && (
        <IconButton
          label={page.pinned ? "ピン留めを解除" : "ピン留め"}
          className="card-pin"
          disabled={!editable}
          onClick={() => void pin(page)}
        >
          <Pin size={16} strokeWidth={1.8} fill={page.pinned ? "currentColor" : "none"} />
        </IconButton>
      )}
    </article>
  )
}
function Drafts() {
  const {
    session,
    data: { project, pages, role },
  } = useApp()
  const [ids, setIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    const prefix = draftPrefix(session.user.id, project.slug)
    let timer = 0
    const check = () => {
      clearTimeout(timer)
      timer = window.setTimeout(
        () => setIds(new Set(local.keys(prefix).map((key) => key.slice(prefix.length).split(":")[0]))),
        400,
      )
    }
    check()
    window.addEventListener("storage", check)
    window.addEventListener(draftEvent, check)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("storage", check)
      window.removeEventListener(draftEvent, check)
    }
  }, [session.user.id, project.slug])
  const drafts = pages.filter((p) => ids.has(p.id) && mayEdit(role, p.locked))
  if (!drafts.length) return null
  return (
    <aside className="unsent" aria-label="未送信の編集">
      <CloudOff size={17} />
      <span>この端末に未送信の編集があります。ページを開くと同期します。</span>
      {drafts.map((p) => (
        <a
          href={pageURL(project.slug, p.path)}
          key={p.id}
          onClick={(e) => {
            if (normalClick(e)) {
              e.preventDefault()
              go(e.currentTarget.href)
            }
          }}
        >
          {p.title}
        </a>
      ))}
    </aside>
  )
}
const sorts = {
  updated: "更新日順",
  created: "作成日順",
  title: "タイトル順",
  views: "閲覧数順",
  links: "被リンク数順",
  me: "自分の更新順",
  random: "ランダム",
}
type Sort = keyof typeof sorts
export function Home() {
  const {
    data: { project, role, pages, visits, myEdits },
    route,
    index,
    create,
    session,
  } = useApp()
  const tab = route.tab
  const query = route.query
  const across = query && route.all
  const { found, rank, loading, error } = useSearch(across ? "" : query)
  const [list, setList] = useState(local.get("view") === "list")
  const [sort, setSort] = useState<Sort>(() => {
    const saved = local.get("order:" + project.slug) ?? ""
    return Object.hasOwn(sorts, saved) ? (saved as Sort) : "updated"
  })
  const [random, setRandom] = useState(0)
  const randomOrder = useMemo(
    () => new Map(pages.map((page) => [page.id, Math.random()])),
    [pages, random],
  )
  const [limit, setLimit] = useState(80)
  const [, redraw] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => redraw((c) => c + 1), 30000)
    return () => clearInterval(timer)
  }, [])
  const home = pageURL(project.slug)
  const pinned = pages.filter((p) => p.pinned > 0)
  const recent = pages.filter((p) => visits[p.id])
  const items = query ? found : tab === "pinned" ? pinned : tab === "recent" ? recent : pages.slice()
  if (!query)
    items.sort((a, b) => {
      if (tab === "recent") return visits[b.id] - visits[a.id]
      if (tab !== "pinned" && !!a.pinned !== !!b.pinned) return b.pinned - a.pinned
      if (a.pinned && b.pinned && (tab !== "pinned" || sort === "updated")) return b.pinned - a.pinned
      let diff = 0
      if (sort === "random") diff = randomOrder.get(a.id)! - randomOrder.get(b.id)!
      if (sort === "links")
        diff =
          (index.inbound.get(pageKey(b.path))?.length ?? 0) -
          (index.inbound.get(pageKey(a.path))?.length ?? 0)
      if (sort === "views") diff = b.views - a.views
      if (sort === "me") diff = (myEdits[b.id] ?? 0) - (myEdits[a.id] ?? 0)
      if (sort === "title") diff = a.title.localeCompare(b.title, "ja", { numeric: true })
      if (sort === "created") diff = b.created - a.created
      return diff || b.updated - a.updated
    })
  const selectView = (list: boolean) => {
    setList(list)
    local.set("view", list ? "list" : "grid")
  }
  const canCreate = mayEdit(role)
  const tabs = [
    { value: "", label: "すべてのページ", short: "すべて", icon: <Files /> },
    { value: "pinned", label: "ピン留め", short: "ピン留め", icon: <Pin /> },
    { value: "recent", label: "最近見たページ", short: "最近見た", icon: <Clock3 /> },
  ]
  return (
    <main className="home container">
      <div className="home-toolbar">
        {!query ? (
          <nav className="tabs" aria-label="表示するページ">
            {tabs.map((t) => (
              <a
                href={home + (t.value ? "?tab=" + t.value : "")}
                key={t.value}
                onClick={(e) => {
                  if (normalClick(e)) {
                    e.preventDefault()
                    go(e.currentTarget.href)
                    setLimit(80)
                  }
                }}
                aria-label={t.label}
                aria-current={tab === t.value ? "page" : undefined}
                className={tab === t.value ? "active" : ""}
              >
                {t.icon}
                <span className="tab-full">{t.label}</span>
                <span className="tab-short">{t.short}</span>
                {!t.value && <span className="tab-count">{pages.length}</span>}
              </a>
            ))}
          </nav>
        ) : (
          <div className="query-heading">
            <h1>「{query}」の検索結果</h1>
            {!across && <span className="tab-count">{items.length}</span>}
            <IconButton label="検索を終了" onClick={() => go(home)}>
              <X size={17} />
            </IconButton>
          </div>
        )}
        <div className="home-actions">
          {!query && tab !== "recent" && (
            <Popover
              label="並び替え"
              className="sort-menu"
              buttonClass="sort-trigger"
              button={
                <>
                  {sort === "random" ? <Shuffle /> : <ArrowDownWideNarrow />}
                  <span>{sorts[sort]}</span>
                  <ChevronDown className="sort-chevron" />
                </>
              }
            >
              <div className="menu-label">並び替え</div>
              {Object.entries(sorts).map(([key, name]) => (
                <MenuItem
                  key={key}
                  icon={
                    key === sort ? <Check className="accent" /> : <span className="placeholder-icon" />
                  }
                  onClick={() => {
                    setSort(key as Sort)
                    setRandom(random + 1)
                    local.set("order:" + project.slug, key)
                  }}
                >
                  {name}
                </MenuItem>
              ))}
            </Popover>
          )}
          {!across && (
            <div className="view-switch" role="group" aria-label="表示形式">
              <IconButton label="グリッド表示" aria-pressed={!list} onClick={() => selectView(false)}>
                <LayoutGrid size={17} strokeWidth={2.25} />
              </IconButton>
              <IconButton label="リスト表示" aria-pressed={list} onClick={() => selectView(true)}>
                <List size={19} />
              </IconButton>
            </div>
          )}
        </div>
      </div>
      <Drafts />
      {query && session.projects.length > 1 && (
        <div className="scope-switch" role="group" aria-label="検索範囲">
          <button aria-pressed={!across} onClick={() => go(home + "?q=" + encodeURIComponent(query))}>
            このプロジェクト
          </button>
          <button
            aria-pressed={!!across}
            onClick={() => go(home + "?q=" + encodeURIComponent(query) + "&scope=all")}
          >
            全プロジェクト
          </button>
        </div>
      )}
      {across ? (
        <AcrossProjects key={query} query={query} />
      ) : (
        <>
          {query && canCreate && !index.byName.has(pageKey(query)) && (
            <button className="create-from-query" onClick={() => void create(query)}>
              <Plus size={17} />「{query}」を新規作成
            </button>
          )}
          {items.length > 0 ? (
            <div className={list ? "page-list" : "page-grid"}>
              {items.slice(0, limit).map((p) => (
                <PageCard page={p} key={p.id} query={query} excerpt={rank.get(p.id)} />
              ))}
            </div>
          ) : loading ? (
            <Loading label="検索中" />
          ) : (
            <Empty
              icon={
                query ? (
                  <SearchX />
                ) : tab === "pinned" ? (
                  <Pin />
                ) : tab === "recent" ? (
                  <Clock3 />
                ) : (
                  <Files />
                )
              }
              title={
                error
                  ? "検索できませんでした"
                  : query
                    ? "一致するページがありません"
                    : tab === "pinned"
                      ? "ピン留めされたページはありません"
                      : tab === "recent"
                        ? "最近見たページはありません"
                        : "まだページがありません"
              }
            >
              {!query && !tab && canCreate ? (
                <button className="btn primary" onClick={() => void create()}>
                  <Plus size={18} />
                  最初のページを作成
                </button>
              ) : (
                <button className="btn" onClick={() => go(home)}>
                  すべてのページへ
                </button>
              )}
            </Empty>
          )}
          {items.length > limit && (
            <div className="more">
              <button className="btn" onClick={() => setLimit(limit + 80)}>
                さらに表示
              </button>
            </div>
          )}
        </>
      )}
    </main>
  )
}

type ProjectMatch = Match & { project: ProjectRef }
function AcrossProjects({ query }: { query: string }) {
  const { session } = useApp()
  const [results, setResults] = useState<ProjectMatch[]>([])
  const [loading, setLoading] = useState(true)
  const [failures, setFailures] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    const queue = [...session.projects]
    const matches: ProjectMatch[] = []
    async function searchNext() {
      while (queue.length && !ctrl.signal.aborted) {
        const project = queue.shift()!
        try {
          const response = await request<Match[]>(
            projectAPI(project.slug, "/search?q=" + encodeURIComponent(query)),
            "GET",
            undefined,
            { signal: ctrl.signal },
          )
          matches.push(...response.map((m) => ({ ...m, project })))
        } catch {
          if (!ctrl.signal.aborted) setFailures((f) => f + 1)
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, queue.length) }, searchNext)).then(() => {
      if (ctrl.signal.aborted) return
      setResults(matches.sort((a, b) => b.updated - a.updated))
      setLoading(false)
    })
    return () => ctrl.abort()
  }, [session.projects, query])
  if (loading) return <Loading label="プロジェクトを横断して検索中" />
  return (
    <section className="cross-search">
      {!!failures && <p className="warning">{failures} 件のプロジェクトを検索できませんでした。</p>}
      {!results.length ? (
        <Empty icon={<SearchX />} title="一致するページがありません" />
      ) : (
        <>
          <p>
            {new Set(results.map((r) => r.project.slug)).size} プロジェクトで {results.length}{" "}
            件見つかりました
          </p>
          <div className="page-list">
            {results.map((m) => (
              <a
                key={m.project.slug + m.id}
                href={pageURL(m.project.slug, m.path)}
                onClick={(e) => {
                  if (normalClick(e)) {
                    e.preventDefault()
                    local.set("project:" + session.user.id, m.project.slug)
                    go(e.currentTarget.href)
                  }
                }}
              >
                <span>
                  <b>
                    <FragmentMatch excerpt={m.title} query={query} />
                  </b>
                  <span className="cross-caption">{m.project.name}</span>
                  <Time time={m.updated} />
                </span>
                <div>
                  <FragmentMatch excerpt={m.excerpt} query={query} />
                </div>
              </a>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
