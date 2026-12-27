"""A computer that is reached over SSH gets this app's own engine, sent through the connection (own/plugins/ssh/engine.js, app/engine.sh).
The release fetches its makers' program there from npm, and takes an OpenCode that it finds."""
from lib import ROOT, cut, edit

P = "plugins/ssh"


def run():
    (ROOT / P / "bootstrap.js").unlink()
    edit(
        f"{P}/app.js",
        ('const createBootstrap = require("./bootstrap");', 'const createEngine = require("./engine");'),
        ("(Desktop's `main.ts`, `controller.ts`, `bootstrap.ts`)", "(Desktop's `main.ts`, `controller.ts`)"),
        ("finds or installs and starts the host's OpenCode service and reads its\n", "sends and starts our engine there (`engine.js`) and reads its\n"),
        ("return `/tmp/oc-ssh-${rand}`;", "return `/tmp/jidai-ssh-${rand}`;"),
        # One step sends a file: another program then stands before ssh and writes into it.
        ("async function ssh(attempt, args, stdin, timeout) {", "async function ssh(attempt, args, stdin, timeout, before) {"),
        ("            program,\n            args,\n            stdin,\n", "            program: before ? before[0] : program,\n            args: before ? [...before.slice(1), program, ...args] : args,\n            stdin,\n"),
        (
            "const bootstrap = createBootstrap({ Http, Server, isActive: (a) => Boolean(conns[a]), ssh, tunnel, fail });",
            """const sending = (attempt) => {
        const conn = conns[attempt];
        if (conn) {
            dispatch({ type: "sending", id: conn.id, attempt });
        }
    };
    const bootstrap = createEngine({ App, Process, isActive: (a) => Boolean(conns[a]), ssh, tunnel, fail, sending });""",
        ),
        ('    const Server = ctx.GetService("Server");\n', ""),
    )
    # The scripts of the release, from what it reads there to what it installs. `remoteAddress` is the tunnel's.
    cut(f"{P}/command.js", "const DUMP_REGISTRATIONS =", "// The service's loopback address on the host, to forward to.")
    text = (ROOT / P / "command.js").read_text()
    if text.count("OPENCODE_SSH_REGISTRATION") != 3 or "npmjs" in text:
        raise SystemExit("app/hooks/ssh.py: something of the release's own setup is left in command.js")
    (ROOT / P / "command.js").write_text(text.replace("OPENCODE_SSH_REGISTRATION", "JIDAI_SSH_REGISTRATION"))
    edit(
        f"{P}/command.js",
        ('const decode = require("./decode");\n\n', ""),
        ("the tunnel's, and the scripts run on the host to\n// find, install and start its OpenCode service and read its registration.", "and the tunnel's."),
    )
    # The first time it takes a while, and says so.
    edit(
        f"{P}/machine.js",
        (
            '    if (t === "destination.resolved") {\n',
            """    if (t === "sending") {
        const i = find(s, e.id);
        if (i !== -1 && active(s.servers[i].phase)[0] === e.attempt) {
            s.servers[i].phase = { ...s.servers[i].phase, sending: true };
        }
        return [];
    }
    if (t === "destination.resolved") {
""",
        ),
        ("            stage: machine.stage(r),\n", "            stage: machine.stage(r),\n            sending: p.sending === true,\n"),
    )
    edit(
        f"{P}/dialog.js",
        (
            'label: busy ? "stage.connecting" : s.mode === "add" ? "form.add" : "connect",',
            'label: busy ? (snapshot.item && snapshot.item.sending ? "stage.sending" : "stage.connecting") : s.mode === "add" ? "form.add" : "connect",',
        ),
        (
            'label: waiting ? "stage.connecting" : challenge.prompt.confirm',
            'label: waiting ? (snapshot.item && snapshot.item.sending ? "stage.sending" : "stage.connecting") : challenge.prompt.confirm',
        ),
    )
    edit(f"{P}/cover.js", ('            ? I18n.T("session.connecting")\n', '            ? I18n.T(item.sending ? "stage.sending" : "session.connecting")\n'))
    edit(f"{P}/row.js", ('pending ? I18n.T("session.connecting")', 'pending ? I18n.T(item.sending ? "stage.sending" : "session.connecting")'))
    edit(
        f"{P}/locales/en.json",
        ('  "stage.connecting": "Connecting over SSH…",\n', '  "stage.connecting": "Connecting over SSH…",\n  "stage.sending": "Sending the engine, about 120 MB…",\n'),
        (
            "This remote platform is not supported. Automatic setup currently requires Linux or macOS on x64 or arm64.",
            "jidai-code has no engine for this computer’s system. It runs on Linux and macOS, with an x64 or arm64 processor.",
        ),
        (
            "Could not install the remote server. Check connectivity, disk space, and that tar is installed.",
            "The engine did not arrive on that computer, or does not run there. Check the connection, that there is 500 MB of free space, and that tar and gzip are installed.",
        ),
        (
            "This Desktop version has no published remote server. For development builds, install and start V2 on the host, then retry.",
            "This build of jidai-code carries no engine for that computer’s system. Build it with app/build.sh, which adds them.",
        ),
    )
