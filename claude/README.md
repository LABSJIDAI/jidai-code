# jidai-code

**What was agreed still works, and you can show it.**

You work with Claude on the same software for weeks. jidai-code keeps a short list of what that software must do, in your own words.
Each line, a promise, has a small program that tries it. When a conversation begins and when Claude stops, the promises that the changed
code can have broken are tried again, without a model, and you see what came out: before the work, and now. What wasn't tried is shown as
not tried.

It is open source under the MIT licence. There is no account to make. [The website](https://openjidai.com/code/) shows it at work, and the
[repository](https://github.com/LABSJIDAI/jidai-code) has the source, the reasons and what we measured.

## Before you begin

It needs Claude Code 2.1.323, Node 22.18 and git 2.38, or newer ones. It is tested on macOS.

## How to use it

Open a project of yours and send `/jidai-code:promises`. Claude looks for the three to seven things the software must do, tries them, and asks
which ones to keep. From then on it works by itself, and you can say new ones in passing: "an order after 18:00 must be refused".

|                        |                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `/jidai-code:promises` | Find what this software must do, and try it                                          |
| `/jidai-code:account`  | Where things stand, and what moved since you last accepted it                        |
| `/jidai-code:inspect`  | Have the `inspector`, an agent that wasn't there, use it the way its users will      |

Claude gets four tools with it. `atlas` answers from the real imports how the project fits together and what a change can reach. `remember` keeps
decisions, rules and risks in a notebook of Markdown files. `promise` writes down a promise with its program and runs it. `try` runs promises again.

## What it runs

- **One server for each conversation:** `node src/cli.ts mcp`, from the plugin's own folder. It has no packages to install.
- **Hooks that call this server.** They tell it that you sent a message, that a conversation was cleared or compacted, that Claude stopped, that Claude is about to run a
  command or edit a file, and that it ran a command, or read or edited a file. With that come the file's path, or the command and what it printed. This is how it knows what changed and what was tested.
- **git and `ps`.** git reads your project, and keeps earlier versions of it in a store of the plugin's own, so that a promise can be tried on the code from before the work. Your own repository's history and branches aren't touched. `ps` finds what a trial left running.
- **The program of a promise.** Claude writes it, for `node`, `python3`, `bash`, `ruby`, `php`, `deno` or `bun`, and it runs on your computer with your rights and your environment, not in a sandbox.
  It is stopped after 60 seconds at the latest. Once it is written, it runs again without a question whenever the code it tries has changed. A promise that arrives with somebody else's repository doesn't run until you have allowed it.
- **`/jidai-code:account`** runs `node src/cli.ts` and `node src/cli.ts since`, which print where things stand.

## What it sends and fetches

Nothing. The plugin opens no connection of its own, downloads nothing, and counts or reports nothing to us. What it tells Claude becomes part of your
conversation, like the rest of it: what the notebook says about the files at hand, what it knows about you from `person.md`, and what came out of the promises. The program
of a promise can reach whatever the software it tries reaches.

## What it keeps

|                                |                                                                                                       |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `~/.jidai-code/projects/`      | The notebook, what came out when promises were tried, and the versions they were tried on             |
| `~/.jidai-code/conversations/` | What was changed and tried in each conversation. Removed after 60 days without use                    |
| `~/.jidai-code/person.md`      | What it knows about how you like to work. Edit it as you like                                         |
| `<project>/.jidai/`            | The notebook with its promises, once you have chosen to share it with your team                       |

To get rid of all of it, uninstall the plugin and remove `~/.jidai-code`.

## Help

Questions and faults go to the [issues](https://github.com/LABSJIDAI/jidai-code/issues), a security problem to us in private
([how](https://github.com/LABSJIDAI/jidai-code/blob/main/SECURITY.md)).

Claude and Claude Code are trademarks of Anthropic. jidai-code is an independent project and not affiliated with Anthropic.
