import { atlasTool } from "./atlas.ts"
import { promiseTool, tryTool } from "./promise.ts"
import { rememberTool } from "./remember.ts"

/** What Jidai can do that no other agent can, wherever it runs. */
export const TOOLS = [atlasTool, rememberTool, promiseTool, tryTool]
export type { Host, Tool } from "./tool.ts"
