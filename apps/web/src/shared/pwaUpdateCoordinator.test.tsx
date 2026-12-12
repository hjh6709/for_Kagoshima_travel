import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPwaFormChangeTracker, isPwaUpdateSafe } from "./pwaUpdateCoordinator";

function ControlledForm() {
  const [title, setTitle] = useState("");
  return (
    <form data-unsaved-fallback>
      <label>
        여행 제목
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
    </form>
  );
}

describe("createPwaFormChangeTracker", () => {
  let disposeTracker: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    disposeTracker?.();
    disposeTracker = undefined;
    vi.useRealTimers();
  });

  it("손대지 않은 폼은 저장하지 않은 입력이 아니다", () => {
    const tracker = createPwaFormChangeTracker();
    disposeTracker = tracker.dispose;
    render(<ControlledForm />);
    fireEvent.focus(screen.getByRole("textbox", { name: "여행 제목" }));
    expect(tracker.hasUnsavedChanges()).toBe(false);
  });

  it("값이 바뀐 폼은 저장하지 않은 입력이고, 처음 값으로 되돌리면 아니다", () => {
    const tracker = createPwaFormChangeTracker();
    disposeTracker = tracker.dispose;
    render(<ControlledForm />);
    const input = screen.getByRole("textbox", { name: "여행 제목" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "상하이 여행" } });
    expect(tracker.hasUnsavedChanges()).toBe(true);
    fireEvent.change(input, { target: { value: "" } });
    expect(tracker.hasUnsavedChanges()).toBe(false);
  });

  it("모델이 dirty를 소유하는 폼(data-unsaved-fallback 없음)은 추적하지 않는다", () => {
    const tracker = createPwaFormChangeTracker();
    disposeTracker = tracker.dispose;
    function ModelForm() {
      const [title, setTitle] = useState("");
      return (
        <form>
          <label>
            일정 제목
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
        </form>
      );
    }
    render(<ModelForm />);
    const input = screen.getByRole("textbox", { name: "일정 제목" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "저장 뒤 남는 값" } });
    expect(tracker.hasUnsavedChanges()).toBe(false);
  });

  it("문서에서 빠진 폼은 더 세지 않는다", () => {
    const tracker = createPwaFormChangeTracker();
    disposeTracker = tracker.dispose;
    const { unmount } = render(<ControlledForm />);
    const input = screen.getByRole("textbox", { name: "여행 제목" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "상하이 여행" } });
    unmount();
    expect(tracker.hasUnsavedChanges()).toBe(false);
  });
});

describe("isPwaUpdateSafe", () => {
  it("저장하지 않은 입력도 진행 중인 요청도 없을 때만 안전하다(자동·수동 적용과 재로드가 공유)", () => {
    const check = (unsaved: boolean, pending: boolean) =>
      isPwaUpdateSafe({ hasUnsavedFormChanges: () => unsaved, hasPendingMutation: () => pending });
    expect(check(false, false)).toBe(true);
    expect(check(true, false)).toBe(false);
    expect(check(false, true)).toBe(false);
    expect(check(true, true)).toBe(false);
  });
});
