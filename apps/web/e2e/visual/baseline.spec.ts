import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectNoHorizontalOverflow } from "../fixtures/assertions";

const FIXED_TIME = "2026-11-01T03:00:00Z";

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(async () => { await document.fonts.ready; });
  const pwaNotice = page.locator(".toast-viewport");
  const pwaNoticeVisible = await pwaNotice.isVisible();
  const png = await page.screenshot({
    path: testInfo.outputPath(name + ".png"),
    animations: "disabled",
    caret: "hide",
  });
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() !== "";
  const metadata = JSON.stringify({
    revision,
    workingTreeDirty: dirty,
    candidateHead: process.env.UI_EVIDENCE_PR_HEAD || null,
    baselineKind: "unreviewed-evidence-not-approved-golden",
    project: testInfo.project.name,
    route: new URL(page.url()).pathname + new URL(page.url()).hash,
    viewport: page.viewportSize(),
    browser: page.context().browser()?.version(),
    platform: process.platform,
    locale: "ko-KR",
    timezone: "Asia/Seoul",
    clock: FIXED_TIME,
    fixture: "existing-public-demo-no-bookings",
    reducedMotion: true,
    screenshot: name + ".png",
    serviceWorkers: "block",
    pwaNoticeVisible,
  }, null, 2) + "\n";
  await writeFile(testInfo.outputPath(name + ".json"), metadata);
  const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
  await writeFile(testInfo.outputPath(name + ".sha256"), JSON.stringify({
    screenshot: sha256(png),
    metadata: sha256(metadata),
  }) + "\n");
  // Preserve actual evidence even if a post-capture check fails.
  expect(await pwaNotice.isVisible(), "PWA notice changed during capture").toBe(pwaNoticeVisible);
  await expectNoHorizontalOverflow(page);
}

test("public entry and representative sample-trip states", async ({ page, context, baseURL }, testInfo) => {
  const unexpectedOrigins = new Set<string>();
  if (!baseURL) throw new Error("UI evidence requires a local baseURL");
  const localOrigin = new URL(baseURL).origin;
  // The evidence context blocks service workers so routing covers page requests.
  await context.route("**/*", async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === localOrigin) {
      await route.continue();
    } else {
      unexpectedOrigins.add(origin);
      await route.abort();
    }
  });
  await page.clock.setFixedTime(new Date(FIXED_TIME));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "여행의 장소와 시간을 하나의 동선으로" })).toBeVisible();
  await capture(page, testInfo, "01-start");

  await page.getByRole("link", { name: "샘플 여행 보기" }).click();
  await expect(page.getByRole("navigation", { name: "여행 메뉴" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "출발 준비" })).toBeVisible();
  await expect(page.getByRole("button", { name: "오늘", exact: true })).toHaveAttribute("aria-current", "page");
  await capture(page, testInfo, "02-today-before");

  const schedule = page.getByRole("button", { name: "일정", exact: true });
  await schedule.click();
  await expect(schedule).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1, name: "일정" })).toBeVisible();
  await capture(page, testInfo, "03-schedule");

  const flight = page.getByRole("button", { name: "항공", exact: true });
  await flight.click();
  await expect(flight).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1, name: "항공편" })).toBeVisible();
  await expect(page.getByText("등록된 항공편이 없습니다", { exact: true })).toBeVisible();
  await capture(page, testInfo, "04-flight-empty");

  expect(context.serviceWorkers(), "Evidence must run without service workers").toHaveLength(0);
  expect([...unexpectedOrigins], "Unexpected external page-request origins").toEqual([]);
});
