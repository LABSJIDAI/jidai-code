//! The field of dots behind the window, and the gecko that lives in it.
//!
//! It draws into one slot under everything else (`gpu.rs`). Its frames step in [`poll`] without the view running, and it
//! asks for frames only while something moves: a sleeper, an unseen window and a person who reduced motion cost nothing.
pub mod field;
pub mod gecko;
pub mod gpu;
pub mod life;
pub mod math;
pub mod words;

use std::cell::{Cell, RefCell};

use rune::{El, Transition, Tx, el};

use field::{Field, Theme};
use life::{Life, Mode};
use math::{Pt, Rect, pt};

/// How much of it there is.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Temper {
    #[default]
    Lively,
    /// Moves only for work, a question, something that broke, and the end.
    Calm,
    /// The dots, and nobody in them.
    Off,
}

/// What is going on, as far as it cares.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Scene {
    pub temper: Temper,
    /// The conversation in view is being worked on.
    pub running: bool,
    /// A question or a permission waits for the person.
    pub waiting: bool,
    /// The person reduced motion.
    pub still: bool,
    /// The computer saves its battery.
    pub saving: bool,
}

pub trait GeckoHost: opencode_kernel::AppEnv {
    fn gecko(&self) -> &Gecko;
    fn gecko_mut(&mut self) -> &mut Gecko;
    fn scene(&self) -> Scene;
}

/// Where things stood when the last frame was drawn. Noted there, because only a frame or a view build can look a place up.
#[derive(Default)]
struct Seen {
    at: Option<[f32; 4]>,
    /// Lines of words, and the blocks they stand in.
    lines: Vec<[f32; 4]>,
    words: Vec<[f32; 4]>,
    walls: Vec<[f32; 4]>,
    /// The line that is being worked on, and what waits for an answer.
    line: Option<[f32; 4]>,
    ask: Option<[f32; 4]>,
    pointer: Option<[f32; 2]>,
}

pub struct Gecko {
    field: Field,
    life: Life,
    seen: RefCell<Seen>,
    theme: Cell<Theme>,
    was: Scene,
    last: f64,
    /// When the person last did something.
    active: f64,
    /// Since when it has been lying there.
    lying: Option<f64>,
    asleep: bool,
    hidden: bool,
    nudged: Cell<bool>,
    press: Cell<Option<[f32; 2]>>,
    target: Option<Rect>,
    broken: Cell<Option<[f32; 4]>>,
}

impl Default for Gecko {
    fn default() -> Gecko {
        Gecko {
            field: Field::new(7),
            life: Life::default(),
            seen: RefCell::default(),
            theme: Cell::new(field::NIGHT),
            was: Scene::default(),
            last: 0.0,
            active: 0.0,
            lying: None,
            asleep: false,
            hidden: false,
            nudged: Cell::new(true),
            press: Cell::new(None),
            target: None,
            broken: Cell::new(None),
        }
    }
}

/// How long it wanders with nobody there, and how long a sleeper's breath is drawn.
const PATIENCE: f64 = 60.0;
const BREATH: f64 = 3.0;

thread_local! {
    static MOVING: Cell<bool> = const { Cell::new(true) };
}

/// Whether the window has to go on drawing frames for it.
pub fn moving() -> bool {
    MOVING.with(Cell::get)
}

/// The slot, to be the first child of the window's root.
pub fn slot(g: &Gecko, theme: Theme) -> El {
    if g.theme.get() != theme {
        g.theme.set(theme);
        g.nudge();
    }
    el().key("field").transition(Transition::none()).pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0)).effect(gpu::MARK).a11y_hidden()
}

impl Gecko {
    /// The person did something: it wakes, or stays up.
    pub fn nudge(&self) {
        self.nudged.set(true);
    }

    /// A press anywhere, in window points. Whether it was on empty ground is known afterwards ([`Self::ground`]).
    pub fn pressed(&self, at: [f32; 2]) {
        self.press.set(Some(at));
        self.nudge();
    }

    /// The last press was on nothing. Where there are no words either, a bug drops.
    pub fn ground(&mut self) {
        let Some([x, y]) = self.press.take() else { return };
        let at = self.seen.get_mut().at.unwrap_or_default();
        let (x, y) = (x - at[0], y - at[1]);
        if self.was.temper != Temper::Off && !self.was.still && self.field.bugs.len() < 4 && self.field.free_at(x, y) > 0.9 {
            self.field.bug(pt(x, y));
        }
    }

    /// Something doesn't do any more what was agreed; `None` when it does again.
    pub fn broke(&self, at: Option<[f32; 4]>) {
        if self.broken.replace(at).is_some() != at.is_some() {
            self.nudge();
        }
    }

    pub fn show(&mut self, shown: bool) {
        self.hidden = !shown;
        self.nudge();
    }

    /// Whether the next tick has anything to do for it.
    pub fn due(&self, scene: Scene) -> bool {
        !self.asleep || self.nudged.get() || (scene.running, scene.waiting, scene.temper, scene.still) != (self.was.running, self.was.waiting, self.was.temper, self.was.still)
    }

    /// Notes where things are; `find` answers by an element's key.
    fn look(&self, pointer: Option<[f32; 2]>, letters: impl Iterator<Item = [f32; 4]>, find: impl Fn(&str) -> Option<[f32; 4]>) {
        let seen = &mut *self.seen.borrow_mut();
        if !self.asleep {
            words::join(letters, &mut seen.lines);
        }
        if seen.pointer != pointer {
            seen.pointer = pointer;
            self.nudge();
        }
        seen.at = find("field");
        seen.walls.clear();
        seen.words.clear();
        let some = |r: &[f32; 4]| r[2] > 1.0 && r[3] > 1.0;
        let composer = find("composer").or_else(|| find("draft-composer")).filter(some);
        let side = find("side-panel").filter(some);
        seen.walls.extend(composer);
        seen.walls.extend(side);
        seen.words.extend(composer);
        seen.words.extend(side);
        // The column a conversation is read in: as wide as the composer, down to it.
        if let (Some(c), Some(t)) = (composer, find("timeline")) {
            seen.words.push([c[0], t[1], c[2], (c[1] - t[1]).min(t[3]).max(0.0)]);
        }
        for key in ["session-header", "strip-corner", "titlebar", "home-grid", "draft-content", "settings-page"] {
            seen.words.extend(find(key).filter(some));
        }
        // A summary of work that broke something agreed says so under this name (`gui/ending.js`).
        let broke = find("not-as-agreed").filter(some);
        seen.line = find("working").filter(some);
        seen.ask = find("question").or_else(|| find("permission-prompt")).filter(some);
        self.broke(broke);
    }
}

fn local(r: [f32; 4], o: [f32; 4]) -> Rect {
    Rect { x: r[0] - o[0], y: r[1] - o[1], w: r[2], h: r[3] }
}

/// What it should be doing now.
fn wish(g: &mut Gecko, scene: Scene, at: [f32; 4], away: f64) -> Option<Mode> {
    let seen = g.seen.get_mut();
    let home = pt(g.field.w * 0.88, g.field.h * 0.90);
    if let Some(r) = g.broken.get() {
        return Some(Mode::Alarm(local(r, at)));
    }
    let to = if scene.waiting { seen.ask.or(seen.walls.first().copied()) } else if scene.running { seen.line } else { None };
    if let Some(r) = to.map(|r| local(r, at)) {
        // The line moves with every word that arrives. It follows when it has moved by about a row or two.
        let near = g.target.is_some_and(|t| (t.x - r.x).abs() < 60.0 && (t.y - r.y).abs() < 44.0);
        if !near {
            g.target = Some(r);
        }
        return g.target.map(Mode::Work);
    }
    if scene.running || scene.waiting {
        return None;
    }
    g.target = None;
    let ended = (g.was.running || g.was.waiting) && matches!(g.life.mode, Mode::Work(_));
    if ended {
        return Some(Mode::Done);
    }
    if matches!(g.life.mode, Mode::Done) {
        return None;
    }
    let tired = away > PATIENCE || scene.saving || scene.temper == Temper::Calm;
    Some(if tired { Mode::Sleep(home) } else { Mode::Roam })
}

/// One tick. Never asks for the view.
pub fn poll(s: &mut dyn GeckoHost, now: f64, _tx: &mut Tx) -> bool {
    let scene = s.scene();
    let g = s.gecko_mut();
    let rest = |on: bool| MOVING.with(|m| m.set(!on));
    if g.nudged.replace(false) {
        (g.active, g.asleep) = (now, false);
        g.lying = None;
    }
    if (scene.running, scene.waiting) != (g.was.running, g.was.waiting) || scene.temper != g.was.temper {
        g.asleep = false;
        g.lying = None;
    }
    if g.hidden || g.asleep {
        rest(true);
        return false;
    }
    let Some(at) = g.seen.get_mut().at else {
        rest(false);
        return false;
    };
    let theme = g.theme.get();
    if g.field.theme != theme {
        g.field.theme = theme;
    }
    let shown = scene.temper != Temper::Off;
    g.field.empty = !shown;
    g.field.resize(at[2], at[3]);
    let seen = g.seen.get_mut();
    let here = |all: &[[f32; 4]]| all.iter().map(|r| local(*r, at)).collect::<Vec<Rect>>();
    g.field.set_clear(&here(&seen.lines), &here(&seen.words));
    g.field.solid = seen.walls.iter().map(|r| local(*r, at)).collect();
    g.field.mouse = seen.pointer.map(|p| pt(p[0] - at[0], p[1] - at[1]));

    let dt = if g.last == 0.0 { 1.0 / 60.0 } else { (now - g.last).clamp(0.0, 1.0 / 20.0) as f32 };
    if scene.still || !shown {
        // Nobody walks: it lies in its corner, or isn't there, and the field is drawn once.
        if shown {
            g.life.settle(&mut g.field);
        }
        for _ in 0..90 {
            g.field.step(1.0 / 30.0);
        }
        g.field.draw();
        (g.last, g.was, g.asleep) = (now, scene, true);
        rest(true);
        return false;
    }
    if let Some(mode) = wish(g, scene, at, now - g.active) {
        g.life.set(&mut g.field, mode);
    }
    g.was = scene;
    if dt > 0.0 {
        g.last = now;
        g.life.tick(&mut g.field, dt);
        g.field.step(dt);
        g.field.draw();
    }
    // Curled up and everything faded: a few breaths more, then no frames until something happens.
    g.lying = if g.field.quiet() { Some(g.lying.unwrap_or(now)) } else { None };
    g.asleep = g.lying.is_some_and(|since| now - since > BREATH);
    rest(g.asleep);
    false
}

pub(crate) fn corner(f: &Field) -> Pt {
    pt(f.w * 0.88, f.h * 0.90)
}

#[cfg(test)]
mod tests;

/// Whether the person has the battery saved. Asked at most once a minute.
#[cfg(target_os = "macos")]
pub fn saving() -> bool {
    use std::cell::Cell;
    use std::time::{Duration, Instant};
    thread_local! { static KNOWN: Cell<Option<(Instant, bool)>> = const { Cell::new(None) }; }
    if let Some((at, on)) = KNOWN.get().filter(|(at, _)| at.elapsed() < Duration::from_secs(60)) {
        let _ = at;
        return on;
    }
    let on = rune_objc::foundation::NSProcessInfo::process_info().is_low_power_mode_enabled();
    KNOWN.set(Some((Instant::now(), on)));
    on
}

/// A page is mostly a phone's, which lives on its battery and can't be asked: there it lies in its corner until Jidai works.
#[cfg(not(target_os = "macos"))]
pub fn saving() -> bool {
    cfg!(target_arch = "wasm32")
}
