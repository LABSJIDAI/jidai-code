//! The release says here that its makers' subscription is used up or has ended. It isn't sold in jidai-code, so nothing is ever shown.
use opencode_kernel::{Feature, KernelBuilder};
use opencode_kit::servers::ServerKey;
use opencode_ui::palette::Pal;
use rune::El;
use serde_json::Value;

use crate::App;

#[cfg(not(target_arch = "wasm32"))]
pub(crate) struct GoFailureInput;

/// What the page in a browser asks about it: it loads parts later, and looks whether this one has to be drawn anew.
#[cfg(target_arch = "wasm32")]
mod page {
    pub(crate) enum State {
        Hidden,
    }
    pub(crate) struct Tray {
        pub(crate) state: State,
    }
    pub(crate) static GO_LIMIT: opencode_kernel::Slot<Tray> = opencode_kernel::Slot::new();
    pub(crate) fn dismiss(_: &mut crate::App) {}
    pub(crate) struct GoFailureInput {
        pub(crate) server: opencode_kit::servers::ServerKey,
        pub(crate) session_id: String,
        pub(crate) assistant_id: String,
        pub(crate) created_ms: i64,
        pub(crate) ty: String,
    }
}
#[cfg(target_arch = "wasm32")]
pub(crate) use page::{GO_LIMIT, GoFailureInput, State, dismiss};

pub(crate) fn tray(_: &App, _: &Pal, _: &str) -> Option<El> {
    None
}

pub(crate) fn tray_ready(s: &App, p: &Pal, session: &str) -> Option<El> {
    tray(s, p, session)
}

pub(crate) fn show_failure_ready(_: &mut App, _: GoFailureInput) -> bool {
    false
}

pub(crate) fn on_event(_: &mut App, _: &str, _: &str, _: &Value, _: &[String], _: bool) -> bool {
    false
}

pub(crate) fn on_model_changed(_: &mut App, _: &str) -> bool {
    false
}

pub(crate) fn forget_server(_: &mut App, _: &ServerKey) {}

pub(crate) fn shown_for(_: &App, _: &str) -> bool {
    false
}

pub(crate) fn dock_stamp(_: &App) -> Option<(u64, i64, bool)> {
    None
}

pub struct GoLimitFeature;

impl Feature<App> for GoLimitFeature {
    fn id(&self) -> &'static str {
        "feature.go_limit"
    }

    fn register(&self, _: &mut KernelBuilder<App>) {}
}
