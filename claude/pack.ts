// Puts the Claude Code plugin by itself into a folder that Claude Code can install from. Installed from the repository,
// Claude Code would copy everything else in it as well: the app, its build, the tests.
//
//   node claude/pack.ts [folder]          (default: dist/claude-code)
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

const root = path.join(import.meta.dirname, "..")
const out = path.resolve(process.argv[2] ?? path.join(root, "dist", "claude-code"))
const plugin = JSON.parse(readFileSync(path.join(root, ".claude-plugin/plugin.json"), "utf8"))
const json = (file: string, value: unknown) => {
  mkdirSync(path.dirname(path.join(out, file)), { recursive: true })
  writeFileSync(path.join(out, file), `${JSON.stringify(value, null, 2)}\n`)
}

// Whatever else lies there is somebody's.
const ours = () => {
  try {
    return JSON.parse(readFileSync(path.join(out, ".claude-plugin/marketplace.json"), "utf8")).name === "jidai"
  } catch {
    return false
  }
}
if (existsSync(out) && readdirSync(out).length && !ours()) {
  console.error(`${out} is not empty and was not made by this program. Nothing was written.`)
  process.exit(1)
}
mkdirSync(out, { recursive: true })
// Somebody may keep what is packed in a repository of its own.
for (const name of readdirSync(out)) if (name !== ".git") rmSync(path.join(out, name), { recursive: true })
for (const part of [".claude-plugin", "claude", "src", "LICENSE"])
  cpSync(path.join(root, part), path.join(out, part), {
    recursive: true,
    filter: (from) => from === path.join(root, part) || !path.basename(from).startsWith("."),
  })
rmSync(path.join(out, "claude/pack.ts"))
// What Claude's plugin directory shows: a page about the plugin and nothing else, and a picture.
renameSync(path.join(out, "claude/README.md"), path.join(out, "README.md"))
cpSync(path.join(root, "app/own/apps/web/pwa/icons/maskable-512.png"), path.join(out, ".claude-plugin/icon.png"))
// What only the app uses.
for (const part of ["src/plugin", "src/index.ts", "src/rpc.ts"]) rmSync(path.join(out, part), { recursive: true })
const { name, version, type, license, engines, bin } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
json("package.json", { name, version, type, license, engines, bin })
json(".claude-plugin/marketplace.json", {
  name: "jidai",
  description: "The plugin of jidai-code for Claude Code.",
  owner: { name: "Jidai Labs" },
  plugins: [{ name: plugin.name, source: "./", description: plugin.description }],
})
console.log(`Written: ${out}

  claude plugin marketplace add ${JSON.stringify(out)}
  claude plugin install ${plugin.name}@jidai`)
