import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { hasPendingApiMutation } from "./api/auth";
import { PwaStatusBanner } from "./shared/components/PwaStatusBanner";
import { publishPwaStatus, setPwaUpdateHandler } from "./shared/pwaStatus";
import {
  coordinatePwaUpdate,
  createPwaFormChangeTracker,
  isPwaUpdateSafe,
} from "./shared/pwaUpdateCoordinator";
import "./styles.css";

const pwaFormChangeTracker = createPwaFormChangeTracker();
const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh: () => {
    coordinatePwaUpdate({
      hasPendingMutation: hasPendingApiMutation,
      hasUnsavedFormChanges: pwaFormChangeTracker.hasUnsavedChanges,
      onBlocked: () => publishPwaStatus("update-ready"),
      updateServiceWorker,
    });
  },
  onOfflineReady: () => publishPwaStatus("offline-ready"),
  onRegisterError: () => publishPwaStatus("register-error"),
});

// 수동 "지금 업데이트"도 자동 적용과 같은 안전 검사(저장하지 않은 입력, 진행 중인 요청)를 거친다.
setPwaUpdateHandler(updateServiceWorker, () =>
  isPwaUpdateSafe({
    hasPendingMutation: hasPendingApiMutation,
    hasUnsavedFormChanges: pwaFormChangeTracker.hasUnsavedChanges,
  }),
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PwaStatusBanner />
    <App />
  </StrictMode>
);
