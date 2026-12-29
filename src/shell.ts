// Just enough of the shell's grammar to say which programs a command line runs, and whether the exit code it ends
// with is the one that matters. Text inside quotes, here-documents and comments is not a command.

export type Step = {
  /** The program and its arguments, with quoted text replaced by `""`. */
  words: string
  /** The same as it was written, for showing. */
  shown: string
  /** What joins it to the next step; empty at the end. */
  then: "" | "&&" | "||" | "|" | ";" | "&"
}

export function steps(command: string): Step[] {
  const s = command.replace(/\\\r?\n/g, " ")
  const found: Step[] = []
  let words = ""
  let from = 0
  let i = 0
  const heredocs: string[] = []
  const end = (then: Step["then"], next: number) => {
    const shown = s.slice(from, i).trim()
    if (words.trim()) found.push({ words: words.trim(), shown, then })
    // `a\n&& b` is one line to the shell only when the operator comes first, so an empty step hands its operator back.
    else if (found.length && then && then !== ";") found[found.length - 1].then = then
    words = ""
    i = from = next
  }
  while (i < s.length) {
    const c = s[i]
    if (c === "\\") {
      words += s.slice(i, i + 2)
      i += 2
    } else if (c === "'" || c === '"' || c === "`") {
      let j = i + 1
      while (j < s.length && s[j] !== c) j += c !== "'" && s[j] === "\\" ? 2 : 1
      words += '""'
      i = Math.min(s.length, j + 1)
    } else if (c === "$" && s[i + 1] === "(") {
      let depth = 1
      let j = i + 2
      for (; j < s.length && depth; j++) depth += s[j] === "(" ? 1 : s[j] === ")" ? -1 : 0
      words += '""'
      i = j
    } else if (c === "#" && /(^|\s)$/.test(words)) {
      while (i < s.length && s[i] !== "\n") i++
    } else if (s.startsWith("<<", i) && s[i + 2] !== "<") {
      const m = /^<<-?\s*(["']?)([\w-]+)\1/.exec(s.slice(i, i + 80))
      if (m) heredocs.push(m[2])
      i += m ? m[0].length : 2
    } else if (c === "\n") {
      let next = i + 1
      for (const mark of heredocs.splice(0)) {
        const close = new RegExp(`^\\t*${mark}[ \\t]*$`, "m").exec(s.slice(next))
        next = close ? next + close.index + close[0].length + 1 : s.length
      }
      end(";", next)
    } else if (s.startsWith("&&", i)) end("&&", i + 2)
    else if (s.startsWith("||", i)) end("||", i + 2)
    else if (c === "|") end("|", i + (s[i + 1] === "&" ? 2 : 1))
    else if (c === ";") end(";", i + 1)
    // `2>&1` and `&>file` are redirections, not the end of a command.
    else if (c === "&" && s[i - 1] !== ">" && s[i + 1] !== ">") end("&", i + 1)
    else {
      words += c
      i++
    }
  }
  end("", s.length)
  const last = found.at(-1)
  if (last && last.then === ";") last.then = ""
  return found
}

/** One step as the program gets it: its words, without the quotes around them. */
export function wordsOf(step: string): string[] {
  const found: string[] = []
  for (const m of step.matchAll(/(?:\\.|"(?:\\.|[^"\\])*"|'[^']*'|[^\s"'\\])+/g))
    found.push(m[0].replace(/"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/g, (_, a, b, c) => a ?? b ?? c))
  return found
}

/** Whether the command as a whole fails when this step does. */
export function decides(all: Step[], at: number): boolean {
  const strict = all.slice(0, at).some((s) => /^set\s+-\w*e/.test(s.words))
  const piped = all.some((s) => /^set\s.*\bpipefail\b/.test(s.words))
  for (let i = at; i < all.length - 1; i++) {
    const { then } = all[i]
    if (then === "&&" || (then === ";" && strict) || (then === "|" && piped)) continue
    // `|| exit 1` passes the failure on.
    if (then === "||" && /^(?:exit|return)\s+[1-9]/.test(all[i + 1].words)) return true
    return false
  }
  return all.at(-1)?.then !== "&"
}

/** A text as one word for the shell, whatever is in it. */
export const quoted = (text: string) => (/^[\w./@:+-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`)
