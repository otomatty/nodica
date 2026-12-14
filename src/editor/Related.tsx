import { useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronUp, Download, Link2, Search, X } from "lucide-react"
import { normalize, relatedPages, searchTerms, type PageIndex } from "../../shared/notation"
import { mayEdit, type Summary } from "../../shared/types"
import { useApp } from "../context"
import { projectAPI, request } from "../api"
import { IconButton } from "../components/ui"
import { PageCard } from "../components/Home"

export function relatedIds(index: PageIndex, current: Summary, hops: 1 | 2) {
  const { backlinks, linked, groups } = relatedPages(index, current.path, current.links)
  const ids = new Set([current.id, ...backlinks.map((p) => p.id), ...linked.map((p) => p.id)])
  if (hops === 2) for (const group of groups) for (const p of group.pages) ids.add(p.id)
  return Array.from(ids)
}
function Group({ label, pages, onTitle }: { label: string; pages: Summary[]; onTitle?: () => void }) {
  const [expanded, setExpanded] = useState(false)
  if (!pages.length) return null
  return (
    <div className="related-group">
      <div className="group-title">
        {onTitle ? (
          <button className="text-button" onClick={onTitle}>
            {label}
          </button>
        ) : (
          <h3>{label}</h3>
        )}
        <span>{pages.length}</span>
      </div>
      <div className="related-grid">
        {(expanded ? pages : pages.slice(0, 6)).map((p) => (
          <PageCard page={p} key={p.id} compact />
        ))}
      </div>
      {pages.length > 6 && (
        <button className="text-button expand" onClick={() => setExpanded(!expanded)}>
          {expanded ? "折りたたむ" : "すべて表示"}
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      )}
    </div>
  )
}
function useBodyMatches(slug: string, query: string, version: string) {
  const [result, setResult] = useState<{ query: string; ids: Set<string>; error?: boolean }>()
  useEffect(() => {
    if (!query) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      request<string[]>(
        projectAPI(slug, "/search?ids=1&q=" + encodeURIComponent(query)),
        "GET",
        undefined,
        { signal: ctrl.signal },
      )
        .then((ids) => setResult({ query, ids: new Set(ids) }))
        .catch(() => {
          if (!ctrl.signal.aborted) setResult({ query, ids: new Set(), error: true })
        })
    }, 150)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [slug, query, version])
  return result?.query === query ? result : undefined
}
export function Related({
  page,
  links,
  exportFiltered,
}: {
  page: Summary
  links: string[]
  exportFiltered: (ids: string[]) => Promise<void>
}) {
  const {
    index,
    openLink,
    data: { role, project },
  } = useApp()
  const [query, setQuery] = useState("")
  const [closed, setClosed] = useState(false)
  const { backlinks, linked, missing, groups } = useMemo(
    () => relatedPages(index, page.path, links),
    [index, page.path, links],
  )
  const terms = searchTerms(query)
  const [exporting, setExporting] = useState(false)
  const version = useMemo(
    () =>
      [...backlinks, ...linked, ...groups.flatMap((g) => g.pages)]
        .map((p) => p.id + "." + p.version)
        .join(","),
    [backlinks, linked, groups],
  )
  const matches = useBodyMatches(project.slug, closed ? "" : query.trim(), version)
  const pending = terms.length > 0 && !matches
  function filter(pages: Summary[]) {
    return pages
      .filter(
        (p) =>
          matches?.ids.has(p.id) ||
          terms.every((term) =>
            normalize(p.title + " " + p.preview.join(" ") + " " + p.links.join(" ")).includes(term),
          ),
      )
      .sort((a, b) => b.updated - a.updated)
  }
  const unmade = missing.filter((m) => terms.every((term) => normalize(m).includes(term)))
  const direct = filter(linked)
  const incoming = filter(backlinks)
  const indirect = groups.map((g) => ({ ...g, pages: filter(g.pages) })).filter((g) => g.pages.length)
  const uniqueIds = [
    ...new Set([...incoming, ...direct, ...indirect.flatMap((g) => g.pages)].map((p) => p.id)),
  ]
  return (
    <section className="related">
      <div className="related-header">
        <button className="related-toggle" onClick={() => setClosed(!closed)} aria-expanded={!closed}>
          <Link2 size={19} />
          関連ページ{closed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
        {!closed && (
          <div className="related-search">
            <Search size={16} />
            <input
              type="text"
              placeholder="関連ページを検索"
              aria-label="関連ページを検索"
              maxLength={512}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <IconButton label="絞り込みを解除" onClick={() => setQuery("")}>
                <X size={15} />
              </IconButton>
            )}
          </div>
        )}
      </div>
      {!closed && (
        <div className="related-body">
          {terms.length > 0 && (
            <div className="related-results">
              <span role="status">
                {pending
                  ? "本文を検索中…"
                  : matches?.error
                    ? "本文の検索に失敗しました"
                    : uniqueIds.length + " 件の関連ページ"}
              </span>
              {mayEdit(role) && !pending && !matches?.error && uniqueIds.length > 0 && (
                <button
                  className="text-button"
                  disabled={exporting}
                  onClick={() => {
                    setExporting(true)
                    void exportFiltered(uniqueIds).finally(() => setExporting(false))
                  }}
                >
                  <Download size={15} />
                  {exporting ? "書き出し中…" : "このページと検索結果を出力"}
                </button>
              )}
            </div>
          )}
          <Group label="リンク元" pages={incoming} />
          <Group label="リンク先" pages={direct} />
          {unmade.length > 0 && (
            <div className="related-group">
              <div className="group-title">
                <h3>未作成のリンク</h3>
                <span>{unmade.length}</span>
              </div>
              <div className="new-links">
                {unmade.map((m) => (
                  <button key={m} disabled={!mayEdit(role)} onClick={() => openLink(m)}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}
          {indirect.map((g) => (
            <Group label={g.label} key={g.label} pages={g.pages} onTitle={() => openLink(g.label)} />
          ))}
          {!pending && !unmade.length && !direct.length && !incoming.length && !indirect.length && (
            <p className="related-hint">
              {query
                ? "一致する関連ページがありません"
                : "本文に [ページ名] や #タグ を書くと、関連するページがここに表示されます。"}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
