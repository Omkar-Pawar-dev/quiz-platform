import { WebSocket } from "ws";

const PAGES_URL = (process.env.PAGES_URL || "").replace(/\/+$/, "");
const SIGNALING_HTTP_URL = (process.env.SIGNALING_HTTP_URL || "").replace(/\/+$/, "");
const SIGNALING_WS_URL = (process.env.SIGNALING_WS_URL || "").trim();
const EXPECTED_COMMIT_SHA = (process.env.EXPECTED_COMMIT_SHA || "").trim();
const EXPECTED_ORIGIN = (
  process.env.EXPECTED_ORIGIN || (PAGES_URL ? new URL(PAGES_URL).origin : "")
).replace(/\/+$/, "");

const MAX_WAIT_MS = Number(process.env.SMOKE_WAIT_MS || 120_000);
const RETRY_DELAY_MS = 5_000;

function requireEnv(name, value) {
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
}

async function fetchWithRetry(url, init, label) {
  const deadline = Date.now() + MAX_WAIT_MS;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      if (res.ok) {
        return res;
      }
      lastError = new Error(`${label} returned HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    const remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    console.log(`[smoke] Waiting for ${label} (${remaining}s left)...`);
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
  }
  throw lastError || new Error(`${label} timed out after ${MAX_WAIT_MS}ms`);
}

async function checkPages() {
  requireEnv("EXPECTED_COMMIT_SHA", EXPECTED_COMMIT_SHA);
  const res = await fetchWithRetry(`${PAGES_URL}/`, { method: "GET" }, "GitHub Pages");
  const html = await res.text();
  if (!html.includes("Quiz Platform")) {
    throw new Error("GitHub Pages HTML did not contain 'Quiz Platform'.");
  }
  const commitMeta = html.match(/<meta\s+name=["']quiz-platform-commit["']\s+content=["']([^"']+)["']/i);
  if (!commitMeta?.[1]) {
    throw new Error("GitHub Pages HTML did not contain quiz-platform-commit metadata.");
  }
  if (!EXPECTED_COMMIT_SHA.startsWith(commitMeta[1]) && !commitMeta[1].startsWith(EXPECTED_COMMIT_SHA)) {
    throw new Error(
      `GitHub Pages deployed commit '${commitMeta[1]}', expected '${EXPECTED_COMMIT_SHA}'.`
    );
  }
  const match = html.match(/src="([^"]+\.js)"/);
  if (!match?.[1]) {
    throw new Error("Could not locate built JS bundle script tag in GitHub Pages HTML.");
  }
  const jsUrl = match[1].startsWith("http")
    ? match[1]
    : `${EXPECTED_ORIGIN}${match[1].startsWith("/") ? "" : "/"}${match[1]}`;
  const jsRes = await fetchWithRetry(jsUrl, { method: "GET" }, "GitHub Pages JS bundle");
  const jsBody = await jsRes.text();
  const signalingHost = new URL(SIGNALING_HTTP_URL).host;
  if (!jsBody.includes(signalingHost)) {
    throw new Error(
      `Built JS bundle (${jsUrl}) does not reference signaling host '${signalingHost}'.`
    );
  }
  const expectedModeMarkers = [
    "Classic",
    "Race to Finish",
    "RACE_ACTIVE",
    "Play Format",
    "TEAM_SYNC",
  ];
  for (const marker of expectedModeMarkers) {
    if (!jsBody.includes(marker)) {
      throw new Error(
        `Built JS bundle (${jsUrl}) is missing expected mode marker '${marker}'.`
      );
    }
  }
  console.log(
    `[smoke] PASS GitHub Pages (${PAGES_URL}/) -> bundle references ${signalingHost} and includes all modes (${expectedModeMarkers.join(", ")})`
  );
}

async function checkHealth() {
  const res = await fetchWithRetry(
    `${SIGNALING_HTTP_URL}/health`,
    { method: "GET" },
    "Render /health"
  );
  const body = await res.json();
  if (!body || body.ok !== true) {
    throw new Error(`Unexpected /health payload: ${JSON.stringify(body)}`);
  }
  console.log(`[smoke] PASS Render /health -> ${JSON.stringify(body)}`);
}

async function checkIceServers() {
  const res = await fetchWithRetry(
    `${SIGNALING_HTTP_URL}/api/ice-servers`,
    {
      method: "GET",
      headers: { Origin: EXPECTED_ORIGIN },
    },
    "Render /api/ice-servers"
  );
  const acao = res.headers.get("access-control-allow-origin");
  if (acao !== EXPECTED_ORIGIN) {
    throw new Error(
      `Expected Access-Control-Allow-Origin='${EXPECTED_ORIGIN}', got '${acao}'`
    );
  }
  const body = await res.json();
  if (!body || body.hasTurn !== true || !Array.isArray(body.iceServers) || body.iceServers.length === 0) {
    throw new Error(
      `Expected hasTurn=true and non-empty iceServers, got: ${JSON.stringify(body)}`
    );
  }
  console.log(
    `[smoke] PASS Render /api/ice-servers -> hasTurn=${body.hasTurn}, servers=${body.iceServers.length}, CORS=${acao}`
  );
}

async function checkWebSocket() {
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(SIGNALING_WS_URL, {
      headers: { Origin: EXPECTED_ORIGIN },
      handshakeTimeout: 15_000,
    });
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("WebSocket smoke test timed out."));
    }, 20_000);
    ws.once("open", () => {
      clearTimeout(timer);
      ws.close(1000, "smoke test ok");
      console.log(`[smoke] PASS WSS handshake (${SIGNALING_WS_URL}) with Origin=${EXPECTED_ORIGIN}`);
      resolve();
    });
    ws.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function main() {
  requireEnv("PAGES_URL", PAGES_URL);
  requireEnv("SIGNALING_HTTP_URL", SIGNALING_HTTP_URL);
  requireEnv("SIGNALING_WS_URL", SIGNALING_WS_URL);
  requireEnv("EXPECTED_ORIGIN", EXPECTED_ORIGIN);

  await checkHealth();
  await checkIceServers();
  await checkWebSocket();
  await checkPages();
  console.log("[smoke] ALL CHECKS PASSED");
}

main().catch((err) => {
  console.error("[smoke] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
