# Quiz Platform

A host-authoritative, no-account, Kahoot-style real-time quiz platform that runs in the browser over WebRTC (`RTCDataChannel`) for up to **250 players**.

- **Game state lives in the host browser:** Questions, images, scoring profiles, mode settings, mid-game state, and reports stay in the host's IndexedDB.
- **Signaling server is stateless:** Node.js + `ws` issues 6-character room codes, relays WebRTC SDP/ICE messages, holds rooms for a 5-minute host-drop grace period, and serves `GET /api/ice-servers`. It never stores questions, answers, or scores.

## Workspace Layout

- `shared/` (`@quiz-platform/shared`): Types, timer sync, wire protocol validators, scoring, `classic` mode, reporting, and CSV bank parser/serializer.
- `signaling-server/` (`@quiz-platform/signaling-server`): Room store, Metered TURN / STUN ICE config endpoint, and WebSocket signaling server.
- `client/` (`@quiz-platform/client`): React 18 + Vite SPA (host editors, host stage, player stage, IndexedDB storage, WebRTC star network).

## Local Development

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure server environment** (optional for localhost; without Metered keys, the server logs a warning and falls back to public STUN)

   ```bash
   cp .env.example .env
   ```

   Edit `.env`:
   - `PORT=8787`
   - `CORS_ORIGIN=http://localhost:5173`
   - `METERED_APP_NAME=` (optional locally; required for cellular/NAT internet play)
   - `METERED_TURN_API_KEY=` (never expose to client or commit to git)

3. **Run dev servers** (client on `http://localhost:5173`, signaling on `http://localhost:8787`)

   ```bash
   npm run dev
   ```

4. **Typecheck, test, and build**

   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

## Production Deployment (GitHub Pages + Render)

Production requires **HTTPS** and **WSS** (`wss://`) for WebRTC and strict browser security contexts.

### 1. Signaling Server on Render

- Create a **Render Web Service** (Node) using `render.yaml`.
- `render.yaml` defaults to `plan: free` (no credit card required). Free Render instances spin down after ~15 minutes of inactivity and take ~30–50 seconds to wake on the first request; switch to `plan: starter` (always-on) if you want zero cold-start delay.
- Configure Render environment variables:
  - `CORS_ORIGIN=https://<your-github-username>.github.io` (comma-separated if multiple origins)
  - `METERED_APP_NAME=<your-metered-app-name>`
  - `METERED_TURN_API_KEY=<your-metered-turn-api-key>`
  - Optional: `METERED_TURN_REGION=<region>`
- Verify `GET https://<your-service>.onrender.com/health` and `GET https://<your-service>.onrender.com/api/ice-servers`.

### 2. Frontend on GitHub Pages

- Enable GitHub Pages (Source: **GitHub Actions**) using `.github/workflows/pages.yml`.
- Set repository **Actions Variables**:
  - `VITE_SIGNALING_HTTP_URL=https://<your-service>.onrender.com`
  - `VITE_SIGNALING_WS_URL=wss://<your-service>.onrender.com/ws`
- Vite `VITE_BASE` defaults to `/quiz-platform/` in the workflow (`/${{ github.event.repository.name }}/`). Join and QR links use `window.location.origin + import.meta.env.BASE_URL`.

### 3. Metered TURN Quota & Smoke Test

- Metered's free plan includes ~20 GB/month of relay traffic. For large rooms, prefer **`https://` image URLs** rather than uploaded images (uploaded images are chunked over WebRTC DataChannels and consume TURN bandwidth on relayed peers). Upgrade Metered if hosting frequent large rooms.
- Before advertising publicly, smoke-test **a laptop host on Wi-Fi + a phone player on cellular data** (and verify `?forceRelay=1`).
