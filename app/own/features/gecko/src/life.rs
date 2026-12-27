//! What it does, and when.
use crate::field::{Field, Tint};
use crate::gecko::Goal;
use crate::math::{PI, Pt, Rect, lerp, norm, pt};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Mode {
    #[default]
    Roam,
    /// Beside the line the agent is on.
    Work(Rect),
    /// Something doesn't do what was agreed any more.
    Alarm(Rect),
    Done,
    Sleep(Pt),
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Hunt {
    Stalk,
    Crouch,
    Strike { from: Pt, hit: bool },
}

#[derive(Default)]
pub struct Life {
    pub mode: Mode,
    t: f32,
    wait: f32,
    idle: f32,
    step: u8,
    placed: bool,
    sat: bool,
    walking: bool,
    path: Vec<Pt>,
    speed: f32,
    look: Option<Pt>,
    hunt: Option<(u32, Hunt, f32)>,
    cut: f32,
    until: f32,
}

#[derive(Clone, Copy)]
struct Spot {
    at: Pt,
    face: f32,
}

impl Life {
    pub fn set(&mut self, f: &mut Field, mode: Mode) {
        if self.mode == mode {
            return;
        }
        // The next line of the same work: the body needn't move for it.
        if let (Mode::Work(_), Mode::Work(_)) = (self.mode, mode) {
            self.mode = mode;
            self.placed = false;
            self.sat = false;
            return;
        }
        *self = Life { mode, cut: self.cut, ..Life::default() };
        let g = &mut f.g;
        (g.curl_to, g.glow_to, g.twitch, g.low, g.tongue, g.goal) = (0.0, 1.0, 0.0, 0.0, 0.0, None);
    }

    fn u(f: &Field) -> f32 {
        f.g.k / 2.3
    }

    /// A place with no words on it, not too near and not too far.
    fn free(f: &mut Field, far: Option<Pt>) -> Pt {
        let u = Self::u(f);
        let m = (70.0 * u).min(f.w * 0.16);
        let mut best = (f32::MIN, pt(f.w / 2.0, f.h - m * 0.8));
        for _ in 0..46 {
            let (x, y) = (f.rng.between(m, (f.w - m).max(m + 1.0)), f.rng.between(m * 0.8, (f.h - m * 0.8).max(m)));
            if f.solid.iter().any(|r| x > r.x - 46.0 * u && x < r.x + r.w + 46.0 * u && y > r.y - 40.0 * u && y < r.y + r.h + 40.0 * u) {
                continue;
            }
            let (gx, gy, gh) = (f.g.x, f.g.y, f.g.h);
            let d = (x - gx).hypot(y - gy);
            let seen = (f.free_at(x, y) + f.free_at(x - 40.0 * u, y) + f.free_at(x + 40.0 * u, y) + f.free_at((x + gx) / 2.0, (y + gy) / 2.0) * 0.6) / 3.6;
            let turn = norm((y - gy).atan2(x - gx) - gh).abs();
            let (want, soft) = if far.is_some() { (f.w * 0.5, 380.0) } else { (210.0 * u, 260.0) };
            let mut s = seen * 3.0 - (d - want).abs() / soft / u - turn * 0.42 + f.rng.unit() * 0.5;
            if let Some(from) = far {
                s += (x - from.x).hypot(y - from.y) / 260.0;
            }
            if s > best.0 {
                best = (s, pt(x, y));
            }
        }
        best.1
    }

    fn beside(f: &Field, r: Rect) -> Spot {
        let u = Self::u(f);
        let mid = r.y + r.h / 2.0;
        let mut best: Option<(f32, Spot)> = None;
        for s in [Spot { at: pt(r.x - 46.0 * u, mid + 4.0), face: 0.0 }, Spot { at: pt(r.x + r.w + 74.0 * u, mid + 10.0), face: PI }] {
            if s.at.x < 34.0 * u || s.at.x > f.w - 34.0 * u {
                continue;
            }
            let back = |n: f32| {
                let x = s.at.x - s.face.cos() * n * u;
                if x < 0.0 || x > f.w { 0.0 } else { f.free_at(x, s.at.y) * 0.5 + f.free_at(x, s.at.y - 34.0 * u) * 0.25 + f.free_at(x, s.at.y + 34.0 * u) * 0.25 }
            };
            let v = f.free_at(s.at.x, s.at.y) + back(70.0) * 1.6 + back(150.0) * 1.6 + back(210.0) - s.at.to(pt(f.g.x, f.g.y)) / 1100.0;
            if best.is_none_or(|b| v > b.0) {
                best = Some((v, s));
            }
        }
        best.map_or(Spot { at: pt((r.x + r.w / 2.0).clamp(60.0 * u, (f.w - 60.0 * u).max(60.0 * u)), (r.y + r.h + 52.0 * u).min(f.h - 50.0 * u)), face: -PI / 2.0 }, |b| b.1)
    }

    /// The way there: straight, or by the corners of whatever is written on the screen.
    fn route(&mut self, f: &mut Field, to: Pt, face: Option<f32>, speed: f32) {
        let u = Self::u(f);
        let m = 40.0 * u;
        let walls: Vec<[f32; 4]> = f.solid.iter().map(|r| [r.x - m, r.y - m, r.x + r.w + m, r.y + r.h + m]).collect();
        let mut nodes: Vec<(Pt, bool)> = vec![(pt(f.g.x, f.g.y), false), (to, false)];
        if let Some(a) = face {
            nodes[1] = (pt((to.x - a.cos() * 64.0 * u).clamp(20.0, (f.w - 20.0).max(20.0)), (to.y - a.sin() * 64.0 * u).clamp(20.0, (f.h - 20.0).max(20.0))), true);
        }
        for w in &walls {
            for (x, y) in [(w[0], w[1]), (w[2], w[1]), (w[0], w[3]), (w[2], w[3])] {
                if x > 16.0 * u && y > 30.0 * u && x < f.w - 16.0 * u && y < f.h - 16.0 * u {
                    nodes.push((pt(x, y), true));
                }
            }
        }
        let inside = |p: Pt, r: &[f32; 4]| p.x > r[0] && p.x < r[2] && p.y > r[1] && p.y < r[3];
        let crosses = |a: (Pt, bool), b: (Pt, bool)| {
            walls.iter().any(|r| {
                if (inside(a.0, r) && !a.1) || (inside(b.0, r) && !b.1) {
                    return false;
                }
                let (dx, dy) = (b.0.x - a.0.x, b.0.y - a.0.y);
                let (mut lo, mut hi) = (0.0f32, 1.0f32);
                for (q, v) in [(-dx, a.0.x - r[0] - 1.0), (dx, r[2] - 1.0 - a.0.x), (-dy, a.0.y - r[1] - 1.0), (dy, r[3] - 1.0 - a.0.y)] {
                    if q.abs() < 1e-6 {
                        if v < 0.0 {
                            return false;
                        }
                    } else if q < 0.0 {
                        lo = lo.max(v / q);
                    } else {
                        hi = hi.min(v / q);
                    }
                }
                lo < hi
            })
        };
        let n = nodes.len();
        let (mut cost, mut from, mut seen) = (vec![f32::MAX; n], vec![0usize; n], vec![false; n]);
        cost[0] = 0.0;
        while let Some(b) = (0..n).filter(|&i| !seen[i] && cost[i] < f32::MAX).min_by(|&a, &b| cost[a].total_cmp(&cost[b])) {
            if b == 1 {
                break;
            }
            seen[b] = true;
            for i in 1..n {
                if !seen[i] {
                    let d = cost[b] + nodes[b].0.to(nodes[i].0) * if crosses(nodes[b], nodes[i]) { 3.2 } else { 1.0 };
                    if d < cost[i] {
                        (cost[i], from[i]) = (d, b);
                    }
                }
            }
        }
        // Last first, as `pop` takes them.
        let mut path = if face.is_some() { vec![to] } else { vec![] };
        let mut i = 1;
        while i != 0 {
            path.push(nodes[i].0);
            i = from[i];
        }
        (self.path, self.speed, self.walking) = (path, speed, true);
        self.next(f);
    }

    fn next(&mut self, f: &mut Field) -> bool {
        let Some(at) = self.path.pop() else { return false };
        let near = (!self.path.is_empty()).then(|| 30.0 * Self::u(f));
        f.g.goal = Some(Goal { at, speed: self.speed * Self::u(f), near, t: 0.0 });
        f.g.got = false;
        true
    }

    fn arrived(&mut self, f: &mut Field) -> bool {
        f.g.got && !self.next(f)
    }

    fn look(f: &mut Field, at: Pt) {
        if let Some(h) = f.g.stands() {
            f.g.yaw_to = norm((at.y - f.g.y).atan2(at.x - f.g.x) - h).clamp(-0.62, 0.62);
        }
    }

    pub fn tick(&mut self, f: &mut Field, dt: f32) {
        self.t += dt;
        if f.g.tail < 1.0 {
            self.cut += dt;
            if self.cut > 3.0 {
                f.g.tail = (f.g.tail + dt * 0.2).min(1.0);
            }
        } else {
            self.cut = 0.0;
        }
        if !f.bugs.is_empty() && !matches!(self.mode, Mode::Alarm(_)) {
            return self.chase(f, dt);
        }
        if self.hunt.take().is_some() {
            f.g.tongue = 0.0;
        }
        f.g.twitch = lerp(f.g.twitch, 0.0, 0.1);
        f.g.low = 0.0;
        match self.mode {
            Mode::Roam => self.roam(f, dt),
            Mode::Work(r) => self.work(f, r),
            Mode::Alarm(r) => self.alarm(f, r, dt),
            Mode::Done => self.done(f, dt),
            Mode::Sleep(at) => self.sleep(f, at, dt),
        }
    }

    fn rest(&mut self, f: &mut Field, dt: f32) {
        self.idle -= dt;
        if self.idle < 0.0 {
            self.idle = f.rng.between(0.7, 2.0);
            let a = f.g.h + f.rng.between(-1.0, 1.0);
            self.look = Some(pt(f.g.x + a.cos() * 200.0, f.g.y + a.sin() * 200.0));
        }
        let near = f.mouse.filter(|m| m.to(pt(f.g.x, f.g.y)) < 330.0 * Self::u(f));
        if let Some(at) = near.or(self.look) {
            Self::look(f, at);
        }
    }

    fn roam(&mut self, f: &mut Field, dt: f32) {
        if self.walking && !self.arrived(f) {
            return;
        }
        self.walking = false;
        f.g.goal = None;
        self.wait -= dt;
        if self.wait < 0.0 {
            let to = Self::free(f, None);
            let speed = f.rng.between(170.0, 300.0);
            self.route(f, to, None, speed);
            self.wait = f.rng.between(1.1, 3.6);
        } else {
            self.rest(f, dt);
        }
    }

    fn work(&mut self, f: &mut Field, r: Rect) {
        if !self.placed {
            self.placed = true;
            let b = Self::beside(f, r);
            let here = pt(f.g.x, f.g.y);
            let facing = norm((r.y + r.h / 2.0 - here.y).atan2(r.x + r.w * 0.6 - here.x) - f.g.h).abs();
            // Near enough already: it stays, and only turns its head.
            if f.g.v < 8.0 * f.g.k && b.at.to(here) < 118.0 * Self::u(f) && facing < 1.15 {
                self.sat = true;
            } else {
                self.route(f, b.at, Some(b.face), 270.0);
            }
        }
        if self.sat || self.arrived(f) {
            self.sat = true;
            f.g.goal = None;
            Self::look(f, pt(r.x + r.w * (0.4 + (self.t * 1.6).sin() * 0.35), r.y + r.h / 2.0));
        }
    }

    fn chase(&mut self, f: &mut Field, dt: f32) {
        let here = pt(f.g.x, f.g.y);
        let held = self.hunt.and_then(|h| f.bugs.iter().position(|b| b.id == h.0));
        let n = held.unwrap_or_else(|| (0..f.bugs.len()).min_by(|&a, &b| f.bugs[a].at.to(here).total_cmp(&f.bugs[b].at.to(here))).unwrap_or(0));
        let b = f.bugs[n];
        let (mut hunt, mut t) = match self.hunt {
            Some((id, h, t)) if id == b.id => (h, t + dt),
            _ => (Hunt::Stalk, 0.0),
        };
        let (k, u) = (f.g.k, Self::u(f));
        let (d, a, reach) = (here.to(b.at), (b.at.y - here.y).atan2(b.at.x - here.x), 33.0 * k);
        f.g.curl_to = 0.0;
        f.g.glow_to = 1.0;
        Self::look(f, b.at);
        match hunt {
            Hunt::Stalk => {
                let near = d < reach * 2.6;
                if (d < reach * 1.7 && t > 0.4) || t > 6.0 {
                    f.bugs[n].still = true;
                }
                let goal_t = f.g.goal.map_or(0.0, |g| if near { g.t } else { 0.0 });
                f.g.goal = Some(Goal { at: pt(b.at.x - a.cos() * reach * 0.8, b.at.y - a.sin() * reach * 0.8), speed: if near { 95.0 } else { 300.0 } * u, near: Some(5.0 * k), t: goal_t });
                f.g.twitch = if near { 0.5 } else { 0.0 };
                if (d < reach * 1.12 && norm(a - f.g.h).abs() < 0.62) || (d < reach * 0.62 && t > 1.0) {
                    f.bugs[n].still = true;
                    (hunt, t) = (Hunt::Crouch, 0.0);
                }
            }
            Hunt::Crouch => {
                (f.g.goal, f.g.twitch, f.g.low) = (None, 1.0, 1.0);
                if t > 0.46 {
                    (hunt, t) = (Hunt::Strike { from: b.at, hit: false }, 0.0);
                }
            }
            Hunt::Strike { from, hit } => {
                let s = f.g.snout();
                (f.g.goal, f.g.twitch, f.g.low) = (None, 0.0, 0.0);
                f.g.tongue_a = Some((from.y - s.y).atan2(from.x - s.x));
                let len = from.to(s) / k;
                if t < 0.075 {
                    f.g.tongue = len * t / 0.075;
                } else {
                    if !hit {
                        hunt = Hunt::Strike { from, hit: true };
                        f.wave(from, 0.8, Tint::Bug, 260.0, 130.0, 18.0);
                    }
                    let e = ((t - 0.10) / 0.13).clamp(0.0, 1.0);
                    f.g.tongue = len * (1.0 - e);
                    f.bugs[n].at = pt(lerp(from.x, s.x, e), lerp(from.y, s.y, e));
                    f.bugs[n].suck = (e * 0.55).max(0.001);
                    if e >= 1.0 {
                        f.bugs[n].suck = 1.0;
                        (f.g.tongue, f.g.tongue_a, f.g.puff) = (0.0, None, 1.0);
                        f.wave(here, 0.5, Tint::Mid, 240.0, 150.0, 20.0);
                        (self.walking, self.placed, self.sat, self.wait) = (false, false, false, 1.2);
                        self.path.clear();
                        self.hunt = None;
                        return;
                    }
                }
            }
        }
        self.hunt = Some((b.id, hunt, t));
    }

    fn alarm(&mut self, f: &mut Field, r: Rect, dt: f32) {
        let c = r.center();
        match self.step {
            0 => {
                self.step = 1;
                let reach = f.w.max(f.h) * 0.8;
                f.wave(c, 1.25, Tint::Spot, 620.0, reach, 44.0);
                self.until = 0.18 + c.to(pt(f.g.x, f.g.y)) / 620.0;
                f.g.goal = None;
            }
            1 => {
                Self::look(f, c);
                if self.t > self.until {
                    self.step = 2;
                    f.drop_tail();
                    self.cut = 0.0;
                    let to = Self::free(f, Some(c));
                    self.route(f, to, None, 430.0);
                }
            }
            2 => {
                if self.arrived(f) {
                    (self.step, self.wait) = (3, 0.0);
                    f.g.goal = None;
                }
            }
            3 => {
                Self::look(f, c);
                self.wait += dt;
                if self.wait > 1.5 {
                    self.step = 4;
                    let b = Self::beside(f, r);
                    self.route(f, b.at, Some(b.face), 130.0);
                }
            }
            _ => {
                if self.arrived(f) {
                    f.g.goal = None;
                }
                Self::look(f, c);
            }
        }
    }

    fn done(&mut self, f: &mut Field, dt: f32) {
        if self.step == 0 {
            self.step = 1;
            f.g.goal = None;
            // Where there is most room beside the words.
            let room = |x: f32| [0.36, 0.46, 0.56].iter().map(|y| f.free_at(x, f.h * y)).sum::<f32>();
            let x = [0.5, 0.86, 0.14].map(|x| x * f.w).into_iter().fold(f.w / 2.0, |a, b| if room(b) > room(a) + 0.01 { b } else { a });
            let at = pt(x, f.h * 0.46);
            let side = if x == f.w / 2.0 { f.w.min(f.h) } else { f.w * 0.24 };
            f.sign(at, side / 112.0);
            let reach = f.w.max(f.h) * 0.8;
            f.wave(at, 0.8, Tint::Mid, 560.0, reach, 40.0);
        }
        self.rest(f, dt);
        self.wait += dt;
        if self.wait > 2.4 {
            self.set(f, Mode::Roam);
        }
    }

    /// In its corner at once, curled up: for a person who doesn't want anything to move.
    pub fn settle(&mut self, f: &mut Field) {
        let at = crate::corner(f);
        f.g = crate::gecko::Gecko::new(at.x, at.y, f.g.k, -0.1, &mut f.rng);
        (f.g.curl, f.g.curl_to) = (1.0, 1.0);
        f.calm();
        *self = Life { mode: Mode::Sleep(at), placed: true, step: 1, wait: 60.0, ..Life::default() };
    }

    fn sleep(&mut self, f: &mut Field, at: Pt, dt: f32) {
        if !self.placed {
            self.placed = true;
            self.route(f, at, None, 150.0);
        }
        if self.step == 0 && !self.arrived(f) {
            return;
        }
        self.step = 1;
        f.g.goal = None;
        let was = self.wait;
        self.wait += dt;
        if self.wait < 1.0 {
            return self.rest(f, dt);
        }
        (f.g.curl_to, f.g.glow_to) = (1.0, 0.8);
        if self.wait > 3.2 && self.wait < 30.0 && (self.wait / 1.5).floor() != (was / 1.5).floor() {
            f.zz.push((pt(f.g.x + 10.0 * f.g.k, f.g.y - 13.0 * f.g.k), 0.0));
        }
    }
}
