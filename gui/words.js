// What the panels say. The texts stand in the code where they are said; here their places are filled in.
let I18n = null
const fill = (text, args) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k) => (args && args[k] !== undefined ? String(args[k]) : ""))

/** @param {string} text @param {Record<string, any>} [args] @returns {string} */
const T = (text, args) => fill(text, args)

/** The same for a number of things. @param {number} count @param {string} one @param {string} many @param {Record<string, any>} [args] @returns {string} */
const N = (count, one, many, args) => fill(count === 1 ? one : many, { count, ...args })

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** "24 Dec, 10:12", with the year when it isn't this one, and written the way the rest of the window writes it. */
function when(at, time) {
  const d = new Date(at)
  const now = d.getFullYear() === new Date().getFullYear()
  if (I18n) return I18n.Date(d.getTime(), `monthDay${now ? "" : "Year"}${time ? "Time" : ""}`)
  const year = now ? "" : ` ${d.getFullYear()}`
  const two = (n) => String(n).padStart(2, "0")
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}${time ? `, ${two(d.getHours())}:${two(d.getMinutes())}` : ""}`
}

/** "a, b and c" */
const list = (names) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`

/** 12,400 */
const digits = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",")

/** Called once, before anything is drawn. */
function speak(service) {
  I18n = service
}

module.exports = { T, N, when, list, digits, speak }
