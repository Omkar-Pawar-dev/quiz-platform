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
