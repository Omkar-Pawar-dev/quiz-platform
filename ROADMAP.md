# Roadmap

This roadmap outlines the planned direction for **Quiz Platform** after the **`1.0.0` (V1)** release. It follows [Semantic Versioning](https://semver.org/) and is intentionally flexible — priorities shift based on real-world testing and community contributions.

> Looking to pick something up? Check the [Starter Contribution Ideas](CONTRIBUTING.md#starter-contribution-ideas) section or open an issue to discuss scope before starting a larger change.

---

## Current Baseline — `1.0.0` (Shipped)

- Zero-account, host-authoritative **WebRTC** quiz platform with ephemeral signaling & Metered TURN fallback
- **Game Modes & Formats:** Classic, Race to Finish, and orthogonal Solo | Teams mode
- **Question Types:** Multiple Choice, Image-Based, True/False, Fill in the Blank, Ordering, and Numeric
- **Scoring & Presets:** Speed Bonus Share slider, multiplier modes, 3 Fastest Finger First modes, and global vs. sheet-scoped presets
- **Scale & Ops:** `MAX_PLAYERS = 500` (simulated 500-peer load tests), slim `TEAM_SYNC`, debounced Race snapshots, CI/CD promotion (`dev` → `master`), `SECURITY.md`, Wiki, and MIT license

---

## `1.0.x` — Stability, Verification & Polish *(Near Term)*

- [ ] **Real-device smoke tests:** Complete live laptop-host + cellular-phone end-to-end checks (including `?forceRelay=1`, host refresh recovery, and player rejoin) across Classic, Race to Finish, and Teams.
- [ ] **Real-browser capacity testing:** Run multi-tab/multi-device Edge WebRTC tests (`50 → 250 → 500`) using the `dev`-only WebRTC Swarm Harness (`npm run test:swarm`) and record actual browser ceilings and bottlenecks.
- [ ] **Dev dependency upgrades:** Upgrade `vitest` (`4.x`) and `jsdom` (`29.x`) on a dedicated branch to clear the remaining dev-only `npm audit` warnings.
- [ ] **Accessibility & keyboard polish:** Add `aria-live` announcements for timer milestones and answer-lock status in `PlayerStage`, and audit keyboard navigation across `QuestionEditor`.
- [ ] **Empty states & CSV examples:** Improve empty states in **History** and filtered **ReportView**, and add example rows for all 6 question types in `question-bank.template.csv`.

---

## `1.1.0` — Host & Player Experience *(Next Minor)*

- [ ] **Chunked / incremental `TEAM_SYNC`:** Keep `TEAM_SYNC` payloads safely under the 32 KB DataChannel cap even with 400–500 distinct teams using max-length 24-character names.
- [ ] **History search & filtering:** Filter past session reports by quiz title, date, and mode (`Classic` / `Race` / `Teams`).
- [ ] **Player-facing Race summary:** Show a clear breakdown of total finish time and accuracy ratio on the player `PODIUM` screen.
- [ ] **Optional sound cues:** Add lightweight, browser-native audio cues (off or easily muted by default) for countdown ticks, reveals, and podium moments.
- [ ] **Expanded unit & UI tests:** Cover `INCREASING_STEP` / `INCREASING_LIMIT` multiplier edge cases and `ModeEditor` Race preset validation.

---

## `1.2.0` — New Modes & Live Moderation *(Mid Term)*

- [ ] **Additional quiz modes:** Explore **Buzzer / First-to-Answer** and **Multi-Select** questions using the existing `QuizMode<S>` plugin interface in `shared/modes/`.
- [ ] **Lobby moderation tools:** Let hosts remove a player, prevent duplicate/disruptive joins, or lock the room after the lobby fills.
- [ ] **In-editor dry run / preview:** Preview a single question (desktop & mobile layout) straight from **Question Editor** without creating a live room.
- [ ] **Portable quiz-pack bundles:** Export/import a question sheet together with its scoped scoring and mode presets in one JSON file.

---

## `2.0.0` — Longer-Term Exploration *(No Committed Timeline)*

- **Tree-relay / SFU option for `500+` players:** Reduce host-browser upload fan-out when direct star-topology WebRTC approaches single-tab CPU/bandwidth limits.
- **Optional opt-in cloud backup:** Allow importing/syncing encrypted quiz backups via user-chosen storage while keeping **no-account, host-local IndexedDB** as the default.
- **Internationalization (i18n):** Extract UI copy for multilingual classrooms and events.

---

## Non-Goals

To keep Quiz Platform simple, private, and free to self-host, the following are **not** planned:

- **Mandatory accounts or logins** for hosts or players
- **Centralized storage** of student answers, scores, or question sheets on the signaling server
- **Paid-only infrastructure** required to run a basic self-hosted instance

---

## How Items Move Forward

1. Ideas are discussed via [GitHub Issues](https://github.com/Omkar-Pawar-dev/quiz-platform/issues) (feature request template).
2. Accepted work branches off `dev` and ships through PR + CI (`Typecheck, Test & Build`).
3. Completed changes are logged in [`CHANGELOG.md`](CHANGELOG.md) under `[Unreleased]` and promoted to `master` on release.
