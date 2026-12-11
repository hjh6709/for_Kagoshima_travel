import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { isolateContext, SHARE_TOKEN, startPwaHarness, type PwaHarness } from "./fixtures/pwaHarness";

// 첫 방문 서비스 워커 알림(오프라인 준비 완료·업데이트·연결 상태)이 실제 조작을 막지 않는지
// 실제 프로덕션 빌드와 서비스 워커로 확인한다. 기대값이 어긋나면 실패한다.
// 시각 증거 하네스는 서비스 워커를 차단하므로 이 스위트가 그 빈틈을 맡는다.

const READY_TEXT = "오프라인 사용 준비 완료";
const OFFLINE_TEXT = "인터넷 연결이 끊겼습니다";
const RESTORED_TEXT = "인터넷에 다시 연결되었습니다";
const UPDATE_ACTION = "지금 업데이트";
const FULL_SUITE_PROJECTS = new Set(["pwa-notice-375x812", "pwa-notice-1280x900"]);

let harness: PwaHarness;

test.beforeAll(async () => {
  harness = await startPwaHarness();
});

test.afterAll(async () => {
  await harness.close();
});

test.afterEach(() => {
  harness.setWorkerRevision(0);
});

type Box = { x: number; y: number; r: number; b: number; h: number };

const card = (page: Page) => page.locator(".toast-card");
const shareUrl = () => `${harness.origin}/share/${SHARE_TOKEN}`;

async function openShare(page: Page, context: BrowserContext, hash = "") {
  const isolation = await isolateContext(context, harness);
  // 합성 여행의 첫날로 고정해 "오늘" 화면이 여행 중 상태(준비물 위젯 포함)로 열리게 한다.
  await page.clock.setFixedTime(new Date("2026-12-10T03:00:00Z"));
  await page.goto(shareUrl() + hash);
  return isolation;
}

async function openManage(page: Page, context: BrowserContext, path = "/manage") {
  const isolation = await isolateContext(context, harness, { signedIn: true });
  await page.clock.setFixedTime(new Date("2026-12-10T03:00:00Z"));
  await page.goto(harness.origin + path);
  return isolation;
}

async function swReady(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
}

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** 실제 마우스 입력. Playwright의 actionability 대기를 쓰지 않으므로 가려져 있으면 그대로 실패한다. */
async function mouseClick(page: Page, locator: Locator) {
  const { x, y } = await center(locator);
  await page.mouse.click(x, y);
}

async function touchTap(page: Page, locator: Locator) {
  const { x, y } = await center(locator);
  await page.touchscreen.tap(x, y);
}

/** 대상의 세 지점(위·가운데·아래 가장자리 근처)이 모두 대상 자신에게 닿는지. */
async function hitsItself(locator: Locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    return [0.15, 0.5, 0.85].map((ratio) => {
      const hit = document.elementFromPoint(x, rect.top + rect.height * ratio);
      return !!hit && element.contains(hit);
    });
  });
}

/**
 * 본문 스크롤 영역의 맨 아래 가장자리에 대상이 오도록 스크롤한다.
 * 하단 알림이 본문 위에 떠 있는 구현이라면 바로 이 자리를 가리므로 가장 엄격한 위치다.
 */
async function placeAtScrollportBottom(locator: Locator) {
  await locator.evaluate((element) => element.scrollIntoView({ block: "end", behavior: "instant" }));
}

async function boxes(page: Page) {
  return page.evaluate(() => {
    const read = (selector: string): Box | null => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const b = element.getBoundingClientRect();
      return { x: b.x, y: b.y, r: b.right, b: b.bottom, h: b.height };
    };
    return {
      card: read(".toast-card"),
      content: read(".phone-frame > .content"),
      nav: read("nav.bottom-tabs"),
      frame: read(".phone-frame"),
    };
  });
}

async function activeLabel(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    return (element?.getAttribute("aria-label") ?? element?.textContent ?? "").trim();
  });
}

async function tabUntil(page: Page, matches: (label: string) => boolean, limit = 80) {
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab");
    if (matches(await activeLabel(page))) return;
  }
  throw new Error(`Tab ${limit}번 안에 대상에 포커스되지 않았습니다. 마지막: ${await activeLabel(page)}`);
}

async function openDateSheet(page: Page) {
  await page.locator(".date-range-trigger").click();
  const sheet = page.getByRole("dialog", { name: "여행 날짜 선택" });
  await sheet.waitFor();
  return sheet;
}

async function closeSheet(sheet: Locator) {
  await sheet.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(sheet).toBeHidden();
}

test.describe("알림이 떠 있는 동안의 레이아웃과 조작", () => {
  test("알림은 본문·하단 탭과 겹치지 않고 프레임 안에 머문다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();

    const { card: notice, content, nav, frame } = await boxes(page);
    expect(notice && content && nav && frame).toBeTruthy();
    expect(notice!.y, "알림 윗변이 본문 아랫변 아래").toBeGreaterThanOrEqual(content!.b - 0.5);
    expect(notice!.b, "알림 아랫변이 하단 탭 윗변 위").toBeLessThanOrEqual(nav!.y + 0.5);
    expect(notice!.x).toBeGreaterThanOrEqual(frame!.x - 0.5);
    expect(notice!.r).toBeLessThanOrEqual(frame!.r + 0.5);
    expect(content!.h, "알림이 떠 있어도 본문이 조작 가능한 높이를 유지").toBeGreaterThanOrEqual(120);

    const covered = await page.evaluate(() => {
      const contentBox = document.querySelector(".phone-frame > .content")!.getBoundingClientRect();
      const targets = Array.from(
        document.querySelectorAll<HTMLElement>(".phone-frame button, .phone-frame a[href], .phone-frame summary"),
      ).filter((element) => !element.closest(".toast-card"));
      return targets
        .map((element) => {
          const b = element.getBoundingClientRect();
          const x = b.left + b.width / 2;
          const y = b.top + b.height / 2;
          const inContent = element.closest(".content") !== null;
          const visible = b.width > 0 && b.height > 0 && (!inContent || (y >= contentBox.top && y <= contentBox.bottom));
          const hit = document.elementFromPoint(x, y);
          return {
            label: element.getAttribute("aria-label") ?? element.textContent?.trim(),
            visible,
            covered: !!hit?.closest(".toast-card"),
          };
        })
        .filter((item) => item.visible && item.covered);
    });
    expect(covered, "알림이 가로챈 조작 요소").toEqual([]);
  });

  test("알림이 보이는 동안 하단 탭 5개를 실제 마우스와 터치로 누를 수 있다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();
    const nav = page.getByRole("navigation", { name: "여행 메뉴" });
    for (const name of ["일정", "지도", "항공", "긴급", "오늘"]) {
      await mouseClick(page, nav.getByRole("button", { name, exact: true }));
      await expect(nav.getByRole("button", { name, exact: true })).toHaveAttribute("aria-current", "page");
    }
    await expect(card(page), "마우스 검사 동안 알림이 계속 떠 있었다").toBeVisible();
    for (const name of ["일정", "지도", "오늘"]) {
      await touchTap(page, nav.getByRole("button", { name, exact: true }));
      await expect(nav.getByRole("button", { name, exact: true })).toHaveAttribute("aria-current", "page");
    }
  });

  test("알림이 보이는 동안 오늘 화면의 본문 버튼을 실제 입력으로 누를 수 있다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();
    const action = page.getByRole("button", { name: /준비물 전체 보기/ });
    await placeAtScrollportBottom(action);
    expect(await hitsItself(action), "본문 버튼이 알림에 가려지지 않는다").toEqual([true, true, true]);
    await mouseClick(page, action);
    await expect.poll(() => new URL(page.url()).hash).toBe("#schedule-checklist");

    await page.getByRole("button", { name: "오늘", exact: true }).click();
    const again = page.getByRole("button", { name: /준비물 전체 보기/ });
    await placeAtScrollportBottom(again);
    await touchTap(page, again);
    await expect.poll(() => new URL(page.url()).hash).toBe("#schedule-checklist");
  });

  test("키보드로 포커스한 본문 버튼이 알림에 가려지지 않고 알림은 키보드로 닫을 수 있다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();

    // 포커스하기 전에 이미 화면 맨 아래에 보이는 자리에 두어, 브라우저가 스크롤해 주지 않는 상황을 만든다.
    await placeAtScrollportBottom(page.getByRole("button", { name: /준비물 전체 보기/ }));
    await tabUntil(page, (label) => label.startsWith("준비물 전체 보기"));
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const b = element.getBoundingClientRect();
      const contentBox = document.querySelector(".phone-frame > .content")!.getBoundingClientRect();
      const notice = document.querySelector(".toast-card")?.getBoundingClientRect();
      const overlapArea = notice
        ? Math.max(0, Math.min(b.right, notice.right) - Math.max(b.left, notice.left)) *
          Math.max(0, Math.min(b.bottom, notice.bottom) - Math.max(b.top, notice.top))
        : 0;
      const style = getComputedStyle(element);
      return {
        focusVisible: element.matches(":focus-visible"),
        inContent: b.top >= contentBox.top - 1 && b.bottom <= contentBox.bottom + 1,
        coveredRatio: overlapArea / (b.width * b.height),
        outlineStyle: style.outlineStyle,
        outlineWidth: parseFloat(style.outlineWidth),
      };
    });
    expect(focused.focusVisible).toBe(true);
    expect(focused.coveredRatio, "포커스한 버튼이 알림에 가려진 비율").toBe(0);
    expect(focused.inContent, "포커스한 버튼이 본문 스크롤 영역 안에 보임").toBe(true);
    expect(focused.outlineStyle).not.toBe("none");
    expect(focused.outlineWidth).toBeGreaterThanOrEqual(2);

    await tabUntil(page, (label) => label === "알림 닫기");
    await page.keyboard.press("Enter");
    await expect(card(page)).toBeHidden();
  });

  test("알림이 자동으로 사라지면 본문 높이가 원래대로 돌아온다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();
    const withNotice = (await boxes(page)).content!.h;

    await expect(card(page)).toBeHidden({ timeout: 9000 });
    expect((await boxes(page)).content!.h).toBeGreaterThan(withNotice);
    expect(await page.locator(".notice-slot").evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
  });

  test("알림 닫기 버튼은 알림을 없애고 본문을 되돌린다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();
    const withNotice = (await boxes(page)).content!.h;
    await mouseClick(page, page.getByRole("button", { name: "알림 닫기" }));
    await expect(card(page)).toBeHidden();
    expect((await boxes(page)).content!.h).toBeGreaterThan(withNotice);
  });
});

test.describe("모달과 알림", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!FULL_SUITE_PROJECTS.has(testInfo.project.name), "대표 뷰포트에서만 실행");
  });

  test("날짜 시트가 열려 있는 동안 알림은 보류되고 시트 조작은 막히지 않으며 닫은 뒤 보인다", async ({ page, context }) => {
    await openManage(page, context);
    await swReady(page);
    const sheet = await openDateSheet(page);
    await page.waitForTimeout(1500);
    await expect(card(page), "시트가 열린 동안에는 알림이 시트를 가리지 않는다").toHaveCount(0);

    const close = sheet.getByRole("button", { name: "닫기", exact: true });
    expect(await hitsItself(close)).toEqual([true, true, true]);
    await sheet.locator(".date-range-calendar-cell:not(.empty)").nth(14).click();
    const confirm = sheet.locator(".date-range-calendar-actions .primary-button");
    await expect(confirm).toBeEnabled();
    expect(await hitsItself(confirm)).toEqual([true, true, true]);
    const box = (await confirm.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.9);
    await expect(sheet).toBeHidden();
    await expect(page.locator(".date-range-trigger")).not.toHaveText("");

    await expect(page.getByText(READY_TEXT, { exact: true }), "보류한 알림이 유실되지 않는다").toBeVisible();
  });

  test("장소 상세 시트 조작이 막히지 않고 닫은 뒤 알림이 돌아온다", async ({ page, context }) => {
    await openShare(page, context, "#map");
    await page.getByRole("button", { name: "합성 장소 상세 보기" }).click();
    const details = page.getByRole("dialog", { name: "합성 장소 상세" });
    await details.waitFor();
    await page.waitForTimeout(1500);
    await expect(card(page)).toHaveCount(0);
    for (const name of ["주소 복사", "닫기"]) {
      expect(await hitsItself(details.getByRole("button", { name, exact: true })), name).toEqual([true, true, true]);
    }
    await touchTap(page, details.getByRole("button", { name: "닫기", exact: true }));
    await expect(details).toBeHidden();
    await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
  });

  test("시트가 열린 채 오프라인에서 복귀하면 오래된 오프라인 경고 없이 복구 안내만 닫은 뒤 보인다", async ({ page, context }) => {
    await openManage(page, context);
    await swReady(page);
    await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "알림 닫기" }).click();

    const sheet = await openDateSheet(page);
    await context.setOffline(true);
    await page.waitForTimeout(2400);
    await context.setOffline(false);
    await page.waitForFunction(() => navigator.onLine);
    await page.waitForTimeout(200);
    await expect(page.getByText(OFFLINE_TEXT, { exact: true }), "연결이 복구되자 경고는 즉시 사라진다").toHaveCount(0);
    await expect(card(page), "시트가 열린 동안에는 복구 안내도 보류").toHaveCount(0);

    await closeSheet(sheet);
    await expect(page.getByText(RESTORED_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toHaveCount(0);
  });

  test("보류 중 다시 오프라인이 되면 오래된 복구 안내는 버려지고 현재의 경고만 보인다", async ({ page, context }) => {
    await openManage(page, context);
    await swReady(page);
    await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "알림 닫기" }).click();

    const sheet = await openDateSheet(page);
    await context.setOffline(true);
    await page.waitForTimeout(2400);
    await context.setOffline(false);
    await page.waitForFunction(() => navigator.onLine);
    await context.setOffline(true);
    await page.waitForTimeout(2400);
    await closeSheet(sheet);
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByText(RESTORED_TEXT, { exact: true })).toHaveCount(0);
    await context.setOffline(false);
  });

  test("업데이트 알림은 시트 밖 배경 조작이 되지 않고 시트를 닫은 뒤 유지되며 입력을 잃지 않는다", async ({ page, context }) => {
    await openManage(page, context);
    await swReady(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "알림 닫기" }).click();

    const draft = "저장하지 않은 합성 제목";
    await page.getByPlaceholder("예: 상하이 가족 여행").fill(draft);
    const sheet = await openDateSheet(page);

    harness.setWorkerRevision(1);
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await expect
      .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), { timeout: 8000 })
      .toBe(true);
    const urlBefore = page.url();

    await page.waitForTimeout(600);
    await expect(
      page.getByRole("button", { name: UPDATE_ACTION }),
      "모달이 열린 동안에는 모달 밖에 조작 가능한 업데이트 버튼을 두지 않는다",
    ).toHaveCount(0);
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[aria-modal='true']"))).toBe(true);
    }

    await closeSheet(sheet);
    const action = page.getByRole("button", { name: UPDATE_ACTION });
    await expect(action, "시트를 닫으면 대기 중이던 업데이트 행동이 나타난다").toBeVisible();
    expect(await hitsItself(action)).toEqual([true, true, true]);
    await page.waitForTimeout(1200);
    expect(page.url()).toBe(urlBefore);
    await expect(page.getByPlaceholder("예: 상하이 가족 여행")).toHaveValue(draft);
    await expect(action, "수동 업데이트는 사용자가 누르기 전까지 남아 있다").toBeVisible();

    await mouseClick(page, action);
    await expect
      .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting).catch(() => false), {
        timeout: 8000,
      })
      .toBe(false);
  });
});

test.describe("회귀: 로그인 히어로 부제 대비와 밝은 표면 텍스트", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!FULL_SUITE_PROJECTS.has(testInfo.project.name), "대표 뷰포트에서만 실행");
  });

  test("히어로 부제는 어두운 배경 위에서 4.5:1 이상이다", async ({ page, context }) => {
    await isolateContext(context, harness);
    await page.goto(`${harness.origin}/manage`);
    const ratios = await page.locator(".auth-hero-band > p").first().evaluate((element) => {
      const foreground = getComputedStyle(element);
      const background = getComputedStyle(element.parentElement!).backgroundImage;
      const numbers = (value: string) => (value.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
      const luminance = (rgb: number[]) =>
        rgb
          .slice(0, 3)
          .map((channel) => channel / 255)
          .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
          .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
      const color = numbers(foreground.color);
      const alpha = color[3] ?? 1;
      return Array.from(background.matchAll(/rgb\([^)]*\)/g), ([stop]) => {
        const surface = numbers(stop);
        const mixed = surface.map((channel, index) => alpha * color[index] + (1 - alpha) * channel);
        const [light, dark] = [luminance(surface), luminance(mixed)].sort((a, b) => b - a);
        return (light + 0.05) / (dark + 0.05);
      });
    });
    expect(ratios.length).toBeGreaterThan(0);
    for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test("밝은 종이 표면의 보조 텍스트 색은 그대로다", async ({ page, context }) => {
    await openManage(page, context, "/manage/trips/fixture-missing");
    const sample = page.getByText("삭제되었거나 접근 권한이 없는 여행입니다.", { exact: true });
    await expect(sample).toHaveCSS("color", "rgb(106, 111, 118)");
  });

  test("알림 등장 애니메이션은 모션 줄이기에서 사실상 꺼진다", async ({ page, context }) => {
    await openShare(page, context);
    await expect(card(page)).toBeVisible();
    const duration = await card(page).evaluate((element) => parseFloat(getComputedStyle(element).animationDuration));
    expect(duration).toBeLessThan(0.001);
  });
});
