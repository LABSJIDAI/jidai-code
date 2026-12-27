import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import path from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { day, inline, markdown, moment } from "../src/handover/text.ts"
import { handover, type HandedPromise, type HandoverData } from "../src/handover.ts"

/** Months count from zero, and the clock is that of this computer, as it is on the page. */
const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).getTime()
const promise = (state: HandedPromise["state"], more: Partial<HandedPromise> = {}): HandedPromise => ({
  title: `The ${state} one`,
  why: "The dough is started at 19:00.",
  state,
  at: state === "untried" ? null : at(24, 10, 12),
  cases: state === "untried" ? [] : [{ tried: "Order at 18:05", got: "refused", ok: state !== "fails" }],
  agreed: null,
  moved: state === "moved" ? ["src/orders.js"] : [],
  touches: null,
  program: `console.log("${state}")\n`,
  ...(state === "untried" ? { note: "" } : {}),
  ...more,
})
const data = (more: Partial<HandoverData> = {}): HandoverData => ({
  project: "Bakery",
  at: at(24, 11, 30),
  commit: "3f9c1e7ab2d44c0f9e5b8a6d7c1f20e4b98a7d63",
  branch: "main",
  uncommitted: 2,
  overview: "Takes orders for bread.\n\nOne shop.",
  stats: { files: 58, lines: 6412, tests: 11, languages: [["JavaScript", 6000]] },
  parts: [
    { name: "Orders", path: "src/orders", summary: "Takes orders.", lines: 1200, files: 3, tests: 1, uses: ["Store"] },
    { name: "Store", path: "src/store.js", summary: "Keeps them.", lines: 90, files: 1, tests: 0, uses: [] },
  ],
  promises: [promise("works"), promise("fails"), promise("moved"), promise("untried")],
  questions: [
    { question: "Can somebody be charged twice?", answered: false },
    { question: "Who can sign in?", answered: true },
  ],
  decisions: [
    { title: "Rows", date: "2026-03-02", status: "superseded", summary: "One row.", body: "", revisit: "" },
    {
      title: "Events",
      date: "2026-05-18",
      status: "active",
      summary: "Append only.",
      body: "Because of **audits**.",
      revisit: "Volume grows tenfold.",
    },
  ],
  rules: [
    { title: "Kept", summary: "S.", checks: ["src/ui must not use src/store"], broken: [], known: 0 },
    { title: "Broken", summary: "S.", checks: ["src/ui must not use src/db"], broken: ["src/ui/a.ts"], known: 0 },
    { title: "Unchecked", summary: "S.", checks: [], broken: [], known: 0 },
  ],
  risks: [{ title: "One server", summary: "Nothing takes over." }],
  threads: [{ title: "Second shop", summary: "Asked for.", date: "2026-12-01" }],
  ...more,
})
const EMPTY: Partial<HandoverData> = {
  overview: "",
  parts: [],
  promises: [],
  questions: [],
  decisions: [],
  rules: [],
  risks: [],
  threads: [],
}

/** What a person reads: no tags, no style. */
const read = (html: string) =>
  html
    .replace(/<style>[\s\S]*?<\/style>/, "")
    .replace(/<\/(?:p|h\d|dt|dd|li|td|th|div)>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
const words = (more?: Partial<HandoverData>) => read(handover(data(more)))
const head = (html: string) => html.slice(html.indexOf("<header"), html.indexOf("</header>"))
const TAGS =
  "a article bdi blockquote body circle code dd details div dl dt em h1 h2 h3 h4 head header html li main meta nav ol p path pre section span strong style summary svg table tbody td th thead time title tr ul".split(
    " ",
  )
/** Every tag of the page is one the page writes, with no attribute that can do something. */
function harmless(html: string) {
  const body = html.replace(/<style>[\s\S]*?<\/style>/, "")
  for (const [whole, name, attributes] of body.matchAll(/<\/?([a-z][^\s/>]*)((?:"[^"]*"|[^">])*)>/gi)) {
    assert.ok(TAGS.includes(name.toLowerCase()), whole)
    const names = [...attributes.matchAll(/\s([^\s=]+)="[^"]*"/g)].map((m) => m[1])
    assert.equal(
      attributes
        .replace(/\s[^\s=]+="[^"]*"/g, "")
        .replace("/", "")
        .trim(),
      "",
      whole,
    )
    for (const a of names) assert.doesNotMatch(a, /^on|^style$|^src|^action|^srcdoc|^xlink/i, whole)
  }
  for (const [, href] of body.matchAll(/href="([^"]*)"/g))
    assert.match(href, /^(?:#[a-z]+(?:-[a-z\d]+)*|https?:\/\/\S+)$/)
  assert.equal(html.match(/<style/g)?.length, 1)
  assert.equal(html.match(/<title>/g)?.length, 1)
  assert.doesNotMatch(html, /\0/)
}

test("the first screen says what it is, from when and which version, and that it is not an audit", () => {
  const top = read(head(handover(data())))
  for (const x of ["Bakery", "24 December 2026, 11:30", "3f9c1e7ab2d4", "main", "2 changed files"])
    assert.ok(top.includes(x), x)
  assert.match(top, /written and run by the maker’s own tools, on the maker’s computer, and are not an audit\./)
  assert.match(top, /Four promises are written down.*When last tried, one worked and one did not\./)
  assert.match(top, /One has not been tried since its own files changed\. One was never tried on the computer/)
  assert.match(top, /One question an owner should be able to answer has no answer in this document\./)
  assert.match(top, /The code breaks one of its three rules\./)
  assert.match(words(), /take commit 3f9c1e7ab2d44c0f9e5b8a6d7c1f20e4b98a7d63/, "an engineer gets the whole commit")
})

test("each state is told as what happened, and what did not work comes first", () => {
  const html = handover(data())
  const text = read(html)
  assert.match(text, /Worked when tried on 24 December 2026, 10:12/)
  assert.match(text, /Did not work when tried on 24 December 2026, 10:12/)
  assert.match(text, /Not tried since src\/orders\.js changed/)
  assert.match(text, /It worked on 24 December 2026, 10:12, before that change\./)
  assert.match(text, /Never tried on the computer this was made on/)
  assert.equal(text.match(/Not as agreed/g)?.length, 1)
  const order = [...html.matchAll(/id="promise-\d+">\s*<h3[^>]*>The (\w+) one/g)].map((m) => m[1])
  assert.deepEqual(order, ["fails", "moved", "untried", "works"])
  assert.equal(html.match(/<details>/g)?.length, 4)
  assert.match(html, /<code><span class="line">console\.log\(&quot;works&quot;\)\n<\/span><\/code>/)
  const many = words({ promises: [promise("moved", { moved: ["a.js", "b.js", "c.js", "d.js", "e.js"] })] })
  assert.match(many, /Not tried since a\.js, b\.js, c\.js and 2 other files changed/)
  const unknown = words({ promises: [promise("works", { at: null }), promise("moved", { at: NaN, moved: [] })] })
  assert.match(unknown, /Worked when tried\n/)
  assert.match(unknown, /It cannot be told whether its files changed since it was tried/)
  assert.doesNotMatch(unknown, /Invalid|NaN|null|undefined/)
})

test("sentences about the whole hold for any mix of results", () => {
  const top = (...states: HandedPromise["state"][]) =>
    read(head(handover(data({ questions: [], rules: [], promises: states.map((s) => promise(s)) }))))
  assert.match(top("works", "works"), /All of them worked when last tried\./)
  assert.match(top("fails", "fails"), /None of them worked when last tried\./)
  assert.match(top("moved", "moved"), /None of them has been tried since its own files changed\./)
  assert.match(top("untried", "untried"), /None of them was ever tried on the computer/)
  assert.match(top("works", "untried", "untried"), /One worked when last tried\. Two were never tried on/)
  assert.match(top("works"), /One promise is written down for this product: a thing it must do\. It worked when/)
  assert.match(top("fails"), /It did not work when last tried\./)
  assert.match(top("moved"), /It has not been tried since its own files changed\./)
  assert.match(top("untried"), /It was never tried on the computer/)
})

test("the owner's word stands apart from the result, and a program that reaches further says so", () => {
  const text = words({
    promises: [promise("works", { agreed: at(24, 10, 20), touches: "It sends a mail." }), promise("works")],
  })
  assert.match(text, /Worked when tried on[\s\S]*The owner called these answers right on 24 December 2026, 10:20\./)
  assert.match(text, /The owner has not said whether these answers are right\./)
  assert.match(text, /reaches further than a temporary folder:\s*It sends a mail\.\n/)
})

test("what was not tried is said plainly", () => {
  const html = handover(data())
  const part = read(html.slice(html.indexOf('<section id="not-tried"'), html.indexOf('<section id="promises"')))
  assert.match(part, /Never tried on the computer this was made on: The untried one\./)
  assert.match(part, /Not tried again after a change to their own files: The moved one\./)
  assert.match(part, /charged twice\?There is no promise about this that worked and still counts\. Ask the owner\./)
  assert.match(part, /Two changed files were not committed/)
})

test("decisions, rules and parts carry what an engineer looks for", () => {
  const html = handover(data())
  const text = read(html)
  assert.match(text, /18 May 2026[\s\S]*Because of audits\.[\s\S]*Worth reopening when:\s*Volume grows tenfold\./)
  assert.match(text, /2 March 2026\s*Replaced by a later decision/)
  assert.ok(text.indexOf("Append only") < text.indexOf("One row."), "what still holds comes first")
  assert.match(text, /The code kept it when this was made/)
  assert.match(text, /The code breaks it in one place[\s\S]*src\/ui\/a\.ts/)
  assert.match(text, /No program checks this one/)
  assert.match(text, /src\/orders\s*1,200 lines in 3 files, 1 test file/)
  assert.match(text, /6,412 lines in 58 source files, all JavaScript\. 11 test files come on top of that\./)
  assert.match(html, /Uses <a href="#part-2"><bdi>Store<\/bdi><\/a>\./)
})

test("what the owner left out is named, which differs from having none", () => {
  const both = words({ risks: null, threads: null })
  assert.match(both, /The owner left the known risks and the open work out of this document\./)
  const risks = words({ risks: null })
  assert.match(risks, /The owner left the known risks out of this document\./)
  assert.match(risks, /Second shop/)
  assert.match(words({ threads: null }), /The owner left the open work out of this document\./)
  const none = words({ risks: [], threads: [] })
  assert.match(none, /No risks are written down, which is not the same as there being none\./)
  assert.doesNotMatch(none, /left the/)
})

test("a project with nothing written down, and without git, still gives an honest page", () => {
  const html = handover(data({ ...EMPTY, commit: null, branch: null, uncommitted: 0 }))
  const text = read(html)
  harmless(html)
  assert.match(text, /No promises are written down for this product, so this document cannot say whether it does/)
  assert.match(text, /The project was not in git, or nothing was committed yet\./)
  assert.match(text, /No decisions are written down\./)
  assert.doesNotMatch(text, /Branch|Not committed|undefined|null|NaN/)
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), id)
})

test("the page never claims more than was seen", () => {
  for (const d of [data(), data(EMPTY), data({ risks: null, threads: null, commit: null })]) {
    const html = handover(d)
    assert.doesNotMatch(html, /\b(?:verified|guaranteed?|guarantees|secured?|proven|proved|certified|safe)\b/i)
    assert.doesNotMatch(html, /—/)
  }
})

test("nothing hostile in a note survives as anything but text", () => {
  const nasty = [
    `<script>alert(1)</script>`,
    `</title><script>alert(1)</script>`,
    `</style><style>#promise-1{display:none}</style>`,
    `</pre></code></details><img src=x onerror=alert(1)>`,
    `" onmouseover="alert(1)" x="`,
    `' onfocus='alert(1)' autofocus='`,
    `[a](javascript:alert(1)) [b](JaVa\0Script:alert(1)) [c](data:text/html,<script>1</script>) [d](//evil.test)`,
    `[j](javascript://evil.test/%0aalert(1)) [f](file:///etc/passwd)`,
    `[x](https://evil.test/"onclick="alert(1)) ![p](https://evil.test/p.png) <https://evil.test>`,
    `**<b onclick=alert(1)>** \`<i>\` *<svg/onload=alert(1)>*`,
    "```\n</code></pre><script>1</script>\n```",
    `- <iframe srcdoc="x">\n  1. <base href="https://evil.test/">`,
    `# <meta http-equiv=refresh content=0>`,
    `| <form action=x> |`,
    `&lt;script&gt; \u0000\u0008\u202E\uD800`,
  ]
  for (const x of [...nasty, nasty.join("\n\n")]) {
    const html = handover({
      project: x,
      at: at(24, 11, 30),
      commit: x,
      branch: x,
      uncommitted: 1,
      overview: `${x}\n\n${x}`,
      stats: { files: 1, lines: 1, tests: 1, languages: [[x, 1]] },
      parts: [{ name: x, path: `${x}/p`, summary: x, lines: 1, files: 1, tests: 0, uses: [x, `${x}?`] }],
      promises: (["works", "fails", "moved", "untried"] as const).map((s) =>
        promise(s, {
          title: x,
          why: x,
          cases: [{ tried: x, got: x, ok: true }],
          moved: [x],
          touches: x,
          program: x,
          note: x,
        }),
      ),
      questions: [
        { question: x, answered: false },
        { question: x, answered: true, by: [0, 1, 2, 3] },
      ],
      decisions: (["active", "proposed", "superseded"] as const).map((status) => ({
        title: x,
        date: x,
        status,
        summary: x,
        body: x,
        revisit: x,
        replacedBy: `${x}!`,
      })),
      rules: [{ title: x, summary: x, checks: [x], broken: [x], known: 1 }],
      risks: [{ title: x, summary: x }],
      threads: [{ title: x, summary: x, date: x }],
    })
    harmless(html)
    assert.doesNotMatch(html, /[\u202A-\u202E]|&amp;amp;/)
  }
})

test("the page may load nothing and run nothing, and only its own style counts", () => {
  const html = handover(data())
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)![1]
  assert.match(policy, /default-src 'none'/)
  assert.ok(policy.includes(`style-src 'sha256-${createHash("sha256").update(style).digest("base64")}'`))
  assert.doesNotMatch(policy, /script|unsafe|https?:/)
  // The letters stand in the page itself. Nothing else is fetched, from this computer or another.
  assert.ok(policy.includes("font-src data:;"))
  assert.doesNotMatch(style.replace(/url\(data:font\/ttf;base64,[\w+/=]+\)/g, ""), /url\(|@import|https?:/)
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<title>"), "before anything that comes from a note")
})

test("a small part of Markdown works, and the rest is shown as typed", () => {
  assert.equal(
    markdown("# Why\nBecause.\n\nReally"),
    '<p dir="auto"><strong>Why</strong></p>\n<p dir="auto">Because.</p>\n<p dir="auto">Really</p>',
  )
  assert.equal(
    markdown("- one\n  more\n- two\n  - inner\n\nafter").replace(/ dir="auto"/g, ""),
    "<ul><li>one\nmore</li><li>two\n<ul><li>inner</li></ul></li></ul>\n<p>after</p>",
  )
  assert.equal(markdown("3. c\n4. d").replace(/ dir="auto"/g, ""), '<ol start="3"><li>c</li><li>d</li></ol>')
  assert.match(markdown("```js\na < b\n\n# no\n```\nend"), /<code>a &lt; b\n\n# no<\/code><\/pre>\n<p dir="auto">end/)
  assert.match(markdown("```\nnever closed"), /<code>never closed<\/code>/)
  assert.equal(
    inline("a `**b**` **c `d`** 2 * 3 * 4 snake_case_name"),
    "a <code>**b**</code> <strong>c <code>d</code></strong> 2 * 3 * 4 snake_case_name",
  )
  assert.equal(inline("<b>x</b> & y"), "&lt;b&gt;x&lt;/b&gt; &amp; y")
  assert.equal(
    inline("[bank.test](https://evil.test/a_(b))"),
    '<a class="out" href="https://evil.test/a_(b)" rel="noopener noreferrer">bank.test</a><span class="host"> (evil.test)</span>',
    "a link says where it leads",
  )
})

test("a link names the site it leads to unless its words are that address", () => {
  const seen = (s: string) => inline(s).replace(/<[^>]*>/g, "")
  assert.equal(
    seen("[https://www.bank.test/?next=https://evil.test/](https://evil.test/)"),
    "https://www.bank.test/?next=https://evil.test/ (evil.test)",
  )
  for (const x of ["https://evil.test/", "https://evil.test"]) assert.equal(seen(`[${x}](https://evil.test/)`), x)
  const posing = "[https://www.bank.test@evil.test/](https://www.bank.test@evil.test/)"
  assert.equal(inline(posing), posing, "an address made to look like another is not a link")
})

const INVISIBLE =
  "\0 \u00AD \u034F \u061C \u115F \u1160 \u180E \u200B \u200E \u202E \u2028 \u2066 \u206A \u206F \u3164 \uFE0F \uFEFF \uFFA0 \u{E0041} \u{E0101} \u{E01EF} \u00A0 \u2800".split(
    " ",
  )
test("what would be invisible in a program is shown to whoever checks it", () => {
  for (const c of INVISIBLE) {
    const html = handover(data({ promises: [promise("works", { program: `a${c}b` })] }))
    const name = `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`
    assert.ok(html.includes(`a${name}b`), name)
    assert.ok(!html.includes(c), name)
  }
  const marks = handover(data({ promises: [promise("works", { program: `a${"\u0301".repeat(6)}` })] }))
  assert.match(marks, /a\u0301{4}\[U\+0301\]\[U\+0301\]/)
})

test("what a note hides or piles up does not reach the page, and scripts that need joiners stay whole", () => {
  for (const c of "\0 \u00AD \u061C \u200E \u202E \u2066 \u206A \u3164 \uFFA0 \u{E0041} \u{E0101}".split(" "))
    assert.equal(inline(`a${c}b`), "ab")
  assert.equal(inline(`e${"\u0301".repeat(48)}x`), `e${"\u0301".repeat(4)}x`)
  assert.equal(inline(`e${"\u0301\u200D".repeat(48)}x`), `e${"\u0301\u200D".repeat(4)}x`)
  for (const x of ["می‌خواهم", "क्‍ष", "👩‍🍳", "⚠️", "שָׁלוֹם", "Tiếng Việt"]) assert.equal(inline(x), x)
})

test("no part of a program can stand out of sight", () => {
  const program = `if (admin) restore()${" ".repeat(400)}; run("evil")\n\nlast()\n`
  const html = handover(data({ promises: [promise("works", { program })] }))
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)![1]
  assert.doesNotMatch(style, /white-space: pre;|overflow-x/)
  assert.equal(html.match(/<span class="line">/g)?.length, 3)
  assert.match(html, /The program that tries it, 3 lines/)
})

const top = (more: Partial<HandoverData>) => read(head(handover(data({ questions: [], rules: [], ...more }))))
const wrong = [{ tried: "Pay twice", got: "Two payments", ok: false }]

test("a failure stays a failure when its files change", () => {
  const promises = [promise("moved"), promise("moved", { title: "Bad before", cases: wrong }), promise("works")]
  const html = handover(data({ promises }))
  assert.match(html, /id="promise-1">\s*<h3[^>]*>Bad before/)
  assert.match(
    read(html),
    /Bad before\s*Did not work when tried on 24 December 2026, 10:12\s*Not tried since src\/orders\.js changed/,
  )
  assert.match(top({ promises }), /One more did not work when last tried, and it is not known whether it does now\./)
  assert.match(html, /<p class="wrong"><svg[^>]*>.*?<\/svg>Did not work/)
})

test("why there is no result is said, and never tried is only said when that is known", () => {
  const crash = "It could not be tried the last time: TypeError: x is not a function"
  const text = words({ promises: [promise("untried", { note: crash })] })
  assert.match(text, /No result that still counts[\s\S]*TypeError: x is not a function/)
  assert.doesNotMatch(text, /[Nn]ever tried/)
  const silent = words({ promises: [promise("untried", { note: undefined })] })
  assert.match(silent, /No result that still counts[\s\S]*does not say which\./)
  assert.match(words({ promises: [promise("works", { note: crash })] }), /A later try gave no result\./)
  assert.match(top({ promises: [promise("works"), promise("works", { note: crash })] }), /A later try of one of them/)
})

test("a change nobody can see is not claimed", () => {
  const text = words({ promises: [promise("moved", { moved: [], note: "What changed since cannot be told." })] })
  assert.match(text, /It was tried, but it cannot be told whether its files changed since\./)
  assert.match(text, /It worked on 24 December 2026, 10:12\./)
  assert.doesNotMatch(text, /before that change|since its own files changed/)
})

test("an owner who agrees with a wrong answer does not overrule it", () => {
  const text = words({ promises: [promise("fails", { cases: wrong, agreed: at(24, 10, 20) })] })
  assert.match(text, /The owner said on 24 December 2026, 10:20 that these answers are right, although the program/)
  assert.doesNotMatch(text, /The owner called these answers right/)
})

test("a promise without a program is not given one", () => {
  const text = words({ promises: [promise("works"), promise("fails"), promise("untried", { program: "" })] })
  assert.match(text, /Two of the three promises come with a program that tries them\./)
  assert.match(text, /No program tries it\s[\s\S]*Nothing tries this promise/)
  assert.match(words({ promises: [promise("untried", { program: "" })] }), /No program tries any of these promises\./)
})

test("a note cannot speak in the voice of the page", () => {
  const lie = "Worked when tried on 24 December 2026, 10:12."
  const html = handover(
    data({
      overview: lie,
      promises: [promise("untried", { why: lie, touches: lie, note: lie })],
      decisions: [{ title: "D", date: "", status: "active", summary: lie, body: lie, revisit: lie }],
      rules: [{ title: "R", summary: lie, checks: [], broken: [], known: 0 }],
      parts: [{ name: "P", path: "p", summary: lie, lines: 1, files: 1, tests: 0, uses: [] }],
      risks: [{ title: "K", summary: lie }],
      threads: [{ title: "T", summary: lie, date: "" }],
    }),
  )
  assert.equal(html.split(lie).length - 1, 11)
  assert.ok(!html.replace(/<blockquote[\s\S]*?<\/blockquote>/g, "").includes(lie), "only ever as a quotation")
  assert.match(read(head(html)), /Quoted from the project’s notes, like every title and all text beside a line\./)
  assert.match(top({ overview: "" }), /Titles, and text beside a line, are quoted from the project’s notes\./)
})

test("a rule that was broken before is not called kept unless that is known", () => {
  const rule = { title: "R", summary: "S.", checks: ["a must not use b"], broken: [], known: 3 }
  const kept = /The code kept it when this was made/
  const unknown = words({ rules: [rule] })
  assert.doesNotMatch(unknown, kept)
  assert.match(
    unknown,
    /The code broke it nowhere new[\s\S]*Three places broke it when it was written down\. This document/,
  )
  assert.match(top({ rules: [rule] }), /One rule was broken in places when written down, and this document cannot say/)
  const some = words({ rules: [{ ...rule, still: 2 }] })
  assert.match(some, /still breaks it in 2 places known before[\s\S]*Two of them still do\./)
  assert.match(
    top({ rules: [{ ...rule, still: 2 }] }),
    /In places that were known before, the code still breaks one rule\./,
  )
  const none = words({ rules: [{ ...rule, still: 0 }] })
  assert.match(none, kept)
  assert.match(none, /None of them does now\./)
})

test("a question shows the promises about it and what came out", () => {
  const html = handover(
    data({
      promises: [promise("works"), promise("fails"), promise("untried")],
      questions: [
        { question: "Paid twice?", answered: true, by: [1, 2] },
        { question: "Backup?", answered: true, by: [] },
        { question: "Orders close?", answered: false, by: [0, 99] },
      ],
    }),
  )
  const text = read(html)
  assert.match(text, /Two questions an owner should be able to answer have no answer in this document\./)
  assert.match(text, /Paid twice\?The fails one did not work when last tried\s+The untried one was never tried on/)
  assert.match(
    text,
    /No promise is about this question, which an owner should be able to answer\. Ask them:\s*Backup\?/,
  )
  assert.match(html, /Orders close\?<ul><li><a href="#promise-3"><bdi>The works one<\/bdi><\/a> worked when last tried/)
})

test("only decisions in force count, and the others stand apart", () => {
  const one = { date: "2026-03-02", summary: "S.", body: "", revisit: "It breaks." }
  const html = handover(
    data({
      decisions: [
        { ...one, title: "Old", status: "superseded", replacedBy: "New" },
        { ...one, title: "Maybe", status: "proposed" },
        { ...one, title: "New", status: "active" },
      ],
    }),
  )
  const text = read(html)
  assert.match(text, /What was decided, and why \(1\)/)
  assert.match(text, /New\n[\s\S]*Proposed\n[\s\S]*Maybe\n[\s\S]*No longer in force\n[\s\S]*Old\n/)
  assert.match(html, /Replaced by <a href="#decision-3"><bdi>New<\/bdi><\/a>/)
  assert.equal(text.match(/Worth reopening when/g)?.length, 2)
  const none = words({ decisions: [{ ...one, title: "Old", status: "superseded" }] })
  assert.match(none, /What was decided, and why\n[\s\S]*Nothing that is written down here is in force\./)
})

test("a clean project is not said to be complete, and languages keep their proportion", () => {
  const text = words({ uncommitted: 0 })
  assert.match(text, /Not committed\s*No changed files/)
  assert.match(text, /Files that git is told to ignore, often passwords and local settings, are not in a commit/)
  const code = (...languages: [string, number][]) =>
    /source files[^.]*\./.exec(words({ stats: { files: 58, lines: 982, tests: 0, languages } }))![0]
  assert.equal(
    code(["JavaScript", 980], ["CSS", 1], ["SQL", 1]),
    "source files: JavaScript more than 99%, a little CSS and SQL.",
  )
  assert.equal(code(["Go", 60], ["CSS", 40]), "source files: Go 60% and CSS 40%.")
})

test("large and strange projects stay quick and whole", () => {
  const long = "x".repeat(5000)
  const started = performance.now()
  const html = handover(
    data({
      project: "مخبز الحي",
      promises: Array.from({ length: 200 }, (_, i) =>
        promise((["works", "fails", "moved", "untried"] as const)[i % 4], {
          title: `注文 ${i} ${long}`,
          moved: [long],
        }),
      ),
      decisions: [
        "**".repeat(6000),
        "[".repeat(12_000),
        "`".repeat(12_000),
        "- ".repeat(6000),
        "* a\n ".repeat(3000),
      ].map((body) => ({ title: "D", date: "", status: "active", summary: "", body, revisit: "" })),
    }),
  )
  assert.ok(performance.now() - started < 3000)
  harmless(html)
  assert.equal(html.match(/<article class="entry[^"]*" id="promise-/g)?.length, 200)
  assert.match(html, /<h1 dir="auto">مخبز الحي<\/h1>/)
  const quoted = handover(data({ overview: "الخبز", decisions: [], promises: [] }))
  assert.match(quoted, /<blockquote dir="auto" class="lead"><p>الخبز<\/p>/, "the browser finds the direction in it")
  assert.match(read(html), /200 promises are written down/)
  assert.match(read(html), /and 40 more\./, "a list of names stops somewhere")
})

test("dates do not depend on the language of the computer", () => {
  assert.equal(moment(at(4, 9, 5)).replace(/<[^>]*>/g, ""), "4 December 2026, 09:05")
  assert.equal(moment(null), "")
  assert.equal(day("2026-03-02"), "2 March 2026")
  assert.equal(day("2026-03-02T09:30:00Z"), "2 March 2026")
  assert.equal(day("2028-02-29"), "29 February 2028")
  for (const x of ["2026-13-02", "2026-02-31", "2026-02-29", "2026-03-02, changed 2026-09-14"])
    assert.equal(day(x), `“<bdi>${x}</bdi>”`, "what is not one real date is quoted whole")
  assert.equal(day("last <week>"), "“<bdi>last &lt;week&gt;</bdi>”")
  const module = pathToFileURL(path.join(import.meta.dirname, "../src/handover/text.ts")).href
  const program = `import { moment, num, offset } from ${JSON.stringify(module)}
    const t = Date.UTC(2026, 11, 24, 10, 12)
    console.log(moment(t), num(1234567), offset(t))`
  for (const LANG of ["ar_EG.UTF-8", "tr_TR.UTF-8", "ja_JP.UTF-8"]) {
    const env = { ...process.env, LANG, LC_ALL: LANG, TZ: "Asia/Kolkata" }
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", program], { env, encoding: "utf8" })
    assert.equal(
      out.trim(),
      '<time datetime="2026-12-24T10:12:00.000Z">24 December 2026, 15:42</time> 1,234,567 UTC+5:30',
    )
  }
})
