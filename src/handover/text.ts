// Text that somebody else wrote, made safe to put in a page. Everything in a hand-over comes from notes, and notes can
// arrive with a stranger's repository, so nothing gets into the page except through `esc` or `code`.

const ENTITY: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
const entities = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITY[c])

/**
 * Characters that take no room but can hide text, or show it in another order than it is stored in. By property and not
 * by a list, because a list is never complete. What scripts and emoji need to be written at all stays.
 */
const UNSEEN =
  /(?![\t\n\u115F\u1160\u180B-\u180D\u180F\u200C\u200D\uFE00-\uFE0F])[\p{Cc}\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]/gu
/** In a program those matter too, and so do spaces that are not the usual one: two names that look the same may not be. */
const UNSEEN_IN_CODE = /(?![\t\n ])[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu
/** No language puts more than a few marks on one letter; a stack of them paints over the lines around it. */
const STACKED = /((?:\p{M}[\u200C\u200D]*){4})[\p{M}\u200C\u200D]+/gu

const plain = (s: string) =>
  String(s ?? "")
    .toWellFormed()
    .replace(/\r\n?/g, "\n")
const named = (c: string) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`
export const clean = (s: string) => plain(s).replace(UNSEEN, "").replace(STACKED, "$1")
export const esc = (s: string) => entities(clean(s))
/** A program is there to be checked, so what would be invisible in it is shown and not taken out. */
export const visible = (s: string) =>
  plain(s)
    .replace(UNSEEN_IN_CODE, named)
    .replace(/(\p{M}{4})(\p{M}+)/gu, (_, kept: string, rest: string) => kept + [...rest].map(named).join(""))
export const code = (s: string) => entities(visible(s))
/** Each line of a program on its own, so that the page can number them: a line that wraps must not pass for two. */
export const numbered = (s: string) =>
  code(s)
    .split("\n")
    .map((l) => `<span class="line">${l}\n</span>`)
    .join("")
/** Somebody's words inside one of our sentences: a name in Arabic must not turn the sentence around. */
export const bdi = (s: string) => `<bdi>${esc(s)}</bdi>`

const LINK_URL = String.raw`https?:\/\/(?:[^\s()<>]|\([^\s()<>]{0,200}\)){1,2000}`
/** Code, a link or image, bold, emphasis. Every repetition has a limit, so that no note can make this slow. */
const INLINE = new RegExp(
  [
    "`([^`]{1,1000})`",
    String.raw`!?\[([^\[\]]{1,500})\]\((${LINK_URL})(?:\s{1,3}"[^"]{0,200}")?\)`,
    String.raw`\*\*(?=\S)((?:[^*]|\*(?!\*)){1,1000}?)(?<=\S)\*\*`,
    String.raw`(?<![\w*])\*(?=[^\s*])([^*]{1,500}?)(?<=\S)\*(?![\w*])`,
  ].join("|"),
  "gi",
)

function link(label: string, address: string, whole: string): string {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return esc(whole)
  }
  // https://bank.example@evil.example leads to the second, and looks like the first even when it is shown in full.
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return esc(whole)
  const words = clean(label).trim()
  const open = `href="${esc(url.href)}" rel="noopener noreferrer">${inline(label)}</a>`
  // The words of a link can name one site and lead to another, so unless they are the address, the page adds the site.
  if (words === url.href || `${words}/` === url.href) return `<a ${open}`
  return `<a class="out" ${open}<span class="host"> (${esc(url.host)})</span>`
}

/** One run of text with `code`, **bold**, *emphasis* and links to the web. */
export function inline(source: string): string {
  const text = clean(source)
  let out = ""
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    out += entities(text.slice(at, m.index))
    at = m.index + m[0].length
    if (m[1] !== undefined) out += `<code>${entities(m[1])}</code>`
    else if (m[3] !== undefined) out += link(m[2], m[3], m[0])
    else if (m[4] !== undefined) out += `<strong>${inline(m[4])}</strong>`
    else out += `<em>${inline(m[5])}</em>`
  }
  return out + entities(text.slice(at))
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const HEADING = /^ {0,3}#{1,6}\s+(?=\S)/
const RULE = /^ {0,3}(?:-(?: *-){2,}|\*(?: *\*){2,}|_(?: *_){2,}) *$/
const ITEM = /^( *)([-*+]|\d{1,9}[.)]) +(?=\S)/
const ROW = /^ {0,3}\|/
const depthOf = (line: string) => line.length - line.trimStart().length

/** A small part of Markdown. Anything outside it, raw HTML first of all, is shown as it was typed. */
export function markdown(source: string): string {
  const lines = clean(source)
    .split("\n")
    .map((l) => l.replace(/^[ \t]+/, (s) => s.replaceAll("\t", "    ")).trimEnd())
  return blocks(lines, 0)
}

function blocks(lines: string[], depth: number): string {
  const out: string[] = []
  const starts = (l: string) => FENCE.test(l) || HEADING.test(l) || RULE.test(l) || ITEM.test(l) || ROW.test(l)
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    const fence = FENCE.exec(line)?.[1]
    if (!line || RULE.test(line)) i++
    else if (fence) {
      const from = ++i
      while (i < lines.length && !(FENCE.exec(lines[i])?.[1] ?? "").startsWith(fence)) i++
      out.push(pre(lines.slice(from, i++)))
    } else if (HEADING.test(line)) {
      out.push(`<p dir="auto"><strong>${inline(line.replace(HEADING, "").replace(/ #+$/, ""))}</strong></p>`)
      i++
    } else if (ROW.test(line)) {
      // A table is not in the subset; its columns still line up when it is shown as typed.
      const from = i
      while (i < lines.length && ROW.test(lines[i])) i++
      out.push(pre(lines.slice(from, i)))
    } else if (ITEM.test(line) && depth < 5) {
      const list = items(lines, i)
      const first = /\d+/.exec(ITEM.exec(line)![2])
      const [open, close] = first
        ? [`<ol start="${Number(first[0])}" dir="auto">`, "</ol>"]
        : ['<ul dir="auto">', "</ul>"]
      out.push(open + list.items.map((x) => `<li>${blocks(x, depth + 1)}</li>`).join("") + close)
      i = list.end
    } else {
      const from = i++
      while (i < lines.length && lines[i] && !starts(lines[i])) i++
      const text = inline(
        lines
          .slice(from, i)
          .map((l) => l.trim())
          .join("\n"),
      )
      // The first words of a list item stand on the line of its mark.
      out.push(depth > 0 && out.length === 0 ? text : `<p dir="auto">${text}</p>`)
    }
  }
  return out.join("\n")
}
const pre = (lines: string[]) => `<pre dir="ltr"><code>${entities(lines.join("\n"))}</code></pre>`

/** The items of the list that starts at `at`, each as its own lines without the indent, and where the list ends. */
function items(lines: string[], at: number): { items: string[][]; end: number } {
  const base = depthOf(lines[at])
  const numbered = /\d/.test(ITEM.exec(lines[at])![2])
  const found: string[][] = []
  let i = at
  for (; i < lines.length; i++) {
    const line = lines[i]
    const mark = ITEM.exec(line)
    if (mark && mark[1].length <= base + 1) {
      if (mark[1].length < base || /\d/.test(mark[2]) !== numbered) break
      found.push([line.slice(mark[0].length)])
    } else if (!line) {
      const next = lines[i + 1]
      if (!next || (depthOf(next) <= base && !ITEM.test(next))) break
      found.at(-1)!.push("")
    } else if (depthOf(line) > base || (!FENCE.test(line) && !HEADING.test(line) && !RULE.test(line)))
      found.at(-1)!.push(line.slice(Math.min(depthOf(line), base + 2)))
    else break
  }
  return { items: found, end: i }
}

// ---- dates, numbers and sentences, the same on every computer

const MONTHS = "January February March April May June July August September October November December".split(" ")
/** 24 December 2026, 10:12, on the clock of the computer that makes the page. Empty when the moment is not known. */
export function moment(ms: number | null): string {
  const d = new Date(ms ?? NaN)
  if (Number.isNaN(d.getTime())) return ""
  const two = (n: number) => String(n).padStart(2, "0")
  const text = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`
  return `<time datetime="${d.toISOString()}">${text}</time>`
}
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/
/** The date in a note. A person may have written something else there, or more, which is then quoted as it is. */
export function day(date: string): string {
  const m = DATE.exec(date.trim())
  if (m) {
    const [y, month, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
    const real = new Date(Date.UTC(y, month, d))
    if (real.getUTCMonth() === month && real.getUTCDate() === d) return `${d} ${MONTHS[month]} ${m[1]}`
  }
  return `“${bdi(date)}”`
}
export function offset(ms: number): string {
  const m = -new Date(ms).getTimezoneOffset()
  if (!Number.isFinite(m) || m === 0) return "UTC"
  const rest = Math.abs(m) % 60
  return `UTC${m < 0 ? "-" : "+"}${Math.floor(Math.abs(m) / 60)}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`
}

export const num = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",")
const WORDS = "no one two three four five six seven eight nine ten eleven twelve".split(" ")
/** Small numbers read better as words in a sentence. */
export const word = (n: number) => WORDS[n] ?? num(n)
export const Word = (n: number) => word(n).replace(/^./, (c) => c.toUpperCase())
export const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
/** "a, b and c", or the first of them and how many more. What goes in is HTML already. */
export function series(html: string[], most = Infinity, more = "more"): string {
  const shown = html.length > most ? [...html.slice(0, most), `${num(html.length - most)} ${more}`] : html
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`
}
