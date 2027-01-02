# Changelog

All notable changes to **Quiz Platform** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2027-01-02

Initial **V1** release of Quiz Platform — a zero-account, peer-to-peer live quiz platform powered by WebRTC DataChannels, an ephemeral WebSocket signaling server, and host-local IndexedDB storage.

### Added
- **Game Modes & Play Formats**
  - **Classic** (live host-paced rounds with per-question timers, optional intro/grace windows, auto-advance countdown, and pause/resume).
  - **Race to Finish** (self-paced mode with a total-quiz timer, live host progress rankings, URL-only image guard, and end-of-race finish-time scoring).
  - **Solo & Team Mode** (orthogonal lobby modifier supporting team create/join, team-average scoring across total team members, `maxTeamSize`, `allowSolo`, and `Play Again` roster retention).
- **Question Types & CSV Tools**
  - 6 question types: Multiple Choice, True/False, Multi-Select, Short Answer, Ordering, and Image-Based.
  - CSV import/export with validation, downloadable template, and optional URL/upload images.
- **Scoring & Mode Presets**
  - Reusable Scoring Profiles with Base Points, Speed Bonus Share slider, Multipliers, and 3 Fastest-Finger-First modes.
  - Global and questionnaire-scoped presets for both Scoring Profiles and Mode Settings.
- **Host Studio & Session Resilience**
  - Host Studio navigation (**Live Stage**, **Question Editor**, **History**), QR join zoom modal, session recovery from IndexedDB, and detailed post-game reports with JSON/CSV export.
  - Player rejoin flow with automatic direct WebRTC/TURN fallback and a session-only **Network ▾** TURN relay toggle.
- **Scale Hardening**
  - Raised room capacity (`MAX_PLAYERS`) to **500**.
  - Slim `TEAM_SYNC` payloads with debounced broadcasts, debounced Race snapshots/UI updates, Classic 200+ URL-only image guard toggle, and top-25 live Race table with **Show all**.
- **Versioning & Operations**
  - Lockstep V1 (`1.0.0`) workspace manifests and `npm run version:bump -- <x.y.z>` helper.
  - App version surfaced subtly in the footer (`VITE_APP_VERSION`) and in `GET /health` JSON (`{ ok, version, rooms }`).
  - SEO metadata, static *How to host a quiz* guide, MIT license, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub issue/PR templates, and automated CI/CD promotion from `dev` to `master`.
