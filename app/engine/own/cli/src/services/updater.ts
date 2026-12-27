export * as Updater from "./updater"

// jidai-code: the engine comes with the app and changes with it. The release would fetch OpenCode here and put it in our place.
import { Context, Layer } from "effect"

export class Service extends Context.Service<Service, {}>()("@opencode/cli/Updater") {}

export const layer = Layer.succeed(Service, Service.of({}))
