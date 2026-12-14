import { useSyncExternalStore } from "react"
import { pageURL } from "../shared/types"
import { local } from "./api"
export const routeChange = "nodica:navigate"
function subscribe(fn: () => void) {
  window.addEventListener("popstate", fn)
  window.addEventListener("hashchange", fn)
  window.addEventListener(routeChange, fn)
  return () => {
    window.removeEventListener("popstate", fn)
    window.removeEventListener("hashchange", fn)
    window.removeEventListener(routeChange, fn)
  }
}
function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
export function useRoute(defaultSlug: string) {
  const href = useSyncExternalStore(subscribe, () => window.location.href)
  const url = new URL(href)
  const [, prefix = "", ...rest] = url.pathname.split("/")
  const invite = prefix === "projects" && rest[1] === "invitations"
  const slug = invite ? rest[0] : prefix || defaultSlug
  const title = invite ? "" : decode(rest.join("/")).replaceAll("_", " ")
  return {
    slug,
    title,
    invite: invite ? rest[2] : "",
    anchor: url.hash.slice(1),
    query: url.searchParams.get("q") ?? "",
    tab: url.searchParams.get("tab") ?? "",
    all: url.searchParams.get("scope") === "all",
    body: url.searchParams.get("body"),
    path: url.pathname,
    href,
  }
}
export type Route = ReturnType<typeof useRoute>
export function go(url: string, replace = false, scroll = true, edit?: "title" | "body") {
  const target = new URL(url, location.href)
  if (target.origin !== location.origin) return
  if (scroll) {
    history.replaceState({ ...history.state, scrollY: window.scrollY }, "", location.href)
    window.scrollTo({ top: 0, behavior: "instant" })
  }
  const state = replace ? { ...history.state, edit } : { edit }
  if (replace) history.replaceState(state, "", target)
  else history.pushState(state, "", target)
  window.dispatchEvent(new Event(routeChange))
}
export function setProject(id: string, slug: string) {
  local.set("project:" + id, slug)
  go(pageURL(slug))
}
export function normalClick(event: {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}
