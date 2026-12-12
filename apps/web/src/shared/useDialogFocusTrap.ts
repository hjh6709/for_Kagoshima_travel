import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isTopActiveDialog, useActiveDialog } from "./activeDialogs";

type DialogFocusTrapOptions = {
  isOpen: boolean;
  onClose: () => void;
  dialogRef: RefObject<HTMLElement | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
};

const FOCUSABLE_SELECTOR = "button, [href], [tabindex]:not([tabindex='-1'])";

/**
 * 모달과 바텀 시트가 공유하는 키보드 접근성 규칙.
 * 열리면 지정한 요소로 포커스를 옮기고, Escape로 닫고, Tab을 안에서 순환시키며,
 * 닫힐 때 원래 포커스를 되돌린다.
 *
 * 두 가지 수명을 구분한다.
 * - 열림(isOpen): 열릴 때의 포커스를 기억했다가 닫힐 때(또는 사라질 때) 되돌린다.
 * - 활성(열림 + 속한 화면이 보임): 이때만 활성 모달로 등록되어 Tab 순환·Escape를 처리한다.
 *   보존된 숨은 화면의 모달은 열린 채로 남아도 활성이 아니며, 화면이 다시 보이면 다시 활성이 된다.
 */
export function useDialogFocusTrap({
  isOpen,
  onClose,
  dialogRef,
  initialFocusRef,
}: DialogFocusTrapOptions) {
  const active = useActiveDialog(dialogRef, isOpen);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previouslyFocused.current?.focus();
      previouslyFocused.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!active) return;
    initialFocusRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopActiveDialog(dialogRef.current)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [active, dialogRef, initialFocusRef]);
}
