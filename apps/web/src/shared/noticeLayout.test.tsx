import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revealFocusedControl, useNoticeSlot } from "./noticeLayout";

function SlotProbe({ onSlot }: { onSlot: (slot: HTMLElement | null) => void }) {
  onSlot(useNoticeSlot());
  return null;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

function rect(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
}

describe("revealFocusedControl", () => {
  let content: HTMLElement;
  let button: HTMLButtonElement;
  let outside: HTMLButtonElement;
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    document.body.innerHTML = `<section class="phone-frame"><div class="content"><button>안</button></div></section><button id="outside">밖</button>`;
    content = document.querySelector<HTMLElement>(".content")!;
    button = content.querySelector("button")!;
    outside = document.querySelector<HTMLButtonElement>("#outside")!;
    scrollIntoView.mockClear();
    button.scrollIntoView = scrollIntoView;
  });

  function layout(contentBox: [number, number], buttonBox: [number, number]) {
    content.getBoundingClientRect = () => rect(...contentBox);
    button.getBoundingClientRect = () => rect(...buttonBox);
  }

  it("B1: 이미 포커스한 컨트롤이 본문이 줄어 잘리면 필요한 만큼만(nearest) 스크롤하고 포커스는 그대로 둔다", () => {
    button.focus();
    layout([0, 400], [400, 444]); // 줄어든 본문(0–400) 밖으로 밀려난 컨트롤
    revealFocusedControl(content, 500); // 이전 본문은 0–500: 컨트롤이 완전히 보였다
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(document.activeElement).toBe(button);
  });

  it("일부만 잘려도(44px 중 일부) 이전보다 더 잘렸다면 드러낸다", () => {
    button.focus();
    layout([0, 400], [380, 424]);
    revealFocusedControl(content, 500);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("줄어들기 전에도 보이지 않던 컨트롤은 건드리지 않는다", () => {
    button.focus();
    layout([0, 400], [700, 744]);
    revealFocusedControl(content, 500);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("여전히 다 보이면 스크롤하지 않는다", () => {
    button.focus();
    layout([0, 400], [100, 144]);
    revealFocusedControl(content, 500);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("포커스가 본문 밖에 있거나 없으면 아무것도 하지 않는다", () => {
    layout([0, 400], [400, 444]);
    outside.focus();
    revealFocusedControl(content, 500);
    (document.activeElement as HTMLElement).blur();
    revealFocusedControl(content, 500);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("useNoticeSlot의 본문 크기 감시", () => {
  let trigger: () => void = () => {};
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    document.body.innerHTML = `<section class="phone-frame"><div class="content"><button>안</button></div></section>`;
    scrollIntoView.mockClear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          trigger = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("본문이 줄어들 때만 확인하고, 커질 때는 스크롤하지 않는다", async () => {
    const content = document.querySelector<HTMLElement>(".content")!;
    const button = content.querySelector("button")!;
    button.scrollIntoView = scrollIntoView;
    let height = 500;
    content.getBoundingClientRect = () => rect(0, height);
    button.getBoundingClientRect = () => rect(456, 500);

    render(<SlotProbe onSlot={() => {}} />);
    await flush();
    button.focus();

    height = 410;
    act(() => trigger());
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    height = 500;
    act(() => trigger());
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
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
