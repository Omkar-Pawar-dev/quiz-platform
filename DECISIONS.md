# Engineering Decisions

This log records architectural and implementation fill-in decisions made while building the Quiz Platform.

## 0.1 Workspace & Tooling Setup
- **Monorepo layout:** Adopted npm workspaces (`shared`, `signaling-server`, `client`) per the build plan, overriding the single-package directory tree implied in `SPEC.md` while keeping all module boundaries and responsibilities intact.
- **Shared package resolution:** `@quiz-platform/shared` compiles TypeScript to `shared/dist/` with declarations (`NodeNext` module resolution with `.js` relative import specifiers) so both Node ESM (`signaling-server`) and Vite (`client`) resolve exports cleanly without runtime bundler mismatches.
- **CSV module location:** Placed CSV question-bank import/export logic in `shared/csvBank.ts` alongside `shared/scoring.ts` so both editor validation and future tooling share identical parsing and formula-escaping rules.

## 5.4 Content Security Policy (CSP)
- `client/index.html` sets a strict CSP without `unsafe-eval`, locking `script-src 'self'`, `img-src 'self' https: blob:`, `media-src 'none'`, `object-src 'none'`, and allowing `https:`/`wss:`/`localhost:8787` in `connect-src` for signaling and Metered ICE/TURN servers.
- `style-src 'self' 'unsafe-inline'` is used so React inline style attributes (such as dynamic progress-bar widths) function without CSP violations.
- QR codes render via `<canvas>` (`QRCode.toCanvas`) and uploaded IndexedDB images render via `blob:` object URLs so `data:` URLs are not needed in `img-src`.

- **Monorepo layout:** Adopted npm workspaces (`shared`, `signaling-server`, `client`) per the build plan, overriding the single-package directory tree implied in `SPEC.md` while keeping all module boundaries and responsibilities intact.
- **Shared package resolution:** `@quiz-platform/shared` compiles TypeScript to `shared/dist/` with declarations (`NodeNext` module resolution with `.js` relative import specifiers) so both Node ESM (`signaling-server`) and Vite (`client`) resolve exports cleanly without runtime bundler mismatches.
- **CSV module location:** Placed CSV question-bank import/export logic in `shared/csvBank.ts` alongside `shared/scoring.ts` so both editor validation and future tooling share identical parsing and formula-escaping rules.

## Render Free Tier (`render.yaml`)
- Changed `render.yaml` `plan` from `starter` to `free` because no billing card is available for Render.
- Added cold-start feedback banners in `HostStage.tsx` and `PlayerStage.tsx` so users see a 30–50s wake-up notice instead of assuming the server is down after Render idle spin-down.
