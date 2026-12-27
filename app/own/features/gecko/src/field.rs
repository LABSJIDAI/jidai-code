//! The field: a grid of dots over the whole window. Whatever lives in it is drawn by making dots grow,
//! and small things (feet, prints, insects) are dots of their own.
use crate::gecko::{Foot, Gecko, spot, turn};
use crate::math::{PI, Pt, Rect, Rng, TAU, lerp, lerp3, norm, pt, ss};

pub type Rgb = [f32; 3];
/// x, y, radius, unused, then the colour with its opacity.
pub type Dot = [f32; 8];

const fn hex(v: u32) -> Rgb {
    [(v >> 16 & 255) as f32 / 255.0, (v >> 8 & 255) as f32 / 255.0, (v & 255) as f32 / 255.0]
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Theme {
    pub rest: Rgb,
    pub lo: Rgb,
    pub mid: Rgb,
    pub hi: Rgb,
    pub spot: Rgb,
    pub print: Rgb,
    pub bug: Rgb,
    pub tongue: Rgb,
    /// How much is left of what passes behind a line of words.
    pub soft: f32,
}
pub const NIGHT: Theme = Theme { rest: hex(0x262E34), lo: hex(0x3459C4), mid: hex(0x7F9FF7), hi: hex(0xDCE6FF), spot: hex(0xFF7A2F), print: hex(0x6D8CE6), bug: hex(0xFF8A3D), tongue: hex(0xFFC2B0), soft: 0.44 };
pub const DAY: Theme = Theme { rest: hex(0xCDD5D6), lo: hex(0x6E8FEF), mid: hex(0x2F57D6), hi: hex(0x142C86), spot: hex(0xEE5001), print: hex(0x7E97E0), bug: hex(0xEE5001), tongue: hex(0xE5674A), soft: 0.55 };

/// The mark: a gecko's footprint. Dots as x, y, radius about the palm.
pub const MARK: [[f32; 3]; 16] = [
    [0.0, 0.0, 7.0], [-10.95, 1.15, 2.41], [-19.01, 3.16, 4.3], [-31.82, 8.33, 7.91], [-7.59, -8.43, 2.74], [-14.35, -14.73, 4.9], [-26.58, -24.29, 9.02],
    [1.61, -11.43, 2.94], [3.14, -21.1, 5.25], [6.0, -37.36, 9.66], [9.92, -5.73, 2.86], [18.65, -9.61, 5.1], [33.95, -14.59, 9.38], [10.06, 4.48, 2.41],
    [17.02, 9.0, 4.3], [27.29, 18.24, 7.91],
];

#[derive(Clone, Copy, Debug)]
pub enum Tint {
    Mid,
    Bug,
    Spot,
}

#[derive(Clone, Copy, Debug)]
struct Wave {
    at: Pt,
    a: f32,
    tint: Tint,
    speed: f32,
    reach: f32,
    width: f32,
    t: f32,
}

#[derive(Clone, Copy, Debug)]
struct Print {
    at: Pt,
    a: f32,
    side: f32,
    t: f32,
    seen: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Bug {
    pub id: u32,
    pub at: Pt,
    h: f32,
    t: f32,
    v: f32,
    go: f32,
    run: bool,
    dh: f32,
    s: f32,
    walked: f32,
    pub still: bool,
    /// 0 to 1 while it's pulled in; at 1 it's gone.
    pub suck: f32,
}

#[derive(Clone, Copy, Debug)]
struct Bit {
    at: Pt,
    r: f32,
    c: Rgb,
    u: f32,
    t: f32,
    v: Pt,
    a: f32,
    p: f32,
}

#[derive(Clone, Copy, Debug)]
struct Sign {
    at: Pt,
    s: f32,
    t: f32,
}
const SIGN: [f32; 3] = [0.75, 0.7, 0.9];

pub struct Field {
    pub w: f32,
    pub h: f32,
    gap: f32,
    /// The resting dots: every second one when the grid is fine, so that the ground stays calm.
    rest: Vec<f32>,
    nx: usize,
    ny: usize,
    ox: f32,
    oy: f32,
    r: Vec<f32>,
    q: Vec<Rgb>,
    tr: Vec<f32>,
    tq: Vec<Rgb>,
    /// How much of every dot is left, and how much room there is for the animal.
    seen: Vec<f32>,
    free: Vec<f32>,
    waves: Vec<Wave>,
    prints: Vec<Print>,
    pub bugs: Vec<Bug>,
    bits: Vec<Bit>,
    signs: Vec<Sign>,
    pub zz: Vec<(Pt, f32)>,
    pub g: Gecko,
    pub t: f32,
    pub mouse: Option<Pt>,
    lines: Vec<Rect>,
    rooms: Vec<Rect>,
    soft: f32,
    /// What it walks around.
    pub solid: Vec<Rect>,
    pub theme: Theme,
    pub rng: Rng,
    /// Nobody lives here: the resting dots alone.
    pub empty: bool,
    /// Counts what was drawn, so that nothing is sent to the graphics chip twice.
    pub drawn: u64,
    ids: u32,
    pub out: Vec<Dot>,
}

const PRINT_LIFE: f32 = 9.0;
/// The distance between two dots the animal is made of; the resting ones are twice as far apart.
const GAP: f32 = 4.0;
/// Its length in hundreds of points, and the most of the window's width it may take.
const SIZE: f32 = 0.95;
const SHARE: f32 = 0.125;

impl Field {
    pub fn new(seed: u64) -> Field {
        let mut rng = Rng::new(seed);
        let g = Gecko::new(0.0, 0.0, SIZE, -0.1, &mut rng);
        Field {
            w: 0.0, h: 0.0, gap: GAP, rest: vec![], empty: false, drawn: 0, nx: 0, ny: 0, ox: 0.0, oy: 0.0, r: vec![], q: vec![], tr: vec![], tq: vec![], seen: vec![], free: vec![], waves: vec![], prints: vec![],
            bugs: vec![], bits: vec![], signs: vec![], zz: vec![], g, t: 0.0, mouse: None, lines: vec![], rooms: vec![], soft: NIGHT.soft, solid: vec![], theme: NIGHT, rng, ids: 0, out: vec![],
        }
    }

    const REST: f32 = 0.84;

    pub fn resize(&mut self, w: f32, h: f32) {
        if !(w > 2.0 && h > 2.0) || (w == self.w && h == self.h) {
            return;
        }
        let first = self.w == 0.0;
        (self.w, self.h) = (w, h);
        self.nx = (w / self.gap).ceil() as usize + 1;
        self.ny = (h / self.gap).ceil() as usize + 1;
        self.ox = (w - (self.nx - 1) as f32 * self.gap) / 2.0;
        self.oy = (h - (self.ny - 1) as f32 * self.gap) / 2.0;
        let n = self.nx * self.ny;
        let step = (8.0 / self.gap).round().max(1.0) as usize;
        self.rest = (0..n).map(|i| if (i % self.nx) % step == 0 && (i / self.nx) % step == 0 { Self::REST } else { 0.0 }).collect();
        self.r = self.rest.clone();
        self.q = vec![self.theme.rest; n];
        self.tr = vec![0.0; n];
        self.tq = vec![[0.0; 3]; n];
        self.mask(true, true);
        let k = SIZE.min(w * SHARE / 100.0).max(0.3);
        if first || (k - self.g.k).abs() > 0.02 {
            let at = if first { pt(w * 0.62, h * 0.86) } else { pt(self.g.x.clamp(20.0, (w - 20.0).max(20.0)), self.g.y.clamp(20.0, (h - 20.0).max(20.0))) };
            self.g = Gecko::new(at.x, at.y, k, -0.1, &mut self.rng);
            self.prints.clear();
        }
    }

    /// Where the words stand, line by line: behind them everything is drawn softer, and still seen. `rooms` are the blocks they
    /// stand in. The animal keeps out of those when it looks for a place, but nothing that lies there looks any different.
    pub fn set_clear(&mut self, lines: &[Rect], rooms: &[Rect]) {
        let (other, moved) = (self.lines != lines || self.soft != self.theme.soft, self.rooms != rooms);
        if other {
            self.lines = lines.to_vec();
            self.soft = self.theme.soft;
        }
        if moved {
            self.rooms = rooms.to_vec();
        }
        self.mask(other, moved);
    }

    fn mask(&mut self, lines: bool, rooms: bool) {
        if lines {
            let mut m = std::mem::take(&mut self.seen);
            self.shade(&mut m, &self.lines, self.soft, 26.0);
            self.seen = m;
        }
        if rooms {
            let mut m = std::mem::take(&mut self.free);
            self.shade(&mut m, &self.rooms, 0.13, 22.0);
            self.free = m;
        }
    }

    fn shade(&self, m: &mut Vec<f32>, rects: &[Rect], least: f32, reach: f32) {
        m.clear();
        m.resize(self.nx * self.ny, 1.0);
        if m.is_empty() {
            return;
        }
        for r in rects {
            let (x0, x1) = (self.col(r.x - reach), self.col(r.x + r.w + reach));
            let (y0, y1) = (self.row(r.y - reach), self.row(r.y + r.h + reach));
            for j in y0..=y1 {
                let y = self.oy + j as f32 * self.gap;
                let dy = (r.y - y).max(0.0).max(y - r.y - r.h);
                for e in x0..=x1 {
                    let x = self.ox + e as f32 * self.gap;
                    let d = (r.x - x).max(0.0).max(x - r.x - r.w).hypot(dy);
                    let m = &mut m[j * self.nx + e];
                    *m = m.min(least + (1.0 - least) * ss(0.0, reach, d));
                }
            }
        }
    }

    fn col(&self, x: f32) -> usize {
        (((x - self.ox) / self.gap).round().max(0.0) as usize).min(self.nx.max(1) - 1)
    }
    fn row(&self, y: f32) -> usize {
        (((y - self.oy) / self.gap).round().max(0.0) as usize).min(self.ny.max(1) - 1)
    }
    pub fn seen_at(&self, x: f32, y: f32) -> f32 {
        self.seen.get(self.row(y) * self.nx + self.col(x)).copied().unwrap_or(1.0)
    }
    pub fn free_at(&self, x: f32, y: f32) -> f32 {
        self.free.get(self.row(y) * self.nx + self.col(x)).copied().unwrap_or(1.0)
    }

    pub fn wave(&mut self, at: Pt, a: f32, tint: Tint, speed: f32, reach: f32, width: f32) {
        if self.waves.len() >= 16 {
            self.waves.remove(0);
        }
        self.waves.push(Wave { at, a, tint, speed, reach, width, t: 0.0 });
    }

    pub fn bug(&mut self, at: Pt) {
        self.ids += 1;
        let h = turn(&mut self.rng);
        let go = self.rng.between(0.2, 1.0);
        self.bugs.push(Bug { id: self.ids, at, h, t: go * 5.0, v: 0.0, go, run: false, dh: 0.0, s: 0.0, walked: 0.0, still: false, suck: 0.0 });
        self.wave(at, 0.55, Tint::Bug, 150.0, 70.0, 16.0);
    }

    /// Nothing under way any more.
    pub fn calm(&mut self) {
        self.waves.clear();
        self.prints.clear();
        self.bugs.clear();
        self.bits.clear();
        self.signs.clear();
        self.zz.clear();
        self.mouse = None;
    }

    /// Every dot writes the mark for a moment.
    pub fn sign(&mut self, at: Pt, s: f32) {
        self.signs = vec![Sign { at, s, t: 0.0 }];
    }

    /// The tail comes off, and its dots go their own way.
    pub fn drop_tail(&mut self) {
        for j in 0..self.ny {
            for e in 0..self.nx {
                let i = j * self.nx + e;
                if self.r[i] < self.gap * 0.2 {
                    continue;
                }
                let at = pt(self.ox + e as f32 * self.gap, self.oy + j as f32 * self.gap);
                if let Some(b) = self.g.hit(at.x, at.y, self.gap * 0.62)
                    && b.u > 11.2
                    && !b.leg
                {
                    let p = self.rng.between(0.0, TAU);
                    self.bits.push(Bit { at, r: self.r[i], c: self.q[i], u: b.u, t: 0.0, v: Pt::default(), a: self.g.h, p });
                }
            }
        }
        self.g.tail = 0.0;
        self.g.puff = 1.0;
    }

    pub fn step(&mut self, dt: f32) {
        if self.r.is_empty() {
            return;
        }
        self.t += dt;
        self.walk(dt);
        self.aim(dt);
        self.ease(dt);
        // A sleeper's tracks are soon gone, and then nothing moves any more.
        let fade = if self.g.curl > 0.9 { 5.0 } else { 1.0 };
        for p in &mut self.prints {
            p.t += dt * fade;
        }
        self.prints.retain(|p| p.t < PRINT_LIFE);
        for z in &mut self.zz {
            z.1 += dt;
        }
        self.zz.retain(|z| z.1 < 3.4);
        for b in &mut self.bits {
            b.t += dt;
            if b.t > 1.5 {
                b.v = pt(b.v.x + b.p.cos() * 60.0 * dt, b.v.y + b.p.sin() * 60.0 * dt);
                b.at = pt(b.at.x + b.v.x * dt, b.at.y + b.v.y * dt);
            }
        }
        self.bits.retain(|b| b.t < 3.2);
        self.crawl(dt);
        self.bugs.retain(|b| b.suck < 1.0);
    }

    fn walk(&mut self, dt: f32) {
        if self.empty {
            return;
        }
        let mut down: [Option<Foot>; 4] = [None; 4];
        let mut n = 0;
        self.g.step(dt, |f| {
            if n < 4 {
                down[n] = Some(*f);
                n += 1;
            }
        });
        for f in down.into_iter().flatten() {
            let at = pt(f.x, f.y);
            if !self.prints.iter().any(|p| p.t < 5.0 && p.at.to(at) < 15.0 * self.g.k) {
                if self.prints.len() >= 44 {
                    self.prints.remove(0);
                }
                let seen = self.seen_at(at.x, at.y);
                self.prints.push(Print { at, a: f.a, side: f.side, t: 0.0, seen });
            }
            if self.g.v > 20.0 * self.g.k || self.rng.unit() < 0.3 {
                self.wave(at, 0.30, Tint::Mid, 170.0, 64.0, 13.0);
            }
        }
    }

    /// How much of its own light a dot keeps: all of it on open ground, next to none behind a line of words.
    fn lit(seen: f32, soft: f32) -> f32 {
        0.1 + 0.9 * ((seen - soft) / (1.0 - soft)).clamp(0.0, 1.0)
    }

    /// Calls `f` with the index and the place of every dot within `rad` of a point.
    fn each(nx: usize, ny: usize, ox: f32, oy: f32, gap: f32, at: Pt, rad: f32, mut f: impl FnMut(usize, f32, f32)) {
        let lo = |v: f32, o: f32| ((v - o) / gap).ceil().max(0.0) as usize;
        let hi = |v: f32, o: f32, n: usize| (((v - o) / gap).floor() as i64).min(n as i64 - 1);
        let (x0, x1, y0, y1) = (lo(at.x - rad, ox), hi(at.x + rad, ox, nx), lo(at.y - rad, oy), hi(at.y + rad, oy, ny));
        let mut j = y0 as i64;
        while j <= y1 {
            let mut e = x0 as i64;
            while e <= x1 {
                f(j as usize * nx + e as usize, ox + e as f32 * gap, oy + j as f32 * gap);
                e += 1;
            }
            j += 1;
        }
    }

    /// What every dot wants to be this moment.
    fn aim(&mut self, dt: f32) {
        let (nx, ny, ox, oy, gap, th, b0, soft) = (self.nx, self.ny, self.ox, self.oy, self.gap, self.theme, &self.rest, self.soft);
        self.tr.copy_from_slice(b0);
        self.tq.fill(th.rest);
        let (tr, tq, seen) = (&mut self.tr, &mut self.tq, &self.seen);
        let of = |t: Tint| match t {
            Tint::Mid => th.mid,
            Tint::Bug => th.bug,
            Tint::Spot => th.spot,
        };
        if let Some(m) = self.mouse {
            Self::each(nx, ny, ox, oy, gap, m, 92.0, |i, x, y| {
                let a = 1.0 - (x - m.x).hypot(y - m.y) / 92.0;
                if a > 0.0 {
                    tr[i] += gap * 0.13 * a * a;
                    tq[i] = lerp3(tq[i], th.mid, 0.42 * a * a);
                }
            });
        }
        for w in &mut self.waves {
            w.t += dt;
            let q = w.t * w.speed;
            let f = 1.0 - q / w.reach;
            if f <= 0.0 {
                continue;
            }
            let (amp, c) = (w.a * f * f, of(w.tint));
            Self::each(nx, ny, ox, oy, gap, w.at, q + w.width, |i, x, y| {
                let d = ((x - w.at.x).hypot(y - w.at.y) - q).abs();
                if d < w.width {
                    let a = amp * (1.0 - d / w.width);
                    let left = 0.35 + 0.65 * seen[i];
                    tr[i] += gap * 0.30 * a * left;
                    tq[i] = lerp3(tq[i], c, (a * 1.25).min(1.0) * left);
                }
            });
        }
        self.waves.retain(|w| w.t * w.speed < w.reach);
        for b in &self.bugs {
            let s = b.s * (1.0 - b.suck) * (0.75 + 0.25 * (b.t * 5.0).sin());
            Self::each(nx, ny, ox, oy, gap, b.at, 44.0, |i, x, y| {
                let a = 1.0 - (x - b.at.x).hypot(y - b.at.y) / 44.0;
                if a > 0.0 {
                    tr[i] += gap * 0.12 * a * s;
                    tq[i] = lerp3(tq[i], th.bug, 0.55 * a * a * s);
                }
            });
        }
        for s in &mut self.signs {
            s.t += dt;
            let e = ss(0.0, SIGN[0], s.t) * (1.0 - ss(SIGN[0] + SIGN[1], SIGN[0] + SIGN[1] + SIGN[2], s.t));
            for [u, v, q] in MARK {
                let a = (e * 1.9 - u.hypot(v) / 46.0 * 0.9).clamp(0.0, 1.0);
                if a <= 0.0 {
                    continue;
                }
                let (c, q) = (pt(s.at.x + u * s.s, s.at.y + v * s.s), q * s.s * (0.7 + 0.3 * a));
                Self::each(nx, ny, ox, oy, gap, c, q + gap, |i, x, y| {
                    let o = ss(gap * 0.55, -gap * 0.4, (x - c.x).hypot(y - c.y) - q) * a;
                    if o > 0.0 {
                        tr[i] = tr[i].max(lerp(tr[i], gap * 0.47, o * (0.3 + 0.7 * seen[i])));
                        tq[i] = lerp3(tq[i], lerp3(th.lo, th.mid, (0.75 - (y - c.y) / q * 0.5).clamp(0.0, 1.0)), o);
                    }
                });
            }
        }
        self.signs.retain(|s| s.t < SIGN[0] + SIGN[1] + SIGN[2]);
        // The body, lit from above, with larger dots along the back than at the edge.
        if self.empty {
            return;
        }
        let g = &self.g;
        let breath = if g.curl > 0.3 { 1.0 + (self.t * 1.7).sin() * 0.13 * g.curl } else { 1.0 };
        let (mut ax, mut ay, mut bx, mut by) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for p in &g.p {
            (ax, ay, bx, by) = (ax.min(p.x), ay.min(p.y), bx.max(p.x), by.max(p.y));
        }
        let mid = pt((ax + bx) / 2.0, (ay + by) / 2.0);
        Self::each(nx, ny, ox, oy, gap, mid, (bx - ax).max(by - ay) / 2.0 + 30.0 * g.k, |i, x, y| {
            let Some(e) = g.hit(x, y, gap * 0.62) else { return };
            let cov = ss(gap * 0.6, -gap * 0.25, e.d);
            if cov <= 0.0 {
                return;
            }
            let dep = (-e.d / e.w).clamp(0.0, 1.0);
            let light = (0.5 - (e.nx * 0.55 + e.ny * 0.83) * 0.62).clamp(0.0, 1.0);
            let m = seen[i] * g.glow;
            let z = light * 0.75 + dep * 0.32;
            let c = if !e.leg && spot(e.u, e.v, e.w / g.k) {
                th.spot
            } else if z < 0.5 {
                lerp3(th.lo, th.mid, z * 2.0)
            } else {
                lerp3(th.mid, th.hi, (z * 2.0 - 1.0).min(1.0))
            };
            let r = gap * lerp(0.20, 0.49, dep.powf(0.55)) * cov * breath;
            // Behind words it is calmer and still whole: the dots keep most of their size and wear the tone next to the ground, so
            // that the words over them can be read as well as everywhere else.
            let c = lerp3(th.lo, c, Self::lit(seen[i], soft));
            tr[i] = (tr[i] * (1.0 - cov * m)).max(lerp(b0[i], r, (0.5 + 0.5 * seen[i]) * g.glow));
            tq[i] = lerp3(tq[i], c, cov * (0.22 * g.glow + 0.78 * m));
        });
    }

    /// Dots rise quickly and fade slowly.
    fn ease(&mut self, dt: f32) {
        let (up, down, tint) = (1.0 - (-dt * 30.0).exp(), 1.0 - (-dt * 9.0).exp(), 1.0 - (-dt * 75.0).exp());
        let lit = Self::REST * 1.6;
        for i in 0..self.r.len() {
            let to = self.tr[i];
            self.r[i] += (to - self.r[i]) * if to > self.r[i] { up } else { down };
            self.q[i] = lerp3(self.q[i], self.tq[i], if to > lit { tint } else { down });
        }
    }

    fn crawl(&mut self, dt: f32) {
        let (w, h) = (self.w, self.h);
        for b in &mut self.bugs {
            b.t += dt;
            b.s = (b.s + dt * 3.0).min(1.0);
            if b.suck > 0.0 || b.still {
                b.v = 0.0;
                continue;
            }
            b.go -= dt;
            if b.go < 0.0 {
                b.run = !b.run;
                b.go = self.rng.between(0.6, 1.6);
                b.dh = self.rng.between(-1.4, 1.4);
            }
            b.v = lerp(b.v, if b.run { 46.0 } else { 0.0 }, 1.0 - 0.001f32.powf(dt));
            if b.run {
                b.h += b.dh * dt;
            }
            let m = 36.0;
            if b.at.x < m || b.at.x > w - m || b.at.y < m || b.at.y > h - m {
                b.h += norm((h / 2.0 - b.at.y).atan2(w / 2.0 - b.at.x) - b.h).clamp(-5.0 * dt, 5.0 * dt);
            }
            b.at = pt((b.at.x + b.h.cos() * b.v * dt).clamp(12.0, (w - 12.0).max(12.0)), (b.at.y + b.h.sin() * b.v * dt).clamp(12.0, (h - 12.0).max(12.0)));
            b.walked += b.v * dt * 0.34;
        }
    }

    // ---- drawing

    fn dot(out: &mut Vec<Dot>, x: f32, y: f32, r: f32, c: Rgb, a: f32) {
        if r >= 0.12 && a >= 0.01 {
            out.push([x, y, r, 0.0, c[0], c[1], c[2], a.min(1.0)]);
        }
    }

    fn foot(out: &mut Vec<Dot>, at: Pt, a: f32, side: f32, s: f32, c: Rgb, al: f32, grow: f32, fold: f32) {
        let (si, co) = (a + PI / 2.0).sin_cos();
        for (n, [u, v, r]) in MARK.iter().enumerate() {
            let u = u * side * fold;
            let v = if fold < 1.0 { v * (0.75 + 0.25 * fold) - (1.0 - fold) * 6.0 } else { *v };
            Self::dot(out, at.x + (u * co - v * si) * s, at.y + (u * si + v * co) * s, r * s * if n > 0 { grow } else { 1.0 }, c, al);
        }
    }

    pub fn draw(&mut self) {
        let mut out = std::mem::take(&mut self.out);
        out.clear();
        if self.r.is_empty() {
            self.out = out;
            return;
        }
        self.drawn += 1;
        let (gap, th, g) = (self.gap, self.theme, &self.g);
        let fs = g.k * 0.205;
        let clear = (fs * 44.0).powi(2);
        for j in 0..self.ny {
            for e in 0..self.nx {
                let i = j * self.nx + e;
                let (x, y) = (self.ox + e as f32 * gap, self.oy + j as f32 * gap);
                let mut r = self.r[i];
                if !self.empty && r < gap * 0.24 && g.glow > 0.3 && g.feet.iter().any(|f| (x - f.x).powi(2) + (y - f.y).powi(2) < clear) {
                    r *= 0.25;
                }
                Self::dot(&mut out, x, y, r, self.q[i], 1.0);
            }
        }
        if self.empty {
            self.out = out;
            return;
        }
        for p in &self.prints {
            let a = (p.t * 6.0).min(1.0) * (1.0 - p.t / PRINT_LIFE).max(0.0).powf(1.4) * 0.42 * (0.25 + 0.75 * p.seen);
            Self::foot(&mut out, p.at, p.a, p.side, fs, th.print, a, 0.86, 1.0);
        }
        for f in &g.feet {
            let l = if f.s < 1.0 { (f.s * PI).sin() } else { 0.0 };
            // Its toes may reach over a line that the foot itself stands beside.
            let toe = 9.0 * g.k;
            let seen = [(0.0, 0.0), (0.0, -toe), (0.0, toe), (-toe, 0.0), (toe, 0.0)].map(|(x, y)| self.seen_at(f.x + x, f.y + y)).into_iter().fold(1.0, f32::min);
            let (m, c) = ((0.16 + 0.84 * seen) * g.glow, lerp3(th.lo, lerp3(th.mid, th.hi, 0.45), Self::lit(seen, self.soft)));
            let grow = (1.0 - 0.26 * l) * (1.0 + 0.26 * (f.squash * PI).sin() * f.squash);
            Self::foot(&mut out, pt(f.x, f.y), f.a, f.side, fs * (1.0 + 0.10 * l), c, m, grow, 1.0 - 0.42 * l);
        }
        for b in &self.bits {
            let sway = (b.t * 21.0 - b.u * 0.9).sin() * (b.u - 10.0) * 1.5 * (1.0 - b.t / 1.7).max(0.0);
            Self::dot(&mut out, b.at.x - b.a.sin() * sway, b.at.y + b.a.cos() * sway, b.r * (1.0 - ss(1.4, 3.1, b.t)), b.c, 1.0 - ss(2.0, 3.2, b.t));
        }
        for b in &self.bugs {
            Self::insect(&mut out, b, g.k / 2.35, th.bug);
        }
        if g.tongue > 0.5 {
            let (s, k) = (g.snout(), g.k);
            let l = g.tongue * k;
            let m = (l / (3.4 * k)).round().max(1.0) as usize;
            let h = g.tongue_a.unwrap_or(g.h);
            for i in 1..=m {
                let d = l * i as f32 / m as f32;
                Self::dot(&mut out, s.x + h.cos() * d, s.y + h.sin() * d, if i == m { 1.9 } else { 1.05 } * k, th.tongue, 1.0);
            }
        }
        for (at, t) in &self.zz {
            let a = (t * 2.0).min(1.0) * (1.0 - t / 3.4).max(0.0);
            for i in 0..3 {
                let n = i as f32;
                Self::dot(&mut out, at.x + n * 4.1 * g.k + (t * 2.0 + n).sin() * 2.0, at.y - t * 15.0 - n * 4.2 * g.k, (0.8 + n * 0.75) * g.k * 0.9, th.mid, a);
            }
        }
        self.out = out;
    }

    /// An insect is made like a toe: a few dots in a row, and legs that step three and three.
    fn insect(out: &mut Vec<Dot>, b: &Bug, size: f32, c: Rgb) {
        let s = size * b.s * (1.0 - b.suck);
        let (si, co) = b.h.sin_cos();
        let mut p = |u: f32, v: f32, r: f32, a: f32| Self::dot(out, b.at.x + (u * co - v * si) * s, b.at.y + (u * si + v * co) * s, r * s, c, a);
        for i in 0..3 {
            for d in [1.0f32, -1.0] {
                let n = i as f32 - 1.0;
                let z = (b.walked * 3.0 + if i % 2 == 1 { PI } else { 0.0 } + if d > 0.0 { PI } else { 0.0 }).sin() * 2.4;
                p(n * 4.6 + 1.0 + z * 0.45, d * 6.8, 1.2, 0.95);
                p(n * 6.2 + 1.0 + z, d * 10.6, 1.5, 0.95);
            }
        }
        let w = (b.t * 7.0).sin() * 0.6;
        for (u, v, r) in [(12.5, 2.2, 0.9), (12.5, -2.2, 0.9), (15.6 + w, 4.0, 1.15), (15.6 - w, -4.0, 1.15)] {
            p(u, v, r, 0.9);
        }
        for (u, r) in [(-9.8, 5.0), (0.0, 3.8), (8.0, 3.1)] {
            p(u, 0.0, r, 1.0);
        }
    }

    /// Nothing but the breath of a sleeper: a slow clock will do.
    pub fn quiet(&self) -> bool {
        self.waves.is_empty() && self.bugs.is_empty() && self.bits.is_empty() && self.signs.is_empty() && self.g.curl > 0.97 && self.g.v == 0.0 && self.prints.is_empty()
    }
}
