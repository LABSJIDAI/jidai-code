# Sourced by build.sh and dev.sh after env.sh: the engine, built from the release's source under our name.
#
#   engine_page     the page a paired phone opens: our own client, compiled for the browser      -> $WORK/page
#   engine_build    the engine itself, with that page inside                                     -> $WORK/engine/jidai-engine
#   engine_others   the same engine for the systems a computer behind an SSH connection can have -> $WORK/engine/others.txz
#
# The source stands in a folder of its own, because it is put together anew each time while the client's isn't.
#
#   JIDAI_PAGE=0         an engine without the page, for trying something else out: a phone then gets no page
#   JIDAI_PAGE=keep      the page of the last build, whatever has changed since
#   JIDAI_OTHERS=0       no engines for other systems: such an app can't set up a computer it reaches over SSH, unless that is a Mac like this one
#   JIDAI_PAGE_FAST=1    a page that is made sooner and takes longer to load, also for trying things out
ENGINE_SOURCE=$WORK/engine-$OPENCODE_VERSION
ENGINE=$WORK/engine
# Never the release's bare number, and never the same for two engines that differ: one of an earlier build would be taken for this one and
# kept running. An engine with sign-ins that aren't for giving away says so at the end.
ENGINE_MARK=$(cd "$HERE" && find engine addresses.json face/logo.svg -type f ! -name .DS_Store -print0 | sort -z | xargs -0 cat | shasum -a 256 | cut -c1-8)
ENGINE_VERSION=$OPENCODE_VERSION+jidai.$VERSION.$ENGINE_MARK
[ "$JIDAI_SIGNINS" != all ] || ENGINE_VERSION=$ENGINE_VERSION.own
# shellcheck source=app/tools.sh
. "$HERE/tools.sh"

engine_source() {
  tools
  if [ ! -e "$ENGINE_SOURCE/.git" ]; then
    git -C "$SOURCE" worktree prune
    git -C "$SOURCE" worktree add -q --detach "$ENGINE_SOURCE" "v$OPENCODE_VERSION"
  fi
  export BUN_INSTALL_CACHE_DIR=$WORK/bun-cache HUSKY=0
  if [ ! -e "$ENGINE_SOURCE/node_modules/.jidai" ]; then
    step "Fetching the engine's packages, by the release's own lock file"
    # A download that hangs is given up and taken on from where it was.
    local n=0
    until (cd "$ENGINE_SOURCE" && perl -e 'alarm shift; exec @ARGV' 300 bun install --frozen-lockfile --network-concurrency 16); do
      n=$((n + 1))
      [ "$n" -lt 4 ] || return 1
    done
    touch "$ENGINE_SOURCE/node_modules/.jidai"
  fi
  step "Preparing the engine's source"
  git -C "$ENGINE_SOURCE" checkout -q -- .
  git -C "$ENGINE_SOURCE" clean -fdq -- packages
  python3 -I "$HERE/engine/prepare.py" "$ENGINE_SOURCE/packages" "$(command -v bun)"
  step "Checking its types"
  (cd "$ENGINE_SOURCE/packages/core" && bun check --no-script -b -p tsconfig.json)
}

engine_page() {
  tools
  [ "${JIDAI_PAGE:-1}" = 1 ] || return 0
  # Nothing of the client has changed since: the page would come out the same.
  if [ -f "$WORK/page/.made" ] && [ "$(cat "$WORK/page/.made")" = "${JIDAI_PAGE_FAST:-0}" ] && [ -z "$(find "$DESKTOP" -newer "$WORK/page/.made" -type f ! -path '*/target/*' ! -name Cargo.lock -print -quit)" ]; then
    return 0
  fi
  rustup target list --installed | grep -q wasm32-unknown-unknown || rustup target add wasm32-unknown-unknown
  step "Compiling the phone's page"
  (
    cd "$DESKTOP"
    export CARGO_TARGET_DIR=$WORK/target-web OPENCODE_WEB_FAST=${JIDAI_PAGE_FAST:-0}
    # Our packages join the release's lock file, which the script then takes as it is.
    cargo metadata --offline --format-version 1 >/dev/null 2>&1 || cargo fetch --target wasm32-unknown-unknown
    # PowerShell would tell its makers that it was started, and keep things in the home folder.
    export POWERSHELL_TELEMETRY_OPTOUT=1 POWERSHELL_UPDATECHECK=Off XDG_CACHE_HOME=$WORK/pwsh/cache XDG_DATA_HOME=$WORK/pwsh/data XDG_CONFIG_HOME=$WORK/pwsh/config
    nice -n 5 pwsh -NoProfile scripts/web.ps1 -NoServe -Out "$WORK/page"
    echo "${JIDAI_PAGE_FAST:-0}" >"$WORK/page/.made"
  )
}

engine_build() {
  engine_source
  step "Compiling the engine"
  local page=() packed=0 archive=$ENGINE_SOURCE/packages/cli/.cache/bun-app-archive.bin
  if [ "${JIDAI_PAGE:-1}" = 0 ]; then
    page=(--skip-web-ui)
    rm -f "$WORK/page/.packed"
  elif [ "$(stat -f %z "$archive" 2>/dev/null || echo 0)" -gt 1000000 ] && [ -f "$WORK/page/.packed" ] && [ "$WORK/page/.packed" -nt "$WORK/page/.made" ]; then
    packed=1
  fi
  (
    cd "$ENGINE_SOURCE/packages/cli"
    # "latest" is what the release calls a finished build: no trial features, no notes for developers.
    OPENCODE_WEB_DIR=$WORK/page JIDAI_PAGE_PACKED=$packed OPENCODE_CHANNEL=latest OPENCODE_VERSION=$ENGINE_VERSION JIDAI_VERSION=$VERSION \
      bun run script/build.ts --single --skip-install ${page[@]+"${page[@]}"} "--outdir=$ENGINE/dist" | grep -v '^ \|^opencode script\|^}'
  )
  [ "${JIDAI_PAGE:-1}" = 0 ] || touch "$WORK/page/.packed"
  cp "$ENGINE"/dist/cli-*/bin/jidai-engine "$ENGINE/jidai-engine"
  codesign --force --sign - --identifier app.jidai.code.engine "$ENGINE/jidai-engine" 2>/dev/null
  bun "$HERE/engine/licences.ts" "$ENGINE/dist/inputs.json" "$ENGINE_SOURCE/packages/cli" >"$ENGINE/LICENCES.md"
  # In a profile of its own: started by hand it would work in yours.
  JIDAI_CODE_HOME=$ENGINE/profile "$ENGINE/jidai-engine" --version
}

# Packed together they take half of what they would one by one, because all but the runtime is the same in them. That takes a few minutes, so
# it is done again only when the engine or the phone's page has changed.
engine_others() {
  local mark="$ENGINE_VERSION $(cat "$WORK/page/.made" 2>/dev/null || true) $(stat -f %m "$WORK/page/.made" 2>/dev/null || true)" name target engines=()
  if [ "${JIDAI_OTHERS:-1}" = 0 ]; then
    rm -f "$ENGINE/others.txz" "$ENGINE/others.made"
    return 0
  fi
  if [ -f "$ENGINE/others.txz" ] && [ "$(cat "$ENGINE/others.made" 2>/dev/null)" = "$mark" ]; then return 0; fi
  rm -rf "$ENGINE/others" "$ENGINE/others.txz" "$ENGINE/others.made"
  if [ ! -e "$ENGINE_SOURCE/node_modules/.jidai-others" ]; then
    step "Fetching what the engine needs on other systems, by the release's own lock file"
    (cd "$ENGINE_SOURCE" && bun install --frozen-lockfile --network-concurrency 16 --os='*' --cpu='*' --libc='*')
    touch "$ENGINE_SOURCE/node_modules/.jidai-others"
  fi
  # As uname says it, and the build of it that runs on every such computer.
  for name in linux-x64 linux-x64-musl darwin-x64 darwin-arm64 linux-arm64-musl linux-arm64; do
    case "$TARGET $name" in "aarch64-apple-darwin darwin-arm64" | "x86_64-apple-darwin darwin-x64") continue ;; esac
    case "$name" in
      *-x64) target=$name-baseline ;;
      *-x64-musl) target=${name%-musl}-baseline-musl ;;
      *) target=$name ;;
    esac
    step "Compiling the engine for $name"
    (
      cd "$ENGINE_SOURCE/packages/cli"
      local page=()
      [ "${JIDAI_PAGE:-1}" != 0 ] || page=(--skip-web-ui)
      OPENCODE_TARGET=$target OPENCODE_WEB_DIR=$WORK/page JIDAI_PAGE_PACKED=1 OPENCODE_CHANNEL=latest OPENCODE_VERSION=$ENGINE_VERSION JIDAI_VERSION=$VERSION \
        bun run script/build.ts --skip-install ${page[@]+"${page[@]}"} "--outdir=$ENGINE/others/$name" >"$ENGINE/others.log" 2>&1 || { tail -30 "$ENGINE/others.log" >&2; exit 1; }
    )
    mv "$ENGINE/others/$name"/cli-*/bin/jidai-engine "$ENGINE/others/$name.engine"
    case "$name" in darwin-*) codesign --force --sign - --identifier app.jidai.code.engine "$ENGINE/others/$name.engine" 2>/dev/null ;; esac
    grep -qaF "$ENGINE_VERSION" "$ENGINE/others/$name.engine" || { echo "The engine for $name isn't $ENGINE_VERSION" >&2; return 1; }
    engines+=("$ENGINE/others/$name.engine")
  done
  step "Packing the engines for other systems"
  python3 -I "$HERE/engine/pack.py" "$ENGINE/others.txz" "${engines[@]}"
  rm -rf "$ENGINE/others"
  echo "$mark" >"$ENGINE/others.made"
}
