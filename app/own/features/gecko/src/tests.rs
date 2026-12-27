use super::*;
use field::{DAY, NIGHT};

fn run(f: &mut Field, l: &mut Life, secs: f32) {
    for _ in 0..(secs * 60.0) as usize {
        l.tick(f, 1.0 / 60.0);
        f.step(1.0 / 60.0);
    }
}

fn field(seed: u64, w: f32, h: f32) -> Field {
    let mut f = Field::new(seed);
    f.resize(w, h);
    f
}

#[test]
fn stays_in_the_window_and_catches_everything() {
    for seed in 0..40 {
        let (mut f, mut l) = (field(seed, 1200.0, 760.0), Life::default());
        f.solid = vec![Rect { x: 260.0, y: 120.0, w: 660.0, h: 370.0 }];
        f.set_clear(&[Rect { x: 260.0, y: 140.0, w: 600.0, h: 16.0 }], &f.solid.clone());
        run(&mut f, &mut l, 20.0);
        for n in 0..3 {
            f.bug(pt(60.0 + 500.0 * n as f32, 700.0 - 300.0 * n as f32));
        }
        run(&mut f, &mut l, 60.0);
        assert!(f.bugs.is_empty(), "seed {seed}: {} left", f.bugs.len());
        l.set(&mut f, Mode::Alarm(Rect { x: 820.0, y: 160.0, w: 250.0, h: 40.0 }));
        run(&mut f, &mut l, 3.0);
        assert!(f.g.tail < 0.2);
        run(&mut f, &mut l, 12.0);
        assert!(f.g.tail >= 1.0);
        l.set(&mut f, Mode::Roam);
        run(&mut f, &mut l, 90.0);
        f.draw();
        assert!(f.out.iter().all(|d| d.iter().all(|v| v.is_finite())), "seed {seed}");
        assert!((0.0..=1200.0).contains(&f.g.x) && (0.0..=760.0).contains(&f.g.y), "seed {seed} at {}, {}", f.g.x, f.g.y);
        let home = corner(&f);
        l.set(&mut f, Mode::Sleep(home));
        run(&mut f, &mut l, 40.0);
        assert!(f.quiet(), "seed {seed} can't sleep");
    }
}

#[test]
fn is_as_long_as_the_window_allows() {
    for (w, long) in [(1600.0, 95.0), (1200.0, 95.0), (720.0, 90.0), (400.0, 50.0), (200.0, 30.0)] {
        assert!((field(1, w, 700.0).g.k * 100.0 - long).abs() < 0.01, "{w}");
    }
    let mut f = field(1, 1600.0, 900.0);
    f.resize(480.0, 700.0);
    assert!((f.g.k - 0.6).abs() < 0.01 && f.g.x <= 480.0);
}

#[test]
fn resting_dots_alone_when_nobody_lives_there() {
    let mut f = field(3, 800.0, 600.0);
    f.empty = true;
    f.step(1.0 / 60.0);
    f.draw();
    let still = f.out.clone();
    assert!(!still.is_empty() && still.iter().all(|d| d[2] < 1.0));
    f.step(1.0);
    f.draw();
    assert_eq!(still.len(), f.out.len());
}

/// Runs whole ticks the way the app does.
struct Room {
    g: Gecko,
    scene: Scene,
    now: f64,
}

impl opencode_kernel::AppEnv for Room {}

impl GeckoHost for Room {
    fn gecko(&self) -> &Gecko {
        &self.g
    }
    fn gecko_mut(&mut self) -> &mut Gecko {
        &mut self.g
    }
    fn scene(&self) -> Scene {
        self.scene
    }
}

impl Room {
    fn new(scene: Scene) -> Room {
        let g = Gecko::default();
        g.look(None, std::iter::empty(), |k| match k {
            "field" => Some([0.0, 0.0, 1200.0, 760.0]),
            "composer" => Some([240.0, 640.0, 720.0, 90.0]),
            "timeline" => Some([0.0, 60.0, 1200.0, 580.0]),
            "working" => Some([240.0, 500.0, 200.0, 20.0]),
            _ => None,
        });
        Room { g, scene, now: 100.0 }
    }

    /// Seconds, and how many of the frames in them asked for another.
    fn live(&mut self, secs: f64) -> usize {
        let mut tx = Tx::default();
        let mut frames = 0;
        for _ in 0..(secs * 60.0) as usize {
            self.now += 1.0 / 60.0;
            if self.g.due(self.scene) {
                let now = self.now;
                poll(self, now, &mut tx);
            }
            frames += usize::from(moving());
        }
        frames
    }
}

#[test]
fn sleeps_when_nobody_is_there_and_wakes_for_them() {
    let mut r = Room::new(Scene::default());
    assert_eq!(r.live(50.0), 3000);
    r.live(60.0);
    assert!(r.g.asleep, "still up after 110 seconds");
    assert_eq!(r.live(600.0), 0, "a sleeper asks for no frames");
    r.g.nudge();
    assert!(r.live(2.0) > 100);
    r.live(120.0);
    r.scene.running = true;
    assert!(r.live(5.0) > 280 && matches!(r.g.life.mode, Mode::Work(_)));
    r.scene.running = false;
    r.live(0.1);
    assert!(matches!(r.g.life.mode, Mode::Done));
}

#[test]
fn does_as_it_is_told() {
    let mut calm = Room::new(Scene { temper: Temper::Calm, ..Scene::default() });
    calm.live(40.0);
    assert!(calm.g.asleep);
    let mut off = Room::new(Scene { temper: Temper::Off, running: true, ..Scene::default() });
    off.live(1.0);
    assert!(off.g.asleep && off.live(60.0) == 0 && off.g.field.out.iter().all(|d| d[2] < 1.0));
    let mut still = Room::new(Scene { still: true, running: true, ..Scene::default() });
    still.live(1.0);
    assert!(still.g.asleep && still.live(60.0) == 0 && still.g.field.out.iter().any(|d| d[2] > 1.2), "it lies there");
    let mut hidden = Room::new(Scene::default());
    hidden.g.show(false);
    assert_eq!(hidden.live(5.0), 0);
}

#[test]
fn a_press_on_empty_ground_drops_a_bug_and_one_on_words_does_not() {
    let mut r = Room::new(Scene::default());
    r.live(0.5);
    r.g.pressed([400.0, 300.0]);
    r.g.ground();
    assert!(r.g.field.bugs.is_empty());
    r.g.pressed([1100.0, 300.0]);
    r.g.ground();
    assert_eq!(r.g.field.bugs.len(), 1);
    r.live(40.0);
    assert!(r.g.field.bugs.is_empty());
}

#[test]
fn takes_another_theme_at_once() {
    let r = Room::new(Scene::default());
    let _ = slot(&r.g, DAY);
    assert!(r.g.nudged.get() && r.g.theme.get() == DAY && DAY != NIGHT);
}

#[test]
fn only_the_lines_are_kept_calm_and_what_passes_behind_them_stays_to_be_seen() {
    let room = Rect { x: 200.0, y: 100.0, w: 600.0, h: 400.0 };
    for theme in [NIGHT, DAY] {
        let mut f = field(5, 1000.0, 600.0);
        f.theme = theme;
        f.set_clear(&[Rect { x: 200.0, y: 110.0, w: 420.0, h: 20.0 }, Rect { x: 200.0, y: 460.0, w: 500.0, h: 20.0 }], &[room]);
        assert!((0.35..0.7).contains(&f.seen_at(400.0, 120.0)));
        // Between the lines and at the edge of the block nothing changes: no square stands out from the ground.
        assert!(f.seen_at(400.0, 300.0) == 1.0 && f.seen_at(796.0, 300.0) == 1.0);
        // It still looks for a place outside of the block.
        assert!(f.free_at(400.0, 300.0) < 0.2 && f.free_at(900.0, 300.0) == 1.0);
        let mut most = |y: f32| {
            f.g = gecko::Gecko::new(400.0, y, 0.95, 0.0, &mut f.rng);
            for _ in 0..60 {
                f.step(0.0);
                f.step(1.0 / 600.0);
            }
            f.draw();
            f.out.iter().filter(|d| (d[0] - 400.0).abs() < 30.0 && (d[1] - y).abs() < 30.0).map(|d| d[2]).fold(0.0, f32::max)
        };
        let (behind, open) = (most(120.0), most(300.0));
        assert!(behind > open * 0.6, "{behind} of {open}");
    }
}

#[test]
fn another_theme_and_other_words_are_taken_up() {
    let line = [Rect { x: 200.0, y: 110.0, w: 420.0, h: 20.0 }];
    let mut f = field(5, 1000.0, 600.0);
    f.set_clear(&line, &[]);
    let night = f.seen_at(400.0, 120.0);
    f.theme = DAY;
    f.set_clear(&line, &[]);
    assert!(f.seen_at(400.0, 120.0) > night);
    f.set_clear(&[], &[]);
    assert_eq!(f.seen_at(400.0, 120.0), 1.0);
}

#[test]
fn letters_become_lines() {
    let mut out = vec![[9.0; 4]];
    // "Hi." and "you" on one line, a line below it, and a number far to the right of that one.
    let letters = [[10.0, 10.0, 17.0, 20.0], [18.2, 10.5, 20.0, 20.0], [21.0, 18.0, 22.4, 20.0], [27.0, 13.0, 50.0, 23.0], [10.0, 34.0, 80.0, 44.0], [300.0, 34.0, 320.0, 44.0]];
    words::join(letters.into_iter(), &mut out);
    assert_eq!(out, [[10.0, 10.0, 40.0, 13.0], [10.0, 34.0, 70.0, 10.0], [300.0, 34.0, 20.0, 10.0]]);
}

#[test]
fn what_is_scrolled_stands_where_it_is_seen() {
    use rune::render::{Instance, Kind, NO_CLIP};
    let of = |kind: Kind, rect: [f32; 4], node: u16| {
        let i = Instance { rect, radii: [0.0; 4], fill: [1.0; 4], border: [0.0; 4], params: [0.0, kind.as_f32(), 0.0, 0.0], uv: [0.0; 4], clip: NO_CLIP, fade: [0; 4] };
        i.with_spatial_id(node)
    };
    let all = [
        of(Kind::Rect, [0.0, 0.0, 900.0, 900.0], 0),
        of(Kind::Glyph, [20.0, 40.0, 10.0, 20.0], 0),
        of(Kind::Glyph, [20.0, 400.0, 10.0, 20.0], 1),
        // Scrolled out at the top.
        of(Kind::Glyph, [20.0, 100.0, 10.0, 20.0], 1),
    ];
    let seen: Vec<_> = words::letters(&all, |n| (n == 1).then_some(([0.0, -300.0], [0.0, 80.0, 900.0, 700.0])), 2.0).collect();
    assert_eq!(seen, [[10.0, 20.0, 15.0, 30.0], [10.0, 50.0, 15.0, 60.0]]);
}

/// As the design has it for all text, also over the dots: at least 4.5 to 1.
#[test]
fn words_over_the_animal_can_be_read() {
    let light = |c: [f32; 3]| {
        let [r, g, b] = c.map(|v| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) });
        0.2126 * r + 0.7152 * g + 0.0722 * b
    };
    let line = Rect { x: 200.0, y: 110.0, w: 420.0, h: 20.0 };
    for (theme, text, ground) in [(NIGHT, [0xED, 0xF1, 0xF3], [0x09, 0x0C, 0x0F]), (DAY, [0x0B, 0x0F, 0x12], [0xF4, 0xF6, 0xF5])] {
        let of = |c: [u8; 3]| c.map(|v| f32::from(v) / 255.0);
        let (text, ground) = (light(of(text)), of(ground));
        let mut f = Field::new(5);
        f.theme = theme;
        f.resize(1000.0, 600.0);
        f.set_clear(&[line], &[]);
        for h in [0.0, 0.7, 1.6, 2.6] {
            f.g = gecko::Gecko::new(400.0, 120.0, 0.95, h, &mut f.rng);
            for _ in 0..60 {
                f.step(1.0 / 600.0);
            }
            f.draw();
            for d in f.out.iter().filter(|d| (200.0..620.0).contains(&d[0]) && (110.0..130.0).contains(&d[1])) {
                let c = light([0, 1, 2].map(|n| ground[n] + (d[4 + n] - ground[n]) * d[7]));
                let least = (text.max(c) + 0.05) / (text.min(c) + 0.05);
                assert!(least > 4.5, "{least} to 1 over a dot at {}, {}", d[0], d[1]);
            }
        }
    }
}
