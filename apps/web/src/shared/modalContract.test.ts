import { describe, expect, it } from "vitest";

// aria-modal을 쓰는 모든 컴포넌트는 활성 모달 목록(activeDialogs)에 등록되어야 한다.
// 등록하지 않으면 배경 상태 알림이 모달 위에 겹치거나, 숨은 화면의 모달이 활성으로 오인된다.
const sources = import.meta.glob("../**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("모달 계약", () => {
  it("aria-modal을 쓰는 컴포넌트는 모두 활성 모달로 등록한다", () => {
    const modalFiles = Object.entries(sources).filter(
      ([path, source]) => !path.endsWith(".test.tsx") && /aria-modal=/.test(source),
    );
    expect(modalFiles.length).toBeGreaterThan(0);

    const unregistered = modalFiles
      .filter(([, source]) => !/useDialogFocusTrap|useActiveDialog/.test(source))
      .map(([path]) => path);
    expect(unregistered).toEqual([]);
  });
});
