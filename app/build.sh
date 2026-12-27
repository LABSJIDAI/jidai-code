#!/usr/bin/env bash
# Builds jidai-code.app from OpenCode's source: a pinned release, and our own face, name and plugin.
#
#   app/build.sh [OUT]          (default: dist/)
#
# Needs git, node, python3, Xcode's command line tools and about 25 GB of disk. The Rust toolchain OpenCode pins and the other
# programs it is built with (tools.sh) go into the work folder; nothing outside it is touched.
#
# The page a phone opens takes longest to compile, up to half an hour the first time. JIDAI_PAGE_FAST=1 makes it in a few minutes, for
# trying something out; it then takes a phone longer to load.
#
# With JIDAI_TEAM set, that Apple developer team signs the finished app (sign.sh).
#
# How the source is put together is in prepare.py, what can be set from outside in env.sh.
set -euo pipefail
OUT=${1:-$(cd "$(dirname "$0")/.." && pwd)/dist}
mkdir -p "$OUT"
# shellcheck source=app/env.sh
. "$(dirname "$0")/env.sh"
# shellcheck source=app/engine.sh
. "$HERE/engine.sh"
# shellcheck source=app/companions.sh
. "$HERE/companions.sh"
# shellcheck source=app/sign.sh
. "$HERE/sign.sh"
sign_check

if [ -x "$PACKAGE/node_modules/.bin/tsc" ]; then
  step "Checking the interface code against the app's own types"
  node -e '
    const dir = process.argv[1], base = JSON.parse(require("fs").readFileSync(dir + "/tsconfig.json", "utf8"))
    base.compilerOptions.checkJs = true
    base.include = ["opencode.d.ts", "types/**/*.d.ts", "jidai-code/**/*.js"]
    require("fs").writeFileSync(dir + "/tsconfig.jidai.json", JSON.stringify(base))
  ' "$DESKTOP/plugins"
  "$PACKAGE/node_modules/.bin/tsc" -p "$DESKTOP/plugins/tsconfig.jidai.json"
  rm "$DESKTOP/plugins/tsconfig.jidai.json"
fi

step "Compiling (the first build takes a while)"
compile

companions
engine_page
engine_build
engine_others
export JIDAI_ENGINE=$ENGINE/jidai-engine JIDAI_ENGINE_VERSION=$ENGINE_VERSION

step "Packaging"
export OPENCODE_RUNE_SKIP_CARGO_BUILD=1 OPENCODE_RUNE_PROFILE=$PROFILE OPENCODE_RUNE_PGO_USE=0 OPENCODE_RUNE_TARGET=$TARGET
export OPENCODE_RUNE_APP_NAME=jidai-code OPENCODE_RUNE_EXECUTABLE=jidai-code OPENCODE_RUNE_ICON=$HERE/icon.icns
export OPENCODE_RUNE_SQUIRREL_BRIDGE=0 OPENCODE_CLI_VERSION=$OPENCODE_VERSION OPENCODE_RUNE_KEEP_SYMBOLS=0
STAGE=$WORK/stage
rm -rf "$STAGE"
bash "$DESKTOP/apps/desktop/scripts/build-app.sh" "$STAGE"
APP=$STAGE/jidai-code.app

# The server half of the plugin. The other half is compiled into the app, so it isn't declared here.
SERVER=$APP/Contents/Resources/jidai-code
mkdir -p "$SERVER"
cp -R "$PACKAGE/src" "$PACKAGE/LICENSE" "$SERVER/"
find "$SERVER" -name .DS_Store -delete
node -e '
  const { name, version, type, license, exports } = require(process.argv[1])
  require("fs").writeFileSync(process.argv[2], JSON.stringify({ name, version, type, license, exports: { "./server": exports["./server"] } }, null, 2) + "\n")
' "$PACKAGE/package.json" "$SERVER/package.json"

# The engines for the computers it reaches over SSH.
[ ! -f "$ENGINE/others.txz" ] || cp "$ENGINE/others.txz" "$APP/Contents/Resources/jidai-engines.txz"

# macOS shows these sentences when it asks for access on the app's behalf.
PLIST=$APP/Contents/Info.plist
sed -i '' -E -e 's/<string>OpenCode (uses|connects)/<string>jidai-code \1/' -e 's/(Copyright © [0-9]+) OpenCode/\1 jidai-code contributors. See Licenses in About for the parts by others./' "$PLIST"
plutil -lint "$PLIST" >/dev/null
if grep -q '<string>OpenCode' "$PLIST"; then echo "OpenCode's name is left in Info.plist" >&2; exit 1; fi

# The programs behind the browser panel and the Office preview.
mkdir -p "$APP/Contents/Helpers"
ditto "$COMPANIONS/jidai-code Browser.app" "$APP/Contents/Helpers/jidai-code Browser.app"
ditto "$COMPANIONS/jidai-code Office.app" "$APP/Contents/Helpers/jidai-code Office.app"

# The licences of what these programs are made of join those of the app.
cat "$ENGINE/LICENCES.md" "$COMPANIONS/LICENCES.md" >>"$APP/Contents/Resources/THIRD_PARTY_NOTICES.md"

step "Signing"
sign_app "$APP"
rm -rf "$OUT/jidai-code.app"
ditto "$APP" "$OUT/jidai-code.app"
step "Looking for the other name"
python3 -I "$HERE/identity.py" "$DESKTOP" "$APP" "$WORK/page"
step "Built $OUT/jidai-code.app ($(du -sh "$OUT/jidai-code.app" | cut -f1 | tr -d ' '))"
