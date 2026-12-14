import type { Stamp } from "./types"

export const randomId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 24)

// Preserve a line's permalink and author across edits, insertions and moves.
// Identical prefix/suffix lines are matched first, then moved lines, then edits.
export function updateStamps(
  before: string,
  previous: Stamp[],
  after: string,
  user: string,
  time: number,
): Stamp[] {
  const a = previous.length ? before.split("\n") : []
  const b = after.split("\n")
  const result: Stamp[] = new Array(b.length)
  let from = 0,
    old = a.length - 1,
    end = b.length - 1
  while (from <= old && from <= end && a[from] === b[from]) {
    result[from] = previous[from]
    from++
  }
  while (old >= from && end >= from && a[old] === b[end]) result[end--] = previous[old--]
  const available = new Map<string, number[]>()
  for (let i = old; i >= from; i--) {
    const list = available.get(a[i])
    if (list) list.push(i)
    else available.set(a[i], [i])
  }
  const used = new Set<number>()
  for (let i = from; i <= end; i++) {
    const j = available.get(b[i])?.pop()
    if (j !== undefined) {
      result[i] = previous[j]
      used.add(j)
    }
  }
  let next = from
  for (let i = from; i <= end; i++)
    if (!result[i]) {
      while (used.has(next)) next++
      result[i] = { id: (next <= old ? previous[next++]?.id : null) ?? randomId(), updated: time, user }
    }
  return result
}
