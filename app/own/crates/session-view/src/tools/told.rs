//! A tool nobody drew a line for, an MCP server's or one of ours: what it did in one line, and when it's opened everything
//! it was told and everything it answered. Nothing is cut off that can't be read in full.
use opencode_kit::model::ToolStatus;
use rune::{El, col, text};

use super::{Call, Ctx, Display, Press, Trigger, body, busy, disclosure, key, output, output_len, trigger};
use crate::TimelineHost;
use crate::palette::Pal;
use crate::style::{TOOL_CODE, readable};

/// Longer answers are read a screenful at a time, in the reader a command's output has.
const LONG: usize = 4096;

pub(super) fn view<S: TimelineHost>(s: &S, p: &Pal, cx: Ctx, c: &Call) -> El {
    let told = c.summary().input.custom().is_some_and(|x| x.arg_count > 0);
    let answered = output_len(c);
    let opens = !busy(c.status, cx.live) && (told || answered > 0);
    let d = Display::of(s, cx, c, opens);
    let line = match crate::ours::plain(c.name, &c.payload.input()) {
        Some((title, subtitle)) => Trigger { title, subtitle, ..Default::default() },
        None => {
            let mut t = super::lists::generic_trigger(c.name, c.summary());
            t.title = t.title.replace('`', "").into();
            t
        }
    };
    let press = if opens { Press::Toggle(key(c.id)) } else { Press::None };
    disclosure(s, trigger(s, p, cx, c, d, line, press, None), d, || {
        let mut all = col().w_full().gap(8.0);
        if told {
            all = all.child(super::codemode::params(s, p, c));
        }
        if answered > 0 {
            let out = output(c);
            all = all.child(if answered > LONG {
                super::console::capped(super::console::output_view::<S>(p, cx.session, c.id, &out, true))
            } else {
                let ink = if *c.status == ToolStatus::Error { p.text } else { p.muted };
                col().key("answer").w_full().px(12.0).child(readable(p, text(out.trim_end().to_owned()).font(TOOL_CODE).color(ink).wrap_anywhere()))
            });
        }
        body(all, false, 2.0)
    })
}
