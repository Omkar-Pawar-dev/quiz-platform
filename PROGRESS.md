# Build Progress

Tracks each build step from `SPEC.md` (Steps 0.1–5.5) and `.cursor/plans/quiz_platform_build_de57fa52.plan.md` so work can resume cleanly from the first incomplete step.

| Step | Description | Status | Commit |
| --- | --- | --- | --- |
| 0.1 | Workspace scaffold, configs, CI/Render stubs, README, smoke tests | passed | committed |
| 1.1 | `shared/types.ts` | passed | committed |
| 1.2 | `shared/timerSync.ts` | passed | committed |
| 1.3 | `shared/protocol.ts` | passed | committed |
| 1.4 | `shared/scoring.ts` | passed | committed |
| 1.5 | `shared/modes/` (`types.ts`, `classic.ts`, `registry.ts`) | passed | committed |
| 1.6 | `shared/report.ts` & `shared/csvBank.ts` | passed | committed |
| 2.1 | `signaling-server/roomStore.ts` | passed | committed |
| 2.2 | `signaling-server/iceConfig.ts` | passed | committed |
| 2.3 | `signaling-server/server.ts` | passed | committed |
| 2.4 | `client/src/storage/quizDb.ts` | passed | committed |
| 3.1 | `client/src/network/signalingClient.ts` | passed | committed |
| 3.2 | `client/src/network/hostPeerManager.ts` | passed | committed |
| 3.3 | `client/src/network/playerPeerClient.ts` | passed | committed |
| 4.1 | `client/src/engine/hostGameEngine.ts` | passed | committed |
| 4.2 | `client/src/engine/playerStateStore.ts` | passed | committed |
| 4.3 | `client/src/ads/adManager.ts` | passed | committed |
| 5.1 | Host editors (`QuestionEditor`, `ScoringEditor`, `ModeEditor`) + CSV modal | passed | committed |
| 5.2 | `ReportView.tsx` | passed | committed |
| 5.3 | `HostStage.tsx` | passed | committed |
| 5.4 | `PlayerStage.tsx`, landing, routing (`index.html`, `main.tsx`, `App.tsx`) | passed | committed |
| 5.5 | Load test (`tests/load/`), metrics, final DoD report | passed (simulated 250-peer transport; Render + Pages deployed) | committed |
| Deploy | GitHub repo, Render Free signaling + Metered TURN, GitHub Pages SPA | deployed & verified (cellular smoke test pending) | committed |
| Repo Split | Public `master` cleaned (4c0b41a); local `dev` branch & push locks set | completed & logged | committed |
| CI/CD | Unified `.github/workflows/ci-cd.yml`, Render deploy-hook gate, `scripts/smoke-test.mjs` | passed & promoted to `master` | `9bf0190` |
| CI/CD Pages Fix | Dispatch `ci-cd.yml` on `master` after `promote-to-master` (respects `github-pages` protection) | passed & promoted to `master` | `88cad9f` |
| Fix: New Sheet | `+ New Sheet` render-time sync fix, `(unsaved)` option, dirty-sheet switch guard (`fix/new-sheet-flow`) | passed & promoted to `master` (`172a2b9`) | `bcab7d7` |
| Scoring & TURN | Footer **Network ▾** TURN toggle, Speed Bonus Share slider, Multiplier & 3 FFF modes, `bankScoringOverrides` DB v2 (`feat/scoring-redesign-and-turn-menu`) | passed & promoted to `master` (`59f54a5`) | `b3e15b5` |
| Step 1 of 3 | Host Studio nav (**Live Stage** \| **Question Editor** \| **History**), `HistoryView`, bulk JSON/CSV export (`feat/studio-nav-and-history`) | passed & promoted to `master` (`bf3e325`) | `df77c50` |
| README Sync | Synced visitor `README.md` edits from `origin/master` into `dev` | pushed to `origin/dev` | `4e52e19` |
| Step 2 of 3 | Classic 30s/60s presets, auto-advance countdown (`7s`, `3–30s`, Pause/Resume), `ModeEditor` draft guard (`feat/mode-presets-and-autoadvance`) | passed & pushed to `origin/dev` | `aaf6334` |
| Step 3 of 3 | Global vs. questionnaire-scoped presets, duplicate global check, filtered dropdowns (`feat/scoped-presets`) | passed & pushed to `origin/dev` | `568ddba` |
| Track A1 | Frontend makeover: Design system & CSS tokens (`client/src/ui/theme.css`) | passed & pushed to `origin/dev` | `c7d3bd6` |
| Track A2 | Frontend makeover: Landing page, header & footer refresh (`client/src/App.tsx`) | passed & pushed to `origin/dev` | `91318a7` |
| Track A3 | Frontend makeover: Question Editor & CSV modal polish (`QuestionEditor.tsx`) | passed & pushed to `origin/dev` | `c65d53d` |
| Track A4 | Frontend makeover: Scoring, Mode & History polish + explainability (`ScoringEditor`, `ModeEditor`, `HistoryView`) | passed & pushed to `origin/dev` | `bde50a4` |
| Track A5 | Frontend makeover: Host Live Stage & `ReportView` game-show polish (`HostStage.tsx`, `ReportView.tsx`) | passed & pushed to `origin/dev` | `24fb5d0` |
| Track A6 | Frontend makeover: Player Stage mobile & answer-tile polish (`PlayerStage.tsx`) | passed & pushed to `origin/dev` | `6b6d97e` |
| Track A Polish | Branded `<select>` dropdowns (`base-select` + `::picker(select)`), `<input type="file">` button styling, `ModeEditor` End Round Early card (`feat/ui-controls-polish`) | passed & pushed to `origin/dev` | `fa46a3d` |
| Track A UX Fix | Neutral `<select>` styling, high-contrast `.btn-secondary`/`.btn-ghost`, right-aligned mobile navbar, popover click-outside/Escape, empty-bank CTA (`feat/ui-ux-polish`) | passed & pushed to `origin/dev` | `cf9df88` |
| Track A Sidebar | Floating sticky section sidebar in Question Editor (with mobile drag-bar drawer), reorganized context sections, removed `(N)` count on `Question Editor` tab (`feat/editor-sidebar`) | passed & pushed to `origin/dev` | `7cc1183` |
| Track A Fix 1 | Neutral `base-select` dropdowns (closed chevron + clean white picker) and clickable QR zoom modal (`feat/fix-dropdowns-and-qr-zoom`) | passed & pushed to `origin/dev` | `5d008f5` |
| Track A Fix 2 | Compact `QuestionEditor` cards, Sheet Manager 5-btn grid, single-row image/TF inputs, `×` remove (`feat/fix-question-editor-layout`) | passed & pushed to `origin/dev` | `104c30d` |
| Track A Fix 3 | Aligned `ScoringEditor` & `ModeEditor` controls, 3-col timers, left checkboxes, 50/50 non-scrolling override tables (`feat/fix-scoring-and-mode-layout`) | passed & pushed to `origin/dev` | `0e690d1` |
| Track A Fix 4 | Hide `Host a Quiz` on player navbar, **Retry Connection** on host disconnect, 5-min student **Rejoin** prompt (`feat/player-rejoin-and-header`) | passed & pushed to `origin/dev` | `28e9e80` |
| Track A Fix 5 | Collapse optional image fields (URL, Upload, Alt) behind `+ Image` toggle next to Prompt for non-`IMAGE_BASED` questions (`feat/compact-question-image-toggle`) | passed & pushed to `origin/dev` | `26028d8` |
| Track B1 | Live Stage mode selector on room launch screen (`feat/live-mode-selector`) | passed & pushed to `origin/dev` | `5fd183c` |
| Track B1.5 | Rewire Quiz Mode + Mode Preset filtering (`fix/mode-preset-wiring`): filter Live Stage presets by `modeId`, restore `Quiz Mode` type switch in `ModeEditor` | passed & pushed to `origin/dev` | `3c9debb` |
| Track B2 | **Race to Finish**: `RaceModeOptions`, `RACE_ACTIVE` phase, total-quiz timer, URL-only launch guard helper, per-player progress & end-of-race finish-time scoring (`feat/race-engine`) | passed & pushed to `origin/dev` | `a958fba` |
| Track B3 | **Race to Finish**: mode-aware `ModeEditor` fields, live host rankings/progress view & player self-paced UI (no mid-race reveals) (`feat/race-ui`) | passed & pushed to `origin/dev` | `e404d0b` |
| Track B4 | **Team Mode** (orthogonal **Solo \| Teams** modifier): `TeamConfig`/`TeamRecord`, protocol messages, lobby lock/validation (`maxTeamSize`, `allowSolo`) (`feat/team-protocol`) | passed & pushed to `origin/dev` | `0ec0f1d` |
| Track B5 | **Team Mode**: student team create/join UI, team-average scoring, `Play Again` retention, team leaderboard/podium & report/CSV support (`feat/team-ui`) | passed & pushed to `origin/dev` | `8d00a0d` |
| Smoke Test | Post-deploy `scripts/smoke-test.mjs` bundle assertions for `Classic`, `Race to Finish`, `RACE_ACTIVE`, `Play Format`, `TEAM_SYNC` (`chore/smoke-test-modes`) | passed & pushed to `origin/dev` | `a832e22` |
| Track C1 | Scale hardening: slim `TEAM_SYNC` (`TeamSummary`) + 200ms debounced batched broadcast, debounced Race snapshots/UI emit + restore reconstruction, Classic 200+ URL-only image guard toggle, top-25 live Race table + **Show all** (`feat/scale-hardening`) | passed & pushed to `origin/dev` | `af8ad69` |
| Track C2 | Extended load test (`tests/load/load250.ts`) covering **Classic + Race + Teams** (snapshot write count, slim `TEAM_SYNC` byte size) (`feat/capacity-test`) | passed & pushed to `origin/dev` | `9145442` |
| Track C3 | Raise `MAX_PLAYERS` from `250` to `500` with 500-player Classic + Race + Teams load test verification (`feat/max-players-500`) | passed & pushed to `origin/dev` | `8710d87` |
| Swarm Harness | Local-only real-browser Edge WebRTC swarm tester (`tests/load/webrtc-swarm.html`, `tests/load/serve-swarm.mjs`) (`feat/webrtc-swarm-harness`) | pushed to `origin/dev` | `6b9bace` |
| Swarm Team Fix | Auto-create/join teams in `webrtc-swarm.html` when Team Mode is enabled (`fix/swarm-team-mode`) | pushed to `origin/dev` | `4afcf5f` |
| Swarm Visibility | Added `npm run test:swarm`, `README.md` (`dev`-only) section & table row, and stripped `test:swarm` in `promote-master.mjs` (`docs/swarm-visibility`) | pushed to `origin/dev` | `4d02e1d` |
| SEO Baseline | Audit live GitHub Pages and local SPA metadata using the Claude SEO skill methodology; identified missing robots/sitemap/canonical/schema/agent files and route metadata | passed & pushed to `origin/dev` | `bff0a8d` |
| SEO Implementation | Added canonical/social metadata, JSON-LD, robots, sitemap, llms.txt, manifest, favicon, social preview, route-specific titles/noindex states, CI SEO tests (`feat/seo-audit-and-improvements`) | passed & pushed to `origin/dev` | `bff0a8d` |
| Host Quiz Guide | Create a crawlable, mobile-friendly static tutorial; link from the app and discovery files; preserve the existing Quiz Platform design system (`docs/host-quiz-tutorial`) | guide and editor changes fast-forwarded into local `dev` and pushed to `origin/dev` by `scripts/push-dev.ps1`; helper typecheck, all 67 tests, and production build passed; remote feature branch deleted with user approval while local feature branch was retained | `f4c312d3dab478eb4f256dc802a3664361f06bec` |
| Mode Preset Alignment | Align Preset Name with Quiz Mode in the mode editor despite helper text under the select | superseded by the revised Mode & Time layout, which puts Quiz Mode in a full-width row | previous localhost check and tests passed | pending |
| Speed Bonus Slider Appearance | Style the scoring speed-bonus range control for wide screens without changing its behavior | localhost shows terracotta thumb, 32px interaction area, and 544px maximum width; value/range preserved; typecheck, 12 editor tests, client build, and diff check passed | pending |
| Host Editor Manager Layouts | Try a shared first-section structure across Question Editor, Scoring, and Mode & Time | shared arrangement rejected by user because the controls have different uses and dependencies; restored each editor's prior structure, preserved Mode & Time field alignment, and confirmed the distinct managers in localhost screenshots | typecheck and client build passed; configured editor suite passed (12/12); diff check passed. A direct root Vitest invocation initially used the wrong DOM environment and was replaced with the client workspace command | pending |
| Scoring Profile Manager Layout | Reposition the saved-profile selector, profile name, New Profile action, and three quick presets into the requested Scoring-specific arrangement | previous arrangement superseded by the user's revised placement request below | previous version was visually checked locally; typecheck, client build, 12 editor tests, and diff check passed | pending |
| Scoring Manager Quick Actions | Put quick preset pills beside Saved Profiles above the half-width dropdown; place the 80/20 profile-name/New Profile row in the other half and reflect the matching preset | picker and pills occupy the left half; Profile Name and New Profile share the right half; New Profile bottom edge aligns with the text input and uses the primary action color | localhost geometry check: button/input bottom-edge difference under 0.001px; equal-width columns, 80/20 control tracks, pills match the LIVE badge gradient when active and remain transparent otherwise; typecheck, build, 12 editor tests, and diff check passed | pending |
| Scoring Speed/Base Points Split | Put the Speed Bonus controls and Base Points field in a 75/25 split; order only the section/sidebar titles with Base Points first; put the compact italic accuracy/speed summary top-right with the smaller italic `i` popup trigger beside it; thicken and vertically center the slider track against the text input | explicit WebKit/Firefox track and thumb styling keeps the knob centered on the thicker rail; 75/25 split retained | typecheck, client build, 12 editor tests, diff check, and localhost visual check passed | pending |
| Mode & Time Manager Pills | Rename the manager heading to Mode & Preset; move Quiz Mode to a full-width row; place selected quick-time pills and Saved Presets together on the left, with Preset Name/New Mode Preset on the right in the primary action color | two-column manager with the requested full-width Quiz Mode row and active quick-time pill; visual localhost check complete | typecheck, client build, 12 editor tests, diff check, and localhost visual check passed | pending |
| Question Sheet Manager Actions | Align import/export action pills beside Sheet Manager and place Saved Sheets, Sheet Title, and New Sheet in the confirmed 50:40:10 row | localhost at 768px confirms right-aligned pills and 50:40:10 tracks (306.8px / 245.4px / 61.35px); New Sheet remains primary | typecheck, client build, 12 editor tests, diff check, and localhost visual check passed | pending |
| MIT License | Added MIT `LICENSE` (2026–2027) and `"license": "MIT"` in `package.json` (`chore/add-mit-license`) | pushed to `origin/dev` | `607079d` |
| Contributing & PR Guards | Added `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.github/CODEOWNERS`, issue/PR templates, and least-privilege CI permissions (`chore/contributing-and-pr-guards`) | pushed to `origin/dev` | `df78dd5` |
| GitHub Rulesets | Added importable branch ruleset JSONs for `dev` and `master` (`chore/github-rulesets`); removed from repo after importing | pushed to `origin/dev` (files removed in cleanup below) | `7f9c96d` |
| Working Tree Cleanup | Removed `.github/rulesets/*.json`, added `.deslop/` & `.taste-skill` to `.gitignore`, synced local `master` to `origin/master` (`c726d92`), updated `PROGRESS.md` (`chore/cleanup-rulesets-and-progress`) | pushed to `origin/dev` | `9f5cc25` |
| Fix: Guide Links | Fixed 10 broken `../../../` links (Home, brand, Host, favicon, CSV template, breadcrumb, footer) to `../../` in `client/public/guides/how-to-host-a-quiz/index.html` (`fix/guide-relative-links`) | pushed to `origin/dev` | `be4a957` |
| Security Policy & Wiki | Added `SECURITY.md` (Private Vulnerability Reporting only) on `chore/security-policy`; pushed 6 starter Wiki pages to `quiz-platform.wiki.git` (`3d82551`) | pushed to `origin/dev` | `f2f7e3f` |
| Version Structure (V1) | Set V1 (`1.0.0`) across all 4 manifests, added `scripts/bump-version.mjs` (`version:bump`), exposed version in footer & `GET /health`, added `CHANGELOG.md` and release docs (`chore/version-v1`) | passed locally (not yet pushed) | pending |
| Fix: Security Alerts | Resolved CodeQL #1 (`js/polynomial-redos` in `signaling-server/server.ts`) and all 21 Dependabot alerts (`ws ^8.23.4`, `vite ^6.4.6`, `esbuild >=0.25.0`) (`fix/security-alerts`) | pushed to `origin/dev` | `081f1fc` |
| Starter Contributions | Added **Starter Contribution Ideas** section (Good First Issues + Intermediate Ideas) to `CONTRIBUTING.md` (`docs/starter-contributions`) | merged locally (not yet pushed to `origin/dev`) | `99a4000` |
| Roadmap | Added public `ROADMAP.md` (`1.0.x` → `1.1.0` → `1.2.0` → `2.0.0`, non-goals, contribution flow) (`docs/roadmap`) | merged locally (not yet pushed to `origin/dev`) | pending |

> **Push Policy:** When pushing completed steps to `origin/dev`, push **one step at a time** (rather than batching multiple steps) so any CI/deploy failure is immediately attributable to a single step.

### Step 0.1 Details (Passed)
- **Files:** `package.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`, `render.yaml`, `.github/workflows/pages.yml`, `README.md`, `PRIVACY.md`, `SPEC.md`, `DECISIONS.md`, `PROGRESS.md`, `shared/*`, `signaling-server/*`, `client/*`
- **Exports:** `SHARED_WORKSPACE_READY` (`@quiz-platform/shared`), `isSignalingScaffoldReady` (`@quiz-platform/signaling-server`), `App` (`@quiz-platform/client`)
- **Verification:** `npm run typecheck`, `npm test` (3/3 files, 3/3 tests), and `npm run build` all passed.

### Step 1.1 Details (Passed)
- **Files:** `shared/types.ts`, `shared/index.ts`
- **Exports:** `SCHEMA_VERSION`, `GamePhase`, `QuestionType`, `AssetRef`, `ImageAssetRecord`, `Question`, `QuestionBank`, `PublicQuestion`, `AnswerPayload`, `ScoringProfile`, `ModeSettings`, `ClassicModeOptions`, `PlayerRecord`, `GradedQuestionOutcome`, `SubmissionRecord`, `RoundState`, `RoundInput`, `QuestionReveal`, `LeaderboardEntry`, `HostSessionSnapshot`, `SessionReport`, `IceServerConfig`, `IceServersResponse`
- **Verification:** `npm run typecheck` and `npm test` passed.

### Step 1.2 Details (Passed)
- **Files:** `shared/timerSync.ts`, `shared/timerSync.test.ts`, `shared/index.ts`
- **Exports:** `computeQuestionEndsAtMs`, `clampElapsedMs`, `computeRemainingMs`, `estimateClockOffsetMs`
- **Verification:** `npm run typecheck` and `npm test` passed (4 new tests in `timerSync.test.ts`).

### Step 1.3 Details (Passed)
- **Files:** `shared/protocol.ts`, `shared/protocol.test.ts`, `shared/index.ts`
- **Exports:** `MAX_PLAYERS`, `MAX_PENDING_SETUPS`, `MAX_MESSAGE_BYTES`, `BUFFERED_AMOUNT_PAUSE_BYTES`, `DATA_CHANNEL_LABEL`, `ROOM_CODE_ALPHABET`, `HOST_GRACE_MS`, `WS_HEARTBEAT_INTERVAL_MS`, `WS_HEARTBEAT_TIMEOUT_MS`, `safeJsonParse`, `serializeBoundedMessage`, `generateRoomCode`, `isValidRoomCode`, `normalizeRoomCode`, `generateSecureToken`, `timingSafeEqualStrings`, `sanitizeNickname`, `isValidHttpsUrl`, `validateAssetRef`, `validateAnswerPayload`, `validateSignalingMessage`, `parseSignalingMessage`, `validateDataChannelMessage`, `parseDataChannelMessage`
- **Verification:** `npm run typecheck` and `npm test` passed (5 new security/protocol tests in `protocol.test.ts`).

### Step 1.4 Details (Passed)
- **Files:** `shared/scoring.ts`, `shared/scoring.test.ts`, `shared/index.ts`
- **Exports:** `createDefaultScoringProfile`, `normalizeAnswerText`, `validateQuestion`, `validateQuestionBank`, `reassignQuestionIds`, `importQuestionBankFromJson`, `validateScoringProfile`, `shuffleOrderingItems`, `toPublicQuestion`, `isAnswerCorrect`, `resolveQuestionScoring`, `computeScorePoints`, `gradeRoundAnswers`, `buildQuestionReveal`, `rankLeaderboard`, `buildLeaderboardSync`
- **Verification:** `npm run typecheck` and `npm test` passed (5 new tests in `scoring.test.ts`).

### Step 1.5 Details (Passed)
- **Files:** `shared/types.ts`, `shared/modes/types.ts`, `shared/modes/classic.ts`, `shared/modes/registry.ts`, `shared/modes/classic.test.ts`, `shared/index.ts`
- **Exports:** `QuizMode`, `classicMode`, `getQuizMode`, `listQuizModes`, `createDefaultModeSettings`, `validateModeSettings`
- **Verification:** `npm run typecheck` and `npm test` passed (3 new tests in `modes/classic.test.ts`).

### Step 1.6 Details (Passed)
- **Files:** `shared/report.ts`, `shared/csvBank.ts`, `shared/report.test.ts`, `shared/csvBank.test.ts`, `shared/index.ts`
- **Exports:** `escapeCsvCell`, `formatAnswerPayload`, `formatCorrectAnswer`, `buildSessionReport`, `buildPlayerScopedReport`, `exportSessionReportToCsv`, `MAX_CSV_BYTES`, `MAX_CSV_QUESTIONS`, `CSV_BANK_HEADERS`, `parseQuestionBankCsv`, `buildQuestionBankFromCsv`, `exportQuestionBankToCsv`, `QUESTION_BANK_CSV_TEMPLATE`
- **Verification:** `npm run typecheck` and `npm test` passed (22/22 tests in `shared`, 24/24 total).

### Step 2.1 Details (Passed)
- **Files:** `signaling-server/roomStore.ts`, `signaling-server/roomStore.test.ts`
- **Exports:** `RoomStore`, `RoomRecord`, `RoomPlayerEntry`, `RoomStoreResult`
- **Verification:** `npm run typecheck` and `npm test` passed (`roomStore.test.ts` verified player 251 rejection, token mismatch rejection, nickname preservation on resume, host grace, reclaim, and expiry cleanup).

### Step 2.2 Details (Passed)
- **Files:** `signaling-server/iceConfig.ts`, `signaling-server/iceConfig.test.ts`
- **Exports:** `IceConfigProvider`, `ICE_CACHE_TTL_MS`, `METERED_FETCH_TIMEOUT_MS`, `FALLBACK_STUN_SERVERS`
- **Verification:** `npm run typecheck` and `npm test` passed (`iceConfig.test.ts` verified STUN fallback, 5-minute caching, and API key redaction on errors).

### Step 2.3 Details (Passed)
- **Files:** `signaling-server/server.ts`, `signaling-server/server.test.ts`
- **Exports:** `createSignalingServer`, `parseCorsOrigins`, `SignalingServerOptions`
- **Verification:** `npm run typecheck` and `npm test` passed (`server.test.ts` verified `/health`, `/api/ice-servers`, CORS/Origin enforcement, security headers, 405 method errors, room create/join/SDP/ICE relay, socket-bound identity enforcement, and host disconnect/reclaim).

### Step 2.4 Details (Passed)
- **Files:** `client/src/storage/quizDb.ts`, `client/src/storage/quizDb.test.ts`
- **Exports:** `QuizDb`, `detectImageMimeFromBytes`, `validateImageAssetRecord`, `processImageUpload`, `uint8ToBase64`, `base64ToUint8`
- **Verification:** `npm run typecheck` and `npm test` passed (`quizDb.test.ts` verified persistence across reloads, per-answer storage recovery, invalid sheet rejection, and SVG/magic-byte rejection).

### Step 3.1 Details (Passed)
- **Files:** `client/src/network/signalingClient.ts`, `client/src/network/signalingClient.test.ts`
- **Exports:** `SignalingClient`, `fetchIceServers`, `buildRtcConfiguration`, `getDefaultSignalingUrls`, `SignalingStatus`
- **Verification:** `npm run typecheck` and `npm test` passed (`signalingClient.test.ts` verified backoff reconnect, permanent close handling, bad-frame ignoring, and ICE STUN fallback).

### Step 3.2 Details (Passed)
- **Files:** `client/src/network/hostPeerManager.ts`, `client/src/network/hostPeerManager.test.ts`
- **Exports:** `HostPeerManager`, `PeerConnectionLike`, `DataChannelLike`
- **Verification:** `npm run typecheck` and `npm test` passed (`hostPeerManager.test.ts` verified `MAX_PENDING_SETUPS=10` queuing, `bufferedAmount` slow-peer isolation, token mismatch rejection, and channel-bound player identity).

### Step 3.3 Details (Passed)
- **Files:** `client/src/network/playerPeerClient.ts`, `client/src/network/playerPeerClient.test.ts`
- **Exports:** `PlayerPeerClient`, `PlayerConnectionStatus`, `DATA_CHANNEL_LABEL`
- **Verification:** `npm run typecheck` and `npm test` passed (`playerPeerClient.test.ts` verified pre-offer ICE buffering, `PLAYER_HELLO`, `PONG` clock offset estimation, and automatic `JOIN_ROOM` reconnect).

### Step 4.1 Details (Passed)
- **Files:** `shared/types.ts`, `client/src/engine/hostGameEngine.ts`, `client/src/engine/hostGameEngine.test.ts`
- **Exports:** `HostGameEngine`, `HostEngineStateView`, `HostEngineTransport`
- **Verification:** `npm run typecheck` and `npm test` passed (`hostGameEngine.test.ts` verified full state machine, per-answer persistence before ACK, duplicate rejection, mid-question snapshot recovery preserving deadline, classic early end, report saving, and Play Again reset).

### Step 4.2 Details (Passed)
- **Files:** `client/src/engine/playerStateStore.ts`, `client/src/engine/playerStateStore.test.ts`
- **Exports:** `PlayerStateStore`, `PlayerStateSnapshot`, `IntroView`
- **Verification:** `npm run typecheck` and `npm test` passed (`playerStateStore.test.ts` verified reconnect lock/timer preservation, unacknowledged submission unlock, and PNG asset chunk assembly with magic-byte validation).

### Step 4.3 Details (Passed)
- **Files:** `client/src/ads/adManager.ts`, `client/src/ads/adManager.test.ts`
- **Exports:** `AdManager`, `NoopAdProvider`, `INTERSTITIAL_COOLDOWN_MS`, `AD_LOAD_TIMEOUT_MS`, `AdProvider`, `AdSlot`
- **Verification:** `npm run typecheck` and `npm test` passed (`adManager.test.ts` verified fail-open no-op defaults, 180s interstitial cooldown, 4s timeout fail-open, error fail-open, and active dismissal).

### Step 5.1 Details (Passed)
- **Files:** `client/public/question-bank.template.csv`, `client/src/ui/theme.css`, `client/src/ui/host/QuestionEditor.tsx`, `client/src/ui/host/ScoringEditor.tsx`, `client/src/ui/host/ModeEditor.tsx`, `client/src/ui/host/editors.test.tsx`, `client/package.json`, `package-lock.json`
- **Exports:** `QuestionEditor`, `ScoringEditor`, `ModeEditor`, `createEmptyBank`, `createStarterQuestion`
- **Verification:** `npm run typecheck` and `npm test` passed (`editors.test.tsx` verified invalid sheet save prevention, CSV template download, and strict separation between question sheets, scoring profiles, and mode settings).

### Step 5.2 Details (Passed)
- **Files:** `client/src/ui/shared/ReportView.tsx`, `client/src/ui/shared/ReportView.test.tsx`
- **Exports:** `ReportView`
- **Verification:** `npm run typecheck` and `npm test` passed (`ReportView.test.tsx` verified rendering all contestants including disconnected players and nickname filtering).

### Steps 5.3–5.4 Details (Passed)
- **Files:** `client/src/ui/host/HostStage.tsx`, `client/src/ui/player/PlayerStage.tsx`, `client/src/ui/player/PlayerStage.test.tsx`, `client/index.html`, `client/src/main.tsx`, `client/src/App.tsx`, `client/src/App.test.tsx`, `DECISIONS.md`
- **Exports:** `HostStage`, `buildJoinInviteUrl`, `PlayerStage`, `App`
- **Verification:** `npm run typecheck`, `npm test` (22 `shared` + 6 `signaling-server` + 20 `client` = 48 tests), and `npm run build` all passed.

### Step 5.5 Details (Passed locally; External/Live Checks Pending)
- **Files:** `tests/load/load250.ts`, `package.json` (`test:load` script)
- **Load Test Results (`npm run test:load`):**
  - Connected & answered: **250 / 250 players** (0 lost `ANSWER_ACK`s)
  - Image delivery: 120 KB PNG chunked to 250 players
  - Join signaling latency: `p50=18.4 ms`, `p95=21.0 ms`, `max=21.4 ms`
  - Answer → ACK latency: `p50=34.6 ms`, `p95=41.3 ms`, `max=42.6 ms`
  - Total elapsed: `1.03s`; Memory: `rss=163.2 MB`, `heapUsed=66.1 MB`; CPU: `user=860.0 ms`, `system=188.0 ms`
- **Handoff / Remaining Items for Cursor / User:**
  1. **Browser E2E verification:** Passed manually by user in Microsoft Edge (`http://localhost:5173/` + `ws://localhost:8787/ws` — user confirmed "everything works").
  2. **250-peer live WebRTC capacity:** `tests/load/load250.ts` ran live `ws` signaling, `HostPeerManager`, `HostGameEngine`, and IndexedDB with in-memory simulated `DataChannel`s; live 250-browser WebRTC capacity remains unverified.
  3. **Production deploy & cellular smoke test:** Render + GitHub Pages are deployed (see below); remaining verification is the live **laptop host + phone on cellular data** smoke test (including `?forceRelay=1`).

### Deployment & Live Verification (Render Free + Metered TURN + GitHub Pages)
- **GitHub Repo:** `https://github.com/Omkar-Pawar-dev/quiz-platform` (`master`)
- **Render Signaling Server (`plan: free`):** `https://quiz-platform-signaling.onrender.com`
  - `GET /health` → `200` (`{"ok":true,"rooms":0}`)
  - `GET /api/ice-servers` (`Origin: https://omkar-pawar-dev.github.io`) → `200`, `hasTurn: true`, 5 Metered ICE servers (`stun:`, `turn:` UDP/TCP, `turns:` TLS), `Access-Control-Allow-Origin: https://omkar-pawar-dev.github.io`
  - `WSS wss://quiz-platform-signaling.onrender.com/ws` (`Origin: https://omkar-pawar-dev.github.io`) → handshake succeeded (`WS_OPEN_OK`)
  - *Note:* Free Render instance spins down after ~15 minutes idle (30–50s wake-up notice shown in UI); switch `render.yaml` to `plan: starter` if always-on is desired later.
- **GitHub Pages SPA:** `https://omkar-pawar-dev.github.io/quiz-platform/`
  - `GET` → `200`; built bundle (`/quiz-platform/assets/index-CkRbIgHV.js`) confirmed to reference `quiz-platform-signaling.onrender.com`.
- **Remaining:** Run live end-to-end smoke test between laptop host (`https://omkar-pawar-dev.github.io/quiz-platform/?host=1`) and a phone on cellular data (including `?forceRelay=1`).

### Branch Separation & Local Development Policy (Logged)
- **Public `master` (`origin/master` @ `4c0b41a`):**
  - Rewritten as a clean orphan commit with visitor-facing `README.md` (linking to `https://omkar-pawar-dev.github.io/quiz-platform/`), `SELF_HOSTING.md`, and production workspace code only.
  - Removed all `*.test.ts`, `*.test.tsx`, `vitest.config.ts`, `tests/`, test dependencies, `PROGRESS.md`, `DECISIONS.md`, `SPEC.md`, and `.cursor/` from `master` and its GitHub commit history.
- **Local `dev` branch (this branch, never pushed):**
  - Holds full build history, all 21 Vitest test suites, `tests/load/load250.ts`, `SPEC.md`, `PROGRESS.md`, `DECISIONS.md`, and `.cursor/`.
  - Soft push guard enabled (`branch.dev.pushRemote = no-push`, `branch.master.pushRemote = no-push`), with **no** hard `pre-push` hook block.
  - Cleaned up accidental `origin/dev` push (`git push origin --delete dev`, `git branch --unset-upstream dev`); `origin` holds only `master` (`4c0b41a`).
- **Mandatory workflow for future changes:**
  1. Never edit directly on `master` or push anything to GitHub `master` unless explicitly instructed by the user.
  2. Never commit experimental edits directly onto `dev`; always branch off `dev` first (`git checkout dev && git checkout -b feat/<name>`).
  3. Record all implementation changes, test results, and architectural notes in `PROGRESS.md` and `DECISIONS.md` on the working branch before merging into `dev`.
  4. **Accidental remote push rule:** If `dev` or unexpected changes are pushed to `origin`, inform the user and ask whether to revert/delete them before taking action. If the user says *"Don't revert it"*, log the accepted remote commit SHA below and only ask again if further changes are later pushed to it.
- **Accepted Remote Exceptions:**
  - `origin/dev` — intentionally pushed by user request to run GitHub Actions CI (`typecheck` + `test` + `build`) and automatically promote clean production files (no tests, no agent logs) to `master`.

### CI/CD Pipeline (`feat/ci-cd` off `dev`)
- **Files:** `.github/workflows/ci-cd.yml` (replaces `.github/workflows/pages.yml`), `render.yaml`, `scripts/smoke-test.mjs`, `package.json` (`smoke-test` script)
- **Pipeline flow:**
  1. `ci` job (runs on PRs, pushes to `master`/`main`, and `workflow_dispatch`): `npm ci` → `npm run typecheck` → `npm test` (21 files / 48 tests) → `npm run build` → uploads `client/dist`.
  2. `deploy-pages` job (push/dispatch only, `needs: ci`): deploys verified artifact to GitHub Pages.
  3. `deploy-render` job (push/dispatch only, `needs: ci`): triggers `POST $RENDER_DEPLOY_HOOK_URL` (requires `RENDER_DEPLOY_HOOK_URL` GitHub secret; `render.yaml` updated to `autoDeploy: false`).
  4. `smoke-test` job (`needs: [deploy-pages, deploy-render]`): runs `npm run smoke-test` verifying Render `/health`, `/api/ice-servers` (`hasTurn: true` + CORS), WSS `/ws` handshake, and GitHub Pages HTML/JS bundle signaling reference.
- **Verification:**
  - `npm run typecheck`: passed
  - `npm test`: passed (7 `shared` / 22 tests, 3 `signaling-server` / 6 tests, 11 `client` / 20 tests)
  - `npm run build`: passed
  - Live `npm run smoke-test`: passed all 4 checks against `https://omkar-pawar-dev.github.io/quiz-platform/` and `https://quiz-platform-signaling.onrender.com`
- **Status:** Committed on local `feat/ci-cd` only; **not** merged into `dev` or pushed to `origin/master`.

### Automated `dev` → `master` CI/CD Promotion (`feat/ci-cd`)
- **Files:** `scripts/promote-master.mjs`, `.github/workflows/ci-cd.yml`
- **Flow:**
  1. `push` / `pull_request` to `dev` runs `ci` (`npm ci` → `typecheck` → `npm test` (21 files / 48 tests) → `build` → upload `client/dist`).
  2. On `push` to `dev` (after `ci` succeeds), `promote-to-master` runs `node scripts/promote-master.mjs . ../master-wt` to sync **only production files** (excluding `*.test.ts(x)`, `vitest.config.ts`, `tests/`, `.cursor/`, `PROGRESS.md`, `DECISIONS.md`, `SPEC.md`, and preserving `master`'s visitor `README.md` + `SELF_HOSTING.md`), strips test scripts/devDeps from `package.json`, regenerates clean `package-lock.json`, commits, and pushes `master`.
  3. `deploy-pages` and `deploy-render` (via `secrets.RENDER_DEPLOY_HOOK_URL`, `autoDeploy: false` in `render.yaml`) run after `promote-to-master`.
  4. `smoke-test` runs `npm run smoke-test` verifying live `/health`, `/api/ice-servers` (`hasTurn: true` + CORS), WSS `/ws`, and GitHub Pages JS bundle.
- **Dry-run verified:** `node scripts/promote-master.mjs . <scratch>` produced 49 clean production files with zero test/agent-log files.

### Fix: `github-pages` Environment Protection Rule (`fix/ci-cd-pages-env`)
- **Cause:** `deploy-pages` ran inside the `dev` workflow run, which GitHub rejects because the `github-pages` environment only allows deployments from `master`/`main`.
- **Fix (`.github/workflows/ci-cd.yml`):**
  - Added `actions: write` permission.
  - Restricted `Upload Pages artifact`, `deploy-pages`, `deploy-render`, and `smoke-test` to `refs/heads/master` / `refs/heads/main`.
  - After `promote-to-master` pushes clean production files to `master`, it dispatches `ci-cd.yml` on `ref: "master"` via the GitHub Actions REST API so the deployment runs from `master` without weakening environment protection rules.

### Fix: `+ New Sheet` Button & Dirty-Sheet Switch Guard (`fix/new-sheet-flow`)
- **Cause:** Render-time sync (`if (activeBank && activeBank.id !== draftSourceId)`) in `client/src/ui/host/QuestionEditor.tsx` immediately overwrote newly created drafts back to the previously selected saved bank whenever `+ New Sheet` ran without changing `selectedBankId`.
- **Fix (`client/src/ui/host/QuestionEditor.tsx`):**
  - Tracked external prop changes via `syncedPropBankId` separately from `draftSourceId` (`null` for temporary unsaved drafts).
  - Added `isDefaultEmptyBank()` and `serializeBankContent()` dirty/empty detection.
  - Added a live temporary `<option value={draft.id}>{draft.title || "New Quiz Sheet"} (unsaved)</option>` entry in the Saved Sheets dropdown while editing an unsaved sheet, and hid `Delete Sheet` when no saved bank is active.
  - `+ New Sheet` behavior: unsaved & empty does nothing; unsaved & valid auto-saves and resets with `"Previous sheet saved."`; unsaved & invalid shows validation errors + `"Discard & Start New"` modal; saved & clean resets silently to a fresh temporary sheet; saved & dirty prompts `"Update & Start New"` / `"Revert & Start New"` / `"Cancel"`.
  - Saved Sheets dropdown switching reuses the same guard (`"Save & Switch"` / `"Discard & Switch"` / `"Cancel"` for unsaved drafts; `"Update & Switch"` / `"Revert & Switch"` / `"Cancel"` for dirty saved sheets).
- **Tests (`client/src/ui/host/editors.test.tsx`):** Added 5 UI tests covering clean reset + untouched no-op, valid auto-save, invalid unsaved discard modal, dirty saved revert/update modal, and dropdown switch guard.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 53 tests); `npm run build` passed.

### Scoring Editor Redesign & Footer TURN Menu (`feat/scoring-redesign-and-turn-menu`)
- **TURN Toggle Relocation:**
  - Removed the visible **Force TURN relay** checkboxes from `client/src/ui/host/HostStage.tsx` and `client/src/ui/player/PlayerStage.tsx`.
  - Moved the session-only toggle (`forceRelay`, default `false` → `iceTransportPolicy: "all"`) into a subtle **Network ▾** popover next to **Privacy Notice** in the footer of `client/src/App.tsx`.
- **Shared Scoring Model (`shared/types.ts`, `shared/scoring.ts`):**
  - Added `MultiplierMode` (`LINEAR`, `INCREASING_LIMIT`, `INCREASING_STEP`) and `FffConfig` (`TOP_3`, `TOP_N_DECAY`, `AUTO`).
  - Added `computeFffBonus()` (`TOP_N_DECAY`: `round(max * (N - r + 1) / N)`; `AUTO`: linear decay across correct answers only so slowest correct gets `0`), `SCORING_PRESETS` (`Standard`, `Accuracy Only`, `Speed Rush`), and updated `resolveQuestionScoring()` / `gradeRoundAnswers()` with `questionIndex` & `totalQuestions` (backwards-compatible with legacy saved profiles).
- **Per-Bank Override Storage (`client/src/storage/quizDb.ts`, `client/src/engine/hostGameEngine.ts`, `client/src/ui/host/HostStage.tsx`):**
  - Bumped `QUIZ_DB_VERSION` to `2` and added `bankScoringOverrides` object store keyed by `bankId`.
  - Reusable presets/profiles never persist per-question overrides globally (`overrides: {}`); `HostStage` merges the active bank's overrides into an ephemeral session profile copy on room launch without mutating either the preset or the question sheet.
- **Points & Scoring Editor UI (`client/src/ui/host/ScoringEditor.tsx`):**
  - Moved **Saved Profiles** dropdown right next to **+ New Profile**, fixed the render-time sync bug (`syncedPropId` vs `draftSourceId === null`), and added the same temporary `(unsaved)` option + dirty-profile guard as `QuestionEditor`.
  - Added Quick Presets, single **Speed Bonus Share** slider (`0–100%`) with plain-English help text + live score preview (Instant / Halfway / Last Second), **Question Multiplier** mode selector (with automatic custom per-question override indicator), and all 3 **Fastest Finger First** modes with live preview.
- **Tests:** Added unit/UI tests in `shared/scoring.test.ts`, `client/src/App.test.tsx`, and `client/src/ui/host/editors.test.tsx`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 56 tests); `npm run build` passed.

### Studio Navigation & History Tab (`feat/studio-nav-and-history`, Step 1 of 3)
- Restructured Host Studio top-level tabs in `client/src/App.tsx`: **Live Stage** | **Question Editor** | **History**, with sub-tabs under **Question Editor** (**Questions** | **Scoring** | **Mode & Time**).
- Created `client/src/ui/host/HistoryView.tsx` listing saved local session reports with **View Report**, **Download All (JSON)**, and **Download All (CSV)**.
- Added `exportAllSessionReportsToCsv()` in `shared/report.ts` (formula-injection safe via `escapeCsvCell`).
- Removed the past reports table from `HostStage.tsx` launch screen and replaced it with a subtle link to **History**.
- Updated `client/src/App.test.tsx` to cover the new tab hierarchy and History view.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 56 tests); `npm run build` passed.

### Mode Presets, Auto-Advance & Draft Guard (`feat/mode-presets-and-autoadvance`, Step 2 of 3)
- **Shared Mode Options & Presets (`shared/types.ts`, `shared/modes/classic.ts`, `shared/modes/registry.ts`):**
  - Extended `ClassicModeOptions` with optional `autoAdvance?: boolean` (default `false`) and `autoAdvanceDelaySec?: number` (default `7`, range `3–30`).
  - Exported `AUTO_ADVANCE_MIN_SEC`, `AUTO_ADVANCE_MAX_SEC`, `AUTO_ADVANCE_DEFAULT_SEC`, `CLASSIC_MODE_PRESETS`, and `createPresetModeSettings()` (`Classic 30s` and `Classic 60s`).
- **Seeded Presets (`client/src/App.tsx`):**
  - On fresh DB startup (`loadedModes.length === 0`), seeds both `Classic 30s` and `Classic 60s` into IndexedDB.
- **ModeEditor Upgrade (`client/src/ui/host/ModeEditor.tsx`):**
  - Added **Quick Presets** chips (`Classic 30s`, `Classic 60s`) that update `timeLimitSec` while preserving `introMs`, `lateGraceMs`, `allowEarlyEnd`, and auto-advance settings.
  - Added **Auto-advance after reveal and leaderboard** checkbox and delay input (`3–30 sec`, default `7`).
  - Fixed the render-time sync bug (`syncedPropId` vs `draftSourceId === null`), moved **Saved Presets** dropdown next to **+ New Mode Preset**, added live `(unsaved)` option, and applied the dirty-preset / invalid-unsaved modal guard.
- **Live Stage Auto-Advance (`client/src/engine/hostGameEngine.ts`, `client/src/ui/host/HostStage.tsx`):**
  - Exposed `autoAdvance` and `autoAdvanceDelaySec` on `HostEngineStateView`.
  - Added wall-clock countdown on both `QUESTION_REVEAL → LEADERBOARD` and `LEADERBOARD → Next Question / Final Podium`, with **Pause / Resume** and immediate-advance buttons (pauses only when the host clicks **Pause**).
- **Tests:** Expanded `shared/modes/classic.test.ts` and added `ModeEditor` test in `client/src/ui/host/editors.test.tsx`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 57 tests); `npm run build` passed.

### Scoped Presets & Duplicate Global Check (`feat/scoped-presets`, Step 3 of 3)
- **Shared Schema & Helpers (`shared/types.ts`, `shared/scoring.ts`, `shared/modes/registry.ts`):**
  - Added optional `scopedBankId?: string` to `ScoringProfile` and `ModeSettings` with runtime validation.
  - Added `partitionPresetsByScope()`, `findDuplicateGlobalScoringProfile()`, and `findDuplicateGlobalModeSettings()`.
- **Editor Save Prompts & Grouped Dropdowns (`client/src/ui/host/ModeEditor.tsx`, `client/src/ui/host/ScoringEditor.tsx`):**
  - Grouped preset dropdowns into `<optgroup label="Global Presets">` and `<optgroup label="For This Sheet">`, hiding presets scoped to other questionnaires.
  - Saving a preset with per-question overrides opens an inline prompt offering **Save for This Sheet Only**, **Save for This Sheet + Global Copy (stripped)**, or **Cancel** (noting if a matching global preset already exists).
  - Saving without per-question overrides checks for identical global presets and offers **Use Existing**, **Save Anyway**, or **Cancel**.
- **Live Stage Launch Dropdowns (`client/src/ui/host/HostStage.tsx`):**
  - Filtered and grouped **Scoring Profile** and **Mode Settings** dropdowns by the selected question sheet using `partitionPresetsByScope()`, with automatic fallback to the first visible preset.
- **Tests:** Expanded `shared/modes/classic.test.ts` and `client/src/ui/host/editors.test.tsx`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 58 tests); `npm run build` passed.

### Track A — Frontend Makeover & UI Explainability (`A1`–`A6` + `Track A Polish`, Passed & Pushed to `origin/dev`)
- **Step A1 (`feat/ui-design-system`, `c7d3bd6`):** Modernized `client/src/ui/theme.css` (palette, typography scale, radial background, sticky blurred `.app-header`, `.card` / `.card-subtle` elevation, pill/banner styling, tactile `.answer-tile` states, `:focus-visible` rings, `prefers-reduced-motion`).
- **Step A2 (`feat/ui-landing`, `91318a7`):** Refreshed Landing hero, Join/Host cards, 3-card **How it works** strip, `.subtabs` under **Question Editor**, and contrast-fixed `.network-popover` in `client/src/App.tsx`.
- **Step A3 (`feat/ui-question-editor`, `c65d53d`):** Polished `QuestionEditor.tsx` with `.editor-header`, `.question-card` headers, `.option-input` rows, uploaded-image status pills + **Clear Image**, and `.editor-footer-bar`.
- **Step A4 (`feat/ui-editors-history`, `bde50a4`):** Standardized `.editor-header` / `.editor-footer-bar` across `ScoringEditor.tsx`, `ModeEditor.tsx`, and `HistoryView.tsx`, added plain-English `.field-hint` explanations in `ModeEditor`, and styled mode pills in `HistoryView`.
- **Step A5 (`feat/ui-host-stage`, `24fb5d0`):** Upgraded `HostStage.tsx` and `ReportView.tsx` with `.stage-status-bar`, `.lobby-hero` + `.qr-box`, silver/bronze 2nd/3rd `.podium-card` styling, and fixed `View History →` contrast (`btn-secondary`).
- **Step A6 (`feat/ui-player-stage`, `6b6d97e`):** Added `.join-card`, `.player-shell`, and dark translucent `.player-hud` in `PlayerStage.tsx`.
- **Track A Polish (`feat/ui-controls-polish`, `fa46a3d`):** Styled all `<select>` elements globally (with `@supports (appearance: base-select)` + `::picker(select)` for modern Edge/Chrome), styled `<input type="file">::file-selector-button`, and wrapped **End round early** in its own `.card-subtle` box with a `.field-hint` in `ModeEditor.tsx`.
- **Track A UX Fix (`feat/ui-ux-polish`):** Replaced purple `base-select` styling with clean neutral `<select>` + chevron styling, fixed `.btn-secondary` (`#ede9fe` / `#c4b5fd` border) and `.btn-ghost` contrast against card/header backgrounds, fixed mobile `.app-header` button stacking/alignment via `.header-actions`, added click-outside/Escape dismissal for the footer Network popover and Privacy modal, and added an inline **Create Question Sheet →** CTA when `HostStage` has no saved sheets.
- **Track A Sidebar (`feat/editor-sidebar`, `7cc1183`):** Added `EditorLayout` (`client/src/ui/host/EditorSidebar.tsx`) with a sticky desktop section sidebar and mobile bottom drag-bar drawer across all 3 **Question Editor** subtabs (`Questions`, `Scoring`, `Mode & Time`), reorganized sections by context (`Sheet Manager` + per-question sections, `Profile & Presets` / `Base Points & Speed` / `Question Multiplier` / `Fastest Finger First`, `Preset & Mode` / `Timers & Grace` / `Round Flow`), and removed the redundant `({banks.length})` count from the top-level **Question Editor** tab.
- **Track A Mobile & UX Fixes (`5d008f5`, `104c30d`, `0e690d1`, `28e9e80`):**
  1. Neutral `base-select` dropdowns (distinct tinted closed trigger + clean white opened picker) and clickable QR zoom modal (`HostStage.tsx`).
  2. Compact `QuestionEditor` cards, balanced Sheet Manager button grid, single-row Image URL/Upload/Alt inputs, aligned True/False fields, and `×` question remove button.
  3. Aligned `ScoringEditor` & `ModeEditor` preset rows, 3-column aligned Timers & Grace, left-aligned centered checkboxes, and 50/50 fixed-layout override tables without horizontal scroll.
  4. Removed `Host a Quiz` from player navbar, added **Retry Connection** on host disconnect, and added a 5-minute student **Rejoin Room** prompt after refresh (`PlayerStage.tsx`).
  5. Collapsed optional Image URL / Upload / Alt Text fields behind a compact `+ Image` toggle button next to Prompt for non-`IMAGE_BASED` questions (`QuestionEditor.tsx`).

### Track B1 — Live Stage Mode Selector (`feat/live-mode-selector`, Passed Locally)
- **Housekeeping:** Synced `Track A UX Fix` (`cf9df88`) and `Track A Fix 5` (`26028d8`) status rows in `PROGRESS.md` to match `origin/dev` (`730a7d6`).
- **Live Stage (`client/src/ui/host/HostStage.tsx`):** Added **Quiz Mode** selector (`#launch-game-mode`, populated from `listQuizModes()`) in a 2×2 `.two-col-fields` launch grid alongside **Question Sheet**, **Scoring Profile**, and **Mode Settings**. Launching a room creates an ephemeral `ModeSettings` copy with the selected `modeId` so saved presets in IndexedDB are never mutated.
- **Mode Editor (`client/src/ui/host/ModeEditor.tsx`):** Removed the redundant **Quiz Mode** dropdown (`#mode-id-select`) and added a short `.field-hint` directing hosts to choose the quiz mode on the Live Stage launch screen.
- **Docs & Tests:** Updated `USER_FLOWS.md` and `client/src/App.test.tsx`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 61 tests: 7 `shared` / 24, 3 `signaling-server` / 6, 11 `client` / 31); `npm run build` passed.

### Track B2 — Race to Finish Engine & Total-Quiz Timer (`feat/race-engine`, Passed Locally)
- **Shared Race mode (`shared/types.ts`, `shared/modes/race.ts`, `shared/modes/registry.ts`, `shared/index.ts`):**
  - Added `"RACE_ACTIVE"` phase, `RaceModeOptions` (`totalTimeLimitSec`), `RacePlayerProgress` (`currentQuestionIndex`, `finishedAtMs`), and optional `finishedAtMs?` / `playerProgress?` fields for IndexedDB backwards-compatibility.
  - Exported `raceMode`, `RACE_MODE_PRESETS`, `createDefaultRaceModeSettings()`, `findRaceLocalImageQuestions()`, and `scoreRaceSession()` (end-of-quiz finish-time speed bonus scaled by `correctCount / totalQuestions`, no live FFF, unfinished questions marked `UNANSWERED`).
  - Registered `raceMode` and updated `validateModeSettings()` to allow `10–3600s` total quiz duration for `race`.
- **Protocol (`shared/protocol.ts`):** Added `"RACE_ACTIVE"` to `GAME_PHASE_SET`, optional `raceFinished` on `WELCOME_SYNC`, and optional `nextQuestionIndex` / `nextPublicQuestion` / `raceFinished` on `ANSWER_ACK` with runtime validation.
- **Engines (`client/src/engine/hostGameEngine.ts`, `client/src/engine/playerStateStore.ts`):**
  - Added explicit `modeId === "race"` branch with global `questionEndsAtMs`, per-player progress tracking, immediate self-paced next-question delivery inside `ANSWER_ACK`, mid-race `WELCOME_SYNC` recovery, `endRaceEarly()`, and automatic completion when all connected players finish or the global timer expires.
  - Skipped Classic's `QUESTION_INTRO` / `ASSET_READY` preload gate during Race mode.
- **Tests & Docs:** Added `shared/modes/race.test.ts` and extended `client/src/engine/hostGameEngine.test.ts` and `client/src/engine/playerStateStore.test.ts`. Updated `USER_FLOWS.md`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (22 files / 65 tests: 8 `shared` / 26, 3 `signaling-server` / 6, 11 `client` / 33); `npm run build` passed.

### Track B3 — Race to Finish UI & Mode-Aware Editor (`feat/race-ui`, Passed Locally)
- **App seeding (`client/src/App.tsx`):** Automatically seeds `Race 3 min` (`createDefaultRaceModeSettings()`) when no `race` preset exists in IndexedDB.
- **Mode Editor (`client/src/ui/host/ModeEditor.tsx`):** Switches dynamically between Classic and Race fields (`Race 3 min` / `Race 5 min` quick chips, `Total Quiz Time (10–3600 sec)`, hides Classic-only `introMs`, `allowEarlyEnd`, `autoAdvance`, and per-question time overrides).
- **Host Live Stage (`client/src/ui/host/HostStage.tsx`):**
  - Launch screen URL-only image guard via `findRaceLocalImageQuestions()`, warning with offending Q#s and disabling launch if any question uses a local uploaded asset.
  - Live `RACE_ACTIVE` dashboard showing global countdown timer, `Finished X / Y`, **End Race** button, and live progress/finish-time rankings table.
- **Player Stage (`client/src/ui/player/PlayerStage.tsx`):** Renders self-paced `RACE_ACTIVE` question flow reusing all 6 question widgets under the global countdown timer (no mid-race reveal) and a clean **Finished!** waiting screen when `raceFinished === true`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (22 files / 65 tests: 8 `shared` / 26, 3 `signaling-server` / 6, 11 `client` / 33); `npm run build` passed.

### Track B4 — Team Mode Protocol & Lobby Engine (`feat/team-protocol`, Passed Locally)
- **Shared types (`shared/types.ts`):** Added `TeamConfig`, `TeamRecord`, `TeamLeaderboardEntry`, and optional `teamId?`, `teamConfig?`, `teams?`, and `teamName?` fields on `PlayerRecord`, `HostSessionSnapshot`, `SessionReport`, and `ReportContestantSummary`.
- **Protocol (`shared/protocol.ts`):** Added `CREATE_TEAM`, `JOIN_TEAM`, `LEAVE_TEAM`, `TEAM_SYNC`, and `TEAM_ERROR` DataChannel messages with `sanitizeTeamName()`, spoof-field rejection, and runtime validation.
- **Host & Player Engines (`client/src/engine/hostGameEngine.ts`, `client/src/engine/playerStateStore.ts`):**
  - Added `LOBBY`-only team creation, joining, leaving, case-insensitive name deduplication, atomic `maxTeamSize` enforcement, empty-team auto-deletion, reconnect `TEAM_SYNC`, and `allowSolo: false` start guard.
  - Preserved team rosters across `playAgain()` and locked rosters on quiz start.
- **Tests:** Extended `client/src/engine/hostGameEngine.test.ts` covering duplicate names, `maxTeamSize`, solo-player blocking, auto-delete, post-start lock, and `playAgain()` retention.
- **Verification:** `npm run typecheck` passed; `npm test` passed (22 files / 66 tests: 8 `shared` / 26, 3 `signaling-server` / 6, 11 `client` / 34); `npm run build` passed.

### Track B5 — Team Mode UI, Average Scoring & Reports (`feat/team-ui`, Passed Locally)
- **Team Scoring & Reports (`shared/scoring.ts`, `shared/report.ts`, `client/src/engine/hostGameEngine.ts`, `client/src/ui/shared/ReportView.tsx`):**
  - Added `rankTeamLeaderboard()` averaging scores over **total team members** (including offline members to prevent disconnect-gaming).
  - Updated `buildSessionReport()` and `exportSessionReportToCsv()` with optional `teamConfig` / `teams` summary and conditional `Team` CSV column when enabled (`buildPlayerScopedReport()` remains privacy-safe).
  - Updated `ReportView.tsx` to display **Team Standings** and the `Team` column when team mode was enabled.
- **Host & Player UI (`client/src/ui/host/HostStage.tsx`, `client/src/ui/player/PlayerStage.tsx`):**
  - Added orthogonal **Play Format** (`Solo` | `Teams`) launch config (`maxTeamSize`, `allowSolo`), lobby team rosters with solo-player start guard, and **Team Standings** / **Team Podium** views.
  - Added student lobby UI to create, join, and leave teams with inline error feedback for full or duplicate team names.
- **Tests:** Added team-average and Team CSV column test in `shared/report.test.ts`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (22 files / 67 tests: 8 `shared` / 27, 3 `signaling-server` / 6, 11 `client` / 34); `npm run build` passed.

### Smoke Test Update (`chore/smoke-test-modes`, Passed Locally)
- **File:** `scripts/smoke-test.mjs`
- **Change:** Extended `checkPages()` to assert the deployed GitHub Pages JS bundle includes mode markers for **Classic**, **Race to Finish** (`"Race to Finish"`, `"RACE_ACTIVE"`), and **Team Mode** (`"Play Format"`, `"TEAM_SYNC"`).
- **Verification:** `node --check scripts/smoke-test.mjs` passed; all 5 markers confirmed present in `client/dist/assets/*.js`.

### Track C1 — Scale Hardening for Track B & Large Rooms (`feat/scale-hardening`, Passed Locally)
- **Slim `TEAM_SYNC` (`shared/types.ts`, `shared/protocol.ts`, `client/src/engine/hostGameEngine.ts`, `client/src/engine/playerStateStore.ts`, `client/src/ui/player/PlayerStage.tsx`):**
  - Replaced full `memberIds[]` in `TEAM_SYNC` with `TeamSummary` (`{ teamId, name, memberCount }`) so payloads stay tiny well past 200+ teams.
  - Debounced `broadcastTeamSync()` (`200ms`) and switched from synchronous `sendToPeer()` loop to `broadcastBatched()`.
- **Race Snapshot & UI Throttling (`client/src/engine/hostGameEngine.ts`):**
  - Replaced per-answer `persistSnapshot()` in `handleRaceSubmitAnswer()` with `schedulePersistSnapshot()` (`1500ms` debounce) while keeping per-answer `db.saveAnswer()` before `ANSWER_ACK`.
  - Added `playerProgress` reconstruction from `answersByQuestionId` inside `restoreFromSnapshot()` in `RACE_ACTIVE`.
  - Added `scheduleEmitState()` (`200ms`) during rapid Race bursts and cleared all timers in `dispose()`.
- **Host Launch & Live Race UI (`shared/modes/race.ts`, `client/src/ui/host/HostStage.tsx`):**
  - Generalized `findRaceLocalImageQuestions()` → `findLocalImageQuestions()`. Classic rooms with local uploaded images now show a gentle warning and an **Expecting 200+ players (require HTTPS image URLs)** checkbox that blocks launch when checked (Race continues always blocking local uploads).
  - Capped the live `RACE_ACTIVE` dashboard table to **top 25** players by default with a **Show all (N)** / **Show top 25** toggle.
- **Verification:** `npm run typecheck` passed; `npm test` passed (22 files / 67 tests: 8 `shared` / 27, 3 `signaling-server` / 6, 11 `client` / 34); `npm run build` passed.

### Track C2 — Extended Load Test: Classic + Race + Teams (`feat/capacity-test`, Passed Locally)
- **File:** `tests/load/load250.ts` (supports `LOAD_PLAYERS` and `LOAD_MODE=all|classic|race|teams`).
- **250-Player Verification (`npm run test:load`):**
  - **Classic (250 players, 120 KB PNG):** `250 / 250` answered, 0 lost ACKs, join `p50=15.7 ms` / `p95=31.9 ms`, ACK `p50=36.0 ms` / `p95=43.2 ms`, elapsed `1.14s`, `rss=209.4 MB`, `heapUsed=72.4 MB`.
  - **Race + Teams (250 players, 250 teams, 750 answers):** `250 / 250` teams created, slim `TEAM_SYNC` max payload **`14,264 B`** (limit `32,768 B`, 250 debounced frames), in-race snapshot writes **`1`** (vs `750` unthrottled), ACK `p50=16.6 ms` / `p95=26.3 ms`, elapsed `0.81s`, `rss=279.9 MB`, `heapUsed=99.4 MB`.
- **Unverified outside simulation:** Real-browser Edge/phone multi-peer WebRTC capacity (`50 → 250 → 500`) still requires manual hardware testing.

### Track C3 — Raise `MAX_PLAYERS` to 500 (`feat/max-players-500`, Passed Locally)
- **Files:** `shared/protocol.ts` (`MAX_PLAYERS = 500`), `shared/protocol.test.ts`, `signaling-server/roomStore.test.ts` (rejects player 501), `client/src/App.tsx`, `client/src/ui/player/PlayerStage.tsx`, `USER_FLOWS.md`.
- **Verification:**
  - `npm run typecheck`: passed
  - `npm test`: passed (22 files / 67 tests: 8 `shared` / 27, 3 `signaling-server` / 6, 11 `client` / 34)
  - `npm run build`: passed
  - **500-Player Load Test (`npm run test:load`):**
    - **Classic (500 players, 120 KB PNG):** `500 / 500` answered, 0 lost ACKs, join `p50=21.7 ms` / `p95=34.9 ms`, ACK `p50=87.5 ms` / `p95=96.3 ms`, elapsed `2.52s`, `rss=240.2 MB`, `heapUsed=106.0 MB`.
    - **Race + Teams (500 players, 500 teams, 1,500 answers):** `500 / 500` teams created, slim `TEAM_SYNC` max payload **`28,514 B`** (limit `32,768 B`, 500 debounced frames), in-race snapshot writes **`1`** (vs `1,500` unthrottled), ACK `p50=53.0 ms` / `p95=62.5 ms`, elapsed `1.93s`, `rss=400.9 MB`, `heapUsed=229.8 MB`.
- **Caveat / Future Evolution:** With **500 solo teams** using max-length 24-char team names, a single `TEAM_SYNC` frame could exceed `32 KB` (short names `T1..T500` measured `28,514 B`). Chunking `TEAM_SYNC` or sending incremental deltas is a good future hardening item if 400+ distinct teams are expected.

### Version Structure (V1) (`chore/version-v1`, Passed Locally)
- **Manifests & Helper:** Bumped `package.json`, `shared/package.json`, `signaling-server/package.json`, and `client/package.json` from `0.1.0` to `1.0.0`. Added `scripts/bump-version.mjs` and root script `"version:bump": "node scripts/bump-version.mjs"` to keep all 4 manifests in lockstep (`SCHEMA_VERSION` in `shared/types.ts` remains independent).
- **Runtime Version Exposure:** Injected `VITE_APP_VERSION` from root `package.json` in `client/vite.config.ts` and displayed subtle `v{VITE_APP_VERSION}` in `.app-footer` (`client/src/App.tsx`). Added `version` field to `GET /health` JSON in `signaling-server/server.ts` (`{ ok: true, version, rooms }`) and asserted it in `signaling-server/server.test.ts`.
- **Docs:** Added `CHANGELOG.md` (`[1.0.0] - 2027-01-02`, Keep a Changelog format), added **Versioning & Releases** section to `CONTRIBUTING.md`, and updated `USER_FLOWS.md`.
- **Tagging Policy:** Do not tag `dev`; tag `v1.0.0` on the promoted `master` commit after `dev` promotes.

### Real-Browser WebRTC Swarm Harness (`feat/webrtc-swarm-harness`, Local Tool)
- **Files:** `tests/load/webrtc-swarm.html`, `tests/load/serve-swarm.mjs` (local-only, never promoted to `master`).
- **Purpose:** Opens real `RTCPeerConnection` + `quiz-v1` DataChannel peers from **Microsoft Edge** against a real Host room (`http://localhost:5173/?host=1`), supporting configurable peer count (`50–500`), **Start Index** for splitting across 2–3 tabs, join spacing (`1050ms` default to respect the `10/10s` per-IP rate limit), auto-answer for Classic & Race, and live `p50 / p95 / max` Answer → ACK latency metrics.

## Planned Future Tracks (Not Yet Implemented)

### Track B1.5 — Rewire Mode Selector & Preset Filtering (`fix/mode-preset-wiring`, Passed Locally)
- **Live Stage (`client/src/ui/host/HostStage.tsx`):** Filtered `modeSettingsList` by the selected `Quiz Mode` (`modeId`) before `partitionPresetsByScope()`, removed Track B1's blind `modeId` override on room launch, auto-selected the first matching preset on mode switch, and disabled launch with an inline notice when no preset matches the selected mode.
- **Mode Editor (`client/src/ui/host/ModeEditor.tsx`):** Restored the **Quiz Mode** selector (`#mode-id-select`) beside **Preset Name** as the preset-type switch so each saved preset's `modeId` matches its options.
- **Architecture Docs & Tests:** Committed `DECISIONS.md` Track B architecture record + updated `PROGRESS.md`, `USER_FLOWS.md`, and `client/src/App.test.tsx`.
- **Verification:** `npm run typecheck` passed; `npm test` passed (21 files / 61 tests: 7 `shared` / 24, 3 `signaling-server` / 6, 11 `client` / 31); `npm run build` passed.

### Track B — New Quiz Modes & Orthogonal Team Format (Architecture Locked 2026-12-25)
See `DECISIONS.md` (*Track B Architecture*) for the full rationale. Summary of locked-in design:
- **3 orthogonal axes:** Question Sheet (`banks`) + Scoring Profile (`scoringProfiles` + `bankScoringOverrides`) + Quiz Mode/Preset (`modeSettings` keyed by `modeId`: `classic` | `race`) + ephemeral **Play Format** (`Solo` | `Teams` modifier on Live Stage, working with both modes).
- **Backward compatibility:** All new fields optional (`teamId?`, `teamConfig?`, `teams?`, `playerProgress?`, `totalTimeLimitSec?`, `finishedAtMs?`) so existing IndexedDB records stay valid. `signaling-server/` needs zero changes.

- **Step B1.5: Rewire Mode Selector & Preset Filtering (`fix/mode-preset-wiring`)**
  - On **Live Stage**, picking `Quiz Mode` (`classic` | `race`) filters **Mode Settings** presets by `modeId` (removing Track B1's blind `modeId` override).
  - Restore the `Quiz Mode` selector inside `ModeEditor.tsx` solely as the preset-type switch so each saved preset's `options` matches its `modeId`.
- **Step B2: Race to Finish — Schema, Engine & Total-Quiz Timer (`feat/race-engine`)**
  - Add `RaceModeOptions` + `raceMode` in `shared/modes/race.ts`, register in `registry.ts`, seed default `Race 5m` preset, and validate `totalTimeLimitSec` (beyond Classic's `5..300s` per-question cap) without forcing Classic `introMs`/`lateGraceMs`.
  - Add `"RACE_ACTIVE"` phase, explicit `modeId === "race"` branch in `HostGameEngine`, per-player progress cursor (`currentQuestionIndex`, `finishedAtMs`), per-player next-question message (or payload on `ANSWER_ACK`), and per-player `WELCOME_SYNC` for mid-race reconnects.
  - Enforce **URL-only images** on Race launch (skip Classic's `90% / 15s` `ASSET_READY` gate; block launch and list Q#s containing local `assetId` images).
  - End-of-race scoring: reuse `ScoringProfile` (`basePoints`, `multiplier`, `baseWeight`/`timeWeight`), skip live-round FFF, calculate speed bonus from **total finish time** scaled by `correctCount / totalQuestions` (anti-gaming). Late joiners share global `raceEndsAtMs`; timer expiry / all finished / host **End Race** grades unfinished players on answered questions only (`0` finish-time speed bonus).
- **Step B3: Race to Finish — Host Rankings & Player UI (`feat/race-ui`)**
  - Show mode-appropriate fields in `ModeEditor` for `classic` vs. `race`.
  - Render the live host rankings/progress dashboard during `RACE_ACTIVE` and self-paced next-question flow on `PlayerStage.tsx` (**no mid-race correct-answer reveals**).
- **Step B4: Team Mode — Protocol & Lobby Config (`feat/team-protocol`)**
  - Add `TeamConfig` (`{ enabled, maxTeamSize, allowSolo }`), `TeamRecord`, and DataChannel messages in `shared/`.
  - Add **Solo | Teams** toggle (`maxTeamSize`, `allowSolo`) on **Live Stage** launch screen.
  - Enforce lobby-only create/join/switch (lock rosters on start; reconnecting players keep `teamId` via `resumeToken`), auto-delete empty teams, case-insensitive name dedupe/sanitization, atomic `maxTeamSize`, and `allowSolo: false` guard on **Start Quiz**.
- **Step B5: Team Mode — Student Team UI, Average Scoring & Reports (`feat/team-ui`)**
  - Let students create or join teams in `LOBBY` before start.
  - Aggregate team scores by **average of total team members** (not just connected members, preventing disconnect-gaming) for both Classic and Race.
  - Keep existing teams intact on **Play Again** (reset scores/answers/progress only).
  - Extend `LeaderboardEntry`, `SessionReport`, `ReportView.tsx`, and CSV export with optional `teamConfig`/`teams` summary (`Team` CSV column only when enabled), keeping `buildPlayerScopedReport()` privacy-safe when `shareFullReport = false`.

### Track C — WebRTC Capacity & Scale (50 → 500 Players)
- **Step C1: URL-Only Image Guard for Large Rooms (`feat/large-room-image-guard`)**
  - Warn/enforce URL-only images (disallowing in-band binary image uploads) when the host expects `200+` players.
- **Step C2: Real-Browser Edge WebRTC Capacity Test (`feat/edge-capacity-test`)**
  - Run real-browser Edge WebRTC capacity tests (`50 → 250 → 500`) and tune peer setup queue, batching, and DataChannel backpressure as needed.
- **Step C3: Raise `MAX_PLAYERS` to 500 (`feat/max-players-500`)**
  - Increase `MAX_PLAYERS` from `250` to `500` in `shared` and `signaling-server`, and verify with the load test suite.
