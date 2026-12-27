import type { Context } from "./desk.ts"

/** The slash commands: things worth asking for often, said the way a person would ask them. */
export async function commands(ctx: Context) {
  await ctx.command.transform((all) => {
    const say = (name: string, description: string, words: (about: string) => string) =>
      all.add({
        name,
        description,
        execute: async (i) => {
          const text = `${words(i.prompt.text.trim())}\n\n(The app wrote this request from the /${name} command. Answer in the language this person uses with you.)`
          await ctx.session.prompt({ ...i.prompt, sessionID: i.sessionID, text, delivery: i.delivery })
        },
      })
    say(
      "survey",
      "get to know this project and write down how it works",
      (a) =>
        `Get to know ${a ? `this part of the project well: ${a}` : "this project well"}, so that you know it in every later conversation. Look at \`atlas\` first. Then send one \`surveyor\` to each part that matters, several at once, at most eight; skip generated, vendored and trivial parts and those the notebook already covers. When they are back, resolve anything they disagree on and${a ? "" : " write the overview in three short paragraphs: what this product is and who uses it; how a typical request or run flows through the parts; the ideas that shape the design. Then"} tell me in a short reply what you learned, what surprised you, and the one or two things you would look at first as its architect.`,
    )
    say(
      "standup",
      "where things stand and what is open",
      (a) =>
        `Where do we stand${a ? ` on ${a}` : ""}? Look at the notebook's open threads and risks, the recent commits and any uncommitted changes. Tell me in a few sentences what is in progress, what is waiting for me, and what you would do next. If a thread in the notebook turns out to be finished, close it.`,
    )
    say(
      "promises",
      "find what this software must do, and try it",
      (a) =>
        `Find out what this software must do for the people who use it${a ? `, above all about ${a}` : ""}, and try it. Look at the notebook, the README, the code and its tests for what they depend on: money, who may see what, dates and limits, data that must not be lost. Choose the three to seven things that would hurt most if they silently stopped being true. For each, use \`promise\` with status \`proposed\`, in words I would use myself, and see what comes out. Then tell me in a few sentences what works, what doesn't, what you could not try and why, and which of them you would hold us to.`,
    )
    say(
      "inspect",
      "have somebody who wasn't there use it the way its users will",
      (a) =>
        `Have ${a || "what was built or changed last"} looked at by somebody who wasn't there. Send \`inspector\` with what I asked for in my own words and where to look, not with your conclusion. When it is back, tell me plainly whether it does what I asked, what came out that I would not expect, and what nobody has tried.`,
    )
    say(
      "second-opinion",
      "have an independent critic try to prove it wrong",
      (a) =>
        `Get an independent second opinion on ${a || "the current uncommitted changes, or, if there are none, on the last thing we discussed"}. Ask \`critic\`, giving it the goal and where to look but not our conclusion. Then tell me what it found, what you agree with and what you do not, and what we should do.`,
    )
  })
}
