import fs from "node:fs";

const API_BASE = "https://api.render.com/v1";

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renderRequest(apiKey, path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`Render API ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function getCommitId(deploy) {
  return (
    deploy.commit?.id ??
    deploy.commit?.sha ??
    deploy.commitSha ??
    deploy.commit ??
    ""
  );
}

async function listDeploys(apiKey, serviceId) {
  const result = await renderRequest(
    apiKey,
    `/services/${encodeURIComponent(serviceId)}/deploys?limit=20`
  );
  return Array.isArray(result) ? result.map((entry) => entry.deploy ?? entry) : [];
}

async function verify(apiKey, serviceId, expectedSha, timeoutMs = 600_000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = "unknown";
  while (Date.now() < deadline) {
    const deploys = await listDeploys(apiKey, serviceId);
    const matching = deploys.find((deploy) =>
      getCommitId(deploy).startsWith(expectedSha.slice(0, 7))
    );
    if (matching) {
      lastStatus = matching.status;
      if (matching.status === "live") {
        return matching;
      }
      if (["build_failed", "canceled", "deactivated"].includes(matching.status)) {
        throw new Error(
          `Render deploy ${matching.id} failed with status '${matching.status}'.`
        );
      }
    }
    console.log(
      `[render] Waiting for commit ${expectedSha.slice(0, 7)} to become live (last status: ${lastStatus})...`
    );
    await sleep(10_000);
  }
  throw new Error(`Timed out verifying Render commit ${expectedSha.slice(0, 7)}.`);
}

async function capturePrevious(apiKey, serviceId) {
  const deploys = await listDeploys(apiKey, serviceId);
  const live = deploys.find((deploy) => deploy.status === "live");
  return live?.id ?? "";
}

async function rollback(apiKey, serviceId, deployId) {
  if (!deployId) throw new Error("No previous live Render deploy ID is available.");
  const result = await renderRequest(
    apiKey,
    `/services/${encodeURIComponent(serviceId)}/deploys/${encodeURIComponent(deployId)}/rollback`,
    { method: "POST" }
  );
  const rolledBackId = result.deploy?.id ?? result.id ?? deployId;
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const deploys = await listDeploys(apiKey, serviceId);
    const deploy = deploys.find((item) => item.id === rolledBackId);
    if (deploy?.status === "live") return deploy;
    await sleep(10_000);
  }
  throw new Error(`Timed out waiting for Render rollback ${rolledBackId}.`);
}

function writeOutput(name, value) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  fs.appendFileSync(output, `${name}=${value}\n`);
}

async function main() {
  const apiKey = requireEnv("RENDER_API_KEY");
  const serviceId = requireEnv("RENDER_SERVICE_ID");
  const action = process.argv[2];

  if (action === "previous") {
    writeOutput("previous_deploy_id", await capturePrevious(apiKey, serviceId));
    return;
  }

  if (action === "verify") {
    const sha = requireEnv("EXPECTED_COMMIT_SHA");
    const deploy = await verify(apiKey, serviceId, sha);
    writeOutput("deployed_commit", getCommitId(deploy));
    writeOutput("deployed_deploy_id", deploy.id);
    console.log(
      `[render] PASS deploy ${deploy.id} is live at commit ${getCommitId(deploy)}`
    );
    return;
  }

  if (action === "rollback") {
    const deployId = requireEnv("RENDER_PREVIOUS_DEPLOY_ID");
    const deploy = await rollback(apiKey, serviceId, deployId);
    console.log(`[render] PASS rolled back to deploy ${deploy.id}`);
    return;
  }

  throw new Error("Usage: node scripts/render-deploy.mjs <previous|verify|rollback>");
}

main().catch((error) => {
  console.error(`[render] FAILED: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
