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
import { hasUnsavedWork } from "./shared/unsavedWork";
import "./styles.css";

// 폼 모델이 알리는 dirty 신호(날짜 시트 같은 사용자 정의 입력 포함)와, 모델 없이 HTML 입력만 가진 폼의 값 변화를
// 함께 본다. 둘 중 하나라도 있으면 저장하지 않은 작업이다.
const pwaFormChangeTracker = createPwaFormChangeTracker();
const isUpdateSafeNow = () =>
  isPwaUpdateSafe({
    hasPendingMutation: hasPendingApiMutation,
    hasUnsavedFormChanges: () => hasUnsavedWork() || pwaFormChangeTracker.hasUnsavedChanges(),
  });

const updateServiceWorker = registerSW({
  immediate: true,
  // 자동 적용도 수동 "지금 업데이트"와 같은 시도 직렬화·안전 검사·활성화 확인을 거친다.
  onNeedRefresh: () => {
    publishPwaStatus("update-ready");
    void requestPwaUpdate({ source: "auto" });
  },
  // 새 버전이 제어를 시작한 순간. 라이브러리 기본값(즉시 location.reload)을 대신해 재로드 직전에 다시 검사한다.
  onNeedReload: handleUpdateControlling,
  onOfflineReady: () => publishPwaStatus("offline-ready"),
  onRegisterError: () => publishPwaStatus("register-error"),
});

setPwaUpdateHandler(updateServiceWorker, isUpdateSafeNow);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PwaStatusBanner />
    <App />
  </StrictMode>
);
