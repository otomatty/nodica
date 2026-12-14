import test from "node:test"
import assert from "node:assert/strict"
import { customCSS } from "../src/preferences.ts"

test("personal styles apply only to the allowed card and editor selectors", () => {
  assert.equal(
    customCSS("/* 見た目 */ .page-link {color: #087654;} .page-card h3 { font-size: 1.1em; }"),
    "body main .page-link{color: #087654 !important}\nbody main .page-card h3{font-size: 1.1em !important}\n",
  )
  for (const rule of [
    "body{color:red}",
    ".page-link{position:absolute}",
    ".page-link { color:url(test) }",
    "@import 'test';",
    ".page-link, input{color:red}",
    ".paper {display:none}",
  ]) {
    assert.equal(customCSS(rule), null)
  }
})
