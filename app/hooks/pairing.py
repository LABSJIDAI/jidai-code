"""Pairing. The code to scan is a link, so that any phone's camera opens our page with it; the release's code is for its makers' phone app
alone. And a phone in the same network can be paired without the internet, which the release offers in the terminal only.

From outside it takes a relay. While `addresses.json` names none, that way isn't shown, and pairing never turns it on by itself."""
import json
from pathlib import Path

import lib
from lib import cut, edit

P = "plugins/pairing"
HERE = Path(__file__).resolve().parent.parent
WORDS = HERE / "words-pairing.json"


def code():
    edit(
        f"{P}/dialog.js",
        ('''        // The QR code carries the pairing address as `opencode pair --remote` / `--url` prints it,
        // {"code","urls"} JSON, which the app's scanner reads. Scanners expect dark modules on
        // a light quiet zone, so the code keeps black on white in every theme (`page.tsx`).
        const qr = Qr.Encode(JSON.stringify({ code: d.code, urls: [d.address] }));
''', '''        // The code is the link itself. Scanners expect dark modules on a light quiet zone, so it
        // keeps black on white in every theme (`page.tsx`).
        const qr = Qr.Encode(d.url);
'''),
    )


def engine_side():
    """The setting is the engine's own: which addresses it listens at. A change restarts it, as remote access does."""
    edit(
        f"{P}/app.js",
        ("    let provided = null;\n", "    let provided = null;\n    // Whether devices in the same network reach the engine: null until it was asked.\n    let network = null;\n    let asking = false;\n"),
        ("            remote: state && typeof state.remote === \"boolean\" ? state.remote : null,\n", "            remote: state && typeof state.remote === \"boolean\" ? state.remote : null,\n            network,\n"),
        ('''        if (kind === "remote") {
            dispatch({ type: "requested", call, request: { kind: "get-remote" } });
''', '''        if (kind === "network" || kind === "setNetwork") {
            networkJob(call, kind === "network" ? null : payload.enabled === true);
        } else if (kind === "remote") {
            dispatch({ type: "requested", call, request: { kind: "get-remote" } });
'''),
        ('''    // `remote` reads the setting; `setRemote` turns it on or off''', '''    // Reads whether the engine can be reached in this network (`enabled` null), or changes it.
    function networkJob(call, enabled) {
        if (asking) {
            finish(call, null, "busy");
            publish();
            return;
        }
        asking = true;
        const service = (args, timeout) =>
            Process.RunAsync({ program: "opencode", args: ["service", ...args], timeout });
        task.spawn(async () => {
            let error = null;
            try {
                if (enabled !== null) {
                    const set = await service(enabled ? ["set", "hostname", "0.0.0.0"] : ["unset", "hostname"], 30);
                    const start = await service(["start"], 60);
                    if (!set.ok || !start.ok) {
                        error = (set.ok ? start : set).error || "the engine didn't start again";
                    }
                }
                const out = await service(["get", "hostname"], 20);
                network = out.ok && /^(0\\.0\\.0\\.0|::)$/.test((out.stdout || "").trim());
            } catch (err) {
                error = String(err);
            }
            asking = false;
            if (error) {
                Console.Error(`[pairing] this network: ${error}`);
            }
            finish(call, error ? null : network, error);
            publish();
        });
    }

    // `remote` reads the setting; `setRemote` turns it on or off'''),
    )


def window_side():
    edit(
        f"{P}/controller.js",
        ('''// Positive OS PID reported by''', '''// Where a device in the same network reaches the engine, once it listens there: `http` and an address of this
// computer that isn't its own loopback. IPv4 first, which every phone's network has.
function networkAddress(urls) {
    const found = [];
    for (const url of Array.isArray(urls) ? urls : []) {
        const m = typeof url === "string" ? url.match(/^http:\\/\\/([^/?#]+)/) : null;
        if (m && !/^(127\\.|localhost|\\[::1\\]|0\\.0\\.0\\.0|\\[::\\])/.test(m[1])) {
            found.push(`http://${m[1]}`);
        }
    }
    return found.find((url) => !url.startsWith("http://[")) || found[0] || null;
}

// Positive OS PID reported by'''),
        ('    const uiState = { editing: false, invalid: false, lastKind: "" };', '    const uiState = { editing: false, invalid: false, lastKind: "", network: "idle" };'),
        # An address in this network changes with the network, so it isn't kept.
        ("            addressStore.Set({ url: effect.address ?? null });", '            addressStore.Set({ url: effect.address && effect.address.startsWith("https://") ? effect.address : null });'),
        ('''    const ctrl = {
        I18n,''', '''    // Asks the app half about this network, or has it changed, and says when that is done.
    function network(enabled, done) {
        const a = api();
        if (!a) {
            done(false);
            return;
        }
        const call = String(a.request(enabled === null ? "network" : "setNetwork", { enabled: enabled === true }));
        task.spawn(async () => {
            for (let i = 0; i < 400; i++) {
                const now = api();
                const result = now && now.results[call];
                if (result) {
                    done(result.error == null);
                    return;
                }
                await task.wait(0.25);
            }
            done(false);
        });
    }

    // The address a phone in this network opens. The engine may still be starting.
    async function findNetwork() {
        for (let i = 0; i < 40; i++) {
            const [info] = await serverInfo(3);
            if (info) {
                return networkAddress(info.urls);
            }
            await task.wait(0.5);
        }
        return null;
    }

    let networkRead = false;

    const ctrl = {
        // On, off, or null while it isn't known.
        networkOn() {
            const a = api();
            if (a && a.network == null && !networkRead) {
                networkRead = true;
                task.delay(0, () => network(null, () => rev.Fire()));
            }
            return a ? a.network : null;
        },
        setNetwork(enabled) {
            uiState.network = "changing";
            rev.Fire();
            network(enabled, (ok) => {
                uiState.network = ok ? "idle" : "failed";
                // A code for an address that is gone leads nowhere.
                if (state && !enabled && state.address && state.address.startsWith("http://")) {
                    state.address = null;
                }
                rev.Fire();
            });
        },
        // From the window that couldn't pair over the internet.
        useNetwork() {
            uiState.network = "changing";
            rev.Fire();
            network(true, (ok) => {
                task.spawn(async () => {
                    const address = ok ? await findNetwork() : null;
                    uiState.network = address ? "idle" : "failed";
                    if (address && !closeIfDismissed()) {
                        dispatch({ type: "address.saved", address });
                    }
                    rev.Fire();
                });
            });
        },
        // Pairs in this network when that is on and remote access isn't.
        open() {
            uiState.network = "idle";
            const a = api();
            const remote = state && state.remote.status === "ready" && state.remote.enabled;
            if (!a || a.network !== true || remote || (state && state.address)) {
                dispatch({ type: "dialog.opened" });
                return;
            }
            task.spawn(async () => {
                const address = await findNetwork();
                if (state && address) {
                    state.address = address;
                }
                dispatch({ type: "dialog.opened" });
            });
        },
        I18n,'''),
    )
    edit(
        f"{P}/dialog.js",
        ('''                ui.text(I18n.T("setup.error"), ALERT_CENTER),
''', '''                ui.text(I18n.T(uiState.network === "failed" ? "network.error" : "setup.error"), ALERT_CENTER),
'''),
        ('''                ui.row({ gap: 8, align: "center", wrap: true }, [
                    ui.button({
                        key: "pairing-use-address",''', '''                ui.row({ gap: 8, align: "center", wrap: true }, [
                    ui.button({
                        key: "pairing-use-network",
                        text: I18n.T("network.use"),
                        variant: "neutral",
                        disabled: uiState.network === "changing",
                        onPress: () => ctrl.useNetwork(),
                    }),
                    ui.button({
                        key: "pairing-use-address",'''),
        ('''                    ui.button({
                        key: "pairing-retry",
                        text: I18n.T("retry"),
                        variant: "neutral",''', '''                    ui.button({
                        key: "pairing-retry",
                        text: I18n.T("retry"),
                        variant: "ghost",'''),
        ('''                        disabled: uiState.editing,
                        onPress: openEditor,
                    }),
                    ui.button({
                        key: "pairing-retry",''', '''                        disabled: uiState.editing || uiState.network === "changing",
                        onPress: openEditor,
                    }),
                    ui.button({
                        key: "pairing-retry",'''),
    )
    edit(
        f"{P}/view.js",
        ('                ctrl.closeIfOpen();\n                ctrl.dispatch({ type: "dialog.opened" });', "                ctrl.closeIfOpen();\n                ctrl.open();"),
        ('''        rows.push(
            ui.settingsRow(
                {
                    id: "settings-keep-screen-active",''', '''        const network = ctrl.networkOn();
        rows.push(
            ui.settingsRow(
                {
                    id: "settings-this-network",
                    title: I18n.T("network.title"),
                    description: I18n.T("network.description"),
                },
                ui.switch({
                    key: "this-network-switch",
                    label: I18n.T("network.title"),
                    checked: network === true,
                    disabled: network == null || ctrl.ui.network === "changing",
                    onChange: (event) => ctrl.setNetwork(event.checked === true),
                })
            )
        );
        rows.push(
            ui.settingsRow(
                {
                    id: "settings-keep-screen-active",'''),
    )


def inside_only():
    """Without a relay. Asked to pair while this network is off, the window offers to turn that on, where it would have turned on the way from outside."""
    cut(f"{P}/view.js", """        rows.push(
            ui.settingsRow(
                {
                    id: "settings-remote-access",""", "        const network = ctrl.networkOn();\n")
    edit(
        f"{P}/view.js",
        ("    if (view.remoteError) {\n", '    if (ctrl.ui.network === "failed") {\n'),
        ('I18n.T("remote.error")', 'I18n.T("network.error")'),
    )
    cut(f"{P}/init.js", """            {
                id: "settings-remote-access",""", """            {
                id: "settings-this-network",""")
    edit(f"{P}/init.js", ('keywords: "pair device qr phone remote"', 'keywords: "pair device qr phone"'))
    edit(f"{P}/machine.js", ('        return toDialog(s, change(s, out, true, false), { status: "turning-on" });\n', '        return toDialog(s, out, { status: "failed", tunnelFailed: false });\n'))
    edit(
        f"{P}/dialog.js",
        ("const ALERT_CENTER = Object.freeze({", """// What pairing takes when this network is off. Nothing has gone wrong.
const NEEDS_NETWORK = Object.freeze({
    size: 13,
    weight: "regular",
    lineHeight: 20,
    color: "text-muted",
    wrap: true,
    textAlign: "center",
});

const ALERT_CENTER = Object.freeze({"""),
        ('ui.text(I18n.T(uiState.network === "failed" ? "network.error" : "setup.error"), ALERT_CENTER),', """uiState.network === "failed"
                    ? ui.text(I18n.T("network.error"), ALERT_CENTER)
                    : ui.text(I18n.T("network.description"), NEEDS_NETWORK),"""),
    )
    # Trying again would ask for the way from outside.
    cut(f"{P}/dialog.js", """                    ui.button({
                        key: "pairing-retry",""", """                ]),
            ])
        );
        if (uiState.editing)""")


def found():
    """In the settings' search."""
    edit(f"{P}/init.js", ('''            {
                id: "settings-keep-screen-active",''', '''            {
                id: "settings-this-network",
                title: I18n.T("network.title"),
                description: I18n.T("network.description"),
                keywords: "wifi local lan hostname phone",
            },
            {
                id: "settings-keep-screen-active",'''))


def words():
    path = lib.ROOT / P / "locales/en.json"
    lib.write(path, json.dumps({**json.loads(lib.read(path)), **json.loads(lib.read(WORDS))}, ensure_ascii=False, indent=2) + "\n")


def run():
    code()
    engine_side()
    window_side()
    found()
    if not json.loads(lib.read(HERE / "addresses.json"))["relay"]:
        inside_only()
    words()
