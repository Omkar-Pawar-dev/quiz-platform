import fs from "node:fs";
import path from "node:path";

const SOURCE_DIR = path.resolve(process.argv[2] || ".");
const TARGET_DIR = path.resolve(process.argv[3] || "");

if (!TARGET_DIR) {
  console.error("Usage: node scripts/promote-master.mjs <sourceDir> <targetMasterWorktreeDir>");
  process.exit(1);
}

const EXCLUDED_TOP_LEVEL = new Set([
  ".git",
  ".agents",
  ".claude",
  ".cursor",
  "node_modules",
  "tests",
  "skills-lock.json",
  "PROGRESS.md",
  "DECISIONS.md",
  "SPEC.md",
  "USER_FLOWS.md",
  "README.md",
  "SELF_HOSTING.md",
]);

const PRODUCTION_ARTIFACTS_TO_REMOVE = [".agents", ".claude", "skills-lock.json"];
const EXCLUDED_FILENAMES = new Set(["vitest.config.ts", "package-lock.json"]);
const EXCLUDED_TEST_DEPS = new Set([
  "vitest",
  "@testing-library/react",
  "fake-indexeddb",
  "jsdom",
]);

function isExcludedRelPath(relPath) {
  const norm = relPath.split(path.sep).join("/");
  const parts = norm.split("/");
  const top = parts[0] || "";
  if (EXCLUDED_TOP_LEVEL.has(top)) {
    return true;
  }
  if (parts.includes("node_modules") || parts.includes("dist")) {
    return true;
  }
  const base = parts[parts.length - 1] || "";
  if (EXCLUDED_FILENAMES.has(base)) {
    return true;
  }
  if (base.endsWith(".test.ts") || base.endsWith(".test.tsx")) {
    return true;
  }
  return false;
}

function collectFiles(dir, root = dir, out = new Map()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full);
    if (isExcludedRelPath(rel)) {
      continue;
    }
    if (entry.isDirectory()) {
      collectFiles(full, root, out);
    } else if (entry.isFile()) {
      out.set(rel.split(path.sep).join("/"), full);
    }
  }
  return out;
}

function transformFileContent(relPosix, content) {
  if (relPosix.endsWith("package.json")) {
    const pkg = JSON.parse(content);
    if (pkg.scripts && typeof pkg.scripts === "object") {
      delete pkg.scripts.test;
      delete pkg.scripts["test:load"];
      delete pkg.scripts["test:swarm"];
    }
    if (pkg.devDependencies && typeof pkg.devDependencies === "object") {
      for (const dep of EXCLUDED_TEST_DEPS) {
        delete pkg.devDependencies[dep];
      }
    }
    return JSON.stringify(pkg, null, 2) + "\n";
  }
  if (relPosix === "client/tsconfig.json") {
    return content.replace(', "vitest.config.ts"', "");
  }
  if (relPosix === "shared/tsconfig.build.json" || relPosix === "signaling-server/tsconfig.build.json") {
    return content.replace(', "**/*.test.ts", "vitest.config.ts"', "");
  }
  if (relPosix === ".gitignore") {
    const lines = content.split(/\r?\n/);
    for (const entry of [".cursor/", "PROGRESS.md", "DECISIONS.md", "SPEC.md", "USER_FLOWS.md"]) {
      if (!lines.includes(entry)) {
        lines.push(entry);
      }
    }
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
  }
  return content;
}

let deleted = 0;
for (const artifact of PRODUCTION_ARTIFACTS_TO_REMOVE) {
  const fullPath = path.join(TARGET_DIR, artifact);
  if (fs.existsSync(fullPath)) {
    fs.rmSync(fullPath, { recursive: true, force: true });
    deleted += 1;
  }
}

const sourceFiles = collectFiles(SOURCE_DIR);
const targetFiles = collectFiles(TARGET_DIR);

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
]);

function isBinaryFile(relPosix) {
  return BINARY_EXTENSIONS.has(path.extname(relPosix).toLowerCase());
}

// Copy/update production files from source -> target
let copied = 0;
for (const [relPosix, srcFull] of sourceFiles.entries()) {
  const destFull = path.join(TARGET_DIR, ...relPosix.split("/"));
  fs.mkdirSync(path.dirname(destFull), { recursive: true });
  if (isBinaryFile(relPosix)) {
    const srcBuf = fs.readFileSync(srcFull);
    const existingBuf = fs.existsSync(destFull) ? fs.readFileSync(destFull) : null;
    if (!existingBuf || !srcBuf.equals(existingBuf)) {
      fs.writeFileSync(destFull, srcBuf);
      copied += 1;
    }
    continue;
  }
  const raw = fs.readFileSync(srcFull, "utf8");
  const next = transformFileContent(relPosix, raw);
  const existing = fs.existsSync(destFull) ? fs.readFileSync(destFull, "utf8") : null;
  if (existing !== next) {
    fs.writeFileSync(destFull, next, "utf8");
    copied += 1;
  }
}

// Delete files in target that no longer exist in source (preserving README.md & SELF_HOSTING.md)
for (const [relPosix, destFull] of targetFiles.entries()) {
  if (relPosix === "package-lock.json") {
    continue;
  }
  if (!sourceFiles.has(relPosix)) {
    fs.unlinkSync(destFull);
    deleted += 1;
  }
}

console.log(`[promote] Synced production files: updated=${copied}, deleted=${deleted}`);
