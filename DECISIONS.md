# Engineering Decisions

This log records architectural and implementation fill-in decisions made while building the Quiz Platform. All detailed architecture notes and development logs live exclusively on the local `dev` branch (never pushed to `origin/master`).

## 0.1 Workspace & Tooling Setup
- **Monorepo layout:** Adopted npm workspaces (`shared`, `signaling-server`, `client`) per the build plan, overriding the single-package directory tree implied in `SPEC.md` while keeping all module boundaries and responsibilities intact.
- **Shared package resolution:** `@quiz-platform/shared` compiles TypeScript to `shared/dist/` with declarations (`NodeNext` module resolution with `.js` relative import specifiers) so both Node ESM (`signaling-server`) and Vite (`client`) resolve exports cleanly without runtime bundler mismatches.
- **CSV module location:** Placed CSV question-bank import/export logic in `shared/csvBank.ts` alongside `shared/scoring.ts` so both editor validation and future tooling share identical parsing and formula-escaping rules.

## 5.4 Content Security Policy (CSP)
- `client/index.html` sets a strict CSP without `unsafe-eval`, locking `script-src 'self'`, `img-src 'self' https: blob:`, `media-src 'none'`, `object-src 'none'`, and allowing `https:`/`wss:`/`localhost:8787` in `connect-src` for signaling and Metered ICE/TURN servers.
- `style-src 'self' 'unsafe-inline'` is used so React inline style attributes (such as dynamic progress-bar widths) function without CSP violations.
- QR codes render via `<canvas>` (`QRCode.toCanvas`) and uploaded IndexedDB images render via `blob:` object URLs so `data:` URLs are not needed in `img-src`.

## Render Free Tier (`render.yaml`)
- Changed `render.yaml` `plan` from `starter` to `free` because no billing card is available for Render Blueprints.
- Added cold-start feedback banners in `HostStage.tsx` and `PlayerStage.tsx` so users see a 30–50s wake-up notice instead of assuming the server is down after Render idle spin-down.
- Configured Metered Open Relay via `METERED_APP_NAME` (subdomain before `.metered.live`) and `METERED_TURN_API_KEY` solely in Render env vars (`iceConfig.ts` fetches `/api/v1/turn/credentials` server-side with a 5-minute cache and falls back to public STUN on error).

## Public GitHub vs. Local Development Branch Split
- **Public `master` (`4c0b41a` on `origin/master`):** Rewritten as an orphan single-commit branch containing only production code (`shared/`, `signaling-server/`, `client/`), CI/deploy configs (`.github/workflows/pages.yml`, `render.yaml`), `PRIVACY.md`, a visitor-focused `README.md` linking to `https://omkar-pawar-dev.github.io/quiz-platform/`, and `SELF_HOSTING.md`. All test files (`*.test.ts`, `*.test.tsx`, `vitest.config.ts`, `tests/`), test dependencies, and internal agent logs (`PROGRESS.md`, `DECISIONS.md`, `SPEC.md`, `.cursor/`) were removed from `master` and its GitHub history.
- **Local `dev` (protected, never pushed):** Preserves the complete commit history (`229b1c8` onward), all 21 Vitest test suites, the 250-player load script (`tests/load/load250.ts`), `SPEC.md`, `PROGRESS.md`, `DECISIONS.md`, and `.cursor/`.
- **Branching & remote-revert policy:** Do **not** install a hard `pre-push` hook blocking all pushes. Instead, keep `branch.dev.pushRemote` / `branch.master.pushRemote` as soft `no-push` defaults, check `git ls-remote origin` when inspecting the repo, and if a local-only branch/change is mistakenly pushed to `origin`, inform the user and ask whether to revert/delete it. If the user says *"Don't revert it"*, record that accepted remote commit SHA in `PROGRESS.md` and only ask again if further changes are later pushed on top of it. All new features or fixes must branch off `dev` (`git checkout -b <feature-branch> dev`) so the working baseline on `dev` and `master` remains untouched.

## Codebase Architecture Reference (Local Understanding)
- **Topology & Trust Boundary:** Host-authoritative WebRTC star network (`RTCPeerConnection` + ordered `quiz-v1` DataChannel, `MAX_PLAYERS = 250`). Player browsers and the network are treated as untrusted; the host browser owns all game state, deadlines, grading, and IndexedDB persistence; Render signaling owns only ephemeral in-memory room codes, SDP/ICE relay, 5-minute host-drop grace, and Metered TURN credentials.
- **Shared Core (`shared/`):**
  - `types.ts`: Strict domain types (`Question` union for 6 types, `PublicQuestion` stripped of answers/tolerance/explanation, `ScoringProfile`, `ModeSettings`, `HostSessionSnapshot`, `SessionReport`).
  - `timerSync.ts`: `computeQuestionEndsAtMs`, `clampElapsedMs`, `computeRemainingMs`, and EMA `estimateClockOffsetMs` (`alpha = 0.3`).
  - `protocol.ts`: Runtime JSON validators, `MAX_MESSAGE_BYTES = 32 KB`, `hasDangerousKeys` prototype-pollution rejection (`__proto__`, `prototype`, `constructor`), identity-spoof rejection on `SUBMIT_ANSWER`, 6-char room code generator (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`), ≥128-bit `generateSecureToken`, `timingSafeEqualStrings`, `sanitizeNickname` (NFC, no ASCII control chars, 1–20 chars), `isValidHttpsUrl`.
  - `scoring.ts` & `modes/`: `QuizMode<S>` plugin interface (`classic` mode only), `gradeRoundAnswers` (elapsed/arrival/playerId tie-breaks, rank 1–3 FFF bonuses), `rankLeaderboard`, `buildQuestionReveal`, `toPublicQuestion`, `shuffleOrderingItems` (never matching `correctOrderIds`).
  - `report.ts` & `csvBank.ts`: Per-contestant & per-question reports, player-scoped reports (`shareFullReport` off by default), CSV template/import/export for all 6 question types with `=`, `+`, `-`, `@` formula-injection escaping.
- **Signaling Server (`signaling-server/`):**
  - `roomStore.ts`: In-memory rooms with 250-player cap, SHA-256 + `timingSafeEqual` token checks, unique case-insensitive nicknames, nickname preservation on resume, 5-minute host-disconnect grace (`HOST_GRACE_MS`).
  - `iceConfig.ts`: Metered TURN credential fetcher (5s timeout, 5m cache, STUN fallback, no key logging).
  - `server.ts`: HTTP (`/health`, `/api/ice-servers`) + WS (`/ws`) with strict `CORS_ORIGIN` / `Origin` allow-list, sliding-window rate limits (`CREATE_ROOM` 5/10m, `JOIN_ROOM` 10/10s, `/api/ice-servers` 30/1m), 15s/45s WS heartbeat, socket-bound identity enforcement, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- **Client (`client/src/`):**
  - `storage/quizDb.ts`: IndexedDB v1 (`banks`, `scoringProfiles`, `modeSettings`, `assets`, `snapshots`, `answers`, `reports`) with per-answer writes (snapshot strips `answersByQuestionId` to avoid full rewrites), runtime validation, and JPEG/PNG/WebP magic-byte enforcement (no SVG, max 1280px / 200 KB).
  - `network/`: `signalingClient.ts` (exponential backoff, permanent close codes 4000–4002, ICE fetch), `hostPeerManager.ts` (`MAX_PENDING_SETUPS = 10` setup queue, 25-peer batched broadcasts, `BUFFERED_AMOUNT_PAUSE_BYTES = 1 MB` backpressure), `playerPeerClient.ts` (pre-offer ICE queue, 5s `PING`/`PONG` clock sync, automatic rejoin).
  - `engine/` & `ads/`: `hostGameEngine.ts` (state machine `LOBBY -> QUESTION_INTRO -> QUESTION_ACTIVE -> QUESTION_REVEAL -> LEADERBOARD -> PODIUM`, 16 KB asset chunking, 90%/15s image wait, `restoreFromSnapshot` deadline preservation, `visibilitychange` deadline check), `playerStateStore.ts` (lock preservation across reconnects, chunk assembly), `adManager.ts` (no-op provider, 180s interstitial cooldown, 4s fail-open timeout).
  - `ui/`: Separate `QuestionEditor.tsx` (with CSV import modal), `ScoringEditor.tsx`, `ModeEditor.tsx`; `HostStage.tsx` (QR canvas, invite copy, `?forceRelay=1`, snapshot resume); `PlayerStage.tsx` (`?room=` routing, 6 input types, `localStorage` identity); `ReportView.tsx` (search/filter, CSV export, print).

## CI/CD Pipeline & Test Visibility Update (`feat/ci-cd`)
- **Tests on GitHub (not agent logs):** Per user decision, automated tests (`*.test.ts`, `*.test.tsx`, `vitest.config.ts`) and `tests/` are intended to live on GitHub `master` so GitHub Actions can run Vitest directly on every PR and push. Internal agent/planning files (`.cursor/`, `PROGRESS.md`, `DECISIONS.md`, `SPEC.md`) remain strictly local-only via `.gitignore`.
- **Unified workflow:** Replaced `.github/workflows/pages.yml` with `.github/workflows/ci-cd.yml` so both GitHub Pages and Render are gated on `ci` (`typecheck` + `test` + `build`).
- **Gated Render deploys:** Set `autoDeploy: false` in `render.yaml`; Render deploys are triggered via `secrets.RENDER_DEPLOY_HOOK_URL` only after `ci` passes.
- **Post-deploy smoke test:** Added dependency-light `scripts/smoke-test.mjs` (using built-in `fetch` + `ws`) with retry/wait support for free Render cold starts/rollouts.

## Automated `dev` → `master` Promotion Policy
- Per explicit user request, `dev` is published to `origin/dev` (including `PROGRESS.md`, `DECISIONS.md`, `SPEC.md`, `.cursor/`, and all tests) so GitHub Actions executes Vitest directly on `dev`.
- `master` on GitHub stays clean and test-free (and keeps its visitor `README.md` and `SELF_HOSTING.md`), updated automatically by `scripts/promote-master.mjs` in the `promote-to-master` job only after `ci` passes on `dev`.
- Because pushes made with `GITHUB_TOKEN` do not trigger downstream `on: push` workflows, `deploy-pages`, `deploy-render`, and `smoke-test` run directly in the same `ci-cd.yml` execution after `promote-to-master`.

## GitHub Pages Environment Protection (`fix/ci-cd-pages-env`)
- Kept GitHub's `github-pages` environment protection rule restricted to `master`/`main` instead of adding `dev`.
- Updated `promote-to-master` to trigger `ci-cd.yml` on `ref: "master"` via `workflow_dispatch` API (using `GITHUB_TOKEN` with `actions: write`) whenever production files are promoted to `master`.

## 2026-12-24: `+ New Sheet` & Dirty-Sheet Switch Guard (`QuestionEditor`)
- Kept IndexedDB validation strict (`validateQuestionBank(bank, 1)`) rather than adding a relaxed draft store: valid unsaved sheets auto-save on `+ New Sheet`, while incomplete unsaved sheets keep validation errors visible and offer **Keep Editing** or **Discard & Start New**.
- Represented the active unsaved sheet as a live temporary option (`{title} (unsaved)`) in the Saved Sheets dropdown, tracked via `draftSourceId === null` separately from `syncedPropBankId` so React re-renders never clobber the draft back to the previously selected saved bank.
- Reused the same dirty-sheet modal guard for both `+ New Sheet` and switching sheets via the Saved Sheets dropdown.
- Kept the reset silent on clean/discarded resets, showing `"Previous sheet saved."` only when a previous sheet was actually saved.

## 2026-12-24: Scoring Editor Redesign & Footer TURN Toggle
- Moved **Force TURN relay** out of Host/Join forms into a session-only **Network ▾** menu beside **Privacy Notice** in the footer so the default path stays clean and prefers direct WebRTC (`iceTransportPolicy: "all"`) with automatic TURN fallback.
- Replaced raw `baseWeight` / `timeWeight` fields in the UI with a single **Speed Bonus Share** slider (`0–100%`) and live Instant/Halfway/Last Second preview, while keeping `baseWeight` and `timeWeight` fields backwards-compatible in `ScoringProfile`.
- Kept reusable scoring profiles strictly free of per-question overrides (`overrides: {}`). Per-question customizations are stored in a new IndexedDB v2 store (`bankScoringOverrides`, keyed by `bankId`) and merged only into the live session's scoring copy when launching a room.
- Implemented 3 Fastest Finger First modes: `TOP_3`, `TOP_N_DECAY` (`round(max * (N - r + 1) / N)` so all top N receive > 0), and `AUTO` (linear decay across correct players only, slowest correct gets `0`).
- Implemented `LINEAR`, `INCREASING_LIMIT`, and `INCREASING_STEP` multiplier progression modes, with per-question multiplier overrides automatically taking precedence.

## 2026-12-24: Mode Presets, Auto-Advance & Draft Guard (Step 2 of 3)
- Seeded both `Classic 30s` (`default-mode`) and `Classic 60s` (`classic-60s`) as saved presets on fresh DB startup, and added quick-preset chips inside `ModeEditor` that update only `timeLimitSec` without wiping other timing/auto-advance preferences.
- Kept `autoAdvance` and `autoAdvanceDelaySec` as optional fields on `ClassicModeOptions` (default `false`, `7s`, range `3–30s`) so existing saved mode presets remain backwards-compatible.
- Implemented auto-advance as a wall-clock countdown in `HostStage.tsx` (fed by read-only `autoAdvance`/`autoAdvanceDelaySec` on `HostEngineStateView`) on both `QUESTION_REVEAL → LEADERBOARD` and `LEADERBOARD → Next Question / Final Podium`. Countdown pauses only when the host explicitly clicks **Pause** (not on tab switch).
- Aligned `ModeEditor.tsx` with `QuestionEditor` and `ScoringEditor` by separating `syncedPropId` from `draftSourceId` (`null` for unsaved drafts), adding a live `(unsaved)` dropdown entry, and guarding `+ New Mode Preset` / preset switching against accidental data loss.

## 2026-12-24: Global vs. Questionnaire-Scoped Presets (Step 3 of 3)
- Added optional `scopedBankId?: string` on `ScoringProfile` and `ModeSettings` so existing saved presets remain global by default.
- Grouped dropdowns in `ModeEditor`, `ScoringEditor`, and `HostStage` into **Global Presets** and **For This Sheet** (`<optgroup>`), hiding presets scoped to other sheets.
- Kept reusable scoring profiles free of embedded `overrides` (`overrides: {}`); per-question scoring overrides continue to live in the IndexedDB v2 `bankScoringOverrides` store while `scopedBankId` scopes the saved preset visibility.
- Added normalized rule-signature duplicate checks (`findDuplicateGlobalScoringProfile`, `findDuplicateGlobalModeSettings`) when saving global presets or global copies stripped of per-question customizations.



## 2026-12-24: Studio Navigation Restructuring & History Tab (Step 1 of 3)
- Grouped **Questions**, **Scoring**, and **Mode & Time** under a single **Question Editor** primary tab so users clearly see that scoring and timing rules pair with the active questionnaire.
- Added a dedicated **History** primary tab (`HistoryView.tsx`) with bulk **Download All (JSON)** and **Download All (CSV)** exports and removed the duplicate report table from the **Live Stage** launch screen.
- Split the remaining mode/preset work into two separate follow-up branches (**Step 2**: Classic presets, auto-advance & `+ New Mode Preset` fix; **Step 3**: global vs. questionnaire-scoped presets) and deferred **Live Stage mode picker**, **Race to Finish**, and **Team Mode** to the Future Evolution agenda.

## 2026-12-25: Track B Architecture — Orthogonal Play Format, Mode-Scoped Presets & Race/Team Edge Cases
- **Three clean axes (instead of one tangled mode list):**
  - **Question Sheet** (`QuestionBank`) & **Scoring Profile** (`ScoringProfile` + `bankScoringOverrides`) remain reusable and independent.
  - **Quiz Mode + Preset** (`classic` | `race`): `ModeSettings<S>` **keeps** `modeId` so each preset matches the options schema of its mode (`ClassicModeOptions` vs. `RaceModeOptions`). **Live Stage** picks `Quiz Mode` and **filters** `Mode Settings` by `modeId` (replacing Track B1's temporary blind `modeId` override). `ModeEditor` keeps the `Quiz Mode` selector solely as the preset-type switch and swaps fields per mode.
  - **Play Format** (`Solo` | `Teams`): orthogonal session-level modifier (`TeamConfig = { enabled, maxTeamSize, allowSolo }`) configured on **Live Stage** launch, so **Teams** works identically with both **Classic** and **Race to Finish**.
- **Race to Finish (`modeId = "race"`) decisions:**
  - **Separate engine branch & phase:** Add `"RACE_ACTIVE"` phase and explicit `modeId === "race"` dispatch in `HostGameEngine` rather than forcing Race through Classic's single-question `RoundState` / `QUESTION_INTRO → REVEAL → LEADERBOARD` loop. Add per-player progress (`currentQuestionIndex`, `finishedAtMs`), a per-player next-question message (or payload on `ANSWER_ACK`), and per-player `WELCOME_SYNC` for mid-race reconnects.
  - **Preset validation:** Extend `validateModeSettings` in `shared/modes/registry.ts` so `race` validates `totalTimeLimitSec` (beyond Classic's `5..300s` per-question cap) without forcing Classic-only `introMs` / `lateGraceMs` rules.
  - **Scoring (end-of-quiz finish time, anti-gaming):** Reuse existing `ScoringProfile` (`basePoints`, `multiplier`, `baseWeight`/`timeWeight` Speed Bonus Share), skip live-round FFF, and calculate the finish-time speed bonus **at the end based on total finish time**, scaled by `correctCount / totalQuestions` so rushing random clicks cannot outscore accuracy. No mid-race correct-answer reveals.
  - **URL-only images:** Race skips Classic's `90% / 15s` `ASSET_READY` preload gate and enforces HTTPS URL-only images at **Live Stage** launch (blocking/warning if any question uses a local `assetId`, listing offending Q#s; `QuestionEditor` continues allowing uploads for Classic).
  - **Timing & ending:** Late joiners share the room's global `raceEndsAtMs` deadline. Race ends when the total timer expires, all connected players finish, or the host clicks **End Race**; unfinished players are graded on answered questions only (`UNANSWERED` for the rest, `0` finish-time speed bonus).
- **Team Mode decisions:**
  - **Scoring:** **Average of total team members** (not just currently connected members, preventing disconnect-gaming).
  - **Lifecycle:** Create/join/switch teams in `LOBBY` only; lock rosters on quiz start (reconnecting players keep `teamId` via `resumeToken`). Auto-delete empty teams, sanitize/dedupe team names case-insensitively, enforce `maxTeamSize` atomically on the host, and warn/block **Start Quiz** when `allowSolo: false` and any connected player is solo.
  - **`Play Again`:** Keep existing teams intact when returning to `LOBBY` (reset scores/answers/progress only).
- **Reports, compatibility & unchanged layers:**
  - Keep all new fields **optional with safe defaults** (`teamId?`, `teamConfig?`, `teams?`, `playerProgress?`, `totalTimeLimitSec?`, `finishedAtMs?`) so existing IndexedDB presets, snapshots, and past reports keep loading cleanly.
  - Extend `SessionReport`, `ReportView.tsx`, and CSV export with optional `teamConfig` / `teams` summary (and `Team` CSV column only when enabled), while keeping `buildPlayerScopedReport()` privacy-safe when `shareFullReport = false`.
  - `signaling-server/` remains unchanged (pure WebRTC/room relay).

## SEO Audit — 2026-12-27
- Use the public `AgriciDaniel/claude-seo` skill methodology as the audit checklist, while keeping implementation native to this Vite/React repository.
- Treat the public landing page as the only indexable page; `?host=1`, `?room=...`, and `?forceRelay=1` are application states and must not be advertised as crawlable URLs.
- Add static discovery assets for crawlers and agents: `robots.txt`, `sitemap.xml`, `llms.txt`, canonical metadata, Open Graph/Twitter metadata, and JSON-LD.
- Keep SEO metadata accurate for host/player routes with client-side updates, but preserve a complete crawlable landing-page baseline in `client/index.html`.

