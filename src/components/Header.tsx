import { useEffect, useRef, useState } from "react"
import {
  Activity,
  Archive,
  ArrowRight,
  BookUser,
  SlidersHorizontal,
  Braces,
  Bell,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Download,
  FileText,
  Globe2,
  KeyRound,
  LockKeyhole,
  Network,
  Palette,
  Plus,
  Search,
  Settings,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react"
import { mayEdit, isAdmin, pageURL, type Match } from "../../shared/types"
import { normalize, pageKey, searchTerms } from "../../shared/notation"
import { useApp } from "../context"
import { local, projectAPI, request } from "../api"
import { go, normalClick, setProject } from "../router"
import { Avatar, IconButton, Logo, MenuItem, Popover, useOutside } from "./ui"

export function useSearch(query: string) {
  const {
    data: { project, pages },
  } = useApp()
  const [state, setState] = useState<{ query: string; matches: Match[]; error?: boolean }>({
    query: "",
    matches: [],
  })
  const key = query.trim()
  useEffect(() => {
    if (!key) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      request<Match[]>(
        projectAPI(project.slug, "/search?q=" + encodeURIComponent(key)),
        "GET",
        undefined,
        { signal: ctrl.signal },
      )
        .then((matches) => setState({ query: key, matches }))
        .catch(() => {
          if (!ctrl.signal.aborted) setState({ query: key, matches: [], error: true })
        })
    }, 130)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [project.slug, key, pages.length])
  const terms = searchTerms(key)
  const titles = key ? pages.filter((p) => terms.every((term) => normalize(p.title).includes(term))) : []
  const matches = state.query === key ? state.matches : []
  const rank = new Map(matches.map((m) => [m.id, m.excerpt]))
  const found = [...new Set([...titles, ...pages.filter((p) => rank.has(p.id))])]
  const score = (title: string) =>
    pageKey(title) === pageKey(key)
      ? 3
      : normalize(title).startsWith(normalize(key))
        ? 2
        : terms.every((t) => normalize(title).includes(t))
          ? 1
          : 0
  found.sort((a, b) => score(b.title) - score(a.title) || b.updated - a.updated)
  return {
    found,
    rank,
    loading: !!key && state.query !== key,
    error: state.query === key && state.error,
  }
}

function SearchBox() {
  const {
    data: { project, role, pages, visits },
    index,
    route,
    create,
    session,
  } = useApp()
  const [expanded, setExpanded] = useState(false)
  const [value, setValue] = useState(route.query)
  const [cursor, setCursor] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const close = () => {
    setExpanded(false)
    setCursor(-1)
    input.current?.blur()
  }
  useOutside(
    box,
    () => {
      close()
      setValue(route.query)
    },
    expanded,
  )
  useEffect(() => {
    setValue(route.query)
    close()
  }, [route.query, route.path])
  const query = value.trim()
  const { found, loading, error } = useSearch(expanded ? query : "")
  const recent = pages.filter((p) => visits[p.id]).sort((a, b) => visits[b.id] - visits[a.id])
  const choices = (
    query ? found : recent.length ? recent : pages.slice().sort((a, b) => b.updated - a.updated)
  ).slice(0, 6)
  const canCreate = !!query && mayEdit(role) && !index.byName.has(pageKey(query))
  const count = choices.length + (canCreate ? 1 : 0)
  const submit = (i: number) => {
    close()
    if (choices[i]) go(pageURL(project.slug, choices[i].path))
    else if (canCreate && i === choices.length) void create(query)
    else if (query)
      go(pageURL(project.slug) + "?q=" + encodeURIComponent(query) + (route.all ? "&scope=all" : ""))
    else if (route.query) go(pageURL(project.slug))
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("dialog[open]") || event.isComposing) return
      const typing = (event.target as HTMLElement)?.closest("input,textarea,[contenteditable=true]")
      if (
        ((event.key === "k" || event.key === "g") && (event.ctrlKey || event.metaKey)) ||
        (event.key === "/" && !typing && !event.altKey && !event.metaKey && !event.ctrlKey)
      ) {
        event.preventDefault()
        setExpanded(true)
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <div className={"search-box" + (expanded ? " expanded" : "")} ref={box}>
      <div className="search-field" onClick={() => input.current?.focus()}>
        <Search size={19} strokeWidth={2} />
        <input
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-label="ページを検索"
          aria-controls="search-choices"
          aria-activedescendant={cursor >= 0 ? "choice-" + cursor : undefined}
          value={value}
          placeholder="ページを検索"
          ref={input}
          autoComplete="off"
          enterKeyHint="search"
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            setValue(e.target.value)
            setCursor(-1)
            setExpanded(true)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === "Enter") {
              e.preventDefault()
              submit(cursor)
            }
            if (e.key === "Escape") {
              e.preventDefault()
              close()
              setValue(route.query)
            }
            if (e.key === "Tab") close()
            if (count && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault()
              setCursor((c) =>
                c < 0
                  ? e.key === "ArrowDown"
                    ? 0
                    : count - 1
                  : (c + (e.key === "ArrowDown" ? 1 : -1) + count) % count,
              )
            }
          }}
        />
        {value || expanded ? (
          <IconButton
            label={value ? "検索をクリア" : "検索を閉じる"}
            onClick={(e) => {
              e.stopPropagation()
              setValue("")
              setCursor(-1)
              if (!value || route.query) {
                close()
                if (route.query) go(pageURL(project.slug))
              } else input.current?.focus()
            }}
          >
            <X size={16} />
          </IconButton>
        ) : (
          <kbd>/</kbd>
        )}
      </div>
      {expanded && (
        <div className="menu search-results" role="listbox" id="search-choices">
          <div className="menu-label">
            {query ? "検索結果" : recent.length ? "最近見たページ" : "最近更新されたページ"}
          </div>
          {choices.map((p, i) => (
            <button
              key={p.id}
              role="option"
              aria-selected={cursor === i}
              id={"choice-" + i}
              onClick={() => submit(i)}
              className="search-hit"
            >
              {p.image ? <img src={p.image} alt="" /> : query ? <FileText /> : <Clock3 />}
              <span>{p.title}</span>
              <ArrowRight className="hit-arrow" />
            </button>
          ))}
          {query && !choices.length && (
            <p className="plain-message">
              {loading ? "検索中…" : error ? "検索できませんでした" : "一致するページがありません"}
            </p>
          )}
          {canCreate && (
            <button
              className="search-hit create-hit"
              role="option"
              aria-selected={cursor === choices.length}
              id={"choice-" + choices.length}
              onClick={() => submit(choices.length)}
            >
              <Plus />
              <span>「{query}」を新規作成</span>
            </button>
          )}
          {query && (
            <button className="all-results" onClick={() => submit(-1)}>
              <Search />
              {route.all ? "全プロジェクトの検索結果を見る" : "すべての検索結果を見る"}
              <kbd>Enter</kbd>
            </button>
          )}
          {query && session.projects.length > 1 && !route.all && (
            <button
              className="all-results"
              onClick={() => {
                close()
                go(pageURL(project.slug) + "?q=" + encodeURIComponent(query) + "&scope=all")
              }}
            >
              <Globe2 />
              全プロジェクトで検索
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function Header() {
  const {
    session,
    data: { role, project, pages },
    create,
    open,
    route,
    openLink,
    preferences,
    index,
  } = useApp()
  const ownPage = preferences.ownPage || session.user.name
  const [seen, setSeen] = useState(() => {
    const saved = Number(local.get("seen:" + project.slug))
    if (saved) return saved
    const initial = Date.now()
    local.set("seen:" + project.slug, String(initial))
    return initial
  })
  const active = pages.some((p) => p.updated > seen && p.editedBy !== session.user.id)
  const [creating, setCreating] = useState(false)
  async function onCreate() {
    if (creating) return
    setCreating(true)
    try {
      await create()
    } finally {
      setCreating(false)
    }
  }
  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="header-left">
          <a
            href={pageURL(project.slug)}
            className="brand-link"
            aria-label="Nodica ホーム"
            onClick={(e) => {
              if (normalClick(e)) {
                e.preventDefault()
                go(pageURL(project.slug))
              }
            }}
          >
            <Logo />
          </a>
          <div className="divider" />
          <Popover
            className="projects-menu"
            label="プロジェクトを切り替え"
            align="left"
            buttonClass="project-trigger"
            button={
              <>
                {project.visibility === "private" ? <LockKeyhole size={15} /> : <Globe2 size={15} />}
                <span>{project.name}</span>
                <ChevronDown size={16} />
              </>
            }
          >
            <div className="menu-label">プロジェクト</div>
            {session.projects.map((p) => (
              <MenuItem
                key={p.slug}
                icon={
                  p.slug === route.slug ? (
                    <Check className="accent" />
                  ) : (
                    <span className="placeholder-icon" />
                  )
                }
                onClick={() => setProject(session.user.id, p.slug)}
              >
                {p.slug === project.slug ? project.name : p.name}
              </MenuItem>
            ))}
            <MenuItem icon={<Plus />} onClick={() => open("project")}>
              プロジェクトを作成
            </MenuItem>
            {!!session.archivedProjects?.length && (
              <MenuItem icon={<Archive />} onClick={() => open("archived")}>
                アーカイブしたプロジェクト
              </MenuItem>
            )}
            <hr />
            {role !== "guest" && (
              <MenuItem icon={<Users />} onClick={() => open("members")}>
                {isAdmin(role) ? "メンバーを招待" : "メンバー"}
              </MenuItem>
            )}
            {isAdmin(role) && (
              <>
                <MenuItem icon={<Settings />} onClick={() => open("general")}>
                  プロジェクト設定
                </MenuItem>
                <MenuItem icon={<Palette />} onClick={() => open("theme")}>
                  テーマを変更
                </MenuItem>
                <MenuItem icon={<Download />} onClick={() => open("data")}>
                  インポート・エクスポート
                </MenuItem>
              </>
            )}
            <MenuItem icon={<Network />} onClick={() => open("graph")}>
              リンクグラフ
            </MenuItem>
            {role !== "guest" && (
              <>
                <MenuItem icon={<Activity />} onClick={() => open("activity")}>
                  ストリーム
                </MenuItem>
                <MenuItem icon={<Trash2 />} onClick={() => open("trash")}>
                  最近削除したページ
                </MenuItem>
              </>
            )}
          </Popover>
        </div>
        <SearchBox />
        <div className="header-right">
          {mayEdit(role) && (
            <button
              type="button"
              className="create-page btn primary"
              aria-label="新規ページ"
              onClick={() => void onCreate()}
              disabled={creating}
            >
              <Plus size={19} strokeWidth={2.4} />
              <span>新規ページ</span>
            </button>
          )}
          {role !== "guest" && (
            <IconButton
              label="更新通知"
              className={"bell" + (active ? " has-new" : "")}
              onClick={() => {
                const time = Date.now()
                setSeen(time)
                local.set("seen:" + project.slug, String(time))
                open("activity")
              }}
            >
              <Bell size={21} />
            </IconButton>
          )}
          <Popover
            className="user-menu"
            label="ユーザーメニュー"
            button={<Avatar user={session.user} size={36} />}
          >
            <div className="user-caption">
              <Avatar user={session.user} size={38} />
              <strong>{session.user.name}</strong>
            </div>
            <hr />
            {(mayEdit(role) || index.byName.has(pageKey(ownPage))) && (
              <MenuItem icon={<BookUser />} onClick={() => openLink(ownPage)}>
                自分のページ
              </MenuItem>
            )}
            <MenuItem icon={<SlidersHorizontal />} onClick={() => open("preferences")}>
              エディター設定
            </MenuItem>
            <MenuItem icon={<UserRound />} onClick={() => open("profile")}>
              プロフィール設定
            </MenuItem>
            <MenuItem icon={<KeyRound />} onClick={() => open("login")}>
              ログインとアカウント
            </MenuItem>
            <MenuItem icon={<Braces />} onClick={() => open("tokens")}>
              APIトークン
            </MenuItem>
            <MenuItem icon={<CircleHelp />} hint={<kbd>?</kbd>} onClick={() => open("help")}>
              使い方・ショートカット
            </MenuItem>
          </Popover>
        </div>
      </div>
    </header>
  )
}
