# BotEngine

Standalone Android WhatsApp Multi-Device bot engine powered by `Nancy-Bot` & embedded `nodejs-mobile`.

<p align="left">
  <a href="https://github.com/usernamezain/Nancy-Bot-APk/releases/latest/download/BotEngine-latest.apk">
    <img src="https://img.shields.io/badge/Download%20APK-BotEngine--latest.apk-7ED321?style=for-the-badge&logo=android&logoColor=000000&labelColor=0D0D0D" alt="Download BotEngine APK" />
  </a>
</p>

**[⬇️ Direct Download (`BotEngine-latest.apk`)](https://github.com/usernamezain/Nancy-Bot-APk/releases/latest/download/BotEngine-latest.apk)** · **[View All Releases](https://github.com/usernamezain/Nancy-Bot-APk/releases)**

---

## 3-Step Quick Install

1. Tap **Download APK** above on your Android phone (`arm64-v8a`).
2. Open `BotEngine-latest.apk` and allow **Install unknown apps** if prompted.
3. Open **BotEngine**, tap **Auto Setup & Start**, and link WhatsApp with your real Baileys pairing code or QR.

---

## Features

- **Bundled Android Bionic `libnode.so`** — embedded `nodejs-mobile` runtime directly inside the APK (no Termux required)
- **Encrypted In-App Vault** — AES-GCM protected capture for View-Once media, Anti-Delete messages, Saved Media, and Notes
- **Live `.env` Editor** — edit, search, mask/unmask secrets, and sync live with WhatsApp owner commands (`.env`, `.var`, `.prefix`)
- **Modular Plugin Store & Storage Review** — lazy-install commands organized into category folders with live disk usage metrics
- **Unkillable Foreground Engine** — `START_STICKY` foreground service with `PARTIAL_WAKE_LOCK` and real-time terminal console
