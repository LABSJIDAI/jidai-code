# How jidai-code is designed

jidai-code keeps a short list of what the software must do and tries it again when the code has changed. It runs as a plugin, as a
command, and as an app with a colleague in it: Jidai, a senior software architect who knows the project, talks like a person,
and shows evidence for what they claim. This page says what the parts are, why they are shaped this way,
and what was turned down.

## The idea

A strong model already writes good code. What it lacks between two conversations is what makes a senior colleague
valuable: knowing what was agreed, noticing when it stops being true, and saying so before anybody asks.

| What a colleague has                                            | What gives it to Jidai                                 |
| --------------------------------------------------------------- | ------------------------------------------------------ |
| A sense of what must never stop being true                      | **promises**, tried again when the code moves          |
| A picture of how the system fits together                       | the **atlas**, computed from the code itself           |
| Memory of what was decided, and why                             | the **notebook**, with **rules** that check themselves |
| The habit of checking before saying "done"                      | the **evidence** of each conversation                  |
| Judgement about when to just do it and when to stop and discuss | the **prompt**, and nothing else                       |

The last row is deliberate. There is no workflow engine: no phases, no gates, no router that classifies a message.
A greeting gets a greeting because the person at the other end understands what a greeting is. Code supplies facts;
the model decides what to do with them.

## The parts

```
 gui/ ── RPC ── src/plugin/  ┐                        ┌ project.ts    one open project: atlas and notebook joined
 the app's panels            │                        │ atlas/        scan → resolve → graph → areas → layout
                             │   tools/  what an      │ notebook.ts   what was promised, decided and learned
 claude/ ────── src/mcp.ts   ├── agent can do         ├ trials.ts     tries promises, and what the answers still say
 Claude Code's hooks         │   watch.ts follows     │ versions.ts   the project as it was at some moment
                             │   its work             │ rules.ts      rules held against the real imports
 a terminal ─── src/cli.ts   ┘                        │ evidence.ts   what was changed, and what ran since
                                                      └ since.ts      what moved since the last yes
```

Everything on the right knows nothing about the program it runs in. The app, Claude Code and the terminal each get a thin
layer that says what happened in that program's words.

### Promises (`src/trials.ts`, `src/tools/promise.ts`)

A promise is a note: what the software does, in the person's words; why; the files that make it true; and a program that
tries it. The program prints one line for each thing it tried: what, what came out, and whether that is right.

- **The person judges answers.** An agent writes the program and may misunderstand. A green mark would hide that; "Order at
  18:00: accepted" doesn't. So the answers are always shown, those from the version before the work beside those from now. When
  the person says "that's right", it is about exactly these answers, and lapses when they change. No tool can say it for them.
- **A run is about a version.** With each run goes the project as it was, uncommitted work included. What is known now is worked
  out by comparing: when one of the promise's own files differs, it was _not tried since_. Those are read from the disk itself, because git doesn't look at what it ignores, at submodules or behind links. When only other files differ, that is
  said beside it, those that are connected by name and the rest by number, because a map of the code can't see
  everything. After going back to an earlier version its answers count again: the answer about exactly this code is the answer, whenever it was given.
- **Neither side can be changed under an old answer.** The words and the program are part of what was tried.
- **Three outcomes.** It does it, it doesn't, or it couldn't be tried. A busy port is the third, and doesn't make a promise look
  broken. But when the code has changed and the software now crashes, an earlier answer says nothing any more: then it stands as
  _could not be tried with the code as it is now_. A "doesn't" is tried twice before it is believed.
- **A yes from before never covers up a later no**, a line without an answer counts as "not so" (what is `undefined` is left out by
  JavaScript, and that is just what broken software answers), and a failure stays one when its files change.
- **Seen on one computer.** Results are never in the shared notebook, so a repository can bring promises and not the claim that
  they are kept.
- **No foreign promise runs unasked.** Its program runs here only when it was written here or the person allowed it, exactly as it is, and what runs is a copy of the text that was allowed, in a folder of its own.
  One that reaches outside, such as sending a mail, only ever runs when the person asks for it.

**When a conversation begins** (`src/welcome.ts`), what somebody else's change can have broken is tried again, and the agent is asked
to pass on what no longer holds: what came out, what came out before, and what changed between the last time it held and the first time it
didn't. Whoever committed after that is not named, and nobody is when there are too many to name them all. This is the moment
that matters most. Asked directly, any good agent finds out what is broken; what nobody does is ask. It is given nine seconds and
says what it didn't get to. It happens only on branches where something was tried on this computer before, because trying a promise
runs the project's code, and somebody's pull request may be checked out only to be read. What was found broken when a conversation began isn't held against the work in it, also when it is picked up again days later: the person decides. What couldn't be tried then is, because nothing was tried on that branch before or because the nine seconds were over.

**When an agent stops**, the watch tries again what its changes can have affected. That takes no model. If something is wrong, the
agent hears about it once for each time the person has spoken, all of it in one message. Everything else stands where the person
can see it.

**What no import shows.** Software also breaks through a price list, a translation, a template, or code that is loaded by a name. The map can't
follow those, and two things make up for it:

- A file that code names in a string, `"config/hours.json"`, is connected with that code. A comment doesn't count, and neither does a name that
  fits several files.
- When a file changes that the map can't follow at all, because it is no code or because nothing but a test imports it, the promises that it
  doesn't seem to touch are tried as well: for at most five seconds when a conversation begins, and for a tenth of the time the work took when it
  ends. Those that have waited longest go first, and what was not reached is said. On 60 real commits of opencode this happened in 11, and
  the beginning then took about four seconds longer.

Trying more means more occasions to blame somebody wrongly, which is worse than saying nothing. So:

- A break is only held against the work when the version from before it was tried and could do it, and nobody else changed anything that can
  matter. Else the person hears that it broke, and that it is not known whose change it was.
- No answer is not a no. When there is none, the earlier version is tried as well, and then this one once more. Only when that one answers
  and this one still doesn't is it the software. Otherwise a port was in use or a service was down, and nothing is recorded.
- The cause is everything that changed between the last yes and the first no, whichever way it is connected, with the commits. When that is
  too much to name, nobody is named.

A change in code that other code imports, and that leads to no promise, is counted and shown and not tried.

### Versions (`src/versions.ts`)

A git store of its own, in the notebook's private folder, with the project as its work tree. An earlier version runs with a copy of the
local data that git ignores, never on the data itself; when that is too much to copy, there is no "before". Files too large to keep
are left out, and their size and date noted, so that a change to them is seen. It borrows the objects the
project's repository already has. The repository itself, its index and its branches are never touched, and a folder without git has
versions too. On a project of 18,000 files, taking one takes about a tenth of a second.

### Rules (`src/rules.ts`)

`src/ui must not use src/store except src/ui/legacy.js`, and a few more forms. The language is small so that a person can read
a rule, and so that one that arrives with a repository can do nothing but be true or false. What broke a rule on the day it was
written is remembered; afterwards only what is new is reported.

### Atlas (`src/atlas`)

- **scan** lists the files git knows and reads the ones whose content is new. 18,000 files take about 1.7 s the
  first time and 0.5 s afterwards.
- **imports** and **resolve** turn what a file says it uses into the files it uses, for some 25 languages, with the
  rules each ecosystem really has: `tsconfig` paths and workspaces, `go.mod`, Cargo crates, Python packages, PSR-4...
- **graph** answers who uses what, how far a change reaches, and the shortest chain between two places.
- **areas** divides a project of any size into at most a dozen or so boxes, by size and by how much the rest leans on
  them. Once the notebook describes most of the project, its parts replace the folders: the map shows the
  architecture as a person would draw it.
- **layout** puts what starts things at the top and what everything rests on at the bottom, and draws only the
  connections that carry weight. A connection that runs against the layers is drawn apart, because that is the one
  an architect wants to see.

It reads imports, and names of files in strings. It doesn't see a call through a registry or a queue, and both the tool's description
and the prompt say so.

### Notebook (`src/notebook.ts`)

Markdown files with a few lines of front matter: promises, parts, decisions, rules, risks, open threads and an overview. They
are private, under `~/.jidai-code/projects/`, until the person shares them with the team, which puts them in the
repository as `.jidai/`. Every note remembers the commit it was written at, so it can say that the code it is about
has changed since. People can edit the files by hand.

A short version goes with the first message of each conversation; the full text of a note is one question away.
`person.md` holds what is known about the person, one line per subject. What an agent notes there counts in the project where it was
noted, until the person confirms it for every project: a repository could otherwise talk an agent into a line that follows the person
everywhere.

### Evidence (`src/evidence.ts`, `src/watch.ts`)

Two facts that are easy to confuse are kept apart: _this file was changed_ and _something ran since that says something about
it_. It names what was seen and no more: that it builds, that tests pass, that a promise was tried. When tests pass but none of
them leads to a changed file, it says that as well.

It follows edits, including those made by shell commands, and reads a command the way a shell does, so the word "test" in a
commit message or a here-document proves nothing. It distrusts a check whose result was hidden by a pipe or by what ran after
it, doesn't credit a check with edits made while it ran, and treats a missing test runner as "unknown", not as a failure.

What the notebook knows about a file is said when the file is read, before anything is done to it: that is when it is followed.

### The interface (`gui`)

Our panels are drawn with the app's own interface kit, through its plugin system, so they look and behave like the
rest of the app and follow its themes. The map glows where an agent is reading or changing something at that moment.

**The map** (`src/atlas/flow.ts`, `gui/floors.js`) is floors: what starts things on top, what everything rests on at the bottom, and one
line down through the parts that carry most. It was a net of lines before. A dozen parts of a large project have some seventy
connections, and drawn at once they say nothing; leaving most out only made a smaller net. So the connections of a part show when the pointer is on it, and
pressing it shows them in words: who uses it above, what it uses below, what a change would reach, and what was promised about it. No two
lines cross, because there is only one.

**The three lines at the end** (`gui/ending.js`) stand under the reply that changed something: what changed, what was tried, what it needs from the
person. They come from the evidence and never from the model's words.

### The app (`app`)

An application of its own on the base of OpenCode's client: its million lines stay, its face doesn't. `app/prepare.py` lays our part over
the pinned release (`app/OPENCODE_VERSION`), always over an untouched copy:

| Folder     | What is in it                                                                               |
| ---------- | ------------------------------------------------------------------------------------------- |
| `own/`     | our files, laid over the release's: the profile, the mark, the gecko, the fonts, the sounds |
| `hooks/`   | one subject each: the few lines of theirs that call ours, or that go                        |
| `rewrite/` | what repeats: colours, letters, icons, corners, names                                       |
| `face/`    | what the rewrites go by: the palette, 152 drawings on seven by seven dots, the mark         |
| `screens/` | one screen or part of one each: how it is laid out, over what the rewrites have left        |
| `engine/`  | the same for the engine: `own/`, `hooks/`, and `names.ts` for its texts                     |

Our own texts are in `words.json` and `words-pairing.json`, and plainer ones for the release's in `plainer.json`.

A hook has to find its lines exactly once and a rewrite has to find about as many places as there used to be, or the build stops and says which. So
moving to a newer release means changing one number and repairing what is named. `app/dev.sh` builds and takes pictures of any
screen without opening a window; `app/build.sh` makes the application.

`app/identity.py` reads the finished app, every text, every address and file name, and stops the build
when it meets the other name anywhere that `identity-allowed.txt` doesn't explain. For the engine nothing can be explained: a line for it is refused. `npm run identity`
reads the last build again, and `python3 app/identity.py --profile <folder>` the names of what the app has written into a profile. What the engine tells others is held by a
test that listens in the place of a model's provider and of a tool server (`test/binary.test.ts`). Where help, reports and the like lead is in `addresses.json`; an
entry without an address isn't shown.

**One layout.** A strip on top with the footprint, the conversation's name, and a dot for each session that works or waits elsewhere. The list of sessions is a
sheet that the footprint opens; search takes its place, at the same width, with its field where the list's was. There are no tabs. It is
built on the release's own list layout with its list shut (`screens/layout.py`), so everything that list could do it still can. A narrow window is
the same, and what stands beside the conversation in a wide one is chosen in the strip.

**Nobody's shop.** The services of OpenCode's makers (their accounts, the models they sell and give away, the pages about allowances) aren't in the app, in three
layers. The engine is built without the part that speaks to them, and leaves them out of the list of models it reads
(`engine/hooks/without.py`). Every list that comes in passes one question, so a server far away that has them doesn't bring them back. And
their windows, notices, plugins and texts are gone (`hooks/services.py`, `hooks/without.py`); what is left of them in the release's code has no callers and no
words. A conversation that used one of their models opens as before, and asks for another model before it goes on.

**Six sounds** instead of forty-five, all built from one click (`app/sounds.py`), the way a gecko talks. The sixth thing that can be heard is new: a promise
that broke. The panel says so once, when the work that broke it has ended, and never about what was broken before you came.

**Words.** The window speaks one language, English, and `english.py` takes the release's other sixty-two away before anything else is done. Each new sentence
would have needed them all, and most of ours were a model's guess that nobody here could read. How dates and times are written does follow the place
somebody is in (`own/crates/opencode-i18n/src/place.rs`): "27 Dec, 13:54" in most of the world, "Dec 27, 1:54 PM" in the United States. The release's own words that
only make sense to who knows the program have plainer ones in `plainer.json`.

**A closed line tells no more than happened** (`screens/talk.py`). The steps of an answer fold into one line, "Edited page.js · Ran 1 command". The release counts a step
there whatever became of it. Here a file that couldn't be changed isn't among the changed ones, and the line carries the number of steps that went wrong.

What a pipe hides can't be marked: `npm run lint | tail` ends as `tail` does. So Jidai is told to run checks by themselves (`src/prompts/jidai.md`). The evidence doesn't rely
on that and reads the output as well.

**Worked with this, and something else changed since.** The lines at the end tell three things apart: a promise that was tried with everything in place, one that wasn't tried after
the change, and one that worked with all of this conversation's changes while other files changed later. The third isn't "not tried", and isn't "works" either (`held` in `src/plugin/rpc.ts`).

**Yes, this once** (`screens/asking.py`). The button that lies ready for a question allows the one thing that was asked. "Always" is in the menu beside it, and says what
it covers, since the engine keeps a pattern and not the command. Where the pattern would cover what can't be undone or what runs anything it is handed,
the engine offers no "always" (`engine/own/core/src/shell/lasting.ts`). It knows such programs by name, so a script that removes files is like any other script.

**How it looks** (`face/`, `rewrite/`). Everything is made of dots, and little of it is decoration.

- Orange stands where a person has to look: a promise that no longer holds, a failure, a question that waits. Never on a button, never for ornament.
- A state is a toe, three dots that grow: in line when it is as agreed, the last one out of line when it isn't, the last one hollow when it isn't known. Words
  always stand beside it, so nobody needs the colour.
- Icons are drawn on seven by seven dots. One that can't be understood that way at its smallest is a plain line instead. The marks of model providers and
  of file types stay what their owners made them.
- Text has a contrast of at least 4.5 to 1, icons and states 3 to 1, also over the dots.

**The gecko** (`own/features/gecko`) is one drawing layer under everything else in the window. It steps without the interface being rebuilt and asks for
frames only while something moves: asleep, hidden or with motion reduced it costs nothing. Behind a line of words it is still whole and wears its calmest tone, so
that the words keep their contrast; `words.rs` reads where the lines are off the letters of the last frame. It looks for its places outside of the blocks the
words stand in, but no block looks any different from the ground around it. It has no eyes, takes no clicks from anything, and screen readers don't meet it. It
goes to the line that Jidai works on, sits beside a question that waits, and curls up after a minute without work. Settings › Appearance has it lively, calm or
gone.

**The engine** is the program behind the window: it holds the conversations and talks to the models. It is built from the same release's source
(`engine.sh`), under our name. It is called `jidai-engine`, and `jidai-pty` where it holds terminals open. The second is the release's published program under
another file name, because building it needs one more compiler and nobody meets what it says.

- It tells services, tool servers and the model that this is jidai-code, also in the headers that go with every request (`x-jidai-session` and the like) and in the
  conversation's id for a tool server (`com.openjidai/sessionID`). A provider may still object to the new name; its message is then shown as it comes.
- It offers only sign-ins that are its own, or that a service gives to everybody (`engine/hooks/signins.py`): API keys, ChatGPT's own sign-in for apps like this one, and
  models on the person's computer. The release has more, registered for OpenCode or for another program. Somebody would agree to that name on the service's
  page, and whoever registered it could end it for all of ours. One of them, Google's plan, is limited by its terms to a few named apps.
- The Claude plan isn't in it either. Anthropic asks makers of other products to use API keys, and its Agent SDK isn't open source. The plan is what the plugin for
  Claude Code is for. Who builds the app for themselves alone can have it with `JIDAI_SIGNINS=all`, and the others except Google's plan and the two made for Codex. Claude Code is then started under the
  label of Anthropic's own kit. The release gives another one, which is said to use the plan up more slowly; we don't pass for another program to save.
- Its version ends in ours and a mark of its source (`2.6.7+jidai.0.5.0.1a2b3c4d`), so that an engine an earlier build left running is replaced instead of used.
- Settings are `jidai-code.json` and `.jidai-code/`. `opencode.json` and `.opencode/` in a project are read as before, and ours have the last word. A variable is
  `JIDAI_CODE_…`; the release's `OPENCODE_…` still counts. A permission rule for a tool under its old name holds as well.
- A profile from before 0.3 is taken over once. The database, the data and the settings are renamed, not copied, and the old names lead to the new ones, so an earlier
  build finds everything when it is opened again. If another engine holds the database, the new one doesn't start.
- It has no interface for the terminal, no updater and no uninstaller. The last two would have worked on an OpenCode installed beside it.
- `names.ts` lets the TypeScript compiler say what is a text, so a name in the code isn't taken for one. It
  renames the program's own words as well, since they are written into the finished engine. What stays in small letters is what plugins and clients made for OpenCode go by:
  the packages `@opencode/…`, the ids of built-in parts (`opencode.tool.read`), and the headers between a client and the engine.
- The list of models comes from [models.dev](https://models.dev), an open database. The release asks for the same list at an address of its own.

**The app's own database** is `jidai-code.sqlite`. Until 0.4 it was `opencode.sqlite`, and is renamed once, before anything opens it and only while no other copy of the app runs
(`own/crates/opencode-storage/src/native/ours.rs`). Its content isn't touched, and the old names lead to the new ones.

**Another computer over SSH** runs our engine too, with our plugin beside it, so a conversation there has the same abilities as one here (`own/plugins/ssh/engine.js`). The release
fetches its makers' program there from npm, and takes an OpenCode that it finds.

- The app carries the engine for Linux (x64 and arm64, with glibc or musl) and for the other kind of Mac (`engine_others` in `engine.sh`). They differ in little but the runtime, so
  packed together (`engine/pack.py`) five of them take about 200 MB. The one that fits is taken out on its way and sent through the connection, about 120 MB, once for each version.
  That computer needs no way to the internet for it.
- What arrives counts only when it runs there and says it is the version that was sent. It stands in `~/.jidai-code/remote/` with the profile beside it, and an OpenCode on that
  computer is neither used nor touched.
- A newer app puts its own engine in the place of an older one, but not while that one works on something, and never in the place of a later one
  or of one that belongs to that computer's own jidai-code. In these cases it connects to what is there.
- An engine that starts without the app sets itself up as the app would (`engine/own/cli/src/variables.ts`): the profile, a port of its own, the plugin that stands beside it, and the
  person's own environment for whatever it runs.

**The browser and the Office preview** are programs of their own as well (`companions.sh`): `jidai-code Browser` and `jidai-code Office`, inside the app in
`Contents/Helpers`. The release fetches both from its makers when they are first used. Ours come with the app, are looked for beside it and nowhere else, and there is no address to
fetch another from. That makes the app about 330 MB larger.

- The browser is a shell around Chromium, taken finished from OpenCode's makers and checked by its fingerprint. Chromium takes the outermost app around it for its own, so it is told
  where it stands.
- In a signed build, website sign-ins are locked with a key in the Mac's Keychain (`jidai-code Browser Safe Storage`), and the browser asks for it only when the team that the app was built for has
  signed it as this browser. A build that nobody signed never writes into that profile, and keeps its own sign-ins with a key that isn't secret. The profile is new; the one of an earlier build stays where it is.
- A page can open neither OpenCode's links nor ours (`jidai-code:`), since they would give orders to the app.
- With a team in `JIDAI_TEAM`, `sign.sh` has Apple's own tool sign the whole app through the account in Xcode, each program with the permissions the release gives it and no more. The
  certificate's key stays with Apple. The app isn't notarized: that is for giving it to others.

**A phone** opens the app itself, compiled for the browser and packed inside the engine, with the gecko asleep in its corner until Jidai works. The code to scan is a
plain link, which any camera understands. In the same network it goes straight to the computer, once that is switched on in Settings › Pairing. That way isn't
encrypted, and the switch says so. From outside it takes a relay, which passes on what it can't read. Ours stands at
`relay.openjidai.com` and is named in `addresses.json`; how it was set up is in `relay/`, for whoever wants one of their own. A build that names none doesn't show that way at all. The same goes for the document that tells tool servers who is asking.

The app keeps its engine's configuration, database, data and service under `~/.jidai-code/engine`, and its browser's
profile in a folder of its own. An OpenCode installed beside it is not read or changed. The engine is told so through
its environment; once it has started, the plugin gives the process back the environment the person had, so that
commands and terminals behave as they would in any other terminal.

**In a terminal** (`src/gecko.ts`) the animal is drawn once in Braille dots, from the brand's own engine, and how a thing stands is a toe: `∙•●` as agreed, `∙•  ●` not as agreed,
`∙•○` not known. Its states can be told apart without colour. The handover page carries the same signs, and its letters inside itself, since it may load nothing.

**What still says OpenCode**, and why: the licence and one sentence about whose source this is; the
settings and variables of OpenCode that are read because projects have them; and names inside the source that nobody meets.

## What it is careful about

- **A repository is somebody else's text.** A shared notebook arrives with it. Nothing in a note may lead outside the
  notebook or the project, through a path or a link, and nothing in it reaches a command line unchecked.
- **A folder can lie about itself.** Its `.git` can point at another project of yours, and its files can be links to what lies outside. It gets the notebook and the permissions
  of a repository only when that repository knows the folder (`src/project.ts`), and only ordinary files that really lie in it are read as its code (`src/files.ts`). What
  turns a line around or can't be seen is taken out of every note (`src/plain.ts`). A repository kept elsewhere with `git init --separate-git-dir` doesn't name its folder,
  so it looks the same as a stranger's: `jidai` says so, and `git config core.worktree <folder>` tells it, if you made the folder yourself.
- **Nothing runs to satisfy our curiosity.** When a promise is given up, replaced or gets another program, the person hears that it did not hold, or that it was not tried since
  something changed. It isn't tried once more to find out: a program can send a mail that its note says nothing about.
- **What it doesn't keep apart.** Git lets a repository borrow the history of another one on the same disk, and `jidai since <branch>` then shows names of files from there, on
  your own screen. And what the plugin does is no protection against an agent that wants to deceive you: it keeps an honest one from forgetting to say something.
- **A path is judged by where it leads.** In the app a link in a project can lead out of it, a folder's `.git` can say that its files lie elsewhere, and a page can send one on to
  another site. The engine asks about the real place (`app/engine/hooks/careful.py`, `app/engine/own/core/src/where.ts`): also for a link whose target isn't there yet, in a search, and
  in a conversation in another folder. An "always" holds in the folder where it was said, and which worktrees are a project's own is written down when the app makes them, not read from its `.git`. A hard link can't be told from the file itself, and git doesn't carry any.
- **Only a page of this computer may ask the engine**, and only with its password. The release also let in the pages of its makers. A company's rules for
  OpenCode aren't rules for this program; it has places of its own for them (`app/engine/hooks/outside.py`). What the engine starts doesn't see the password.
- **So are its git settings.** Git runs programs while it only looks: a filter for each file it compares, a viewer for signatures, ssh for what is missing. A folder that somebody
  unpacked can name its own, so every question to git goes by one set of rules (`src/git-rules.ts`, which the engine has a copy of) that follows none a project brings, neither in the
  project nor in a repository that lies in it. Where the person has set the same thing for themself, theirs counts, and Git LFS set up for one repository goes on working. While git looks
  nothing is fetched, with one exception: a comparison with another branch in a partial clone, and making a worktree there, fetch what was left out. Making a worktree runs no hook of the project.
- **What a project brings along waits for a yes.** Each thing is judged by itself, by whoever is about to use it and in the shape it is used in (`app/engine/hooks/trust.py`,
  `app/engine/own/core/src/trust.ts`): a setting after its file was read, its variables filled in and old names turned into new ones, an agent after its file was read. An earlier version looked at the
  files a second time and by itself, and whatever the two read differently was a way through. What isn't allowed is simply not there, and the rest goes on.
  A yes is to what was shown: the names of plugins, commands and agents, what an agent may do, and every setting in full, with the file it stands in. So another branch isn't asked about twice, and what
  is taken away not at all. What isn't known to be harmless is asked about, also a setting that comes with a later release. If there is more than can be shown at once, the rest is asked about
  afterwards, and what nobody can read to its end can't be allowed. Skills and `AGENTS.md` are texts to be read and aren't asked about; the top of such a file is data and is never run. A setting can take
  in a file: what a file of the project says is shown and is part of the answer, of one that lies elsewhere it is said where it is and whether it still says the same, and a key is only named. What stands
  inside of an allowed plugin, command or agent may change without a question, except what the agent may do. A yes belongs to the folder's place, so another project put there with the same names has it too.
- **A rule that forbids is taken away only by a yes.** The agent can write into the project's settings, so a rule that was allowed and forbids something or asks holds until the person lets it
  go: also when its file is gone or can't be read, when the whole folder is away for a moment or has become a link, and in a worktree that doesn't have it. It then stands where it stood among the
  others, since the last rule that fits has the last word. The card says that these rules are gone, and its buttons are "Keep them" and "Let them go". Who has let one go, on another branch for
  instance, isn't asked about the same one again. A rule holds in the folder it stands in and below, so the agent can't take its conversation to where it doesn't hold, or have another one there do the work. The person can.
  What it doesn't keep apart: whoever lets the agent run any command lets it do what the rules forbid in some other way.
- **People's own words stay.** Settling a note changes one line of its file. `person.md` can hold anything around the
  lines Jidai adds. A file that can't be read as a note is never written over.
- **Watching never gets in the way.** A failure while following the work is logged, and the tool's own result is passed
  on untouched.
- **The home folder is not a project.** It is never read through: that would be slow, and macOS would ask for access to
  documents and photos.
- **Code goes where you send it.** No model comes with the app, free or paid. The person connects one. What else the app fetches is named in the README.

## What was turned down

**Promises that are "verified" or "hold".** The first design had that word, with the exit code of a script behind it. A script
that can't fail would have been green for ever. Five independent readings of that design are why it is as it is now.

**A promise that lapses with everything it imports.** Exact, and useless: replaying real histories, almost half of all promises
were out of date after one day, and people stop reading a screen that is always amber.

**An interface written from nothing.** The first version had one. It was worse than OpenCode's in every way, and it always would
have been: OpenCode's client is a million lines of native code by a full-time team.

**Leaving the app with OpenCode's face.** That was the answer to the paragraph above for a while: only the name and the profile were patched, because
changes throughout the source cost a merge with every release. The cost is real. But an app that looks and speaks like OpenCode lets people take it for
OpenCode, and sends them to a team that has nothing to do with it. What keeps the cost in bounds is above: our files are apart, the changes count what they
find, and releases are taken when there is a reason to.

**A prompt alone.** Cheap, and it gives the voice. But a prompt can't remember, can't know who depends on a file, and
can't tell a claim from a fact.

**An orchestra of agents with fixed roles.** It makes every request a project. Jidai works alone and calls the
`critic` or `surveyor` when that helps, as a person would ask a colleague.

**A vector index of the code.** It answers "what looks like this?". The questions that matter here are "what depends
on this?" and "what did we decide?", which have exact answers.

## What it does not claim

The code that comes out is no better, and somebody who asks "what is broken?" gets as good an answer from plain Claude Code; we measured
both ([BENCH.md](BENCH.md)). The difference is in what is said when nobody asks, in what can be shown to somebody else, and in how hard
it is for an unchecked change to pass as a finished one.

A promise's program is written by an agent and can share its mistakes. What git ignores is compared only where a promise names it. A
program that starts another one and gives it away can leave it running after the app was killed.
