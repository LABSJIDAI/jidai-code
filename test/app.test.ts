// The app's source as prepare.py puts it together. Skipped where no release was fetched yet (app/dev.sh does that).
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, relative } from "node:path"
import { after, before, describe, test } from "node:test"

const app = join(import.meta.dirname, "..", "app")
const version = readFileSync(join(app, "OPENCODE_VERSION"), "utf8").trim()
const work = process.env.JIDAI_BUILD_DIR ?? join(homedir(), "Library/Caches/jidai-code-build")
const release = join(work, `opencode-${version}`)

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .sort()

type Colours = Record<string, string>
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x! + 0.05) / (y! + 0.05)
}

test("every colour can be read on every ground", () => {
  const face = JSON.parse(readFileSync(join(app, "face/colours.json"), "utf8")) as Record<string, Colours> & {
    code: Record<string, Colours>
  }
  const poor: string[] = []
  for (const mode of ["night", "day"]) {
    const role = face[mode]!
    const least = (ink: string, grounds: string[], n: number, name = ink) => {
      for (const g of grounds) {
        const c = contrast(role[ink] ?? ink, role[g]!)
        if (c < n) poor.push(`${mode}: ${name} on ${g} is ${c.toFixed(2)}, not ${n}`)
      }
    }
    const grounds = ["background-bg-base", "background-bg-layer-01", "background-bg-layer-02"]
    for (const ink of ["text-text-base", "text-text-muted", "text-text-accent", "state-fg-warning"])
      least(ink, grounds, 4.5)
    least("text-text-faint", grounds.slice(0, 2), 4.5)
    for (const ink of ["icon-icon-base", "icon-icon-muted", "icon-icon-accent"]) least(ink, grounds, 3)
    least("text-text-contrast", ["background-bg-accent"], 4.5)
    least("text-text-inverse", ["background-bg-icon-button-contrast", "background-bg-inverse"], 4.5)
    for (const s of ["success", "info", "warning", "danger"]) least(`state-fg-${s}`, [`state-bg-${s}`], 4.5)
    for (const [name, ink] of Object.entries(face.code[mode]!)) least(ink, grounds.slice(0, 2), 4.5, name)
  }
  assert.deepEqual(poor, [])
})

describe("the app's source", { skip: !existsSync(join(release, ".git")) && "no release fetched" }, () => {
  const root = mkdtempSync(join(tmpdir(), "jidai-app-"))
  const repo = join(root, "repo")
  const desktop = join(repo, "packages/desktop")
  const cargo = process.env.CARGO_HOME ?? join(work, "cargo")
  const prepare = (...more: string[]) =>
    spawnSync("python3", ["-I", join(app, "prepare.py"), desktop, ...more], {
      encoding: "utf8",
      env: { ...process.env, CARGO_HOME: cargo },
    })
  const digest = (dir: string) => {
    const hash = createHash("sha256")
    for (const f of files(dir)) hash.update(relative(dir, f)).update(readFileSync(f))
    return hash.digest("hex")
  }
  const json = (file: string) => JSON.parse(readFileSync(join(desktop, file), "utf8"))
  let said = prepare

  before(() => {
    execFileSync("git", ["-C", release, "worktree", "add", "-q", "--detach", repo, `v${version}`])
    const done = prepare()
    assert.equal(done.status, 0, done.stderr)
    said = () => done
  })
  after(() => {
    execFileSync("git", ["-C", release, "worktree", "remove", "--force", repo])
    rmSync(root, { recursive: true, force: true })
  })

  test("our theme is the first, and the brand's other ones are gone", () => {
    const themes = json("apps/desktop/assets/themes.json") as { id: string; name: string }[]
    assert.deepEqual([themes[0]!.id, themes[0]!.name, themes.length], ["jidai", "jidai-code", 45])
    assert.deepEqual(
      themes.filter((t) => /opencode|orng/i.test(t.name + t.id)),
      [],
    )
    assert.equal(json("apps/desktop/assets/theme.json").name, "jidai-code")
    const swatches = readFileSync(join(desktop, "crates/opencode-ui/src/theme_swatch.rs"), "utf8")
    const names = [...swatches.match(/BUNDLED_IDS: &str = concat!\(([^)]*)\)/)![1]!.matchAll(/"([^"]+)"/g)].map(
      (m) => m[1]!,
    )
    const rows = [...swatches.matchAll(/    swatch\((\d+), (\d+), .*\/\/ (\S+)/g)].map(
      (m) => names.join("").slice(+m[1]!, +m[1]! + +m[2]!) === m[3],
    )
    assert.deepEqual([rows.length, rows.every(Boolean)], [45, true])
    assert.deepEqual(names, themes.map((t) => t.id).sort())
  })

  test("no text says the other name but those that identity-allowed.txt explains", () => {
    const done = spawnSync("python3", ["-I", join(app, "identity.py"), desktop], { encoding: "utf8" })
    assert.equal(done.status, 0, done.stdout)
    assert.doesNotMatch(done.stdout, /no longer needed/)
  })

  test("the services, the sounds and the tips of the release's makers are gone", () => {
    for (const plugin of ["usage", "wsl"]) assert.ok(!existsSync(join(desktop, "plugins", plugin)), plugin)
    const sounds = readdirSync(join(desktop, "apps/desktop/assets/sounds")).sort()
    assert.deepEqual(
      sounds,
      ["broken-promise", "failed", "finished", "message", "needs-you", "permission"].map((s) => `${s}.wav`),
    )
    const locales = join(desktop, "crates/opencode-i18n/locales")
    const theirs =
      /^(usage|session\.go[A-Z]|session\.freeLimit|dialog\.usageExceeded|dialog\.model\.unpaid|provider\.connect\.opencode|model\.presets\.account|tips)\.|^sound\.option\.(?!none$)/
    for (const file of files(locales).filter((f) => f.endsWith(".json")))
      for (const key of Object.keys(JSON.parse(readFileSync(file, "utf8"))))
        assert.doesNotMatch(key, theirs, relative(locales, file))
    // The engine is built without the part that speaks to them (binary.test.ts), and a project's settings can't bring them back.
    const start = readFileSync(join(desktop, "apps/desktop/src/jidai.rs"), "utf8")
    assert.match(start, /for id in \["opencode", "opencode-go"\]/)
  })

  test("the identity check excuses nothing in the engine, and doesn't pass where there is nothing to read", () => {
    const check = join(app, "identity.py")
    const python = (...args: string[]) => spawnSync("python3", ["-I", ...args], { encoding: "utf8" })
    const excuse = `import runpy, pathlib, tempfile
m = runpy.run_path(${JSON.stringify(check)})
at = pathlib.Path(tempfile.mkdtemp())
(at / "identity-allowed.txt").write_text("engine OpenCode  # because")
m["allowed"].__globals__["HERE"] = at
m["allowed"]()`
    assert.match(python("-c", excuse).stderr, /nothing in the engine is excused/)
    for (const args of [["--profile", "/nowhere/at/all"], ["--profile"], ["/nowhere/jidai-code.app"]]) {
      const said = python(check, ...args)
      assert.notEqual(said.status, 0, args.join(" "))
      assert.match(said.stderr, /there is no (folder|app)/, args.join(" "))
    }
  })

  test("the browser and Office are looked for beside the app and nowhere else", () => {
    for (const file of ["crates/browser-pane/src/installer.rs", "features/office/src/engine/installer.rs"]) {
      const source = readFileSync(join(desktop, file), "utf8")
      const found = /pub fn installed\(\) -> Option<Installed> \{\n([\s\S]*?)\n\}\n/.exec(source)?.[1] ?? ""
      assert.match(found, /\n    beside_app\(\)\.map\(\|bin\| Installed \{ version: None, bin \}\)$/, file)
      assert.match(source, /join\("Helpers"\)/, file)
    }
    for (const file of ["crates/browser-pane/src/source.rs", "features/office/src/engine/source.rs"])
      assert.doesNotMatch(readFileSync(join(desktop, file), "utf8"), /"(https:\/\/opencode\.ai|publisher:)[^"]+"/, file)
    // Sign-ins to websites stay when the app is moved, and no page can give the app orders through its own links.
    assert.match(
      readFileSync(join(desktop, "crates/browser-pane/src/profile.rs"), "utf8"),
      /root\.join\("jidai-browser"\)/,
    )
    assert.match(
      readFileSync(join(desktop, "crates/browser-policy/src/app_links.rs"), "utf8"),
      /scheme\.starts_with\("jidai"\)/,
    )
  })

  test("a renamed sentence keeps what is filled in, and its direction", () => {
    const release = (file: string) =>
      JSON.parse(
        execFileSync("git", ["-C", repo, "show", `HEAD:packages/desktop/${file}`], {
          encoding: "utf8",
          maxBuffer: 1 << 26,
        }),
      ) as Colours
    const english = new Set(
      ["official", "rune", "fill"]
        .map((layer) => `crates/opencode-i18n/locales/${layer}/en.json`)
        .filter((file) => existsSync(join(desktop, file)))
        .flatMap((file) => Object.keys(json(file) as Colours)),
    )
    const slots = (text: string) => (text.match(/\{\{[^}]*\}\}|\$[A-Z_]+/g) ?? []).sort().join()
    for (const layer of ["official", "rune", "fill"])
      for (const file of [`crates/opencode-i18n/locales/${layer}/en.json`].filter((f) =>
        existsSync(join(desktop, f)),
      )) {
        const [before, after] = [release(file), json(file) as Colours]
        for (const [key, text] of Object.entries(before)) {
          // What we took out is gone from English too. Missing here alone, it would have been lost.
          if (!(key in after)) {
            assert.ok(!english.has(key), `${file} lost ${key}`)
            continue
          }
          assert.equal(slots(after[key]!), slots(text.replaceAll("$OPENCODE_", "$JIDAI_CODE_")), `${file} ${key}`)
          const mark = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
          assert.equal((after[key]!.match(mark) ?? []).join(), (text.match(mark) ?? []).join(), `${file} ${key}`)
        }
      }
  })

  test("English is the only language, and our own texts are in it", () => {
    const words = JSON.parse(readFileSync(join(app, "words.json"), "utf8")) as Colours
    const english = json("crates/opencode-i18n/locales/rune/en.json") as Colours
    for (const [key, text] of Object.entries(words)) assert.equal(english[key], text)
    const { locales, layers } = json("crates/opencode-i18n/locales/locales.json") as {
      locales: { id: string }[]
      layers: string[]
    }
    assert.deepEqual(
      locales.map((l) => l.id),
      ["en"],
    )
    for (const layer of layers) assert.ok(existsSync(join(desktop, `crates/opencode-i18n/locales/${layer}/en.json`)))
    const texts = [
      join(desktop, "crates/opencode-i18n/locales"),
      ...readdirSync(join(desktop, "plugins")).map((p) => join(desktop, "plugins", p, "locales")),
    ].filter(existsSync)
    for (const file of texts.flatMap(files)) assert.match(file, /\/(en|locales)\.json$/)
    // Nor is there anything left to choose one with.
    const general = readFileSync(join(desktop, "features/settings/src/pages/general.rs"), "utf8")
    assert.doesNotMatch(general, /settings-language/)
  })

  test("what packs the app is still a script", () => {
    const done = spawnSync("bash", ["-n", join(desktop, "apps/desktop/scripts/build-app.sh")], { encoding: "utf8" })
    assert.equal(done.stderr, "")
  })

  test("a plainer text fills in what the release's did", () => {
    const plainer = JSON.parse(readFileSync(join(app, "plainer.json"), "utf8")) as Colours
    const all = Object.assign(
      {},
      ...["rune", "official"].map((l) => json(`crates/opencode-i18n/locales/${l}/en.json`) as Colours),
    ) as Colours
    for (const [key, text] of Object.entries(plainer)) assert.equal(all[key], text, key)
  })

  test("while no relay is named, pairing from outside is neither offered nor turned on by itself", () => {
    const { relay } = JSON.parse(readFileSync(join(app, "addresses.json"), "utf8")) as { relay: string }
    const read = (name: string) => readFileSync(join(desktop, "plugins/pairing", name), "utf8")
    assert.equal(read("view.js").includes("settings-remote-access"), relay !== "")
    assert.equal(read("init.js").includes("settings-remote-access"), relay !== "")
    const setUp = /function setUp\(s, out\) \{[\s\S]*?\n\}/.exec(read("machine.js"))![0]
    assert.equal(setUp.includes("change(s, out, true"), relay !== "")
    for (const file of ["view.js", "init.js"])
      assert.match(read(file), /settings-this-network/, "the same network stays")
  })

  test("nobody is told to type a command to start the engine", () => {
    for (const f of files(join(desktop, "apps/desktop/src/shell")))
      if (f.endsWith(".rs")) assert.doesNotMatch(readFileSync(f, "utf8"), /"opencode serve/, relative(desktop, f))
    // Nor to get a link for the phone: the engine isn't a command that somebody has at hand.
    for (const layer of ["official", "rune"])
      for (const [key, text] of Object.entries(json(`crates/opencode-i18n/locales/${layer}/en.json`) as Colours))
        if (key !== "desktop.cli.installed.message") assert.doesNotMatch(text, /jidai-engine/, key)
  })

  test("nothing leads out of the app to pages that aren't ours", () => {
    const seen: string[] = []
    for (const f of files(join(desktop, "apps/desktop/src/shell")).concat(
      files(join(desktop, "features/settings/src")),
      files(join(desktop, "features/tips/src")),
    ))
      if (f.endsWith(".rs") && !f.includes("stories"))
        for (const line of readFileSync(f, "utf8").split("\n"))
          if (!/^\s*\/\//.test(line) && /https?:\/\/[^"]*(opencode|anoma|discord\.com)/.test(line))
            seen.push(`${relative(desktop, f)}: ${line.trim()}`)
    assert.deepEqual(seen, [])
  })

  test("a copy takes what differs, and nothing the second time", () => {
    const out = join(root, "out")
    execFileSync("mkdir", ["-p", join(out, "crates/left-over")])
    execFileSync("touch", [join(out, "crates/left-over/lib.rs")])
    const sync = () =>
      execFileSync(
        "python3",
        [
          "-I",
          "-c",
          `import sys; sys.argv=[""]; sys.path.insert(0, ${JSON.stringify(app)}); import prepare; from pathlib import Path; print(prepare.sync(Path(${JSON.stringify(desktop)}), Path(${JSON.stringify(out)})))`,
        ],
        { encoding: "utf8" },
      ).trim()
    assert.notEqual(sync(), "0")
    assert.equal(existsSync(join(out, "crates/left-over")), false)
    assert.equal(digest(out), digest(desktop))
    assert.equal(sync(), "0")
  })
})
