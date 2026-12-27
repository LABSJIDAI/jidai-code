// Versions of a project as it was at some moment, uncommitted work included, so that two moments can be compared and an
// earlier one can be looked at again. They live in a git store of their own, in the notebook's private folder: the
// project's repository, its index and its branches are never touched, and a project without git has versions too.
import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { access, constants, lstat, mkdir, readdir, readlink, realpath, rm, stat, symlink } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { isProject, SKIP } from "./atlas/scan.ts"
import { git, ours } from "./git.ts"

const run = promisify(execFile)
/** A file larger than this was not written by hand. What it says is left out, and only its size and date are kept. */
const MOST_BYTES = 2 * 1024 * 1024
/** Where a version keeps those: a file that the project doesn't have. */
const LEFT_OUT = ".jidai-code.left-out"
/** The same for all new files at one moment together: more than this is somebody's data. */
const MOST_AT_ONCE = 100 * 1024 * 1024
/** Files that are rarely written by hand and often large, unless the repository has them anyway. */
const HEAVY =
  /\.(?:db|sqlite3?|zip|gz|tgz|tar|dmg|iso|mp4|mov|mp3|wav|png|jpe?g|webp|gif|psd|pdf|parquet|bin|exe|dylib|so|a|o)$/i
/** The tree of an empty project: what git says as well when an index has gone missing. */
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
/** More new files than this at once is not a project but a folder full of data. */
const MOST_NEW = 60_000
/** This computer's secrets, by the names they usually have. */
const PRIVATE = [
  ".env",
  ".env.*",
  "*.env",
  ".envrc",
  ".npmrc",
  ".netrc",
  "*.pem",
  "*.key",
  "*.p12",
  "id_rsa*",
  "id_ed25519*",
  "*serviceAccount*.json",
  "credentials.json",
]
/** Of what git ignores, at most this much is copied for an earlier version to run with. */
const MOST_COPIED = { files: 4000, bytes: 300 * 1024 * 1024 }
/** Made while working, and never what the software reads. */
const TRACES =
  /^(?:\.cache|\.turbo|\.parcel-cache|\.gradle|\.nyc_output|\.(?:pytest|mypy|ruff)_cache|\.tox|\.idea|\.vscode|logs?|te?mp|coverage|.*\.(?:log|pyc|tsbuildinfo))$/i
/** Installed packages: not part of a version, but nothing runs without them. */
const INSTALLED = new Set(["node_modules", ".venv", "venv", "vendor"])

export type Change = { file: string; how: "new" | "changed" | "gone"; added: number; removed: number }

let opened = 0

/** Paths and the names of their contents, as `git ls-tree` prints them. */
export const treeOf = (text: string) =>
  new Map(
    text.split("\n").flatMap((l) => {
      const m = /^\d+ \w+ ([0-9a-f]+)\t(.+)$/.exec(l)
      return m ? [[m[2], m[1]] as const] : []
    }),
  )
const readable = (file: string) =>
  access(file, constants.R_OK).then(
    () => true,
    () => false,
  )
/** An index with the time of the one it was copied from: git goes by that to know which files to look at again. */
function copy(from: string, to: string) {
  const { atimeMs, mtimeMs } = statSync(from)
  copyFileSync(from, to)
  // A second less, because the copy can lose what is smaller than that.
  utimesSync(to, atimeMs / 1000, Math.floor(mtimeMs / 1000))
}
/** Whether this still fits, links followed. */
async function measure(file: string, left: { files: number; bytes: number }): Promise<boolean> {
  const s = await stat(file).catch(() => null)
  if (!s) return true
  if (!s.isDirectory()) {
    left.bytes -= s.size
    return --left.files >= 0 && left.bytes >= 0
  }
  for (const name of await readdir(file).catch(() => []))
    if (!(await measure(path.join(file, name), left))) return false
  return true
}
/** A copy that takes no room until one of the two is changed, where the disk can do that. */
async function duplicate(from: string, to: string) {
  const [quick, plain] = process.platform === "darwin" ? ["-cRL", "-RL"] : ["-RL", "-RL"]
  const more = process.platform === "linux" ? ["--reflink=auto"] : []
  await run("cp", [quick, ...more, from, to]).catch(async () => {
    await rm(to, { recursive: true, force: true })
    // Links that lead nowhere make it complain, and the rest is there all the same.
    await run("cp", [plain, from, to]).catch(() => {})
  })
}

export class Versions {
  readonly #root: string
  readonly #store: string
  /** Where the last process left what it knew about the files, for the next one to start from. */
  readonly #shared: string
  /** This process's own. Two windows on one folder would otherwise pull it out of each other's hands. */
  readonly #index: string
  #ready: Promise<boolean> | null = null
  #last: Promise<unknown> = Promise.resolve()
  readonly #spoken: () => string[]
  /** `spoken` names the versions that still mean something to somebody. */
  constructor(root: string, folder: string, spoken: () => string[] = () => []) {
    this.#spoken = spoken
    this.#root = root
    this.#store = path.join(folder, "versions")
    // Worktrees of one repository share the store and not the index.
    this.#shared = path.join(this.#store, `index-${createHash("sha256").update(root).digest("hex").slice(0, 12)}`)
    this.#index = `${this.#shared}.${process.pid}.${++opened}`
  }

  #git(args: string[], env: Record<string, string> = {}, input?: string): Promise<string> {
    const all = ["-c", "core.quotepath=off", "-c", "core.autocrlf=false", "-c", "core.fsmonitor=false", ...args]
    const settings = {
      cwd: this.#root,
      env: {
        ...ours(),
        GIT_DIR: this.#store,
        GIT_WORK_TREE: this.#root,
        GIT_INDEX_FILE: this.#index,
        GIT_TERMINAL_PROMPT: "0",
        ...env,
      },
    }
    if (input === undefined) return run("git", all, { ...settings, maxBuffer: 256 * 1024 * 1024 }).then((r) => r.stdout)
    return new Promise((resolve, reject) => {
      const child = spawn("git", all, { ...settings, stdio: ["pipe", "pipe", "pipe"] })
      let out = ""
      let err = ""
      child.stdout.on("data", (b) => (out += b))
      child.stderr.on("data", (b) => (err += b))
      child.once("error", reject)
      child.once("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err.slice(-400)))))
      child.stdin.on("error", () => {})
      child.stdin.end(input)
    })
  }

  #open(): Promise<boolean> {
    this.#ready ??= (async () => {
      if (!isProject(this.#root)) return false
      if (!existsSync(path.join(this.#store, "HEAD"))) {
        // Made beside it and moved into place, so that two processes that begin together don't trip over each other.
        const made = `${this.#store}.${process.pid}.${opened}`
        mkdirSync(made, { recursive: true, mode: 0o700 })
        await run("git", ["init", "-q", "--bare", made], { env: ours() })
        try {
          renameSync(made, this.#store)
        } catch (e) {
          rmSync(made, { recursive: true, force: true })
          if (!existsSync(path.join(this.#store, "HEAD"))) throw e
        }
      }
      const own = (name: string) =>
        git(this.#root, ["rev-parse", "--path-format=absolute", "--git-path", name]).then(
          (s) => s.trim(),
          () => "",
        )
      // What the project's repository already has isn't stored twice, and files it knows aren't read again.
      const objects = await own("objects")
      if (objects) {
        mkdirSync(path.join(this.#store, "objects", "info"), { recursive: true })
        writeFileSync(path.join(this.#store, "objects", "info", "alternates"), `${objects}\n`)
      }
      // `.env` and its like are this computer's secrets, also where nothing says that git should ignore them. Without a
      // repository nothing says what is made and what is written, so the usual names have to do.
      const left = [...INSTALLED, ...(objects ? [] : SKIP)].map((d) => `${d}/`)
      mkdirSync(path.join(this.#store, "info"), { recursive: true })
      writeFileSync(path.join(this.#store, "info", "exclude"), `${[...left, ...PRIVATE, ".DS_Store"].join("\n")}\n`)
      const index = await own("index")
      const top = await git(this.#root, ["rev-parse", "--show-prefix"]).catch(() => "?")
      this.#tidy()
      const start = existsSync(this.#shared)
        ? this.#shared
        : index && existsSync(index) && top.trim() === ""
          ? index
          : ""
      if (start) copy(start, this.#index)
      process.once("exit", () => rmSync(this.#index, { force: true }))
      return true
    })().catch(() => {
      // What was in the way can be gone the next time.
      this.#ready = null
      return false
    })
    return this.#ready
  }

  /** What processes left behind that are no longer there. */
  #tidy() {
    for (const name of readdirSync(this.#store)) {
      const pid = Number(/^index-\w+\.(\d+)\./.exec(name)?.[1])
      if (!pid || pid === process.pid) continue
      try {
        process.kill(pid, 0)
      } catch (e) {
        if ((e as { code?: string }).code === "ESRCH") rmSync(path.join(this.#store, name), { force: true })
      }
    }
  }

  /** Keeps the project as it is now and names it. Null when that isn't possible here. */
  take(): Promise<string | null> {
    // One at a time: they share an index.
    const next = this.#last.then(async () => {
      if (!(await this.#open())) return null
      try {
        const version = await this.#take()
        this.#leave()
        // Later, and never in the way.
        setTimeout(() => void this.#prune().catch(() => {}), 30_000).unref()
        return version
      } catch {
        // A copied index can be of a kind that doesn't work here. It is only there to save time.
        await rm(this.#index, { force: true })
        return this.#take().catch(() => null)
      }
    })
    this.#last = next.catch(() => null)
    return next
  }
  /** For the next process. Now and then is enough: it only saves time. */
  #leave() {
    if (performance.now() - this.#left < 60_000) return
    this.#left = performance.now()
    try {
      copy(this.#index, `${this.#index}.new`)
      renameSync(`${this.#index}.new`, this.#shared)
    } catch {
      // Then the next one starts from the project's own.
    }
  }
  #left = -Infinity
  async #take(): Promise<string | null> {
    // Leftover of a run that was cut off.
    const lock = `${this.#index}.lock`
    if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 60_000) await rm(lock, { force: true })
    await this.#git(["update-index", "-q", "--refresh"]).catch(() => "")
    const [changed, fresh] = await Promise.all([
      // A repository inside this one is left alone (below). Git would look into it, and follow the programs that its settings name.
      this.#git(["diff-files", "--ignore-submodules=all", "--name-only", "-z"]),
      this.#git(["ls-files", "-o", "--exclude-standard", "-z"]),
    ])
    const names = [...new Set([...changed.split("\0"), ...fresh.split("\0")])].filter((f) => f && f !== LEFT_OUT)
    if (names.length > MOST_NEW) return null
    const known = new Set(changed.split("\0"))
    const fits: string[] = []
    const out = this.#leftOut()
    const heavy: string[] = []
    let bytes = 0
    for (let i = 0; i < names.length; i += 200)
      await Promise.all(
        names.slice(i, i + 200).map(async (f) => {
          const s = await lstat(path.join(this.#root, f)).catch(() => null)
          if (!s) return fits.push(f)
          // A folder here is another repository inside this one.
          if (s.isDirectory()) return
          const look = `${s.size}:${Math.round(s.mtimeMs)}`
          const big = s.size > MOST_BYTES || (!known.has(f) && HEAVY.test(f) && s.size > 200_000)
          // Left out once, it stays out, or the same project would be another version each time.
          if (big || out[f] || (bytes += s.size) > MOST_AT_ONCE || !(await readable(path.join(this.#root, f)))) {
            out[f] = look
            heavy.push(f)
          } else fits.push(f)
        }),
      )
    await this.#keepLeftOut(out, new Set(heavy))
    if (fits.length) await this.#git(["update-index", "--add", "--remove", "-z", "--stdin"], {}, `${fits.join("\0")}\0`)
    // What came to be ignored later was known to the index before, and would stay in it for ever.
    const late = await this.#git(["ls-files", "-c", "-i", "--exclude-standard", "-z"]).catch(() => "")
    const tracked = late ? await git(this.#root, ["ls-files", "-c", "-z"]).catch(() => "") : ""
    const own = new Set(tracked.split("\0"))
    const gone = late.split("\0").filter((f) => f && f !== LEFT_OUT && !own.has(f))
    if (gone.length) await this.#git(["update-index", "--force-remove", "-z", "--stdin"], {}, `${gone.join("\0")}\0`)
    const version = (await this.#git(["write-tree"])).trim()
    if (version === EMPTY && (await this.#git(["ls-files", "-o", "-c", "--exclude-standard"])).trim())
      throw new Error("The index is gone.")
    return version
  }

  get #out() {
    return path.join(this.#store, `left-out-${path.basename(this.#shared)}.json`)
  }
  #leftOut(): Record<string, string> {
    try {
      return Object.assign(Object.create(null), JSON.parse(readFileSync(this.#out, "utf8")))
    } catch {
      return Object.create(null)
    }
  }
  /** Notes in the version which files are not in it and how large and old they are, so that a change to one is seen. */
  async #keepLeftOut(out: Record<string, string>, now: Set<string>) {
    for (const f of Object.keys(out)) if (!now.has(f)) delete out[f]
    const names = Object.keys(out).sort()
    if (!names.length && !existsSync(this.#out)) return
    writeFileSync(this.#out, JSON.stringify(out))
    if (!names.length) return void (await this.#git(["update-index", "--force-remove", LEFT_OUT]).catch(() => ""))
    const text = names.map((f) => `${JSON.stringify(f)} ${out[f]}`).join("\n")
    const blob = (await this.#git(["hash-object", "-w", "--stdin"], {}, text)).trim()
    await this.#git(["update-index", "--add", "--cacheinfo", `100644,${blob},${LEFT_OUT}`])
  }
  /** Which of the files that are not in them differ between two versions. */
  async #others(from: string, to: string): Promise<string[]> {
    const [a, b] = [await this.#heavy(from), await this.#heavy(to)]
    return [...new Set([...a.keys(), ...b.keys()])].filter((f) => a.get(f) !== b.get(f))
  }
  /** The files that a version doesn't hold, and how large and old they were. */
  async #heavy(version: string): Promise<Map<string, string>> {
    return new Map(
      (await this.text(version, LEFT_OUT)).split("\n").flatMap((l) => {
        const m = /^(".*") (\S+)$/.exec(l)
        return m ? [[JSON.parse(m[1]) as string, m[2]] as const] : []
      }),
    )
  }
  /** What git calls the contents of these files in a version: the same name as in the project's own commits. */
  async blobs(version: string, files: string[]): Promise<Map<string, string>> {
    if (!/^[0-9a-f]{40,64}$/.test(version) || !(await this.#open())) return new Map()
    return treeOf(await this.#git(["ls-tree", "-r", version, "--", ...files]).catch(() => ""))
  }

  /**
   * Lets go of versions that nothing is about any more, once a day. What is younger than two weeks stays anyway: a
   * conversation may still compare with it.
   */
  async #prune() {
    const mark = path.join(this.#store, "pruned")
    if (existsSync(mark) && Date.now() - statSync(mark).mtimeMs < 24 * 3600_000) return
    writeFileSync(mark, "")
    const kept = new Set(this.#spoken().filter((v) => /^[0-9a-f]{40,64}$/.test(v)))
    const refs = (await this.#git(["for-each-ref", "--format=%(refname)", "refs/kept"])).split("\n").filter(Boolean)
    for (const v of kept) await this.#git(["update-ref", `refs/kept/${v}`, v]).catch(() => "")
    for (const r of refs) if (!kept.has(r.slice("refs/kept/".length))) await this.#git(["update-ref", "-d", r])
    await this.#git(["gc", "-q", "--prune=2.weeks.ago"])
  }

  /** The files that differ between two versions. Null when one of them is gone. */
  async between(from: string, to: string): Promise<string[] | null> {
    if (from === to) return []
    if (![from, to].every((v) => /^[0-9a-f]{40,64}$/.test(v)) || !(await this.#open())) return null
    try {
      const text = await this.#git(["diff-tree", "-r", "--no-renames", "--name-only", "-z", from, to])
      const names = text.split("\0").filter(Boolean)
      if (!names.includes(LEFT_OUT)) return names
      return [...new Set([...names.filter((f) => f !== LEFT_OUT), ...(await this.#others(from, to))])]
    } catch {
      return null
    }
  }

  /** The same with how each file differs. */
  async difference(from: string, to: string): Promise<Change[] | null> {
    if (![from, to].every((v) => /^[0-9a-f]{40,64}$/.test(v)) || !(await this.#open())) return null
    try {
      const [how, much] = await Promise.all([
        this.#git(["diff-tree", "-r", "--no-renames", "--name-status", "-z", from, to]),
        this.#git(["diff-tree", "-r", "--no-renames", "--numstat", "-z", from, to]),
      ])
      const lines = new Map(
        much.split("\0").flatMap((row) => {
          const m = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(row)
          return m ? [[m[3], [Number(m[1]) || 0, Number(m[2]) || 0]] as const] : []
        }),
      )
      const cells = how.split("\0")
      const found: Change[] = []
      for (let i = 0; i + 1 < cells.length; i += 2) {
        const file = cells[i + 1]
        if (file === LEFT_OUT) {
          for (const f of await this.#others(from, to)) found.push({ file: f, how: "changed", added: 0, removed: 0 })
          continue
        }
        const [added, removed] = lines.get(file) ?? [0, 0]
        found.push({ file, how: cells[i] === "A" ? "new" : cells[i] === "D" ? "gone" : "changed", added, removed })
      }
      return found
    } catch {
      return null
    }
  }
  /** What a file said in a version. */
  async text(version: string, file: string): Promise<string> {
    if (!/^[0-9a-f]{40,64}$/.test(version) || !(await this.#open())) return ""
    return this.#git(["cat-file", "blob", `${version}:${file}`]).catch(() => "")
  }
  /** The version a commit of the project's own repository stands for. */
  async of(commit: string): Promise<string | null> {
    const tree = await git(this.#root, ["rev-parse", "--verify", "--quiet", `${commit}^{tree}`]).catch(() => "")
    return tree.trim() || null
  }

  /**
   * Puts a version in an empty folder, with the packages that are installed now, so that it can be run. False when that
   * can't be done, or when too much of what it would run with can't be copied: then it would show something else.
   */
  async open(version: string, folder: string): Promise<boolean> {
    if (!/^[0-9a-f]{40,64}$/.test(version) || !(await this.#open())) return false
    const index = path.join(folder, ".git-index")
    try {
      await mkdir(folder, { recursive: true })
      const env = { GIT_INDEX_FILE: index, GIT_WORK_TREE: folder }
      await this.#git(["read-tree", version], env)
      await this.#git(["checkout-index", "-a", "-f", `--prefix=${folder}${path.sep}`], env)
      await rm(index, { force: true })
      // Files that were too large to keep are taken from the project, if they are still the same there. Without them the
      // earlier version would fail at something that never failed.
      const heavy = await this.#heavy(version)
      await rm(path.join(folder, LEFT_OUT), { force: true })
      for (const [f, look] of heavy) {
        const s = await lstat(path.join(this.#root, f)).catch(() => null)
        if (!s || `${s.size}:${Math.round(s.mtimeMs)}` !== look) return false
        await mkdir(path.dirname(path.join(folder, f)), { recursive: true })
        await duplicate(path.join(this.#root, f), path.join(folder, f))
      }
      return await this.#packages(folder)
    } catch {
      return false
    }
  }
  /**
   * What isn't part of a version but was there, and has to be for it to run: packages, generated code, local settings
   * and data. Not what this project builds from its code, which would be the new behaviour in the old version, and no
   * secrets. All but the packages is copied: old code must not write into the data that is in use.
   */
  async #packages(folder: string): Promise<boolean> {
    const text = await this.#git(["ls-files", "-o", "-i", "--directory", "--exclude-standard", "-z"]).catch(() => "")
    const secret = PRIVATE.map((p) => new RegExp(`^${p.replace(/[.]/g, "\\.").replaceAll("*", ".*")}$`, "i"))
    const top = await realpath(this.#root)
    const left = { ...MOST_COPIED }
    for (const p of text.split("\0").filter(Boolean)) {
      const name = path.posix.basename(p)
      const [from, to] = [path.join(this.#root, p), path.join(folder, p)]
      if (INSTALLED.has(name)) {
        if (!(await this.#link(from, to, top, folder, left, 0))) return false
      } else if (!SKIP.has(name) && !TRACES.test(name) && !secret.some((r) => r.test(name)) && !existsSync(to)) {
        if (!(await measure(from, left))) return false
        await mkdir(path.dirname(to), { recursive: true })
        await duplicate(from.replace(/\/$/, ""), to.replace(/\/$/, ""))
        // A folder is ignored as a whole, and can hold what its name doesn't say.
        if (p.endsWith("/"))
          for (const f of await readdir(to, { recursive: true }))
            if (secret.some((r) => r.test(path.basename(f))))
              await rm(path.join(to, f), { recursive: true, force: true })
      }
    }
    return true
  }
  /** Links what is installed, except packages that are part of this project: those have to be the version's own. */
  async #link(
    from: string,
    to: string,
    top: string,
    folder: string,
    left: { files: number; bytes: number },
    depth: number,
  ): Promise<boolean> {
    if (!existsSync(path.dirname(to))) return true
    await mkdir(to, { recursive: true })
    for (const e of await readdir(from, { withFileTypes: true })) {
      const source = path.join(from, e.name)
      const target = path.join(to, e.name)
      if (existsSync(target)) continue
      if (e.isSymbolicLink()) {
        const real = await realpath(source).catch(() => null)
        if (real === null) continue
        const inside = path.relative(top, real)
        const own =
          !inside.startsWith("..") && !path.isAbsolute(inside) && !inside.split(path.sep).some((d) => INSTALLED.has(d))
        // A link within the packages, such as `.bin`, keeps working as it is.
        const plain = await readlink(source)
        await symlink(own ? path.join(folder, inside) : path.isAbsolute(plain) ? plain : real, target)
      } else if (e.isDirectory() && e.name.startsWith("@") && depth === 0) {
        if (!(await this.#link(source, target, top, folder, left, 1))) return false
      } else if (
        e.isDirectory() &&
        e.name.startsWith(".") &&
        depth === 0 &&
        !/^\.(?:bin|pnpm|store|yarn.*)$/.test(e.name)
      ) {
        // Not a package but what tools write there, such as a client made from the project's own schema.
        if (TRACES.test(e.name) || e.name === ".vite") continue
        if (!(await measure(source, left))) return false
        await duplicate(source, target)
      } else await symlink(source, target)
    }
    return true
  }
}
