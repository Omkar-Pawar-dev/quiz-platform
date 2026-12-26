import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scriptPath = fileURLToPath(new URL("../scripts/promote-master.mjs", import.meta.url));

test("production promotion excludes and removes agent skill bundles", () => {
  const tempDir = mkdtempSync(path.join(tmpdir(), "promote-master-"));
  const sourceDir = path.join(tempDir, "source");
  const targetDir = path.join(tempDir, "target");
  const excludedPaths = [".agents/skills/example/SKILL.md", ".claude/skills/example/SKILL.md"];

  try {
    for (const relPath of excludedPaths) {
      const sourcePath = path.join(sourceDir, relPath);
      const targetPath = path.join(targetDir, relPath);
      mkdirSync(path.dirname(sourcePath), { recursive: true });
      mkdirSync(path.dirname(targetPath), { recursive: true });
      writeFileSync(sourcePath, "skill content");
      writeFileSync(targetPath, "previously promoted skill content");
    }

    writeFileSync(path.join(sourceDir, "skills-lock.json"), "{}\n");
    writeFileSync(path.join(targetDir, "skills-lock.json"), "{}\n");
    mkdirSync(path.join(sourceDir, "client"), { recursive: true });
    mkdirSync(path.join(targetDir, "client"), { recursive: true });
    writeFileSync(path.join(sourceDir, "client/index.html"), "production client");
    writeFileSync(path.join(targetDir, "README.md"), "master readme");

    execFileSync(process.execPath, [scriptPath, sourceDir, targetDir], { encoding: "utf8" });

    assert.equal(readFileSync(path.join(targetDir, "client/index.html"), "utf8"), "production client");
    assert.equal(readFileSync(path.join(targetDir, "README.md"), "utf8"), "master readme");
    for (const relPath of [...excludedPaths, "skills-lock.json"]) {
      assert.equal(existsSync(path.join(targetDir, relPath)), false, `${relPath} should not be promoted`);
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
