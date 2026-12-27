import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { checked, classify, edited, emptyLedger, outcome, standing } from "../src/evidence.ts"
import { credentials } from "../src/guard.ts"
import { Person } from "../src/person.ts"
import { changesSince, snapshot } from "../src/worktree.ts"
import { put, repo, sh, tempDir } from "./helpers.ts"

test("commands are recognised by what they prove", () => {
  const kind = (c: string) => classify(c)?.kind ?? null
  const expect: Record<string, string[]> = {
    test: [
      "npm test",
      "npm run test:unit -- -u",
      "npm run -s test",
      "npm --prefix web test",
      "pnpm --filter web test",
      "pnpm -r test",
      "yarn workspace web test",
      "yarn jest",
      "pnpm vitest run src",
      "npx turbo run test",
      "go test ./...",
      "cargo test --workspace",
      "cargo +nightly nextest run",
      "cd app && pytest -q",
      "uv run pytest x.py",
      "timeout 60 pytest",
      "node --test",
      "node --test 'test/*.ts'",
      "node test/run.js",
      "python tests/test_cart.py",
      "python -m unittest",
      "python manage.py test shop",
      "make test",
      "make -C core check",
      "./gradlew :app:testDebugUnitTest",
      "mvn -q verify",
      "xcodebuild -scheme App test",
      "CI=1 npm test 2>&1 | tail -5",
      "docker compose run api pytest",
      "(cd web && npm test)",
      "bash scripts/run-tests.sh",
    ],
    types: ["tsc --noEmit", "npx tsc -p .", "bun run typecheck", "yarn tsc", "mypy ."],
    build: ["go build ./...", "npm run build", "cargo check", "make", "make -j 8"],
    lint: ["npx eslint .", "npm run lint", "cargo clippy"],
  }
  for (const [want, list] of Object.entries(expect)) for (const c of list) assert.equal(kind(c), want, c)
})

test("what only looks like a check proves nothing", () => {
  for (const c of [
    "git status",
    "cat test.py",
    "ls tests",
    "echo test",
    "grep -r test .",
    "npm install",
    "rm -rf tests",
    "pytest --version",
    "vim test",
    "test -f package.json && echo yes",
    'test "$A" = b',
    "[ -d test ]",
    'git commit -qam "Triple the price\n\ntest: not updated yet"',
    "git commit -m 'npm test'",
    "cat > ci.yml <<'EOF'\njobs:\n  build:\n    run: npm test\nEOF",
    "cat <<EOF > a.md\nnpm test\nEOF\necho done",
    "echo hi # npm test",
    "cargo add --dev test-case",
    "cargo install cargo-nextest",
    "go get example.org/x/test",
    "make -n test",
    "make deploy",
    "npx tsc --init",
    "pytest --collect-only",
    "npm test --help",
  ])
    assert.equal(classify(c), null, c)
  // Something ran. That is less than a test and more than nothing.
  for (const c of [
    "node scripts/smoke.js",
    "python main.py --once",
    "curl -s localhost:3000/",
    "go run .",
    "npm start",
  ])
    assert.equal(classify(c)?.kind, "run", c)
  const inside = (dir: string) => !dir.startsWith("/tmp")
  assert.equal(classify("cd /tmp/scratch && npm test", inside), null, "a test of something else")
  assert.equal(classify('cd "/tmp/my scratch" && npm test', inside), null)
  assert.equal(classify("cd web && npm test", inside)?.kind, "test")
  assert.equal(classify("cd app && NODE_ENV=test npm test 2>&1 | tail -20")!.command, "npm test")
})

test("a result that was hidden is never mistaken for a pass", () => {
  const run = (c: string, exit: number | null, output = "") => outcome(classify(c)!, exit, output)
  assert.equal(run("npm test", 0), true)
  assert.equal(run("npm test", 1), false)
  assert.equal(run("npm test", null), null)
  assert.equal(run("cd web && npm test && git add -A", 0), true)
  assert.equal(run("npm test || exit 1", 0), true)
  assert.equal(run("set -euo pipefail\nnpm test | tail\necho ok", 0), true)
  for (const c of [
    "npm test | tail",
    "npm test; echo done",
    "npm test\necho done",
    "npm test || true",
    "npm test &",
    "npm test || printf no",
  ]) {
    assert.equal(run(c, 0), null, `${c}: its exit code says nothing about the test`)
    assert.equal(run(c, 0, "3 failed, 2 passed"), false, c)
    assert.equal(run(c, 0, "ℹ pass 12\nℹ fail 0"), true, c)
  }
  assert.equal(run('npm test 2>&1; echo "EXIT: $?"', 0, "ℹ pass 1\nℹ fail 1\nEXIT: 1"), false)
  assert.equal(run("python -m pytest | tail", 0, "/usr/bin/python: No module named pytest"), null)
  assert.equal(run("npx jest", 127, "sh: jest: command not found"), null)
  for (const none of ["No tests found, exiting with code 0", "ℹ tests 0\nℹ pass 0\nℹ fail 0", "collected 0 items"])
    assert.equal(run("npm test", 0, none), null, "there was nothing to run")
  assert.equal(run("go test ./...", 0, "?   shop/web [no test files]\nok  shop/pay 0.2s"), true)
})

test("standing follows edits and checks in order", () => {
  const l = emptyLedger()
  assert.equal(standing(l).state, "clean")
  assert.equal(edited(l, ["README.md", "logo.png"]), false)
  edited(l, ["src/a.ts", "src/b.ts"])
  assert.equal(standing(l).state, "untried")
  checked(l, "eslint .", "lint", true)
  assert.equal(standing(l).state, "untried", "a linter does not show that it works")
  checked(l, "npm test", "test", false)
  assert.equal(standing(l).state, "failing")
  checked(l, "npm test", "test", true)
  assert.equal(standing(l).state, "tested")
  assert.deepEqual(standing(l, (f) => f !== "src/b.ts").beyond, ["src/b.ts"], "no test leads there")
  edited(l, ["src/b.ts"])
  checked(l, "npm run build", "build", true)
  assert.equal(standing(l).state, "builds", "that it builds is not that it works")
  assert.deepEqual(standing(l).built, ["src/b.ts"])
  assert.equal(standing(l).last?.command, "npm run build")
  checked(l, "npm test", "test", false)
  checked(l, "tsc", "types", true)
  assert.equal(standing(l).state, "failing", "a clean type check does not make up for a failing test")
  checked(l, "npm test", "test", true)
  edited(l, ["src/b.ts"])
  assert.deepEqual(standing(l).open, ["src/b.ts"])
  const began = l.seq
  edited(l, ["src/a.ts"])
  checked(l, "npm test", "test", true, began)
  assert.deepEqual(standing(l).open, ["src/a.ts"], "an edit made while the tests ran was not tested")
  assert.deepEqual(standing(l).files, ["src/a.ts", "src/b.ts"])
})

test("changes are seen however they were made, and a commit is not a change", async (t) => {
  const dir = repo(t, { "a.txt": "1", "b.txt": "1", "gone.txt": "1" })
  const start = (await snapshot(dir))!
  put(dir, { "a.txt": "22", "c d.txt": "new" })
  assert.deepEqual((await changesSince(dir, start)).sort(), ["a.txt", "c d.txt"])

  const dirty = (await snapshot(dir))!
  sh(dir, "add", "-A")
  sh(dir, "commit", "-qm", "x")
  assert.deepEqual(await changesSince(dir, dirty), [], "committing what was there is not a change")

  const clean = (await snapshot(dir))!
  put(dir, { "b.txt": "333" })
  sh(dir, "commit", "-qam", "changed and committed at once")
  assert.deepEqual(await changesSince(dir, clean), ["b.txt"])

  const mine = (await snapshot(dir))!
  assert.deepEqual(await changesSince(dir, mine), [])
  put(dir, { "a.txt": "mine" })
  const work = (await snapshot(dir))!
  sh(dir, "checkout", "--", "a.txt")
  assert.deepEqual(await changesSince(dir, work), ["a.txt"], "taking work back changes the file as well")

  // What a pull brings was written by others, before.
  const old = { GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z", GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z" }
  sh(dir, "checkout", "-qb", "theirs")
  put(dir, { "a.txt": "4444" })
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@localhost", "commit", "-qam", "theirs"], {
    cwd: dir,
    env: { ...process.env, ...old },
  })
  sh(dir, "checkout", "-q", "main")
  const behind = (await snapshot(dir))!
  sh(dir, "merge", "-q", "--ff-only", "theirs")
  assert.deepEqual(await changesSince(dir, behind), [])
})

test("without git, changes are found by looking", async (t) => {
  const dir = tempDir(t)
  put(dir, { "a.py": "1", "b.py": "1" })
  const start = (await snapshot(dir))!
  put(dir, { "a.py": "22", "new.py": "1" })
  rmSync(path.join(dir, "b.py"))
  assert.deepEqual((await changesSince(dir, start)).sort(), ["a.py", "b.py", "new.py"])
})

test("live credentials are noticed, examples are not", () => {
  // Assembled here so that this file does not itself look like a leak.
  const key = "AKIA" + "Q3EGR7TZK2LM9XWP"
  const google = "AIza" + "SyD3x9Qw7Lk2Vb8Nm4Rt6Yp1Zc5Hj0Fg2Ks"
  const stripe = "sk_live_" + "4eC39HqLyjWDarjtT1zdp7dc"
  const found = (text: string) => credentials(text).map((h) => [h.what, h.line])
  assert.deepEqual(found(`a\nconst k = "${key}"\nDATABASE_URL=postgres://app:s3cr3tpw@db.prod.internal/x`), [
    ["AWS access key", 2],
    ["connection string with a password", 3],
  ])
  // What stands around a key says nothing about it.
  assert.equal(found(`<script src="https://maps.example/api?key=${google}"></script>`).length, 1)
  assert.equal(found(`const m = new Map<string, string>([["k", "${stripe}"]])`).length, 1)
  assert.equal(found(`const o = { ...base, key: "${stripe}" }`).length, 1)
  assert.deepEqual(
    credentials(
      `key = "AKIAEXAMPLEEXAMPLE12"\npostgres://user:password@localhost/db\npostgres://u:\${PW}@host/x\npostgres://user:password@db.example.com/x\nAKIA short`,
    ),
    [],
  )
})

test("what is known about the person has one line per subject, among whatever they wrote themselves", (t) => {
  const p = new Person(path.join(tempDir(t), "h"))
  assert.deepEqual(p.list(), [])
  p.add("Writes in English")
  p.add("Prefers short answers")
  p.add("Writes in Turkish, informally, English code")
  assert.equal(p.list().length, 2, p.list().join("|"))
  assert.ok(p.list().some((l) => l.includes("Turkish")))
  writeFileSync(
    p.file,
    `\uFEFF# Me\n\nI am a client, not an engineer.\n\n- Prefers short answers\n\n## Order\n1. Safety\n2. Speed\n`,
  )
  p.add("Works at night")
  p.add("Prefers short answers, with a picture")
  const text = readFileSync(p.file, "utf8")
  for (const kept of [
    "# Me",
    "I am a client, not an engineer.",
    "## Order",
    "1. Safety",
    "2. Speed",
    "- Works at night",
  ])
    assert.ok(text.includes(kept), kept)
  assert.deepEqual(p.list(), ["Works at night", "Prefers short answers, with a picture"])
})
