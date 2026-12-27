"""The services of OpenCode's makers aren't in jidai-code: Go, Zen, Console, and the models they give away.

1. The engine is started without them (own/apps/desktop/src/jidai.rs), so nothing of theirs is asked or offered.
2. Should a server far away have them, their accounts and models are left at the door: every list passes one question, `theirs`.
3. What only they need goes: windows and notices (own/), two built-in plugins, and their texts (without.py).
"""
import re
import shutil

import lib
from lib import cut, edit

NAME = re.compile(r"(?<![A-Za-z])OpenCode ?")


def door():
    kit = "crates/opencode-kit/src/integration.rs"
    edit(
        kit,
        ("pub fn parse_integrations(v: &Value) -> Vec<Integration> {\n    list(v).iter().map(parse_integration).collect()\n}", """/// Whether an account, a provider or a model belongs to the services of OpenCode's makers, which jidai-code leaves out.
/// `id` is its own, `integration` that of the account it is had through.
pub fn theirs(id: &str, integration: Option<&str>) -> bool {
    let own = |id: &str| matches!(id, "opencode" | "opencode-go") || id.starts_with("console-");
    own(id) || integration.is_some_and(own)
}

pub fn parse_integrations(v: &Value) -> Vec<Integration> {
    list(v).iter().map(parse_integration).filter(|i| !theirs(&i.id, None)).collect()
}"""),
    )
    decode = "features/connect/src/catalog/decode.rs"
    edit(
        decode,
        ("""            integration: p["integrationID"].as_str().map(str::to_owned),
        })
        .collect()""", """            integration: p["integrationID"].as_str().map(str::to_owned),
        })
        .filter(|p| !opencode_kit::integration::theirs(&p.id, p.integration.as_deref()))
        .collect()"""),
        ("""        if let Some(id_s) = id.as_deref() {
            write_slim_provider_item""", """        if id.as_deref().is_some_and(|id| opencode_kit::integration::theirs(id, integration.as_deref())) {
            return Ok(());
        }
        if let Some(id_s) = id.as_deref() {
            write_slim_provider_item"""),
        ("            out.push(read_integration(sc, d)?);\n", """            let item = read_integration(sc, d)?;
            if !opencode_kit::integration::theirs(&item.id, None) {
                out.push(item);
            }
"""),
    )
    edit(
        "features/connect/src/list_intern.rs",
        ("        let Some(id) = p[\"id\"].as_str() else { continue };\n        write_slim_provider_item", "        let Some(id) = p[\"id\"].as_str().filter(|id| !opencode_kit::integration::theirs(id, p[\"integrationID\"].as_str())) else { continue };\n        write_slim_provider_item"),
    )
    edit(
        "crates/opencode-pickers/src/parse_stream.rs",
        ("            let Some(id) = p.id else { continue };\n            if let Some(name) = p.name", "            let Some(id) = p.id.filter(|id| !opencode_kit::integration::theirs(id, p.integration_id.as_deref())) else { continue };\n            if let Some(name) = p.name"),
        ("            let speed = entry.exp_speed.or(entry.top_speed).flatten();\n", """            if entry.provider_fallback.as_deref().or(entry.provider_id.as_deref()).is_some_and(|id| opencode_kit::integration::theirs(id, None)) {
                continue;
            }
            let speed = entry.exp_speed.or(entry.top_speed).flatten();
"""),
    )
    # Most wanted first: without those two.
    for file, vis in (
        ("crates/opencode-pickers/src/host/models.rs", "const"),
        ("features/settings/src/pages/models.rs", "pub(super) const"),
        ("features/connect/src/view.rs", "const"),
    ):
        edit(file, (f'{vis} POPULAR: [&str; 10] = ["opencode-go", "opencode", ', f"{vis} POPULAR: [&str; 8] = ["))


def windows():
    for old in ("view.rs", "scenes.rs"):
        (lib.ROOT / "apps/desktop/src/session/composer/go_limit" / old).unlink()
    edit(
        "apps/desktop/src/session/composer/pickers/mod.rs",
        ("        crate::connect::open_unpaid(self, tx);\n        true", "        self.open_connect(None, false, tx);\n        true"),
        ('opencode_i18n::t!("provider.connect.opencode.name")', '""'),
    )
    # A limit of theirs that a server far away reports reads like any other error, in the words it came with.
    cut(
        "crates/session-view/src/turn_errors.rs",
        "fn limit_for(e: &StepError, base: i64)",
        "\n}\n",
        "fn limit_for(_: &StepError, _: i64) -> Option<(Limit, Option<i64>)> {\n    None",
    )
    cut("crates/session-view/src/turn_errors.rs", "fn go_access_meta(e: &StepError)", "\n}\n", "fn go_access_meta(_: &StepError) -> Option<GoAccessMeta> {\n    None")
    # The release's own samples of those notices.
    cut("apps/desktop/src/stories/timeline/turn_errors.rs", '            7 => crate::go_limit::go_access_error("ended"', "            _ => json!(")
    edit(
        "apps/desktop/src/dialogs/connect/mod.rs",
        ('"command.provider.connect.description"', '"rune.connect.description"'),
    )
    # The page about allowances, and servers inside Windows, which this app isn't built for.
    for plugin in ("usage", "wsl"):
        shutil.rmtree(lib.ROOT / "plugins" / plugin)


def literals():
    """Names and addresses of theirs in the code that is left without callers."""
    for file in (
        "crates/opencode-kit/src/model/go_refusal.rs", "crates/opencode-kit/src/model/console_extensions.rs", "crates/opencode-ui/src/go_meter.rs",
        "features/connect/src/steps/mod.rs", "apps/desktop/src/dialogs/connect/scenes.rs", "apps/desktop/src/shell/view/composer.rs",
    ):
        path = lib.ROOT / file
        text = lib.read(path)
        lines = [l if l.lstrip().startswith("//") else re.sub(r'"(?:[^"\\]|\\.)*"', lambda m: NAME.sub("", re.sub(r"https://opencode\.ai[^\"\s{]*", "", m[0])), l) for l in text.split("\n")]
        lib.write(path, "\n".join(lines))


def on_the_side():
    """The release asks Google for the little picture of every site an answer names. So Google would read along whom an answer is about."""
    edit(
        "crates/session-view/src/images/markdown.rs",
        ("""        let host = favicon_host(url)?;
        let url = format!("https://www.google.com/s2/favicons?domain={}&sz=32", percent_encode(&host));
        let image = self.get(SourceRef::Web(&url), FAVICON_MAX_PT)?;
        (image.is_ready() && image.error().is_none() && image.size().is_some_and(|[w, _]| w > 0)).then(|| image.pixels().clone())
""", """        let _ = percent_encode(&favicon_host(url)?);
        None
"""),
    )


def run():
    door()
    windows()
    literals()
    on_the_side()
