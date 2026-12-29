// How jidai looks in a terminal: the gecko in Braille dots, and how a thing stands as a toe of its foot, three dots that
// grow. The last one is out of line when something isn't as agreed, and hollow when nobody knows.
//
// Drawn from the brand's own animal (app/own/features/gecko) in the middle of a step.
export const GECKO = [
  "     ⣀⢀       ⡄⣀     ",
  "    ⠰⢽⢾⣶⣀   ⣀⣧⡿⡿⠆    ",
  "     ⠉  ⢿⣧⣤⣤⣽⣷⣠⣥⣶⣤⣄⣀ ",
  "⣀⣠⣤⣶⣾⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠆",
  "  ⠉⠉⠉⠉⢀ ⠸⣿⠛⢻⣿⢛⠙⠛⠿⠛⠋⠁ ",
  "      ⢞⠷⡿⠙ ⢠⢽⣾⡒      ",
  "      ⠈⠉⠁   ⠘⠈⠁      ",
]

/** Blue is fine or going on, orange is where a person is needed. Both can be read on a light and on a dark ground. */
export const BLUE = "38;5;69"
export const ORANGE = "38;5;202"

export const TOE = { kept: "∙•●  ", broken: "∙•  ●", untried: "∙•○  " }

/** The gecko with a few lines beside it, a little below its nose. */
export function beside(lines: string[], paint: (s: string) => string): string[] {
  const top = Math.max(0, Math.floor((GECKO.length - lines.length) / 2))
  return GECKO.map((row, i) => `  ${paint(row)}   ${lines[i - top] ?? ""}`.trimEnd())
}
