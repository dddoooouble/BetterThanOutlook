#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

if [ "$#" -gt 1 ]; then
  echo 'Usage: ./release.sh ["release notes"]' >&2
  exit 2
fi

repo=dddoooouble/BetterThanOutlook
github_url="https://github.com/$repo"
key_path="${TAURI_SIGNING_PRIVATE_KEY_PATH:-$HOME/.config/neon-relay/updater.key}"
public_key=$(node -p 'require("./tauri.conf.json").plugins.updater.pubkey')
version=$(node -p 'require("./tauri.conf.json").version')
tag="v$version"
commit=$(git rev-parse HEAD)

if [ ! -s "$key_path" ] || [ ! -s "$key_path.pub" ] || \
   [ "$(tr -d '\n' < "$key_path.pub")" != "$public_key" ]; then
  echo 'The original updater signing key and its matching .pub file are required.' >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ] || \
   [ "$(git ls-remote "$github_url.git" refs/heads/main | cut -f1)" != "$commit" ]; then
  echo 'Publish from a clean checkout of the commit pushed to GitHub main.' >&2
  exit 1
fi
if gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  echo "GitHub Release $tag already exists. Bump the version before publishing." >&2
  exit 1
fi

dmg=$(./package-dmg.sh)
binary="$PWD/NeonRelay.app/Contents/MacOS/neon-relay"
if [ "$(lipo -archs "$binary")" != arm64 ] || \
   [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' NeonRelay.app/Contents/Info.plist)" != "$version" ] || \
   [ -n "$(git status --porcelain)" ]; then
  echo 'The built app must match the release version, architecture, and clean checkout.' >&2
  exit 1
fi

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
archive="NeonRelay-${version}-macOS-arm64.app.tar.gz"
tar --no-mac-metadata -czf "$stage/$archive" -C "$PWD" NeonRelay.app
mkdir "$stage/check"
tar -xzf "$stage/$archive" -C "$stage/check"
codesign --verify --strict "$stage/check/NeonRelay.app"

unset TAURI_SIGNING_PRIVATE_KEY
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
npm exec --yes --package=@tauri-apps/cli@2.13.1 -- tauri signer sign \
  --private-key-path "$key_path" --app-version "$version" "$stage/$archive"
node - "$version" "$github_url/releases/download/$tag/$archive" "$stage/$archive.sig" "$stage/latest.json" <<'JS'
const fs = require("node:fs");
const [version, url, signaturePath, output] = process.argv.slice(2);
const signature = fs.readFileSync(signaturePath, "utf8").trim();
if (!signature) throw new Error("Missing update signature");
fs.writeFileSync(output, JSON.stringify({
  version,
  platforms: { "darwin-aarch64": { signature, url } },
}, null, 2) + "\n");
JS

notes=${1:-"Neon Relay $version · macOS 14+ · Apple Silicon"}
gh release create "$tag" "$dmg" "$stage/$archive" "$stage/$archive.sig" "$stage/latest.json" \
  --repo "$repo" --target "$commit" --title "Neon Relay $version" --notes "$notes" --latest
