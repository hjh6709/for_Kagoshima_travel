import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const root = "ui-evidence-results";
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

const entries = await readdir(root, { withFileTypes: true });
const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
assert.equal(dirs.length, expected.size, "Expected one evidence directory per viewport");
for (const [project, dimensions] of expected) {
  const matches = dirs.filter((dir) => dir.endsWith(`-${project}`));
  assert.equal(matches.length, 1, `Missing or duplicate evidence directory for ${project}`);
  const dir = join(root, matches[0]);
  const files = await readdir(dir);
  assert.equal(files.filter((name) => /\.(png|json)$/.test(name)).length, screens.length * 2);
  for (const [screen, route] of screens) {
    const png = await readFile(join(dir, screen + ".png"));
    const meta = JSON.parse(await readFile(join(dir, screen + ".json"), "utf8"));
    const label = `${project}/${screen}`;
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", label);
    assert.equal(meta.project, project, label);
    assert.equal(meta.route, route, label);
    assert.equal(meta.screenshot, screen + ".png", label);
    assert.deepEqual([meta.viewport.width, meta.viewport.height], dimensions, label);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], dimensions, label);
  }
}
console.log("Verified 8 UI evidence PNG/JSON pairs.");
