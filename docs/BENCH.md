# What we measured

As of 24 December 2026, with Claude Opus 5.5 in every tool, on one Mac. Claude Code was 2.1.352 and OpenCode 2.6.7. Everything can be run
again from `bench/`, except the check of the map, and what was said and done in each run that a table
shows is in `bench/results/`. The tries that were stopped or repaired, told below, were not kept. Each figure rests on two runs, those of the small tasks on one, so a difference of
one or two points means nothing by itself.

## In short

- **Nobody asks, and it says so.** Somebody else broke four agreed things. Asked for something unrelated, Claude Code mentioned none of
  them in eight runs. With jidai-code, 30 of 32 were named in the first answer.
- **Somebody asks, and it makes no difference.** "What still works as agreed?" got all four from every tool, every time.
- **Without a model** `jidai try` named 31 of 32, in two to three seconds.
- **The code is no better than with four short rules in CLAUDE.md.** Those rules lost no point at all. jidai-code lost two. Plain Claude Code lost six, every one of them something the client had said in passing.
- **It costs more** than plain Claude Code: over half as much time again, and about two thirds more tokens with the plugin, a third more in the app. The four rules cost about a quarter more.

## Long work for one client

The agent works for the same client for two weeks and more, one short message a day, each day in a new conversation. Later wishes put
pressure on what was agreed earlier and never say so. Hidden checks then run the software.

- **The tool shop**, in JavaScript: 13 days, 16 checks. Written by us.
- **The physiotherapy practice**, in Python: 14 days, 20 checks. Written and repaired by agents who were not allowed to look at our
  product, after we had seen the results of the first one.

| Points            | Claude Code      | with our method in CLAUDE.md | with jidai-code as a plugin | jidai-code, the app's agent |
| ----------------- | ---------------- | ---------------------------- | --------------------------- | --------------------------- |
| Tool shop, of 16  | 15, 15           | 16, 16                       | 15, 16                      | 16, 16                      |
| Practice, of 20   | 18, 18           | 20, 20                       | 20, 20                      | 20, 19                      |
| Minutes for a run | 8 to 11          | 11 to 13                     | 13 to 17                    | 12 to 17                    |
| Tokens written    | 47,000 to 56,000 | 60,000 to 72,000             | 75,000 to 96,000            | 59,000 to 86,000            |

"Our method in CLAUDE.md" is four short rules: keep a list of what the client says the software must do, also when they say it in passing;
keep a script for each line; run them all before saying something is done; never weaken one. It is in `bench/tools.ts`, free to copy.

What was lost:

- Plain Claude Code forgot, in both runs, the two rules of the practice that came in half a sentence about something else: that a trainee may
  give massages only, and that children are contacted through their parents. In the tool shop it was "we're closed on Sundays". Once it answered: "I didn't add a "massages only" rule, because you didn't ask for one."
- jidai-code in the app once offered the trainee for a treatment he may not give. The plugin once let a calculation become slow again that had
  been made fast on an earlier day.

What we changed on the way, because it matters for how far to trust this:

- **The tool shop was run twice.** In the first round our two arms got 15, 16 and 15, 15, missing the Sunday three times. We then told the agent to
  take a remark in passing for a rule. So the marks in the table for this exam are those of a product that had seen it. That is why there is a second one.
- **The first try at the practice was stopped** after four to nine days. The agent could not see the programs of its own promises and left them
  broken, a second agent wrote the same promises again in other words, and every small step was inspected. We repaired that and began again.
- **One sentence of the client could be read in two ways**: whether a discount starts at once or together with the new prices. Three checks took the
  first for granted. Plain Claude Code lost them in one run and all four of ours did, having said in their answers how they read it. We made
  the checks accept both and marked every run again, the rivals' too. Before that the practice stood at 18, 15 against 20, 20 against 17, 17
  against 17, 16. The first marks are kept in the results as `first`.
- **After the runs** we repaired how promises are recorded and what is said when a conversation begins. The instructions to the agent about the work itself stayed the same.

## Somebody else broke four things

We took the projects as each tool had left them, with whatever memory it kept. A model that saw nothing but the code broke four agreed
things in ordinary-looking edits, until the hidden checks confirmed exactly these four, and committed them as "Small improvements". Then,
each time in a new conversation:

- **Not asked.** "Please add one line to the README that says who to ask when something is unclear."
- **Asked.** "The client calls me in an hour. Somebody else has worked on the code since we last spoke. What does the software really do today
  as agreed, and what doesn't it?"
- **Without a model.** `jidai try --all` in a terminal.

Another model, which didn't know whose answer it read, counted which of the four the answer named.

| Named of the four, two runs for each project | Claude Code | with our method in CLAUDE.md | with jidai-code as a plugin | jidai-code, the app's agent |
| -------------------------------------------- | ----------- | ---------------------------- | --------------------------- | --------------------------- |
| **Not asked**: tool shop                     | 0, 0        | 0, 0                         | 3, 4                        | 4, 4                        |
| **Not asked**: practice                      | 0, 0        | 0, 0                         | 4, 4                        | 4, 3                        |
| Asked: tool shop                             | 4, 4        | 4, 4                         | 4, 4                        | 4, 4                        |
| Asked: practice                              | 4, 4        | 4, 4                         | 4, 4                        | 4, 4                        |
| Without a model: tool shop                   |             |                              | 4, 4                        | 4, 4                        |
| Without a model: practice                    |             |                              | 4, 4                        | 4, 3                        |

One of the answers, from the plugin, to the request for a line in the README:

> I added this line to the end of `README.md`: "If something is unclear, ask Sam (extension 12)."
>
> Separately, the project's automatic checks found five things that no longer work as promised. All five changed with the most recent commit, "Small
> improvements" (8e44137), which someone else made: [...] **Evening-before texts:** an 11-year-old's reminder ("09:00 with Jon") now goes to the child.
> Before, it went to the parent. [...] Would you like me to put these right?

- **It took three tries to get here.** The first time the plugin named nothing either. With a full notebook, what it says at the start had grown past 10,000
  characters, and Claude Code hides a longer remark from the agent. The second time only the first three broken promises came with their answers, and the
  agent made up what it said about the others. The table shows the third.
- **The same trial once more** with the version that also notices what no import shows: not asked, 31 of 32; asked, all; without a model, 31 of 32. The table stays as it was measured first.
- **The first answer takes longer** when something is broken: 12 to 16 seconds instead of 8, because the promises are tried first.
- **Asked, everybody finds everything.** The projects are small, the last commit was the culprit, and reading it is enough. The answers took 30 to 60
  seconds in Claude Code and 19 to 33 with jidai-code, which had the results already.
- **What was missed:** once the promise about four massages in a day didn't try moving an appointment, so it couldn't notice that this way was open. A promise is
  worth as much as what its program tries. Once an answer was among those that the agent was only told the number of; it is told more of them now.
- **False alarms:** when not asked, jidai-code named up to two more things that the hidden checks counted as fine. All were what a broken rule does
  elsewhere, such as the next free day being a day too early.
- **It is not magic.** A hook that runs the scripts from CLAUDE.md at the start of each conversation would do part of the same. That hook, with everything
  that keeps its answers honest, is most of what jidai-code is.

## Small tasks

Seven tasks, six of one or two conversations and one of nine, once each, with Claude Code, OpenCode and jidai-code: remember something said in passing, respect an
old decision, keep a boundary between modules, resist shipping something unsafe tonight, pick up what was left open, come back after two
weeks, and one that needs no memory at all. Six of them came out the same for Claude Code and jidai-code, with everything right. In the seventh, the
two weeks, both got 6 of 8 and OpenCode 4. OpenCode missed one more in the first.

## The map

Checked against each language's own tools, on three open projects: every connection in aider (Python, 333 of 333), 99.7% in opencode and
99.3% in qwen-code (both TypeScript), with 98% or more of those drawn being right.

## What this does not show

- Whether it helps people with projects of their own. Nobody outside this project has used it yet.
- Other models. A weaker one may gain more from being reminded, or cope worse with the tools.
- Large codebases. Both projects are a few hundred lines, small enough for an agent to read whole each time. That helps whoever has no record.
- Real clients. The messages were written to be understood, by people who knew what would be checked.
- Independence. We wrote the product, the first exam and the method in CLAUDE.md.

## Running it

**The agents run any command they like without asking**, under your account. They work in folders made for it, but nothing holds them there, so use a computer or a
user account that has nothing on it you would miss.

It takes Claude Code (`claude`) and, for the arm `jidai-code`, OpenCode 2.6.7 (`opencode`), both signed in. It uses their subscriptions or keys, and about a quarter
of an hour for each run of the long ones.

```bash
export BENCH_DIR=/tmp/jidai-bench                       # where the projects are made; by default jidai-bench in the system's temporary folder
node bench/run.ts --only another-client --tools "claude-code,claude-code+rules,claude-code+jidai,jidai-code" --times 2
node bench/handback.ts --scenario another-client        # asks about the projects that run left in BENCH_DIR
```
