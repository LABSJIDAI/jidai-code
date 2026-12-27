# Security

jidai-code runs programs, watches what an agent does, and in the app holds sign-ins and opens a browser. If you find a way to misuse any of that, please tell us
before you tell others.

**How:** on this repository's page, under _Security_, press _Report a vulnerability_. Only the maintainers see what you write there. Say what you did, what
happened and with which version (`jidai --version`, or Settings › About in the app). Please don't open an issue for it.

You get an answer within a week. This is a small project without a budget: there is no reward but thanks, and your name in the release that repairs it, if you want.

## What counts

- A promise's program in somebody else's repository runs before you have allowed it, or changes something outside the folder it was given.
- The agent reads, writes or runs something your rules say it has to ask about, and it wasn't asked: through a link, a redirect, another conversation, or a folder that says it is another one.
- A plugin, a tool server, a rule or another setting that a project brings along counts before you have said yes to it, or without having been named.
- A note, a promise or a file in a repository makes jidai-code read, write or run something outside the project.
- Something leaves the computer that the [README](README.md#where-things-are-kept) doesn't name.
- A page in the app's browser, a paired phone or a tool server can do more than it should.
- A key, a password or a sign-in ends up in a file, a message or a log where it doesn't belong.

What the agent does after you have allowed it is the agent's doing: whoever lets it run commands lets it run commands. A flaw in OpenCode, Claude Code or Chromium themselves
belongs to their makers. If it reaches somebody through our build, tell us too.

Only the newest version is repaired.
