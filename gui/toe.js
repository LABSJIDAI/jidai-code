// One toe of the footprint, three dots growing outward, says how something stands: whole when it's as agreed, its last dot
// out of line when it isn't, hollow when nobody has tried. Always beside words, never alone.
const ui = require("@opencode/ui")

/** @typedef {"kept" | "broken" | "untried"} Toe */
/** @type {Record<Toe, import("@opencode/ui").Color>} */
const INK = Object.freeze({ kept: "text-interactive", broken: "status-warning", untried: "icon-weak" })

/** `state`: "kept", "broken" or "untried". `ink` only where the usual colour would say too much or too little. */
function toe(state, ink = INK[state], key = "toe") {
  /** @type {(x: number, y: number, r: number) => any} */
  const dot = (x, y, r) => ({ kind: "circle", center: [x, y], radius: r, fill: ink })
  /** @type {any} */
  const last =
    state === "kept"
      ? dot(17, 7, 4.6)
      : state === "broken"
        ? dot(23.6, 8.8, 4.6)
        : { kind: "circle", center: [17, 7], radius: 4, stroke: ink, strokeWidth: 1.3 }
  return ui.canvas({
    key,
    w: 29,
    h: 14,
    viewBox: [29, 14],
    shapes: [dot(1.9, 7, 1.6), dot(7.8, 7, 2.8), last],
  })
}

module.exports = { toe }
