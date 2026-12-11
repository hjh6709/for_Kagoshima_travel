import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { subscribeModalSurface, useNoticeSlot } from "../noticeLayout";
import { acknowledgePwaUpdate, applyPwaUpdate, subscribePwaStatus } from "../pwaStatus";
import { ToastNotification, type ToastMessage } from "./ToastNotification";

type StatusNotice = {
  toast: ToastMessage;
  duration: number;
  actionLabel?: string;
  onAction?: () => void;
};

const OFFLINE_CONFIRMATION_DELAY_MS = 2000;

const OFFLINE_NOTICE: StatusNotice = {
  toast: {
    id: "network-offline",
    type: "warning",
    title: "인터넷 연결이 끊겼습니다",
    message: "저장된 화면은 볼 수 있지만 검색과 변경 내용 저장은 연결 후 이용해 주세요.",
  },
  duration: 0,
};

const UPDATE_NOTICE: StatusNotice = {
  toast: {
    id: "update-ready",
    type: "info",
    title: "진행 중인 작업이 있습니다",
    message: "저장이나 요청이 끝난 뒤 ‘지금 업데이트’를 눌러 최신 버전을 적용해 주세요.",
  },
  duration: 0,
  actionLabel: "지금 업데이트",
  onAction: () => void applyPwaUpdate(),
};

const REGISTER_ERROR_NOTICE: StatusNotice = {
  toast: {
    id: "register-error",
    type: "error",
    title: "오프라인 기능을 준비하지 못했습니다",
    message: "인터넷 연결을 확인한 뒤 페이지를 다시 열어 주세요.",
  },
  duration: 5000,
};

const OFFLINE_READY_NOTICE: StatusNotice = {
  toast: {
    id: "offline-ready",
    type: "success",
    title: "오프라인 사용 준비 완료",
    message: "연결이 불안정해도 최근에 연 화면을 다시 볼 수 있습니다.",
  },
  duration: 4500,
};

function createRestoredNotice(): StatusNotice {
  return {
    toast: {
      id: `network-restored-${Date.now()}`,
      type: "success",
      title: "인터넷에 다시 연결되었습니다",
      message: "검색과 저장 기능을 다시 사용할 수 있습니다.",
    },
    duration: 3500,
  };
}

const isRestoredNotice = (notice: StatusNotice | null) => notice?.toast.id.startsWith("network-restored") ?? false;

/**
 * 알림의 "상태"다. 무엇이 화면에 보이는지는 여기서 고르는 것이 아니라 `selectNotice`가 정한다.
 *
 * - offline: 지금 연결이 끊겨 있다(현재 조건). 연결이 돌아오면 즉시 거짓이 된다.
 * - updateReady: 새 버전이 대기 중이다(지속 상태). 사용자가 닫거나 적용하기 전까지 유지한다.
 * - feedback: 일시적인 안내 하나(오프라인 준비 완료, 연결 복구, 등록 오류). 가장 최근 것이 이긴다.
 */
export type NoticeState = {
  offline: boolean;
  offlineDismissed: boolean;
  updateReady: boolean;
  feedback: StatusNotice | null;
};

/**
 * 한 번에 한 줄만 보인다. 우선순위(높음 → 낮음):
 * 1) 현재 오프라인 경고  2) 등록 오류  3) 대기 중인 업데이트  4) 일시적인 성공 안내
 * 높은 것에 밀려난 알림은 사라지지 않고 상태에 남아 있다가 다시 보일 때 표시 시간을 처음부터 갖는다.
 * 모달이 열려 있으면 아무것도 그리지 않는다(상태는 유지).
 */
export function selectNotice(state: NoticeState, modalOpen: boolean): StatusNotice | null {
  if (modalOpen) return null;
  if (state.offline && !state.offlineDismissed) return OFFLINE_NOTICE;
  if (state.feedback?.toast.type === "error") return state.feedback;
  if (state.updateReady) return UPDATE_NOTICE;
  return state.feedback;
}

type Action =
  | { type: "update-ready" }
  | { type: "feedback"; notice: StatusNotice }
  | { type: "offline-event" }
  | { type: "offline-confirmed" }
  | { type: "online"; restored: StatusNotice }
  | { type: "dismiss"; notice: StatusNotice };

export function reduceNotice(state: NoticeState, action: Action): NoticeState {
  switch (action.type) {
    case "update-ready":
      return state.updateReady ? state : { ...state, updateReady: true };
    case "feedback":
      return state.feedback === action.notice ? state : { ...state, feedback: action.notice };
    case "offline-event":
      // 다시 끊기는 순간 이전의 "연결 복구" 안내는 더 이상 사실이 아니다.
      return isRestoredNotice(state.feedback) ? { ...state, feedback: null } : state;
    case "offline-confirmed":
      return state.offline ? state : { ...state, offline: true, offlineDismissed: false };
    case "online":
      // 확정된 오프라인이 없었다면(짧은 끊김) 알릴 것이 없다.
      return state.offline ? { ...state, offline: false, offlineDismissed: false, feedback: action.restored } : state;
    case "dismiss":
      if (action.notice === OFFLINE_NOTICE) return { ...state, offlineDismissed: true };
      if (action.notice === UPDATE_NOTICE) return { ...state, updateReady: false };
      return state.feedback === action.notice ? { ...state, feedback: null } : state;
  }
}

export function PwaStatusBanner() {
  const [state, dispatch] = useReducer(reduceNotice, undefined, (): NoticeState => ({
    offline: !navigator.onLine,
    offlineDismissed: false,
    updateReady: false,
    feedback: null,
  }));
  const [modalOpen, setModalOpen] = useState(false);
  const offlineTimer = useRef<number | null>(null);
  const slot = useNoticeSlot();

  useEffect(() => subscribeModalSurface(setModalOpen), []);

  useEffect(() => {
    return subscribePwaStatus((status) => {
      if (status === "update-ready") {
        dispatch({ type: "update-ready" });
      } else if (status === "register-error") {
        dispatch({ type: "feedback", notice: REGISTER_ERROR_NOTICE });
      } else if (navigator.onLine) {
        // 오프라인인 동안의 "오프라인 준비 완료"는 지금 보여 줄 의미가 없다.
        dispatch({ type: "feedback", notice: OFFLINE_READY_NOTICE });
      }
    });
  }, []);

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
      dispatch({ type: "online", restored: createRestoredNotice() });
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

  const shown = selectNotice(state, modalOpen);
  const close = useCallback(() => {
    if (!shown) return;
    if (shown === UPDATE_NOTICE) acknowledgePwaUpdate();
    dispatch({ type: "dismiss", notice: shown });
  }, [shown]);

  if (!slot || !shown) return null;

  return createPortal(
    <ToastNotification
      toast={shown.toast}
      duration={shown.duration}
      actionLabel={shown.actionLabel}
      onAction={shown.onAction}
      onClose={close}
      placement="inline"
    />,
    slot,
  );
}
