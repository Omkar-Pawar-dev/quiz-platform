# Security Policy

Thank you for helping keep **Quiz Platform** safe for hosts and players.

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Report vulnerabilities privately using **GitHub Private Vulnerability Reporting**:

1. Open the [Security tab](https://github.com/Omkar-Pawar-dev/quiz-platform/security) on this repository.
2. Select **Advisories** → **Report a vulnerability**.
3. Include as much detail as possible to help us reproduce and assess the issue:
   - Affected area (for example, `client/`, `signaling-server/`, `shared/`, or CI/CD workflows)
   - Steps to reproduce or a minimal proof of concept
   - Expected vs. actual behavior and potential impact
   - Any suggested mitigation (optional)

## Supported Versions

Only the latest deployed version promoted from `dev` to `master` receives security fixes:

| Branch / Version | Supported |
| --- | --- |
| `master` (latest live deployment) | Yes |
| `dev` (active development) | Yes |
| Older commits / forks | No |

## Response Expectations

This is an open-source, maintainer-run project:

- **Initial acknowledgement:** Best effort within 5 business days.
- **Triage & fix:** Critical issues affecting room isolation, signaling authentication, WebRTC/DataChannel validation, or XSS/CSV injection are prioritized.
- **Disclosure:** Please give the maintainer a reasonable window to ship a fix before sharing details publicly.

## Security Model & Scope

### In scope
- **Signaling server (`signaling-server/`):** Room token authentication, socket-bound identity checks, CORS/`Origin` enforcement, rate limiting, and secret handling (for example, `METERED_TURN_API_KEY`).
- **Protocol & validation (`shared/`):** Runtime JSON/DataChannel validation, prototype-pollution protection, room code/nickname sanitization, HTTPS URL enforcement, and CSV formula-injection escaping.
- **Client (`client/`):** Content Security Policy (CSP), DOM XSS, local image magic-byte validation, and host-authoritative state integrity (for example, answer-spoofing or bypassing deadlines).

### Out of scope / Known behavior
- **Host-local data:** Question sheets, answers, and reports live in the host browser's IndexedDB. Someone with physical or DevTools access to the host's own device can inspect them.
- **Public STUN / TURN metadata:** When players connect over WebRTC/TURN, peer IP addresses are visible to the peer/relay as documented in [`PRIVACY.md`](PRIVACY.md).
- **Free-tier availability:** Cold-start delays (~30–50 seconds) on the free Render signaling instance are expected behavior, not a security vulnerability.
- **Volumetric DoS** against the public free-tier demo deployment.
