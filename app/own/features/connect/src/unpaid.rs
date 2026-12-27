//! Who has no provider yet and asks for a model is led to the window that connects one. The release offers its makers' free
//! models here, in a window of its own.
use opencode_ui::palette::Pal;
use rune::{Cx, El, KeyEvent, Tx};

use crate::ConnectHost;

pub fn open(host: &mut dyn ConnectHost, tx: &mut Tx) {
    crate::open(host, None, false, tx);
}

pub fn preview(_: &mut dyn ConnectHost) {}

pub fn close(_: &mut dyn ConnectHost, _: &mut Tx) {}

pub fn key(_: &mut dyn ConnectHost, _: &KeyEvent, _: &mut Tx) -> bool {
    false
}

pub fn layer<H: ConnectHost + 'static>(_: &H, _: &Pal, _: &Cx<H>) -> Vec<El> {
    Vec::new()
}
