//! Where the words on the screen are, line by line, read off the letters of the last frame.
use rune::render::{Instance, Kind};

/// Letters of one line stand side by side, no further apart than two words. In window points, as x, y, width, height.
const APART: f32 = 14.0;

/// Joins letters, in the order they are painted in, to pieces of lines. They come as left, top, right, bottom.
pub fn join(letters: impl Iterator<Item = [f32; 4]>, out: &mut Vec<[f32; 4]>) {
    out.clear();
    let mut line: Option<[f32; 4]> = None;
    for l in letters {
        match &mut line {
            Some(a) if l[1] < a[3] && l[3] > a[1] && l[0] < a[2] + APART && l[2] > a[0] - APART => {
                *a = [a[0].min(l[0]), a[1].min(l[1]), a[2].max(l[2]), a[3].max(l[3])];
            }
            _ => out.extend(line.replace(l).map(whole)),
        }
    }
    out.extend(line.map(whole));
}

/// To whole points: a letter that moves by less changes nothing.
fn whole(a: [f32; 4]) -> [f32; 4] {
    let (x, y) = (a[0].floor(), a[1].floor());
    [x, y, a[2].ceil() - x, a[3].ceil() - y]
}

/// The letters that can be seen, in window points. `scrolled` says by how much something is moved, and where it ends.
pub fn letters(all: &[Instance], scrolled: impl Fn(u16) -> Option<([f32; 2], [f32; 4])>, scale: f32) -> impl Iterator<Item = [f32; 4]> {
    all.iter().filter(|i| i.kind() == Some(Kind::Glyph)).filter_map(move |i| {
        let [x, y, w, h] = i.rect;
        let mut r = [x.max(i.clip[0]), y.max(i.clip[1]), (x + w).min(i.clip[2]), (y + h).min(i.clip[3])];
        if let Some(([dx, dy], end)) = Some(i.spatial_id()).filter(|n| *n != 0).and_then(&scrolled) {
            r = [(r[0] + dx).max(end[0]), (r[1] + dy).max(end[1]), (r[2] + dx).min(end[2]), (r[3] + dy).min(end[3])];
        }
        (r[2] > r[0] && r[3] > r[1]).then(|| r.map(|v| v / scale))
    })
}
