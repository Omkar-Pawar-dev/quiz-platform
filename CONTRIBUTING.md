# Contributing to Quiz Platform

Thank you for your interest in contributing to **Quiz Platform**! Contributions of all sizes — bug fixes, features, docs, and UX improvements — are welcome.

## How Branches Work

- **`dev`** is the integration branch. **All pull requests must target `dev`.**
- **`master`** is the clean production branch (no test files or internal dev docs). It is updated automatically by CI/CD after verified changes land on `dev`. **Do not open PRs directly against `master`.**

## Getting Started

**Requirements:** Node.js 22+ and npm.

1. Fork this repository and clone your fork.
2. Check out the `dev` branch and create a descriptive feature or fix branch:
   ```bash
   git checkout dev
   git checkout -b feat/your-feature-name
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the app and local signaling server:
   ```bash
   npm run dev
   ```
   - Client: <http://localhost:5173>
   - Signaling server: <http://localhost:8787>

*(Optional)* Copy `.env.example` to `.env` if you want to test with your own TURN credentials. Localhost works with the built-in STUN fallback.

## Project Structure

| Path | Description |
| :--- | :--- |
| `client/` | React 18 + Vite UI, host/player engines, IndexedDB storage, WebRTC networking |
| `signaling-server/` | In-memory rooms, WebSocket signaling, ICE/TURN config |
| `shared/` | Shared types, protocol validators, scoring, quiz modes, CSV tools, reports |
| `tests/` | Load tests and `dev`-only tooling (excluded from `master`) |

## Checks Before Opening a PR

Run the full check suite locally before pushing:

```bash
npm run typecheck
npm test
npm run build
```

## Pull Request Rules

- Target the **`dev`** branch.
- Keep PRs small and focused on one change.
- Include tests for new logic or bug fixes when practical.
- Do not commit secrets, API keys, or `.env` files.
- All PRs require **CI passing (`Typecheck, Test & Build`)** and **maintainer approval** before merging.
- Once a PR is approved and merged into `dev`, the automated promotion & deployment workflow runs automatically.

## Versioning & Releases

Quiz Platform follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`) starting at **`1.0.0`**:

- **Patch (`1.0.x`)**: bug fixes, copy/style fixes, small hardening updates.
- **Minor (`1.x.0`)**: backward-compatible features, new modes/presets, or UX enhancements.
- **Major (`x.0.0`)**: breaking changes to the wire protocol, IndexedDB schema, or core workflows.

To prepare a new release (maintainer flow):

1. On a branch off `dev`, run the lockstep version bumper:
   ```bash
   npm run version:bump -- 1.0.1
   ```
   This updates `package.json`, `shared/package.json`, `signaling-server/package.json`, and `client/package.json` together. (Wire-format `SCHEMA_VERSION` in `shared/types.ts` is tracked separately from the app release version.)
2. Move release notes from `[Unreleased]` into a dated `## [1.0.1]` section in [`CHANGELOG.md`](CHANGELOG.md).
3. Verify `npm run typecheck`, `npm test`, and `npm run build`.
4. Merge into `dev` and wait for CI/CD to promote the clean release to `master`.
5. Tag the **promoted `master` commit** (not `dev`):
   ```bash
   git fetch origin master
   git tag -a v1.0.1 origin/master -m "Release v1.0.1"
   git push origin v1.0.1
   ```

## Reporting Bugs & Suggesting Features

Use the GitHub Issue templates for [bug reports](.github/ISSUE_TEMPLATE/bug_report.yml) and [feature requests](.github/ISSUE_TEMPLATE/feature_request.yml).

## Starter Contribution Ideas

Looking for a first PR? Here are well-scoped, real ideas across docs, UX, testing, and code:

### Good First Issues (Small & Focused)
- **Keyboard shortcuts & accessibility polish:** Add `aria-live` announcements for timer milestones and answer-lock status in `client/src/ui/player/PlayerStage.tsx`, and verify full keyboard navigation in `QuestionEditor`.
- **Empty states & copy clarity:** Add helpful starter tips when **History** has no saved sessions (`client/src/ui/host/HistoryView.tsx`) or when a filtered report matches zero contestants (`client/src/ui/shared/ReportView.tsx`).
- **CSV template examples:** Add one clear example row for each of the 6 question types in `client/public/question-bank.template.csv` (and matching parser test in `shared/csvBank.test.ts`).
- **Mode & scoring unit tests:** Add edge-case tests for `INCREASING_STEP` / `INCREASING_LIMIT` multipliers in `shared/scoring.test.ts` and `ModeEditor` Race preset validation in `client/src/ui/host/editors.test.tsx`.

### Intermediate Ideas
- **Chunked `TEAM_SYNC` for 400+ distinct teams:** Split large `TEAM_SYNC` payloads into bounded chunks (or incremental deltas) in `shared/protocol.ts` and `client/src/engine/hostGameEngine.ts` so even 500 solo teams with max-length 24-character names stay safely under the 32 KB DataChannel limit.
- **Upgrade dev/test dependencies:** Upgrade `vitest` (`4.x`) and `jsdom` (`29.x`) on a dedicated branch off `dev` and verify all test suites pass to clear the remaining dev-only `npm audit` warnings.
- **Search & sort in History:** Add simple quiz-title search and mode filtering (`Classic` / `Race` / `Teams`) to `client/src/ui/host/HistoryView.tsx`.
- **Player-facing Race summary:** Show a clean post-race breakdown of total finish time and accuracy ratio on `PlayerStage.tsx` when `phase === "PODIUM"`.

> Comment on (or open) an issue before starting a larger change so we can confirm scope and avoid duplicated work.

## Code of Conduct

Please follow our [Code of Conduct](CODE_OF_CONDUCT.md) when participating in this project.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
