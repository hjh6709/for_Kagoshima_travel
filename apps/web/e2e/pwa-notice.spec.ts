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
  harness.setWorkerFailure(false);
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

/**
 * 첫 방문 안내는 4.5초 뒤 사라지므로, 알림이 "계속 떠 있는" 상태에서 상호작용을 시험하려면
 * 지속되는 오프라인 경고를 쓴다. 이 경고는 사용자가 닫기 전까지 남는다.
 */
async function showPersistentNotice(page: Page, context: BrowserContext) {
  await swReady(page);
  await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "알림 닫기" }).click();
  await context.setOffline(true);
  await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible({ timeout: 6000 });
}

async function openShareWithPersistentNotice(page: Page, context: BrowserContext, hash = "") {
  await openShare(page, context, hash);
  await showPersistentNotice(page, context);
}

/** 서비스 워커 대기 상태 평가가 실패하면(예: 페이지가 다시 로드됨) 그대로 예외를 던진다. 실패를 성공으로 바꾸지 않는다. */
async function hasWaitingWorker(page: Page) {
  return page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting);
}

async function publishWaitingWorker(page: Page, revision = 1) {
  harness.setWorkerRevision(revision);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await expect.poll(() => hasWaitingWorker(page), { timeout: 8000 }).toBe(true);
}

async function focusMetrics(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const content = document.querySelector<HTMLElement>(".phone-frame > .content")!;
    const box = element.getBoundingClientRect();
    const view = content.getBoundingClientRect();
    const visible = Math.max(0, Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top));
    return {
      label: (element.getAttribute("aria-label") ?? element.textContent ?? "").trim(),
      height: box.height,
      visible,
      scrollTop: content.scrollTop,
      contentHeight: view.height,
      windowScroll: window.scrollY,
      focusVisible: element.matches(":focus-visible"),
    };
  });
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


/** 이미 서비스 워커가 제어하는 상태로 /manage를 다시 연다(재방문). 이때 업데이트는 onNeedReload 경로로 재로드된다. */
async function openControlledManage(page: Page, context: BrowserContext) {
  await openManage(page, context);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

function countDocumentLoads(page: Page) {
  const counter = { loads: 0 };
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) counter.loads += 1;
  });
  return counter;
}

async function chooseTripDate(page: Page) {
  const date = page.locator(".date-range-trigger");
  const sheet = await openDateSheet(page);
  await sheet.locator(".date-range-calendar-cell:not(.empty)").nth(14).click();
  await sheet.locator(".date-range-calendar-actions .primary-button").click();
  await expect(date).not.toHaveText("여행 날짜를 선택하세요");
  return (await date.textContent())!.trim();
}

const BLOCKED_TEXT = /저장하지 않은 입력이나 진행 중인 요청이 남아 있어/;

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
    await openShareWithPersistentNotice(page, context);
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
    await openShareWithPersistentNotice(page, context);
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
    await expect(card(page), "두 입력 방식을 시험하는 내내 알림이 떠 있었다").toBeVisible();
  });

  test("키보드로 포커스한 본문 버튼이 알림에 가려지지 않고 알림은 키보드로 닫을 수 있다", async ({ page, context }) => {
    await openShareWithPersistentNotice(page, context);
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

    await expect(card(page), "포커스를 옮겨 확인하는 동안 알림이 떠 있었다").toBeVisible();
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
    // 고정 시계는 2026-12-10이므로 달력은 12월이다. 15일은 화요일이다.
    const picked = sheet.locator('[aria-label="12월 15일(화)"]');
    await picked.click();
    await expect(picked).toHaveAttribute("aria-current", "date");
    const confirm = sheet.locator(".date-range-calendar-actions .primary-button");
    await expect(confirm).toBeEnabled();
    expect(await hitsItself(confirm)).toEqual([true, true, true]);
    const box = (await confirm.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.9);
    await expect(sheet).toBeHidden();
    await expect(page.locator(".date-range-trigger"), "선택한 날짜가 실제로 반영된다").toContainText("12월 15일(화)");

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

    await publishWaitingWorker(page);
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
  });
});

test.describe("상태 전환 중의 동작 (B1–B4)", () => {
  test("B1: 이미 포커스한 본문 버튼은 알림이 나타나고 바뀌고 사라지는 동안 계속 보이며 포커스와 스크롤은 최소로만 움직인다", async ({ page, context }) => {
    await openShare(page, context);
    await swReady(page);
    await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "알림 닫기" }).click();
    await expect(card(page)).toBeHidden();

    // 알림이 나타나기 "전에" 이미 포커스를 받았고 스크롤포트 맨 아래에 온전히 보이는 상태를 만든다.
    const action = page.getByRole("button", { name: /준비물 전체 보기/ });
    await tabUntil(page, (label) => label.startsWith("준비물 전체 보기"));
    await placeAtScrollportBottom(action);
    const before = await focusMetrics(page);
    expect(before.focusVisible).toBe(true);
    expect(before.visible, "전제: 알림 전에는 온전히 보인다").toBeGreaterThanOrEqual(before.height - 0.5);
    const focusedNode = await page.evaluateHandle(() => document.activeElement);

    // 알림 등장: 본문이 줄어든다.
    await context.setOffline(true);
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible({ timeout: 6000 });
    const withOffline = await focusMetrics(page);
    expect(await page.evaluate((node) => node === document.activeElement, focusedNode), "포커스는 같은 요소에 남는다").toBe(true);
    expect(withOffline.visible, "알림 등장 뒤에도 포커스한 버튼이 온전히 보인다").toBeGreaterThanOrEqual(withOffline.height - 0.5);
    expect(withOffline.contentHeight).toBeLessThan(before.contentHeight);
    const shrink = before.contentHeight - withOffline.contentHeight;
    expect(withOffline.scrollTop - before.scrollTop, "필요한 만큼만 스크롤한다").toBeLessThanOrEqual(shrink + 1);
    expect(withOffline.windowScroll, "페이지 전체가 튀지 않는다").toBe(before.windowScroll);

    // 알림 교체: 경고 → 복구 안내(높이가 달라질 수 있다).
    await context.setOffline(false);
    await expect(page.getByText(RESTORED_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toHaveCount(0);
    const withRestored = await focusMetrics(page);
    expect(await page.evaluate((node) => node === document.activeElement, focusedNode)).toBe(true);
    expect(withRestored.visible).toBeGreaterThanOrEqual(withRestored.height - 0.5);

    // 알림 사라짐: 본문이 다시 커져도 포커스와 가시성이 유지된다.
    await expect(card(page)).toBeHidden({ timeout: 6000 });
    const afterDismiss = await focusMetrics(page);
    expect(await page.evaluate((node) => node === document.activeElement, focusedNode)).toBe(true);
    expect(afterDismiss.visible).toBeGreaterThanOrEqual(afterDismiss.height - 0.5);
    expect(afterDismiss.contentHeight).toBeGreaterThan(withRestored.contentHeight);
  });

  test("B2: 상태를 보존해 숨긴 지도 탭의 시트는 활성 모달이 아니어서 다른 탭의 알림을 막지 않는다", async ({ page, context }) => {
    test.skip(!FULL_SUITE_PROJECTS.has(test.info().project.name), "대표 뷰포트에서만 실행");
    await openShare(page, context, "#map");
    await swReady(page);
    await expect(page.getByText(READY_TEXT, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "알림 닫기" }).click();

    const trigger = page.getByRole("button", { name: "합성 장소 상세 보기" });
    await trigger.click();
    const details = page.getByRole("dialog", { name: "합성 장소 상세" });
    await details.waitFor();
    const nav = page.getByRole("navigation", { name: "여행 메뉴" });
    const tab = (name: string) => nav.getByRole("button", { name, exact: true });

    // hash 이동으로 시트를 연 채 일정 탭으로 간다. 시트는 DOM에 남지만 보이지 않는다.
    await page.evaluate(() => (location.hash = "#schedule"));
    await expect(tab("일정")).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      await page.locator('[aria-modal="true"]').evaluateAll((nodes) =>
        nodes.map((node) => ({ rects: node.getClientRects().length, hiddenAncestor: !!node.closest("[hidden]") })),
      ),
      "전제: 숨은 시트가 DOM에 보존돼 있다",
    ).toEqual([{ rects: 0, hiddenAncestor: true }]);

    // 키보드를 건드리기 전에 먼저 확인한다: 활성 모달이 없으므로 오프라인 경고가 보여야 한다.
    await context.setOffline(true);
    await expect(page.getByText(OFFLINE_TEXT, { exact: true }), "활성 모달이 없으므로 경고가 보인다").toBeVisible({ timeout: 6000 });

    // 숨은 시트는 키보드도 가로채지 않는다: Escape가 보이지 않는 시트를 닫아 버리면 안 된다.
    await page.keyboard.press("Escape");

    // 지도로 돌아가면 시트가 다시 활성이다: 포커스는 시트 안, 알림은 보류.
    await tab("지도").click();
    await expect(details).toBeVisible();
    expect(await page.evaluate(() => !!document.activeElement?.closest("[aria-modal='true']"))).toBe(true);
    await expect(card(page), "활성 모달이 열려 있는 동안에는 알림을 보류한다").toHaveCount(0);

    // 다시 일정으로: 경고가 돌아온다. 여러 번 오가도 같은 규칙이다.
    for (let i = 0; i < 2; i++) {
      // 열린 시트의 배경막이 하단 탭을 덮으므로 hash 이동으로 떠난다(반례와 같은 경로).
      await page.evaluate(() => (location.hash = "#schedule"));
      await expect(tab("일정")).toHaveAttribute("aria-current", "page");
      await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible();
      await tab("지도").click();
      await expect(details).toBeVisible();
      await expect(card(page)).toHaveCount(0);
    }

    // 시트를 닫으면(지도 탭이 활성일 때) 포커스는 연 곳으로 돌아가고 경고가 보인다.
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible();

    // 지도를 다시 열어도(시트 없이) 경고는 그대로다.
    await tab("일정").click();
    await tab("지도").click();
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible();
    await context.setOffline(false);
  });

  test("B3: 서비스 워커 등록 실패는 연결이 복구되어도 사라지지 않고 사용자가 닫을 때까지 남는다", async ({ page, context }) => {
    test.skip(!FULL_SUITE_PROJECTS.has(test.info().project.name), "대표 뷰포트에서만 실행");
    harness.setWorkerFailure(true);
    await openShare(page, context);
    const failure = page.getByText("오프라인 기능을 준비하지 못했습니다", { exact: true });
    await expect(failure).toBeVisible({ timeout: 8000 });
    await expect(page.getByText(READY_TEXT, { exact: true })).toHaveCount(0);

    // 표시 시간이 지나도 남는다(이전에는 5초 뒤 사라졌다).
    await page.waitForTimeout(5600);
    await expect(failure).toBeVisible();

    // 끊김 → 경고가 우선, 복구 → 경고가 사라지고 등록 실패가 남는다. 복구 안내가 실패를 지우지 않는다.
    await context.setOffline(true);
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toBeVisible({ timeout: 6000 });
    await context.setOffline(false);
    await expect(page.getByText(OFFLINE_TEXT, { exact: true })).toHaveCount(0);
    await expect(failure, "연결 복구는 등록 실패를 해소하지 않는다").toBeVisible();
    await expect(page.getByText(RESTORED_TEXT, { exact: true })).toHaveCount(0);

    // 사용자가 닫으면 그때 보류되던 복구 안내가 보이고, 닫은 실패는 되살아나지 않는다.
    await page.getByRole("button", { name: "알림 닫기" }).click();
    await expect(failure).toHaveCount(0);
    await expect(page.getByText(RESTORED_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByText(RESTORED_TEXT, { exact: true })).toBeHidden({ timeout: 6000 });
    await expect(failure).toHaveCount(0);
  });

  test("B4: 저장하지 않은 입력이 있으면 수동 업데이트도 적용하지 않고, 입력을 되돌린 뒤에는 적용 증거가 생긴다", async ({ page, context }) => {
    test.skip(!FULL_SUITE_PROJECTS.has(test.info().project.name), "대표 뷰포트에서만 실행");
    let documentLoads = 0;
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) documentLoads += 1;
    });
    await openManage(page, context);
    await swReady(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.getByRole("button", { name: "알림 닫기" }).click();

    const title = page.getByPlaceholder("예: 상하이 가족 여행");
    const draft = "저장하지 않은 합성 제목";
    await title.fill(draft);
    await publishWaitingWorker(page);
    const action = page.getByRole("button", { name: UPDATE_ACTION });
    await expect(action, "입력이 있어 자동 적용이 보류되고 안내가 남는다").toBeVisible();

    // 수동 클릭도 같은 검사를 거친다: 적용되지 않고, 입력과 대기 워커와 문서가 그대로다.
    const loadsBefore = documentLoads;
    await mouseClick(page, action);
    await expect(page.getByText(/저장하지 않은 입력이나 진행 중인 요청이 남아 있어/)).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await hasWaitingWorker(page), "적용하지 않았으므로 대기 워커가 그대로다").toBe(true);
    expect(documentLoads, "문서가 다시 로드되지 않았다").toBe(loadsBefore);
    await expect(title).toHaveValue(draft);
    await expect(action).toBeEnabled();

    // 반복 클릭해도 같은 결과다.
    await mouseClick(page, action);
    await mouseClick(page, action);
    await page.waitForTimeout(500);
    expect(await hasWaitingWorker(page)).toBe(true);
    await expect(title).toHaveValue(draft);

    // 입력을 처음 상태로 되돌리면 안전하다. 완료는 대기 워커가 사라진 것이 아니라 실제 문서 재로드로 판정한다.
    await title.fill("");
    await mouseClick(page, action);
    await expect.poll(() => documentLoads - loadsBefore, { timeout: 8000, message: "실제 문서 재로드" }).toBe(1);
    await page.waitForLoadState("load");
    expect(await hasWaitingWorker(page), "새 버전이 활성화되어 대기 워커가 없다").toBe(false);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect(page.getByPlaceholder("예: 상하이 가족 여행")).toHaveValue("");
    console.log(`B4_UPDATE_OUTCOME documentLoads=${documentLoads - loadsBefore}`);
  });
});

test.describe("업데이트 안전 (C1–C3): 저장하지 않은 작업은 실제 재로드로 잃지 않는다", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!FULL_SUITE_PROJECTS.has(testInfo.project.name), "대표 뷰포트에서만 실행");
  });

  test("C1: 이미 제어 중인 문서에서 제목을 되돌리고 날짜만 남은 입력은 수동 업데이트를 막고 재로드하지 않는다", async ({ page, context }) => {
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    const title = page.getByPlaceholder("예: 상하이 가족 여행");
    await title.fill("합성 검수 입력");
    await publishWaitingWorker(page);
    const action = page.getByRole("button", { name: UPDATE_ACTION });
    await expect(action).toBeVisible();

    const chosen = await chooseTripDate(page);
    await title.fill("");
    await mouseClick(page, action);
    await expect(page.getByText(BLOCKED_TEXT)).toBeVisible();
    await page.waitForTimeout(2500);
    expect(loads.loads, "문서가 다시 로드되지 않았다").toBe(0);
    expect(await hasWaitingWorker(page), "적용하지 않았으므로 대기 워커가 그대로다").toBe(true);
    await expect(page.locator(".date-range-trigger")).toHaveText(chosen);
    await expect(action).toBeEnabled();
  });

  test("C1: 텍스트 입력 없이 날짜만 고른 상태에서도 자동 적용과 수동 적용이 모두 멈춘다", async ({ page, context }) => {
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    const chosen = await chooseTripDate(page);
    await publishWaitingWorker(page);
    const action = page.getByRole("button", { name: UPDATE_ACTION });
    await expect(action, "자동 적용이 보류되어 안내가 남는다").toBeVisible();
    await page.waitForTimeout(1500);
    expect(loads.loads).toBe(0);
    expect(await hasWaitingWorker(page)).toBe(true);

    await mouseClick(page, action);
    await expect(page.getByText(BLOCKED_TEXT)).toBeVisible();
    await page.waitForTimeout(1500);
    expect(loads.loads).toBe(0);
    expect(await hasWaitingWorker(page)).toBe(true);
    await expect(page.locator(".date-range-trigger")).toHaveText(chosen);
  });

  test("C1: 저장에 실패한 입력은 그대로 남고 업데이트를 막는다", async ({ page, context }) => {
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    await page.route("**/api/trips", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 500,
            headers: { "access-control-allow-origin": harness.origin, "access-control-allow-credentials": "true", "content-type": "application/json" },
            body: JSON.stringify({ message: "fixture failure" }),
          })
        : route.fallback(),
    );
    const title = page.getByPlaceholder("예: 상하이 가족 여행");
    await title.fill("저장 실패 합성 여행");
    await page.getByLabel("목적지 국가").selectOption("JP");
    const chosen = await chooseTripDate(page);
    await page.locator("form").filter({ has: title }).locator('button[type="submit"]').click();
    await expect(page.locator(".form-error[role=alert]"), "저장 실패가 폼에 표시된다").toBeVisible();

    await publishWaitingWorker(page);
    const action = page.getByRole("button", { name: UPDATE_ACTION });
    await expect(action).toBeVisible();
    await mouseClick(page, action);
    await expect(page.getByText(BLOCKED_TEXT)).toBeVisible();
    await page.waitForTimeout(1500);
    expect(loads.loads).toBe(0);
    expect(await hasWaitingWorker(page)).toBe(true);
    await expect(title).toHaveValue("저장 실패 합성 여행");
    await expect(page.locator(".date-range-trigger")).toHaveText(chosen);
  });

  test("깨끗해진 뒤 누른 수동 업데이트는 제어 중인 문서를 실제로 한 번 재로드해 새 버전을 적용한다(onNeedReload 경로)", async ({ page, context }) => {
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    const title = page.getByPlaceholder("예: 상하이 가족 여행");
    await title.fill("잠시 쓴 제목");
    await publishWaitingWorker(page);
    const action = page.getByRole("button", { name: UPDATE_ACTION });
    await expect(action).toBeVisible();
    await page.waitForTimeout(1000);
    expect(loads.loads, "입력이 있는 동안 자동 적용이 재로드하지 않았다").toBe(0);

    // 되돌린 입력은 저장하지 않은 작업이 아니다.
    await title.fill("");
    await mouseClick(page, action);
    await expect.poll(() => loads.loads, { timeout: 8000, message: "실제 문서 재로드" }).toBe(1);
    await page.waitForLoadState("load");
    await page.waitForTimeout(1000);
    expect(loads.loads, "재로드는 한 번만 일어난다").toBe(1);
    expect(await hasWaitingWorker(page)).toBe(false);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect(page.getByRole("button", { name: UPDATE_ACTION })).toHaveCount(0);
  });

  test("깨끗한 상태에서는 자동 적용도 같은 경로로 한 번만 재로드한다", async ({ page, context }) => {
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    harness.setWorkerRevision(1);
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect.poll(() => loads.loads, { timeout: 8000, message: "실제 문서 재로드" }).toBe(1);
    await page.waitForLoadState("load");
    await page.waitForTimeout(1000);
    expect(loads.loads).toBe(1);
    expect(await hasWaitingWorker(page)).toBe(false);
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

// 적용 요청(SKIP_WAITING)을 붙잡아 "적용 시도 중" 구간을 만든다. 업데이트 경로는 확정한 대상 워커에게
// postMessage로 보내므로 그 호출만 지연한다. 다른 메시지는 그대로 보낸다.
type HeldUpdate = Window & { heldUpdates?: number; releaseUpdate?: () => void };
async function holdSkipWaiting(page: Page) {
  await page.addInitScript(() => {
    const w = window as HeldUpdate;
    const held: Array<() => void> = [];
    w.heldUpdates = 0;
    w.releaseUpdate = () => held.splice(0).forEach((send) => send());
    const original = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function (message: unknown, transfer?: unknown) {
      const send = () => original.call(this, message, transfer as StructuredSerializeOptions);
      if ((message as { type?: string } | null)?.type === "SKIP_WAITING") {
        w.heldUpdates = (w.heldUpdates ?? 0) + 1;
        held.push(send);
      } else send();
    };
  });
}

async function startHeldActivation(page: Page) {
  harness.setWorkerRevision(1);
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await expect.poll(() => page.evaluate(() => (window as HeldUpdate).heldUpdates), { message: "깨끗한 문서의 자동 적용이 대상에게 요청을 보냈다" }).toBe(1);
}

async function releaseHeldActivation(page: Page) {
  await page.evaluate(() => (window as HeldUpdate).releaseUpdate?.());
  // 대상이 활성화되어 이 문서를 제어할 때까지(또는 재로드될 때까지) 기다린다.
  await expect
    .poll(async () => {
      try {
        return await page.evaluate(async () => !(await navigator.serviceWorker.ready).waiting);
      } catch {
        return true;
      }
    }, { timeout: 8000 })
    .toBe(true);
  await page.waitForTimeout(800);
}

async function pickDraftRange(page: Page, { withoutTriggerFocus = false } = {}) {
  const trigger = page.locator(".date-range-trigger");
  if (withoutTriggerFocus) {
    // iOS Safari처럼 버튼이 포인터 포커스를 받지 않는 조건. 포커스 이벤트에 기대지 않는다.
    await trigger.evaluate((element) => element.addEventListener("mousedown", (event) => event.preventDefault(), { once: true }));
  }
  await trigger.click();
  const sheet = page.getByRole("dialog", { name: "여행 날짜 선택" });
  await sheet.locator(".date-range-calendar-cell:not(.empty)").nth(14).click();
  await sheet.locator(".date-range-calendar-cell:not(.empty)").nth(16).click();
  await expect(sheet.locator(".date-range-calendar-actions .primary-button")).toBeEnabled();
  await expect(trigger, "아직 확정하지 않은 범위는 부모 폼에 없다").toHaveText("여행 날짜를 선택하세요");
  return sheet;
}

const RELOAD_ACTION = "새로고침";
const OWNER_TRIP = {
  id: "fixture-trip",
  title: "합성 소유 여행",
  startDate: "2026-12-10",
  endDate: "2026-12-12",
  travelers: [],
  destinationCountry: "JP",
};

/** 소유 여행 상세(빈 일정·장소·항공·준비물)와 일정 추가 성공 응답을 합성 API로 준다. */
async function routeOwnerTrip(page: Page) {
  // 일정이 이미 하나 있어야 저장 뒤에도 같은 추가 폼이 남는다(첫 일정이면 편집 안내 화면으로 바뀐다).
  const created: unknown[] = [
    { id: "fixture-existing", date: "2026-12-10", time: "09:00", type: "sightseeing", title: "기존 합성 일정" },
  ];
  await page.route(/\/api\/trips(\/.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    const reply = (status: number, body: unknown) =>
      route.fulfill({
        status,
        headers: { "access-control-allow-origin": harness.origin, "access-control-allow-credentials": "true", "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    if (path === "/api/trips" && request.method() === "GET") return reply(200, [OWNER_TRIP]);
    if (path === "/api/trips/fixture-trip/schedules" && request.method() === "POST") {
      // 실제 네트워크처럼 응답 전 짧은 지연을 둔다(제출 시점과 성공 시점의 값이 다르다).
      await new Promise((resolve) => setTimeout(resolve, 400));
      const schedule = { id: `fixture-created-${created.length}`, ...(request.postDataJSON() as object) };
      created.push(schedule);
      return reply(201, schedule);
    }
    if (path === "/api/trips/fixture-trip/schedules" && request.method() === "GET") return reply(200, created);
    if (/^\/api\/trips\/fixture-trip\/(places|flights|checklists)$/.test(path)) return reply(200, []);
    if (path === "/api/trips/fixture-trip") return reply(200, OWNER_TRIP);
    return route.fallback();
  });
  return created;
}

test.describe("업데이트 안전 (D1–D4): 확정 전 입력·대상 워커·dirty 소유·재로드 복구", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!FULL_SUITE_PROJECTS.has(testInfo.project.name), "대표 뷰포트에서만 실행");
  });

  test("D1: 적용 중 포인터 포커스 없이 연 날짜 시트의 미확정 범위는 대상이 제어해도 재로드로 잃지 않는다", async ({ page, context }) => {
    await holdSkipWaiting(page);
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    await startHeldActivation(page);
    const sheet = await pickDraftRange(page, { withoutTriggerFocus: true });
    await releaseHeldActivation(page);
    expect(loads.loads, "문서가 다시 로드되지 않았다").toBe(0);
    await expect(sheet, "미확정 범위가 열린 채 남는다").toBeVisible();
    await expect(sheet.locator(".date-range-calendar-actions .primary-button")).toBeEnabled();
    await expect(page.getByText(BLOCKED_TEXT)).toHaveCount(0); // 시트가 덮는 동안 배경 알림은 억제된다

    // 확정하면 보호가 부모 모델로 넘어간다: 시트가 닫혀도 재로드 버튼은 막힌다.
    await sheet.locator(".date-range-calendar-actions .primary-button").click();
    await expect(page.locator(".date-range-trigger")).not.toHaveText("여행 날짜를 선택하세요");
    const reload = page.getByRole("button", { name: RELOAD_ACTION, exact: true });
    await expect(reload).toBeVisible();
    await mouseClick(page, reload);
    await expect(page.getByText(BLOCKED_TEXT)).toBeVisible();
    await page.waitForTimeout(800);
    expect(loads.loads).toBe(0);
  });

  test("D1: 적용 중 연 날짜 시트를 취소하면 남는 작업이 없어 보호가 풀리고, 새로고침이 한 번 재로드한다", async ({ page, context }) => {
    await holdSkipWaiting(page);
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    await startHeldActivation(page);
    const sheet = await pickDraftRange(page);
    await releaseHeldActivation(page);
    expect(loads.loads).toBe(0);
    await closeSheet(sheet);
    await expect(page.locator(".date-range-trigger")).toHaveText("여행 날짜를 선택하세요");
    const reload = page.getByRole("button", { name: RELOAD_ACTION, exact: true });
    await mouseClick(page, reload);
    await expect.poll(() => loads.loads, { timeout: 8000 }).toBe(1);
    await page.waitForLoadState("load");
    await page.waitForTimeout(800);
    expect(loads.loads, "재로드는 한 번만").toBe(1);
  });

  test("D1·D4: 적용 중 쓴 텍스트는 보존되고, 새로고침 안내는 닫을 수 없으며 되돌린 뒤 한 번만 재로드한다", async ({ page, context }) => {
    await holdSkipWaiting(page);
    await openControlledManage(page, context);
    const loads = countDocumentLoads(page);
    await startHeldActivation(page);
    const title = page.getByPlaceholder("예: 상하이 가족 여행");
    await title.fill("업데이트 중 작성한 합성 제목");
    await releaseHeldActivation(page);
    const reload = page.getByRole("button", { name: RELOAD_ACTION, exact: true });
    await expect(reload).toBeVisible();
    await expect(title).toHaveValue("업데이트 중 작성한 합성 제목");
    expect(loads.loads).toBe(0);
    await expect(page.getByRole("button", { name: "알림 닫기" }), "이미 활성화된 업데이트의 재로드 경로는 닫히지 않는다").toHaveCount(0);

    await mouseClick(page, reload);
    await expect(page.getByText(BLOCKED_TEXT)).toBeVisible();
    expect(loads.loads).toBe(0);
    await title.fill("");
    await expect(reload).toBeVisible();
    await mouseClick(page, reload);
    await expect.poll(() => loads.loads, { timeout: 8000 }).toBe(1);
    await page.waitForLoadState("load");
    await page.waitForTimeout(800);
    expect(loads.loads).toBe(1);
  });

  test("D2: 다른 탭이 활성화하면 깨끗한 탭은 한 번 재로드하고 저장하지 않은 탭은 재로드하지 않고 새로고침 경로를 남긴다", async ({ page, context }) => {
    await openControlledManage(page, context);
    const clean = await context.newPage();
    await clean.goto(`${harness.origin}/manage`);
    await clean.waitForFunction(() => !!navigator.serviceWorker.controller);
    const idle = await context.newPage();
    await idle.goto(`${harness.origin}/manage`);
    await idle.waitForFunction(() => !!navigator.serviceWorker.controller);
    const title = page.getByPlaceholder("예: 상하이 가족 여행");
    await title.fill("다른 탭 합성 미저장 제목");
    const dirtyLoads = countDocumentLoads(page);
    const cleanLoads = countDocumentLoads(clean);
    const idleLoads = countDocumentLoads(idle);
    const old = await page.evaluateHandle(() => navigator.serviceWorker.controller);
    harness.setWorkerRevision(1);
    await clean.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect.poll(() => page.evaluate((previous) => previous !== navigator.serviceWorker.controller, old), { timeout: 8000 }).toBe(true);
    await page.waitForTimeout(1200);
    expect(dirtyLoads.loads, "저장하지 않은 탭").toBe(0);
    expect(cleanLoads.loads, "업데이트를 받은 깨끗한 탭").toBe(1);
    expect(idleLoads.loads, "깨끗한 다른 탭").toBe(1);
    await expect(title).toHaveValue("다른 탭 합성 미저장 제목");
    await expect(page.getByRole("button", { name: RELOAD_ACTION, exact: true })).toBeVisible();
  });

  test("D3: 값이 남는 실제 일정 저장 뒤에는 이전 스냅샷이 업데이트를 막지 않고 자동 적용이 한 번 재로드한다", async ({ page, context }) => {
    await isolateContext(context, harness, { signedIn: true });
    const created = await routeOwnerTrip(page);
    await page.goto(`${harness.origin}/manage/trips/fixture-trip/edit/schedules`);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const form = page.locator("#schedule-create-form");
    await expect(form).toBeVisible();
    const type = form.getByLabel("유형");
    const keptType = await type.locator("option").nth(1).getAttribute("value");
    // 사용자는 유형 선택을 눌러(포커스) 바꾼다. 처음 값에서 바뀐 유형은 저장 뒤에도 남는다.
    await type.focus();
    await type.selectOption(keptType!);
    await form.getByLabel("시간").fill("13:00");
    await form.getByLabel("일정 제목").fill("합성 저장 일정");
    await form.getByRole("button", { name: "일정 추가" }).click();
    await expect.poll(() => created.length).toBe(2);
    await expect(form, "저장 뒤에도 같은 폼이 남는다").toBeVisible();
    await expect(form.getByLabel("일정 제목"), "저장 뒤 제목은 비워진다").toHaveValue("");
    await expect(type, "저장 뒤 유형은 남는다").toHaveValue(keptType!);

    const loads = countDocumentLoads(page);
    harness.setWorkerRevision(1);
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect.poll(() => loads.loads, { timeout: 8000, message: "깨끗한 저장 상태의 자동 적용" }).toBe(1);
    await page.waitForLoadState("load");
    await page.waitForTimeout(800);
    expect(loads.loads).toBe(1);
  });

  test("D3: 저장하지 않은 일정 입력은 같은 폼에서 여전히 업데이트를 막는다", async ({ page, context }) => {
    await isolateContext(context, harness, { signedIn: true });
    await routeOwnerTrip(page);
    await page.goto(`${harness.origin}/manage/trips/fixture-trip/edit/schedules`);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const form = page.locator("#schedule-create-form");
    await form.getByLabel("일정 제목").fill("저장 안 한 합성 일정");
    const loads = countDocumentLoads(page);
    await publishWaitingWorker(page);
    await page.waitForTimeout(1200);
    expect(loads.loads).toBe(0);
    expect(await hasWaitingWorker(page)).toBe(true);
    await expect(form.getByLabel("일정 제목")).toHaveValue("저장 안 한 합성 일정");
  });
});
