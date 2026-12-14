export type Change = { kind: "same" | "added" | "removed"; text: string }

// A bounded longest-common-subsequence diff for the history view. For very
// large rewrites use the common prefix/suffix instead of a quadratic matrix.
export function lineDiff(oldText: string, newText: string): Change[] {
  const a = oldText ? oldText.split("\n") : []
  const b = newText.split("\n")
  const out: Change[] = []
  let i = 0,
    j = 0,
    m = a.length,
    n = b.length
  while (i < m && j < n && a[i] === b[j]) {
    out.push({ kind: "same", text: a[i++] })
    j++
  }
  while (i < m && j < n && a[m - 1] === b[n - 1]) {
    m--
    n--
  }
  if ((m - i) * (n - j) > 1_000_000) {
    while (i < m) out.push({ kind: "removed", text: a[i++] })
    while (j < n) out.push({ kind: "added", text: b[j++] })
  } else {
    const width = n - j + 1,
      x = i,
      y = j
    const cells = new Uint16Array((m - i + 1) * width)
    const at = (p: number, q: number) => (p - x) * width + q - y
    for (let p = m - 1; p >= i; p--)
      for (let q = n - 1; q >= j; q--) {
        cells[at(p, q)] =
          a[p] === b[q]
            ? cells[at(p + 1, q + 1)] + 1
            : Math.max(cells[at(p + 1, q)], cells[at(p, q + 1)])
      }
    while (i < m || j < n) {
      if (i < m && j < n && a[i] === b[j]) {
        out.push({ kind: "same", text: a[i++] })
        j++
      } else if (j === n || (i < m && cells[at(i + 1, j)] >= cells[at(i, j + 1)]))
        out.push({ kind: "removed", text: a[i++] })
      else out.push({ kind: "added", text: b[j++] })
    }
  }
  while (j < b.length) out.push({ kind: "same", text: b[j++] })
  return out
}
