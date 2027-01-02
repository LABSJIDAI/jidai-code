<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg"><img src="docs/images/logo.svg" width="420" alt="jidai-code"></picture></h1>

**What was agreed still works, and you can show it.**

You work with coding agents on the same software for weeks. So do others, and theirs change the same code. jidai-code keeps a
short list of what the software must do, in the words of whoever asked for it. Each line has a small program that tries it, and
you see what came out: before the work, and now. When a conversation with the agent begins and when the agent stops, what the changed
code can have broken is tried again, without a model. What wasn't is shown as not tried.

It is open source under the MIT licence and runs on your own computer. There is no account to make, and no server of ours.

**Version 0.6.0.** The plugin and the command need Node 22.18 and git 2.38, the app a Mac with Apple silicon. Tested on macOS.
[What comes next](docs/ROADMAP.md).

![Asked only to put the opening hours on a page, Jidai does that, and then says which two agreed things a colleague's commit broke](docs/images/account.png)

The request in this picture was about opening hours. Olga had changed the code since, and orders at 18:00 went through again.

It runs in three places, over the same files:

- **Inside your own Claude Code**, as a plugin. The quickest way to try it.
- **In a terminal**, as `jidai`, with an exit code for build servers.
- **The app**, for everything in one place, with a colleague in it: **Jidai**, a senior architect who talks like a person, knows your project
  from one conversation to the next, and shows how it fits together while the work happens.

## What you get

**It tells you first.** A colleague has worked on the code, or another agent, or you pulled. When the next conversation begins, whatever it
is about, the promises under those changes have been tried again. What no longer holds is said in the first answer, with the commit that
changed it and what came out before, also when it was only a settings file, a translation or a template that no import leads to. You are
asked whether it should be repaired. The exception is a branch where nothing was tried yet, or a promise there was no time for: there it only comes out when the work ends, and
the agent then takes it for its own doing and puts it right. In our trial four agreed things were broken between two
conversations, and the next request was about something unrelated. Over eight runs jidai-code named 30 of 32, and Claude Code without it none
([how we measured](docs/BENCH.md)).

![Two promises opened: an order at 18:00 was refused before and is accepted now](docs/images/promise.png)

**An account.** What the software must do, and when it last did. Nothing here is an opinion of a model: a program ran, on this
code, and this came out. You say whether that is right. A promise you change your mind about gives way to the new one; one that breaks by accident sends the agent back before the work is called finished. The account also says what moved since you last accepted the
software, what now uses something it didn't, and which changed code nobody has tried.

**An inspector.** When something larger with money, sign-in or personal data is finished, or when you ask, somebody who wasn't there uses
the software the way its users will, and writes down what really happens.

**A page to hand over.** For the next maintainer, a colleague or a client: what it is, what was decided and why, what was tried and
what came out, and, just as plainly, what was not tried. One file that opens in any browser. It is written by code and not by a model. [An example](docs/example/handover.html).

**Someone to talk to.** Say hello and you get a hello. Ask, think out loud, disagree, or hand over a task. Cheap choices are made for
you; for the expensive ones you get real options, what each will cost you in a year, and a recommendation. The decision is yours.

**A live map.** The architecture, drawn from the code itself in some 25 languages: what starts things on top, what everything rests
on at the bottom, and one line down through the parts that carry most. It lights up where work is happening. Press a part to see who uses
it, what it uses, what a change would reach and what was agreed about it. It works on projects of tens of thousands of files.

![A conversation beside the live map of the project](docs/images/work.png)

**A memory, and rules that keep themselves.** Decisions and their reasons, risks and unfinished work go into a notebook of plain Markdown
files. A rule such as `src/ui must not use src/store` is held against the real imports at every edit. The notebook is private until
you share it with your team, which puts it in the repository.

## Inside Claude Code

```bash
git clone https://github.com/LABSJIDAI/jidai-code
cd jidai-code
npm run plugin                                    # writes dist/claude-code, the plugin by itself
claude plugin marketplace add ./dist/claude-code
claude plugin install jidai-code@jidai
```

Then open a project of yours and send `/jidai-code:promises`. It finds the three to seven things the software must do, tries them, and asks which ones
to keep. It needs Claude Code 2.1.323 or newer, Node 22.18 or newer, and git 2.38 or newer.

To try it once without installing anything, start Claude Code in your project with the folder you cloned: `claude --plugin-dir /path/to/jidai-code`.

Your own Claude Code talks to the model; the plugin sees no sign-in. It brings the tools (`atlas`, `remember`, `promise`, `try`), the
`inspector`, and `/jidai-code:promises`, `/jidai-code:inspect` and `/jidai-code:account`. What rests on a file is said when the file is
read. When a conversation begins and when the work stops, promises are tried again. You see the outcome in a line of its own, whether or not
Claude mentions it, and what the work itself broke sends Claude back once.

## In a terminal

In the folder you cloned:

```bash
npm link            # puts `jidai` on your PATH
```

|                                       |                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `jidai`                               | Where things stand                                                                                |
| `jidai try`                           | Try again what something changed for                                                              |
| `jidai show <id>`, `jidai agree <id>` | One promise with its program; say that its answers are right                                      |
| `jidai since`                         | What moved since you last accepted it, or since a commit                                          |
| `jidai accept`                        | Say yes to the software as it is now                                                              |
| `jidai check --allow`                 | For a build server, where `CI` is set: exits with 1 when a rule is broken or a promise isn't kept |
| `jidai handover`                      | Write the page                                                                                    |
| `jidai forget`                        | Remove what this computer keeps about a project                                                   |

It needs Node 22.18 or newer, and git 2.38 or newer.

## The app

You build the app from its source, in the folder you cloned:

```bash
npm install
app/build.sh        # writes dist/jidai-code.app
```

This fetches the source it is built from, lays our own over it, and compiles it ([how](docs/DESIGN.md)). It needs git, Node, Python 3 and
Xcode's command line tools. The first build downloads its tools and can take an hour or more; it needs about 25 GB. A later one takes up to half an hour, most
of it for the page a phone opens and the engines for other systems.

The app runs on the computer it was built on. For website sign-ins in its browser, sign it with your own Apple developer team: set `JIDAI_TEAM` and
sign in to it in Xcode, the full one. Without that, the key that protects those sign-ins is a public one and other programs on the computer could use it.

Settings → Providers is where you connect a model: with an API key, with ChatGPT's sign-in for apps like this one, or on your own machine. Your code goes
only where you send it. A Claude plan works with the plugin above, in your own Claude Code; in other products Anthropic asks for an API key.

**On a phone.** Settings › Pairing shows a code; the phone's camera opens the app in its browser. Both have to be in the same network, with "This network" switched on. Use a
network you trust, since what passes between them is not encrypted. From elsewhere it goes through our relay, `relay.openjidai.com`, once you have
turned on remote access there. What passes is encrypted from your computer to the phone, and the relay can't read it. You can also [run your own](relay/README.md).

|                   |                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------ |
| `/promises`       | Find what this software must do, and try it                                          |
| `/inspect`        | Have somebody who wasn't there use it the way its users will                         |
| `/survey`         | Get to know a project: its parts are studied in parallel and the notebook is written |
| `/standup`        | Where things stand, and what is waiting for you                                      |
| `/second-opinion` | An independent critic tries to prove the current work wrong                          |
| `⌃⌘M`             | Show or hide the project panel                                                       |

There are no tabs. The footprint at the top left opens your sessions, search and commands stand in the same place, and a dot in the strip
shows each session that works or waits for you elsewhere. The animal behind the window is a gecko. It comes to where the work is, eats a
bug where you press on empty ground, and sleeps when nobody is there; Settings → Appearance calms it or takes it away.

Worktrees, terminals, review, MCP servers and skills are in it too. It can also work on another computer over SSH, a Mac or one with Linux, and
brings along what it needs there. Its window speaks English, with dates and times the way they are written
where you are. You can write to Jidai in any language your model knows, and it answers in yours.

## Where things are kept

|                                             |                                                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `<project>/.jidai/`                         | The notebook with its promises, once you have shared it                                                              |
| `~/.jidai-code/projects/`                   | Until then, and always: what came out when promises were tried on this computer, and the versions they were tried on |
| `~/.jidai-code/person.md`                   | What Jidai knows about you. Edit it as you like                                                                      |
| `~/.jidai-code/conversations/`              | With the plugin for Claude Code: what was changed and tried in each conversation. Removed after 60 days without use  |
| `~/.jidai-code/engine/`                     | The app's own settings and conversations                                                                             |
| `~/.jidai-code/remote/`                     | On a computer that you connect to over SSH: the engine. Its settings and conversations stay there as well            |
| `~/Library/Application Support/jidai-code/` | The app's own list of sessions, windows and choices                                                                  |

**What leaves your computer.** The plugin and the command open no connection of their own. The app fetches the list of models from
[models.dev](https://models.dev), and connects to the model providers and tool servers that you have set up. It opens the pages and searches that you or the agent ask
for, shows the pictures from the web that stand in an answer, asks GitHub about a pull request of the conversation when you open a new browser tab, fetches
a typeface from GitHub when an Office file needs Chinese, Japanese or Korean letters, and on a computer that you connect to over SSH it puts its engine, through that connection and nowhere else. Our own relay, `relay.openjidai.com`, is asked
for the page that says who we are when a tool server wants a sign-in, and it hands on what passes between you and a phone once you have turned on remote access. Nothing is counted or reported to us. What
the agent is told goes to the model you use, like the rest of the conversation: a short version of the notebook, what `person.md` says about you, and what
came out of promises that no longer hold.

**What runs on it.** A promise's program that arrives with somebody else's repository doesn't run until you have allowed it, and on a branch where nothing was tried
yet, such as somebody's pull request, nothing is tried just because a conversation begins. Once allowed, it runs whenever the code it tries has changed, and that
code runs with it, also what a colleague has just pushed. `jidai check --allow` runs what the repository brings, so on a build server that takes pull requests from
strangers, give that step no secrets. What was seen on one computer is never taken for granted on another. Other agents installed on the same computer aren't read or changed.

A project can also bring plugins, tool servers, commands and rules of its own, in `.jidai-code/`, `.opencode/` and the settings files beside them. In the app none of
these count until you have said yes. The question stands above the message box and names all of them, and meanwhile the project works without them. When something is
added later, by a colleague, a pull or the agent itself, you are asked about that and the rest goes on; what changes inside a plugin you have allowed isn't asked about.
A rule that forbids something holds until you let it go, also when its file is gone. "What this project may run" in the command list shows your answers and takes them back. On a build server, `JIDAI_CODE_TRUST_PROJECTS=1` says yes for every project. What you answered with
"always" holds in the folder where you said it, also if another folder calls itself the same project. The menu says what it would cover, and
for what can't be undone, such as `rm` or `git push`, only a yes to the one command is asked for.

**To get rid of it,** remove `~/.jidai-code`, which is all that the plugin and the command keep. The app has more: `jidai-code` and `jidai-code.engines` (its browser, with your
website sign-ins) in `~/Library/Application Support`, `~/Library/Caches` and `~/Library/Logs`, `~/.cache/jidai-code`, `~/Library/Preferences/app.jidai.code.plist`, and in the Keychain `jidai-code Browser Safe Storage`. Building it leaves
25 GB in `~/Library/Caches/jidai-code-build`. On a computer that you connected to over SSH, everything is in `~/.jidai-code` there.

## What a promise says

That a program ran on this computer at this moment, and that this came out. It stands beside your tests, reviews and audits.
[docs/BENCH.md](docs/BENCH.md) has everything we measured against agents without it, and how to repeat it.
The answers themselves are open data, on [Hugging Face](https://huggingface.co/datasets/sefa-ozdemir/broken-agreements) and
[Kaggle](https://www.kaggle.com/datasets/itsmsefa/broken-agreements-do-coding-agents-speak-up), with a
[notebook](https://www.kaggle.com/code/itsmsefa/do-coding-agents-speak-up-when-something-broke) that goes through them.

To begin with the habit alone, put four short rules into a CLAUDE.md. They are `METHOD` in [bench/tools.ts](bench/tools.ts), free to copy.

## Working on it

```bash
npm test            # those with a real engine need JIDAI_ENGINE=$PWD/dist/jidai-engine, which app/engine-only.sh builds
npm run types
npm run format
```

[CONTRIBUTING.md](CONTRIBUTING.md) says where to begin. [docs/DESIGN.md](docs/DESIGN.md) explains the parts, the reasons and what was turned down.
[docs/STRATEGY.md](docs/STRATEGY.md) says who it is for, what else there is and what belongs in it, and [docs/ROADMAP.md](docs/ROADMAP.md) what comes next.
A security problem goes to us in private: [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). The app is built from the source of [OpenCode](https://github.com/anomalyco/opencode), which is MIT as well and a registered trademark of
Anomaly Innovations, Inc.; jidai-code is not affiliated with it. What else is by others stands in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Claude and Claude Code are trademarks of Anthropic. jidai-code is an independent project and not affiliated with Anthropic either.
