import { createContext, useContext, useLayoutEffect, useSyncExternalStore, type RefObject } from "react";

/**
 * "지금 활성화된 모달"의 단일 정의.
 *
 * 포커스 트랩(Tab 순환·Escape), 배경 상태 알림 억제, 포커스 복원이 모두 같은 기준을 쓰도록 한다.
 * 모달은 열려 있고(isOpen) 자신이 속한 화면이 활성 상태일 때만 등록된다.
 * DOM에 `aria-modal`이 남아 있다는 사실만으로는 활성이라고 보지 않는다. 지도 탭처럼 상태를 보존하려고
 * 숨겨 둔 화면 안의 모달은 사용자에게 보이지도, 닿지도 않기 때문이다.
 */
const stack: HTMLElement[] = [];
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

/** 모달을 활성 목록 맨 위에 올린다. 돌려받은 함수로 해제한다. */
export function registerActiveDialog(element: HTMLElement) {
  stack.push(element);
  notify();
  return () => {
    const index = stack.lastIndexOf(element);
    if (index === -1) return;
    stack.splice(index, 1);
    notify();
  };
}

export const hasActiveDialog = () => stack.length > 0;

/** 가장 나중에 활성화된 모달인가. 여러 모달이 겹쳐도 맨 위 하나만 키보드를 처리한다. */
export const isTopActiveDialog = (element: HTMLElement | null) => element !== null && stack.at(-1) === element;

export function subscribeActiveDialogs(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHasActiveDialog() {
  return useSyncExternalStore(subscribeActiveDialogs, hasActiveDialog, () => false);
}

/**
 * 모달이 속한 화면이 지금 활성인지 알려 주는 컨텍스트. 상태를 보존하려고 숨겨 둔 화면은 false를 준다.
 * 기본값 true: 이 컨텍스트 밖의 모달은 항상 활성 화면에 있다.
 */
export const DialogSurfaceContext = createContext(true);

/** isOpen이고 화면이 활성인 동안 이 모달을 활성 목록에 등록한다. 등록 여부(활성)를 돌려준다. */
export function useActiveDialog(dialogRef: RefObject<HTMLElement | null>, isOpen: boolean) {
  const surfaceActive = useContext(DialogSurfaceContext);
  const active = isOpen && surfaceActive;

  // 레이아웃 효과: 열린 커밋 안에서 등록해, 업데이트 재로드 검사가 열린 대화상자를 놓치는 틈을 없앤다.
  useLayoutEffect(() => {
    const element = dialogRef.current;
    if (!active || !element) return;
    return registerActiveDialog(element);
  }, [active, dialogRef]);

  return active;
}
