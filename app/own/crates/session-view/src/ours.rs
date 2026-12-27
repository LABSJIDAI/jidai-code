//! How a conversation reads here: the person's words, what stands at the head of a step's line, and what our own tools say
//! in place of their names.
use std::borrow::Cow;

use opencode_i18n::{plural, t};
use opencode_kit::model::{ToolStatus, ToolSummary};
use rune::{Color, El, Icon, TextStyle, el, icon};
use rune_theme_opencode::icons as ic;
use rune_theme_opencode::mark;
use serde_json::Value;

use crate::activity::label::{Activity, Car, Clause};
use crate::activity::rules::{self, Layout};
use crate::palette::Pal;
use crate::turns::Step;

/// As much as is said in one go. Longer, it's something pasted, and reads in the size of a reply.
const SAID: usize = 240;
const LOUD: TextStyle = TextStyle::new(20.0, 600.0).lh(27.0).tracking(-0.24);

/// Whether it was said in a sentence or two.
pub fn is_said(text: &str) -> bool {
    text.len() <= SAID * 2 && text.chars().count() <= SAID && text.lines().count() <= 4
}

/// The person's words: what they said in a sentence or two leads its part of the conversation.
pub fn said(text: &str, dark: bool) -> TextStyle {
    if is_said(text) { LOUD } else { crate::style::bubble_font(dark) }
}

/// What a tool is called without the server it comes from.
fn bare(name: &str) -> &str {
    name.strip_prefix("mcp__").and_then(|n| n.split_once("__")).map_or(name, |(_, n)| n)
}

fn sign(name: &str) -> &'static Icon {
    match bare(name) {
        "read" | "list" | "view" => &ic::GLASSES,
        "edit" | "write" | "patch" | "apply_patch" | "multiedit" => &ic::PENCIL_LINE,
        "shell" | "bash" | "console" | "command" => &ic::CONSOLE,
        "grep" | "glob" | "search" | "codesearch" | "find" => &ic::MAGNIFYING_GLASS,
        "webfetch" | "websearch" | "fetch" | "browser" => &ic::GLOBE,
        "task" | "agent" | "subagent" | "spawn" => &ic::BRANCH_OUT,
        "todowrite" | "todo" | "todoread" => &ic::CHECKLIST,
        "skill" => &ic::GRADUATION_CAP,
        "question" | "ask" => &ic::BUBBLE_5,
        "execute" | "code" => &ic::CODE,
        "remember" => &ic::COMMENT,
        "promise" => &ic::CHECKLIST,
        "try" => &ic::FLASK,
        "atlas" => &ic::FILE_TREE,
        _ => &ic::MCP,
    }
}

const SIGN: f32 = 15.0;
/// What a sign takes at the head of a line, with the room after it.
pub const LEAD: f32 = SIGN + 8.0;

fn place(child: El) -> El {
    el().key("sign").size(SIGN, 16.0).center().a11y_hidden().child(child)
}

/// At the head of a step's line: what kind of step, or the footprint while it's under way.
pub fn lead(p: &Pal, name: &str, busy: bool, failed: bool) -> El {
    match (busy, failed) {
        (true, _) => under_way(p),
        // It didn't go as meant, and the line itself says how.
        (_, true) => place(icon(sign(name), SIGN).color(p.warning)),
        _ => place(icon(sign(name), SIGN).color(p.icon_muted)),
    }
}

pub fn under_way(p: &Pal) -> El {
    place(mark::Loader::new().size(SIGN).color(p.accent).build(&crate::palette::kit(p)))
}

/// Several steps under one line, and thoughts.
pub fn lead_steps(p: &Pal) -> El {
    place(icon(&ic::BULLET_LIST, SIGN).color(p.icon_muted))
}

pub fn lead_thought(p: &Pal, ink: Color, busy: bool) -> El {
    if busy { under_way(p) } else { place(icon(&ic::BRAIN, SIGN).color(ink)) }
}

/// Whether a call didn't do what it was for: it ended in an error, or its command did. One that somebody stopped is no failure.
pub fn missed(status: &ToolStatus, sum: &ToolSummary) -> bool {
    !rules::stopped_summary(status, sum)
        && !sum.interrupted
        && (*status == ToolStatus::Error || sum.timeout || sum.exit().is_some_and(|code| code != 0))
}

/// The calls of a group that its own line tells about, and how many of them went wrong. A script says so itself.
fn misses(steps: &[Step]) -> (usize, usize) {
    let calls = steps.iter().filter_map(|step| step.tool_ref()).filter(|t| {
        let rule = rules::rule_summary(t.name, t.summary());
        rule.layout != Layout::Event && rule.name != "execute"
    });
    calls.fold((0, 0), |(all, bad), t| (all + 1, bad + usize::from(missed(t.status, t.summary()))))
}

/// What a closed group says of the steps in it that carry a mark of their own once it is open.
pub fn mark(steps: &[Step]) -> Option<String> {
    match misses(steps) {
        (_, 0) => None,
        (1, _) => Some(t!("ui.timeline.event.allFailed").to_owned()),
        (_, bad) => Some(t!("ui.timeline.event.failed", count = bad)),
    }
}

/// A group in which nothing has worked so far: there is nothing it could say it did.
pub fn only_tried(steps: &[Step]) -> Option<Activity> {
    let (_, bad) = misses(steps);
    if bad == 0 {
        return None;
    }
    let (verb, main) = (t!("rune.activity.tried").to_owned(), plural!("rune.activity.steps", bad));
    let clauses = vec![Clause { id: "step".to_owned(), count: Some(bad), text: main.clone() }];
    Some(Activity {
        verb: verb.clone(),
        chips: Vec::new(),
        main,
        main_clauses: clauses.clone(),
        others: Vec::new(),
        other_clauses: Vec::new(),
        other_chips: Vec::new(),
        other_chips_verb: None,
        cars: vec![Car { id: "tried".to_owned(), verb, chips: Vec::new(), clauses }],
    })
}

/// What a yes for always would cover, in words: `saves` are the patterns the engine would keep.
pub fn always(action: &str, saves: &[String]) -> String {
    let begins: Vec<&str> = saves.iter().filter_map(|one| one.strip_suffix(" *")).collect();
    let named = |names: &[&str]| {
        let mut said = names.iter().take(3).copied().collect::<Vec<_>>().join(", ");
        if names.len() > 3 || said.chars().count() > 64 {
            said = said.chars().take(64).collect::<String>() + "…";
        }
        said
    };
    if !begins.is_empty() && begins.len() == saves.len() {
        return t!("rune.permission.alwaysBegins", what = named(&begins));
    }
    if saves.iter().any(|one| one == "*") {
        return t!("rune.permission.alwaysAll", what = action);
    }
    t!("rune.permission.alwaysNamed", what = named(&saves.iter().map(String::as_str).collect::<Vec<_>>()))
}

/// The name a tool goes by where several are listed: "Used the notebook".
pub fn tool_name(name: &str) -> &str {
    match bare(name) {
        "remember" => t!("rune.step.notebook"),
        "promise" | "try" => t!("rune.step.promises"),
        "atlas" => t!("rune.step.map"),
        other => other,
    }
}

/// What one of our tools did, in the words of someone who works beside you. None for a tool that isn't ours.
pub fn plain(name: &str, input: &Value) -> Option<(Cow<'static, str>, Option<String>)> {
    let get = |key: &str| input.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned);
    let said = |title: &'static str, sub: Option<String>| Some((Cow::Borrowed(title), sub));
    match bare(name) {
        "remember" => {
            let (title, summary) = (get("title"), get("summary"));
            match get("kind").as_deref() {
                Some("overview") => said(t!("rune.step.overview"), None),
                Some("person") => said(t!("rune.step.person"), summary),
                _ => said(t!("rune.step.noted"), title.or(summary)),
            }
        }
        "promise" => said(t!("rune.step.agreed"), get("title")),
        "try" => said(t!("rune.step.tried"), None),
        "atlas" => {
            let target = get("target");
            match get("view").as_deref() {
                Some("impact") => said(t!("rune.step.impact"), target),
                Some("route") => said(t!("rune.step.route"), target.map(|a| get("to").map_or_else(|| a.clone(), |b| format!("{a} → {b}")))),
                Some("note") => said(t!("rune.step.reread"), target),
                Some("part" | "file") => said(t!("rune.step.looked"), target),
                _ => said(t!("rune.step.whole"), None),
            }
        }
        _ => None,
    }
}
