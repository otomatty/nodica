import test from "node:test"
import assert from "node:assert/strict"
import {
  parseDocument,
  indexPage,
  pageKey,
  pageIndex,
  replaceLinks,
  relatedPages,
  codeOf,
  searchTerms,
  splitAnchor,
} from "../shared/notation.ts"
import { pageURL, toBase64, fromBase64, type Summary } from "../shared/types.ts"
import { updateStamps } from "../shared/stamps.ts"
import { lineDiff } from "../shared/diff.ts"

function summary(path: string, links: string[] = []): Summary {
  return {
    id: path,
    version: 1,
    path,
    title: path,
    preview: [],
    links,
    created: 0,
    updated: 0,
    createdBy: "a",
    editedBy: "a",
    views: 0,
    lineCount: 1,
    charCount: path.length,
    image: "",
    pinned: 0,
    deleted: 0,
    locked: false,
  }
}
test("nested decoration, tags, repeated icons and code produce the expected graph", () => {
  const s = indexPage(
    "タイトル\n[*** [青]の[赤]] #青 #緑 [赤.icon*3]\n\t[空 白#12345678]\n`[無視]` [ラベル https://example.com]\ncode:js\n [除外]\ntable:試料\n 名前\t[値]\n[/other/page]",
  )
  assert.deepEqual(s.links, ["青", "赤", "緑", "空 白", "値"])
  assert.equal(s.title, "タイトル")
  assert.equal(s.lineCount, 9)
})
test("title image is extracted from source order and supports local uploads", () => {
  assert.equal(
    indexPage("x\n[/api/files/team-n/abc.png]\n[https://example.org/a.png]").image,
    "/api/files/team-n/abc.png",
  )
  assert.equal(indexPage("x\n[[https://example.org/l.jpg]]").image, "https://example.org/l.jpg")
  assert.equal(indexPage("x\ncode:md\n [https://example.org/unseen.jpg]").image, "")
  assert.equal(indexPage("\n\n 後からタイトル").title, "後からタイトル")
})
test("code, table, and blank line ranges stay in sync with physical line positions", () => {
  const raw = "A\ncode:a.ts\n a\n  b\n\ntable:tbl\n X\tY\ncode:a.ts\n z\n"
  const table = parseDocument(raw)
  assert.deepEqual(
    table.map((b) => [b.type, b.line, b.end]),
    [
      ["title", 1, 1],
      ["codeBlock", 2, 4],
      ["line", 5, 5],
      ["table", 6, 7],
      ["codeBlock", 8, 9],
      ["line", 10, 10],
    ],
  )
  assert.equal(table.map((b) => raw.slice(b.start, b.stop)).join("\n"), raw)
  assert.equal(codeOf(raw, "a.ts"), "a\n b\nz")
  assert.equal(codeOf(raw, "no"), null)
})
test("2-hop groups survive missing targets and old aliases, with deduplication", () => {
  const a = summary("A", ["B", "空", "旧C", "C"])
  const b = summary("B", ["A", "空", "C", "旧C"])
  const c = summary("C")
  const d = summary("D", ["空"])
  const index = pageIndex([a, b, c, d], [["旧C", "C"]])
  assert.equal(index.byName.get(pageKey("旧C")), c)
  assert.deepEqual(relatedPages(index, "A", a.links), {
    backlinks: [b],
    linked: [b, c],
    missing: ["空"],
    groups: [
      { label: "空", pages: [b, d] },
      { label: "旧C", pages: [b] },
    ],
  })
  assert.deepEqual(relatedPages(index, "C", []).backlinks, [a, b])
})
test("rename updates internal links but leaves source code, unrelated links and text intact", () => {
  const raw =
    "旧\n[旧] #旧 [旧.icon*3] [[旧.icon]] [旧#abcdef12] [別]\n[** [旧]の話] `[旧]`\ncode:txt\n [旧]\ntable:表\n [旧]\t[旧]\n旧"
  let next = raw
  for (const r of replaceLinks(raw, "旧", "新 ページ"))
    next = next.slice(0, r.from) + r.insert + next.slice(r.to)
  assert.equal(
    next,
    "旧\n[新 ページ] [新 ページ] [新 ページ.icon*3] [[新 ページ.icon]] [新 ページ#abcdef12] [別]\n[** [新 ページ]の話] `[旧]`\ncode:txt\n [旧]\ntable:表\n [新 ページ]\t[新 ページ]\n旧",
  )
})
test("title normalization and query splitting respect Japanese and encoded URL delimiters", () => {
  assert.equal(pageKey(" ＷＥＢ_ ＡＰＩ "), "web api")
  assert.deepEqual(searchTerms("  Ｙｊｓ　編集 "), ["yjs", "編集"])
  assert.deepEqual(splitAnchor("C# 入門"), { title: "C# 入門", anchor: "" })
  assert.equal(pageURL("notes", "A ? /#"), "/notes/A_%3F_%2F%23")
  const title = "旅".repeat(179)
  assert.equal(indexPage(title + "🌸").title, title)
  assert.equal(indexPage("旅".repeat(178) + "🌸").title, "旅".repeat(178) + "🌸")
  assert.doesNotThrow(() => pageURL("notes", indexPage(title + "🌸").title))
})
test("huge icon repeats render safely as literal source", () => {
  assert.equal(indexPage("Title\n[avatar.icon*99999999]").links.length, 0)
  assert.equal(indexPage("Title\n" + "a".repeat(6500)).lineCount, 2)
})
test("line identifiers and authors survive insertions and moves", () => {
  const first = "title\na\nb\nc"
  const initial = updateStamps("", [], first, "alice", 1)
  const moved = updateStamps(first, initial, "title\nc\na\nnew\nb", "bob", 2)
  assert.deepEqual(
    [moved[0], moved[1], moved[2], moved[4]],
    [initial[0], initial[3], initial[1], initial[2]],
  )
  assert.equal(moved[3].user, "bob")
  assert.equal(new Set(moved.map((s) => s.id)).size, 5)
  const edited = updateStamps(first, initial, "title\na\nb!\nc", "bob", 3)
  assert.equal(edited[2].id, initial[2].id)
  assert.equal(edited[2].user, "bob")
})
test("diff reconstructs both versions including repeated lines", () => {
  const pairs = [
    ["a\nb\na\nc", "a\nA\nb\nc\nd"],
    ["one", "one"],
    ["a\nb\n", "b\n"],
    ["x\n".repeat(1200), "y\n".repeat(1200)],
  ]
  for (const [a, b] of pairs) {
    const diff = lineDiff(a, b)
    assert.equal(
      diff
        .filter((d) => d.kind !== "added")
        .map((d) => d.text)
        .join("\n"),
      a,
    )
    assert.equal(
      diff
        .filter((d) => d.kind !== "removed")
        .map((d) => d.text)
        .join("\n"),
      b,
    )
  }
})
test("Cloudflare and browser transport round-trip binary CRDT updates without truncation", () => {
  const data = Uint8Array.from({ length: 100000 }, (_, i) => i % 251)
  assert.deepEqual(fromBase64(toBase64(data)), data)
})
test("downloadable files stay separate from page links", () => {
  const url = "/api/files/team-name/abc123.bin"
  const s = "t\n[会議資料 1.pdf " + url + "]\n[" + url + " 予定表.pdf]\n[[/covers/ideas.svg]]"
  const blocks = parseDocument(s)
  assert.deepEqual(indexPage(s).links, [])
  assert.equal(indexPage(s).image, "/covers/ideas.svg")
  assert.equal(blocks[3].type === "line" && blocks[3].nodes[0].type, "strongImage")
  assert.equal(
    blocks[1].type === "line" && blocks[1].nodes[0].type === "link" && blocks[1].nodes[0].content,
    "会議資料 1.pdf",
  )
})

import { attachmentRefs } from "../shared/notation.ts"
test("attachment spans include table cells and captions but skip code and other projects", () => {
  const image = "/api/files/my-note/01.png",
    file = "/api/files/my-note/02.bin"
  const body = [
    "資料",
    "[[" + image + "]]",
    "[資料 1 " + file + "]",
    "code:txt",
    " [" + file + "]",
    "table:表",
    " 名前\t[" + image + "]",
    "[/api/files/other/03.png]",
    "`[" + image + "]`",
  ].join("\n")
  const refs = attachmentRefs(body, "my-note")
  assert.deepEqual(
    refs.map((r) => body.slice(r.from, r.to)),
    [image, file, image],
  )
})
