#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

./build.sh >&2

app="$PWD/NeonRelay.app"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
arch=$(lipo -archs "$app/Contents/MacOS/neon-relay")
name="NeonRelay-${version}-macOS-${arch// /-}.dmg"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

mkdir "$stage/image"
ditto --noextattr --norsrc "$app" "$stage/image/NeonRelay.app"
codesign --verify --strict "$stage/image/NeonRelay.app"
ln -s /Applications "$stage/image/Applications"
hdiutil create -volname "Neon Relay" -format UDZO -srcfolder "$stage/image" "$stage/$name" >&2
hdiutil verify "$stage/$name" >&2
mv -f "$stage/$name" "target/release/$name"
printf '%s\n' "$PWD/target/release/$name"
