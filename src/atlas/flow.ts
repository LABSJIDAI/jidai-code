// How a project is told at a glance: floors, from what starts things to what everything rests on, and the one way through
// them that carries most. A dozen parts have dozens of connections, and drawn all at once they say nothing.
import { order, type Area, type Link } from "./areas.ts"

export type Back = { from: string; to: string; count: number }
export type Flow = {
  /** From the top down. A part on the main way stands first in its floor. */
  floors: string[][]
  main: string[]
  /** Parts connected with each other and with nothing else, each group from the top down. */ apart: string[][]
  /** Parts that nothing connects. */ alone: string[]
  /** Connections against the direction, the most used first. */ back: Back[]
}

export function flow(areas: Area[], links: Link[]): Flow {
  // What was gathered up for being small is a bit of everything: it would connect all with all.
  const real = new Set(areas.filter((a) => a.kind !== "rest").map((a) => a.id))
  const ids = areas.map((a) => a.id).filter((id) => real.has(id))
  const among = links.filter((l) => real.has(l.from) && real.has(l.to))
  const rank = order(ids, among)
  const sorted = [...ids].sort((a, b) => rank.get(a)! - rank.get(b)!)
  const down = bearing(sorted, among)

  const groups = connected(sorted, down)
  const size = (g: string[]) => down.filter((l) => g.includes(l.from)).reduce((n, l) => n + l.count, 0)
  const [body = [], ...others] = groups
    .filter((g) => g.length > 1)
    .sort((a, b) => b.length - a.length || size(b) - size(a))
  const main = way(body, down)
  const lead = new Set(main)
  return {
    floors: stack(body, down).map((f) => [...f].sort((a, b) => Number(lead.has(b)) - Number(lead.has(a)))),
    main,
    apart: others.map((g) => stack(g, down).flat()),
    alone: areas.map((a) => a.id).filter((id) => !groups.some((g) => g.length > 1 && g.includes(id))),
    back: among
      .filter((l) => l.against && l.count >= 3)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map(({ from, to, count }) => ({ from, to, count })),
  }
}

/** The connections that decide where a part stands: its main ones, so that a stray import doesn't move a floor. */
function bearing(ids: string[], links: Link[]): Link[] {
  const kept = new Set<Link>()
  for (const id of ids) {
    const strongest = (list: Link[]) => list.filter((l) => !l.against).sort((a, b) => b.count - a.count)
    const out = strongest(links.filter((l) => l.from === id))
    const into = strongest(links.filter((l) => l.to === id))
    for (const l of out) if (l.count >= 0.12 * out[0].count) kept.add(l)
    if (into[0]) kept.add(into[0])
  }
  return [...kept]
}

function connected(ids: string[], links: Link[]): string[][] {
  const group = new Map(ids.map((id) => [id, [id]]))
  for (const l of links) {
    const a = group.get(l.from)!
    const b = group.get(l.to)!
    if (a === b) continue
    a.push(...b)
    for (const id of b) group.set(id, a)
  }
  const place = new Map(ids.map((id, i) => [id, i]))
  return [...new Set(group.values())].map((g) => g.sort((a, b) => place.get(a)! - place.get(b)!))
}

/** A part stands under everything that uses it, and what nothing uses as low as what it uses allows. */
function stack(ids: string[], links: Link[]): string[][] {
  const mine = links.filter((l) => ids.includes(l.from))
  const floor = new Map(ids.map((id) => [id, 0]))
  // Users come before what they use in `ids`, so one pass is enough.
  for (const id of ids)
    for (const l of mine) if (l.from === id) floor.set(l.to, Math.max(floor.get(l.to)!, floor.get(id)! + 1))
  for (const id of [...ids].reverse()) {
    const below = mine.filter((l) => l.from === id).map((l) => floor.get(l.to)! - 1)
    if (below.length && !mine.some((l) => l.to === id)) floor.set(id, Math.min(...below))
  }
  const floors: string[][] = []
  for (const id of ids) (floors[floor.get(id)!] ??= []).push(id)
  return floors.filter(Boolean)
}

/** The way down that carries most, counting each step by how often it's taken, and many steps for more than one big one. */
function way(ids: string[], links: Link[]): string[] {
  const best = new Map<string, { worth: number; next: string | null }>()
  for (const id of [...ids].reverse()) {
    let mine: { worth: number; next: string | null } = { worth: 0, next: null }
    for (const l of links) {
      if (l.from !== id) continue
      const worth = Math.log2(1 + l.count) + best.get(l.to)!.worth
      if (worth > mine.worth) mine = { worth, next: l.to }
    }
    best.set(id, mine)
  }
  let at: string | null = ids.reduce<string | null>(
    (a, b) => (a !== null && best.get(a)!.worth >= best.get(b)!.worth ? a : b),
    null,
  )
  const out: string[] = []
  for (; at !== null; at = best.get(at)!.next) out.push(at)
  return out
}
