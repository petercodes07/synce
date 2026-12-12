#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
destination="${1:-$PWD/dist}"
mkdir -p "$destination"
destination="$(cd "$destination" && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
bundle="$scratch/Synce.app"
mkdir -p "$bundle/Contents/"{MacOS,Resources/Studio}
node desktop/bundle.mjs "$bundle/Contents/Resources/Studio"
cp desktop/Info.plist "$bundle/Contents/"
xcrun swiftc -swift-version 5 -target "$(uname -m)-apple-macosx13.0" -O desktop/Synce.swift -o "$bundle/Contents/MacOS/Synce"
xcrun swift desktop/icon.swift "$scratch"
iconutil -c icns "$scratch/Synce.iconset" -o "$bundle/Contents/Resources/Synce.icns"
codesign --force --sign - "$bundle"
ditto "$bundle" "$destination/Synce.app"
printf 'Built %s\n' "$destination/Synce.app"
