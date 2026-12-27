// The programs behind the browser panel and the Office preview, as app/companions.sh leaves them for the app.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { describe, test } from "node:test"

const work = process.env.JIDAI_BUILD_DIR ?? join(homedir(), "Library/Caches/jidai-code-build")
const companions = join(work, "companions")
const browser = join(companions, "jidai-code Browser.app")
const office = join(companions, "jidai-code Office.app")
const skip = existsSync(browser) && existsSync(office) ? false : "they aren't built (app/build.sh)"

const info = (app: string) =>
  JSON.parse(
    execFileSync("plutil", ["-convert", "json", "-o", "-", join(app, "Contents/Info.plist")], { encoding: "utf8" }),
  )
const names = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => /open ?code|anomaly/i.test(name))

describe("the browser and Office programs", { skip }, () => {
  test("carry our name wherever a person meets one", () => {
    for (const [app, program, id] of [
      [browser, "jidai-browser", "app.jidai.code.browser"],
      [office, "jidai-office", "app.jidai.code.office"],
    ] as const) {
      const about = info(app)
      assert.equal(about.CFBundleExecutable, program)
      assert.equal(about.CFBundleName, program)
      assert.equal(about.CFBundleDisplayName, basename(app, ".app"))
      assert.equal(about.CFBundleIdentifier, id)
      assert.ok(existsSync(join(app, "Contents/MacOS", program)))
      assert.deepEqual(names(app), [])
      assert.doesNotMatch(JSON.stringify(about), /open ?code|anomaly/i)
    }
  })

  test("the browser has every helper Chromium asks for, by the name it asks for", () => {
    const frameworks = join(browser, "Contents/Frameworks")
    for (const part of ["", " (GPU)", " (Renderer)", " (Plugin)", " (Alerts)"]) {
      const name = `jidai-browser Helper${part}`
      assert.ok(existsSync(join(frameworks, `${name}.app/Contents/MacOS/${name}`)), name)
      assert.match(info(join(frameworks, `${name}.app`)).CFBundleIdentifier, /^app\.jidai\.code\.browser\.helper/)
    }
    assert.ok(
      existsSync(join(frameworks, "Chromium Embedded Framework.framework/Libraries/libcef_sandbox.dylib")),
      "the part that locks pages in",
    )
  })

  test("the browser opens the Keychain only when one team, named in it, has signed it as our browser", () => {
    const program = readFileSync(join(browser, "Contents/MacOS/jidai-browser"), "latin1")
    const rule = /anchor apple generic and identifier "([^"]+)"[^\0]*?certificate leaf\[subject\.OU\] = "([^"]*)"/.exec(
      program,
    )
    assert.ok(rule, "the rule is gone")
    assert.equal(rule[1], "app.jidai.code.browser")
    // Built without a team, no signature fits. With one, it is the team that has signed the app they are in.
    assert.match(rule[2], /^(\w{10})?$/)
    assert.match(program, /jidai-code Browser Safe Storage/)
    assert.doesNotMatch(program, /OpenCode Browser|5NZ4Q7NXJ4/)
  })

  test("Office's program runs, and knows no address of OpenCode's", () => {
    const run = spawnSync(join(office, "Contents/MacOS/jidai-office"), ["--self-check"], { encoding: "utf8" })
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /^jidai-office \d+\.\d+\.\d+\.\d+ protocol=\d+ ok/)
    assert.doesNotMatch(readFileSync(join(office, "Contents/MacOS/jidai-office"), "latin1"), /opencode\.ai|anoma\.ly/)
  })

  test("what they are made of is written down", () => {
    const licences = readFileSync(join(companions, "LICENCES.md"), "utf8")
    for (const name of ["cef", "vello", "betteroffice-opc"])
      assert.match(licences, new RegExp(`^\\| \`${name}\` \\|`, "m"))
    for (const file of ["CEF-LICENSE.txt", "Chromium-CREDITS.html"])
      assert.ok(existsSync(join(browser, "Contents/Resources", file)), file)
  })
})
