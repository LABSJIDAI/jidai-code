//! The mark, a gecko's footprint in dots; the word, whose hyphen is one of its toes; and what is told with a toe: waiting,
//! and whether a thing is as it was agreed.
use rune::{Color, Cycle, Direction, DotCycle, DotCycleDot, El, Icon, el, icon};
use rune_kit::Kit;

use crate::shapes::{FOOTPRINT, FOOTPRINT_SMALL, WORD, WORD_TOE};

/// Below this the footprint has two dots a toe instead of three.
const SMALL: f32 = 24.0;

pub fn footprint(size: f32, ink: Color) -> El {
    icon(if size < SMALL { &FOOTPRINT_SMALL } else { &FOOTPRINT }, size).color(ink).a11y_hidden()
}

/// The height of [`word`] when it is so wide.
pub fn word_height(width: f32) -> f32 {
    width * 204.0 / WORD.view
}

/// jidai-code, in letters drawn from one circle.
pub fn word(width: f32, ink: Color, toe: Color) -> El {
    let h = word_height(width);
    let lay = |i: &'static Icon, c: Color| icon(i, width).color(c).absolute(0.0, (h - width) / 2.0);
    el().role("img").label("jidai-code").size(width, h).dir(Direction::Ltr).unmirrored().child(lay(&WORD, ink)).child(lay(&WORD_TOE, toe))
}

/// How something stands. Always with words beside it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Toe {
    Kept,
    /// The last dot is out of line.
    Broken,
    /// The last dot is hollow.
    Untried,
}

pub fn toe(state: Toe, width: f32, ink: Color) -> El {
    let k = width / 98.0;
    let dot = |x: f32, y: f32, r: f32| el().absolute((x - r) * k, (y - r) * k).size(2.0 * r * k, 2.0 * r * k).radius(r * k);
    let last = match state {
        Toe::Kept => dot(54.0, 22.0, 15.0).fill(ink),
        Toe::Broken => dot(76.0, 27.0, 15.0).fill(ink),
        Toe::Untried => dot(54.0, 22.0, 15.0).border(3.4 * k, ink),
    };
    el().size(width, 44.0 * k).unmirrored().a11y_hidden().child(dot(6.0, 22.0, 5.0).fill(ink)).child(dot(25.0, 22.0, 9.0).fill(ink)).child(last)
}

// ---- waiting: the footprint, one toe after the other

const SWEEP: f32 = 1.5;
const DIM: f32 = 0.32;
static STOPS: [(f32, f32); 4] = [(0.0, DIM), (0.18, 1.0), (0.6, DIM), (1.0, DIM)];
/// Half the box the dots are placed in, and how far the palm is below its middle.
const HALF: f32 = 39.5;
const PALM: f32 = 9.7;

const fn dot(x: f32, y: f32, r: f32, at: Option<f32>) -> DotCycleDot {
    let cycle = match at {
        Some(at) => Some(Cycle { period: SWEEP, phase: at * 0.16 / SWEEP, stops: &STOPS, still: 1.0, fps: 24.0 }),
        None => None,
    };
    DotCycleDot { x: x - r + HALF - 1.0, y: y - r + HALF + PALM, size: 2.0 * r, radius: r, still: 1.0, cycle }
}

static TOES: [DotCycleDot; 11] = [
    dot(0.0, 0.0, 7.4, None),
    dot(-13.38, 1.41, 4.35, Some(0.0)),
    dot(-27.89, 5.57, 9.05, Some(0.0)),
    dot(-9.55, -10.24, 4.9, Some(1.0)),
    dot(-22.22, -21.26, 10.19, Some(1.0)),
    dot(2.0, -14.21, 5.25, Some(2.0)),
    dot(5.1, -31.81, 10.92, Some(2.0)),
    dot(12.3, -7.1, 5.1, Some(3.0)),
    dot(28.44, -13.62, 10.61, Some(3.0)),
    dot(12.29, 5.47, 4.35, Some(4.0)),
    dot(24.5, 14.34, 9.05, Some(4.0)),
];

static BREATHS: [(f32, f32); 3] = [(0.0, 1.0), (0.5, 0.35), (1.0, 1.0)];
static BREATH: [DotCycleDot; 1] = [DotCycleDot {
    x: 0.0,
    y: 0.0,
    size: 8.0,
    radius: 4.0,
    still: 1.0,
    cycle: Some(Cycle { period: 2.4, phase: 0.0, stops: &BREATHS, still: 1.0, fps: 12.0 }),
}];

/// One dot that breathes: something runs, elsewhere.
pub fn breath(size: f32, color: Color) -> El {
    el().size(size, size).a11y_hidden().dot_cycle(DotCycle { view: 8.0, color, fps: 12.0, dots: &BREATH, essential: false })
}

/// Something is under way. In the place of the kit's loaders, and asked for the same way.
#[derive(Default)]
pub struct Loader {
    size: Option<f32>,
    color: Option<Color>,
}

impl Loader {
    pub fn new() -> Loader {
        Loader::default()
    }

    pub fn size(mut self, size: f32) -> Loader {
        self.size = Some(size);
        self
    }

    pub fn color(mut self, color: Color) -> Loader {
        self.color = Some(color);
        self
    }

    pub fn build(self, k: &Kit) -> El {
        let size = self.size.unwrap_or(16.0);
        el().role("progressbar")
            .label(rune::labels::label(rune::Label::Loading))
            .size(size, size)
            .pixel_snap(false)
            .unmirrored()
            .dot_cycle(DotCycle { view: 2.0 * HALF, color: self.color.unwrap_or(k.c.icon_accent), fps: 24.0, dots: &TOES, essential: false })
    }
}
