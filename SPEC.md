# Build Instructions: Host-Authoritative WebRTC Quiz Platform

You are the coding agent. Build the complete application described here: a quiz game run by the host's browser, with up to 250 players connected directly to it. Every statement in this document is a binding requirement. Work through all the steps in section 12 on your own, without waiting for approval between them.

## 1. How you must work

### 1.1 Work loop

For each step, in table order:

1. Read `PROGRESS.md` and the existing exports you will use.
2. Write only what the step requires, plus its tests.
3. Run the type check and all tests. Fix every failure.
4. Record the step, files, exports and test results in `PROGRESS.md`.
5. Commit if version control is available, then start the next step.

If your session is interrupted, resume from the first step not recorded as passed.

### 1.2 When to stop and ask

Continue without asking unless one of these applies:

- You need a secret, account, paid service or permission that you do not have.
- Two requirements conflict and no reasonable reading satisfies both.
- A requirement cannot be met on the platform.
- An action would delete work you did not create, spend money or publish anything.
- A step still fails after three materially different fixes.

Ask one precise question with your recommended answer, and continue any unaffected work. For smaller gaps, choose the simplest safe option and record it in `DECISIONS.md`.

### 1.3 Defaults for external services

- Use Metered Open Relay for TURN, as set out in section 2.4. Without its credentials, fall back to public STUN, log a warning and ask for them before real-network testing.
- No ad provider is chosen. Build the adapter with a provider that shows nothing.
- Run locally. Do not deploy. Note in `README.md` that production needs HTTPS and secure WebSockets.

### 1.4 Product rules

- **No streaks:** add no streak fields, bonuses or labels.
- **No hints:** add no hint messages, settings, buttons, rewarded ads or stubs.
- **Separation:** never put points, time limits or mode rules in the question sheet.

### 1.5 Code rules

- Use TypeScript with `strict` and `noUncheckedIndexedAccess`. Never use `any`.
- Validate all untrusted input with runtime guards: imports, sockets, DataChannels, IndexedDB and HTTP.
- Leave no `TODO` throws and swallow no errors silently.
- Reuse existing logic. Timer maths belongs in `timerSync.ts`, grading and ranking in `scoring.ts`, message handling and room codes in `protocol.ts`, and database access in `quizDb.ts`.
- Never weaken or delete a test to make it pass, and never report a check you did not run.

## 2. Architecture

- **Host browser:** owns the state machine, deadlines, answers, grading, leaderboard, report and IndexedDB storage.
- **Player browsers:** thin clients that join, show the synchronised timer, submit answers and show results.
- **Star topology:** one `RTCPeerConnection` and one ordered DataChannel `quiz-v1` per player, to the host only.
- **Signaling server (Node.js, `ws`, HTTP):** issues room codes, relays connection setup, keeps a room for 5 minutes after the host drops, and serves `GET /api/ice-servers` (STUN and optional TURN). It stores no questions, answers or scores.

### 2.1 Capacity

`MAX_PLAYERS = 250`, defined once in `protocol.ts`. Build for this number and test it in Step 5.5.

- The host accepts at most 10 new connection setups at a time and queues the rest.
- Broadcasts and large transfers are sent in batches and respect `bufferedAmount`.
- Leaderboard messages carry the top 10 plus the receiving player's own entry.
- Answers are written to IndexedDB as individual records, not by rewriting the whole snapshot.
- Tell the host in the UI to use a computer on a stable connection and keep the tab visible.

### 2.2 Connection flow

1. The host picks a question sheet, scoring profile and mode, then sends `CREATE_ROOM`.
2. A player sends `JOIN_ROOM` with a player ID, secret resume token and nickname.
3. The server checks the room, limit and nickname, then sends `PEER_JOINED` to the host.
4. The host verifies the token, creates the peer connection and sends `SDP_OFFER`. **The host always makes the offer.**
5. The player answers. Both sides queue ICE candidates until the remote description is set.
6. When the channel opens, the player sends `PLAYER_HELLO` and the host replies `WELCOME_SYNC`.

### 2.3 Identity and security

- `hostToken` and `resumeToken` are random values of at least 128 bits and are never broadcast to other players.
- The server rejects a known player ID with a different token. The host also stores and checks tokens.
- The server and host take a sender's identity from its socket or channel, not from message fields.
- The server rate-limits join attempts.
- A nickname is 1 to 20 characters and unique in the room.

### 2.4 TURN: Metered Open Relay

- Read `METERED_APP_NAME` and `METERED_TURN_API_KEY` from server environment variables. List them, empty, in `.env.example`.
- The signaling server fetches `https://<METERED_APP_NAME>.metered.live/api/v1/turn/credentials?apiKey=<METERED_TURN_API_KEY>` and returns the resulting ICE server list from `GET /api/ice-servers`.
- Never put the API key in client code, logs, error messages or version control. Do not use old hard-coded public Open Relay usernames or passwords.
- Cache the response for up to 5 minutes, rate-limit the endpoint, and fall back to public STUN if the request fails or times out after 5 s.
- The host and players fetch this list before creating a peer connection, and fetch it again before reconnecting.
- Let WebRTC use a direct route when it can. Provide a development switch that forces `iceTransportPolicy: "relay"` to test TURN.
- The free plan includes 20 GB of relay traffic a month. Note this in `README.md`, and recommend `https` image URLs for large games to save quota.
- Use the project's own signaling server, not Metered's signaling SDK.

## 3. Directory tree

```text
shared/
  types.ts  timerSync.ts  protocol.ts  scoring.ts  report.ts
  modes/  types.ts  classic.ts  registry.ts
signaling-server/
  roomStore.ts  iceConfig.ts  server.ts
client/
  index.html
  src/
    main.tsx  App.tsx
    storage/  quizDb.ts
    network/  signalingClient.ts  hostPeerManager.ts  playerPeerClient.ts
    engine/   hostGameEngine.ts  playerStateStore.ts
    ads/      adManager.ts
    ui/host/  QuestionEditor.tsx  ScoringEditor.tsx  ModeEditor.tsx  HostStage.tsx
    ui/player/  PlayerStage.tsx
    ui/shared/  ReportView.tsx
tests/
package.json  tsconfig.json  vite.config.ts
```

## 4. Data model

A game combines three saved objects, frozen when it starts, and produces a report. Changing points or mode never edits the question sheet.

| Object | Holds | Editor |
| --- | --- | --- |
| `QuestionBank` | Questions, answers, explanations, images | Questions |
| `ScoringProfile` | Base points, weights, multipliers, fastest-finger bonuses | Points |
| `ModeSettings` | Mode ID, time limits, intro length, grace period, mode rules | Mode |
| `SessionReport` | Every contestant's answers and scores | Results |

### 4.1 Question sheet

Every question has `id`, `type`, `prompt`, and optional `image` (`{ url }` or `{ assetId }`), `imageAlt` and `explanation`.

| Type | Question fields | Secret answer | Player payload | Correct when |
| --- | --- | --- | --- | --- |
| `MULTIPLE_CHOICE` | 2 to 6 `options` `{id, text}` | `correctOptionId` | `optionId` | IDs match |
| `IMAGE_BASED` | Image required, 2 to 6 `options` | `correctOptionId` | `optionId` | IDs match |
| `FILL_IN_THE_BLANK` | `caseSensitive`, `trimWhitespace`, `collapseInternalWhitespace`, `placeholder` | 1 or more `acceptedAnswers` | `text` (up to 200 characters) | Normalised text matches one |
| `TRUE_FALSE` | `trueLabel`, `falseLabel` | `correctValue` | `value` | Values match |
| `ORDERING` | 2 to 6 `items` `{id, label}` | `correctOrderIds` | `orderedIds` | Same order, no duplicates or gaps |
| `NUMERIC` | `unit` | `targetValue`, `tolerance` (default 0) | finite `value` | `abs(value - target) <= tolerance + 1e-9` |

Each payload also carries `kind`, equal to the question type.

**Text normalisation:** apply Unicode NFC, then trim (default on), collapse whitespace (default on) and lower-case unless `caseSensitive`. Empty text is never correct, and blank accepted answers are invalid.

**Public projection:** `toPublicQuestion` removes all secret answer fields, `tolerance` and `explanation`. The host shuffles ordering items randomly, never into the correct order, and saves that order. Import assigns new random option and item IDs and updates the answers to match.

**Images:** `https` URL or upload. Uploads are resized to at most 1280 px and 200 KB, stored in IndexedDB and sent in 16 KB chunks.

### 4.2 Scoring profile

| Field | Default | Allowed |
| --- | --- | --- |
| `basePoints` | 1000 | 100 to 10000 |
| `multiplier` | 1 | 0.5 to 10 |
| `baseWeight` | 0.5 | 0 or more |
| `timeWeight` | 0.5 | 0 or more; the two weights sum above 0 |
| `fffBonusPoints` | 250, 150, 100 | 0 or more |

`overrides[questionId]` may replace `basePoints` or `multiplier`. Overrides for deleted questions are ignored.

### 4.3 Mode settings

`modeId` (`classic`), `timeLimitSec` (default 30, range 5 to 300), per-question time overrides, `introMs` (3000), `lateGraceMs` (500) and a mode-specific `options` object.

### 4.4 Player and outcome records

- `PlayerRecord`: ID, nickname, connected flag, join question index, score, correct count, fastest-finger wins, total correct time and `outcomes` for every question.
- `GradedQuestionOutcome`: question ID, status (`ANSWERED`, `UNANSWERED`, `NOT_JOINED`), payload, correct flag, elapsed time, rank, base points, time points, multiplier, bonus, points awarded and `scoreAfter`.
- `HostSessionSnapshot`: session ID, room code, tokens, frozen game objects, asset IDs, ordering shuffles, phase, question index, timestamps, players, answers and graded question IDs.

## 5. Quiz modes

The engine calls modes only through this interface and never branches on a mode ID.

```ts
interface QuizMode<S> {
  id: string;
  label: string;
  defaultSettings: S;
  validateSettings(input: unknown): S | null;
  canAnswer(player: PlayerRecord, state: RoundState): boolean;
  shouldEndRound(state: RoundState, settings: S): boolean;
  scoreRound(input: RoundInput, settings: S, scoring: ScoringProfile): GradedQuestionOutcome[];
  afterRound(players: PlayerRecord[], settings: S): PlayerRecord[];
}
```

Implement only `classic`. A new scoring-only mode needs one module and one registry entry. Team or buzzer modes also need new messages and screens. Neither changes the question sheet.

## 6. Scoring (`classic`)

1. `durationMs` is the question's time limit. The deadline is start plus duration.
2. A submission is late if it arrives after the deadline plus `lateGraceMs`.
3. `elapsedMs` is arrival time minus start, clamped to 0 through `durationMs`.
4. Correct, on-time answers are ranked by elapsed time, then arrival time, then player ID.
5. `ratio = 1 - elapsedMs / durationMs`.
6. `timePoints = round(basePoints * (baseWeight + timeWeight * ratio))`.
7. `points = round(timePoints * multiplier) + bonus for rank`. The bonus is not multiplied.
8. Wrong, late or missing answers score 0.

Every player gets an outcome for every question. Leaderboard order is score (high first), fastest-finger wins, correct count, total correct time (low first), nickname, then player ID.

Arrival time is measured at the host, so slower networks are at a disadvantage. Do not try to compensate for this.

## 7. Timers and recovery

### 7.1 Timer functions (`timerSync.ts`)

- `computeQuestionEndsAtMs(start, limitSec) = start + max(0, limitSec) * 1000`
- `clampElapsedMs(raw, duration)` limits to 0 through duration.
- `computeRemainingMs(endsAt, hostNow)` returns `max(0, endsAt - hostNow)`, or 0 when `endsAt` is null.
- `estimateClockOffsetMs(sent, hostNow, received, previous?, alpha = 0.3)` takes `hostNow - (sent + received) / 2` and smooths it with the previous value.

Players ping on connect and every 5 s. Their countdown is always computed from the host's deadline, so reconnecting never resets it.

### 7.2 Host recovery

1. The server announces `HOST_DISCONNECTED` and holds the room for 5 minutes.
2. The reloaded host loads the snapshot and sends `RECLAIM_ROOM`.
3. If the question is still within deadline plus grace, the host arms only the remaining time.
4. Otherwise it grades the saved answers once and moves to reveal.
5. Players with closed channels resend `JOIN_ROOM`. Open channels are never torn down only because signaling changed.

Answers sent while the host is away are lost; players see that they were not acknowledged and may resend if time remains. Background tabs can delay timers, so the host also checks the deadline on every message and when the tab becomes visible.

If the signaling server restarts, the host recreates the room with the same code, if free, and host token.

## 8. State machine and answers

| From | To | Trigger and effect |
| --- | --- | --- |
| `LOBBY` | `QUESTION_INTRO` | Start, with at least 1 question |
| `QUESTION_INTRO` | `QUESTION_ACTIVE` | Intro ends and images are ready; set timestamps and send the question |
| `QUESTION_ACTIVE` | `QUESTION_REVEAL` | Deadline plus grace, host ends early, or mode ends the round; grade once |
| `QUESTION_REVEAL` | `LEADERBOARD` | Host shows standings |
| `LEADERBOARD` | `QUESTION_INTRO` | Next question exists |
| `LEADERBOARD` | `PODIUM` | No question left; save report |
| `PODIUM` | `LOBBY` | Reset scores, answers, history and graded IDs; new session ID; keep players and old report |

- In `classic`, a round ends early only if at least one eligible player is connected and all connected eligible players have answered.
- Answers are stored by question ID, then player ID.
- Reject closed, late, duplicate or invalid answers with the matching code.
- Save an accepted answer to IndexedDB before acknowledging it.
- A graded-ID set prevents double grading.
- Late joiners may enter at any time with score 0. Earlier questions show `NOT_JOINED`. Someone joining during a question may answer it.
- A disconnected player keeps their record and score.

## 9. Wire protocol

All messages are JSON with a `type`, validated at runtime and at most 32 KB.

### 9.1 Signaling (WebSocket)

| Message | Fields besides `type` |
| --- | --- |
| `CREATE_ROOM` | `hostToken`, `preferredRoomCode?` |
| `ROOM_CREATED` | `roomCode`, `hostToken`, `expiresAtMs` |
| `RECLAIM_ROOM` | `roomCode`, `hostToken` |
| `ROOM_RECLAIMED` | `roomCode`, `activePlayerIds`, `graceExpiresAtMs` |
| `JOIN_ROOM` | `roomCode`, `playerId`, `resumeToken`, `nickname` |
| `JOIN_ACCEPTED` | `roomCode`, `playerId` |
| `PEER_JOINED` (to host only) | `roomCode`, `playerId`, `resumeToken`, `nickname` |
| `HOST_DISCONNECTED` | `roomCode`, `graceExpiresAtMs` |
| `HOST_RECONNECTED` | `roomCode` |
| `SDP_OFFER` | `roomCode`, `targetPlayerId`, `sdp` |
| `SDP_ANSWER` | `roomCode`, `playerId`, `sdp` |
| `ICE_CANDIDATE` | `roomCode`, `senderRole`, `playerId`, `candidate` |
| `ROOM_ERROR` | `code`, `message` |

Error codes: `ROOM_NOT_FOUND`, `ROOM_EXPIRED`, `INVALID_TOKEN`, `ROOM_FULL`, `NICKNAME_TAKEN`, `RATE_LIMITED`, `BAD_REQUEST`. Room codes are 6 characters and exclude `0`, `O`, `1`, `I` and `L`.

### 9.2 DataChannel

| Message | Fields besides `type` |
| --- | --- |
| `PLAYER_HELLO` | `clientSentAtMs` |
| `WELCOME_SYNC` | `hostNowMs`, `sessionId`, `modeId`, `phase`, question index and total, timestamps, public question, `alreadyAnswered`, score, last outcome, reveal, leaderboard |
| `QUESTION_INTRO_MSG` | `hostNowMs`, index, total, prompt, question type, base points, multiplier, time limit, image reference |
| `QUESTION_START` | `hostNowMs`, `modeId`, index, total, start and end times, public question |
| `SUBMIT_ANSWER` | `questionId`, `payload`, `clientSentAtMs` |
| `ANSWER_ACK` | `questionId`, `accepted`, `code` (`ACCEPTED`, `DUPLICATE`, `QUESTION_CLOSED`, `INVALID_PAYLOAD`) |
| `QUESTION_END` | `hostNowMs`, `questionId`, `reveal`, `outcome` |
| `LEADERBOARD_SYNC` | `hostNowMs`, `top`, `self`, `isFinal` |
| `GAME_OVER` | `hostNowMs`, `top`, `self` |
| `ASSET_CHUNK` | `assetId`, `mimeType`, `index`, `total`, `data` (base64) |
| `ASSET_READY` | `assetId` |
| `REPORT_CHUNK` | `sessionId`, `index`, `total`, `data` |
| `PING` / `PONG` | `clientSentAtMs`; `PONG` adds `hostNowMs` |

### 9.3 Image delivery

Send only the next question's image, during the leaderboard (the first one in the lobby). At 200 KB and 250 players this is about 50 MB of host upload per image, or 20 s at 20 Mbps. The intro waits until 90% of connected players are ready, for at most 15 s. Late arrivals keep loading and see the alt text. Prefer `https` URLs for large groups.

## 10. Results and detailed report

The result screen shows the podium and a **Detailed report** button. The report includes every contestant, including those who left.

- **Per contestant:** rank, nickname, total, correct count, unanswered count and average correct-answer time.
- **Per question:** their answer, correct answer, status, time taken, base points, time points, multiplier, bonus, points earned and running total.
- **Per question summary:** percent correct and answer distribution.

`report.ts` builds the report from stored outcomes and never regrades. The host can view, filter, export CSV and print all of it. Each player sees their own rows. A **Share full report** switch, off by default, sends everything to all players. CSV text cells starting with `=`, `+`, `-` or `@` are escaped.

## 11. Advertising

- Only `lobby-banner` and `round-interstitial` exist. There are no rewarded ads.
- Interstitials run only between rounds, at most once every 180 s.
- A missing, blocked, failing or slow (over 4 s to load) ad resolves as not shown.
- An ad never pauses a timer and closes when `QUESTION_INTRO_MSG` arrives.

## 12. Build steps

| Step | File or output | Must do | Verify |
| --- | --- | --- | --- |
| 0.1 | Project setup | Strict TypeScript, Vite, React, Vitest, `ws`, `qrcode` | Build and empty test run pass |
| 1.1 | `types.ts` | All types in section 4, `AnswerPayload`, `IceServerConfig` | `tsc --noEmit` passes |
| 1.2 | `timerSync.ts` | Four timer functions | Expiry, skew, smoothing |
| 1.3 | `protocol.ts` | Messages, validators, bounded serialiser, room codes, `MAX_PLAYERS` | Rejects bad or oversized input |
| 1.4 | `scoring.ts` | Validate sheets and profiles, normalise, grade, project, rank, leaderboard, distribution | All six types and tie-breaks |
| 1.5 | `modes/` | Interface, `classic`, registry | Scoring examples and early end |
| 1.6 | `report.ts` | Build report and CSV | Totals match outcomes; escaping |
| 2.1 | `roomStore.ts` | Rooms, tokens, limit, grace, cleanup | Player 251 rejected; reclaim works |
| 2.2 | `iceConfig.ts` | Metered credentials, STUN fallback, cache, endpoint | Valid JSON; method errors |
| 2.3 | `server.ts` | Routing, heartbeat, rate limit | Full signaling flow |
| 2.4 | `quizDb.ts` | Sheets, profiles, modes, images, snapshot, answers, reports | Survives reload |
| 3.1 | `signalingClient.ts` | Backoff, typed events, permanent close | Reconnects; ignores bad frames |
| 3.2 | `hostPeerManager.ts` | Star connections, queued setup, batched send, backpressure | Many peers; slow peer does not block |
| 3.3 | `playerPeerClient.ts` | Join, ICE queue, ping, rejoin | Clock sync and reconnect |
| 4.1 | `hostGameEngine.ts` | State machine through `QuizMode`, persistence, history, assets | Refresh mid-question keeps deadline |
| 4.2 | `playerStateStore.ts` | Messages, answers, lock, timer, chunk assembly | Reconnect keeps lock and time |
| 4.3 | `adManager.ts` | `initialize`, `renderBanner`, `showInterstitial` | Fails open |
| 5.1a | `QuestionEditor.tsx` | All six types, images, JSON import and export | Invalid sheet cannot save |
| 5.1b | `ScoringEditor.tsx` | Defaults and overrides | Sheet stays unchanged |
| 5.1c | `ModeEditor.tsx` | Mode choice and settings | Sheet stays unchanged |
| 5.2 | `ReportView.tsx` | Report, filter, CSV, print | Every contestant appears |
| 5.3 | `HostStage.tsx` | Selection, lobby, QR, controls, timer, reveal, podium, report | Full game |
| 5.4a | `PlayerStage.tsx` | Join by `?room=`, saved identity, six inputs, results, report | Mobile widths |
| 5.4b | `index.html`, `main.tsx`, `App.tsx` | Host and player routing | Both roles load |
| 5.5 | Load test | 250 simulated players with images | No lost acknowledged answers; record delay, memory and CPU |

## 13. Definition of done

- Every step is recorded as passed, or listed as blocked with the reason.
- The type check, tests and production build pass.
- A full game works end to end: all six question types, host refresh, player reconnect and detailed report.
- `README.md` explains setup, running and configuration.
- If you cannot run the 250-player load test, provide the script and state that capacity is unverified.

Finish with a short report of what was built, what was tested, decisions made and anything blocked. Begin now with Step 0.1.
