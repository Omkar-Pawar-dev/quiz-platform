import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const publicDir = new URL("../client/public/", import.meta.url);

test("SEO discovery files exist and contain canonical project URLs", () => {
  for (const file of ["robots.txt", "sitemap.xml", "llms.txt", "manifest.webmanifest", "social-preview.png", "favicon.svg"]) {
    assert.ok(fs.existsSync(new URL(file, publicDir)), `${file} is missing`);
  }

  const robots = fs.readFileSync(new URL("robots.txt", publicDir), "utf8");
  assert.match(robots, /Sitemap:\s+https:\/\/omkar-pawar-dev\.github\.io\/quiz-platform\/sitemap\.xml/);
  assert.match(robots, /Disallow:\s+\/\*\?room=/);

  const sitemap = fs.readFileSync(new URL("sitemap.xml", publicDir), "utf8");
  assert.match(sitemap, /<loc>https:\/\/omkar-pawar-dev\.github\.io\/quiz-platform\/<\/loc>/);
});

test("landing HTML includes canonical, social metadata, and JSON-LD", () => {
  const html = fs.readFileSync(new URL("client/index.html", root), "utf8");
  assert.match(html, /<link rel="canonical" href="https:\/\/omkar-pawar-dev\.github\.io\/quiz-platform\/" \/>/);
  assert.match(html, /name="description"/);
  assert.match(html, /<meta property="og:image"/);
  assert.match(html, /<meta name="twitter:card"/);
  assert.match(html, /"@type": "WebApplication"/);
  assert.match(html, /<meta name="robots" content="index, follow, max-image-preview:large" \/>/);
});

test("host tutorial is static, discoverable, and uses truthful article metadata", () => {
  const guidePath = "guides/how-to-host-a-quiz/";
  const guideDir = new URL(`client/public/${guidePath}`, root);
  const html = fs.readFileSync(new URL("index.html", guideDir), "utf8");
  const sitemap = fs.readFileSync(new URL("client/public/sitemap.xml", root), "utf8");
  const llms = fs.readFileSync(new URL("client/public/llms.txt", root), "utf8");
  const app = fs.readFileSync(new URL("client/src/App.tsx", root), "utf8");
  const script = fs.readFileSync(new URL("guide.js", guideDir), "utf8");
  const structuredData = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);

  assert.match(html, /<h1[^>]*>How to host a live quiz/);
  assert.match(html, /rel="canonical" href="https:\/\/omkar-pawar-dev\.github\.io\/quiz-platform\/guides\/how-to-host-a-quiz\/"/);
  assert.match(html, /name="robots" content="index, follow, max-image-preview:large"/);
  assert.equal(JSON.parse(structuredData?.[1] ?? "{}")["@type"], "Article");
  for (const section of [
    "before-you-start",
    "make-question-sheet",
    "choose-settings",
    "open-room",
    "invite-players",
    "run-quiz",
    "after-quiz",
  ]) {
    assert.match(html, new RegExp(`id="${section}"`), `${section} section is missing`);
  }
  assert.match(html, /Create Room &amp; Open Lobby/);
  assert.match(html, /question-bank\.template\.csv/);
  assert.match(html, /id="format-picker-title"/);
  assert.match(html, /id="setup-checklist-title"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(script, /aria-pressed/);
  assert.match(script, /of \$\{setupChecks\.length\} steps checked/);
  assert.match(sitemap, /<loc>https:\/\/omkar-pawar-dev\.github\.io\/quiz-platform\/guides\/how-to-host-a-quiz\/<\/loc>/);
  assert.match(llms, /How to host a quiz/);
  assert.match(app, /guides\/how-to-host-a-quiz\//);
});
