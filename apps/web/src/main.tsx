import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { hasPendingApiMutation } from "./api/auth";
import { PwaStatusBanner } from "./shared/components/PwaStatusBanner";
import {
  handleUpdateControlling,
  publishPwaStatus,
  requestPwaUpdate,
  setPwaUpdateHandler,
} from "./shared/pwaStatus";
import { createPwaFormChangeTracker, isPwaUpdateSafe } from "./shared/pwaUpdateCoordinator";
import { hasActiveDialog } from "./shared/activeDialogs";
import { hasUnsavedWork } from "./shared/unsavedWork";
import "./styles.css";

// 재로드해도 되는가를 판정하는 유일한 함수(docs/design/PWA_UPDATE_SAFETY.md).
// - 폼 모델이 있는 폼은 모델이 dirty를 소유한다(unsavedWork).
// - 모델이 없는 폼(로그인·가입·계정)은 data-unsaved-fallback으로 표시한 폼만 HTML 값 추적기가 소유한다.
// - 열린 대화상자 안의 확정 전 입력(날짜 시트 등)은 활성 대화상자 경계로 보호한다. 숨은 대화상자는 활성이 아니다.
const pwaFormChangeTracker = createPwaFormChangeTracker();
const isUpdateSafeNow = () =>
  !hasActiveDialog() &&
  isPwaUpdateSafe({
    hasPendingMutation: hasPendingApiMutation,
    hasUnsavedFormChanges: () => hasUnsavedWork() || pwaFormChangeTracker.hasUnsavedChanges(),
  });

registerSW({
  immediate: true,
  // 자동 적용도 수동 "지금 업데이트"와 같은 시도 직렬화·안전 검사·활성화 확인을 거친다.
  onNeedRefresh: () => {
    publishPwaStatus("update-ready");
    void requestPwaUpdate({ source: "auto" });
  },
  // 라이브러리의 무조건 location.reload()를 막고, controller를 대상 워커 기준으로 분류하는 한 곳으로 보낸다.
  onNeedReload: handleUpdateControlling,
  onOfflineReady: () => publishPwaStatus("offline-ready"),
  onRegisterError: () => publishPwaStatus("register-error"),
});

// 적용 요청은 확정한 대상 워커에게 직접 보낸다(라이브러리 updateServiceWorker는 보낼 대상을 고를 수 없다).
setPwaUpdateHandler(undefined, isUpdateSafeNow);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PwaStatusBanner />
    <App />
  </StrictMode>
);
