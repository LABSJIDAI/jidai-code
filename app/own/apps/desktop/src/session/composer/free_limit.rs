//! The release says here that its makers' free models are used up. There are none in jidai-code, so nothing is ever shown.
use opencode_kernel::{Feature, KernelBuilder};
use opencode_kit::servers::ServerKey;
use opencode_ui::palette::Pal;
use rune::El;
use serde_json::Value;

use crate::App;

/// The page in a browser asks whether this has to be drawn anew.
#[cfg(target_arch = "wasm32")]
pub(crate) struct FreeLimit;
#[cfg(target_arch = "wasm32")]
impl FreeLimit {
    pub(crate) fn any(&self) -> bool {
        false
    }
}
#[cfg(target_arch = "wasm32")]
pub(crate) static FREE_LIMIT: opencode_kernel::Slot<FreeLimit> = opencode_kernel::Slot::new();

pub(crate) fn on_step_failed(_: &mut App, _: &Value) -> bool {
    false
}

pub(crate) fn on_send(_: &mut App) {}

pub(crate) fn forget_server(_: &mut App, _: &ServerKey) {}

pub(crate) fn shown(_: &App) -> bool {
    false
}

pub(crate) fn panel(_: &Pal) -> El {
    rune::el()
}

pub(crate) fn panel_ready(p: &Pal) -> El {
    panel(p)
}

pub struct FreeLimitFeature;

impl Feature<App> for FreeLimitFeature {
    fn id(&self) -> &'static str {
        "feature.free_limit"
    }

    fn register(&self, _: &mut KernelBuilder<App>) {}
}
