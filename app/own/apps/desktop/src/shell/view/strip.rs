//! The strip across the window's top: the footprint, which opens the list, and a dot for each session at work or waiting
//! elsewhere. What the shown session needs is on the page itself, so it has no dot.
use std::rc::Rc;

use opencode_i18n::t;
use opencode_ui::focus::FocusExt as _;
use opencode_ui::list_sheet as sheet;
use opencode_ui::popup::{Item, Menu, MenuButton as _};
use rune::{El, TextStyle, Tx, el, icon, row, text};
use rune_theme_opencode::icons as ic;
use rune_theme_opencode::mark;
use rustc_hash::FxHashMap;

use crate::palette::Pal;
use crate::session_menu::SessionMenuHost as _;
use crate::shell::navigation::{self, view_model::{NavSession, Status}};
use crate::{App, Route};

pub(crate) const H: f32 = sheet::STRIP_H;
/// As many dots as are told apart at a glance. The rest is a number, and the list has them all.
const MOST: usize = 8;
/// The same in a narrow window, where the name needs the room.
const MOST_NARROW: usize = 3;
const NAME: TextStyle = TextStyle::new(14.0, 600.0).lh(18.0).tracking(-0.1);
const REST: TextStyle = TextStyle::new(12.0, 500.0).lh(16.0).features("\"tnum\"");

/// How a session outside the page stands, the most urgent first.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
enum Stands {
    Waits,
    Failed,
    Runs,
}

impl Stands {
    fn of(status: Status) -> Option<Stands> {
        match status {
            Status::Approval | Status::Question => Some(Stands::Waits),
            Status::Failed => Some(Stands::Failed),
            Status::Working => Some(Stands::Runs),
            Status::Unread | Status::Idle => None,
        }
    }

    fn says(self) -> &'static str {
        match self {
            Stands::Waits => t!("rune.strip.waits"),
            Stands::Failed => t!("rune.strip.failed"),
            Stands::Runs => t!("rune.strip.runs"),
        }
    }
}

/// Every conversation that runs, waits or has failed, but the one shown: a subagent's need is its conversation's.
fn elsewhere(s: &App) -> Vec<(Stands, Rc<NavSession>)> {
    let (input, _) = navigation::cached_view(s);
    let by_id: FxHashMap<&str, &Rc<NavSession>> = input.sessions.iter().map(|n| (n.id.as_str(), n)).collect();
    let shown = match &*s.route {
        Route::Session { id, .. } if !s.settings_open() => Some(s.root_of(id)),
        _ => None,
    };
    let mut found: FxHashMap<&str, Stands> = FxHashMap::default();
    for n in input.sessions.iter().filter(|n| !n.archived && !n.hidden) {
        let Some(stands) = Stands::of(n.status) else { continue };
        let mut root = n;
        // As deep as conversations go, and no further than a circle would take it.
        for _ in 0..16 {
            match root.parent_id.as_deref().and_then(|id| by_id.get(id)) {
                Some(up) => root = up,
                None => break,
            }
        }
        if Some(root.id.as_str()) != shown {
            found.entry(root.id.as_str()).and_modify(|old| *old = stands.min(*old)).or_insert(stands);
        }
    }
    let mut out: Vec<_> = found.into_iter().map(|(id, stands)| (stands, Rc::clone(by_id[id]))).collect();
    // What needs the person first; beyond that in an order that nothing they do changes.
    out.sort_by(|a, b| (a.0 == Stands::Runs, &*a.1.uid).cmp(&(b.0 == Stands::Runs, &*b.1.uid)));
    out
}

fn dot(p: &Pal, stands: Stands) -> El {
    match stands {
        Stands::Runs => mark::breath(8.0, p.accent),
        // A ring round it, so that it isn't only the colour that tells.
        Stands::Waits => row().size(14.0, 14.0).radius(7.0).border(1.5, p.warning).center().child(el().size(7.0, 7.0).radius(3.5).fill(p.warning)),
        Stands::Failed => el().size(9.0, 9.0).radius(4.5).border(2.0, p.warning),
    }
}

/// The dots, or nothing while nothing goes on elsewhere.
pub(crate) fn dots(s: &App, p: &Pal) -> Option<El> {
    let mut all = elsewhere(s);
    if s.narrow() {
        // The name needs the room: only what waits for the person is worth some of it.
        all.retain(|(stands, _)| *stands != Stands::Runs);
    }
    if all.is_empty() {
        return None;
    }
    let most = if s.narrow() { MOST_NARROW } else { MOST };
    let rest = all.len().saturating_sub(most);
    let dots = all.into_iter().take(most).map(|(stands, n)| {
        let says = format!("{} · {}", crate::tabs::tab_title(&n.title), stands.says());
        let (server, id) = (n.server.clone(), n.id.clone());
        row()
            .key(format!("strip-dot-{}", n.uid))
            .role("button")
            .label(says.clone())
            .help(says)
            .size(22.0, 28.0)
            .radius(9.0)
            .center()
            .hover(p.hover)
            .focus_inset(p)
            .on_press(move |s: &mut App, tx: &mut Tx| s.open_session(&server, &id, tx))
            .child(dot(p, stands))
    });
    Some(
        row()
            .key("strip-dots")
            .role("group")
            .label_static(t!("rune.strip.elsewhere"))
            .h(28.0)
            .center_y()
            .no_window_drag()
            .children(dots)
            .children((rest > 0).then(|| {
                row()
                    .key("strip-rest")
                    .role("button")
                    .label(t!("rune.strip.rest", count = rest))
                    .help(t!("rune.strip.rest", count = rest))
                    .h(28.0)
                    .px(5.0)
                    .radius(9.0)
                    .center()
                    .hover(p.hover)
                    .focus_inset(p)
                    .on_press(|s: &mut App, tx: &mut Tx| {
                        s.toggle_sidebar(tx);
                    })
                    .child(text(format!("+{rest}")).font(REST).color(p.muted))
            })),
    )
}

/// The dots at the strip's end on the pages whose own line says nothing: a new session, the projects, the settings.
pub(super) fn corner(s: &App, p: &Pal) -> Option<El> {
    if matches!(&*s.route, Route::Session { .. }) && !s.settings_open() {
        return None;
    }
    dots(s, p).map(|dots| row().key("strip-corner").pin(None, Some(0.0), Some(14.0), None).h(H).center_y().child(dots))
}

/// The footprint: opens the list and shuts it. A dot beside it says that something was finished and not looked at yet.
pub(crate) fn footprint(p: &Pal, unread: bool) -> El {
    let news = unread.then(|| {
        el().key("unread").absolute(23.0, 3.0).size(9.0, 9.0).radius(4.5).fill(p.bg_base).center()
            .child(el().size(5.0, 5.0).radius(2.5).fill(p.text))
    });
    el().key("sidebar-toggle")
        .role("button")
        .label(if unread { t!("rune.list.toggleUnread") } else { t!("rune.list.toggle") })
        .help(t!("rune.list.toggle"))
        .help_keys(crate::keymap::Bind::Sidebar.keycaps())
        .size(sheet::FOOTPRINT_BOX, sheet::FOOTPRINT_BOX)
        .radius(10.0)
        .focus_inset(p)
        .center()
        .hover(p.hover)
        .press(p.pressed)
        .no_window_drag()
        .on_press(|s: &mut App, tx: &mut Tx| {
            s.toggle_sidebar(tx);
        })
        .child(mark::footprint(sheet::FOOTPRINT, p.accent))
        .children(news)
}

/// In a narrow window what stands beside the conversation takes its place. This is where one chooses which.
pub(super) fn instead(s: &App, p: &Pal, id: &str) -> Option<El> {
    if !s.narrow() || opencode_feature_narrow::session::views(s).is_empty() {
        return None;
    }
    let id = id.to_owned();
    let away = crate::narrow::narrow_view(s) != crate::narrow::CONVERSATION;
    let button = row()
        .key("strip-instead")
        .role("button")
        .label_static(t!("rune.strip.instead"))
        .help(t!("rune.strip.instead"))
        .size(32.0, 28.0)
        .radius(9.0)
        .center()
        .hover(p.hover)
        .press(p.pressed)
        .focus_inset(p)
        .menu_button("strip-instead", move |s: &mut App, tx: &mut Tx| choose(s, &id, tx))
        .child(icon(&ic::LAYOUT_RIGHT, 16.0).color(if away { p.icon } else { p.icon_muted }));
    Some(if away { button.fill(p.pressed) } else { button })
}

fn choose(s: &mut App, id: &str, tx: &mut Tx) {
    use opencode_feature_narrow::session::{self, Kind};
    let shown = crate::narrow::narrow_view(s).to_owned();
    let talk = Item::new(crate::narrow::CONVERSATION, t!("rune.strip.conversation")).icon(&ic::BUBBLE_5).checked(shown == crate::narrow::CONVERSATION);
    let views = session::views(s);
    let menu = views.iter().fold(Menu::new(t!("rune.strip.instead")).item(talk).separator(), |menu, v| {
        menu.item(Item::new(v.id.clone(), v.title.clone()).icon(v.icon.clone()).checked(v.id == shown))
    });
    let id = id.to_owned();
    crate::popup::open(s, menu, "strip-instead", tx, move |s: &mut App, picked, tx| {
        let Some(view) = picked else { return };
        if views.iter().any(|v| v.id == view && v.kind == Kind::Drawer) {
            opencode_feature_narrow::more_drawer(s, crate::narrow::MoreEvent::Open, tx);
            opencode_feature_narrow::more_drawer(s, crate::narrow::MoreEvent::Drill { view: view.to_owned() }, tx);
        } else {
            session::enter(s, &id, view, tx);
        }
    });
}

/// The strip over a page that stands in the conversation's place: its name, and the way back.
pub(super) fn over_instead(s: &App, p: &Pal, id: &str) -> El {
    let shown = crate::narrow::narrow_view(s);
    let name = opencode_feature_narrow::session::views(s).into_iter().find(|v| v.id == shown).map(|v| v.title).unwrap_or_default();
    row()
        .key("strip-over")
        .w_full()
        .h(H)
        .pl(sheet::footprint_at().0 + sheet::FOOTPRINT_BOX + 8.0)
        .pr(12.0)
        .gap(6.0)
        .center_y()
        .window_drag_thresholded()
        .child(text(name).font(NAME).color(p.text).grow(1.0).min_w(0.0).truncate())
        .children(dots(s, p))
        .children(instead(s, p, id).map(El::no_window_drag))
}
