import { createContext, useContext } from "react"
import type { PageIndex } from "../shared/notation"
import type { Summary, Session, Workspace, Profile } from "../shared/types"
import type { Route } from "./router"
import type { Preferences } from "./preferences"
import type { Hub } from "./live"

export type SettingsTab = "general" | "members" | "theme" | "data" | "audit"
export type Dialog =
  | SettingsTab
  | "project"
  | "profile"
  | "login"
  | "help"
  | "activity"
  | "trash"
  | "graph"
  | "tokens"
  | "preferences"
  | "archived"
export interface Application {
  preferences: Preferences
  changePreferences: (prefs: Preferences) => boolean
  session: Session
  updateSession: (value: Session) => void
  data: Workspace
  route: Route
  hub: Hub
  index: PageIndex
  who: (id: string) => Profile
  refresh: () => Promise<void>
  upsert: (page: Summary, previous?: string) => void
  visit: (id: string, time: number, views: number) => void
  open: (name: Dialog | null) => void
  notice: (message: string, error?: boolean) => void
  create: (title?: string, body?: string, unique?: boolean) => Promise<Summary | undefined>
  openLink: (link: string) => void
  pin: (page: Summary) => Promise<void>
}
export const WorkspaceContext = createContext<Application | null>(null)
export function useApp() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error("Workspace unavailable")
  return context
}
export const roleName = {
  owner: "オーナー",
  admin: "管理者",
  editor: "編集者",
  viewer: "閲覧者",
  guest: "ゲスト",
}
export const themes = {
  blue: "ブルー",
  green: "グリーン",
  violet: "バイオレット",
  orange: "オレンジ",
  night: "ダーク",
  classic: "クラシック",
  summer: "サマー",
}
