import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const nextVersion = process.argv[2]?.trim();
if (!nextVersion || !SEMVER_RE.test(nextVersion)) {
  console.error("Usage: npm run version:bump -- <x.y.z>");
  console.error("Example: npm run version:bump -- 1.0.1");
  process.exit(1);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifests = [
  "package.json",
  "shared/package.json",
  "signaling-server/package.json",
  "client/package.json",
];

for (const relPath of manifests) {
  const fullPath = resolve(repoRoot, relPath);
  const raw = readFileSync(fullPath, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const parsed = JSON.parse(raw);
  const prevVersion = parsed.version;
  parsed.version = nextVersion;
  const updated = JSON.stringify(parsed, null, 2).replace(/\n/g, eol) + eol;
  writeFileSync(fullPath, updated, "utf8");
  console.log(`${relPath}: ${prevVersion} -> ${nextVersion}`);
}

console.log(`\nUpdated ${manifests.length} manifests to v${nextVersion}.`);
console.log("Next steps:");
console.log(`  1. Update CHANGELOG.md with a ## [${nextVersion}] entry`);
console.log("  2. Run: npm run typecheck; npm test; npm run build");
console.log(`  3. Commit on a branch targeting dev, then tag v${nextVersion} on master after promotion`);
