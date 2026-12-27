// jidai-code: a profile from a build before 0.3 has its database and data under the release's names. They get ours once, when the engine
// starts and before anything is opened. The old names then lead to the new ones, so that such a build still finds everything when it is
// opened again. Nothing is copied and nothing is deleted.
//
// The app has done the same with the settings and the folder where a running engine is registered (app/own/apps/desktop/src/jidai.rs).
import { Database } from "bun:sqlite"
import fs from "node:fs"
import path from "node:path"

const real = (file: string) => {
  const info = fs.lstatSync(file, { throwIfNoEntry: false })
  return info !== undefined && !info.isSymbolicLink()
}

function rename(from: string, to: string) {
  if (!real(from) || fs.lstatSync(to, { throwIfNoEntry: false })) return
  fs.renameSync(from, to)
  fs.symlinkSync(path.basename(to), from)
}

/** Closes the old database's side files into it. Waits a while for another engine to let go of it, and throws when it doesn't. */
function settle(file: string) {
  const until = Date.now() + 15_000
  while (true) {
    const database = new Database(file)
    try {
      // Leaving WAL needs the file for itself alone, writes everything into it and removes the side files.
      const mode = database.query("PRAGMA journal_mode = DELETE").get() as { journal_mode: string }
      if (mode.journal_mode === "delete") break
      throw new Error("the database is in use")
    } catch (cause) {
      if (Date.now() > until) throw cause
      Bun.sleepSync(250)
    } finally {
      database.close()
    }
  }
  fs.rmSync(`${file}-shm`, { force: true })
}

export function moved(database: string | undefined, data: string | undefined) {
  try {
    if (data) rename(path.join(data, "opencode"), path.join(data, "jidai-code"))
    if (database && path.basename(database) === "jidai-code.db") {
      const old = path.join(path.dirname(database), "opencode.db")
      if (real(old) && !fs.lstatSync(database, { throwIfNoEntry: false })) {
        settle(old)
        rename(old, database)
      }
    }
  } catch (cause) {
    // Better no engine than one that starts with an empty list of conversations while the old ones lie beside it.
    process.stderr.write(
      `jidai-engine: the profile could not be taken over: ${cause instanceof Error ? cause.message : cause}\n`,
    )
    process.exit(1)
  }
}

// Every command makes the data folder if it isn't there, so the old one has to have its new name before that. Only the service opens the
// database.
moved(process.argv.includes("serve") ? process.env.OPENCODE_DB : undefined, process.env.XDG_DATA_HOME)
