# Sourced by build.sh: who vouches for the finished app.
#
#   JIDAI_TEAM   the Apple developer team that signs it, by its identifier (env.sh)
#   JIDAI_SIGN   0: nobody does, as without a team. The app then runs on this computer, and its browser keeps website sign-ins with a key that isn't secret
#
# Apple's own tool signs, with the account that is signed in to Xcode. It makes the "Developer ID Application" certificate when there is none, and
# the key to it stays with Apple: there is nothing here that could be copied, and no password is asked for. It needs the internet.

# certify APP: the app in place, signed by the team. What it may do, and that it is protected from other programs, is taken from the signature it has.
certify() {
  local app=$1 work plist=/usr/libexec/PlistBuddy info=$1/Contents/Info.plist archive
  work=$(mktemp -d)
  archive=$work/app.xcarchive
  mkdir -p "$archive/Products/Applications"
  ditto "$app" "$archive/Products/Applications/$(basename "$app")"
  "$plist" -c "Add :ArchiveVersion integer 2" -c "Add :Name string app" -c "Add :SchemeName string app" -c "Add :CreationDate date '$(LC_ALL=C date '+%a %b %d %T %Y')'" \
    -c "Add :ApplicationProperties dict" -c "Add :ApplicationProperties:ApplicationPath string Applications/$(basename "$app")" \
    -c "Add :ApplicationProperties:CFBundleIdentifier string $("$plist" -c 'Print :CFBundleIdentifier' "$info")" \
    -c "Add :ApplicationProperties:CFBundleShortVersionString string $("$plist" -c 'Print :CFBundleShortVersionString' "$info")" \
    -c "Add :ApplicationProperties:CFBundleVersion string $("$plist" -c 'Print :CFBundleVersion' "$info")" \
    -c "Add :ApplicationProperties:SigningIdentity string -" -c "Add :ApplicationProperties:Team string $JIDAI_TEAM" "$archive/Info.plist" >/dev/null
  "$plist" -c "Add :method string developer-id" -c "Add :signingStyle string automatic" -c "Add :destination string export" -c "Add :teamID string $JIDAI_TEAM" "$work/options.plist" >/dev/null
  if ! xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist "$work/options.plist" -exportPath "$work/out" -allowProvisioningUpdates >"$work/log" 2>&1; then
    grep -i 'error' "$work/log" >&2 || tail -5 "$work/log" >&2
    echo "The app can't be signed for team $JIDAI_TEAM. Sign in to Xcode (Settings, Apple Accounts), set JIDAI_TEAM to your own team, or build with JIDAI_SIGN=0." >&2
    rm -rf "$work"
    return 1
  fi
  rm -rf "$app"
  ditto "$work/out/$(basename "$app")" "$app"
  rm -rf "$work"
}

# Before anything is compiled: an empty app, so that a missing account is noticed now and not in an hour.
sign_check() {
  [ "${JIDAI_SIGN:-1}" = 1 ] || return 0
  step "Checking that the app can be signed"
  local work app
  work=$(mktemp -d)
  app=$work/Probe.app
  mkdir -p "$app/Contents/MacOS"
  echo 'int main(void) { return 0; }' >"$work/probe.c"
  clang "$work/probe.c" -o "$app/Contents/MacOS/Probe"
  /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string app.jidai.code.probe" -c "Add :CFBundleExecutable string Probe" -c "Add :CFBundleName string Probe" \
    -c "Add :CFBundlePackageType string APPL" -c "Add :CFBundleVersion string 1" -c "Add :CFBundleShortVersionString string 1" "$app/Contents/Info.plist" >/dev/null
  codesign --force --sign - "$app" 2>/dev/null
  certify "$app"
  rm -rf "$work"
}

# sign_app APP: from the inside out, each program with what it may do and no more. Those are the release's own lists.
sign_app() {
  local app=$1 rights=$PRISTINE/.github/release/entitlements options=() file browser="$1/Contents/Helpers/jidai-code Browser.app"
  # Protection from other programs asks for a signature by somebody.
  [ "${JIDAI_SIGN:-1}" = 0 ] || options=(--options runtime)
  seal() { codesign --force --sign - ${options[@]+"${options[@]}"} "$@" 2>/dev/null; }
  local chromium="$browser/Contents/Frameworks/Chromium Embedded Framework.framework"
  for file in "$chromium"/Libraries/*.dylib; do seal "$file"; done
  seal "$chromium"
  for file in "$browser"/Contents/Frameworks/*.app "$browser"; do seal --entitlements "$rights/browser-engine.plist" "$file"; done
  seal "$app/Contents/Helpers/jidai-code Office.app"
  seal --identifier app.jidai.code.engine --entitlements "$rights/desktop-cli.plist" "$app/Contents/Resources/jidai-engine"
  seal --entitlements "$rights/desktop.plist" "$app"
  if [ "${JIDAI_SIGN:-1}" = 1 ]; then certify "$app"; fi
  codesign --verify --deep --strict "$app"
  [ "${JIDAI_SIGN:-1}" = 1 ] || return 0
  # Every program in it, and by this team.
  find "$app" -type f -print0 | while IFS= read -r -d '' file; do
    case $(file -b "$file") in *Mach-O*) ;; *) continue ;; esac
    case $(codesign -dvv "$file" 2>&1) in
    *"TeamIdentifier=$JIDAI_TEAM"*) ;;
    *) echo "${file#"$app/"} isn't signed by $JIDAI_TEAM" >&2; exit 1 ;;
    esac
  done
}
