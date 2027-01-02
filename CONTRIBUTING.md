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

## Reporting Bugs & Suggesting Features

Use the GitHub Issue templates for [bug reports](.github/ISSUE_TEMPLATE/bug_report.yml) and [feature requests](.github/ISSUE_TEMPLATE/feature_request.yml).

## Code of Conduct

Please follow our [Code of Conduct](CODE_OF_CONDUCT.md) when participating in this project.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
