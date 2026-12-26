#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"

if [ "$#" -gt 1 ]; then
  echo '用法：./update.sh [--local | "更新說明"]' >&2
  exit 2
fi

readonly commit_message="${1:-Update Neon Relay}"
if [ "${1:-}" != --local ]; then
  git remote get-url origin >/dev/null
  git symbolic-ref --quiet HEAD >/dev/null
  if [ -n "$(git ls-files --others --exclude-standard)" ]; then
    echo "請先用 git add 納入本次新增的來源檔案。" >&2
    git ls-files --others --exclude-standard >&2
    exit 1
  fi
fi

readonly bundle_id="studio.neon.relay"
readonly executable_name="neon-relay"
readonly source_app="$PWD/NeonRelay.app"
readonly installed_app="${NEON_RELAY_APP_PATH:-/Applications/NeonRelay.app}"
readonly installed_parent="$(dirname "$installed_app")"

bundle_id_for() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' \
    "$1/Contents/Info.plist" 2>/dev/null
}

if [ -e "$installed_app" ] && [ "$(bundle_id_for "$installed_app")" != "$bundle_id" ]; then
  echo "拒絕更新：$installed_app 不是 $bundle_id" >&2
  exit 1
fi

echo "==> 測試並建置 Neon Relay"
./build.sh

if [ ! -d "$source_app" ] || [ "$(bundle_id_for "$source_app")" != "$bundle_id" ]; then
  echo "建置結果無效：$source_app" >&2
  exit 1
fi

stage_dir="$(mktemp -d "$installed_parent/.NeonRelay-update.XXXXXX")" || {
  echo "無法寫入 $installed_parent；請確認目前帳號有權限更新 App。" >&2
  exit 1
}
staged_app="$stage_dir/NeonRelay.app"
backup_app="$stage_dir/Previous.app"
verified_install=false

cleanup() {
  if [ "$verified_install" = false ] && [ -e "$backup_app" ]; then
    if [ -e "$installed_app" ] || ! mv "$backup_app" "$installed_app"; then
      printf '舊版本備份保留在 %s\n' "$backup_app" >&2
      return
    fi
  fi
  rm -rf "$stage_dir"
}
trap cleanup EXIT

ditto --noextattr --norsrc "$source_app" "$staged_app"
codesign --verify --strict "$staged_app"

was_running=false
if pgrep -x "$executable_name" >/dev/null; then
  was_running=true
  echo "==> 關閉目前執行中的 Neon Relay"
  osascript -e 'tell application id "studio.neon.relay" to quit' >/dev/null 2>&1 || true

  for _ in {1..50}; do
    if ! pgrep -x "$executable_name" >/dev/null; then
      break
    fi
    sleep 0.1
  done

  if pgrep -x "$executable_name" >/dev/null; then
    echo "Neon Relay 尚未結束，已取消更新；請關閉 App 後再試一次。" >&2
    exit 1
  fi
fi

echo "==> 更新 $installed_app"
if [ -e "$installed_app" ]; then
  mv "$installed_app" "$backup_app"
fi

if ! mv "$staged_app" "$installed_app"; then
  echo "安裝失敗。" >&2
  exit 1
fi

if ! codesign --verify --strict "$installed_app" || \
   [ "$(bundle_id_for "$installed_app")" != "$bundle_id" ]; then
  mv "$installed_app" "$stage_dir/Failed.app"
  echo "安裝驗證失敗。" >&2
  exit 1
fi
verified_install=true

if [ "$was_running" = true ]; then
  echo "==> 重新開啟 Neon Relay"
  open "$installed_app" || echo "已更新 App，請從 Applications 重新開啟。" >&2
fi

if [ "${1:-}" = --local ]; then
  echo "完成：本機 $installed_app 已更新。"
  exit 0
fi

echo "==> 本機 App 已更新，提交並推送原始碼"
git add -u -- .
if ! git diff --cached --quiet; then
  git commit -m "$commit_message"
fi
if ! git push --set-upstream origin HEAD; then
  echo "本機 App 已更新。GitHub 推送失敗，排除錯誤後可用 git push --set-upstream origin HEAD 重試。" >&2
  exit 1
fi

echo "完成：$installed_app 已更新，原始碼已推送。"
