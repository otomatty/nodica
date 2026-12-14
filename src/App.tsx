import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FileQuestion, KeyRound, LockKeyhole, Plus, Users } from "lucide-react"
import {
  mayEdit,
  pageURL,
  type DocumentData,
  type Profile,
  type Session,
  type Summary,
  type Workspace,
} from "../shared/types"
import { pageIndex, pageKey, splitAnchor } from "../shared/notation"
import { ApiError, errorText, initialSession, local, projectAPI, request } from "./api"
import { go, useRoute, type Route } from "./router"
import { WorkspaceContext, type Application, type Dialog } from "./context"
import { prefsKey, readPreferences, readingStyle, type Preferences } from "./preferences"
import { Hub } from "./live"
import { Empty, Loading, Logo, Toast } from "./components/ui"
import { Header } from "./components/Header"
import { Home } from "./components/Home"
import { Account } from "./components/Account"

const Page = lazy(() => import("./editor/Page"))
const Dialogs = lazy(() => import("./components/Dialogs"))
const authorNames: Record<string, Profile> = {
  "sample-aoi": { id: "sample-aoi", name: "葵", avatar: 1 },
  "sample-haru": { id: "sample-haru", name: "ハル", avatar: 2 },
  "sample-ren": { id: "sample-ren", name: "れん", avatar: 3 },
  "sample-emi": { id: "sample-emi", name: "エミ", avatar: 4 },
}

export function App() {
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState("")
  useEffect(() => {
    initialSession()
      .then(setSession)
      .catch((err) => setError(errorText(err)))
  }, [])
  if (error)
    return (
      <div className="start">
        <Logo />
        <Empty title={error} icon={<LockKeyhole />}>
          <button className="btn" onClick={() => location.reload()}>
            もう一度読み込む
          </button>
        </Empty>
      </div>
    )
  if (!session)
    return (
      <div className="start">
        <Logo />
        <Loading />
      </div>
    )
  return <SignedIn session={session} updateSession={setSession} />
}
type SessionProps = { session: Session; updateSession: (s: Session) => void }

function SignedIn({ session, updateSession }: SessionProps) {
  const last = local.get("project:" + session.user.id)
  const fallback = session.projects.find((p) => p.slug === last)?.slug ?? session.projects[0]?.slug ?? ""
  const route = useRoute(fallback)
  const [login, setLogin] = useState(false)
  const [error, setError] = useState("")
  const [joining, setJoining] = useState(false)
  async function join() {
    setJoining(true)
    try {
      await request(projectAPI(route.slug, "/join"), "POST", { token: route.invite })
      updateSession(await request<Session>("/api/session"))
      local.set("project:" + session.user.id, route.slug)
      go(pageURL(route.slug), true)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setJoining(false)
    }
  }
  if (route.invite)
    return (
      <div className="start">
        <Logo />
        <Empty icon={<Users />} title="プロジェクトへの招待">
          <p>
            「{route.slug}」に {session.user.name} として参加します。
          </p>
          {error && <p className="danger-text">{error}</p>}
          <button className="btn primary" onClick={() => void join()} disabled={joining}>
            プロジェクトに参加
          </button>
          <button className="text-button" onClick={() => setLogin(true)}>
            別のアカウントを使う
          </button>
          <button className="text-button" onClick={() => go(pageURL(fallback))}>
            自分のノートに戻る
          </button>
        </Empty>
        {login && (
          <Account
            session={session}
            close={() => setLogin(false)}
            updateSession={updateSession}
            keepUrl
          />
        )}
      </div>
    )
  return (
    <WorkspaceView
      key={route.slug + "-" + session.user.id}
      session={session}
      updateSession={updateSession}
      route={route}
    />
  )
}
function WorkspaceView({ session, updateSession, route }: SessionProps & { route: Route }) {
  const { slug } = route
  const preferenceKey = prefsKey(session.user.id, slug)
  const [preferences, setPreferences] = useState(() => readPreferences(preferenceKey))
  const changePreferences = (prefs: Preferences) => {
    setPreferences(prefs)
    return local.set(preferenceKey, JSON.stringify(prefs))
  }
  const [data, setData] = useState<Workspace>()
  const [failure, setFailure] = useState("")
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [toast, setToast] = useState<{ message: string; error: boolean }>()
  const toastTimer = useRef(0)
  const ready = useRef(0)
  const hub = useMemo(() => new Hub(slug), [slug])
  const notice = useCallback((message: string, error = false) => {
    clearTimeout(toastTimer.current)
    setToast({ message, error })
    toastTimer.current = window.setTimeout(() => setToast(undefined), error ? 5500 : 2600)
  }, [])
  const refresh = useCallback(async () => {
    const stamp = ++ready.current
    try {
      const next = await request<Workspace>(projectAPI(slug))
      if (ready.current !== stamp) return
      setData(next)
      setFailure("")
    } catch (e) {
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        setData(undefined)
        hub.stop()
      }
      setFailure(errorText(e))
    }
  }, [slug, hub])
  const upsert = useCallback(
    (page: Summary, previous?: string) => {
      setData((current) => {
        if (!current) return current
        const before = current.pages.find((p) => p.id === page.id)
        if (before && before.version > page.version) return current
        const pages = current.pages.filter((p) => p.id !== page.id)
        if (!page.deleted) pages.push(page)
        let aliases = current.aliases
        const old = previous || before?.path
        if ((old && pageKey(old) !== pageKey(page.path)) || page.deleted) {
          const next = new Map(aliases)
          if (old && !page.deleted) next.set(pageKey(old), page.id)
          next.delete(pageKey(page.path))
          aliases = [...next]
        }
        const myEdits =
          page.editedBy === session.user.id
            ? { ...current.myEdits, [page.id]: page.updated }
            : current.myEdits
        return { ...current, pages, aliases, myEdits }
      })
    },
    [session.user.id],
  )
  const visit = useCallback((id: string, time: number, views: number) => {
    setData((current) =>
      current
        ? {
            ...current,
            visits: { ...current.visits, [id]: time },
            pages: current.pages.map((p) => (p.id === id ? { ...p, views } : p)),
          }
        : current,
    )
  }, [])
  useEffect(() => {
    void refresh()
    return () => {
      clearTimeout(toastTimer.current)
    }
  }, [refresh])
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.get("login") === "failed") {
      notice("Google ログインを完了できませんでした。アカウントを確認してもう一度お試しください。", true)
      url.searchParams.delete("login")
      history.replaceState(history.state, "", url)
    }
  }, [notice])
  const loaded = !!data
  useEffect(() => {
    if (!loaded) return
    const off = hub.subscribe((event) => {
      if (event.type === "refresh") void refresh()
      if (event.type === "page") upsert(event.page, event.previous)
    })
    hub.start()
    return () => {
      off()
      hub.stop()
    }
  }, [hub, upsert, refresh, loaded])
  const index = useMemo(() => pageIndex(data?.pages ?? [], data?.aliases), [data?.pages, data?.aliases])
  const selected = index.byName.get(pageKey(route.title))
  const theme = data?.project.theme
  useEffect(() => {
    document.documentElement.dataset.theme = theme ?? "blue"
    document
      .querySelector("meta[name=theme-color]")
      ?.setAttribute("content", theme === "night" ? "#1e252f" : "#ffffff")
  }, [theme])
  useEffect(() => {
    document.title = [selected?.title || route.title || data?.project.name, "Nodica"]
      .filter(Boolean)
      .join(" - ")
  }, [selected?.title, route.title, data?.project.name])
  useEffect(() => {
    if (selected && selected.path.replaceAll("_", " ") !== route.title) {
      go(
        pageURL(slug, selected.path) + location.search + location.hash,
        true,
        false,
        history.state?.edit,
      )
    }
  }, [selected, route.title, slug])
  useEffect(() => {
    if (!loaded || route.title) return
    const y = history.state?.scrollY ?? 0
    const frame = requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }))
    return () => cancelAnimationFrame(frame)
  }, [route.href, loaded, route.title])
  useEffect(() => {
    setDialog(null)
  }, [route.path])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "?" &&
        !e.isComposing &&
        !(e.target as HTMLElement)?.closest("input,textarea,[contenteditable=true],dialog")
      ) {
        e.preventDefault()
        setDialog("help")
      }
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])
  const create = useCallback(
    async (title = "", body = "", unique = true) => {
      try {
        const { page } = await request<DocumentData>(projectAPI(slug, "/pages"), "POST", {
          text: title + "\n" + body,
          unique: !!title && unique,
        })
        upsert(page)
        go(pageURL(slug, page.path), false, true, title ? "body" : "title")
        return page
      } catch (e) {
        notice(errorText(e), true)
      }
    },
    [slug, notice, upsert],
  )
  if (!data && failure)
    return (
      <div className="start">
        <Logo />
        <Empty icon={<LockKeyhole />} title={failure}>
          <button className="btn primary" onClick={() => go(pageURL(session.projects[0]?.slug ?? ""))}>
            自分のノートに戻る
          </button>
          <button className="text-button" onClick={() => setDialog("login")}>
            <KeyRound size={16} />
            ログイン
          </button>
          <button className="text-button" onClick={() => void refresh()}>
            再読み込み
          </button>
        </Empty>
        {dialog === "login" && (
          <Account
            session={session}
            close={() => setDialog(null)}
            updateSession={updateSession}
            keepUrl
          />
        )}
      </div>
    )
  if (!data)
    return (
      <div className="start">
        <Logo />
        <Loading />
      </div>
    )
  const who = (id: string) =>
    session.user.id === id
      ? session.user
      : (data.members.find((m) => m.id === id) ??
        authorNames[id] ?? { id, name: "以前のメンバー", avatar: 6 })
  const openLink = (link: string) => {
    const { title, anchor } = splitAnchor(link)
    if (title.startsWith("/")) {
      const [, target, ...rest] = title.split("/")
      if (!/^[a-z0-9][a-z0-9-]{2,47}$/.test(target) || ["api", "assets", "projects"].includes(target))
        return
      go(pageURL(target, rest.join("/")) + (anchor ? "#" + anchor : ""))
      return
    }
    const target = index.byName.get(pageKey(title))
    if (!target && mayEdit(data.role)) void create(title)
    else go(pageURL(slug, target?.path ?? title) + (anchor ? "#" + anchor : ""))
  }
  const pin = async (page: Summary) => {
    try {
      const updated = await request<Summary>(projectAPI(slug, "/pages/" + page.id + "/pin"), "POST", {
        value: !page.pinned,
      })
      upsert(updated)
      notice(updated.pinned ? "ホームにピン留めしました" : "ピン留めを解除しました")
    } catch (e) {
      notice(errorText(e), true)
    }
  }
  const context: Application = {
    preferences,
    changePreferences,
    session,
    updateSession,
    route,
    data,
    index,
    hub,
    upsert,
    refresh,
    who,
    open: setDialog,
    notice,
    create,
    openLink,
    visit,
    pin,
  }
  return (
    <WorkspaceContext.Provider value={context}>
      <style>{readingStyle(preferences)}</style>
      <Header />
      <Suspense fallback={<Loading />}>
        {route.title ? (
          selected ? (
            <Page page={selected} key={selected.id} />
          ) : (
            <Empty icon={<FileQuestion />} title={"「" + route.title + "」はまだありません"}>
              {mayEdit(data.role) && (
                <button
                  className="btn primary"
                  onClick={() => void create(route.title, route.body ?? "")}
                >
                  <Plus size={17} />
                  このページを作成
                </button>
              )}
              <button className="text-button" onClick={() => go(pageURL(slug))}>
                ホームへ戻る
              </button>
            </Empty>
          )
        ) : (
          <Home />
        )}
      </Suspense>
      {dialog && (
        <Suspense fallback={null}>
          <Dialogs name={dialog} />
        </Suspense>
      )}
      {toast && <Toast {...toast} />}
    </WorkspaceContext.Provider>
  )
}
