import { Rpc } from "@opencode/plugin"

const any = { type: "object", additionalProperties: true } as const
const obj = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object", properties, required, additionalProperties: false }) as const

/** What the panels in the app can ask, and what they are told as it happens. */
export const Contract = Rpc.define({
  id: "jidai-code",
  methods: {
    map: { input: obj({ focus: { type: "string" } }), output: any },
    part: { input: obj({ target: { type: "string" }, focus: { type: "string" } }, ["target"]), output: any },
    notebook: { input: obj({}), output: any },
    entry: { input: obj({ id: { type: "string" }, kind: { type: "string" } }, ["id"]), output: any },
    settle: {
      input: obj({ id: { type: "string" }, status: { type: "string" }, kind: { type: "string" } }, ["id", "status"]),
      output: any,
    },
    share: { input: obj({}), output: any },
    everywhere: { input: obj({ line: { type: "string" } }, ["line"]), output: any },
    evidence: { input: obj({ sessionID: { type: "string" } }, ["sessionID"]), output: any },
    projects: { input: obj({}), output: any },
    trust: { input: obj({}), output: any },
    answer: {
      input: obj(
        {
          folder: { type: "string" },
          /** Which programs and rules the person was shown. */ print: { type: "string" },
          yes: { type: "boolean" },
        },
        ["folder", "print", "yes"],
      ),
      output: any,
    },
    account: { input: obj({}), output: any },
    program: { input: obj({ id: { type: "string" } }, ["id"]), output: any },
    attempt: {
      input: obj({
        ids: { type: "array", items: { type: "string" } },
        /** The name of the program that the person has read and lets run here. */ allow: { type: "string" },
        sessionID: { type: "string" },
      }),
      output: any,
    },
    agree: { input: obj({ id: { type: "string" }, answers: { type: "string" } }, ["id", "answers"]), output: any },
    beside: { input: obj({ key: { type: "string" }, yes: { type: "boolean" } }, ["key", "yes"]), output: any },
    accept: { input: obj({ note: { type: "string" } }), output: any },
    handover: { input: obj({ risks: { type: "boolean" }, threads: { type: "boolean" } }), output: any },
  },
  events: {
    changed: {
      schema: { ...obj({ what: { type: "string" }, sessionID: { type: "string" } }, ["what"]), type: "object" },
    },
    activity: {
      schema: {
        ...obj(
          {
            sessionID: { type: "string" },
            files: { type: "array", items: { type: "string" } },
            action: { type: "string" },
            agent: { type: "string" },
          },
          ["sessionID", "files", "action"],
        ),
        type: "object",
      },
    },
  },
} as const)
