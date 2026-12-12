import type { ReactNode } from "react";
import { DialogSurfaceContext } from "../activeDialogs";

type RetainedSurfaceProps = {
  /** 지금 사용자에게 보이는 화면인가. */
  active: boolean;
  children: ReactNode;
};

/**
 * 상태를 보존하려고 마운트해 둔 채 숨기는 화면(예: 지도 탭).
 * 숨겨진 동안은 그 안에서 열려 있던 모달을 활성 모달로 세지 않는다. 화면이 다시 보이면 다시 활성이 된다.
 */
export function RetainedSurface({ active, children }: RetainedSurfaceProps) {
  return (
    <div hidden={!active}>
      <DialogSurfaceContext.Provider value={active}>{children}</DialogSurfaceContext.Provider>
    </div>
  );
}
