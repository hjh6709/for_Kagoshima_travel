import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RetainedSurface } from "./components/RetainedSurface";
import { hasActiveDialog, isTopActiveDialog, registerActiveDialog, subscribeActiveDialogs } from "./activeDialogs";
import { useDialogFocusTrap } from "./useDialogFocusTrap";

afterEach(cleanup);

function Sheet({ label, onClose }: { label: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useDialogFocusTrap({ dialogRef, initialFocusRef: closeRef, isOpen: true, onClose });
  return (
    <div aria-label={label} aria-modal="true" ref={dialogRef} role="dialog">
      <button ref={closeRef} type="button">
        {label} 닫기
      </button>
      <button type="button">{label} 보조</button>
    </div>
  );
}

function Tabs() {
  const [tab, setTab] = useState<"schedule" | "map">("map");
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setTab("schedule")} type="button">
        일정 탭
      </button>
      <button onClick={() => setTab("map")} type="button">
        지도 탭
      </button>
      <button onClick={() => setOpen(true)} type="button">
        시트 열기
      </button>
      {tab === "schedule" && <p>일정 화면</p>}
      <RetainedSurface active={tab === "map"}>
        <button type="button">지도 마커</button>
        {open && <Sheet label="지도 시트" onClose={() => setOpen(false)} />}
      </RetainedSurface>
    </>
  );
}

describe("활성 모달 목록", () => {
  it("등록하면 활성이 되고 해제하면 사라지며 맨 위 모달을 구분한다", () => {
    const first = document.createElement("div");
    const second = document.createElement("div");
    const listener = vi.fn();
    const unsubscribe = subscribeActiveDialogs(listener);

    expect(hasActiveDialog()).toBe(false);
    const offFirst = registerActiveDialog(first);
    const offSecond = registerActiveDialog(second);
    expect(hasActiveDialog()).toBe(true);
    expect(isTopActiveDialog(second)).toBe(true);
    expect(isTopActiveDialog(first)).toBe(false);

    offSecond();
    expect(isTopActiveDialog(first)).toBe(true);
    offFirst();
    expect(hasActiveDialog()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
  });

  it("같은 모달을 두 번 해제해도 다른 모달을 건드리지 않는다", () => {
    const a = document.createElement("div");
    const b = document.createElement("div");
    const offA = registerActiveDialog(a);
    const offB = registerActiveDialog(b);
    offA();
    offA();
    expect(isTopActiveDialog(b)).toBe(true);
    offB();
  });
});

describe("보존된 숨은 화면의 모달 (B2)", () => {
  it("화면이 숨겨지면 열려 있는 모달도 활성이 아니고, 다시 보이면 다시 활성이 된다", () => {
    render(<Tabs />);
    expect(hasActiveDialog()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "일정 탭" }));
    // 모달은 DOM에 남아 있지만(상태 보존) 활성이 아니다.
    expect(document.querySelector("[aria-modal='true']")).not.toBeNull();
    expect(hasActiveDialog()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "지도 탭" }));
    expect(hasActiveDialog()).toBe(true);
  });

  it("숨은 모달은 Escape를 가로채지 않는다", () => {
    render(<Tabs />);
    fireEvent.click(screen.getByRole("button", { name: "일정 탭" }));

    const notPrevented = fireEvent.keyDown(document, { key: "Escape" });
    expect(notPrevented).toBe(true);
    // 닫히지 않았으므로 돌아오면 같은 시트가 열려 있다.
    fireEvent.click(screen.getByRole("button", { name: "지도 탭" }));
    expect(screen.getByRole("dialog", { name: "지도 시트" })).toBeInTheDocument();
  });

  it("다시 보이면 시트 안으로 포커스를 가두고, 닫으면 처음 포커스가 있던 곳으로 돌아간다", () => {
    render(<Tabs />);
    const marker = screen.getByRole("button", { name: "지도 마커" });
    marker.focus();
    // 시트가 열릴 때의 포커스를 기억하려면 열림 시점에 마커가 포커스여야 하므로 시트를 닫았다가 다시 연다.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    marker.focus();
    fireEvent.click(screen.getByRole("button", { name: "시트 열기" }));
    expect(screen.getByRole("button", { name: "지도 시트 닫기" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "일정 탭" }));
    fireEvent.click(screen.getByRole("button", { name: "지도 탭" }));
    expect(screen.getByRole("button", { name: "지도 시트 닫기" })).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(marker).toHaveFocus();
  });

  it("여러 모달이 겹치면 맨 위 모달만 Escape를 처리한다", () => {
    const onBottom = vi.fn();
    const onTop = vi.fn();
    render(
      <>
        <Sheet label="아래" onClose={onBottom} />
        <Sheet label="위" onClose={onTop} />
      </>,
    );
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(onTop).toHaveBeenCalledTimes(1);
    expect(onBottom).not.toHaveBeenCalled();
  });
});
