// The licences of the packages inside the engine, for the Licences page. Reads which files Bun has put into it (inputs.json, written by
// the build), finds the package each belongs to, and prints one section: packages by licence, then every licence text once.
//
//   bun licences.ts <inputs.json> <folder of packages/cli>
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import path from "node:path"

const [inputs, base] = process.argv.slice(2)
type Package = { name: string; version: string; license: string; repository: string; texts: string[] }
const packages = new Map<string, Package>()

function owner(file: string) {
  for (let dir = path.dirname(file); dir.includes("node_modules"); dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json")
    if (!existsSync(manifest)) continue
    const data = JSON.parse(readFileSync(manifest, "utf8"))
    if (data.name && data.version) return { dir, data }
  }
}

for (const input of JSON.parse(readFileSync(inputs!, "utf8")) as string[]) {
  const file = path.resolve(base!, input)
  if (!file.includes("node_modules") || !existsSync(file)) continue
  const found = owner(realpathSync(file))
  if (!found || found.data.name.startsWith("@opencode/")) continue
  const { dir, data } = found
  const id = `${data.name}@${data.version}`
  if (packages.has(id)) continue
  const texts = readdirSync(dir)
    .filter((name) => /^(licen[cs]e|copying|notice)/i.test(name) && !/\.(js|ts|json)$/.test(name))
    .flatMap((name) => {
      const full = path.join(dir, name)
      try {
        return [readFileSync(full, "utf8").replaceAll("\r\n", "\n").trim()]
      } catch {
        return []
      }
    })
  const license =
    typeof data.license === "string"
      ? data.license
      : (data.license?.type ?? data.licenses?.[0]?.type ?? "see its source")
  const repository = (typeof data.repository === "string" ? data.repository : (data.repository?.url ?? ""))
    .replace(/^git\+|\.git$/g, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^(github:|(ssh:\/\/)?git@github\.com[:/])/, "https://github.com/")
    .replace(/^([\w-]+\/[\w.-]+)$/, "https://github.com/$1")
  packages.set(id, { name: data.name, version: data.version, license, repository, texts })
}
if (packages.size < 60)
  throw new Error(`app/engine/licences.ts: only ${packages.size} packages found, at least 60 expected`)

const list = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name))
// The same text with the same holders is printed once, with the names of all who use it.
const texts = new Map<string, string[]>()
for (const item of list) for (const text of item.texts) texts.set(text, [...(texts.get(text) ?? []), item.name])
const fence = "```"
const out = [
  "## 8. The Engine's Packages",
  "",
  `The engine contains Bun (MIT, https://bun.sh), ripgrep (MIT or Unlicense, https://github.com/BurntSushi/ripgrep) and the following ${list.length} npm packages.`,
  "",
  "| Package | Version | Licence | Source |",
  "| --- | --- | --- | --- |",
  ...list.map(
    (p) => `| \`${p.name}\` | \`${p.version}\` | ${p.license} | ${p.repository ? `\`${p.repository}\`` : ""} |`,
  ),
  "",
  ...[...texts].flatMap(([text, names]) => [
    `### ${names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ")}`,
    "",
    `${fence}text`,
    text.replaceAll(fence, "'''"),
    fence,
    "",
  ]),
]
console.log(out.join("\n"))
console.error(
  `    licences: ${list.length} packages, ${texts.size} texts, ${list.filter((p) => !p.texts.length).length} packages without a text of their own`,
)
