/**
 * What a project brings along, such as plugins and tool servers, and whether the person lets it count. The engine of jidai-code holds it back and
 * keeps the answer (app/engine/own/core/src/trust.ts); here it is only asked. An earlier engine has no such thing, and then there is nothing to ask.
 */
export type Asks = {
  folder: string
  /**
   * Not answered yet, for the first time or after something else was, or what the answer was. Rules that were allowed, forbid something and aren't there
   * any more are `gone`, and `kept` when the person doesn't let them go. Until then they hold.
   */
  state: "new" | "changed" | "refused" | "allowed" | "gone" | "kept"
  brings: {
    what: "programs" | "servers" | "rules" | "providers" | "commands" | "other"
    count: number
    /** Each as it is shown, line by line. */
    says: string[]
  }[]
  /** How many more there are than are shown at once. They are asked about afterwards. */
  more: number
  /** Whether all of it is shown to its end. Otherwise nobody can agree to it. */
  whole: boolean
  /** Which of it was shown. */
  print: string
}
type Board = {
  of(directory: string): readonly Asks[]
  answer(directory: string, folder: string, print: string, yes: boolean): boolean
  listen(directory: string, tell: () => void): void
}

const board = () => (globalThis as { [key: symbol]: Board | undefined })[Symbol.for("jidai-code.trust")]

export const asks = (directory: string): readonly Asks[] => board()?.of(directory) ?? []
export const answer = (directory: string, folder: string, print: string, yes: boolean) =>
  board()?.answer(directory, folder, print, yes) ?? false
export const listen = (directory: string, tell: () => void) => board()?.listen(directory, tell)
