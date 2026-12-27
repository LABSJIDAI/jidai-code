import assert from "node:assert/strict"
import { test } from "node:test"
import type { Area, Link } from "../src/atlas/areas.ts"
import { flow } from "../src/atlas/flow.ts"

const parts = (...ids: string[]) =>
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
const link = (from: string, to: string, count: number, against = false): Link => ({
  from,
  to,
  count,
  examples: [],
  against,
})
/** The project the person showed: thirteen parts, and a net of lines nobody could follow. */
const LARGE = [
  link("scripts", "features", 300),
  link("scripts", "app", 220),
  link("features", "answers", 400),
  link("features", "knowledge", 90),
  link("features", "platform", 600),
  link("features", "kernel", 500),
  link("features", "utils", 80),
  link("app", "answers", 110),
  link("app", "platform", 200),
  link("app", "kernel", 140),
  link("answers", "data", 120),
  link("answers", "platform", 380),
  link("answers", "messages", 70),
  link("knowledge", "data", 60),
  link("knowledge", "platform", 130),
  link("knowledge", "kernel", 75),
  link("data", "kernel", 40),
  link("data", "utils", 20),
  link("platform", "kernel", 210),
  link("platform", "utils", 30),
  link("kernel", "utils", 25),
  link("kernel", "messages", 18),
  link("utils", "messages", 5),
  link("apple", "web", 2),
  link("platform", "features", 9, true),
  link("knowledge", "app", 6, true),
  link("data", "platform", 40, true),
]
const ALL = parts(
  "scripts",
  "features",
  "app",
  "answers",
  "knowledge",
  "data",
  "platform",
  "kernel",
  "utils",
  "messages",
  "apple",
  "web",
  "docs",
)

test("a large project becomes floors with one way through them", () => {
  const f = flow(ALL, LARGE)
  const floor = new Map(f.floors.flatMap((ids, n) => ids.map((id) => [id, n] as const)))
  // Every part is somewhere, once.
  assert.deepEqual([...f.floors.flat(), ...f.apart.flat(), ...f.alone].sort(), ALL.map((a) => a.id).sort())
  for (const l of LARGE.filter((x) => !x.against && x.count >= 100))
    if (floor.has(l.from) && floor.has(l.to))
      assert.ok(floor.get(l.from)! < floor.get(l.to)!, `${l.from} stands above ${l.to}`)
  // The way through goes down floor by floor, and its parts stand first in theirs.
  assert.equal(f.main[0], "scripts")
  assert.ok(f.main.length >= 5)
  for (let i = 1; i < f.main.length; i++) assert.ok(floor.get(f.main[i])! > floor.get(f.main[i - 1])!)
  for (const id of f.main) assert.equal(f.floors[floor.get(id)!][0], id)
  assert.deepEqual(f.apart, [["apple", "web"]])
  assert.deepEqual(f.alone, ["docs"])
  assert.deepEqual(
    f.back.map((l) => [l.from, l.to]),
    [
      ["data", "platform"],
      ["platform", "features"],
      ["knowledge", "app"],
    ],
  )
})

test("small and odd projects have floors too", () => {
  assert.deepEqual(flow([], []), { floors: [], main: [], apart: [], alone: [], back: [] })
  assert.deepEqual(flow(parts("one"), []), { floors: [], main: [], apart: [], alone: ["one"], back: [] })
  const two = flow(parts("b", "a"), [link("a", "b", 1)])
  assert.deepEqual(
    [two.floors, two.main],
    [
      [["a"], ["b"]],
      ["a", "b"],
    ],
  )
  // Two that only use each other: one direction leads, the other is told.
  const round = flow(parts("a", "b"), [link("a", "b", 4), link("b", "a", 3, true)])
  assert.deepEqual([round.floors, round.back.length], [[["a"], ["b"]], 1])
})

test("what is gathered up because it is small never leads the way", () => {
  const areas = parts("a", "b", "c")
  areas.push({ ...parts("rest")[0], kind: "rest" })
  const f = flow(areas, [link("a", "b", 5), link("b", "c", 5), link("rest", "a", 900), link("c", "rest", 900)])
  assert.deepEqual(f.main, ["a", "b", "c"])
  assert.deepEqual(f.alone, ["rest"])
})
