export * as ShellLasting from "./lasting.js"

/**
 * jidai-code: a yes for always is kept as a pattern, `git push *`, and covers what nobody has read yet. For programs that take something away
 * for good, that act on other people's machines, or that run whatever they are handed, only a yes to the one command is asked for.
 */
const NEVER = new Set(
  [
    "rm rmdir unlink shred srm mv dd truncate mkfs diskutil format del erase rd remove-item dropdb dropuser",
    "sudo su doas runas kill killall pkill taskkill stop-process shutdown reboot",
    "chmod chown launchctl systemctl defaults crontab security reg",
    "sh bash zsh fish dash ksh cmd powershell pwsh env xargs find eval exec osascript ssh invoke-expression iex",
    "node deno python ruby perl php lua rscript tsx ts-node npx bunx uvx",
  ].flatMap((some) => some.split(" ")),
)
const NEVER_WITH: Record<string, string> = {
  git: "push reset clean filter-branch",
  npm: "publish unpublish exec x",
  pnpm: "publish exec dlx",
  yarn: "publish exec dlx",
  bun: "publish x",
  cargo: "publish yank",
  gh: "repo release api",
  docker: "rm rmi system volume exec run",
  podman: "rm rmi system volume exec run",
  kubectl: "delete drain replace exec",
  helm: "uninstall delete",
  terraform: "apply destroy",
  tofu: "apply destroy",
  pulumi: "up destroy",
}

/** Whether a pattern may be kept. It is judged by itself: the command it came from can be harmless, `git push --dry-run`. */
export const may = (pattern: string) => {
  const [first = "", second = ""] = pattern.trim().toLowerCase().split(/\s+/)
  const program = first
    .replace(/^["']|["']$/g, "")
    .split(/[\\/]/)
    .at(-1)!
    .replace(/\.exe$/, "")
  // `python3.12` is Python.
  if (!program || program === "*" || NEVER.has(program) || NEVER.has(program.replace(/[\d.]+$/, ""))) return false
  const some = NEVER_WITH[program]?.split(" ")
  return !some || (second !== "*" && second !== "" && !second.startsWith("-") && !some.includes(second))
}

export const all = (patterns: readonly string[]) => patterns.every(may)
