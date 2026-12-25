# BetterThanOutlook · Neon Relay

我做 Neon Relay 是為了替代 Outlook。不想再被微軟臃腫的軟體綁住，就用 Rust 打造一個把郵件、行事曆和提醒整合起來的 macOS App。

郵件在本機橋接 Apple Mail 已設定好的帳號，行事曆和提醒沿用 macOS 現有資料。Neon Relay 沒有自架伺服器，也不用註冊會員或額外登入。郵件同步由 Apple Mail 處理，選用城市的天氣預報由 Open-Meteo 提供。

從 [GitHub Releases](https://github.com/dddoooouble/BetterThanOutlook/releases/latest) 下載 DMG（Apple Silicon，macOS 14 以上），開啟後把 NeonRelay 拖到 Applications。首次開啟若看到驗證提示，可參考 [Apple 的說明](https://support.apple.com/en-us/102445)。在「連接與設定」可切換繁體中文與 English。

開發時執行 `./update.sh "更新說明"` 測試、建置、更新本機 App，並提交及 push 到 GitHub。新增檔案請先用 `git add` 納入。執行 `./package-dmg.sh` 可建置 DMG。[使用與版本筆記](docs/usage.md)
