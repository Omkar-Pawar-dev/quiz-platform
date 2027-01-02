<div align="center">

<img src=".github/assets/readme-header.png" alt="Quiz Platform — Live multiplayer quizzes, built for the browser" width="100%" />

# Quiz Platform

**Live multiplayer quizzes, built for the browser.**

Create a quiz, share a room code, and bring everyone into the game — no accounts, installs, or database setup required.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Try%20it%20now-7c3aed?style=for-the-badge&logo=github&logoColor=white)](https://omkar-pawar-dev.github.io/quiz-platform/)
[![React](https://img.shields.io/badge/React-18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![WebRTC](https://img.shields.io/badge/WebRTC-333333?style=for-the-badge&logo=webrtc&logoColor=white)](https://webrtc.org/)

</div>

---

## Why Quiz Platform?

Quiz Platform turns a browser into a lightweight quiz-night, classroom, or workshop host. The host stays in control of the game while players join from their own devices.

| | |
| :--- | :--- |
| **Create without friction** | Build questions in the host studio or import a CSV spreadsheet |
| **Join from any device** | Scan a QR code or enter a six-character room code |
| **Play in real time** | WebRTC keeps answers and results moving peer-to-peer |
| **Keep quiz data private** | Banks, answers, and reports stay in the host browser |
| **Customize the game** | Separate scoring profiles, game modes, and timing presets |

---

## Game Modes & Play Formats

Choose a **Quiz Mode** and **Play Format** right on the Live Stage launch screen:

| Mode / Format | How it plays |
| :--- | :--- |
| **Classic** | Host-paced rounds with synchronized question countdowns, reveals, Fastest Finger First bonuses, and optional auto-advance |
| **Race to Finish** | Self-paced sprint under a single global timer — players advance immediately after each answer, with end-of-quiz accuracy-scaled speed bonuses and live progress rankings (requires HTTPS image URLs) |
| **Teams** *(Solo \| Teams)* | Works with both **Classic** and **Race to Finish** — players create or join teams in the lobby (`maxTeamSize`, optional `allowSolo`), and standings/podium rank by average score across all team members |

---

## Launch in Seconds

### Host a game

1. Open the **[live host studio](https://omkar-pawar-dev.github.io/quiz-platform/?host=1)**.
2. Add questions, or download and import the [CSV template](client/public/question-bank.template.csv).
3. Choose the scoring and timing presets.
4. Open a live room and share its code or QR link.

### Join a game

1. Open the [Quiz Platform landing page](https://omkar-pawar-dev.github.io/quiz-platform/).
2. Enter the six-character room code.
3. Pick a nickname and join on desktop or mobile.

> [!NOTE]
> The free signaling instance can sleep while idle. The first room may take roughly 30–50 seconds to wake up.

---

## Built for Every Kind of Question

| Question type | What it supports |
| :--- | :--- |
| **Multiple choice** | 2–6 answer options |
| **Image based** | HTTPS image URLs or uploaded JPEG, PNG, and WebP files |
| **True / false** | Customizable labels |
| **Fill in the blank** | Multiple accepted answers with case and whitespace controls |
| **Ordering** | Drag-and-drop items that are automatically shuffled for players |
| **Numeric** | Target values with a configurable tolerance and unit |

### Author once, play in bulk

- Download the spreadsheet template and build a question bank in Excel or Google Sheets.
- Preview and import CSV files directly from the host studio.
- Export and import JSON backups for your complete quiz setup.
- Keep question content separate from reusable scoring and mode presets.

---

## A Host-Controlled Game Loop

```mermaid
flowchart LR
    Host["Host studio"] --> Room["6-character room"]
    Room --> Player1["Player 1"]
    Room --> Player2["Player 2"]
    Room --> PlayerN["More players"]
    Player1 <-->|"WebRTC DataChannel"| Host
    Player2 <-->|"WebRTC DataChannel"| Host
    PlayerN <-->|"WebRTC DataChannel"| Host
```

The host opens the room and drives synchronized countdowns. Players connect directly over WebRTC, with signaling used only to exchange room and connection information.

- Metered TURN relay support for restrictive networks and cellular play
- Host refresh and player reconnect recovery
- Host-authoritative scoring and answers
- Per-player and per-question post-game reports
- Formula-safe CSV report exports and printable results

---

## Local Development

**Requirements:** Node.js 22+ and npm.

```bash
# Install workspace dependencies
npm install

# Start the client and signaling server
npm run dev
```

Open **<http://localhost:5173>** for the app and **<http://localhost:8787>** for the local server.

Optional environment setup:

```bash
cp .env.example .env
```

Metered credentials are only needed for reliable internet/cellular play; localhost can use the public STUN fallback.

```bash
# Verify types and create production builds
npm run typecheck
npm run build
```

For the full environment-variable and deployment guide, see [**SELF_HOSTING.md**](SELF_HOSTING.md).

### Load & Real-Browser WebRTC Swarm Testing (`dev` only)

These tools live in [`tests/load/`](tests/load) and are excluded from public `master`:

- **Automated simulated load test (Classic + Race + Teams, up to 500 peers):**
  ```powershell
  npm run test:load
  ```
- **Real-browser WebRTC Swarm Harness (Microsoft Edge / Chrome):**
  ```powershell
  # Terminal 1: allow swarm origin in signaling server CORS
  $env:CORS_ORIGIN="http://localhost:5173,http://localhost:5174"
  npm run dev

  # Terminal 2: start the swarm UI at http://localhost:5174/
  npm run test:swarm
  ```
  Open the Host Studio (`http://localhost:5173/?host=1`), create a room, then paste the 6-character code into `http://localhost:5174/`. Supports **Classic**, **Race to Finish**, and **Team Mode** (auto-creates/joins teams up to `maxTeamSize`). Keep **Join Spacing ≥ 1050 ms** to stay under the `10 joins / 10s per IP` rate limit, and split across multiple tabs using **Start Index** if needed.

---

## Project Structure

| Directory | Responsibility |
| :--- | :--- |
| [`client/`](client) | React 18 + Vite app, host/player UI, IndexedDB storage, WebRTC networking |
| [`signaling-server/`](signaling-server) | In-memory rooms, WebSocket signaling, ICE/TURN configuration |
| [`shared/`](shared) | Types, protocol validation, timer sync, scoring, modes, reporting, CSV tools |
| [`tests/load/`](tests/load) | `dev`-only simulated load test (`load250.ts`) and real-browser WebRTC swarm harness (`webrtc-swarm.html`, `serve-swarm.mjs`) |

---

## Privacy at a Glance

Quiz banks, uploaded images, answers, scores, and reports remain in the host browser's IndexedDB. The signaling server only relays room and WebRTC handshake data in memory.

When a direct WebRTC connection is not possible, traffic may pass through TURN relays. Read the [**Privacy Notice**](PRIVACY.md) for details.

---

<div align="center">

**One room. One host. Everyone in the game.**

</div>
