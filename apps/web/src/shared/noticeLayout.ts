import { useLayoutEffect, type RefObject } from "react";

/**
 * 하단 알림(토스트)과 화면 조작 영역의 관계를 한곳에서 다룬다.
 *
 * - 하단 탭처럼 화면 아래에 고정된 내비게이션은 자신이 차지한 높이를
 *   `--notice-bottom-offset`으로 알린다. 하단 알림은 그 위에 뜬다.
 * - 모달(Bottom Sheet·대화상자)이나 다른 알림이 떠 있으면 "가리는 표면"이 있다고 본다.
 *   급하지 않은 알림은 그동안 보류했다가 표면이 사라진 뒤 보여 준다.
 */
export const NOTICE_BOTTOM_OFFSET_VAR = "--notice-bottom-offset";

/** 알림을 띄우는 쪽이 자기 자신을 "가리는 표면"으로 세지 않도록 붙이는 표식. */
export const NOTICE_SOURCE_ATTRIBUTE = "data-notice-source";

const BLOCKING_SURFACE_SELECTOR = [
  "[aria-modal='true']",
  `.toast-viewport:not([${NOTICE_SOURCE_ATTRIBUTE}='pwa']) .toast-card`,
].join(", ");

export function hasBlockingSurface(root: ParentNode = document) {
  return root.querySelector(BLOCKING_SURFACE_SELECTOR) !== null;
}

export function hasModalSurface(root: ParentNode = document) {
  return root.querySelector("[aria-modal='true']") !== null;
}

/**
 * 가리는 표면이 생기거나 사라질 때마다 현재 상태를 알린다.
 * 모달과 토스트는 React 트리 여러 곳에서 열리므로 DOM 변화를 기준으로 판단한다.
 */
export function subscribeBlockingSurface(listener: (state: { blocked: boolean; modal: boolean }) => void) {
  let last: { blocked: boolean; modal: boolean } | null = null;
  const emit = () => {
    const next = { blocked: hasBlockingSurface(), modal: hasModalSurface() };
    if (last && last.blocked === next.blocked && last.modal === next.modal) return;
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

/**
 * 화면 아래에 붙은 내비게이션이 뷰포트 하단에서 차지하는 높이를 CSS 변수로 공개한다.
 * 데스크톱 폰 프레임처럼 내비게이션이 뷰포트 바닥에서 떨어져 있어도
 * "뷰포트 하단 ~ 내비게이션 윗변" 거리를 쓰므로 알림이 내비게이션을 덮지 않는다.
 */
export function useNoticeBottomOffset(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const root = document.documentElement;

    const update = () => {
      const rect = element.getBoundingClientRect();
      if (rect.height === 0) {
        root.style.removeProperty(NOTICE_BOTTOM_OFFSET_VAR);
        return;
      }
      const occupied = Math.max(0, Math.round(window.innerHeight - rect.top));
      root.style.setProperty(NOTICE_BOTTOM_OFFSET_VAR, `${occupied}px`);
    };

    update();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resizeObserver?.observe(element);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      root.style.removeProperty(NOTICE_BOTTOM_OFFSET_VAR);
    };
  }, [ref]);
}
