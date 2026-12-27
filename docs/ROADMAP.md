# Roadmap

What comes next. What belongs in it at all is in [STRATEGY.md](STRATEGY.md#what-belongs-in-it).

## The plugin and the command

- [ ] **Projects of every kind.** Does it find a first list of promises within an hour in a project it has never seen, and do people keep it switched on? If you
      try it, [tell us](https://github.com/LABSJIDAI/jidai-code/issues), above all if you switched it off again.
- [ ] **Linux and Intel Macs**, then **Windows**. The plugin and the command are plain Node; the app is built for macOS on Apple silicon.
- [ ] **A package.** The plugin and the command should install with one command, without a copy of the source.
- [ ] **Tests that run by themselves** for every change that somebody sends.
- [ ] **Speaking up on a large project.** The map was tried on 18,000 files. Next is how long the promises hold up the first answer there.

## The app

On the way to an app that one downloads:

- [ ] **Apple's check.** An app that isn't notarized opens on other people's Macs only after a warning.
- [ ] **The Claude plan.** Anthropic asks makers of other products to use API keys, so the app offers those. The plan works in your own Claude Code, with our plugin.
      A terminal inside the app that opens your own `claude` with the plugin would bring the two together.
- [ ] **Other sign-ins**, such as GitHub Copilot. They need a registration in our own name with each service.
- [ ] **ChatGPT's sign-in**, tried through with an account. The window should also say in two sentences
      what stays on the computer and what goes to OpenAI.
- [ ] **Video formats.** The browser inside is built with H.264, AAC and HEVC. Who gives a finished app away needs patent licences for those, or a browser without them.

## Ideas worth taking over

Both come from other projects:

- [ ] A check that must first catch a planted mistake before it counts ([100x Engineer Skill](https://github.com/DeadInternetStudios/100x-engineer-skill)).
- [ ] Learning what a check rests on by watching it run ([pytest-testmon](https://github.com/tarpas/pytest-testmon)). Ours goes by the files a promise names, and by imports.
