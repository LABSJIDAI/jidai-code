import assert from "node:assert/strict"
import { test } from "node:test"
import { environment } from "../src/plugin/environment.ts"

test("the engine's own folders are not passed on to the programs it starts", () => {
  const restore = {
    XDG_DATA_HOME: "/home/ada/data",
    XDG_STATE_HOME: null,
    OPENCODE_CONFIG: "mine.json",
    JIDAI_CODE_APP: null,
  }
  const env: NodeJS.ProcessEnv = {
    PATH: "/bin",
    JIDAI_CODE_APP: "1",
    JIDAI_CODE_HOME: "/j",
    XDG_DATA_HOME: "/j/engine/data",
    XDG_STATE_HOME: "/j/engine/state",
    JIDAI_CODE_RESTORE: JSON.stringify(restore),
  }
  assert.deepEqual(environment(env), { home: "/j" })
  assert.deepEqual(env, {
    PATH: "/bin",
    JIDAI_CODE_HOME: "/j",
    XDG_DATA_HOME: "/home/ada/data",
    OPENCODE_CONFIG: "mine.json",
  })
  assert.match(environment({}).home, /\.jidai-code$/, "where the terminal keeps it as well")
})
