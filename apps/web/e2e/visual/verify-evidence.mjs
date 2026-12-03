import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = "ui-evidence-results";
const revision = process.env.GITHUB_SHA;
const candidate = process.env.UI_EVIDENCE_PR_HEAD;
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
for (const sha of [revision, candidate]) {
  assert.match(sha ?? "", /^[a-f0-9]{40}$/, "Expected a full SHA supplied by the workflow");
}
assert.equal(git("rev-parse", "HEAD"), revision, "Unexpected checkout");
const parents = git("cat-file", "-p", revision).split("\n\n", 1)[0]
  .split("\n").filter((line) => line.startsWith("parent ")).map((line) => line.slice(7));
assert.ok(revision === candidate || parents.includes(candidate), "Candidate is not in the checkout");

const expected = new Map([
  ["chromium-mobile-375", [375, 812]],
  ["chromium-desktop-1280", [1280, 900]],
]);
const screens = [
  ["01-start", "/"],
  ["02-today-before", "/demo"],
  ["03-schedule", "/demo#schedule"],
  ["04-flight-empty", "/demo#flight"],
];
const expectedFiles = screens.flatMap(([screen]) => ["png", "json", "sha256"].map((extension) => `${screen}.${extension}`)).sort();
const entries = await readdir(root, { withFileTypes: true });
const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
assert.equal(dirs.length, expected.size, "Expected one evidence directory per viewport");

const images = [];
let runtime;
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
for (const [project, dimensions] of expected) {
  const matches = dirs.filter((dir) => dir.endsWith(`-${project}`));
  assert.equal(matches.length, 1, `Missing or duplicate evidence directory for ${project}`);
  const dir = join(root, matches[0]);
  assert.deepEqual((await readdir(dir)).sort(), expectedFiles, `Unexpected evidence files in ${dir}`);
  for (const [screen, route] of screens) {
    const label = `${project}/${screen}`;
    const png = await readFile(join(dir, screen + ".png"));
    const metadata = await readFile(join(dir, screen + ".json"));
    const digests = JSON.parse(await readFile(join(dir, screen + ".sha256"), "utf8"));
    assert.deepEqual(digests, { screenshot: sha256(png), metadata: sha256(metadata) }, `${label}: capture digest mismatch`);

    const meta = JSON.parse(metadata);
    assert.equal(meta.revision, revision, label);
    assert.equal(meta.candidateHead, candidate, label);
    assert.equal(meta.workingTreeDirty, false, label);
    assert.equal(meta.baselineKind, "unreviewed-evidence-not-approved-golden", label);
    assert.equal(meta.serviceWorkers, "block", label);
    assert.equal(meta.project, project, label);
    assert.equal(meta.route, route, label);
    assert.equal(meta.screenshot, screen + ".png", label);
    assert.equal(meta.locale, "ko-KR", label);
    assert.equal(meta.timezone, "Asia/Seoul", label);
    assert.equal(meta.clock, "2026-11-01T03:00:00Z", label);
    assert.equal(meta.fixture, "existing-public-demo-no-bookings", label);
    assert.equal(meta.reducedMotion, true, label);
    assert.equal(typeof meta.pwaNoticeVisible, "boolean", label);
    assert.match(meta.browser ?? "", /^\d+\.\d+\.\d+\.\d+$/, label);
    assert.equal(meta.platform, process.platform, label);
    const currentRuntime = [meta.browser, meta.platform];
    runtime ??= currentRuntime;
    assert.deepEqual(currentRuntime, runtime, label);
    assert.deepEqual([meta.viewport.width, meta.viewport.height], dimensions, label);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", label);
    assert.equal(png.subarray(-12).toString("hex"), "0000000049454e44ae426082", `${label}: incomplete PNG`);
    images.push({ png, dimensions, label });
  }
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const { png, dimensions, label } of images) {
    const decoded = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, png.toString("base64"));
    assert.deepEqual(decoded, dimensions, label);
  }
} finally {
  await browser.close();
}
console.log("Verified checkout, candidate, digests and decoded images for 8 UI evidence pairs.");
