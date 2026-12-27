# Sourced by build.sh and dev.sh after env.sh: the programs behind the browser panel and the Office preview, from the release's source under our name.
#
#   companions      -> $COMPANIONS/jidai-code Browser.app, $COMPANIONS/jidai-code Office.app, $COMPANIONS/LICENCES.md
#
# The browser is a shell around Chromium, which OpenCode's makers publish finished, with the video and sound formats (H.264, AAC, HEVC) that the usual
# one leaves out. Whoever gives a finished app to others answers for the patents on those (docs/ROADMAP.md).
COMPANIONS=$WORK/companions
CEF_NAME=158.0.7+g8900448+chromium-158.0.8127.108
case $TARGET in
aarch64-apple-darwin) CEF_FOR=macosarm64 CEF_IN=cef_macos_aarch64 CEF_SHA=cdf694e055f7158de553ce39f71d65f69cba7f315092114ae72fa6dba66a72da ;;
*) CEF_FOR=macosx64 CEF_IN=cef_macos_x86_64 CEF_SHA=6298cc61ccd8778ab3a9ac5e7b7727ccb4db05133f3f3fe7aff8c48c80e51b87 ;;
esac

# The finished Chromium, laid out as the crate around it expects.
chromium() {
  local name=cef_binary_${CEF_NAME}_${CEF_FOR}_minimal
  CEF_DIR=$WORK/cef/${CEF_NAME%%+*}/$CEF_IN
  # The crate would fetch another one, without the formats above, if its version and ours differed.
  grep -q "^version = \".*+${CEF_NAME%%+*}\"" "$DESKTOP/apps/browser-engine/Cargo.lock" || { echo "The browser asks for another Chromium than companions.sh fetches" >&2; exit 1; }
  if [ ! -f "$CEF_DIR/archive.json" ]; then
    step "Fetching Chromium ${CEF_NAME##*-}"
    mkdir -p "$WORK/cef"
    [ -f "$WORK/cef/$name.tar.bz2" ] || {
      curl --proto '=https' --tlsv1.2 -sSfL --retry 3 -C - -o "$WORK/cef/$name.part" "https://github.com/anomalyco/cef-builds/releases/download/${CEF_NAME//+/%2B}/${name//+/%2B}.tar.bz2"
      mv "$WORK/cef/$name.part" "$WORK/cef/$name.tar.bz2"
    }
    if [ "$(shasum -a 256 "$WORK/cef/$name.tar.bz2" | cut -d' ' -f1)" != "$CEF_SHA" ]; then
      rm "$WORK/cef/$name.tar.bz2"
      echo "Chromium is not the file it should be" >&2
      exit 1
    fi
    local part=$WORK/cef/part item
    rm -rf "$part" "$CEF_DIR"
    mkdir -p "$part" "$(dirname "$CEF_DIR")"
    tar -xjf "$WORK/cef/$name.tar.bz2" -C "$part"
    for item in CMakeLists.txt cmake include libcef_dll CREDITS.html LICENSE.txt; do mv "$part/$name/$item" "$part/$name/Release/"; done
    printf '{ "type": "minimal", "name": "%s", "sha1": "%s", "sha256": "%s" }\n' "$name.tar.bz2" "$(shasum -a 1 "$WORK/cef/$name.tar.bz2" | cut -d' ' -f1)" "$CEF_SHA" >"$part/$name/Release/archive.json"
    mv "$part/$name/Release" "$CEF_DIR"
    rm -rf "$part" "$WORK/cef/$name.tar.bz2"
  fi
}

# bundle APP PROGRAM NAME ID VERSION EXTRA: a small app around one program
bundle() {
  mkdir -p "$1/Contents/MacOS" "$1/Contents/Resources"
  cp "$2" "$1/Contents/MacOS/$3"
  cat >"$1/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$3</string>
  <key>CFBundleDisplayName</key><string>$(basename "$1" .app)</string>
  <key>CFBundleIdentifier</key><string>$4</string>
  <key>CFBundleExecutable</key><string>$3</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>$5</string>
  <key>CFBundleShortVersionString</key><string>$5</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  $6
</dict></plist>
PLIST
  plutil -lint -s "$1/Contents/Info.plist"
}

browser() {
  chromium
  local target=$WORK/target-browser app="$COMPANIONS/jidai-code Browser.app" version suffix id
  (
    cd "$DESKTOP/apps/browser-engine"
    export CEF_PATH=$WORK/cef CARGO_TARGET_DIR=$target
    nice -n 5 cargo build -j "$JOBS" --locked --release --target "$TARGET" --bins
  )
  version=$(sed -n 's/^pub const ENGINE_REVISION: u32 = \([0-9]*\);$/\1/p' "$DESKTOP/crates/browser-pane/src/installer.rs")
  version=${CEF_NAME%%+*}.$version
  local calm='<key>LSUIElement</key><string>1</string><key>LSEnvironment</key><dict><key>MallocNanoZone</key><string>0</string></dict>'
  rm -rf "$app"
  bundle "$app" "$target/$TARGET/release/opencode-browser-engine" jidai-browser app.jidai.code.browser "$version" "$calm
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCameraUsageDescription</key><string>jidai-code lets websites you allow in the browser panel use your camera.</string>
  <key>NSMicrophoneUsageDescription</key><string>jidai-code uses your microphone for voice calls and lets websites you allow in the browser panel use it.</string>"
  local chromium="$app/Contents/Frameworks/Chromium Embedded Framework.framework"
  mkdir -p "$app/Contents/Frameworks"
  ditto "$CEF_DIR/Chromium Embedded Framework.framework" "$chromium"
  # Drawing without a graphics chip, which no Mac needs, and the languages of windows that are never shown.
  rm -f "$chromium"/Libraries/{libvk_swiftshader.dylib,vk_swiftshader_icd.json,libvulkan.dylib}
  find "$chromium/Resources" -maxdepth 1 -name '*.lproj' ! -name en.lproj -exec rm -rf {} +
  cp "$CEF_DIR/LICENSE.txt" "$app/Contents/Resources/CEF-LICENSE.txt"
  cp "$CEF_DIR/CREDITS.html" "$app/Contents/Resources/Chromium-CREDITS.html"
  # Chromium does its work in helpers, and finds them by these names.
  for suffix in "Helper" "Helper (GPU)" "Helper (Renderer)" "Helper (Plugin)" "Helper (Alerts)"; do
    id=$(printf '%s' "$suffix" | tr ' ()' '-' | tr '[:upper:]' '[:lower:]' | sed 's/--*/-/g; s/-$//')
    bundle "$app/Contents/Frameworks/jidai-browser $suffix.app" "$target/$TARGET/release/opencode-browser-engine-helper" "jidai-browser $suffix" "app.jidai.code.browser.$id" "$version" "$calm"
    rmdir "$app/Contents/Frameworks/jidai-browser $suffix.app/Contents/Resources"
  done
}

office() {
  local target=$WORK/target-office app="$COMPANIONS/jidai-code Office.app" version
  version=$(grep -A1 '^name = "betteroffice-opc"$' "$DESKTOP/apps/office-engine/Cargo.lock" | sed -n 's/^version = "\(.*\)"$/\1/p')
  version=$version.$(sed -n 's/^pub const OFFICE_ENGINE_REVISION: u32 = \([0-9]*\);$/\1/p' "$DESKTOP/features/office/src/engine/installer.rs")
  (
    cd "$DESKTOP/apps/office-engine"
    export CARGO_TARGET_DIR=$target OPENCODE_OFFICE_ENGINE_VERSION=$version
    nice -n 5 cargo build -j "$JOBS" --locked --release --target "$TARGET"
  )
  rm -rf "$app"
  bundle "$app" "$target/$TARGET/release/opencode-office-engine" jidai-office app.jidai.code.office "$version" '<key>LSBackgroundOnly</key><true/>'
  strip -x "$app/Contents/MacOS/jidai-office"
  rmdir "$app/Contents/Resources"
}

companions() {
  tools
  step "Compiling the browser and the Office preview"
  mkdir -p "$COMPANIONS"
  browser
  office
  python3 -I "$HERE/crates.py" "$TARGET" "$DESKTOP/apps/browser-engine" "$DESKTOP/apps/office-engine" >"$COMPANIONS/LICENCES.md"
}
