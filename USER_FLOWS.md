# Quiz Platform — Complete User Flow Tree & File Impact Map

> **Purpose:** Single source of truth for every user entry point, button, modal, editor action, live game phase, side effect, and the exact source files controlling each branch.
> Before editing a file, check **Section 7 (Reverse File → Flow Impact Map)** to see every flow and duplicate entry point affected.

---

## 1. Visual Overview (Mermaid Graph)

```mermaid
flowchart TD
    Landing["Landing View (?host and ?room absent)"]
    URLRoom["Direct URL (?room=XXXXXX)"]
    URLHost["Direct URL (?host=1)"]

    Landing -->|"Header: Host a Quiz"| Host["Host Studio (view=host)"]
    Landing -->|"Card: Open Host Studio"| Host
    Landing -->|"Header: Join with Code"| PlayerJoin["Player Join Form (view=player)"]
    Landing -->|"Card: Room Code + Join Room"| PlayerJoin
    Landing -->|"Brand: LIVE Quiz Platform"| Landing

    URLHost --> Host
    URLRoom --> PlayerJoin

    subgraph GlobalFooter["Always Visible Footer (App.tsx)"]
      Privacy["Privacy Notice Modal"]
      Network["Network ▾ Popover (Force TURN relay)"]
    end

    Host --> TabStage["Tab: Live Stage (HostStage.tsx)"]
    Host --> TabEditor["Tab: Question Editor"]
    Host --> TabHistory["Tab: History (HistoryView.tsx)"]

    TabEditor --> SubQ["Sub-tab: Questions (QuestionEditor.tsx)"]
    TabEditor --> SubS["Sub-tab: Scoring (ScoringEditor.tsx)"]
    TabEditor --> SubM["Sub-tab: Mode & Time (ModeEditor.tsx)"]

    TabStage -->|"Create Room & Open Lobby"| HostLive["Live Session (HostGameEngine)"]
    TabStage -->|"Resume Interrupted Session"| HostLive
    HostLive -->|"LOBBY -> Start Quiz"| Intro["QUESTION_INTRO"]
    Intro -->|"Timer / Asset Ready (90%/15s)"| Active["QUESTION_ACTIVE"]
    Active -->|"Timer / All Answered / End Question"| Reveal["QUESTION_REVEAL"]
    Reveal -->|"Manual or Auto-advance"| Board["LEADERBOARD"]
    Board -->|"More Qs (Manual or Auto-advance)"| Intro
    Board -->|"Last Q (Manual or Auto-advance)"| Podium["PODIUM"]
    Podium -->|"Play Again"| HostLive
    Podium -->|"Detailed Report"| Report["ReportView.tsx"]

    TabHistory -->|"View Report"| Report
    TabHistory -->|"Download All (JSON / CSV)"| Export["File Download"]

    PlayerJoin -->|"Join Game"| PlayerLive["Player Session (PlayerPeerClient + PlayerStateStore)"]
    PlayerLive -->|"PODIUM -> Detailed Report"| Report
```

---

## 2. Entry Points, Duplicate Controls & Global Chrome
**Primary controller:** `client/src/App.tsx`

- **Initial URL parsing (`parseInitialRoute`)**
  - `?room=<CODE>` → sets `view = "player"`, normalizes code via `shared/protocol.ts` (`normalizeRoomCode`).
  - `?host=1` → sets `view = "host"`.
  - Neither → sets `view = "landing"`.
  - `?forceRelay=1` → initializes session-only `forceRelay = true` (default `false` → direct WebRTC with automatic TURN fallback).
- **Top Header Bar (always visible, `.no-print`)**
  - **Brand button (`LIVE Quiz Platform`)** → `goLanding()` → sets `view = "landing"`, clears `roomCode`, strips `?host` & `?room` via `window.history.replaceState`.
  - **Top-right `Host a Quiz` button** (shown when `view !== "host"`) → `goHost()` → sets `view = "host"`, sets `?host=1`, triggers IndexedDB load (`banks`, `profiles`, `modeSettings`) and seeds defaults if empty (`createDefaultScoringProfile`, `createPresetModeSettings` → `Classic 30s` + `Classic 60s`).
    - *Duplicate entry point of:* Landing card **`Open Host Studio`** button.
  - **Top-right `Join with Code` button** (shown when `view !== "player"`) → `goPlayer("")` → sets `view = "player"`, clears `?room`, opens `PlayerStage` join form with empty code.
    - *Duplicate entry point of:* Landing card **`Room Code` form + `Join Room` button** (which passes the entered code into `goPlayer(landingCodeInput)`).
- **Landing View (`view === "landing"`)**
  - **Card 1: Join a Room** (`#landing-room-code` + `Join Room` submit button)
    - Provides a six-character code hint and native validation for the room-code alphabet (excluding `I`, `L`, `O`, `0`, and `1`); normalizes valid input → `goPlayer(code)` → switches to `PlayerStage` with `initialRoomCode` prefilled and `?room=<CODE>` in URL.
  - **Card 2: Host a Quiz** (`Open Host Studio` button)
    - Calls `goHost()` → switches to Host Studio (`view = "host"`), sets `?host=1`, loads IndexedDB.
- **Footer (always visible, `.no-print`)**
  - **`Privacy Notice` button** → opens modal (`role="dialog"`, `aria-label="Privacy Notice"`) explaining no accounts, ephemeral RAM signaling, host IndexedDB storage, and WebRTC/TURN behavior. **Close** button dismisses modal.
  - **`Network ▾` popover button** (`aria-expanded`) → toggles floating menu containing:
    - **`Force TURN relay` checkbox** → updates React `forceRelay` state passed to BOTH `HostStage` and `PlayerStage` (`iceTransportPolicy: "relay"` vs `"all"`). Session-only (resets on reload).
    - *Files:* `client/src/App.tsx`, `client/src/network/signalingClient.ts` (`buildRtcConfiguration`), `client/src/network/hostPeerManager.ts`, `client/src/network/playerPeerClient.ts`.
  - **Version label (`v{VITE_APP_VERSION}`)** → subtle read-only release version injected from root `package.json` by `client/vite.config.ts` (currently `v1.0.0`).

---

## 3. Host Studio Top-Level Navigation (`view === "host"`)
**Primary controller:** `client/src/App.tsx`

On entering `view === "host"`, `App.tsx` runs `useEffect` against `client/src/storage/quizDb.ts`:
- Loads `banks`, `profiles`, `modeSettings` from IndexedDB (`QUIZ_DB_VERSION = 2`).
- If `profiles` is empty → saves `createDefaultScoringProfile()` (`shared/scoring.ts`).
- If `modeSettings` is empty → saves `createPresetModeSettings()` (`Classic 30s`, `Classic 60s` from `shared/modes/registry.ts`).

Top-level Host Studio tabs (`role="tablist"`):
- **`Live Stage`** → renders `client/src/ui/host/HostStage.tsx`
- **`Question Editor (N)`** → renders secondary tab bar:
  - **`Questions (N)`** → `client/src/ui/host/QuestionEditor.tsx`
  - **`Scoring`** → `client/src/ui/host/ScoringEditor.tsx`
  - **`Mode & Time`** → `client/src/ui/host/ModeEditor.tsx`
- **`History`** → renders `client/src/ui/host/HistoryView.tsx`

---

## 4. Host Studio — Question Editor Branches

### 4A. Questions Sub-tab (`client/src/ui/host/QuestionEditor.tsx`)
Controls question banks **without** storing points, multipliers, or timers (enforced by `shared/scoring.ts`).

- **Saved Sheets dropdown** (`#bank-select`)
  - Shows live `{title} (unsaved)` option when `draftSourceId === null` (`syncedPropBankId` kept separate so React re-renders never clobber unsaved drafts).
  - Switching while dirty/unsaved triggers the **guard modal**:
    - Unsaved valid/invalid → `Save & Switch` / `Discard & Switch` / `Cancel`
    - Saved dirty → `Update & Switch` / `Revert & Switch` / `Cancel`
- **`+ New Sheet` button**
  - Empty default unsaved → no-op.
  - Valid unsaved → auto-saves to IndexedDB, resets to fresh sheet, shows `"Previous sheet saved."`.
  - Invalid unsaved → keeps errors visible, opens modal with `Discard & Start New` / `Keep Editing`.
  - Clean saved → silently resets to fresh temporary sheet.
  - Dirty saved → opens modal: `Update & Start New` / `Revert & Start New` / `Cancel`.
- **`Import CSV` button** → opens CSV Import modal (`shared/csvBank.ts`)
  - Upload/paste CSV → parses & validates (max 2 MB / bounded questions) → buttons: commit as new sheet / append or replace (`handleCommitCsvImport(false|true)`) / **Close**.
- **`Export CSV` / `Export JSON` buttons** → downloads formula-safe CSV (`shared/csvBank.ts`) or raw JSON bank.
- **Question List Editing**
  - **Add Question** (`MULTIPLE_CHOICE`, `IMAGE_BASED`, `TRUE_FALSE`, `FILL_IN_THE_BLANK`, `ORDERING`, `NUMERIC`)
  - **Edit prompt / options / accepted answers / ordering items / numeric tolerance / explanation**
  - **Image attachment:** HTTPS URL (`isValidHttpsUrl`) OR file upload → `processImageUpload()` in `client/src/storage/quizDb.ts` (magic-byte JPEG/PNG/WebP check, SVG rejected, resized ≤ 1280px & ≤ 200 KB, saved to IndexedDB `assets` store).
  - **Reorder / remove options & questions**
- **`Delete Sheet` button** (hidden when `draftSourceId === null`) → deletes from IndexedDB `banks` store.
- **`Save Sheet` button** → validates via `validateQuestionBank()` (`shared/scoring.ts`) → writes to IndexedDB `banks` store → calls `onBanksChanged()` in `App.tsx` (updates `Question Editor (N)` tab badge & `HostStage` sheet dropdown).

### 4B. Scoring Sub-tab (`client/src/ui/host/ScoringEditor.tsx`)
Controls reusable scoring rules **separately** from question sheets and per-sheet overrides (`bankScoringOverrides` store in IndexedDB v2).

- **Saved Profiles dropdown** (`aria-label="Saved Profiles"`, grouped into `<optgroup label="Global Presets">` and `<optgroup label="For This Sheet">`)
  - Profiles scoped to *other* sheets (`scopedBankId !== activeBank.id`) are hidden (`partitionPresetsByScope` in `shared/scoring.ts`).
  - Shows live `{name} (unsaved)` option when `draftSourceId === null`.
  - Switching while dirty/unsaved triggers the **guard modal** (Save/Update, Discard/Revert, Cancel).
- **`+ New Profile` button** (placed next to Saved Profiles dropdown)
  - Uses same draft guard as `QuestionEditor` (`syncedPropId` vs `draftSourceId === null`).
- **Quick Presets** (`SCORING_PRESETS` from `shared/scoring.ts`): `Standard`, `Accuracy Only`, `Speed Rush` → updates base/multiplier/weights/FFF.
- **Scoring Controls**
  - **Base Points**, **Speed Bonus Share slider (`0–100%`)** with live Instant / Halfway / Last Second preview (`computeScorePoints`).
  - **Question Multiplier Mode:** `LINEAR`, `INCREASING_LIMIT` (`endMultiplier`), `INCREASING_STEP` (`multiplierStep`), with badge when per-question multiplier overrides are active.
  - **Fastest Finger First Mode (`computeFffBonus`):**
    - `TOP_3` (ranks 1–3 fixed tuple)
    - `TOP_N_DECAY` (`round(max * (N - r + 1) / N)`)
    - `AUTO` (linear decay across correct players only; slowest correct gets `0`)
  - **Per-Question Overrides table** (for `activeBank`) → stored in IndexedDB `bankScoringOverrides` keyed by `bankId`, **never** embedded in global `ScoringProfile.overrides`.
- **`Save Scoring Profile` button**
  - **If per-question overrides exist for `activeBank`:** opens inline dialog `role="dialog" aria-label="Scoring profile scope options"`:
    - `Save for This Sheet Only` → saves profile with `scopedBankId = activeBank.id` (`overrides: {}`) + saves `bankScoringOverrides`.
    - `Save for This Sheet + Global Copy (stripped)` → saves scoped profile + overrides, AND saves a global copy (checking `findDuplicateGlobalScoringProfile` first to avoid duplicates).
    - `Cancel`.
  - **If no per-question overrides:** checks `findDuplicateGlobalScoringProfile()`; if a matching global profile exists, opens duplicate warning (`Use "<name>"` / `Save Anyway` / `Cancel`). Otherwise saves as global profile.

### 4C. Mode & Time Sub-tab (`client/src/ui/host/ModeEditor.tsx`)
Controls quiz mode, timers, intro/grace windows, auto-advance, and per-question time limits.

- **Saved Presets dropdown** (`#mode-preset-select`, grouped into `<optgroup label="Global Presets">` and `<optgroup label="For This Sheet">`)
  - Hides presets scoped to other sheets (`partitionPresetsByScope`).
  - Shows live `{name} (unsaved)` option when `draftSourceId === null`.
  - Switching while dirty/unsaved triggers the **guard modal** (`Update Existing` / `Revert Changes` / `Cancel`, or `Discard & Continue` / `Keep Editing` for invalid unsaved).
- **`+ New Mode Preset` button** (next to Saved Presets dropdown)
  - Empty default unsaved → no-op; valid unsaved → auto-save + reset; invalid unsaved → block + Discard modal; dirty saved → Update/Revert/Cancel modal; clean saved → reset.
- **Quick Presets chips** (`CLASSIC_MODE_PRESETS` from `shared/modes/classic.ts`): `Classic 30s`, `Classic 60s`
  - Updates `timeLimitSec` **only** (preserves `introMs`, `lateGraceMs`, `allowEarlyEnd`, `autoAdvance`, `autoAdvanceDelaySec`).
- **Mode & Timing Controls**
  - Preset Name, Quiz Mode (`classic` | `race` — determines which mode's preset group this belongs to on **Live Stage**).
  - **Classic:** Default Time Limit (`5–300s`), Question Intro (`0–30000ms`), Late Grace (`0–10000ms`), `allowEarlyEnd`, `autoAdvance` + delay (`3–30s`), Per-Question Time Overrides table.
  - **Race to Finish:** Quick chips (`Race 3 min`, `Race 5 min`), Total Quiz Time (`10–3600s`), Late Grace (`0–10000ms`). Classic-only fields are hidden.
  - Checkbox: **End round early once all connected eligible players answer** (`allowEarlyEnd`).
  - Checkbox: **Auto-advance after reveal and leaderboard** (`autoAdvance`, default `false`) → reveals **Auto-advance delay (`3–30 sec`, default `7`)**.
  - **Per-Question Time Overrides table** (for `activeBank`).
- **`Save Mode Settings` button**
  - **If per-question time overrides exist:** opens inline dialog `role="dialog" aria-label="Mode preset scope options"`:
    - `Save for This Sheet Only` (`scopedBankId = activeBank.id`)
    - `Save for This Sheet + Global Copy (stripped)` (checks `findDuplicateGlobalModeSettings` first)
    - `Cancel`.
  - **If no per-question overrides:** checks `findDuplicateGlobalModeSettings()`; if match found, warns with `Use "<name>"` / `Save Anyway` / `Cancel`. Otherwise saves as global preset.

---

## 5. Host Live Stage & Game State Machine (`client/src/ui/host/HostStage.tsx`)
**Core engines:** `client/src/engine/hostGameEngine.ts`, `client/src/network/hostPeerManager.ts`, `client/src/network/signalingClient.ts`, `signaling-server/server.ts`, `signaling-server/roomStore.ts`, `signaling-server/iceConfig.ts`

### Launch Screen (`!engineState`)
- **Resume Interrupted Session banner** (shown if `db.getLatestSnapshot()` finds non-`PODIUM` snapshot):
  - `Discard` → deletes snapshot (`db.deleteSnapshot`).
  - `Resume Room <code>` → restores `HostGameEngine.restoreFromSnapshot()`, reconnects signaling, sends `RECLAIM_ROOM` (or `CREATE_ROOM` with `preferredRoomCode` if server restarted).
- **First-quiz onboarding** (when no question sheets exist):
  - Replaces the launch selectors with a three-step guide: add questions, choose how to play, then open and share the room.
  - **`Create question sheet`** → opens Question Editor via `onOpenEditor`; if no editor callback is available, shows guidance to open it directly.
- **Dropdowns (2×2 grid):**
  - Shown once at least one question sheet exists:
  - `Question Sheet` (`#launch-bank`)
  - `Quiz Mode` (`#launch-game-mode`) — populated from `listQuizModes()`; filters `Mode Settings` to presets matching the selected `modeId` (no blind `modeId` override)
  - `Scoring Profile` (`#launch-scoring`) — filtered/grouped via `partitionPresetsByScope(profiles, activeBankId)`
  - `Mode Settings` (`#launch-mode`) — filtered by selected `Quiz Mode` (`modeId`) and grouped via `partitionPresetsByScope(..., activeBankId)`
- **`Create Room & Open Lobby` button**
  - Merges `bankScoringOverrides` for the selected sheet into an **ephemeral session profile copy** (reusable presets stay untouched).
  - Opens WebSocket to signaling server (cold-start banner if Render free instance is waking up), sends `CREATE_ROOM`, fetches ICE/TURN from `/api/ice-servers`, creates `HostPeerManager` (`forceRelay` from footer Network menu) & `HostGameEngine`.
- **Subtle `View History →` link** (shown when past reports exist) → calls `onOpenHistory()` → switches to `History` tab.

### Live Phases (`engineState.phase`)
- **Play Format (`Solo` | `Teams`):** orthogonal session-level modifier alongside `Quiz Mode`, with `Max Team Size (2–20)` and `Allow solo players`. Works with both **Classic** and **Race to Finish**.
- **`LOBBY`**
  - Displays Room Code, QR canvas (`qrcode`), **Copy Invite Link** (`?room=<CODE>`), connected player pills, ad banner slot (`adManager.ts`).
  - **`Start Quiz (N Questions)`** → `engine.startGame()` → enters `QUESTION_INTRO`.
- **Live Room Image Guard:** `findLocalImageQuestions()` flags local uploaded assets. Race mode always blocks launch until replaced with HTTPS URLs; Classic mode shows a warning and an optional **Expecting 200+ players (require HTTPS image URLs)** toggle that blocks launch when checked.
- **`RACE_ACTIVE`** (Race to Finish)
  - Host sees global countdown timer, `Finished X / Y`, **End Race** button, and live rankings/progress table (top 25 by default with **Show all** toggle) sorted by finish status → progress → finish time.
  - Players advance through all 6 question types at their own pace (no mid-race reveals) and see a **Finished!** waiting screen until everyone finishes or the global timer expires.
  - Launch screen blocks Race rooms when any question uses a local uploaded image (`findRaceLocalImageQuestions()`).
- **`QUESTION_INTRO`**
  - Broadcasts `QUESTION_INTRO_MSG` and preloads/chunks local image assets (`16 KB` chunks).
  - Auto-advances to `QUESTION_ACTIVE` once `introMs` elapses **and** either 90% of connected players sent `ASSET_READY` or 15s wait cap expires.
- **`QUESTION_ACTIVE`**
  - Broadcasts `QUESTION_START` (`publicQuestion` stripped of answers/explanation via `toPublicQuestion`).
  - Accepts `SUBMIT_ANSWER` → validates payload & deadline → persists to IndexedDB `answers` store **before** sending `ANSWER_ACK`.
  - Ends on: countdown expiry (+ `lateGraceMs`), `mode.shouldEndRound()` (all eligible connected answered & `allowEarlyEnd`), or host clicking **`End Question`** (`endQuestionEarly()`).
- **`QUESTION_REVEAL`**
  - Grades via `classicMode.scoreRound()` (`shared/modes/classic.ts`, `shared/scoring.ts`), broadcasts `QUESTION_END`.
  - If `engineState.autoAdvance === true`: wall-clock countdown (`Leaderboard in Xs…`) with **`Pause` / `Resume`** button (pauses **only** on button click, not tab switch).
  - **`Show Leaderboard`** button (or countdown reaching `0`) → `adManager.showInterstitial()` + `engine.showLeaderboard()`.
- **`LEADERBOARD`**
  - Broadcasts `LEADERBOARD_SYNC`, preloads next question's image asset.
  - If `engineState.autoAdvance === true`: wall-clock countdown (`Next question in Xs…` / `Final podium in Xs…`) with **`Pause` / `Resume`**.
  - **`Next Question`** / **`Show Final Podium`** button (or countdown reaching `0`) → `engine.nextQuestion()`.
- **`PODIUM`**
  - Builds & saves `SessionReport` (`shared/report.ts`) into IndexedDB `reports` store; broadcasts `GAME_OVER` + `REPORT_CHUNK`s (player-scoped by default).
  - **`Detailed Report`** → opens `ReportView.tsx`.
  - **`Play Again`** → `engine.playAgain()` → new `sessionId`, resets scores/answers, keeps connected players, returns to `LOBBY`.
  - **`Share full report with all players` checkbox** → toggles full vs. player-scoped report broadcast.

### History Tab (`client/src/ui/host/HistoryView.tsx`)
- Lists all saved `SessionReport`s from IndexedDB `reports` store.
- **`Download All (JSON)`** → downloads full JSON array.
- **`Download All (CSV)`** → calls `exportAllSessionReportsToCsv()` (`shared/report.ts`, formula-injection safe via `escapeCsvCell`).
- **`View Report`** → opens `ReportView.tsx` (with `Back` returning to list).

---

## 6. Player Flow (`view === "player"`)
**Primary controller:** `client/src/ui/player/PlayerStage.tsx`
**Core modules:** `client/src/engine/playerStateStore.ts`, `client/src/network/playerPeerClient.ts`, `client/src/network/signalingClient.ts`

- **Join Form (`!joinedRoomCode || !state`)**
  - Checks `RTCPeerConnection` support.
  - Inputs: `Room code` (prefilled from `?room=` or Landing card; six-character native validation and helper text), `Nickname` (1–20 chars, NFC-normalized via `sanitizeNickname`, with helper text).
  - `Back` button → `onExitToLanding()`.
  - `Join Game` submit → loads/saves identity per room in `localStorage` (`quiz-platform-identity:<CODE>`), opens WebSocket signaling, connects WebRTC DataChannel (`forceRelay` from footer Network menu), sends `PING`/`PONG` clock sync every 5s.
  - Maps signaling errors (`ROOM_NOT_FOUND`, `ROOM_EXPIRED`, `ROOM_FULL`, `NICKNAME_TAKEN`, `RATE_LIMITED`, `INVALID_TOKEN`) to user-friendly banners.
- **Live Player Phases**
  - `LOBBY` → waiting banner + ad banner slot.
  - `QUESTION_INTRO` → dismisses active interstitial, displays prompt while assembling `ASSET_CHUNK`s, sends `ASSET_READY`.
  - `QUESTION_ACTIVE` → renders input matching `publicQuestion.type`:
    - `MULTIPLE_CHOICE` / `IMAGE_BASED` → colored option tiles (locks on click + `SUBMIT_ANSWER`).
    - `TRUE_FALSE` → True/False tiles.
    - `FILL_IN_THE_BLANK` → text form + submit.
    - `ORDERING` → up/down reorder buttons + **`Lock Order`**.
    - `NUMERIC` → number input + **`Submit Number`**.
  - `QUESTION_REVEAL` → shows Correct/Wrong/Time's up, earned points, speed rank & FFF bonus, explanation, total score.
  - `LEADERBOARD` → shows player's rank/score banner + top standings table.
  - `PODIUM` → top-3 podium, final rank/score banner, **`Detailed Report`** button (opens `ReportView.tsx` with `viewerRole="player"`).

### Shared Report View (`client/src/ui/shared/ReportView.tsx`)
Used by Host (`HostStage` PODIUM, `HistoryView`) and Player (`PlayerStage` PODIUM):
- `Filter by Nickname` input & `Contestant` dropdown
- `Export CSV` → `exportSessionReportToCsv()` (`shared/report.ts`)
- `Print Report` → `window.print()` (hides `.no-print` chrome)
- `Back` → calls `onClose()`

---

## 7. Reverse File → Flow Impact Map (Change This File → Affects...)

| Source File | Controls / Affects |
| --- | --- |
| `client/src/App.tsx` | Initial URL routing (`?room=`, `?host=1`, `?forceRelay=1`), top header (`Brand`, `Host a Quiz`, `Join with Code`), Landing cards (`Join Room`, `Open Host Studio`), Host Studio tabs (`Live Stage`, `Question Editor`, `History`), Editor sub-tabs (`Questions`, `Scoring`, `Mode & Time`), footer (`Privacy Notice`, `Network ▾` / `Force TURN relay`), startup IndexedDB seeding. |
| `client/src/ui/host/QuestionEditor.tsx` | Questions sub-tab: Saved Sheets dropdown, `(unsaved)` option, `+ New Sheet`, dirty/unsaved guard modals, CSV import modal, CSV/JSON export, 6 question-type editors, image upload/URL, Save/Delete Sheet. |
| `client/src/ui/host/ScoringEditor.tsx` | Scoring sub-tab: grouped Saved Profiles dropdown, `+ New Profile`, guard modals, Quick Presets, Speed Bonus Share slider + preview, Multiplier modes, 3 FFF modes, per-question overrides (`bankScoringOverrides`), scoped-save & duplicate-global prompt dialogs. |
| `client/src/ui/host/ModeEditor.tsx` | Mode & Time sub-tab: grouped Saved Presets dropdown, `+ New Mode Preset`, guard modals, `Classic 30s`/`60s` quick chips, timer/intro/grace inputs, `allowEarlyEnd`, `autoAdvance` + delay (`3–30s`), per-question time overrides, scoped-save & duplicate-global prompt dialogs. |
| `client/src/ui/host/HostStage.tsx` | Live Stage launch screen (resume snapshot banner, 2×2 sheet/quiz-mode/profile/mode-settings dropdowns, `Create Room & Open Lobby`, `View History →` link), `LOBBY` (QR, invite link, `Start Quiz`), `QUESTION_INTRO`, `QUESTION_ACTIVE` (`End Question`), `QUESTION_REVEAL` & `LEADERBOARD` (auto-advance wall-clock countdown, `Pause`/`Resume`, manual advance), `PODIUM` (`Detailed Report`, `Play Again`, `Share full report`). |
| `client/src/ui/host/HistoryView.tsx` | History tab: past session table, `Download All (JSON)`, `Download All (CSV)`, `View Report`. |
| `client/src/ui/player/PlayerStage.tsx` | Player join form (`Room Code`, `Nickname`, `Back`, `Join Game`), `localStorage` identity, error banners, all 6 question input widgets, Reveal/Leaderboard/Podium views, `Detailed Report`. |
| `client/src/ui/shared/ReportView.tsx` | Shared report modal/view used by **HostStage**, **HistoryView**, and **PlayerStage**: optional Team Standings & `Team` column, search/filter, CSV export, Print Report, Back. |
| `client/src/engine/hostGameEngine.ts` | Host state machine: Classic (`LOBBY → INTRO → ACTIVE → REVEAL → LEADERBOARD → PODIUM`) and Race (`LOBBY → RACE_ACTIVE → PODIUM`, self-paced next question in `ANSWER_ACK`, global timer, `endRaceEarly`), `ANSWER_ACK` after DB write, asset chunking & 90%/15s wait (Classic only), snapshot save/restore, `autoAdvance`/`autoAdvanceDelaySec` state view, `playAgain`, report chunk broadcast. |
| `client/src/engine/playerStateStore.ts` | Player UI state mirror (Classic + self-paced `RACE_ACTIVE` / `raceFinished`), answer-lock preservation across reconnects, asset & report chunk assembly, remaining-time calculation with clock offset. |
| `client/src/network/signalingClient.ts` | WebSocket signaling lifecycle, exponential backoff, permanent close codes, `/api/ice-servers` fetch, `buildRtcConfiguration(iceServers, forceRelay)`. |
| `client/src/network/hostPeerManager.ts` | Host WebRTC peer mesh (`MAX_PENDING_SETUPS = 10`, batched broadcasts, backpressure, `forceRelay` ICE policy). |
| `client/src/network/playerPeerClient.ts` | Player WebRTC connection, ICE candidate queue, 5s `PING`/`PONG` clock sync, auto-rejoin, `forceRelay` ICE policy. |
| `client/src/storage/quizDb.ts` | IndexedDB v2 schema (`banks`, `scoringProfiles`, `modeSettings`, `bankScoringOverrides`, `assets`, `snapshots`, `answers`, `reports`), image magic-byte validation/resizing. |
| `client/src/ads/adManager.ts` | Ad banner & interstitial cooldown/fail-open hooks in `HostStage` and `PlayerStage`. |
| `shared/types.ts` | All shared TypeScript interfaces (`Question`, `PublicQuestion`, `ScoringProfile`, `ModeSettings`, `ClassicModeOptions`, `scopedBankId`, `SessionReport`, snapshots). |
| `shared/scoring.ts` | Question/bank/profile validation, `SCORING_PRESETS`, `computeScorePoints`, `computeFffBonus`, `gradeRoundAnswers`, `rankLeaderboard`, `toPublicQuestion`, `findDuplicateGlobalScoringProfile`, `partitionPresetsByScope`. |
| `shared/modes/classic.ts` | `CLASSIC_MODE_PRESETS`, `AUTO_ADVANCE_*` constants, `classicMode` validation, `canAnswer`, `shouldEndRound`, `scoreRound`, `afterRound`. |
| `shared/modes/race.ts` | `RACE_MODE_PRESETS`, `raceMode` plugin, `findRaceLocalImageQuestions()`, `scoreRaceSession()` (end-of-quiz accuracy-scaled finish-time speed bonus, no live FFF). |
| `shared/modes/registry.ts` | `getQuizMode`, `listQuizModes`, `createDefaultModeSettings`, `createDefaultRaceModeSettings`, `createPresetModeSettings`, `validateModeSettings` (10–3600s for `race`), `findDuplicateGlobalModeSettings`. |
| `shared/protocol.ts` | Room code validation/normalization, `MAX_PLAYERS`, `MAX_MESSAGE_BYTES`, `sanitizeNickname`, `isValidHttpsUrl`, signaling & DataChannel JSON validators. |
| `shared/report.ts` | `buildSessionReport`, `buildPlayerScopedReport`, `exportSessionReportToCsv`, `exportAllSessionReportsToCsv`, `escapeCsvCell`. |
| `shared/csvBank.ts` | CSV question-bank parser, validator, import builder, formula-safe exporter, template. |
| `shared/timerSync.ts` | `computeQuestionEndsAtMs`, `clampElapsedMs`, `computeRemainingMs`, `estimateClockOffsetMs`. |
| `signaling-server/server.ts` | HTTP (`/health`, `/api/ice-servers`) & WS (`/ws`) relay, CORS/Origin checks, rate limits, heartbeat, identity enforcement. |
| `signaling-server/roomStore.ts` | In-memory rooms, 500-player cap, token auth, unique nicknames, 5-minute host disconnect grace, reclaim & expiry. |
| `signaling-server/iceConfig.ts` | Metered TURN credential fetch (5m cache, 5s timeout, STUN fallback, secret redaction). |
