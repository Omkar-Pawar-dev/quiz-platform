# Self-Hosting & Local Development

This guide covers running **Quiz Platform** locally or deploying your own signaling server (Render) and static frontend (GitHub Pages).

## Workspace Structure

- `shared/` (`@quiz-platform/shared`): Domain types, timer sync, wire protocol validators, scoring, `classic` mode, reporting, and CSV question bank parser/serializer.
- `signaling-server/` (`@quiz-platform/signaling-server`): In-memory room store, Metered TURN / STUN ICE config endpoint, and WebSocket signaling server.
- `client/` (`@quiz-platform/client`): React 18 + Vite SPA (host studio, player view, IndexedDB storage, WebRTC peer networking, and game engine).

## Local Development

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure server environment** *(optional for localhost; without Metered credentials, the server logs a warning and falls back to public STUN)*

   ```bash
   cp .env.example .env
   ```

   Variables in `.env`:
   - `PORT=8787`
   - `CORS_ORIGIN=http://localhost:5173`
   - `METERED_APP_NAME=` *(optional locally; required for cellular/NAT internet play)*
   - `METERED_TURN_API_KEY=` *(never expose to client or commit to git)*

3. **Run dev servers** (client on `http://localhost:5173`, signaling on `http://localhost:8787`)

   ```bash
   npm run dev
   ```

4. **Typecheck and production build**

   ```bash
   npm run typecheck
   npm run build
   ```

## Production Deployment (GitHub Pages + Render)

Production requires **HTTPS** and **WSS** (`wss://`) for WebRTC and strict browser security contexts.

### 1. Signaling Server on Render

- Create a **Render Web Service** (Node) using `render.yaml`.
- `render.yaml` defaults to `plan: free` (no credit card required). Free instances spin down after ~15 minutes of inactivity and take ~30–50 seconds to wake on the first request; switch to `plan: starter` (always-on) for zero cold-start delay.
- Configure Render environment variables:
  - `CORS_ORIGIN=https://<your-github-username>.github.io` *(comma-separated if multiple origins)*
  - `METERED_APP_NAME=<your-metered-app-name>` *(subdomain before `.metered.live`)*
  - `METERED_TURN_API_KEY=<your-metered-turn-api-key>`
  - Optional: `METERED_TURN_REGION=<region>`
- Verify `GET https://<your-service>.onrender.com/health` and `GET https://<your-service>.onrender.com/api/ice-servers`.

### 2. Frontend on GitHub Pages

- Enable GitHub Pages (**Settings → Pages → Source: GitHub Actions**) using `.github/workflows/pages.yml`.
- Set repository **Actions Variables** (**Settings → Secrets and variables → Actions → Variables**):
  - `VITE_SIGNALING_HTTP_URL=https://<your-service>.onrender.com`
  - `VITE_SIGNALING_WS_URL=wss://<your-service>.onrender.com/ws`
- Vite `VITE_BASE` defaults to `/<repo-name>/` in the workflow. Join and QR links use `window.location.origin + import.meta.env.BASE_URL`.

### 3. Metered TURN Quota Notes

- Metered's free plan includes ~20 GB/month of relay traffic. For large rooms, prefer **`https://` image URLs** rather than uploaded images (uploaded images are chunked over WebRTC DataChannels and consume TURN bandwidth on relayed peers).
