import type { Session } from "../shared/types"

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : "通信できませんでした。接続を確認してください。"
export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  options: RequestInit = {},
): Promise<T> {
  const binary = body instanceof Blob
  const res = await fetch(path, {
    method,
    headers: {
      "x-nodica": "1",
      ...(!binary && body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: binary ? body : body !== undefined ? JSON.stringify(body) : undefined,
    ...options,
  })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, data?.error ?? "処理を完了できませんでした。")
  }
  return res.json()
}
export const projectAPI = (slug: string, path = "") => "/api/projects/" + slug + path
let pending: Promise<Session> | undefined
export function initialSession() {
  pending ??= request<Session>("/api/session", "POST").finally(() => (pending = undefined))
  return pending
}
export const draftPrefix = (user: string, slug: string) => "draft:" + user + ":" + slug + ":"
const storagePrefix = "nodica:"
// Upgrade only keys Nodica reads. Never clear the origin's storage, which
// may also hold unsent edits from other tabs.
const previousPrefix = "cs:"
export const draftEvent = "nodica:drafts"
export const local = {
  keys(prefix: string): string[] {
    try {
      const keys = new Set<string>()
      for (const name of Object.keys(window.localStorage)) {
        if (name.startsWith(storagePrefix + prefix)) keys.add(name.slice(storagePrefix.length))
        else if (name.startsWith(previousPrefix + prefix)) keys.add(name.slice(previousPrefix.length))
      }
      return [...keys]
    } catch {
      return []
    }
  },
  get(key: string) {
    try {
      const current = window.localStorage.getItem(storagePrefix + key)
      if (current !== null) return current
      const previous = window.localStorage.getItem(previousPrefix + key)
      // If there isn't enough space for the copy, keep reading the old value.
      if (previous !== null) local.set(key, previous)
      return previous
    } catch {
      return null
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) window.localStorage.removeItem(storagePrefix + key)
      else window.localStorage.setItem(storagePrefix + key, value)
      window.localStorage.removeItem(previousPrefix + key)
      return true
    } catch {
      return false
    }
  },
}
export const avatarURL = (index: number) => "/avatars/" + index + ".svg"

export function downloadBlob(name: string, contents: string | Blob, type = "text/plain") {
  const url = URL.createObjectURL(
    typeof contents === "string" ? new Blob([contents], { type: type + ";charset=utf-8" }) : contents,
  )
  const a = document.createElement("a")
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, "-")
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const textarea = document.createElement("textarea")
    textarea.value = value
    textarea.style.position = "fixed"
    textarea.style.left = "-9999px"
    ;(document.querySelector("dialog[open]") ?? document.body).append(textarea)
    textarea.select()
    const done = document.execCommand("copy")
    textarea.remove()
    if (!done) throw new ApiError(400, "コピーできませんでした。ブラウザーの設定を確認してください。")
  }
}
