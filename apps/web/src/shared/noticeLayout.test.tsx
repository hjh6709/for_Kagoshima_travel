import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasBlockingSurface, NOTICE_BOTTOM_OFFSET_VAR, useNoticeBottomOffset } from "./noticeLayout";

function Nav({ top, height }: { top: number; height: number }) {
  const ref = useRef<HTMLElement>(null);
  useNoticeBottomOffset(ref);
  return (
    <nav
      ref={(node) => {
        ref.current = node;
        if (node) {
          node.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
        }
      }}
    />
  );
}

describe("useNoticeBottomOffset", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty(NOTICE_BOTTOM_OFFSET_VAR);
  });

  it("뷰포트 하단에서 내비게이션 윗변까지의 거리를 알리고, 사라지면 지운다", () => {
    vi.stubGlobal("innerHeight", 812);
    const { unmount } = render(<Nav top={728} height={84} />);
    expect(document.documentElement.style.getPropertyValue(NOTICE_BOTTOM_OFFSET_VAR)).toBe("84px");

    unmount();
    expect(document.documentElement.style.getPropertyValue(NOTICE_BOTTOM_OFFSET_VAR)).toBe("");
  });

  it("데스크톱 프레임처럼 바닥에서 떨어진 내비게이션도 윗변 기준으로 계산한다", () => {
    vi.stubGlobal("innerHeight", 900);
    render(<Nav top={792} height={84} />);
    expect(document.documentElement.style.getPropertyValue(NOTICE_BOTTOM_OFFSET_VAR)).toBe("108px");
  });

  it("보이지 않는 내비게이션은 값을 남기지 않는다", () => {
    vi.stubGlobal("innerHeight", 812);
    render(<Nav top={0} height={0} />);
    expect(document.documentElement.style.getPropertyValue(NOTICE_BOTTOM_OFFSET_VAR)).toBe("");
  });
});

describe("hasBlockingSurface", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("열린 모달과 다른 출처의 알림은 가리는 표면, PWA 자신의 알림은 아니다", () => {
    expect(hasBlockingSurface()).toBe(false);

    document.body.innerHTML = `<div class="toast-viewport" data-notice-source="pwa"><div class="toast-card"></div></div>`;
    expect(hasBlockingSurface()).toBe(false);

    document.body.innerHTML += `<div class="toast-viewport toast-viewport-top"><div class="toast-card"></div></div>`;
    expect(hasBlockingSurface()).toBe(true);

    document.body.innerHTML = `<div role="dialog" aria-modal="true"></div>`;
    expect(hasBlockingSurface()).toBe(true);
  });
});
