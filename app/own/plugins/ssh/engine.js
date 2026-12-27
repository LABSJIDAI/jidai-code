// What runs on a computer that is reached over SSH: this app's own engine, with our plugin beside it, as on the computer the app itself is
// on. Nothing is fetched there. The app carries an engine for each system it can reach (app/engine.sh) and sends the one that fits through
// the connection, once for every version. It works in `~/.jidai-code` there, so an OpenCode on that computer is neither used nor touched.
//
// Each step is a script for a plain `sh`, and says what it found in lines of its own, because a login shell may greet somebody first.

const command = require("./command")
const decode = require("./decode")

/** What the app has engines for, besides the system it runs on. Written as the script below finds them. */
const SYSTEMS = ["linux-x64", "linux-x64-musl", "linux-arm64", "linux-arm64-musl", "darwin-x64", "darwin-arm64"]
const HOME = 'home="${JIDAI_CODE_HOME:-$HOME/.jidai-code}"\n'

// The engine that is registered in this folder, if it runs. A number alone isn't enough: after a restart it can belong to anything.
//   standing: "app" for one that somebody else started (that computer's own jidai-code), "busy" or "idle" for one that was sent there
const REGISTERED = `
file="$home/engine/state/jidai-code/service.json"
remote=$(cd "$home/remote" 2>/dev/null && pwd -P || true)
if [ -r "$file" ]; then
  pid=$(sed -n 's/.*"pid"[^0-9]*\\([0-9][0-9]*\\).*/\\1/p' "$file" | head -n 1)
  runs=""
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    if [ -r "/proc/$pid/cmdline" ]; then runs=$(tr '\\000' ' ' <"/proc/$pid/cmdline"); else runs=$(ps -o args= -p "$pid" 2>/dev/null || true); fi
  fi
  case "$runs" in
    *jidai-engine*)
      standing=app
      program="\${runs%% serve*}"
      case "$program" in "$home/remote/"*|"\${remote:-/none}/"*)
        standing=busy
        case "$("$program" api get /api/session/active 2>/dev/null || true)" in *'"data":{}'*) standing=idle ;; esac
      esac
      printf 'JIDAI_SSH_PROGRAM=%s\\nJIDAI_SSH_STANDING=%s\\n' "$program" "$standing"
      printf 'JIDAI_SSH_REGISTRATION_BEGIN\\n'
      cat "$file"
      printf '\\nJIDAI_SSH_REGISTRATION_END\\n' ;;
  esac
fi
`

/** @param {string} id */
const folder = (id) => `"$home/remote/"${command.quote(id)}`

const look = `set -u
${HOME}os=$(uname -s | tr '[:upper:]' '[:lower:]')
arch=$(uname -m)
case "$arch" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; esac
system="$os-$arch"
if [ "$os" = linux ]; then
  if [ -f /etc/alpine-release ] || ldd --version 2>&1 | grep -qi musl; then
    system="$system-musl"
    if [ ! -e /usr/lib/libstdc++.so.6 ] && [ ! -e /lib/libstdc++.so.6 ]; then printf 'JIDAI_SSH_LACKS=libstdc++\\n'; fi
  fi
fi
printf 'JIDAI_SSH_SYSTEM=%s\\n' "$system"
for sent in "$home/remote"/*/jidai-engine; do
  if [ -x "$sent" ]; then sent="\${sent%/jidai-engine}"; printf 'JIDAI_SSH_SENT=%s\\n' "\${sent##*/}"; fi
done
${REGISTERED}`

// What an interrupted sending left behind goes, once it is old enough not to be somebody else's that is still on its way.
const place = `set -eu
umask 077
${HOME}mkdir -p "$home/remote"
find "$home/remote" -maxdepth 1 -name '.new-*' -mmin +180 -exec rm -rf {} + 2>/dev/null || true
printf 'JIDAI_SSH_PLACE=%s\\n' "$(mktemp -d "$home/remote/.new-XXXXXX")"
`

// What arrived counts only when it runs and says it is the engine that was sent.
const settle = (/** @type {string} */ id, /** @type {string} */ version, /** @type {string} */ at) => `set -eu
umask 077
${HOME}at=${command.quote(at)}
trap 'rm -rf "$at"' EXIT
chmod 755 "$at/jidai-engine"
said=$("$at/jidai-engine" --version)
case "$said" in *${command.quote(` v${version}`)}) ;; *) printf 'The engine that arrived says it is %s\\n' "$said" >&2; exit 1 ;; esac
rm -rf ${folder(id)}
mv "$at" ${folder(id)}
`

// Engines of other versions go when this one has taken over. One that still runs stays where it is, and this isn't reached.
const start = (/** @type {string} */ id, /** @type {boolean} */ replaces) => `set -eu
${HOME}engine=${folder(id)}/jidai-engine
"$engine" service ${replaces ? "restart" : "start"}
for other in "$home/remote"/*; do
  if [ -d "$other" ] && [ "$other" != ${folder(id)} ]; then rm -rf "$other"; fi
done
${REGISTERED}`

/** What the lines with this name say. @param {string} output @param {string} name @returns {string[]} */
function all(output, name) {
  const start = `JIDAI_SSH_${name}=`
  const lines = output.split(/[\r\n]+/).filter((line) => line.startsWith(start))
  return lines.map((line) => line.slice(start.length).trim())
}
/** What the last of them says. @param {string} output @param {string} name */
const said = (output, name) => all(output, name).pop() || ""

/** Whether an engine is of a later version than another: the release's number, then ours. What follows doesn't tell which was first. */
function later(/** @type {string} */ one, /** @type {string} */ other) {
  const numbers = (/** @type {string} */ version) =>
    (version.match(/^(\d+)\.(\d+)\.(\d+)\+jidai\.(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number)
  const [a, b] = [numbers(one), numbers(other)]
  const at = a.findIndex((n, i) => n !== b[i])
  return at !== -1 && (b.length === 0 || a[at] > b[at])
}

/** The engine that runs there: where to reach it, and whether another may take its place. @param {string} output */
function registered(output) {
  const found = output.match(/JIDAI_SSH_REGISTRATION_BEGIN[\r\n]+([\s\S]*?)JIDAI_SSH_REGISTRATION_END/)
  const info = found && decode(found[1].trim())
  if (!info || typeof info !== "object" || typeof info.url !== "string") return null
  if (command.remoteAddress(info.url)[0] === null) return null
  return {
    url: info.url.trim(),
    password: typeof info.password === "string" ? info.password : "",
    version: typeof info.version === "string" ? info.version : "",
    program: said(output, "PROGRAM"),
    standing: said(output, "STANDING"),
  }
}

// OpenSSH ends with 255 when the connection itself broke, and otherwise with what the script ended with.
/** @param {any} result @param {string} code */
function failureOf(result, code) {
  if (result.failure.code === "ssh-missing") return result.failure
  const broken = result.exitCode === 255 || result.exitCode === null || result.exitCode === undefined
  return command.failure(broken ? "connection" : code, result.failure.detail)
}

// The engines for other systems are packed together, which takes half the room. The one that fits is taken out on its way to the other
// computer, and never stands on this one's disk.
const UNPACK = `res=$1; system=$2; shift 2
export COPYFILE_DISABLE=1
if [ -f "$res/jidai-engines.txz" ] && [ "$system" != own ]; then
  /usr/bin/tar -czf - --no-mac-metadata --no-xattrs --include "$system" --include 'jidai-code*' -s "|^$system\\$|jidai-engine|" "@$res/jidai-engines.txz" -C "$res" jidai-code
else
  /usr/bin/tar -czf - --no-mac-metadata --no-xattrs -C "$res" jidai-engine jidai-code
fi | "$@"`

/** What this app is: its engine's version, a name for exactly this engine and plugin, the system they are for, and the systems it can send to. */
const OURS = `"$1" --version || exit 1
cd "$2" || exit 1
find jidai-code -type f -print0 | LC_ALL=C sort -z | xargs -0 cat | shasum -a 256 | cut -c1-8
uname -m
if [ -f jidai-engines.txz ]; then echo others; fi`

module.exports = function createEngine(deps) {
  const { App, Process, isActive, ssh, tunnel, fail, sending } = deps
  let known = null

  async function ours() {
    if (known) return known
    const cli = App.Platform === "macos" ? App.CliCommand() : null
    if (!cli) return null
    const resources = cli.program.replace(/\/[^/]*$/, "")
    const done = await Process.RunAsync({
      program: "/bin/sh",
      args: ["-c", OURS, "sh", cli.program, resources],
      timeout: 30,
    })
    const [version, mark, arch, others] = (done.stdout || "").split("\n").map((line) => line.trim())
    const number = (version || "").match(/ v([0-9][A-Za-z0-9.+-]*)$/)
    if (done.code !== 0 || !number || !/^[0-9a-f]{8}$/.test(mark || "")) return null
    known = {
      resources,
      version: number[1],
      id: `${number[1]}.${mark}`,
      own: arch === "arm64" ? "darwin-arm64" : "darwin-x64",
      others: others === "others",
    }
    return known
  }

  return async function bootstrap(attempt, target) {
    const app = await ours()
    if (!isActive(attempt)) return
    if (!app) return fail(attempt, command.failure("unpublished"))
    const args = [...command.sshArgs(target), target.host, "sh -l -s"]

    const found = await ssh(attempt, args, look, 600)
    if (!found) return
    if (!found.ok) return fail(attempt, failureOf(found, "connection"))
    const running = registered(found.stdout)
    // One that works on something is left to it, whatever its version, and so is one that belongs to that computer's own jidai-code. A later
    // one stays as well, whether it runs or not: it has kept its conversations in a way that ours may not know yet.
    if (
      running &&
      (running.standing !== "idle" ||
        running.program.endsWith(`/remote/${app.id}/jidai-engine`) ||
        later(running.version, app.version))
    )
      return tunnel(attempt, target, running.url, running.password)
    const there = all(found.stdout, "SENT")
    const id = there.find((one) => later(one, app.version)) || app.id

    if (!there.includes(id)) {
      const system = said(found.stdout, "SYSTEM")
      if (!SYSTEMS.includes(system)) return fail(attempt, command.failure("platform", system))
      if (system !== app.own && !app.others) return fail(attempt, command.failure("unpublished", system))
      const lacks = said(found.stdout, "LACKS")
      if (lacks)
        return fail(attempt, command.failure("install", `This system lacks ${lacks}. On Alpine: apk add ${lacks}`))
      const made = await ssh(attempt, args, place, 600)
      if (!made) return
      const at = said(made.stdout, "PLACE")
      if (!made.ok || !at) return fail(attempt, made.ok ? command.failure("install") : failureOf(made, "install"))
      sending(attempt)
      // The person's own shell reads this line, whichever it is, so there is little in it. What doesn't arrive whole goes at once, also when
      // the sending was cancelled.
      const sent = await ssh(
        attempt,
        [...command.sshArgs(target), target.host, `tar -xzof - -C ${command.quote(at)} || rm -rf ${command.quote(at)}`],
        undefined,
        7200,
        ["/bin/sh", "-c", UNPACK, "sh", app.resources, system === app.own ? "own" : system],
      )
      if (!sent) return
      const settled = await ssh(attempt, args, settle(app.id, app.version, at), 600)
      if (!settled) return
      if (!sent.ok || !settled.ok) {
        const failure = failureOf(sent.ok ? settled : sent, "install")
        // Why it wasn't whole is what tar said, not what was then missing.
        return fail(attempt, sent.ok && sent.stderr ? command.failure(failure.code, sent.stderr) : failure)
      }
    }

    const started = await ssh(attempt, args, start(id, running !== null), 600)
    if (!started) return
    if (!started.ok) return fail(attempt, failureOf(started, "service"))
    const now = registered(started.stdout)
    if (!now) {
      const detail = command.failureDetail(0, started.stdout || "", started.stderr || "")
      return fail(attempt, command.failure("service", detail))
    }
    await tunnel(attempt, target, now.url, now.password)
  }
}

module.exports.scripts = { look, place, settle, start, UNPACK, OURS }
module.exports.said = said
module.exports.later = later
