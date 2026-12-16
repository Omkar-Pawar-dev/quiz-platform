---
name: Quiz Platform Build
overview: Public internet quiz anyone can host or join via a share link or room code. npm workspace; GitHub Pages SPA; always-on Render signaling; Metered TURN for cellular NAT. Kahoot-like UI. No accounts.
todos:
  - id: bootstrap
    content: Create Projects/quiz-platform, git init, move_agent_to_root, then Step 0.1 as npm workspaces (shared, signaling-server, client), tsconfig.base.json, Vitest, PROGRESS/DECISIONS/README/.env.example
    status: completed
  - id: shared-core
    content: "Steps 1.1–1.6 in shared/: types, timerSync, protocol, scoring, modes/classic, report + tests"
    status: completed
  - id: server-db
    content: Steps 2.1–2.3 in signaling-server/; 2.4 quizDb in client/storage + tests
    status: completed
  - id: network
    content: Steps 3.1–3.3 in client/src/network + tests
    status: completed
  - id: engine-ads
    content: Steps 4.1–4.3 in client engine/ads + tests
    status: completed
  - id: ui
    content: Steps 5.1–5.4 Kahoot-like UI, CSV template + upload modal, landing, join-by-code, invite/QR; browser-verify
    status: in_progress
  - id: csv-import
    content: shared/csvBank.ts template, parse/validate 6 types, QuestionEditor upload window, tests (incl. formula cells)
    status: completed
  - id: public-internet
    content: "Public-ready: Metered TURN, always-on Render, CORS/CSP, OG/privacy, CREATE_ROOM limits, cellular smoke test"
    status: pending
  - id: security-guards
    content: Runtime validators, XSS-safe UI, token compare, CORS/CSP, upload/CSV/DoS tests; no SQL (in-memory + IndexedDB only)
    status: completed
  - id: load-done
    content: Step 5.5 load script/metrics; GitHub Pages + Render config (render.yaml, Actions); deploy when secrets exist; DoD report
    status: in_progress
isProject: false
---

# Quiz Platform (workspaces + GitHub Pages + Render)

The [Master Engineering Specification](c:\Users\omkar\Desktop\Quiz Platform Master Engineering Specification.md) remains binding for work loop, protocol, scoring, state machine, and **steps 0.1–5.5**. This revision **overrides** the spec’s implied single-package tree: use a **modular npm workspace**, not one monolithic app. Game state still never lives on the signaling server.

After approval: create `C:\Users\omkar\Projects\quiz-platform`, `git init`, `move_agent_to_root`, then scaffold. Do not start from the home workspace.

Do not wait for “Generate Step 1.1” once execution starts. Run **0.1 then 1.1 through 5.5** in table order. (That phrase is only if you want to pause the agent between modules.)

## Package layout

```text
quiz-platform/
├── package.json                 # workspaces + root scripts
├── tsconfig.base.json           # strict, noUncheckedIndexedAccess
├── SPEC.md, PROGRESS.md, DECISIONS.md, README.md, .gitignore
├── .env.example                 # server secrets only; never client
├── render.yaml                  # Render Web Service for signaling-server
├── .github/workflows/pages.yml  # build client → GitHub Pages
├── shared/
│   ├── package.json             # name: @quiz-platform/shared
│   ├── tsconfig.json
│   ├── types.ts  timerSync.ts  protocol.ts  scoring.ts  report.ts  csvBank.ts
│   └── modes/  types.ts  classic.ts  registry.ts
├── signaling-server/
│   ├── package.json             # name: @quiz-platform/signaling-server
│   ├── tsconfig.json
│   ├── roomStore.ts  iceConfig.ts  server.ts
│   └── (imports @quiz-platform/shared for protocol/room codes only)
└── client/
    ├── package.json             # name: @quiz-platform/client
    ├── tsconfig.json  vite.config.ts  index.html
    └── src/
        ├── main.tsx  App.tsx
        ├── storage/quizDb.ts
        ├── network/  signalingClient.ts  hostPeerManager.ts  playerPeerClient.ts
        ├── engine/   hostGameEngine.ts  playerStateStore.ts
        ├── ads/      adManager.ts
        └── ui/
            ├── theme.css
            ├── host/  QuestionEditor.tsx  ScoringEditor.tsx  ModeEditor.tsx  HostStage.tsx
            ├── player/  PlayerStage.tsx
            └── shared/  ReportView.tsx
tests live next to each package (shared/ and signaling-server/ Vitest; client Vitest + fake-indexeddb). Load test: tests/load/ at repo root or client/tests/load/.
```

Keep **three editors** from the spec (Questions / Points / Mode), not a single `QuizEditor.tsx`. That is the product rule that points never sit in the question sheet.

**Why this split:** gameplay is host-browser `RTCDataChannel` (`quiz-v1`) in a star. Signaling is only room codes, SDP/ICE relay, 5-minute host-drop grace, and `GET /api/ice-servers`. Putting answers or timers on Node would break the design.

```mermaid
flowchart LR
  subgraph github [GitHub]
    repo[quiz-platformRepo]
    pages[GitHubPagesSPA]
    actions[PagesWorkflow]
  end
  subgraph render [Render]
    signal[SignalingWebService]
  end
  metered[MeteredTURN]
  host[HostBrowser]
  players[PlayerBrowsers]
  repo --> actions
  actions --> pages
  repo --> signal
  pages --> host
  pages --> players
  host -->|WSS| signal
  players -->|WSS| signal
  signal -->|ice-servers| metered
  host -->|"DataChannel quiz-v1"| players
```

## Tooling (Step 0.1)

- npm workspaces: `"workspaces": ["shared", "signaling-server", "client"]`.
- Root scripts: `dev` (client + server), `dev:client`, `dev:server`, `test`, `typecheck`, `build`.
- `shared` is a TS package both others depend on (`file:` / workspace protocol) so wire formats and scoring cannot drift.
- Node ESM. React 18, Vite, Vitest, `ws`, `qrcode`, `fake-indexeddb`. Concurrently for `dev`.
- Ports: Vite `5173`, signaling `8787` (`PORT` in production).
- Local client env (not secrets): `VITE_SIGNALING_HTTP_URL=http://localhost:8787`, `VITE_SIGNALING_WS_URL=ws://localhost:8787/ws`.
- Server env: `PORT` (Render sets this), `METERED_APP_NAME`, `METERED_TURN_API_KEY`, optional `METERED_TURN_REGION`, `CORS_ORIGIN` (dev `http://localhost:5173`; prod GitHub Pages origin).
- Signaling must send CORS headers on `/api/ice-servers` and allow the Pages Origin on WebSocket.
- Vite `base` must match the Pages URL: project site `https://<user>.github.io/quiz-platform/` needs `base: '/quiz-platform/'` (or `VITE_BASE`). Join/QR links use `window.location.origin + base`. Routing is query-string (`?room=`), so no extra Pages 404 rewrite is required.
- Implement and test locally first. Add `render.yaml` and the Pages workflow in 0.1/README. Push and live-deploy only after the app works locally, and only with secrets you provide.

## Hosting: GitHub Pages (frontend) + Render (backend)

**GitHub** is the git remote and the static host.

- Create a GitHub repo (when deploying) and push the workspace.
- `.github/workflows/pages.yml`: `npm ci`, `npm run build -w @quiz-platform/client` (or equivalent), upload `client/dist` to GitHub Pages.
- Repository Actions secrets/vars: `VITE_SIGNALING_HTTP_URL` and `VITE_SIGNALING_WS_URL` pointing at the Render service (`https://….onrender.com`, `wss://….onrender.com/ws`).
- Pages is HTTPS, which WebRTC needs. Prefer a **public** repo or grant Pages/Actions permissions on a private repo.

**Render** runs only the signaling Node process (not the game engine).

- `render.yaml`: Web Service, Node, repo root, `npm ci` / `npm run start -w @quiz-platform/signaling-server`. Health check `GET /api/ice-servers` or `GET /health`.
- Dashboard env: `METERED_APP_NAME`, `METERED_TURN_API_KEY`, optional `METERED_TURN_REGION`, `CORS_ORIGIN=https://<user>.github.io` (and the project origin if different). Never commit Metered keys.
- WebSockets: Render **Web Service** (not Static Site). For public use, **disable spin-down / use a paid always-on instance**. A sleeping free instance makes the product look dead on the internet.
- Confirm `GET /api/ice-servers` and `wss://` after first deploy.

**Smoke test:** host on the Pages URL (laptop), player on **cellular**, not the same Wi-Fi.

Metered is **required for real internet play** (phones on cellular, school/office NAT). STUN-only is a local/dev fallback with a logged warning; do not advertise the site as public until TURN credentials are set on Render.

## Public internet (anyone can use it)

No user accounts. Anyone with the Pages URL can host a quiz in their browser or join someone else’s room. Scores and questions never go to Render.

**How a stranger plays**
1. Open the GitHub Pages site (HTTPS).
2. Landing: **Host a quiz** (`?host=1`) or **Join** (type a 6-character code, or open a shared `?room=` link).
3. Host picks a sheet, creates a room, copies invite link / shows QR / reads the code aloud.
4. Players (any network, including cellular) complete WebRTC via STUN or Metered TURN; answers travel host↔player DataChannels.

**Must-work on the open internet**
- **TURN (Metered Open Relay)** on Render; host + players fetch `/api/ice-servers` before every peer connection and reconnect. Prefer `https` question images so TURN quota is not burned on photos (free plan ~20 GB/month — README: upgrade Metered if the site is busy).
- **Always-on signaling** on Render; `GET /health` for uptime checks.
- **CORS / WS Origin** allow-list: `http://localhost:5173`, `https://<user>.github.io` (and `https://<user>.github.io/quiz-platform` as needed). Optional later: custom domain via extra `CORS_ORIGIN` entries — not required for v1.
- **Invite UX:** Copy link, QR, large room code, “waiting for host” and **connection failed** copy (blocked WebRTC, sleeping server, room expired, full room) with retry. Do not fail silently.
- **Host UX:** Banner — computer, stable upload, keep the tab visible; player count; disconnects keep scores.
- **Browsers:** latest Chrome, Edge, Firefox, Safari on iOS. If WebRTC is missing, show an unsupported message.
- **Social:** `index.html` title/description; Open Graph tags so a pasted join link looks like a quiz invite, not a raw repo.
- **Privacy footer (short):** no accounts; nicknames live in RAM on the signaling server only while the room exists; questions/answers/scores stay on the host device; TURN may see IP/relay traffic. Link a `PRIVACY.md` in the repo/Pages.
- **Abuse:** rate-limit room creates (e.g. 5 per IP per 10 minutes) and joins; 250 players/room; 5-minute host-drop grace then room expires; no public room directory (codes are unguessable enough; no “browse live games”).
- **Ops README:** set Metered keys, Render always-on, Pages secrets, then smoke-test **laptop host + phone on cellular**.

**Still not in v1:** logins, moderation dashboard, custom domain, emails, global matchmaking, paying players. Those are optional later; they are not required for “anyone with the link can play.”

## Host-local storage (questions live in the browser)

Yes. The host’s question sheets, images, scoring profiles, mode settings, in-progress snapshot, answers, and reports are stored **only in that browser** via IndexedDB (`client/src/storage/quizDb.ts`). Render and GitHub Pages never persist quiz content.

**What survives**
- Closing the tab, restarting the browser, or rebooting the PC — IndexedDB stays until the site origin is wiped.
- Host refresh mid-game — snapshot + per-answer records restore the room (with `RECLAIM_ROOM`).

**What deletes it**
- Clearing **site data / cookies** for the Pages origin (Chrome: Settings → Privacy → Delete site data, or the lock icon → Site settings → Clear data). That removes IndexedDB and `localStorage`.
- Uninstalling the browser, using a different browser or profile, or a different device — storage is not synced to the cloud.
- **Clearing history alone** (visit list) usually does **not** delete IndexedDB. The host UI will say **site data**, not “history,” so people do not think a history wipe is the backup story.

**Backup:** Question editor **Export JSON** / **Import JSON**, plus **CSV template download and upload**. Host note: “Quizzes are saved on this device only. Export JSON or CSV if you need a backup.”

Players do not get the question bank; they only receive the current public question over the DataChannel.

## Security (binding)

There is **no SQL (or NoSQL query language)** in this architecture: rooms are in-memory maps; quiz data is IndexedDB on the host. SQL injection therefore does not apply. Treat **every WebSocket frame, DataChannel message, JSON import, and HTTP query** as untrusted anyway.

**Injection and XSS**
- Parse with `JSON.parse` then **schema validators** in `protocol.ts` (allow-listed `type`, required fields, max lengths). Reject unknown keys that are dangerous: drop `__proto__`, `prototype`, `constructor` (prototype pollution). Never `eval`, `new Function`, or `innerHTML` / `dangerouslySetInnerHTML`.
- Render nicknames, prompts, options, explanations, and reports as **text** (React default). Strip ASCII control characters from nicknames; length 1–20 after Unicode NFC.
- Image `url` must be `https:` only (`http:`, `javascript:`, `data:` rejected). Uploads: jpeg/png/webp magic-byte check, no SVG, no `<embed>`.
- CSV: escape cells starting with `=`, `+`, `-`, `@` (spec). UTF-8 BOM optional; never concatenate raw HTML into CSV.
- Bound strings: prompts, options, fill-in answers (200 chars), SDP/ICE strings, base64 chunks so a single frame cannot exceed 32 KB.

**Authn, identity, secrets**
- `hostToken` / `resumeToken`: `crypto.getRandomValues` / `randomBytes` ≥ 128 bits; compare with `timingSafeEqual` (or equivalent length-checked compare). Server and host take identity from the **socket or DataChannel**, never from `playerId` inside a payload after join.
- Reject known `playerId` with a different token. Do not log tokens, Metered keys, full SDP if it can be avoided, or ICE with embedded credentials.
- Metered API key only on Render env. `.env` gitignored. GitHub Actions: signaling URLs as vars; no TURN key in the Pages build.
- `CORS_ORIGIN` allow-list (localhost, GitHub Pages origin, optional extra origins). WebSocket: check `Origin`. Do not use `*`. Rate-limit `CREATE_ROOM`, `JOIN_ROOM`, and `GET /api/ice-servers`.

**HTTP / hosting**
- Signaling responses: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control` on ICE JSON (short). No open redirects.
- Client CSP in `index.html` as strict as WebRTC allows: default `self`; `connect-src` Pages + Render `https:`/`wss:` + Metered ICE hosts as needed; `img-src` `self` `https:` `blob:`; `media-src`/`object-src` `'none'`; no `unsafe-eval`. Adjust only if a real WebRTC/CSP conflict appears, and record it in `DECISIONS.md`.
- GitHub Pages is static; no server-side template injection.

**Integrity of the game**
- Host-authoritative: players cannot raise their score by sending extra fields. Invalid/late/duplicate answers rejected with codes. Host can always cheat (they own the engine); that is accepted, not “fixed” with a backend.
- Signaling never stores questions, answers, or scores — so a compromised Node process cannot dump the key. It can still DoS rooms or relay junk SDP; validators and size limits contain that.

**DoS / resource**
- `MAX_PLAYERS = 250`, pending setups 10, message 32 KB, join rate limit, ICE cache, `bufferedAmount` backpressure, asset chunk caps, IndexedDB per-answer writes (no huge snapshot rewrite on each answer).
- Room codes from a 31-char alphabet, 6 chars (~887M space); do not return different errors that make enumeration trivial beyond existing `ROOM_NOT_FOUND`.
- No user-controlled regex from imports (avoid ReDoS).

**Tests that must exist**
- Reject oversized/malformed JSON, polluted prototypes, wrong tokens, `javascript:` image URLs, SVG uploads, CSV `=cmd` cells, identity spoof fields on DataChannel.

Trust boundary: **player browsers and the network are hostile; the host tab is trusted for that room; Render is trusted with TURN keys only.**

## Question CSV (host spreadsheet import)

Hosts can author a sheet in Excel/Google Sheets and upload it. This is **question bank only** — no points, time limits, or mode rules (those stay in Scoring / Mode editors).

Logic lives in [`shared/csvBank.ts`](shared/csvBank.ts) so parse/validate matches JSON import. Ship a downloadable template (`client/public/question-bank.template.csv`) and a **Import CSV** modal on `QuestionEditor`.

**Template columns (header row 1, UTF-8, comma-separated, quoted text):**

- `type` — question style. Allowed: `MULTIPLE_CHOICE`, `IMAGE_BASED`, `TRUE_FALSE`, `FILL_IN_THE_BLANK`, `ORDERING`, `NUMERIC` (aliases like `mc`, `tf`, `fill` accepted).
- `prompt` — question text (required).
- `imageUrl` — optional `https://` only; required for `IMAGE_BASED`.
- `imageAlt` — alt text if there is an image.
- `explanation` — shown on reveal; optional.
- `option1` … `option6` — MC/image choices (2–6 required for those types).
- `correctOption` — 1–6 matching the winning option column (MC/image).
- `trueLabel`, `falseLabel` — defaults True/False.
- `correctValue` — `TRUE` or `FALSE`.
- `acceptedAnswers` — fill-in keys, separated by `|` (e.g. `Paris|paris`).
- `caseSensitive`, `trimWhitespace`, `collapseInternalWhitespace` — `TRUE`/`FALSE`; omit for defaults (trim and collapse on, case-insensitive).
- `placeholder` — fill-in input hint.
- `item1` … `item6` — ordering labels (2–6).
- `correctOrder` — 1-based item numbers in the right order, `|`-separated (e.g. `3|1|2|4`).
- `unit` — numeric display unit (optional).
- `targetValue`, `tolerance` — number; tolerance defaults to 0.

Empty cells mean “unused.” Import assigns new option/item IDs (same as JSON import). Invalid file: modal lists **row number + field + message**; do not save a partial bank until the host confirms **Import N valid rows and skip errors** (default: import only if every data row is valid).

**Upload window**
- Download template (opens/saves the CSV with one example row per type).
- File picker (`.csv` only, size cap e.g. 1 MB / max 200 questions).
- Preview table of parsed questions.
- Error list; Import button.
- Never `eval` cells; treat leading `=`, `+`, `-`, `@` as plain text (CSV injection). Reject `javascript:` image URLs.

Export CSV from the editor using the same columns so a host can round-trip in a spreadsheet.

Also keep JSON import/export for full fidelity (asset IDs, etc.). CSV `imageUrl` is HTTPS only; IndexedDB uploads stay in the editor UI, not the CSV.

## Remaining spec fill-ins (unchanged)

Record in `DECISIONS.md`.

- Types: `AnswerPayload`, `PublicQuestion`, `QuestionReveal`, `LeaderboardEntry`, `RoundState`, `RoundInput`, `IceServerConfig`, `AssetRef`, snapshot fields.
- Classic: `canAnswer` if connected, current question, not already answered, not late; `shouldEndRound` when all connected eligible have answered and at least one is connected; `afterRound` identity; FFF ranks unique via elapsed, arrival, player ID; bonuses for ranks 1–3.
- Room codes: `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Join limit 10/IP/10s. WS heartbeat 15s / 45s timeout. `MAX_PENDING_SETUPS = 10`. Pause send if `bufferedAmount > 1_048_576`.
- No `PLAYER_LEFT` wire message; DC close marks disconnected. Resume keeps original nickname.
- Force TURN: lobby checkbox + `?forceRelay=1`.
- IndexedDB v1 on the **host browser only** (see Host-local storage). Images jpeg/png/webp; `schemaVersion: 1` JSON import/export as backup.
- Routing: `/` = public landing (Host a quiz | Join with code). `?host=1` = host app. `?room=CODE` = player. QR and Copy link use the full Pages URL including `base`.
- Kahoot-like UI; no streaks/hints; no-op ads with 180s interstitial rule.
- Load test script; if 250 live peers cannot run, mark capacity unverified.

**Out of scope:** kick, chat, pause, spectators, PWA, auth, team/buzzer modes, rewarded ads. Do not deploy until local steps pass; then GitHub Pages + Render only (not Vercel/Fly/etc.).

## Execution order

After each step: typecheck + that package’s tests, append `PROGRESS.md`, commit.

1. **0.1** Workspace scaffold, empty test, `render.yaml`, Pages workflow stub, README (local + GitHub Pages + Render).
2. **1.1–1.6** `shared/` types, timer, protocol, scoring, classic mode, report, `csvBank` (template + tests).
3. **2.1–2.3** signaling `roomStore`, `iceConfig`, `server` (CORS + WSS-ready).
4. **2.4** `client/src/storage/quizDb.ts`.
5. **3.1–3.3** client network.
6. **4.1–4.3** engine + ads.
7. **5.1–5.4** UI including CSV upload modal + template download; landing; join-by-code; browser-verify.
8. **5.5** load script. Push GitHub repo, enable Pages, create always-on Render service. **Blocked without Metered keys** — list that in the done report; the site is not “internet-ready” until TURN works on a phone off Wi-Fi.

## Binding product rules

- No streak fields or hint UX.
- Points, time limits, and mode rules never live in the question sheet.
- No `any`, no swallowed errors, no `TODO` throws.
- Signaling stores no questions, answers, or scores. Host quiz libraries live in IndexedDB on that device only.
- Metered key only on the server; never hard-code Open Relay passwords.
- No SQL/query builders; no `eval` / `innerHTML`; validate all untrusted JSON; XSS-safe rendering.
