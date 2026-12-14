// Small resident portraits. Kept as source so the same artwork can also
// appear as an icon inside a page and in text exports.
import { writeFile } from "node:fs/promises"
const palettes = [
  ["#ffcf72", "#3169bb", "#212736", "#fff2d8"],
  ["#f1bfa9", "#fffbec", "#603c2a", "#ffead6"],
  ["#aad8f2", "#f6b552", "#142538", "#ffebcb"],
  ["#addaac", "#f9f6d6", "#363438", "#f4c9a0"],
  ["#d5c9fa", "#4d677b", "#322d39", "#fff0d8"],
  ["#98d9cf", "#e57855", "#6d3d25", "#ffe0ce"],
  ["#eebade", "#fdf4df", "#373047", "#d99865"],
  ["#ffdf9b", "#308673", "#693e27", "#ffe0b8"],
]
const hair = [
  "M18 51C9 41 14 24 22 20l-6-6q10-3 18 0 9-11 21-5 19-3 22 10 14 3 9 15 4 7-5 17l-4-17Q54 39 47 25 36 38 24 35l-1 16Z",
  "M18 54Q4 39 21 22C28 4 49 6 57 12c20-3 28 19 24 38L73 38Q50 38 43 22 38 40 23 38l-1 16Z",
  "M17 52C6 38 16 15 30 17c5-12 25-12 31-5 14-1 22 14 20 21 8 4 5 14 0 18l-5-16c-18 3-40-10-47 1l-5 16Z",
  "M19 53Q6 45 16 34 6 24 24 20 23 7 37 11 45-1 56 10 72 8 72 19q17-2 12 12 10 10-5 20L73 38q-6 2-13-9-8 12-20 1-8 8-15 6l-3 16Z",
  "M14 58Q4 12 50 9q38 1 35 47l-9-8-2-12H60l-3-11-4 12-27-1-2 16Z",
  "M15 51Q-2 21 22 18q9-19 34-9 29-1 28 41l-10-2-1-18q-13 15-40 6l-10 16Z",
  "M15 55Q5 51 13 38 6 25 24 21q1-15 15-10 14-14 25 0 13-4 16 11 15 4 5 17 9 9-6 17l-6-17Q60 44 48 27q-6 11-24 11l-1 14Z",
  "M17 50Q5 18 25 18 34 5 64 13q22 8 18 37l-7-7V31L57 21q-6 12-31 14l-2 15Z",
]
for (const [i, [bg, shirt, h, skin]] of palettes.entries()) {
  const long = [1, 4, 5, 6].includes(i)
  const glasses = [0, 3, 7].includes(i)
  await writeFile(
    new URL("../public/avatars/" + i + ".svg", import.meta.url),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect fill="${bg}" width="100" height="100"/>
<g stroke="#242736" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
${long ? `<path fill="${h}" d="M17 43Q4 77 19 77L52 85 87 73 81 40Z"/>` : ""}
${[1, 5].includes(i) ? `<circle cx="61" cy="15" r="14" fill="${h}"/>` : ""}
<path fill="${shirt}" d="M10 105q8-30 40-30t40 30Z"/>
<path fill="${skin}" d="M41 69v9q8 12 18 0V66Z"/>
<path fill="${skin}" d="M22 47Q9 42 13 55q1 7 10 7c9 23 47 23 54 0q15-4 11-14-3-5-10 0V32L50 18 21 31Z"/>
<path fill="${h}" d="${hair[i]}"/>
${i === 2 ? `<path fill="#2f6bbc" d="M17 35q4-33 38-28 22 4 25 21l-20-6Z"/><path fill="#235da6" d="M15 33Q51 19 82 24q14 7-7 8l-22-2Z"/>` : ""}
<g fill="#282830" stroke="none"><ellipse cx="38" cy="49" rx="2.7" ry="4.2"/><ellipse cx="64" cy="49" rx="2.7" ry="4.2"/></g>
${glasses ? '<g fill="none"><circle cx="37" cy="50" r="10.5"/><circle cx="65" cy="50" r="10.5"/><path d="M48 49q2-3 6 0M26 47l-5-2m55 2 5-2"/></g>' : ""}
<path fill="none" d="M52 51l-3 6 4 1m-8 6q6 5 13-1" stroke-width="2.6"/>
<path d="M29 59h4m36 0h4" stroke="#ed9a75" stroke-width="4"/>
</g></svg>\n`,
  )
}
