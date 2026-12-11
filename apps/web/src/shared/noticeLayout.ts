import { useEffect, useState } from "react";

/**
 * PWA 상태 알림과 화면 조작 영역의 관계를 한곳에서 다룬다.
 *
 * - 알림은 화면 위에 떠서 조작을 가리는 토스트가 아니라, 폰 프레임 안의 본문과 하단 탭 사이에
 *   자리를 차지하는 줄(`.notice-slot`)에 놓인다. 알림이 있으면 본문 스크롤 영역이 그만큼 줄고,
 *   없으면 줄이 사라진다. 그래서 어떤 버튼도 알림에 가려지거나 가로채이지 않는다.
 * - 모달(Bottom Sheet·대화상자)이 열려 있는 동안에는 알림을 그리지 않는다. 모달 밖에 조작 요소를
 *   남기면 포커스 트랩 때문에 키보드로 닿지 못하기 때문이다. 알림 상태는 유지되며 모달이 닫히면 다시 나타난다.
 */
export const NOTICE_SLOT_CLASS = "notice-slot";

const MODAL_SELECTOR = "[aria-modal='true']";

export function hasModalSurface(root: ParentNode = document) {
  return root.querySelector(MODAL_SELECTOR) !== null;
}

/**
 * 모달이 열리거나 닫힐 때마다 알린다. 모달은 React 트리 여러 곳에서 열리므로 DOM 변화를 기준으로 본다.
 */
export function subscribeModalSurface(listener: (open: boolean) => void) {
  let last: boolean | null = null;
  const emit = () => {
    const next = hasModalSurface();
    if (next === last) return;
    last = next;
    listener(next);
  };

  emit();
  if (typeof MutationObserver === "undefined") return () => {};

  const observer = new MutationObserver(emit);
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["aria-modal"],
    childList: true,
    subtree: true,
  });
  return () => observer.disconnect();
}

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

  return slot;
}
