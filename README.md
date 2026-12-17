# Quiz Platform

Host and play live, interactive multiplayer quizzes directly in the browser — **no accounts, no installs, and no database servers required.**

## Try the Live Website

Visit **[https://omkar-pawar-dev.github.io/quiz-platform/](https://omkar-pawar-dev.github.io/quiz-platform/)** — it is online and ready to try anytime:

- **Host a Quiz:** Click **Open Host Studio** (or open `/?host=1`), build or import a quiz, and open a live lobby with a 6-character room code, shareable link, and QR code.
- **Join a Game:** Enter a room code on the home page (or scan/open the host's `?room=CODE` link) with any nickname and play from desktop or mobile.

*(Note: The static web app is always online on GitHub Pages; if the free signaling server has been idle for a while, creating or joining the very first room may take ~30–50 seconds to wake up.)*

## Use Cases

- **Classrooms & Study Groups:** Run quick comprehension checks, image-identification rounds, or timeline ordering exercises without forcing students to create accounts.
- **Meetups, Workshops & Hackathons:** Share a QR code or 6-letter join link on a projector so up to 250 attendees can join from their phones on Wi-Fi or cellular data.
- **Team Icebreakers & Trivia Nights:** Build a question bank in Excel or Google Sheets using the built-in CSV template, upload it in seconds, and play right away.

## Key Features

- **6 Interactive Question Types**
  - Multiple Choice
  - Image-Based (`https://` URL or uploaded JPEG/PNG/WebP)
  - True / False (with customizable labels)
  - Fill in the Blank (multiple accepted answers, configurable case/whitespace normalization)
  - Ordering (drag/reorder items; automatically shuffled for players)
  - Numeric (target value with configurable `±` tolerance and display unit)
- **Spreadsheet-Friendly Question Authoring:** Download the CSV template (`question-bank.template.csv`), edit questions in bulk in Excel/Google Sheets, preview & import CSVs, or export/import full JSON backups.
- **Separated Concerns:** Question sheets stay pure (prompts & answers only), while **Points & Scoring** (base points, speed weighting, multipliers, fastest-finger bonuses) and **Mode & Timing** (time limits, intro duration, grace period) live in independent presets.
- **Host-Authoritative Real-Time Gameplay (WebRTC):** Players connect directly to the host browser over WebRTC `RTCDataChannel`s, with Metered TURN relay support for cellular and restricted networks, synchronized countdown timers, and automatic host-refresh / player-reconnect recovery.
- **Privacy-First Local Storage:** Question banks, uploaded images, answers, scores, and detailed post-game reports live solely in the host browser's IndexedDB. The lightweight signaling server only relays room codes and WebRTC handshakes in memory. See [PRIVACY.md](PRIVACY.md).
- **Detailed Post-Game Reports:** Review per-contestant and per-question breakdowns, filter by player, print, or export formula-safe CSV reports (with optional **Share full report** toggle for players).

## Architecture Overview

- **`client/`** — React 18 + Vite single-page app hosted on GitHub Pages (host studio, editors, IndexedDB storage, WebRTC star peer manager, game engine, and player stage).
- **`signaling-server/`** — Lightweight Node.js + `ws` signaling service (room code issuance, SDP/ICE relay, 5-minute host-drop grace window, and `/api/ice-servers` endpoint).
- **`shared/`** — Shared TypeScript types, timer synchronization, bounded wire protocol validators, scoring logic, game modes, reporting, and CSV parser/exporter.

## Self-Hosting

Want to run it locally or deploy your own instance? See [SELF_HOSTING.md](SELF_HOSTING.md).
