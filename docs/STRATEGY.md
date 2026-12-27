# Strategy

As of 24 December 2026. jidai-code is an open source project under the MIT licence, and nothing about it is for sale. This page says
what it is for, what else there is, what belongs in it, and how to tell whether it is good. What is missing is in [ROADMAP.md](ROADMAP.md).

## In one sentence

**What was agreed still works, and you can show it.**

It tells you when it no longer does, before you ask.

It keeps a short list of what the software must do, in the words of whoever asked for it. Each line, a _promise_, has a small program
that uses the software and shows what came out: before the work, and now. When a conversation with the agent begins, the promises whose code
has changed are tried again without a model, whoever changed it, and what no longer holds is said in the first answer. When the agent stops,
those that its own changes can reach are tried again. At any other time `jidai try` does it.

## Who it is for

People who work with coding agents on the same software for weeks, and who are not alone in changing it:

- **A developer** whose project passes through many conversations, several agents and a few colleagues.
- **A maintainer** who takes in work by others and wants to know what it did to things settled long ago.
- **Somebody who directs agents and doesn't read the code.** They can't judge a diff. They can judge "an order at 18:00 was refused before
  and is accepted now".

It is not for a prototype that is thrown away next week. Nor is it needed where a good test suite says in plain words what was agreed,
runs after every change, and somebody reads what it says.

## Why so narrow

Another coding agent would be one of dozens, and three of the things this project was first proud of are easy to have elsewhere: a memory,
which most agents have built in by now, an agent with a name, and a map of the code. They stay, because they make it good
to work with. They are not the reason to choose it.

What is still hard is knowing what an agent's work did to everything that was already settled:

- 37% of 435 agent work reports held at least one false or unsupported claim ([2611.25760](https://arxiv.org/abs/2611.25760)).
- In long chains of requests, 38.5% of first failures were of this kind: the new work was right, and something from before had broken. A
  clean run of the agent's own tests hardly helped: the hidden check then failed 8.3% of the time, against 8.6% overall
  ([2611.02207](https://arxiv.org/html/2611.02207)).
- When we broke four agreed things and asked for something unrelated, Claude Code without jidai-code mentioned none of them in eight runs,
  four of them with our method in its CLAUDE.md ([BENCH.md](BENCH.md)).

## What else there is

We are not the first with any single part of this. Two passes over some thirty projects on 24 December 2026, the second one trying to prove
the first wrong, found every part somewhere. These come closest. The right column is what their own documentation and source didn't show us; if
it is wrong, please tell us.

| Project                                                                                                                                                                                                                                           | What it already does                                                                                                                                                | What we did not find in it                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [100x Engineer Skill](https://github.com/DeadInternetStudios/100x-engineer-skill), MIT                                                                                                                                                            | A ledger of sentences that must stay true, each with a command. A row goes stale when its code changes. A check counts only after it has caught a planted bug       | It flags a stale row and refuses to finish the work until it has been run, but the agent or a person has to run it. Nothing is said when another conversation begins |
| [Reticle](https://github.com/reticlehq/reticle), Apache-2.0                                                                                                                                                                                       | Statements about the product, and journeys through the real app that are replayed without a model, those that cover edited files among them                         | Somebody has to start the replay. The person agrees with the statement and not with the answers                                                                      |
| [Purlin](https://github.com/rlabarca/purlin), MIT                                                                                                                                                                                                 | One-line rules, each tied to a test. Says what changed since which commit, and keeps a person's signature                                                           | Nothing runs by itself. Results are pass or fail                                                                                                                     |
| [claims](https://github.com/0xdiid/claims), MIT                                                                                                                                                                                                   | What a product promises, as a tree, with probes of the running system                                                                                               | Probes run when asked for, and only their exit code is kept                                                                                                          |
| [codex-spec](https://github.com/shenli/codex-spec), Apache-2.0                                                                                                                                                                                    | Criteria with commands. Keeps what came out, and a person's approval of it that lapses when the code changes                                                        | It doesn't try again by itself, and any change to the source expires everything                                                                                      |
| [spec-gates](https://github.com/schwichtgit/spec-gates), MIT                                                                                                                                                                                      | Runs the acceptance blocks of finished features again, without a model, whenever the agent stops and at every commit                                                | It needs Spec Kit, runs all of them, and doesn't set the answers from before beside those from now                                                                   |
| [aiDimag](https://github.com/AiDimag/aidimag), MIT                                                                                                                                                                                                | Statements about a codebase, checked again after every pull, and a briefing on what went stale                                                                      | It is about the code more than about what users get. No answers from before and now                                                                                  |
| [Stays Fixed](https://github.com/asadev/staysfixed), MIT                                                                                                                                                                                          | Uses the old and the new build and shows both answers                                                                                                               | No list of what was asked for                                                                                                                                        |
| [stillworks](https://github.com/valmirjunior2109-spec/stillworks), MIT                                                                                                                                                                            | Journeys through a web app as small programs, run again without a model at every change of a file while it is open, when Claude finishes, and for each pull request | Web apps only. No answers from before beside those from now, and nothing is said when another conversation begins                                                    |
| [FitNesse](https://github.com/unclebob/fitnesse), CPL, and [Cucumber](https://cucumber.io/docs/), MIT                                                                                                                                             | Requirements people can read, run against the software. FitNesse can put two old results side by side                                                               | Somebody has to run them, and they don't talk to an agent                                                                                                            |
| [ApprovalTests](https://github.com/approvals/ApprovalTests.Python), Apache-2.0                                                                                                                                                                    | A person approves an output, and the test fails when it comes out differently                                                                                       | Its unit is the name of a test and not what somebody asked for. When to run is left to the test runner                                                               |
| [pytest-testmon](https://github.com/tarpas/pytest-testmon), MIT                                                                                                                                                                                   | Learns what each test rests on by watching it run, and repeats only those                                                                                           | Python tests, by name                                                                                                                                                |
| [Momentic](https://momentic.ai/docs/get-started/how-momentic-works.md), [Meticulous](https://app.meticulous.ai/docs/concepts/architecture-overview), [TestSprite](https://www.testsprite.com/use-cases/en/regression-testing-ai-code), commercial | Choose or replay tests of the real app for each pull request, unasked, and show what differs                                                                        | They need an account. They speak in the pull request, or to an agent that asks them                                                                                  |

What we did not find in one place is the whole of it: the asker's words, a program that uses the software, answers from before and now, a yes
about those answers that lapses when they change, and all of it said at the start of a conversation about something else. That is a
combination and not an invention. It is only worth using if it is done well.

Two of their ideas are better than ours and worth taking over: a check that must first catch a planted bug (100x Engineer Skill), and learning what a
check rests on by watching it run (pytest-testmon). Ours goes by the files a promise names,
and by imports.

## What belongs in it

The simplest alternative is free and good: four short rules in a CLAUDE.md that tell the agent to write down what was agreed, keep a script
for each line and run them all before it says "done". For the code itself they did as well as anything we built. **That text is what
jidai-code has to be better than.** There are four things it can't do, or does only by
halves. Only the first has been measured:

1. **Speak up** before anybody asks.
2. **Show the answers** from before beside those from now.
3. **Say without an agent what still counts.** The scripts of that text can be run in a terminal or on a build server too, but they don't
   know when each thing was last tried and what has changed since.
4. **Hold when the agent forgets**, or takes a short cut. The design is made for this; in our own trials the text lost no point.

A new feature has to serve at least one of the four. What we leave to others:

- **The agent itself.** Models, sign-ins, editing and permissions come from the app's engine or from Claude Code.
- **Test runners.** Promises stand beside a test suite and don't replace it. There are few of them, and they are about what somebody asked for.
- **Security and compliance.** It is not an audit.
- **A service.** No account, no telemetry, and no server of ours. Results are kept on the computer that tried them. What the agent is told about them goes to
  its model, like the rest of the conversation.

## What we say, and what we never say

We say: tried on this day, on this code, and this came out. Not tried since. Nobody has tried this.

We never say verified, secure, guaranteed or first, or that agents write better code with it.

## What it is made of

| Part                                                        | What it is for                                                          | Where it runs                                                   |
| ----------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| The core (`src/`): promises, versions, map, rules, notebook | everything below                                                        | macOS. It needs Node 22.18 and git, but no model and no sign-in |
| Plugin for Claude Code                                      | people who keep the agent they have                                     | inside their own, unmodified Claude Code                        |
| `jidai` in a terminal, with an exit code                    | build servers, and people without an agent                              | the same as the core                                            |
| The desktop app                                             | everything in one place, with Jidai to talk to                          | macOS on Apple silicon                                          |
| The page to hand over                                       | whoever takes the software over or has to accept it, installing nothing | any browser                                                     |

The plugin and the command come first. Nobody has to change their program for them, and sign-in, updates and the agent they are used to stay
with it. The app shows the whole idea and is there for those who build it.

## How to tell whether it is good

| Question                                               | What we want                                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Does it speak up unasked?                              | nearly everything that broke is named in the first answer, also what no import leads to |
| Does it cry wolf?                                      | nothing is named that is fine                                                           |
| Does it cost more than it gives?                       | no more than the four rules do                                                          |
| Does it work on a project it has never seen?           | in seven of ten open projects, a first list within an hour                              |
| Does it work on a large project?                       | speaking up doesn't hold up the first answer noticeably                                 |
| Does it work anywhere else than on one Mac?            | the tests pass on Linux and Windows                                                     |
| Does somebody who didn't build it keep it switched on? | after a month, yes                                                                      |

What was measured of this stands in [BENCH.md](BENCH.md), with how it came about.

The last row decides. If people switch it off, or if a hook of ten lines and the four rules turn out to be enough for them, the honest thing is
to say so in the README and point there. The same goes for the day when Claude Code does this by itself.

## Risks we know of

- **A program written by the model that wrote the code can share its mistake.** That is why the person sees answers and not a mark, why the
  version from before is tried as well, and why the agent is told to send an inspector who was not there when something larger with money, sign-in
  or personal data is finished.
- **What the app is built from moves fast**: from 2.2.3 to 2.6.7 in eight weeks. Taking a release over means building the app again, and the
  interface its panels use is still called experimental.
- **A map of the code doesn't show everything.** Software also breaks through a price list, a template or code that is loaded by a name. When
  such a file changes, the promises that it doesn't seem to touch are tried as well, as far as a few seconds go. What is left: a change in code
  that other code imports, and that leads to no promise by any import, is counted and shown but not tried when a conversation begins. `jidai try`
  does try it.
- **Our trials are ours.** We wrote the product and one of the two exams. Trials by others, on real projects, would be worth more than anything we
  can add ourselves.
