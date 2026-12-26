#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/NeonRelay.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources" target/icon.iconset
swift -module-cache-path "$stage/swiftcache" icon.swift "$stage/icon.png"
for n in 16 32 128 256 512; do
 sips -z $n $n "$stage/icon.png" --out "target/icon.iconset/icon_${n}x${n}.png" >/dev/null
 sips -z $((n*2)) $((n*2)) "$stage/icon.png" --out "target/icon.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
python3 icns.py "$app/Resources/icon.icns"
cargo test --locked
cargo build --release --locked
cp Info.plist "$app/"
cp target/release/neon-relay "$app/MacOS/"
strip -x "$app/MacOS/neon-relay"

codesign --force --sign - "$stage/NeonRelay.app"
codesign --verify --strict "$stage/NeonRelay.app"
ditto --noextattr --norsrc "$stage/NeonRelay.app" "target/Next.app"
if [ -d NeonRelay.app ]; then mv NeonRelay.app "$stage/Previous.app"; fi
mv target/Next.app NeonRelay.app
codesign --verify NeonRelay.app
