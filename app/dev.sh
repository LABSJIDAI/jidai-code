#!/usr/bin/env bash
# For working on the app: prepares and compiles, and takes pictures without opening a window.
#
#   app/dev.sh                                  prepare and compile
#   app/dev.sh check [crate…]                   prepare, and only look for mistakes: all of it, or these crates
#   app/dev.sh shot NAME SECONDS [app args…]    a picture of the last build after so many seconds, in $JIDAI_SHOTS
#
# SIZE=1440x900 and SCALE=2 set the window. DO='click:home wait:1 key:cmd+k type:text move:400,300' does things first, from
# the first second on. The app runs on sample data in a folder of its own, never on yours.
set -euo pipefail
if [ "${1:-}" = shot ]; then
  # shellcheck source=app/settings.sh
  . "$(dirname "$0")/settings.sh"
  WORK=${JIDAI_BUILD_DIR:-$HOME/Library/Caches/jidai-code-build}
  VERSION=$(cat "$(dirname "$0")/OPENCODE_VERSION")
  OUT=${JIDAI_SHOTS:-${TMPDIR:-/tmp}/jidai-shots}
  NAME=$2 AT=$3; shift 3
  DIR=$OUT/.$NAME
  rm -rf "$DIR"; mkdir -p "$OUT" "$DIR/root"
  APP=$WORK/dev/jidai-code.app/Contents/MacOS/jidai-code
  python3 -I - "${DO:-}" >"$DIR/script.json" <<'PY'
import json, sys
t, steps = 1.0, []
for word in sys.argv[1].split():
    what, _, arg = word.partition(":")
    if what == "wait":
        t += float(arg)
        continue
    step = {"t": round(t, 2), "type": what}
    if what == "click":
        step.update(dict(zip("xy", map(float, arg.split(",")))) if arg[:1].isdigit() else {"key": arg})
    elif what == "move":
        step.update(zip("xy", map(float, arg.split(","))))
    elif what == "type":
        step["text"] = arg.replace("_", " ")
    elif what == "key":
        *mods, key = arg.split("+")
        step.update({"name": key, **{m: True for m in mods}})
    steps.append(step)
    t += 0.4
print(json.dumps(steps))
PY
  RUNE_DIRS_ROOT=$DIR/root "$APP" --fixture "${FIXTURE:-$WORK/opencode-$VERSION/packages/desktop/apps/desktop/assets/fixture.json}" \
    --size "${SIZE:-1440x900}" --scale "${SCALE:-2}" --start "$AT" --frames 1 --out "$DIR/frames" --script "$DIR/script.json" "$@" >"$DIR/log" 2>&1 || { tail -20 "$DIR/log" >&2; exit 1; }
  mv "$DIR/frames"/*.png "$OUT/$NAME.png"
  echo "$OUT/$NAME.png"
  grep "frame cpu mean" "$DIR/log" | sed 's/.*frame cpu/    frame cpu/' || true
  rm -rf "$DIR"
  exit
fi
. "$(dirname "$0")/env.sh"
if [ "${1:-}" = check ]; then
  shift
  step "Checking"
  WHAT=()
  for crate in "${@:-opencode-desktop}"; do WHAT+=(-p "$crate"); done
  cd "$DESKTOP"
  exec cargo check -j "$JOBS" --profile "$PROFILE" --offline "${WHAT[@]}" --target "$TARGET"
fi
step "Compiling"
compile

# As much of an application as it takes to find its fonts, texts and built-in plugins.
BUILT=$CARGO_TARGET_DIR/$TARGET/$PROFILE
APP=$WORK/dev/jidai-code.app/Contents
RES=$APP/Resources
rm -rf "$RES/fonts" "$RES/plugin-catalogs" "$RES/plugin-packs" "$RES/i18n"
mkdir -p "$APP/MacOS" "$RES"
ln -f "$BUILT/opencode-desktop" "$APP/MacOS/jidai-code"
cp -R "$DESKTOP/apps/desktop/assets/fonts" "$RES/"
cp "$BUILT/themes.min.json" "$BUILT/sounds.pack" "$DESKTOP/apps/desktop/assets/fixture.json" "$DESKTOP/THIRD_PARTY_NOTICES.md" "$DESKTOP/LICENSE" "$RES/"
python3 "$DESKTOP/apps/desktop/scripts/stage-plugin-packs.py" "$BUILT/plugin-packs" "$RES/plugin-packs"
step "Ready: app/dev.sh shot NAME SECONDS"
