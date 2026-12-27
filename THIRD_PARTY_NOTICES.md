# What is by others

jidai-code itself is under the [MIT licence](LICENSE). This page names what in this repository comes from somebody else. The finished app contains much more, and brings its own
list: Settings › About › Licences.

## OpenCode

The app and its engine are built from the source of [OpenCode](https://github.com/anomalyco/opencode) 2.6.7, which the build fetches. This repository holds the changes
to it, and they quote the places they change. Parts of OpenCode's source stand in:

- `app/hooks/`, `app/screens/`, `app/rewrite/` and `app/engine/hooks/`, as the text to look for and the text to put there
- `app/own/` and `app/engine/own/`, in files of ours that take the place of one of theirs or are built after one
- `app/words/`, `app/words-owed/` and `app/words-plugin/`, where our texts follow theirs

OpenCode has two copyright notices, one for the whole and one for its desktop client. The licence is the same:

```text
MIT License

Copyright (c) 2025 opencode
Copyright (c) 2026 Anomaly

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

OpenCode is a registered trademark of Anomaly Innovations, Inc. jidai-code is an independent project, not affiliated with it or endorsed by it.

## Typefaces

Both are under the SIL Open Font License 1.1. The files here differ from the originals in the family name and, for the web, in the format
([SOURCES.txt](app/own/apps/desktop/assets/fonts/SOURCES.txt)).

- **Hanken Grotesk**, Copyright 2021 The Hanken Grotesk Project Authors: [licence](app/own/apps/desktop/assets/fonts/HankenGrotesk-LICENSE.txt),
  [source](https://github.com/marcologous/hanken-grotesk). In `app/own/apps/`, and in `src/handover/fonts/` for the pages that `jidai handover` writes, which carry it inside them.
- **DM Mono**, Copyright 2020 The DM Mono Project Authors: [licence](app/own/apps/desktop/assets/fonts/DMMono-LICENSE.txt),
  [source](https://github.com/googlefonts/dm-mono). In `app/own/apps/`.

## Fetched and not kept here

- **Rune** (MIT) is the interface toolkit of OpenCode's client. The build fetches it with the client's other packages and changes a copy of its icon package;
  `app/rewrite/face.py` quotes the places.
- **[OpenTunnel](https://github.com/anomalyco/opentunnel)** (MIT) is the program of the [relay](relay/README.md). Its image is built from their source, with their licence in it.
- **Chromium** and the **Chromium Embedded Framework** (BSD) are in the app's browser. The build fetches them and puts their licences into the app.
- **Anthropic's Agent SDK** is not open source. It is part of OpenCode's engine, and the build leaves it out unless somebody builds the app for themselves with `JIDAI_SIGNINS=all`.
