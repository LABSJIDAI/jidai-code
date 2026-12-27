import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { type Area, type Link } from "../src/atlas/areas.ts"
import { flow } from "../src/atlas/flow.ts"

/** The app's own parts, as plain objects that can be looked through. */
const ui = new Proxy({}, { get: (_, kind: string) => (a: any, b: any) => ({ kind, a, b }) })
const loaded = new Map<string, any>()
function load(name: string): any {
  if (name === "@opencode/ui") return ui
  const file = path.join(import.meta.dirname, "../gui", `${path.basename(name)}.js`)
  const have = loaded.get(file)
  if (have) return have.exports
  const module = { exports: {} as any }
  loaded.set(file, module)
  new Function("require", "module", "exports", readFileSync(file, "utf8"))(load, module, module.exports)
  return module.exports
}
/** Every element in what was drawn, depth first. */
function* each(x: any): Generator<any> {
  if (Array.isArray(x)) for (const y of x) yield* each(y)
  else if (x && typeof x === "object" && x.kind) {
    yield x
    yield* each(x.a)
    yield* each(x.b)
  }
}
const texts = (x: any) => [...each(x)].filter((e) => e.kind === "text").map((e) => String(e.a))

test("the start page says the one thing worth saying, and nothing when all is well", () => {
  const { sentence } = load("start")
  const [f, t] = [{ title: "x" }, { title: "y" }]
  const says = (some: object) => sentence({ failing: [], due: [], threads: [], ...some })
  assert.equal(says({}), "")
  assert.equal(says({ failing: [f], due: [f], threads: [t, t] }), "One thing doesn’t do what was agreed any more.")
  assert.equal(
    says({ due: [f, f], threads: [t] }),
    "Two things we agreed on haven’t been tried since their code changed.",
  )
  assert.equal(says({ threads: [t, t, t] }), "Three things were left open.")
  assert.equal(says({ failing: Array(14).fill(f) }), "14 things don’t do what was agreed any more.")
})

test("the three lines at the end of a piece of work never claim more than was seen", () => {
  const { sum, names } = load("ending")
  const e = {
    state: "untried",
    files: ["a/b.js"],
    open: ["a/b.js"],
    built: [],
    beyond: [],
    broken: [],
    promises: [],
    last: null,
    failing: null,
  }
  const promise = {
    id: "p",
    title: "Prices are never rounded",
    state: "works",
    fresh: true,
    failed: false,
    lapsed: "",
    files: [],
  }
  assert.deepEqual([sum(e).state, sum(e).tried, sum(e).act], ["untried", "Nothing has tried it yet", "Try it"])
  const kept = sum({ ...e, state: "tried", open: [], promises: [promise] })
  assert.deepEqual([kept.state, kept.tried, kept.needs, kept.act], ["kept", "1 promise, it works", "Nothing", ""])
  assert.equal(sum({ ...e, state: "tried", open: [], promises: [{ ...promise, fresh: false }] }).state, "untried")
  // It was tried with these changes, and somebody changed something else since: neither "not tried" nor "works".
  const held = sum({ ...e, state: "tested", open: [], promises: [{ ...promise, fresh: false, held: true }] })
  assert.deepEqual(
    [held.state, held.tried, held.needs],
    ["untried", "1 promise, it worked with this in place. Other files changed since", "Nothing"],
  )
  const both = [
    { ...promise, fresh: false, held: true },
    { ...promise, id: "q", fresh: false, held: false },
  ]
  assert.match(sum({ ...e, state: "tested", open: [], promises: both }).tried, /^One promise .* was not tried since$/)
  const bad = sum({ ...e, state: "tried", open: [], promises: [{ ...promise, failed: true }] })
  assert.deepEqual(
    [bad.state, bad.tried, bad.act],
    ["broken", "Not as agreed: Prices are never rounded", "Put it right"],
  )
  assert.equal(sum({ ...e, state: "builds", open: [], built: e.files }).state, "untried")
  assert.equal(sum({ ...e, state: "failing", failing: { command: "npm test" } }).tried, "It fails: npm test")
  assert.equal(names(["x/a.js", "b.js", "c.js", "d.js"]), "a.js, b.js and 2 more")
})

test("the lines stand under the reply that did the work, also while the next one is being written", () => {
  let slot: any
  let now: any = { state: "clean" }
  load("ending").add(
    { GetService: () => ({ Get: () => ({ directory: "/p" }) }), AddSlot: (s: any) => (slot = s) },
    { state: { version: () => 0, standing: () => now }, show() {}, Composer: {} },
  )
  const under = (messageId: string, completed = true) =>
    texts(slot.render(null, { sessionId: "s", messageId, completed })).join(" | ")
  const work = { state: "untried", files: ["a.js"], open: [], built: [], broken: [], promises: [], last: null }
  assert.equal(under("m1"), "")
  // The second reply works: the evidence moves before it is done.
  assert.equal(under("m2", false), "")
  now = work
  assert.equal(under("m1"), "")
  assert.equal(under("m2", false), "")
  assert.match(under("m2"), /Changed \| a\.js/)
  // A later reply that changes nothing says nothing, and what was said stays.
  assert.equal(under("m3", false), "")
  assert.equal(under("m3"), "")
  assert.match(under("m2"), /Changed \| a\.js/)
})

test("a promise that breaks is said once, when the work has ended, and not about what was broken before", () => {
  const said: any[] = []
  const heard: (() => void)[] = []
  const signal = { Connect: (f: () => void) => void heard.push(f) }
  let busy = true
  const services: any = {
    Sessions: { Get: () => ({ busy }), Changed: signal },
    Notifications: { Notify: (n: any) => said.push(n) },
  }
  const value = (failed: boolean) => ({
    promises: [{ id: "p", title: "Orders close at 18:00", failed, state: "works" }],
  })
  let known: any = [["old", value(true)]]
  load("evidence").announce(
    { GetService: (n: string) => services[n] },
    { state: { known: () => known, changed: signal } },
  )
  const look = () => heard.forEach((f) => f())
  look()
  assert.equal(said.length, 0, "it was broken before one came")
  known = [...known, ["new", value(false)]]
  look()
  known[1] = ["new", value(true)]
  look()
  assert.equal(said.length, 0, "the work is still going on")
  busy = false
  look()
  look()
  assert.deepEqual([said.length, said[0].sessionId, said[0].body], [1, "new", "Orders close at 18:00"])
  assert.match(said[0].id, /^promise:/)
  known[1] = ["new", value(false)]
  look()
  known[1] = ["new", value(true)]
  look()
  assert.equal(said.length, 2, "put right and broken again")
})

test("while the engine is starting a panel waits between its questions, and shows no failure", async () => {
  const { create } = load("state")
  const g = globalThis as any
  const [had, clock] = [g.task, Date.now]
  const rest = () => new Promise((r) => setImmediate(r))
  let [now, asked, there, why] = [1_000_000, 0, false, "RPC is unavailable: jidai-code"]
  g.task = { spawn: (f: () => unknown) => void f(), delay: () => {} }
  Date.now = () => now
  try {
    const quiet = { Connect() {} }
    const services: Record<string, unknown> = {
      Sessions: { Get: () => null },
      Workspace: { FileChanged: quiet },
      Server: {
        OnEvent: () => quiet,
        Connected: quiet,
        IsLive: () => true,
        RpcAsync: async () => (asked++, there ? { ok: true, json: { output: "here" } } : { ok: false, error: why }),
      },
    }
    const state = create({
      GetService: (name: string) => services[name],
      CreateSignal: () => ({ Fire() {}, Connect() {} }),
      Disposing: { Connect() {} },
    })
    const look = async () => {
      const seen = state.map("/shop", "")
      await rest()
      return seen
    }
    for (let i = 0; i < 100; i++) assert.equal((await look()).error, "", "drawn often while it starts")
    assert.equal(asked, 1)
    for (let i = 0; i < 40; i++) {
      now += 400
      assert.equal((await look()).error, "")
    }
    assert.equal(asked, 41)
    // The window says itself that the engine can't be reached. The panel goes on asking, only less often.
    why = "POST /api/rpc/jidai-code/map: connection failed: Connection refused (os error 61)"
    for (let i = 0; i < 200; i++) {
      now += 400
      assert.equal((await look()).error, "")
    }
    assert.ok(asked > 80 && asked < 120, String(asked))
    // What is wrong for longer than that is said.
    why = "RPC is unavailable: jidai-code"
    now += 7000
    await look()
    assert.match((await look()).error, /unavailable/)
    there = true
    now += 7000
    await look()
    assert.equal((await look()).value, "here")
  } finally {
    g.task = had
    Date.now = clock
  }
})

test("every text of the panels fills in the places it names", () => {
  const literal = "(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^'\\\\]|\\\\.)*')"
  const folder = path.join(import.meta.dirname, "../gui")
  let n = 0
  for (const file of readdirSync(folder).filter((f) => f.endsWith(".js") && f !== "words.js")) {
    const code = readFileSync(path.join(folder, file), "utf8")
    // A text that names a place and is given nothing to put there shows its brackets' emptiness.
    for (const m of code.matchAll(new RegExp(`\\bT\\(\\s*${literal}\\s*,?\\s*\\)`, "g"))) {
      n++
      assert.doesNotMatch(m[1]!, /\{\{/, `${file}: ${m[1]}`)
    }
  }
  assert.ok(n > 100, String(n))
})

test("numbers of things, lists and dates read like English", () => {
  const { N, list, digits, when, speak } = load("words")
  assert.equal(N(1, "1 file", "{{count}} files"), "1 file")
  assert.equal(N(0, "1 file", "{{count}} files"), "0 files")
  assert.deepEqual([list([]), list(["a"]), list(["a", "b", "c"])], ["", "a", "a, b and c"])
  assert.equal(digits(1234567), "1,234,567")
  const at = new Date(2020, 11, 27, 1, 5).getTime()
  assert.equal(when(at, true), "27 Dec 2020, 01:05")
  // In the window the app writes it, so that both halves write it alike.
  speak({ Date: (ms: number, style: string) => `${ms === at} ${style}` })
  assert.equal(when(new Date(at).toISOString(), true), "true monthDayYearTime")
  assert.equal(when(at), "true monthDayYear")
  speak(null)
})

test("the question about a project shows all it would allow, and a yes goes for just that", async () => {
  const { card, add } = load("trust")
  const kind = (what: string, ...names: string[]) => ({
    what,
    count: names.length,
    says: names,
  })
  const one = {
    folder: "/work/theirs",
    print: "p1",
    state: "new",
    more: 0,
    whole: true,
    brings: [
      kind("programs", ...Array.from({ length: 60 }, (_, i) => `plugins/${i}.ts`)),
      kind("servers", "search: npx search-server"),
      kind("from a later engine", "x"),
    ],
  }
  // What is too long can't be allowed, and what isn't shown yet is said.
  const long = card(null, "/work/theirs", { ...one, state: "changed", more: 12, whole: false }, "k")
  assert.deepEqual(
    [...each(long)].filter((e) => e.kind === "button").map((e) => e.a.key),
    ["no"],
  )
  assert.ok(texts(long).includes("Not shown yet, and asked about afterwards: 12"))
  const said: any[] = []
  const env = {
    state: {
      call: async (...all: any[]) => (said.push(all), { ok: true }),
      trust: () => ({ value: { asks: [one] } }),
    },
  }
  const shown = texts(card(env, "/work/theirs", one, "k"))
  for (const says of one.brings.flatMap((b) => b.says)) assert.ok(shown.includes(says), says)
  assert.ok(shown.includes("Programs: 60  ·  Tool servers: 1  ·  Other settings: 1"))
  const buttons = (state: string) =>
    [...each(card(env, "/work/theirs", { ...one, state }, "k"))].filter((e) => e.kind === "button").map((e) => e.a)
  assert.deepEqual(
    ["new", "changed", "allowed", "refused", "gone", "kept"].map((state) => buttons(state).map((b) => b.text)),
    [
      ["Allow them", "Work without them"],
      ["Allow them", "Work without them"],
      ["Work without them"],
      ["Allow them"],
      ["Keep them", "Let them go"],
      ["Let them go"],
    ],
  )
  assert.equal(
    texts(card(env, "/work/theirs", { ...one, state: "allowed" }, "k"))[0],
    "Allowed. They count in this folder.",
  )
  const g = globalThis as any
  const had = g.task
  g.task = { spawn: (run: () => Promise<void>) => run() }
  try {
    await buttons("new")[0].onPress()
  } finally {
    g.task = had
  }
  assert.deepEqual(said, [["/work/theirs", "answer", { folder: "/work/theirs", print: "p1", yes: true }]])
  // It stands above the message box only while there is something to answer.
  const slots: any[] = []
  const commands: any[] = []
  const opened: any[] = []
  const services: Record<string, any> = {
    Dialog: { Open: (...all: any[]) => opened.push(all) },
    Sessions: { Routed: () => null },
  }
  const ctx = {
    GetService: (name: string) => services[name],
    AddSlot: (s: any) => slots.push(s),
    AddDialog() {},
    AddCommand: (c: any) => commands.push(c),
  }
  add(ctx, env)
  assert.ok(slots[0].render(null, { directory: "/work/theirs" }))
  one.state = "refused"
  assert.equal(slots[0].render(null, { directory: "/work/theirs" }), null)
  assert.equal(slots[0].render(null, {}), null)
  // The answer can be looked at and taken back before there is a conversation.
  assert.equal(commands[0].run(), true)
  assert.deepEqual(opened, [["trust", { directory: "/work/theirs" }]])
})

const parts = (ids: string[]) =>
  ids.map((id): Area => ({
    id,
    name: id,
    kind: "folder",
    path: id,
    files: [`${id}/a`],
    lines: 10,
    languages: [],
    divisible: false,
  }))
const drawn = (areas: Area[], list: Link[], width: number, more = {}) =>
  load("floors").draw({
    key: "f",
    width,
    lens: "structure",
    map: {
      areas: areas.map((a) => ({ ...a, fileCount: 1 })),
      links: list,
      flow: flow(areas, list),
      stats: { commits: 0 },
    },
    ...more,
  })

test("the map shows every part once at any width, and one line through them", () => {
  const ids = ["start", "app", "work", "data", "base", "loner", "left", "right"]
  const list = [
    ["start", "app", 30],
    ["start", "work", 9],
    ["app", "work", 40],
    ["work", "data", 20],
    ["app", "base", 8],
    ["data", "base", 60],
    ["left", "right", 3],
  ].map(([from, to, count]) => ({ from, to, count, examples: [], against: false }) as Link)
  for (const width of [260, 400, 820]) {
    const all = [...each(drawn(parts(ids), list, width))]
    const cards = all.filter((e) => /^part-/.test(e.a?.key))
    assert.deepEqual(cards.map((c) => c.a.key).sort(), ids.map((id) => `part-${id}`).sort())
    for (const c of cards) assert.ok(c.a.w >= 150 && c.a.w <= width, `a card of ${c.a.w} in ${width}`)
    // The way through: a stop for each part on it, and the line says what it stands for.
    assert.equal(all.filter((e) => e.a?.key === "stop").length, 5)
  }
  assert.ok(texts(drawn(parts(ids), list, 400)).includes("uses work 40 times"))
  assert.doesNotThrow(() => drawn(parts(["one"]), [], 300))
})

test("under the pointer a part names what uses it and what it uses, and the rest steps back", () => {
  const list = [
    { from: "a", to: "b", count: 2, examples: [], against: false },
    { from: "b", to: "c", count: 1, examples: [], against: false },
  ]
  const all = [...each(drawn(parts(["a", "b", "c", "d"]), list as Link[], 500, { looking: "b" }))]
  const card = (id: string) => all.find((e) => e.a?.key === `part-${id}`)!
  assert.match(card("a").a.label, /uses it twice/)
  assert.match(card("c").a.label, /it uses this once/)
  assert.deepEqual(
    ["a", "b", "c", "d"].map((id) => card(id).a.opacity === 1),
    [true, true, true, false],
  )
})
