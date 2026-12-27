#!/usr/bin/env bash
# Builds only the engine, without the window: for jidai-agent, which runs on it, and for the tests that need one.
#
#   app/engine-only.sh [OUT]          (default: dist/jidai-engine)
#
# Needs git, node, python3 and Xcode's command line tools. It fetches the release, its packages and Bun into the work folder and touches
# nothing outside it. There is no page for a phone in this engine.
set -euo pipefail
OUT=${1:-$(cd "$(dirname "$0")/.." && pwd)/dist/jidai-engine}
export JIDAI_ONLY=engine JIDAI_PAGE=0
# shellcheck source=app/env.sh
. "$(dirname "$0")/env.sh"
# shellcheck source=app/engine.sh
. "$HERE/engine.sh"
engine_build
mkdir -p "$(dirname "$OUT")"
# A new file each time: macOS ends a program whose file was changed in place.
rm -f "$OUT"
cp "$ENGINE/jidai-engine" "$OUT"
cp "$ENGINE/LICENCES.md" "$OUT-LICENCES.md"
step "Built $OUT ($ENGINE_VERSION)"
