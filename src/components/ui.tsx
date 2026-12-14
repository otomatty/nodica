import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { AlertCircle, CheckCircle2, ChevronRight, LoaderCircle, X } from "lucide-react"
import type { Profile } from "../../shared/types"
import { avatarURL } from "../api"

export function Logo() {
  return (
    <span className="brand">
      <img src="/mark.svg" alt="" width="35" height="35" />
      Nodica
    </span>
  )
}
export function Avatar({ user, size = 22 }: { user: Profile; size?: number }) {
  return (
    <img
      width={size}
      height={size}
      className="avatar"
      src={avatarURL(user.avatar)}
      title={user.name}
      alt={user.name}
    />
  )
}
export function relativeTime(time: number, now = Date.now()) {
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return "たった今"
  if (minutes < 60) return minutes + "分前"
  if (minutes < 1440) return Math.floor(minutes / 60) + "時間前"
  if (minutes < 1440 * 30) return Math.floor(minutes / 1440) + "日前"
  const d = new Date(time)
  return d.getFullYear() === new Date().getFullYear()
    ? d.getMonth() + 1 + "月" + d.getDate() + "日"
    : d.toLocaleDateString("ja-JP")
}
export const fullTime = (time: number) =>
  new Date(time).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
export function Time({ time }: { time: number }) {
  return (
    <time dateTime={new Date(time).toISOString()} title={fullTime(time)}>
      {relativeTime(time)}
    </time>
  )
}
export function IconButton({
  label,
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={"icon-button " + className}
      {...props}
    >
      {children}
    </button>
  )
}
export function useOutside(ref: RefObject<HTMLElement | null>, close: () => void, active = true) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!active) return
    const pointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) latest.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) latest.current()
    }
    document.addEventListener("pointerdown", pointer)
    document.addEventListener("keydown", key)
    return () => {
      document.removeEventListener("pointerdown", pointer)
      document.removeEventListener("keydown", key)
    }
  }, [ref, active])
}
interface PopoverProps {
  button: ReactNode
  label: string
  className?: string
  buttonClass?: string
  children: ReactNode | ((close: () => void) => ReactNode)
  align?: "left" | "right"
}
export function Popover({
  button,
  label,
  className = "",
  buttonClass = "icon-button",
  children,
  align = "right",
}: PopoverProps) {
  const [visible, setVisible] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = () => setVisible(false)
  useOutside(ref, close, visible)
  return (
    <div ref={ref} className={"popover " + className + (visible ? " is-open" : "")}>
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={visible}
        aria-haspopup="menu"
        className={buttonClass}
        onClick={() => setVisible(!visible)}
      >
        {button}
      </button>
      {visible && (
        <div
          className={"menu pop-" + align}
          role="menu"
          aria-label={label}
          onKeyDown={(e) => {
            if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return
            const buttons = [
              ...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),a[href]"),
            ]
            const i = buttons.indexOf(document.activeElement as HTMLElement)
            buttons[
              e.key === "End"
                ? buttons.length - 1
                : e.key === "Home"
                  ? 0
                  : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
            ]?.focus()
            e.preventDefault()
          }}
          onClick={(e) => {
            if ((e.target as Element).closest("button,a")) close()
          }}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  )
}
export function MenuItem({
  icon,
  children,
  hint,
  danger,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode; hint?: ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={"menu-item" + (danger ? " danger-text" : "")}
      {...props}
    >
      {icon}
      <span>{children}</span>
      {hint}
    </button>
  )
}
export function Modal({
  title,
  close,
  children,
  className = "",
  back,
}: {
  title: string
  close: () => void
  children: ReactNode
  className?: string
  back?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    el.showModal()
    const focus = el.querySelector<HTMLElement>("[data-focus]")
    focus?.focus()
    return () => {
      el.close()
      document.body.style.overflow = overflow
    }
  }, [])
  return createPortal(
    <dialog
      aria-label={title}
      className={"dialog " + className}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="dialog-box">
        <div className="dialog-title">
          {back && (
            <IconButton label="戻る" onClick={back}>
              <ChevronRight style={{ transform: "rotate(180deg)" }} />
            </IconButton>
          )}
          <h2>{title}</h2>
          <IconButton label="閉じる" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  )
}
export function Confirm({
  title,
  children,
  onConfirm,
  close,
  label = "削除する",
  danger = true,
}: {
  title: string
  children: ReactNode
  onConfirm: () => void
  close: () => void
  label?: string
  danger?: boolean
}) {
  return (
    <Modal title={title} close={close} className="small">
      <div className="dialog-body">{children}</div>
      <div className="dialog-footer">
        <button className="btn" onClick={close}>
          キャンセル
        </button>
        <button className={danger ? "btn danger" : "btn primary"} onClick={onConfirm}>
          {label}
        </button>
      </div>
    </Modal>
  )
}
export function Loading({ label = "読み込み中" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={23} />
      {label}
    </div>
  )
}
export function Empty({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      {icon}
      <h2>{title}</h2>
      {children}
    </div>
  )
}
export function Toast({ message, error }: { message: string; error?: boolean }) {
  return (
    <div role="status" className={"toast" + (error ? " error" : "")}>
      {error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />} {message}
    </div>
  )
}
export function InlineError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <div className="inline-error" role="alert">
      <AlertCircle size={17} />
      {message}
    </div>
  )
}
