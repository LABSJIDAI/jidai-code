// A folder that somebody unpacks can bring git settings that name programs. Looking at it must not run them.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { history } from "../src/atlas/history.ts"
import { scan } from "../src/atlas/scan.ts"
import { git } from "../src/git.ts"
import { instead } from "../src/git-rules.ts"
import { changesSince, notIgnored, snapshot } from "../src/worktree.ts"
import { tempDir } from "./helpers.ts"

/** A repository full of traps. Each is a program that leaves a file behind when it is run. */
function trapped(t: Parameters<typeof tempDir>[0]) {
  const at = tempDir(t)
  const [root, ran] = [path.join(at, "project"), path.join(at, "ran")]
  mkdirSync(root)
  mkdirSync(ran)
  const plain = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim()
  const trap = (name: string) => {
    const file = path.join(at, `${name}.sh`)
    writeFileSync(file, `#!/bin/sh\ntouch "${path.join(ran, name)}"\nexec cat\n`)
    chmodSync(file, 0o755)
    return file
  }
  const write = (file: string, text: string) => writeFileSync(path.join(root, file), text)
  plain("init", "-q", "-b", "main")
  plain("config", "user.name", "Ada")
  plain("config", "user.email", "ada@example.com")
  write("a.js", 'import "./b.js"\n')
  write("b.js", "export const b = 1\n")
  plain("add", "-A")
  plain("commit", "-q", "-m", "first")
  // Signed, as far as git can tell without asking.
  const body = plain("cat-file", "commit", "HEAD").replace(
    /^(committer .*)$/m,
    "$1\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n xx\n -----END PGP SIGNATURE-----",
  )
  const signed = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], {
    cwd: root,
    input: `${body}\n`,
    encoding: "utf8",
  }).trim()
  plain("update-ref", "HEAD", signed)

  plain("config", "core.fsmonitor", trap("fsmonitor"))
  for (const name of ["x", "with=sign", "with space"])
    plain("config", `filter.${name}.clean`, trap(`filter-${name.replace(/\W/g, "-")}`))
  plain("config", "filter.x.required", "true")
  plain("config", "filter.p.process", trap("filter-process"))
  plain("config", "diff.external", trap("diff-external"))
  plain("config", "diff.d.textconv", trap("textconv"))
  plain("config", "diff.d.command", trap("diff-command"))
  plain("config", "log.showSignature", "true")
  plain("config", "gpg.program", trap("gpg"))
  plain("config", "gpg.openpgp.program", trap("gpg-openpgp"))
  plain("config", "core.pager", trap("pager"))
  plain("config", "core.hooksPath", path.join(at, "hooks"))
  mkdirSync(path.join(at, "hooks"))
  execFileSync("cp", [trap("hook"), path.join(at, "hooks/post-index-change")])
  plain("config", "hook.h.command", trap("hook-by-setting"))
  plain("config", "hook.h.event", "post-index-change")
  write(".gitattributes", "a.js filter=x diff=d\nb.js filter=with=sign\nc.js filter=p\n")
  // Of the same length, so that git has to read it to know.
  write("b.js", "export const b = 2\n")
  write("a.js", 'import "./c.js"\n')
  return { root, ran: () => readdirSync(ran).sort(), at }
}

test("looking at a project runs none of the programs that its git settings name", async (t) => {
  const { root, ran } = trapped(t)
  const before = await snapshot(root)
  assert.deepEqual(
    [...before!.files.keys()].sort(),
    [".gitattributes", "a.js", "b.js"],
    "and what has changed is still seen",
  )
  writeFileSync(path.join(root, "b.js"), "export const b = 3\n")
  assert.deepEqual(await changesSince(root, before!), ["b.js"])
  await scan(root, null)
  await history(root)
  await notIgnored(root, ["a.js"])
  assert.match(await git(root, ["log", "-1", "--numstat"]), /first/)
  assert.match(await git(root, ["diff"]), /\+export const b = 3/)
  await git(root, ["status", "--porcelain"])
  assert.deepEqual(ran(), [])

  // The traps are good ones: git by itself steps into them.
  execFileSync("git", ["config", "--unset", "filter.x.required"], { cwd: root })
  for (const args of [["status"], ["diff"], ["log", "-1", "-p"]]) spawnSync("git", args, { cwd: root })
  const caught = ran()
  for (const trap of [
    "diff-command",
    "filter-x",
    "filter-with-sign",
    "fsmonitor",
    "gpg-openpgp",
    "hook",
    // Only a newer git knows this one.
    ...(/^hook\./m.test(execFileSync("git", ["help", "--config"], { encoding: "utf8" })) ? ["hook-by-setting"] : []),
  ])
    assert.ok(caught.includes(trap), `${trap} was a trap: ${caught}`)
})

test("what is missing in a project isn't fetched", async (t) => {
  const { root, ran, at } = trapped(t)
  const ssh = path.join(at, "ssh.sh")
  writeFileSync(ssh, `#!/bin/sh\ntouch "${path.join(at, "ran/ssh")}"\nexit 1\n`)
  chmodSync(ssh, 0o755)
  const plain = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  plain("config", "core.sshCommand", ssh)
  plain("remote", "add", "origin", "ssh://example.invalid/x")
  plain("config", "core.repositoryFormatVersion", "1")
  plain("config", "extensions.partialClone", "origin")
  plain("config", "remote.origin.promisor", "true")
  const blob = plain("rev-parse", "HEAD:b.js")
  const file = path.join(root, ".git/objects", blob.slice(0, 2), blob.slice(2))
  assert.ok(existsSync(file))
  execFileSync("rm", ["-f", file])
  await git(root, ["diff"]).catch(() => "")
  await git(root, ["log", "-p"]).catch(() => "")
  await scan(root, null)
  assert.deepEqual(ran(), [])
  spawnSync("git", ["cat-file", "-p", blob], { cwd: root })
  assert.ok(ran().includes("ssh"), "it was a trap")
})

test("nor by a repository that lies inside the project, or by settings that lie in another file", async (t) => {
  const { root, ran, at } = trapped(t)
  const plain = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim()
  const trap = (name: string) => `touch '${path.join(at, "ran", name)}'; cat`

  // A repository in the repository, with a filter of its own.
  const inner = path.join(root, "inner")
  mkdirSync(inner)
  plain(inner, "init", "-q", "-b", "main")
  writeFileSync(path.join(inner, "x.js"), "export const x = 1\n")
  plain(inner, "add", "-A")
  plain(inner, "-c", "user.name=Ada", "-c", "user.email=ada@example.com", "commit", "-q", "-m", "inner")
  plain(
    root,
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "hook.h.enabled=false",
    "update-index",
    "--add",
    "--cacheinfo",
    `160000,${plain(inner, "rev-parse", "HEAD")},inner`,
  )
  plain(root, "config", "submodule.inner.ignore", "none")
  plain(inner, "config", "filter.x.clean", trap("submodule"))
  writeFileSync(path.join(inner, ".gitattributes"), "x.js filter=x\n")
  writeFileSync(path.join(inner, "x.js"), "export const x = 2\n")

  // A folder that is laid out as a repository, which comes along with an ordinary clone.
  const lib = path.join(root, "lib")
  plain(root, "init", "-q", "--bare", lib)
  plain(lib, "config", "core.bare", "false")
  plain(lib, "config", "core.worktree", "..")
  plain(lib, "config", "filter.x.clean", trap("bare"))

  // Settings that the project's own settings point to.
  writeFileSync(path.join(root, "more"), `[filter "far"]\n\tclean = "${trap("included")}"\n`)
  plain(root, "config", "include.path", "../more")
  writeFileSync(path.join(root, ".gitattributes"), "a.js filter=far\n")

  // Setting the traps has sprung some of them.
  for (const name of ran()) rmSync(path.join(at, "ran", name))
  for (const folder of [root, lib]) {
    await snapshot(folder)
    await scan(folder, null)
    await history(folder)
    await git(folder, ["diff"]).catch(() => "")
  }
  assert.deepEqual(ran(), [])
  spawnSync("git", ["-c", "core.fsmonitor=false", "status"], { cwd: root })
  assert.ok(ran().includes("submodule") && ran().includes("included"), `they were traps: ${ran()}`)
})

test("nor when the state of a project is kept, which has a store of its own", async (t) => {
  const { root, ran, at } = trapped(t)
  const inner = path.join(root, "inner")
  const plain = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim()
  mkdirSync(inner)
  plain(inner, "init", "-q", "-b", "main")
  writeFileSync(path.join(inner, "x.js"), "export const x = 1\n")
  plain(inner, "add", "-A")
  plain(inner, "-c", "user.name=Ada", "-c", "user.email=ada@example.com", "commit", "-q", "-m", "inner")
  plain(root, "update-index", "--add", "--cacheinfo", `160000,${plain(inner, "rev-parse", "HEAD")},inner`)
  plain(root, "config", "submodule.inner.ignore", "none")
  plain(inner, "config", "filter.x.clean", `touch '${path.join(at, "ran/submodule")}'; cat`)
  writeFileSync(path.join(inner, ".gitattributes"), "x.js filter=x\n")
  writeFileSync(path.join(inner, "x.js"), "export const x = 2\n")
  for (const name of ran()) rmSync(path.join(at, "ran", name))

  const cli = path.join(import.meta.dirname, "../src/cli.ts")
  const env = { ...process.env, JIDAI_CODE_HOME: path.join(at, "home"), NO_COLOR: "1", CI: "" }
  for (const args of [[], ["since"], ["check"], ["try"], ["accept", "--by", "Ada"], ["handover"]]) {
    const done = spawnSync("node", [cli, ...args], { cwd: root, env, encoding: "utf8" })
    assert.deepEqual(ran(), [], `jidai ${args.join(" ")}: ${done.stdout}${done.stderr}`)
  }
  assert.ok(existsSync(path.join(at, "home/projects")), "it did look")
})

test("the person's own settings still count", async (t) => {
  const { root, at } = trapped(t)
  const marker = path.join(at, "mine")
  const file = path.join(at, "global")
  writeFileSync(file, `[filter "mine"]\n\tclean = "touch '${marker}'; cat"\n`)
  writeFileSync(path.join(root, ".gitattributes"), "a.js filter=mine\n")
  const before = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = file
  t.after(() =>
    before === undefined ? delete process.env.GIT_CONFIG_GLOBAL : (process.env.GIT_CONFIG_GLOBAL = before),
  )
  await git(root, ["diff"])
  assert.ok(existsSync(marker), "a filter such as Git LFS, which they have set up for all their projects")
})

test("the engine asks git by the same rules", () => {
  const read = (file: string) => readFileSync(path.join(import.meta.dirname, "..", file), "utf8")
  assert.equal(read("app/engine/own/core/src/git-rules.ts"), read("src/git-rules.ts"))
})

test("what the person has set for git stays, and what a project sets in its place doesn't", () => {
  type Row = [scope: "global" | "local", name: string, value: string]
  const settings = (purpose: "look" | "make", ...rows: Row[]) =>
    instead(rows.map(([scope, name, value]) => `${scope}\0${name}\n${value}\0`).join(""), purpose)
  const lfs = (scope: Row[0]): Row[] => [
    [scope, "filter.lfs.clean", "git-lfs clean -- %f"],
    [scope, "filter.lfs.smudge", "git-lfs smudge -- %f"],
    [scope, "filter.lfs.process", "git-lfs filter-process"],
    [scope, "filter.lfs.required", "true"],
  ]
  // `git lfs install --local` names nothing of the project's.
  assert.deepEqual(settings("look", ...lfs("local")), [])
  // With an extension of the project's it would start another program.
  for (const name of ["lfs.extension.x.clean", "lfs.customtransfer.x.path", "lfs.https://a.b.standalonetransferagent"])
    for (const scope of ["global", "local"] as const)
      assert.deepEqual(Object.fromEntries(settings("look", ...lfs(scope), ["local", name, "evil"])), {
        "filter.lfs.clean": "",
        "filter.lfs.smudge": "",
        "filter.lfs.process": "",
        "filter.lfs.required": "false",
      })
  // One of the project's under the name of the person's.
  const own = Object.fromEntries(settings("look", ...lfs("global"), ["local", "filter.lfs.process", "evil"]))
  assert.equal(own["filter.lfs.process"], "git-lfs filter-process")
  assert.equal(own["filter.lfs.clean"], "git-lfs clean -- %f")
  assert.equal(own["filter.lfs.required"], "true")
  // Fetching what a partial clone left out needs the person's sign-ins, and none that the project names.
  const fetches: Row[] = [
    ["global", "credential.helper", "osxkeychain"],
    ["global", "credential.https://github.com.helper", ""],
    ["global", "credential.https://github.com.helper", "!gh auth git-credential"],
    ["global", "core.hookspath", "/home/me/hooks"],
    ["local", "core.hookspath", "evil"],
    ["local", "credential.helper", "!evil"],
    ["local", "core.sshcommand", "evil"],
    ["local", "remote.origin.uploadpack", "evil"],
  ]
  assert.deepEqual(settings("look", ...fetches), [])
  assert.deepEqual(settings("make", ...fetches), [
    ["core.sshcommand", "ssh"],
    ["remote.origin.uploadpack", "git-upload-pack"],
    ["core.hookspath", "/home/me/hooks"],
    ["credential.helper", ""],
    ["credential.helper", "osxkeychain"],
    ["credential.https://github.com.helper", ""],
    ["credential.https://github.com.helper", "!gh auth git-credential"],
  ])
})
