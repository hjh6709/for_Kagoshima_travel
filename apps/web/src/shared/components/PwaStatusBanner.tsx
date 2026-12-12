import { useCallback, useEffect, useReducer, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useHasActiveDialog } from "../activeDialogs";
import { useNoticeSlot } from "../noticeLayout";
import {
  consumeOfflineReady,
  dismissPwaRegisterError,
  dismissPwaUpdate,
  reloadForPwaUpdate,
  getPwaSnapshot,
  requestPwaUpdate,
  subscribePwaSnapshot,
  type PwaSnapshot,
} from "../pwaStatus";
import { ToastNotification, type ToastMessage } from "./ToastNotification";

type NoticeKind = "offline" | "register-error" | "update" | "offline-ready" | "restored";

type StatusNotice = {
  kind: NoticeKind;
  toast: ToastMessage;
  duration: number;
  actionLabel?: string;
  actionDisabled?: boolean;
  dismissible?: boolean;
  onAction?: () => void;
};

const OFFLINE_CONFIRMATION_DELAY_MS = 2000;

const OFFLINE_NOTICE: StatusNotice = {
  kind: "offline",
  toast: {
    id: "network-offline",
    type: "warning",
    title: "인터넷 연결이 끊겼습니다",
    message: "저장된 화면은 볼 수 있지만 검색과 변경 내용 저장은 연결 후 이용해 주세요.",
  },
  duration: 0,
};

// 등록 실패는 사용자가 닫거나 오프라인 준비가 실제로 성공할 때까지 남긴다. 시간으로 사라지지 않는다.
const REGISTER_ERROR_NOTICE: StatusNotice = {
  kind: "register-error",
  toast: {
    id: "register-error",
    type: "error",
    title: "오프라인 기능을 준비하지 못했습니다",
    message: "인터넷 연결을 확인한 뒤 페이지를 다시 열어 주세요.",
  },
  duration: 0,
};

const OFFLINE_READY_NOTICE: StatusNotice = {
  kind: "offline-ready",
  toast: {
    id: "offline-ready",
    type: "success",
    title: "오프라인 사용 준비 완료",
    message: "연결이 불안정해도 최근에 연 화면을 다시 볼 수 있습니다.",
  },
  duration: 4500,
};

const UPDATE_MESSAGES = {
  default: "저장이나 요청이 끝난 뒤 ‘지금 업데이트’를 눌러 최신 버전을 적용해 주세요.",
  applying: "새 버전을 적용하는 중입니다.",
  blocked: "저장하지 않은 입력이나 진행 중인 요청이 남아 있어 적용하지 않았습니다. 마친 뒤 다시 눌러 주세요.",
  failed: "업데이트를 적용하지 못했습니다. 잠시 후 다시 시도해 주세요.",
} as const;

// 새 버전이 이미 이 페이지를 제어하지만 문서는 이전 코드인 상태. 재로드는 작업을 마친 뒤에만 한다.
const RELOAD_MESSAGES = {
  default: "새로고침하면 최신 버전이 적용됩니다.",
  blocked: "저장하지 않은 입력이나 진행 중인 요청이 남아 있어 새로고침하지 않았습니다. 저장하거나 취소한 뒤 다시 눌러 주세요.",
} as const;

function createUpdateNotice(snapshot: PwaSnapshot): StatusNotice {
  if (snapshot.update === "reload-pending") {
    const blocked = snapshot.updateNote === "blocked";
    return {
      kind: "update",
      toast: {
        id: "update-ready",
        type: blocked ? "warning" : "info",
        title: "새 버전이 준비됐습니다",
        message: blocked ? RELOAD_MESSAGES.blocked : RELOAD_MESSAGES.default,
      },
      duration: 0,
      actionLabel: "새로고침",
      // 새 버전이 이미 이 페이지를 제어한다. 닫으면 앱 안에서 안전한 재로드 경로를 잃으므로 닫기를 두지 않는다.
      dismissible: false,
      onAction: reloadForPwaUpdate,
    };
  }
  const applying = snapshot.update === "applying";
  const message = applying
    ? UPDATE_MESSAGES.applying
    : snapshot.updateNote
      ? UPDATE_MESSAGES[snapshot.updateNote]
      : UPDATE_MESSAGES.default;
  return {
    kind: "update",
    toast: {
      id: "update-ready",
      type: snapshot.updateNote ? "warning" : "info",
      title: snapshot.updateNote === "failed" ? "업데이트를 마치지 못했습니다" : "진행 중인 작업이 있습니다",
      message,
    },
    duration: 0,
    actionLabel: "지금 업데이트",
    actionDisabled: applying,
    onAction: () => void requestPwaUpdate(),
  };
}

// 같은 복구 안내는 같은 객체를 돌려줘 다시 그려도 표시 시간 타이머가 처음부터 시작되지 않게 한다.
let lastRestored: StatusNotice | null = null;

function createRestoredNotice(id: string): StatusNotice {
  if (lastRestored?.toast.id === id) return lastRestored;
  lastRestored = {
    kind: "restored",
    toast: {
      id,
      type: "success",
      title: "인터넷에 다시 연결되었습니다",
      message: "검색과 저장 기능을 다시 사용할 수 있습니다.",
    },
    duration: 3500,
  };
  return lastRestored;
}

/**
 * 네트워크 연결 상태. 서비스 워커 수명(`pwaStatus`)과 별개이며, 연결 복구는 등록 결과를 바꾸지 않는다.
 * - offline: 확정된 오프라인(끊김이 잠깐이 아니라는 것을 지연 후 확인한 상태). 연결이 돌아오면 즉시 거짓이 된다.
 * - restored: 방금 복구됐다는 일시 안내의 식별자. 다시 끊기면 더 이상 사실이 아니므로 즉시 버린다.
 */
export type ConnectivityState = {
  offline: boolean;
  offlineDismissed: boolean;
  restoredId: string | null;
};

type ConnectivityAction =
  | { type: "offline-event" }
  | { type: "offline-confirmed" }
  | { type: "online"; restoredId: string }
  | { type: "dismiss-offline" }
  | { type: "dismiss-restored" };

export function reduceConnectivity(state: ConnectivityState, action: ConnectivityAction): ConnectivityState {
  switch (action.type) {
    case "offline-event":
      return state.restoredId === null ? state : { ...state, restoredId: null };
    case "offline-confirmed":
      return state.offline ? state : { ...state, offline: true, offlineDismissed: false };
    case "online":
      // 확정된 오프라인이 없었다면(짧은 끊김) 알릴 것이 없다.
      return state.offline ? { offline: false, offlineDismissed: false, restoredId: action.restoredId } : state;
    case "dismiss-offline":
      return state.offlineDismissed ? state : { ...state, offlineDismissed: true };
    case "dismiss-restored":
      return state.restoredId === null ? state : { ...state, restoredId: null };
  }
}

/**
 * 한 번에 한 줄만 보인다. 우선순위(높음 → 낮음):
 * 1) 현재 오프라인 경고  2) 등록 오류  3) 대기 중인 업데이트  4) 일시적인 성공 안내(연결 복구, 오프라인 준비 완료)
 * 높은 것에 밀려난 알림은 사라지지 않고 상태에 남아 있다가 다시 보일 때 표시 시간을 처음부터 갖는다.
 * 모달이 열려 있으면 아무것도 그리지 않는다(상태는 유지).
 */
export function selectNotice(
  pwa: PwaSnapshot,
  connectivity: ConnectivityState,
  modalOpen: boolean,
): StatusNotice | null {
  if (modalOpen) return null;
  if (connectivity.offline && !connectivity.offlineDismissed) return OFFLINE_NOTICE;
  if (pwa.registerError) return REGISTER_ERROR_NOTICE;
  if (pwa.update !== "idle" && !pwa.updateDismissed) return createUpdateNotice(pwa);
  if (connectivity.restoredId) return createRestoredNotice(connectivity.restoredId);
  if (pwa.offlineReady && !connectivity.offline) return OFFLINE_READY_NOTICE;
  return null;
}

function useConnectivity() {
  const [state, dispatch] = useReducer(
    reduceConnectivity,
    undefined,
    (): ConnectivityState => ({ offline: !navigator.onLine, offlineDismissed: false, restoredId: null }),
  );
  const offlineTimer = useRef<number | null>(null);

  useEffect(() => {
    const handleOffline = () => {
      dispatch({ type: "offline-event" });
      if (offlineTimer.current !== null) return;

      offlineTimer.current = window.setTimeout(() => {
        offlineTimer.current = null;
        if (navigator.onLine) return;
        dispatch({ type: "offline-confirmed" });
      }, OFFLINE_CONFIRMATION_DELAY_MS);
    };

    const handleOnline = () => {
      if (offlineTimer.current !== null) {
        window.clearTimeout(offlineTimer.current);
        offlineTimer.current = null;
      }
      dispatch({ type: "online", restoredId: `network-restored-${Date.now()}` });
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      if (offlineTimer.current !== null) {
        window.clearTimeout(offlineTimer.current);
        offlineTimer.current = null;
      }
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  return [state, dispatch] as const;
}

export function PwaStatusBanner() {
  const pwa = useSyncExternalStore(subscribePwaSnapshot, getPwaSnapshot, getPwaSnapshot);
  const [connectivity, dispatchConnectivity] = useConnectivity();
  const modalOpen = useHasActiveDialog();
  const slot = useNoticeSlot();

  // 오프라인인 동안 도착한 "오프라인 사용 준비 완료"는 지금 보여 줄 의미가 없으므로 소비한다.
  useEffect(() => {
    if (connectivity.offline && pwa.offlineReady) consumeOfflineReady();
  }, [connectivity.offline, pwa.offlineReady]);

  const shown = selectNotice(pwa, connectivity, modalOpen);
  const shownKind = shown?.kind;
  const close = useCallback(() => {
    switch (shownKind) {
      case "offline":
        dispatchConnectivity({ type: "dismiss-offline" });
        break;
      case "restored":
        dispatchConnectivity({ type: "dismiss-restored" });
        break;
      case "register-error":
        dismissPwaRegisterError();
        break;
      case "update":
        dismissPwaUpdate();
        break;
      case "offline-ready":
        consumeOfflineReady();
        break;
    }
  }, [dispatchConnectivity, shownKind]);

  if (!slot || !shown) return null;

  return createPortal(
    <ToastNotification
      toast={shown.toast}
      duration={shown.duration}
      actionLabel={shown.actionLabel}
      actionDisabled={shown.actionDisabled}
      dismissible={shown.dismissible}
      onAction={shown.onAction}
      onClose={close}
      placement="inline"
    />,
    slot,
  );
}
