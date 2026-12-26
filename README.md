# BetterThanOutlook · Neon Relay

I built **Neon Relay** because I am *so* done with Outlook. Seriously, why does a mail app feel like it's trying to drag a whole aircraft carrier across my Mac? Microsoft is honestly exhausting—and let's be real, who actually asked for Copilot jammed into every single corner of their inbox???

So I ditched the bloat and built a fast, lightweight macOS app in **Rust** that puts your **Mail, Calendar, and Reminders** back in one clean place. No bloated corporate suite, no AI nag banners, just the stuff you actually need to get through your day.

## Why It Beats Outlook (and Actually Feels Nice to Use)

- **Zero accounts, zero servers, zero BS.** Neon Relay has no self-hosted server, no sign-up wall, and no extra login. It locally bridges the accounts you already set up in **Apple Mail** and plugs straight into your existing macOS **Calendar & Reminders** via EventKit. Apple Mail handles syncing; Neon Relay just makes it pleasant to use.
- **Snappy local-first Mail.** Uses an in-memory + local SQLite cache so switching between accounts and folders doesn't turn into a loading-spinner marathon. It stores only lightweight metadata and short snippets (never full email files or attachments), and it doesn't mess with Apple Mail's private database.
- **Mail that stays in your control.** Supports multiple Apple Mail accounts (auto-detects Google or lets you pick whatever you want), custom mailboxes, nested subfolders, read/star toggles, and one-click conversion from an email into a calendar event or reminder. Replying or hitting `⌘N` hands drafts right back to Apple Mail—so no accidental auto-sends or surprise deletions.
- **A Calendar you'll actually want to look at.** Switch between Daily Overview, Month view, a 30-day list, or a 3-day side-by-side column view with your native macOS calendar colors. Jump straight back to today with `⌘T`, drag on the timeline in 15-minute increments, spin the time wheel to adjust durations, and hide noisy holiday or subscription calendars whenever you want.
- **Reminders & Smart Lists.** Tasks due today stand out with a red glow, neatly sorted ahead of overdue, upcoming, and undated items. Filter by the next 7 days, priority, flags, or `#tags` inside titles/notes, and save your favorite combinations as reusable Smart Lists.
- **Optional weather (and bilingual UI).** Check optional hourly forecasts powered by [Open-Meteo](https://open-meteo.com/)—if you're offline, everything else still works fine. You can toggle between **English** and **繁體中文** anytime inside *Connections & Settings*.

## Download & Setup

1. Grab the DMG from [GitHub Releases](https://github.com/dddoooouble/BetterThanOutlook/releases/latest) (**Apple Silicon**, **macOS 14 or later**).
2. Open it and drag **NeonRelay** into **Applications**.
3. If macOS pops up a verification prompt on first launch, follow [Apple's support guide](https://support.apple.com/en-us/102445).
4. Grant Calendar, Reminders, and Mail Automation permissions when prompted so it can read your real data (you can switch between **English** and **繁體中文** in *Connections & Settings*).

## Auto-Updates

Starting with **0.9.0**, Neon Relay automatically checks GitHub for new releases. When an update is ready, just click the update notice in the sidebar and hit **Update & Restart**. If you're still on **0.8.0 or older**, you'll need to install the new DMG manually once—smooth sailing from there.
