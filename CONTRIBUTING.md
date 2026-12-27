# Working on jidai-code

Thank you for looking in. The most useful thing right now isn't code: try it on a project of yours and [say what happened](https://github.com/LABSJIDAI/jidai-code/issues), also
when you switched it off again. What comes next is in [docs/ROADMAP.md](docs/ROADMAP.md), what belongs in it at all in
[docs/STRATEGY.md](docs/STRATEGY.md#what-belongs-in-it). For anything larger than a repair, open an issue before you write it, so that nobody works for nothing.

## Setting it up

You need Node 22.18 or newer, git 2.38 or newer and Python 3. Node runs the TypeScript as it is, so there is nothing to build for the plugins and the command.

```bash
npm install
npm test
npm run types
npm run format
```

To try your changes: `claude --plugin-dir <this folder>` in a project of yours, or `npm link` for the `jidai` command. Set `JIDAI_CODE_HOME` to an empty folder, and it doesn't
touch what jidai-code knows about your own projects.

## Tests

A test that lacks what it needs is skipped, and says why. A green run without an engine has therefore tried less.

| Tests                         | What they need                                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| most of them                  | nothing but the above                                                                                                                                          |
| `plugin`, `flow`, `ssh`       | a real engine: `app/engine-only.sh` builds one in a few minutes, then `JIDAI_ENGINE=$PWD/dist/jidai-engine`. The model behind it is scripted and costs nothing |
| `binary`, `app`, `companions` | an app that you have built with `app/build.sh`                                                                                                                 |

`trials` measures time in places. If it fails while the computer is busy, run it by itself: `node --test test/trials.test.ts`.

No test may touch the real profile (`~/.jidai-code`), the network, or somebody's account. A change in behaviour comes with a test that fails without it.

## The app

`app/` holds no copy of OpenCode, only what is changed in it: `app/prepare.py` and `app/engine/prepare.py` lay that over an untouched release. [docs/DESIGN.md](docs/DESIGN.md#the-app-app)
says what goes into which folder. Three things to know:

- A hook has to find its lines exactly once. If it doesn't, the build stops and names it. That is meant to happen when a newer release has moved something; repair the hook, don't loosen it.
- `app/dev.sh` compiles and takes pictures of a screen without opening a window. That is quicker than building the app.
- At the end `app/identity.py` looks for OpenCode's name in the finished app. What it finds has to go, or be explained in `app/identity-allowed.txt`.

## How things are written here

- English, in plain words, for somebody who doesn't know the project. In the interface and in the documents as well as in comments.
- Say what was tried and what wasn't. The words _verified_, _secure_ and _guaranteed_ don't appear, because we can't keep them.
- A comment says why, not what.
- The window speaks one language, English. New text in the app goes into `app/words.json`, a plainer word for one of the release's into `app/plainer.json`. In the panels it
  stands in the code, inside `T(…)`, which fills in its places.

By sending a change you agree that it is published under the [MIT licence](LICENSE), and that it is yours to give. Say where it comes from if part of it is by somebody else, or
was written by a model. Be kind to each other: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
