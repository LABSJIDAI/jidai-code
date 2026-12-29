// How the hand-over looks: a printed report in the brand's day colours. Ink on a light ground, and one orange that is only ever used for
// something that went wrong, so that it cannot be missed and never decorates. The left margin says when and how things
// stand; the column beside it says what they are.
//
// The letters are Hanken Grotesk, and they travel inside the page: it is one file that opens anywhere and asks nobody for anything.
import { readFileSync } from "node:fs"
import path from "node:path"

const letters = (file: string, weight: number) =>
  `@font-face { font-family: "Hanken Grotesk"; font-weight: ${weight}; src: url(data:font/ttf;base64,${readFileSync(path.join(import.meta.dirname, "fonts", file)).toString("base64")}) format("truetype"); }`

export const STYLE = `
${letters("HankenGrotesk-Regular.ttf", 400)}
${letters("HankenGrotesk-SemiBold.ttf", 600)}
:root {
  color-scheme: light dark;
  --paper: #f4f6f5; --ink: #0b0f12; --quiet: #55626a; --line: #cdd5d6; --shade: #e8eceb; --wrong: #a03500; --fine: #2f57d6;
  --words: "Hanken Grotesk", system-ui, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, "SF Mono", "Cascadia Mono", Consolas, "Noto Sans Mono", "DejaVu Sans Mono", monospace;
}
@media screen and (prefers-color-scheme: dark) {
  :root { --paper: #090c0f; --ink: #edf1f3; --quiet: #98a5ac; --line: #2f3a41; --shade: #12181c; --wrong: #ff8a4a; --fine: #7f9ff7; }
}
* { box-sizing: border-box; }
html { font-size: 106.25%; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0 auto; padding: 1.75rem 1.25rem 5rem; max-width: 50.5rem;
  background: var(--paper); color: var(--ink);
  font: 1rem/1.55 var(--words); font-variant-numeric: lining-nums; overflow-wrap: anywhere;
}
h1, h2, h3, h4, p, ul, ol, dl, dd, table, pre, details, blockquote { margin: 0; }
h1, h2, h3, h4 { line-height: 1.2; text-wrap: balance; font-weight: 600; }
h1 { font-size: 2.125rem; line-height: 1.08; letter-spacing: -0.03em; }
h2 { font-size: 1.625rem; letter-spacing: -0.018em; margin-bottom: 0.75rem; }
h3, h4 { font-size: 1.125rem; line-height: 1.3; }
h3.part { font-size: 1.3125rem; margin-top: 3rem; }
h3.part + p { margin-top: 0.4rem; }
p, li, dd { text-wrap: pretty; }
p + p, p + ul, p + ol, p + pre, p + table, p + details, ul + p, ol + p, pre + p, table + p, table + details,
ul + ul, ul + ol, ol + ul, ul + details, pre + pre, pre + ul, pre + ol, ul + pre, ol + pre,
blockquote + *, .core + details { margin-top: 0.7rem; }
ul, ol { padding-inline-start: 1.25rem; }
li + li, li > ul, li > ol, li > pre, li > p { margin-top: 0.3rem; }
a { color: inherit; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.16em; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; }
:target { scroll-margin-top: 1.5rem; }
strong { font-weight: 600; }
code, pre { font-family: var(--mono); font-size: 0.8125rem; direction: ltr; unicode-bidi: isolate; }
pre {
  padding: 0.8rem 0.95rem; background: var(--shade); line-height: 1.5;
  white-space: pre-wrap; tab-size: 2; counter-reset: line;
}
pre code { font-size: inherit; }
/* Nothing may stand out of sight to the right, so lines wrap, and the numbers tell a wrapped line from a new one. */
.line { display: block; position: relative; padding-left: 4ch; }
.line::before {
  counter-increment: line; content: counter(line); position: absolute; left: 0; width: 2.6ch; text-align: right;
  color: var(--quiet); user-select: none; -webkit-user-select: none;
}
/* Somebody else's words. Only the page can draw this line, so no note can speak in the page's own voice. */
p + blockquote { margin-top: 0.2rem; }
blockquote { padding-inline-start: 0.85rem; border-inline-start: 2px solid var(--line); }
blockquote, h3, h4 { overflow: clip; overflow-clip-margin: 0.3rem; }
.quiet, .host { color: var(--quiet); }
.wrong { color: var(--wrong); font-weight: 600; }

.lead { font-size: 1.125rem; line-height: 1.45; margin-top: 0.9rem; }
.source { font-size: 0.875rem; line-height: 1.4; margin-top: 0.45rem; }
.standing { font-size: 1.1875rem; line-height: 1.42; margin-top: 1.2rem; }
.standing .wrong, .plain .wrong { font-weight: inherit; }
.limits { margin-top: 0.9rem; }
.facts { font-size: 0.875rem; line-height: 1.4; }
.facts dt { color: var(--quiet); }
nav { margin-top: 1.8rem; font-size: 0.875rem; line-height: 1.45; }
nav ul { list-style: none; padding: 0; margin-top: 0.3rem; }

section { margin-top: 4rem; }
.entry { margin-top: 2.25rem; }
.entry > :is(h3, h4) { margin-bottom: 0.3rem; }
.past > h4, .past > .text { color: var(--quiet); }
.margin { font-size: 0.875rem; line-height: 1.4; margin-bottom: 0.45rem; }
.margin p:not(.wrong) time { white-space: nowrap; }
.margin p + p { margin-top: 0.3rem; }
.mark { width: 1.72em; height: 0.77em; margin-inline-end: 0.35em; vertical-align: -0.03em; }
.mark.fine { color: var(--fine); }
.print { display: block; width: 2.6rem; height: 2.6rem; margin-bottom: 1.1rem; color: var(--fine); }
.tight .entry { margin-top: 1.4rem; }

table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 0.9375rem; line-height: 1.42; }
th, td { text-align: start; vertical-align: top; padding: 0.42rem 0; border-bottom: 1px solid var(--line); }
th:first-child, td:first-child { padding-inline-end: 1.25rem; }
th { font-weight: 400; font-size: 0.875rem; color: var(--quiet); }
td { white-space: pre-line; }
td .wrong { display: block; font-size: 0.875rem; }
summary { cursor: pointer; font-size: 0.9375rem; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.16em; }
summary:hover { text-decoration-thickness: 2px; }
details > pre, details > p { margin-top: 0.6rem; }
.terms dt { font-weight: 600; margin-top: 0.7rem; }

/* On a phone the facts stand right under the name, so that they are on the first screen there as well. */
@media screen and (max-width: 53.99rem) {
  .head { display: flex; flex-direction: column; }
  .head > .words { display: contents; }
  .standing, .limits, .head > nav { order: 1; }
  .facts { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem 1.25rem; margin-top: 1rem; }
}
@media print, (min-width: 54rem) {
  .head, .entry { display: grid; grid-template-columns: 12.5rem minmax(0, 33rem); column-gap: 2.5rem; }
  .head { grid-template-rows: auto 1fr; }
  .head > .words { grid-column: 2; grid-row: 1 / 3; }
  .head > .facts { grid-column: 1; grid-row: 1; margin-top: 0.75rem; }
  .facts div + div { margin-top: 0.5rem; }
  .head > nav { grid-column: 1; grid-row: 2; }
  .plain { margin-inline-start: 15rem; max-width: 33rem; }
  .entry { grid-template-rows: auto 1fr; }
  .entry > :is(h3, h4), .entry > .text { grid-column: 2; }
  .entry > .margin { grid-column: 1; grid-row: 1 / 3; margin: 0.16rem 0 0; }
}
@media (min-width: 54rem) {
  body { padding-top: 4.5rem; }
  h1 { font-size: 3.25rem; }
  .standing { font-size: 1.375rem; margin-top: 1.6rem; }
  .limits { margin-top: 1.1rem; }
}
@page { size: A4; margin: 18mm 18mm 20mm; @bottom-right { content: counter(page); font: 9pt "Hanken Grotesk", sans-serif; } }
@media print {
  :root { color-scheme: light; --paper: #fff; }
  html { font-size: 10.5pt; }
  body { padding: 0; max-width: none; }
  .head, .entry { grid-template-columns: 11.25rem minmax(0, 33rem); column-gap: 2rem; }
  .plain { margin-inline-start: 13.25rem; }
  h1 { font-size: 2.75rem; }
  .standing { font-size: 1.3125rem; margin-top: 1.4rem; }
  section { margin-top: 2.75rem; }
  h2, h3, h4, h2 + p, thead, summary { break-after: avoid; }
  h2 + p { break-inside: avoid; }
  p:has(+ ul, + ol, + pre) { break-after: avoid; }
  /* A promise stays on one page with its result. Its program may run on to the next, or half of every page is empty. */
  .entry, .core, tr, .terms { break-inside: avoid; }
  .entry.long { break-inside: auto; }
  thead { display: table-header-group; }
  p, li { orphans: 3; widows: 3; }
  pre { padding: 0.5rem 0.65rem; font-size: 0.6875rem; line-height: 1.4; background: none; border: 1px solid var(--line); }
  .line { break-inside: avoid; }
  .line:nth-child(-n + 3) { break-after: avoid; }
  .line:nth-last-child(-n + 3) { break-before: avoid; }
  a.out::after { content: " " attr(href); color: var(--quiet); font-size: 0.875em; }
  a.out + .host { display: none; }
  summary { text-decoration: none; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  details::details-content { content-visibility: visible; display: block; height: auto; }
}
.was { color: var(--quiet, inherit); opacity: 0.75 }
`
