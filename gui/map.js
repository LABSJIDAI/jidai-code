// Which part of the map a file belongs to, and how names and numbers are written on it.
const holds = (path, file) => path === "" || file === path || file.startsWith(`${path}/`)
/** How closely a part names a file, or -1. A part the architect named may be several places. */
function closeness(area, file) {
  if (area.claims) {
    let best = -1
    area.claims.forEach((p, i) => {
      if (holds(p, file)) best = Math.max(best, p.length * 100 - i)
    })
    return best
  }
  if (area.kind === "file") return file === area.path ? file.length * 100 + 50 : -1
  if (area.kind === "rest") return -1
  if (area.kind === "loose") {
    const cut = file.lastIndexOf("/")
    return (cut < 0 ? "" : file.slice(0, cut)) === area.path ? area.path.length * 100 + 50 : -1
  }
  return holds(area.path, file) ? area.path.length * 100 : -1
}
function owner(areas, file) {
  let best = null
  let near = -1
  for (const a of areas) {
    const c = closeness(a, file)
    if (c > near) {
      near = c
      best = a
    }
  }
  return best
}
/** Matches what a person or the agent wrote against the parts on screen. */
function find(areas, words) {
  const want = words.trim().replace(/^\.\//, "").replace(/\/$/, "").toLowerCase()
  if (!want) return null
  return (
    areas.find((a) => a.path.toLowerCase() === want || a.id.toLowerCase() === want || a.name.toLowerCase() === want) ||
    areas.find((a) => a.path.toLowerCase().endsWith(`/${want}`)) ||
    owner(areas, words.trim().replace(/^\.\//, "")) ||
    null
  )
}

/** Notes are Markdown; one line of plain text shows them without the marks. */
const plain = (s) => s.replace(/`([^`]*)`/g, "$1").replace(/\*\*([^*]*)\*\*/g, "$1")
const number = (n) =>
  n >= 1e6
    ? `${(n / 1e6).toFixed(1)}M`
    : n >= 1e4
      ? `${Math.round(n / 1000)}k`
      : n >= 1000
        ? `${(n / 1000).toFixed(1)}k`
        : String(n)

module.exports = { owner, find, number, plain }
