"""What stands beside the conversation. What it must do, the map and the notebook are read next to it and begin narrow; files, a
review, a page or a terminal are worked in and begin as wide as they were."""
from lib import edit


def run():
    edit(
        "features/panels/src/width.rs",
        ("const ROW_INSET: f32 = 8.0;", "const ROW_INSET: f32 = 0.0;\n/// How wide what is read beside a conversation begins, and what the conversation keeps at least.\nconst ASIDE_W: f32 = 440.0;\nconst BESIDE_MIN_W: f32 = 520.0;"),
        ("    let (width, resized) = stored_session_width(host);\n    clamp_session_width(width, avail, side_wide(host), resized)", """    let (width, resized) = stored_session_width(host);
    if !resized && avail >= ASIDE_W + BESIDE_MIN_W && is_aside(host) {
        return avail - ASIDE_W;
    }
    clamp_session_width(width, avail, side_wide(host), resized)"""),
        ("/// The chat panel's width beside an open side region (`resizedWidth`).", """/// Whether the side shows something to read beside the conversation.
fn is_aside(host: &dyn PanelsHost) -> bool {
    let shown = || {
        let id = host.panel_session_id()?;
        let tabs = &host.side().sessions.get(id)?.tab_state.tabs;
        session_pane_tab(tabs, SessionPane::Side)
    };
    shown().is_some_and(|key| ["jidai-code:", "context:", "details:"].iter().any(|ours| key.starts_with(ours)))
}

/// The chat panel's width beside an open side region (`resizedWidth`)."""),
    )
    # On the strip's middle, as far from the edge as the footprint is.
    edit("features/panels/src/view/mod.rs", (".pin(None, Some(host.panel_chrome().top + 10.0), Some(20.0 + side_offset), None)", ".pin(None, Some(host.panel_chrome().top + 12.0), Some(14.0 + side_offset), None)"))
