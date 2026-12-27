# Sourced by engine.sh: the programs the engine, the phone's page and the browser are built with, fetched once into the work folder and
# checked against their makers' fingerprints. Nothing is installed outside it.
#
# Bun is the version the release asks for ("packageManager" in its package.json). The page is put together by the release's own
# script, which is written for PowerShell.
TOOLS=$WORK/tools
case $TARGET in
aarch64-apple-darwin) BUN=bun-darwin-aarch64 PWSH=osx-arm64 BINARYEN=arm64-macos ;;
*) BUN=bun-darwin-x64 PWSH=osx-x64 BINARYEN=x86_64-macos ;;
esac

BUN_FROM=https://github.com/oven-sh/bun/releases/download/bun-v1.4.4
BUN_ARM=c240d7f0ccb90c263a849fcdb09b7ee62630d921348ed6aafda86b9d577bc510
BUN_INTEL=50a3491f73abc2fe81673171a85762d3bc2cc1680ccecadd983de99adf77977e

# tool NAME URL SHA256: unpacks into $TOOLS/NAME
tool() {
  [ -d "$TOOLS/$1" ] && return
  step "Fetching $1"
  local part=$TOOLS/$1.part
  rm -rf "$part"
  mkdir -p "$part/in"
  curl --proto '=https' --tlsv1.2 -sSfL "$2" -o "$part/file"
  if [ "$(shasum -a 256 "$part/file" | cut -d' ' -f1)" != "$3" ]; then
    echo "$2 is not the file it should be" >&2
    exit 1
  fi
  case $2 in *.zip) unzip -q "$part/file" -d "$part/in" ;; *) tar -xf "$part/file" -C "$part/in" ;; esac
  mv "$part/in" "$TOOLS/$1"
  rm -rf "$part"
}

tools() {
  mkdir -p "$TOOLS"
  if [ "${JIDAI_ONLY:-}" = engine ]; then
    case $TARGET in
    aarch64-apple-darwin) tool bun-1.4.4 "$BUN_FROM/$BUN.zip" "$BUN_ARM" ;;
    *) tool bun-1.4.4 "$BUN_FROM/$BUN.zip" "$BUN_INTEL" ;;
    esac
    export PATH="$TOOLS/bun-1.4.4/$BUN:$PATH"
    return
  fi
  case $TARGET in
  aarch64-apple-darwin)
    tool bun-1.4.4 "$BUN_FROM/$BUN.zip" "$BUN_ARM"
    tool powershell-7.5.4 "https://github.com/PowerShell/PowerShell/releases/download/v7.5.4/powershell-7.5.4-$PWSH.tar.gz" 3aaadd7ca62f1e4dbe59145b6af24e926d61f8da8a4782bc535e500c184135f0
    tool binaryen-134.a "https://github.com/WebAssembly/binaryen/releases/download/version_134.a/binaryen-version_134.a-$BINARYEN.tar.gz" 59b85a599916ea2956cf2cd83d7daf26911b3aa695c2102bb1daf39b818d732c
    tool wasm-bindgen-0.2.129 "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.129/wasm-bindgen-0.2.129-$TARGET.tar.gz" 81d4a23d56b3c3eb8187658329116d50e0b228a93b343825fb71f70179051cd1
    ;;
  *)
    tool bun-1.4.4 "$BUN_FROM/$BUN.zip" "$BUN_INTEL"
    tool powershell-7.5.4 "https://github.com/PowerShell/PowerShell/releases/download/v7.5.4/powershell-7.5.4-$PWSH.tar.gz" cd16a04c1b99cdacbdc0337b0fd0da50dbf1a8b4e8437bcb4ca9118ef729211a
    tool binaryen-134.a "https://github.com/WebAssembly/binaryen/releases/download/version_134.a/binaryen-version_134.a-$BINARYEN.tar.gz" d79456af91d338282f04bce729445c84da569442b91fb1f0eab2c94175ed99ac
    tool wasm-bindgen-0.2.129 "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.129/wasm-bindgen-0.2.129-$TARGET.tar.gz" 7e028879a68ec53dae14048b55cc5215f6df75b17a9c1426fac8fa086d3202fd
    ;;
  esac
  # Chromium's own glue for programs around it (companions.sh) is put together with these two.
  tool cmake-4.5.2 https://github.com/Kitware/CMake/releases/download/v4.5.2/cmake-4.5.2-macos-universal.tar.gz 55d0cc30ab949dfa074a84cce5b90b45554ed035e032cd6470bc8dae09e86778
  tool ninja-1.13.2 https://github.com/ninja-build/ninja/releases/download/v1.13.2/ninja-mac.zip c99048673aa765960a99cf10c6ddb9f1fad506099ff0a0e137ad8960a88f321b
  chmod +x "$TOOLS/powershell-7.5.4/pwsh"
  local dir
  for dir in "$TOOLS/bun-1.4.4/$BUN" "$TOOLS/powershell-7.5.4" "$TOOLS"/binaryen-134.a/*/bin "$TOOLS"/wasm-bindgen-0.2.129/* \
    "$TOOLS"/cmake-4.5.2/*/CMake.app/Contents/bin "$TOOLS/ninja-1.13.2"; do
    PATH=$dir:$PATH
  done
  export PATH
}
