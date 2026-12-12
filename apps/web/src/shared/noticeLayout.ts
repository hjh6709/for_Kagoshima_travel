import { useEffect, useState } from "react";

/**
 * PWA 상태 알림과 화면 조작 영역의 관계를 한곳에서 다룬다.
 *
 * - 알림은 화면 위에 떠서 조작을 가리는 토스트가 아니라, 폰 프레임 안의 본문과 하단 탭 사이에
 *   자리를 차지하는 줄(`.notice-slot`)에 놓인다. 알림이 있으면 본문 스크롤 영역이 그만큼 줄고,
 *   없으면 줄이 사라진다. 그래서 어떤 버튼도 알림에 가려지거나 가로채이지 않는다.
 * - 본문이 줄어들 때 이미 포커스를 가진 컨트롤이 잘려 나가면 필요한 만큼만 스크롤해 다시 보이게 한다.
 *   포커스는 옮기지 않는다.
 * - 모달이 열려 있는지는 `activeDialogs`가 정한다. 이 파일은 모달을 판단하지 않는다.
 */
export const NOTICE_SLOT_CLASS = "notice-slot";

/** 현재 폰 프레임의 본문과 하단 내비게이션 사이에 알림 줄을 만들고 돌려준다. 프레임이 없으면 null. */
function ensureSlot(): HTMLElement | null {
  const frame = document.querySelector<HTMLElement>(".phone-frame");
  if (!frame) return null;

  const existing = frame.querySelector<HTMLElement>(`:scope > .${NOTICE_SLOT_CLASS}`);
  if (existing) return existing;

  const slot = document.createElement("div");
  slot.className = NOTICE_SLOT_CLASS;
  // 하단 탭이 있으면 그 바로 위, 없으면 프레임의 맨 아래. insertBefore(null)은 맨 뒤에 붙인다.
  frame.insertBefore(slot, frame.querySelector(":scope > .bottom-tabs"));
  return slot;
}

/**
 * 본문 크기가 줄어든 뒤, 포커스를 가진 컨트롤이 이전보다 더 잘렸다면 필요한 만큼만 스크롤해 드러낸다.
 * 줄어들기 전에도 안 보이던 컨트롤(사용자가 스크롤로 밀어낸 경우)은 건드리지 않는다.
 * `previousHeight`는 크기가 바뀌기 직전의 본문 높이다.
 */
export function revealFocusedControl(content: HTMLElement, previousHeight: number) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === content || !content.contains(focused)) return;

  const view = content.getBoundingClientRect();
  const box = focused.getBoundingClientRect();
  const visibleWithin = (bottomEdge: number) =>
    Math.max(0, Math.min(box.bottom, bottomEdge) - Math.max(box.top, view.top));

  const before = visibleWithin(view.top + previousHeight);
  const now = visibleWithin(view.bottom);
  if (now >= before) return;

  focused.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function useKeepFocusedControlVisible(slot: HTMLElement | null) {
  useEffect(() => {
    const content = slot?.parentElement?.querySelector<HTMLElement>(":scope > .content");
    if (!content || typeof ResizeObserver === "undefined") return;

    let previousHeight = content.getBoundingClientRect().height;
    const observer = new ResizeObserver(() => {
      const height = content.getBoundingClientRect().height;
      if (height < previousHeight) revealFocusedControl(content, previousHeight);
      previousHeight = height;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [slot]);
}

/**
 * 알림을 그릴 자리를 돌려준다. 화면이 바뀌어 프레임이 새로 만들어지면 새 프레임에 줄을 다시 만든다.
 * 프레임 DOM은 각 화면이 소유하므로 React Portal로 이 줄 안에만 그린다.
 */
export function useNoticeSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = ensureSlot();
      setSlot((current) => (current === next ? current : next));
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      document.querySelectorAll(`.${NOTICE_SLOT_CLASS}`).forEach((element) => element.remove());
    };
  }, []);

  useKeepFocusedControlVisible(slot);
  return slot;
}
