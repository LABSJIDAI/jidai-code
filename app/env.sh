# Sourced by build.sh and dev.sh: where things are, the toolchain, and the prepared source.
#
#   JIDAI_BUILD_DIR   work folder, kept between builds (default: ~/Library/Caches/jidai-code-build)
#   JIDAI_PROFILE     cargo profile: release-quick (default) or release (smaller and faster, far slower to build)
#   JIDAI_TEAM        the Apple developer team that signs the app, by its identifier. It stands in the program, so it has to be the same all through a build.
#                     Without one nobody signs it, and it runs on this computer only (sign.sh)
#   JIDAI_SIGNINS     all: also the Claude plan, Copilot and others that aren't ours to give to anybody else, and no more than engine/hooks/signins.py says. For a
#                     build you keep to yourself
#   JIDAI_ONLY=engine nothing of the window: no Rust, and only the tools the engine needs (engine-only.sh sets it)
#   JIDAI_JOBS        parallel compiler jobs (default: two fewer than the computer has cores)
#
# What you always want can stand in app/local.env, one line each (JIDAI_TEAM=ABCDE12345). Git leaves that file out, and what is set outside counts more.
# shellcheck source=app/settings.sh
. "$(dirname "${BASH_SOURCE[0]}")/settings.sh"
PACKAGE=$(cd "$HERE/.." && pwd)
WORK=${JIDAI_BUILD_DIR:-$HOME/Library/Caches/jidai-code-build}
PROFILE=${JIDAI_PROFILE:-release-quick}
JOBS=${JIDAI_JOBS:-$(($(sysctl -n hw.ncpu) - 2))}
OPENCODE_VERSION=$(cat "$HERE/OPENCODE_VERSION")
VERSION=$(node -p "require('$PACKAGE/package.json').version")
SOURCE=$WORK/opencode-$OPENCODE_VERSION
PRISTINE=$WORK/pristine-$OPENCODE_VERSION
DESKTOP=$SOURCE/packages/desktop
TARGET=aarch64-apple-darwin
[ "$(uname -m)" = arm64 ] || TARGET=x86_64-apple-darwin
step() { printf '\n==> %s\n' "$1"; }

mkdir -p "$WORK"
export RUSTUP_HOME=$WORK/rustup CARGO_HOME=$WORK/cargo PATH=$WORK/cargo/bin:$PATH
export OPENCODE_RUNE_VERSION=$VERSION OPENCODE_RUNE_BUILD_CHANNEL=stable OPENCODE_RUNE_BUNDLE_ID=app.jidai.code
export OPENCODE_RUNE_URL_SCHEME=jidai-code OPENCODE_RUNE_WINDOW_TITLE=jidai-code OPENCODE_RUNE_BUNDLE_ASSETS=1
export CARGO_TARGET_DIR=$WORK/target JIDAI_TEAM=${JIDAI_TEAM:-} JIDAI_SIGNINS=${JIDAI_SIGNINS:-}
# Without a team there is nobody who could sign.
[ -n "$JIDAI_TEAM" ] || JIDAI_SIGN=0

if [ "${JIDAI_ONLY:-}" != engine ] && [ ! -x "$CARGO_HOME/bin/cargo" ]; then
  step "Installing the Rust toolchain into $WORK"
  curl --proto '=https' --tlsv1.2 -sSf "https://static.rust-lang.org/rustup/dist/$TARGET/rustup-init" -o "$WORK/rustup-init"
  chmod +x "$WORK/rustup-init"
  "$WORK/rustup-init" -y --no-modify-path --profile minimal --default-toolchain none
fi

if [ ! -d "$SOURCE/.git" ]; then
  step "Fetching OpenCode $OPENCODE_VERSION"
  git clone -q --depth 1 --branch "v$OPENCODE_VERSION" https://github.com/anomalyco/opencode "$SOURCE"
fi

# What follows is for the window.
[ "${JIDAI_ONLY:-}" != engine ] || return 0

# The release untouched, in a folder of its own: everything is applied there anew each time, so that a hook that no
# longer fits is noticed, and what came out is copied over to where it is compiled.
if [ ! -e "$PRISTINE/.git" ]; then
  git -C "$SOURCE" worktree prune
  git -C "$SOURCE" worktree add -q --detach "$PRISTINE" "v$OPENCODE_VERSION"
fi
git -C "$PRISTINE" checkout -q -- .
git -C "$PRISTINE" clean -fdq -- packages/desktop
# Some of the packaging scripts call rustc from folders where the release's own choice of toolchain doesn't apply.
RUSTUP_TOOLCHAIN=$(sed -n 's/^channel = "\(.*\)"/\1/p' "$PRISTINE/packages/desktop/rust-toolchain.toml")
export RUSTUP_TOOLCHAIN

# The icon package comes with the release's other crates, by its own lock file.
if ! ls "$CARGO_HOME"/git/checkouts/rune-*/*/themes/opencode >/dev/null 2>&1; then
  step "Fetching the release's crates"
  (cd "$PRISTINE/packages/desktop" && cargo fetch --locked --target "$TARGET")
fi

step "Preparing the source"
python3 -I "$HERE/prepare.py" "$PRISTINE/packages/desktop" "$DESKTOP"

compile() {
  # The first time with the release's own lock file, which our packages then join.
  if ! (cd "$DESKTOP" && cargo metadata --offline --format-version 1 >/dev/null 2>&1); then
    (cd "$DESKTOP" && cargo fetch --target "$TARGET")
  fi
  (cd "$DESKTOP" && nice -n 5 cargo build -j "$JOBS" --profile "$PROFILE" --offline -p opencode-desktop \
    --no-default-features --features embed-plugins,knobs,office,perf-monitor --target "$TARGET")
}
