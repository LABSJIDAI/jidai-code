// What the panels know: one copy per project, asked for once and refreshed when something may have changed.
const ID = "jidai-code"
// How long a part stays lit after the agent last touched it.
const GLOW = 9
// Seconds until a failed question is asked again. For a moment after a project is first opened, the server half
// isn't there yet.
/** Whether a moment has come. One that is far away was set before the computer's clock was put back. */
const due = (at) => Date.now() >= at || at - Date.now() > 120_000
const SOON = 0.35
const LATER = 6.5
// How often a question is asked again while the server half is starting: for about half a minute.
const PATIENCE = 75
const starting = (message) => /unavailable|connection (failed|refused|reset)/i.test(message)
/** Without any connection the window itself says so, and a panel has nothing to add. */
const cut = (message) => /connection (failed|refused|reset)/i.test(message)
const reason = (e) => String((e && e.message) || e)

function create(ctx) {
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Workspace = ctx.GetService("Workspace")
  const changed = ctx.CreateSignal()
  const projects = {}
  const evidence = {}
  const activity = {}
  // The notebook is shared by all worktrees of a repository, so its changes are counted once for everything.
  let notes = 0
  // What a project may run is answered for a folder, and can count in several that are open.
  let trusts = 0
  let stopped = false
  ctx.Disposing.Connect(() => {
    stopped = true
  })
  const later = (seconds, run) =>
    task.delay(seconds, () => {
      if (!stopped) run()
    })

  function project(directory) {
    return projects[directory] || (projects[directory] = { answers: {}, waiting: {}, map: 0 })
  }

  async function call(directory, method, input) {
    const res = await Server.RpcAsync(ID, method, input || {}, { directory, timeout: 120 })
    if (!res.ok) throw new Error(res.error || `The server answered ${res.status}.`)
    const json = res.json || {}
    if (json.output !== undefined) return json.output
    return json.data && json.data.output !== undefined ? json.data.output : json
  }

  /**
   * The last answer, at once; a fresh one follows when it is out of date. Safe to call while drawing. `slot` names
   * what is asked for apart from details such as the width, so that the old answer stays up until the new one is here.
   */
  function read(directory, method, input, about, slot) {
    const p = project(directory)
    const key = `${method}:${slot === undefined ? JSON.stringify(input) : slot}`
    const ask = `${JSON.stringify(input)}:${about.includes("map") ? p.map : ""}:${about.includes("notebook") ? notes : ""}:${about.includes("trust") ? trusts : ""}`
    const have = p.answers[key]
    // While the server half is starting, everything that is drawn anew would ask again at once.
    const waits = have && have.again && !have.error && !due(have.again)
    const stale = !have || (!waits && have.ask !== ask) || (have.error && due(have.again))
    if (stale && !p.waiting[key] && Server.IsLive()) {
      p.waiting[key] = true
      task.spawn(async () => {
        const next = { ask, value: have ? have.value : null, error: "", again: 0, tries: 0 }
        try {
          next.value = await call(directory, method, input)
        } catch (e) {
          const message = reason(e)
          next.tries = (have ? have.tries : 0) + 1
          const soon = starting(message) && next.tries < PATIENCE
          // While the server half is starting, this is loading and not a failure.
          next.error = soon || cut(message) ? "" : message
          next.again = Date.now() + (soon ? SOON : LATER) * 1000
          if (!next.error) next.ask = ""
          later((soon ? SOON : LATER) + 0.05, () => changed.Fire())
        }
        delete p.waiting[key]
        if (stopped) return
        p.answers[key] = next
        changed.Fire()
      })
    }
    return {
      value: have ? have.value : null,
      error: have ? have.error : "",
      loading: !have || (!have.value && !have.error),
    }
  }

  function rootOf(sessionId) {
    let s = Sessions.Get(sessionId)
    for (let i = 0; s && s.parentId && i < 8; i++) s = Sessions.Get(s.parentId) || { id: s.parentId }
    return s ? s.id : sessionId
  }

  /** What was changed in a conversation, and what has been seen to work since. */
  function standing(sessionId, directory) {
    const e = evidence[sessionId]
    if ((!e || (e.again && due(e.again))) && Server.IsLive()) ask(sessionId, directory)
    return e ? e.value : null
  }
  function ask(sessionId, directory) {
    const before = evidence[sessionId]
    const mine = { value: before ? before.value : null, again: 0, tries: before ? before.tries : 0 }
    evidence[sessionId] = mine
    task.spawn(async () => {
      try {
        mine.value = await call(directory, "evidence", { sessionID: sessionId })
        mine.tries = 0
      } catch (e) {
        // Without the server half there is nothing to show, and the app works as it always did.
        const wait = starting(reason(e)) && ++mine.tries < PATIENCE ? SOON : LATER
        mine.again = Date.now() + wait * 1000
        later(wait + 0.05, () => changed.Fire())
        return
      }
      if (!stopped) changed.Fire()
    })
  }

  /** What is shown stays until the new answer is there. */
  function askAgain() {
    for (const id of Object.keys(evidence)) evidence[id].again = 1
  }

  let fading = false
  function fade() {
    if (fading) return
    fading = true
    later(1.5, () => {
      fading = false
      const now = Date.now() / 1000
      let live = false
      for (const id of Object.keys(activity))
        for (const f of Object.keys(activity[id]))
          if (now - activity[id][f].at > GLOW) delete activity[id][f]
          else live = true
      changed.Fire()
      if (live) fade()
    })
  }

  Server.OnEvent(`rpc.${ID}.changed`).Connect((event) => {
    const data = event.data || {}
    if (data.what === "evidence" && data.sessionID) {
      const s = Sessions.Get(data.sessionID)
      ask(data.sessionID, (s && s.directory) || event.directory || "")
      return
    }
    if (data.what === "trust") {
      trusts++
      changed.Fire()
      return
    }
    // The parts on the map have the names the notebook gives them.
    if (data.what === "notebook" || data.what === "promises") notes++
    // Whether a change does what was promised is seen when a promise is tried, whoever tried it.
    askAgain()
    // Trying a promise changes no code, so the map can stay as it is.
    if (data.what === "promises") {
      changed.Fire()
      return
    }
    for (const d of Object.keys(projects))
      if (data.what === "notebook" || !event.directory || event.directory === d) projects[d].map++
    changed.Fire()
  })
  Server.OnEvent(`rpc.${ID}.activity`).Connect((event) => {
    const d = event.data || {}
    if (!d.sessionID || !Array.isArray(d.files)) return
    const a = activity[d.sessionID] || (activity[d.sessionID] = {})
    const at = Date.now() / 1000
    for (const f of d.files) a[f] = { at, action: d.action, agent: d.agent }
    changed.Fire()
    fade()
  })
  // Whatever happened while there was no connection was missed.
  Server.Connected.Connect((live) => {
    if (!live) return
    notes++
    trusts++
    for (const d of Object.keys(projects)) projects[d].map++
    askAgain()
    changed.Fire()
  })
  // Edits by the person, in this app or another. They come in bursts, and each new map is a reading of the project.
  let settling = false
  Workspace.FileChanged.Connect(() => {
    if (settling) return
    settling = true
    later(2.5, () => {
      settling = false
      for (const d of Object.keys(projects)) projects[d].map++
      askAgain()
      changed.Fire()
    })
  })

  return {
    changed,
    version: () => changed.Version(),
    /** What is known by now about each conversation, without asking for more. */
    known: () => Object.keys(evidence).map((id) => [id, evidence[id].value]),
    call,
    standing,
    rootOf,
    map: (directory, focus) => read(directory, "map", { focus }, ["map"]),
    part: (directory, target, focus) => read(directory, "part", { target, focus }, ["map", "notebook"]),
    notebook: (directory) => read(directory, "notebook", {}, ["notebook"]),
    trust: (directory) => read(directory, "trust", {}, ["trust"]),
    account: (directory) => read(directory, "account", {}, ["map", "notebook"]),
    entry: (directory, id, kind) => read(directory, "entry", { id, kind }, ["notebook"]),
    /** Every project's open work. Any project can answer; a folder that is gone can't, so then the next is asked. */
    projects: (directories) => {
      let last = { value: null, error: "", loading: true }
      for (const d of directories) {
        last = read(d, "projects", {}, ["map", "notebook"])
        if (!last.error) return last
      }
      return last
    },
    /** What is being read or changed at this moment, by path. */
    glow: (sessionId) => activity[sessionId] || {},
  }
}

/** A path of the project as the app opens files: from the conversation's folder. Null when it lies outside. */
function openable(prefix, path) {
  if (!prefix) return path
  return path.startsWith(`${prefix}/`) ? path.slice(prefix.length + 1) : null
}

/** Puts words in the message box, after what is there already. */
function suggest(Composer, text) {
  if (Composer.IsEmpty()) Composer.SetText(text)
  else Composer.InsertText(` ${text}`)
  Composer.Focus()
}

module.exports = { create, openable, suggest }
