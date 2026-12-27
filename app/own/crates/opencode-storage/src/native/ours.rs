//! jidai-code: the app's database under our name. Before 0.5 it was `opencode.sqlite`, and it gets its new name once, before anything opens it.
//!
//! Its content isn't touched: what stands beside it (`-wal`, the last changes that haven't been folded in yet) is renamed with it, which is all SQLite
//! asks for while nobody has it open. That nobody has is what the lease says (`lease.rs`), a lock every build of the app takes. While another copy of the
//! app runs, the old name is used once more, and the renaming waits for the next start. The old names then lead to the new ones, so that an earlier build
//! finds everything, and takes the same lease.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

const NAME: &str = "jidai-code.sqlite";
const BEFORE: &str = "opencode.sqlite";

/// The database of the app whose data is in `data`, renamed first where it still has its old name. The same answer for the life of the process.
pub fn database(data: &Path) -> PathBuf {
    static CHOSEN: OnceLock<(PathBuf, PathBuf)> = OnceLock::new();
    let (of, file) = CHOSEN.get_or_init(|| (data.to_owned(), choose(data)));
    if of == data { file.clone() } else { choose(data) }
}

/// The file whose lock says who has the profile.
pub fn lease_of(data: &Path) -> PathBuf {
    beside(&database(data), "-boot")
}

fn beside(file: &Path, end: &str) -> PathBuf {
    let mut name = file.as_os_str().to_owned();
    name.push(end);
    PathBuf::from(name)
}

fn real(file: &Path) -> bool {
    fs::symlink_metadata(file).is_ok_and(|m| m.is_file())
}

fn choose(data: &Path) -> PathBuf {
    let (old, new) = (data.join(BEFORE), data.join(NAME));
    if !real(&old) || real(&new) {
        return new;
    }
    let Ok(lease) = File::options().read(true).write(true).create(true).truncate(false).open(beside(&old, "-boot")) else { return old };
    // A copy that is just quitting lets go in a moment.
    let free = (0..20).any(|n| {
        if n > 0 {
            std::thread::sleep(Duration::from_millis(50));
        }
        lease.try_lock().is_ok()
    });
    if !free {
        return old;
    }
    if let Err(e) = rename(&old, &new) {
        eprintln!("jidai-code: could not rename {}: {e}", old.display());
    }
    // As far as it came: the database itself is renamed in one step, and whatever is beside it belongs to it under either name.
    if real(&old) { old } else { new }
}

fn rename(old: &Path, new: &Path) -> io::Result<()> {
    // The last changes first. Should this stop here, the next start goes on: the database still has its old name, and they are where it is going.
    if real(&beside(old, "-wal")) {
        fs::rename(beside(old, "-wal"), beside(new, "-wal"))?;
    }
    // Made anew by whoever opens the database.
    fs::remove_file(beside(old, "-shm")).ok();
    fs::rename(old, new)?;
    if real(&beside(old, "-handoff")) {
        fs::rename(beside(old, "-handoff"), beside(new, "-handoff")).ok();
    }
    fs::rename(beside(old, "-boot"), beside(new, "-boot")).ok();
    #[cfg(unix)]
    for end in ["", "-wal", "-boot"] {
        let link = beside(old, end);
        if let Err(e) = std::os::unix::fs::symlink(format!("{NAME}{end}"), &link) {
            eprintln!("jidai-code: an earlier build won't find {}: {e}", link.display());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jidai-ours-{}-{name}", std::process::id()));
        fs::remove_dir_all(&dir).ok();
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A database whose last change is still beside it, as after a crash.
    fn before(dir: &Path) {
        let live = dir.join("live");
        fs::create_dir_all(&live).unwrap();
        let db = Connection::open(live.join(BEFORE)).unwrap();
        db.execute_batch("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE t (x); INSERT INTO t VALUES (1), (2);").unwrap();
        for end in ["", "-wal", "-shm"] {
            fs::copy(beside(&live.join(BEFORE), end), beside(&dir.join(BEFORE), end)).unwrap();
        }
        fs::write(dir.join("opencode.sqlite-boot"), b"boot").unwrap();
    }

    fn rows(file: &Path) -> i64 {
        Connection::open(file).unwrap().query_row("SELECT count(*) FROM t", [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn a_new_profile_has_only_our_name() {
        let dir = folder("new");
        assert_eq!(choose(&dir), dir.join(NAME));
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    }

    #[test]
    fn nothing_is_lost_and_the_old_name_leads_there() {
        let dir = folder("old");
        before(&dir);
        assert_eq!(choose(&dir), dir.join(NAME));
        assert_eq!(rows(&dir.join(NAME)), 2);
        assert_eq!(rows(&dir.join(BEFORE)), 2);
        assert_eq!(fs::read(dir.join("opencode.sqlite-boot")).unwrap(), b"boot");
        assert!(!real(&dir.join(BEFORE)));
        // Once is enough.
        assert_eq!(choose(&dir), dir.join(NAME));
    }

    #[test]
    fn what_an_earlier_build_writes_afterwards_is_seen() {
        let dir = folder("back");
        before(&dir);
        choose(&dir);
        Connection::open(dir.join(BEFORE)).unwrap().execute("INSERT INTO t VALUES (3)", []).unwrap();
        assert_eq!(rows(&dir.join(NAME)), 3);
    }

    #[test]
    fn it_waits_while_another_copy_runs() {
        let dir = folder("busy");
        before(&dir);
        let held = File::open(dir.join("opencode.sqlite-boot")).unwrap();
        held.lock().unwrap();
        assert_eq!(choose(&dir), dir.join(BEFORE));
        assert!(real(&dir.join(BEFORE)) && real(&dir.join("opencode.sqlite-wal")) && !dir.join(NAME).exists());
        drop(held);
        assert_eq!(choose(&dir), dir.join(NAME));
        assert_eq!(rows(&dir.join(NAME)), 2);
    }

    #[test]
    fn stopped_half_way_it_goes_on_the_next_time() {
        let dir = folder("half");
        before(&dir);
        fs::rename(dir.join("opencode.sqlite-wal"), dir.join("jidai-code.sqlite-wal")).unwrap();
        assert_eq!(choose(&dir), dir.join(NAME));
        assert_eq!(rows(&dir.join(NAME)), 2);
    }
}
