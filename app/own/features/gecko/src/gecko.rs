//! The animal, in its own units: 100 long. The spine follows the head, and a foot stays where it
//! was put until the body has moved on.
use crate::math::{PI, Pt, Rng, TAU, lerp, norm, pt, ss};

pub const GAP: f32 = 5.0;
pub const NJ: usize = 20;
const SH: f32 = 5.0;
const HI: f32 = 9.5;
pub const WID: [f32; NJ] = [7.4, 10.6, 11.6, 10.0, 7.2, 7.0, 8.4, 9.4, 9.2, 7.8, 5.6, 4.7, 5.6, 5.9, 5.5, 4.7, 3.8, 2.8, 1.9, 1.0];

#[derive(Clone, Copy, Debug, Default)]
pub struct Foot {
    pub side: f32,
    pub joint: f32,
    forward: f32,
    lateral: f32,
    pair: usize,
    pub x: f32,
    pub y: f32,
    pub a: f32,
    from: [f32; 3],
    to: [f32; 3],
    /// 1 when it stands, below that while it swings.
    pub s: f32,
    /// The pads spread for a moment when it lands.
    pub squash: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Goal {
    pub at: Pt,
    pub speed: f32,
    pub near: Option<f32>,
    pub t: f32,
}

#[derive(Clone, Copy, Debug)]
struct Stand {
    h: f32,
    len: f32,
    off: f32,
}

#[derive(Clone, Debug)]
pub struct Gecko {
    pub k: f32,
    pub x: f32,
    pub y: f32,
    pub h: f32,
    pub v: f32,
    pub t: f32,
    pub p: [Pt; NJ],
    pub feet: [Foot; 4],
    pub limbs: [[f32; 4]; 4],
    pub goal: Option<Goal>,
    pub got: bool,
    stand: Option<Stand>,
    yaw: f32,
    pub yaw_to: f32,
    pub tail: f32,
    pub curl: f32,
    pub curl_to: f32,
    pub tongue: f32,
    pub tongue_a: Option<f32>,
    pub glow: f32,
    pub glow_to: f32,
    pub puff: f32,
    pub low: f32,
    pub twitch: f32,
}

pub struct At {
    pub x: f32,
    pub y: f32,
    pub a: f32,
}

impl Gecko {
    pub fn new(x: f32, y: f32, k: f32, h: f32, rng: &mut Rng) -> Gecko {
        let mut p = [Pt::default(); NJ];
        for (i, q) in p.iter_mut().enumerate() {
            *q = pt(x - h.cos() * i as f32 * GAP * k, y - h.sin() * i as f32 * GAP * k);
        }
        let foot = |side, joint, forward, lateral, pair| Foot { side, joint, forward, lateral, pair, s: 1.0, ..Foot::default() };
        let mut g = Gecko {
            k, x, y, h, v: 0.0, t: rng.between(0.0, 9.0), p,
            feet: [foot(1.0, SH, 8.0, 21.0, 0), foot(-1.0, SH, 8.0, 21.0, 1), foot(1.0, HI, -5.0, 20.0, 1), foot(-1.0, HI, -5.0, 20.0, 0)],
            limbs: [[0.0; 4]; 4], goal: None, got: false, stand: None, yaw: 0.0, yaw_to: 0.0, tail: 1.0, curl: 0.0, curl_to: 0.0,
            tongue: 0.0, tongue_a: None, glow: 1.0, glow_to: 1.0, puff: 0.0, low: 0.0, twitch: 0.0,
        };
        for i in 0..4 {
            let w = g.want(&g.feet[i], 0.0);
            let f = &mut g.feet[i];
            (f.x, f.y, f.a, f.from, f.to) = (w[0], w[1], w[2], w, w);
        }
        g.settle_limbs();
        g
    }

    pub fn at(&self, u: f32) -> At {
        let i = (u.floor().max(0.0) as usize).min(NJ - 2);
        let t = u - i as f32;
        let (a, b) = (self.p[i], self.p[i + 1]);
        At { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), a: (a.y - b.y).atan2(a.x - b.x) }
    }

    /// Where a foot would like to stand, `lead` further on.
    fn want(&self, f: &Foot, lead: f32) -> [f32; 3] {
        let s = self.at(f.joint);
        let (c, n) = (s.a.cos(), s.a.sin());
        let fw = (f.forward + lead) * self.k;
        let lat = f.lateral * f.side * self.k * (1.0 - 0.46 * self.curl);
        [s.x + c * fw - n * lat, s.y + n * fw + c * lat, s.a + f.side * if f.joint == SH { 0.72 } else { 1.95 }]
    }

    pub fn stands(&self) -> Option<f32> {
        self.stand.map(|s| s.h)
    }

    /// One step of time. `landed` hears of each foot that comes down.
    pub fn step(&mut self, dt: f32, mut landed: impl FnMut(&Foot)) {
        self.t += dt;
        let k = self.k;
        let mut sp = 0.0;
        if let Some(goal) = self.goal.as_mut() {
            let (dx, dy) = (goal.at.x - self.x, goal.at.y - self.y);
            let d = dx.hypot(dy);
            // A goal that can't be reached exactly counts as reached a little further off each moment.
            if d > goal.near.unwrap_or(9.0 * k) * (1.0 + (goal.t - 1.6).max(0.0) * 0.55) {
                sp = goal.speed * ss(0.0, 52.0 * k, d + 14.0 * k);
                let to = dy.atan2(dx) + (self.t * (3.0 + self.v / (8.0 * k))).sin() * 0.2 * (self.v / (40.0 * k)).min(1.0);
                let da = norm(to - self.h);
                let turn = (0.3 + self.v / (24.0 * k)) * dt;
                goal.t += dt;
                self.h += (da * dt * 5.0).clamp(-turn, turn);
                sp *= lerp(1.0, 0.42, ((da.abs() - 0.5) / 1.6).clamp(0.0, 1.0));
                self.got = false;
            } else {
                self.got = true;
            }
        }
        self.v = lerp(self.v, sp, 1.0 - if sp > self.v { 0.004f32 } else { 0.0004 }.powf(dt));
        if self.v < 0.6 * k && sp == 0.0 {
            self.v = 0.0;
        }
        self.curl = lerp(self.curl, self.curl_to, 1.0 - 0.25f32.powf(dt));
        self.glow = lerp(self.glow, self.glow_to, 1.0 - 0.1f32.powf(dt));
        self.puff = (self.puff - dt * 2.6).max(0.0);
        if self.curl > 0.02 || self.curl_to > 0.0 {
            self.stand = None;
        } else if self.v > 0.0 {
            self.x += self.h.cos() * self.v * dt;
            self.y += self.h.sin() * self.v * dt;
            self.yaw = 0.0;
            self.stand = None;
        } else {
            // Standing, only the neck turns.
            let q = self.p[4];
            let mut st = self.stand.unwrap_or_else(|| {
                let h = (self.y - q.y).atan2(self.x - q.x);
                Stand { h, len: (self.x - q.x).hypot(self.y - q.y), off: norm(self.h - h) }
            });
            if self.stand.is_none() {
                self.yaw = 0.0;
            }
            self.yaw = lerp(self.yaw, self.yaw_to, 1.0 - 0.02f32.powf(dt));
            let dir = st.h + self.yaw * 0.62;
            self.x = q.x + dir.cos() * st.len;
            self.y = q.y + dir.sin() * st.len;
            st.off *= 0.2f32.powf(dt);
            self.h = st.h + st.off + self.yaw;
            self.stand = Some(st);
        }
        self.follow(dt);
        self.walk(dt, &mut landed);
        self.settle_limbs();
    }

    fn walk(&mut self, dt: f32, landed: &mut impl FnMut(&Foot)) {
        let k = self.k;
        let far = (13.0 + (self.v / (24.0 * k)).min(6.0)) * k;
        let mut air = [false; 2];
        for f in &self.feet {
            air[f.pair] |= f.s < 1.0;
        }
        for i in 0..4 {
            let mut f = self.feet[i];
            f.squash = (f.squash - dt * 4.2).max(0.0);
            if f.s < 1.0 {
                f.s = (f.s + dt * (5.2 + self.v / (10.0 * k))).min(1.0);
                let e = f.s * f.s * (3.0 - 2.0 * f.s);
                f.x = lerp(f.from[0], f.to[0], e);
                f.y = lerp(f.from[1], f.to[1], e);
                f.a = f.from[2] + norm(f.to[2] - f.from[2]) * e;
                if f.s >= 1.0 {
                    f.squash = 1.0;
                    landed(&f);
                }
            } else {
                let w = self.want(&f, 0.0);
                if ((w[0] - f.x).hypot(w[1] - f.y) > far || norm(w[2] - f.a).abs() > 1.0) && !air[1 - f.pair] {
                    f.from = [f.x, f.y, f.a];
                    f.to = self.want(&f, (self.v / (6.5 * k)).clamp(0.0, 15.0));
                    f.s = 0.0;
                    air[f.pair] = true;
                }
            }
            self.feet[i] = f;
        }
    }

    fn follow(&mut self, dt: f32) {
        let (k, c) = (self.k, self.curl);
        self.p[0] = pt(self.x, self.y);
        let mut pa = self.h;
        for i in 1..NJ {
            let (a, b) = (self.p[i - 1], self.p[i]);
            let n = i as f32;
            let mut r = norm((a.y - b.y).atan2(a.x - b.x) - pa);
            if i > 10 {
                r += (self.t * 1.5 - n * 0.4).sin() * 0.010 * (n - 10.0) * if self.v > 0.0 { 0.5 } else { 1.0 };
                if i > 15 {
                    r += (self.t * 17.0 - n).sin() * 0.10 * self.twitch;
                }
            }
            let bend = if i < 4 { 0.20 } else if i < 11 { 0.30 } else { 0.335 };
            if c > 0.01 {
                r = lerp(r, bend, 1.0 - (-dt * c * 2.8).exp());
            }
            let lim: f32 = if i < 3 { 0.10 } else if i < 5 { 0.17 } else if i < 11 { 0.26 } else { 0.40 };
            let lim = lim.max(bend * c);
            r = r.clamp(-lim, lim);
            pa += r;
            self.p[i] = pt(a.x - pa.cos() * GAP * k, a.y - pa.sin() * GAP * k);
        }
    }

    /// Each leg's shoulder and elbow.
    fn settle_limbs(&mut self) {
        let k = self.k;
        for i in 0..4 {
            let f = self.feet[i];
            let s = self.at(f.joint);
            let out = if f.joint == SH { 5.0 } else { 5.2 } * f.side * k;
            let (sx, sy) = (s.x - s.a.sin() * out, s.y + s.a.cos() * out);
            let (dx, dy) = (f.x - sx, f.y - sy);
            let d = dx.hypot(dy).max(1e-3);
            let l = 12.4 * k;
            let h = (l * l - d * d / 4.0).max(0.0).sqrt();
            let b = if f.joint == SH { -1.0 } else { 1.0 } * f.side * 0.8;
            self.limbs[i] = [sx, sy, (sx + f.x) / 2.0 + dy / d * h * b, (sy + f.y) / 2.0 - dx / d * h * b];
        }
    }

    pub fn snout(&self) -> Pt {
        pt(self.x + self.h.cos() * 7.0 * self.k, self.y + self.h.sin() * 7.0 * self.k)
    }
}

/// How a point lies to the body.
#[derive(Clone, Copy, Debug)]
pub struct Hit {
    pub d: f32,
    /// Along the spine, in joints, and across it, from -1 to 1.
    pub u: f32,
    pub v: f32,
    pub w: f32,
    pub nx: f32,
    pub ny: f32,
    pub leg: bool,
}

impl Gecko {
    pub fn hit(&self, x: f32, y: f32, reach: f32) -> Option<Hit> {
        let k = self.k;
        let end = 10.4 + (NJ as f32 - 11.4) * self.tail.clamp(0.0, 1.0);
        let mut best = Hit { d: 1e9, u: 0.0, v: 0.0, w: 1.0, nx: 0.0, ny: 0.0, leg: false };
        for i in 0..NJ - 1 {
            let n = i as f32;
            if n >= end {
                break;
            }
            let (a, b) = (self.p[i], self.p[i + 1]);
            let (vx, vy) = (b.x - a.x, b.y - a.y);
            let q = (((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy).max(1e-6)).clamp(0.0, (end - n).min(1.0));
            let (dx, dy) = (x - a.x - vx * q, y - a.y - vy * q);
            let d = dx.hypot(dy);
            let mut w = lerp(WID[i], WID[i + 1], q);
            if self.tail < 1.0 && n + q > 9.5 {
                w *= ss(end + 0.6, end - 1.6, n + q) * 0.75 + 0.25;
            }
            w *= k * (1.0 + 0.10 * self.puff * (((n + q) / 6.0).min(1.0) * PI).sin() - self.low * 0.05);
            if d - w < best.d {
                let l = vx.hypot(vy).max(1e-3);
                best = Hit { d: d - w, u: n + q, v: (dx * vy - dy * vx) / l / w, w, nx: dx / w, ny: dy / w, leg: false };
            }
        }
        // A rounder nose.
        let (dx, dy, w) = (x - self.x - self.h.cos() * 1.6 * k, y - self.y - self.h.sin() * 1.6 * k, 8.2 * k);
        if dx.hypot(dy) - w < best.d {
            best = Hit { d: dx.hypot(dy) - w, u: 0.0, v: 0.0, w, nx: dx / w, ny: dy / w, leg: false };
        }
        for (n, l) in self.limbs.iter().enumerate() {
            let f = self.feet[n];
            for (a, b, w0, w1) in [([l[0], l[1]], [l[2], l[3]], 4.3, 3.1), ([l[2], l[3]], [f.x, f.y], 3.1, 2.2)] {
                let (vx, vy) = (b[0] - a[0], b[1] - a[1]);
                let q = (((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy).max(1e-6)).clamp(0.0, 1.0);
                let (dx, dy) = (x - a[0] - vx * q, y - a[1] - vy * q);
                let w = lerp(w0, w1, q) * k;
                let s = dx.hypot(dy) - w;
                if s < best.d - 1.2 * k {
                    best = Hit { d: s, u: f.joint, v: 2.0, w, nx: dx / w, ny: dy / w, leg: true };
                }
            }
        }
        (best.d < reach).then_some(best)
    }
}

const SPOTS: [[f32; 2]; 8] = [[1.1, 0.0], [3.3, 0.44], [3.3, -0.44], [5.5, 0.0], [7.1, 0.5], [7.1, -0.5], [8.7, 0.0], [10.3, 0.0]];

/// A tokay's spots: on the back, and bands on the tail.
pub fn spot(u: f32, v: f32, w: f32) -> bool {
    if u > 11.2 {
        return ((u - 11.2).rem_euclid(2.7) - 1.6).abs() < 0.42;
    }
    SPOTS.iter().any(|[a, b]| ((u - a) * GAP).hypot((v - b) * w) < 2.5)
}

pub fn turn(rng: &mut Rng) -> f32 {
    rng.between(0.0, TAU)
}
