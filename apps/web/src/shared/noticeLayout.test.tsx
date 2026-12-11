import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasModalSurface, subscribeModalSurface, useNoticeSlot } from "./noticeLayout";

function SlotProbe({ onSlot }: { onSlot: (slot: HTMLElement | null) => void }) {
  onSlot(useNoticeSlot());
  return null;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("hasModalSurface / subscribeModalSurface", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("aria-modal 요소가 있을 때만 모달이 열린 것으로 본다", () => {
    expect(hasModalSurface()).toBe(false);
    document.body.innerHTML = `<div class="toast-card"></div>`;
    expect(hasModalSurface()).toBe(false);
    document.body.innerHTML = `<div role="dialog" aria-modal="true"></div>`;
    expect(hasModalSurface()).toBe(true);
  });

  it("처음 상태를 알리고 열리고 닫힐 때만 다시 알린다", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeModalSurface(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(false);

    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    await flush();
    expect(listener).toHaveBeenLastCalledWith(true);

    document.body.appendChild(document.createElement("p"));
    await flush();
    expect(listener).toHaveBeenCalledTimes(2);

    dialog.remove();
    await flush();
    expect(listener).toHaveBeenLastCalledWith(false);
    unsubscribe();
  });
});

describe("useNoticeSlot", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });
  afterEach(cleanup);

  it("프레임이 없으면 null이다", () => {
    const seen: Array<HTMLElement | null> = [];
    render(<SlotProbe onSlot={(slot) => seen.push(slot)} />);
    expect(seen.at(-1)).toBeNull();
  });

  it("하단 탭이 있으면 그 바로 앞에, 없으면 프레임 맨 뒤에 줄을 만든다", async () => {
    document.body.innerHTML = `<section class="phone-frame"><div class="content"></div><nav class="bottom-tabs"></nav></section>`;
    const seen: Array<HTMLElement | null> = [];
    render(<SlotProbe onSlot={(slot) => seen.push(slot)} />);
    await flush();
    const slot = seen.at(-1)!;
    expect(slot.className).toBe("notice-slot");
    expect(slot.nextElementSibling).toHaveClass("bottom-tabs");
    expect(slot.previousElementSibling).toHaveClass("content");

    cleanup();
    document.body.innerHTML = `<section class="phone-frame"><div class="content"></div></section>`;
    render(<SlotProbe onSlot={(next) => seen.push(next)} />);
    await flush();
    expect(seen.at(-1)!.nextElementSibling).toBeNull();
  });

  it("프레임이 교체되면 새 프레임에 줄을 만들고 줄이 둘이 되지 않는다", async () => {
    document.body.innerHTML = `<section class="phone-frame"><div class="content"></div></section>`;
    const seen: Array<HTMLElement | null> = [];
    render(<SlotProbe onSlot={(slot) => seen.push(slot)} />);
    await flush();
    const first = seen.at(-1)!;

    act(() => {
      document.body.innerHTML = `<section class="phone-frame"><div class="content"></div></section>`;
    });
    await flush();
    const second = seen.at(-1)!;
    expect(second).not.toBe(first);
    expect(second.isConnected).toBe(true);
    expect(document.querySelectorAll(".notice-slot")).toHaveLength(1);
  });

  it("언마운트하면 만든 줄을 지운다", async () => {
    document.body.innerHTML = `<section class="phone-frame"><div class="content"></div></section>`;
    const { unmount } = render(<SlotProbe onSlot={() => {}} />);
    await flush();
    expect(document.querySelectorAll(".notice-slot")).toHaveLength(1);
    unmount();
    expect(document.querySelectorAll(".notice-slot")).toHaveLength(0);
  });
});
