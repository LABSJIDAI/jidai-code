//! What the gecko behind the window (`features/gecko`) hears about the app, and the app's doors to it.
use jidai_gecko::field::{DAY, NIGHT, Theme};
use jidai_gecko::{Gecko, GeckoHost, Scene, Temper};
use opencode_feature_settings::types;
use opencode_kernel::{Feature, KernelBuilder, Slot};
use rune::{Color, El};

use crate::palette::Pal;
use crate::{App, Route};

pub use jidai_gecko::gpu;

pub(crate) static GECKO: Slot<Gecko> = Slot::new();

fn srgb(c: Color) -> [f32; 3] {
    [c.r, c.g, c.b].map(rune::color::srgb_encode)
}

fn mix(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * t)
}

/// Ours by day and night; in another theme it wears that theme's accent and warning.
fn theme(p: &Pal) -> Theme {
    if p.theme == 0 {
        return if p.dark { NIGHT } else { DAY };
    }
    let (ground, text, accent, spot) = (srgb(p.bg_base), srgb(p.text), srgb(p.accent), srgb(p.warning));
    Theme {
        rest: mix(ground, text, 0.16),
        lo: mix(accent, ground, 0.45),
        mid: accent,
        hi: mix(accent, text, 0.6),
        spot,
        print: mix(accent, ground, 0.2),
        bug: spot,
        tongue: mix(spot, text, 0.4),
        soft: if p.dark { NIGHT.soft } else { DAY.soft },
    }
}

impl App {
    /// The conversation in view.
    fn in_view(&self) -> Option<&str> {
        match rune::Tracked::untracked(&self.route) {
            Route::Session { id, .. } => Some(id),
            _ => None,
        }
    }
}

impl GeckoHost for App {
    fn gecko(&self) -> &Gecko {
        // Untracked: its frames step and draw without the view running.
        self.kernel.slots.untracked(&GECKO)
    }

    fn gecko_mut(&mut self) -> &mut Gecko {
        self.kernel.slots.get_mut(&GECKO)
    }

    fn scene(&self) -> Scene {
        let id = self.in_view();
        Scene {
            temper: match self.settings.gecko {
                types::Gecko::Lively => Temper::Lively,
                types::Gecko::Calm => Temper::Calm,
                types::Gecko::Off => Temper::Off,
            },
            running: id.is_some_and(|id| self.session_busy(id)),
            waiting: id.is_some_and(|id| !self.pending_for(id).is_empty()),
            still: crate::appearance::reduced_motion_global(),
            saving: jidai_gecko::saving(),
        }
    }
}

/// The field, to be laid under everything in the window.
pub(crate) fn under(s: &App, p: &Pal) -> El {
    jidai_gecko::slot(s.gecko(), theme(p))
}

/// Whether the next tick has anything to do for it.
pub(crate) fn due(s: &App) -> bool {
    s.kernel.slots.try_untracked(&GECKO).is_some_and(|g| g.due(s.scene()))
}

pub struct GeckoFeature;

impl Feature<App> for GeckoFeature {
    fn id(&self) -> &'static str {
        "feature.gecko"
    }

    fn register(&self, builder: &mut KernelBuilder<App>) {
        builder.register_slot(&GECKO);
        builder.schedule(crate::tick::stage::INGEST_LOCAL, "gecko.poll", |s, now, tx| jidai_gecko::poll(s, now, tx));
        builder.add_visibility("gecko.visibility", |s, shown, _| s.gecko_mut().show(shown));
    }
}
