import { local } from "./api"

export interface Preferences {
  emacs: boolean
  outline: boolean
  ownPage: string
  size: number
  spacing: number
  css: string
}
export function defaults(): Preferences {
  return {
    emacs: typeof navigator !== "undefined" && /Mac/.test(navigator.platform),
    outline: true,
    ownPage: "",
    size: 16,
    spacing: 1.96,
    css: "",
  }
}
export const prefsKey = (user: string, slug: string) => "preferences:" + user + ":" + slug
export function readPreferences(key: string): Preferences {
  try {
    const v = JSON.parse(local.get(key) || "null")
    if (
      v &&
      typeof v.emacs === "boolean" &&
      typeof v.outline === "boolean" &&
      typeof v.ownPage === "string" &&
      v.ownPage.length <= 180 &&
      typeof v.css === "string" &&
      v.css.length <= 4096 &&
      [14, 16, 18, 20, 22].includes(v.size) &&
      [1.6, 1.96, 2.3].includes(v.spacing) &&
      customCSS(v.css) !== null
    )
      return v
  } catch {
    /* The defaults also work with browser storage disabled. */
  }
  return defaults()
}

export const targets = [
  ".paper",
  ".cm-line",
  ".title-row",
  ".quote-row",
  ".note-code",
  ".page-link",
  ".tag-link",
  ".note-strong",
  ".note-decoration",
  ".page-card",
  ".page-card h3",
  ".preview-text",
]
const properties = [
  "color",
  "background-color",
  "font-size",
  "font-style",
  "font-weight",
  "font-family",
  "line-height",
  "text-decoration",
  "letter-spacing",
  "text-align",
  "border-radius",
  "border-color",
]

// Allow personal reading styles without applying page content as CSS. Limit
// selectors and declarations to the editor and cards. No resources or at-rules.
export function customCSS(css: string): string | null {
  let remaining = css.replace(/\/\*[\s\S]*?\*\//g, "").trim()
  let out = ""
  while (remaining) {
    const match = remaining.match(/^([^{]+)\{([^{}]*)\}/)
    if (!match) return null
    const selector = match[1].trim()
    if (!targets.includes(selector)) return null
    const rules = match[2]
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean)
    for (const rule of rules) {
      const parts = rule.split(":")
      if (parts.length !== 2) return null
      const [name, value] = parts.map((x) => x.trim())
      if (!properties.includes(name) || !/^[\p{Letter}\p{Number}\s,.#%'"+_-]{1,128}$/u.test(value))
        return null
      if (typeof CSS !== "undefined" && !CSS.supports(name, value)) return null
    }
    out += "body main " + selector + "{" + rules.map((s) => s + " !important").join(";") + "}\n"
    remaining = remaining.slice(match[0].length).trim()
  }
  return out
}
export function readingStyle(prefs: Preferences) {
  return (
    "main .paper .editor-shell{--editor-size:" +
    prefs.size +
    "px;--line-height:" +
    prefs.spacing +
    "}\n" +
    (customCSS(prefs.css) || "")
  )
}
