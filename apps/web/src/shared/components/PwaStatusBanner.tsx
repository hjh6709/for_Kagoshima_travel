import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeBlockingSurface } from "../noticeLayout";
import { applyPwaUpdate, subscribePwaStatus, type PwaStatus } from "../pwaStatus";
import { ToastNotification, type ToastMessage } from "./ToastNotification";

type StatusNotice = {
  toast: ToastMessage;
  duration: number;
  actionLabel?: string;
  onAction?: () => void;
};

const OFFLINE_CONFIRMATION_DELAY_MS = 2000;

/**
 * 급하지 않은 알림: 성공 안내이고, 행동 버튼이 없고, 스스로 사라진다.
 * (오프라인 준비 완료, 연결 복구) 모달이나 다른 알림이 떠 있으면 보류했다가
 * 그 표면이 사라진 뒤 처음부터 다시 보여 준다. 업데이트·오류·오프라인 경고는
 * 지금처럼 바로 보여 준다.
 */
export function isDeferrableNotice(notice: StatusNotice) {
  return notice.toast.type === "success" && !notice.actionLabel && notice.duration > 0;
}

const NETWORK_OFFLINE_NOTICE: StatusNotice = {
  toast: {
    id: "network-offline",
    type: "warning",
    title: "인터넷 연결이 끊겼습니다",
    message: "저장된 화면은 볼 수 있지만 검색과 변경 내용 저장은 연결 후 이용해 주세요.",
  },
  duration: 0,
};

function noticeForPwaStatus(status: PwaStatus): StatusNotice {
  switch (status) {
    case "update-ready":
      return {
        toast: {
          id: status,
          type: "info",
          title: "진행 중인 작업이 있습니다",
          message: "저장이나 요청이 끝난 뒤 ‘지금 업데이트’를 눌러 최신 버전을 적용해 주세요.",
        },
        duration: 0,
        actionLabel: "지금 업데이트",
        onAction: () => void applyPwaUpdate(),
      };
    case "register-error":
      return {
        toast: {
          id: status,
          type: "error",
          title: "오프라인 기능을 준비하지 못했습니다",
          message: "인터넷 연결을 확인한 뒤 페이지를 다시 열어 주세요.",
        },
        duration: 5000,
      };
    case "offline-ready":
      return {
        toast: {
          id: status,
          type: "success",
          title: "오프라인 사용 준비 완료",
          message: "연결이 불안정해도 최근에 연 화면을 다시 볼 수 있습니다.",
        },
        duration: 4500,
      };
  }
}

export function PwaStatusBanner() {
  const [notice, setNotice] = useState<StatusNotice | null>(() =>
    navigator.onLine ? null : NETWORK_OFFLINE_NOTICE,
  );
  // 가리는 표면이 있는 동안 보류한 급하지 않은 알림. 가장 최근 것 하나만 유지한다.
  const [deferred, setDeferred] = useState<StatusNotice | null>(null);
  const [surface, setSurface] = useState({ blocked: false, modal: false });
  const blockedRef = useRef(false);
  const offlineTimer = useRef<number | null>(null);
  const hasConfirmedOffline = useRef(!navigator.onLine);

  // 새 알림은 이전 알림을 대체한다(기존 동작). 급하지 않은 알림만 가려질 상황에서 보류한다.
  const present = useCallback((next: StatusNotice) => {
    if (isDeferrableNotice(next) && blockedRef.current) {
      setDeferred(next);
      return;
    }
    setDeferred(null);
    setNotice(next);
  }, []);

  useEffect(() => {
    return subscribeBlockingSurface((state) => {
      blockedRef.current = state.blocked;
      setSurface(state);
    });
  }, []);

  useEffect(() => {
    if (surface.blocked) {
      // 보이던 급하지 않은 알림은 표면이 사라질 때까지 멈췄다가 다시 처음부터 보여 준다.
      if (notice && isDeferrableNotice(notice)) {
        setDeferred(notice);
        setNotice(null);
      }
      return;
    }
    if (deferred) {
      setNotice(deferred);
      setDeferred(null);
    }
  }, [surface.blocked, deferred, notice]);

  useEffect(() => {
    return subscribePwaStatus((status) => {
      if (!navigator.onLine && status === "offline-ready") return;
      present(noticeForPwaStatus(status));
    });
  }, [present]);

  useEffect(() => {
    const handleOffline = () => {
      if (hasConfirmedOffline.current || offlineTimer.current !== null) return;

      offlineTimer.current = window.setTimeout(() => {
        offlineTimer.current = null;
        if (navigator.onLine) return;

        hasConfirmedOffline.current = true;
        present(NETWORK_OFFLINE_NOTICE);
      }, OFFLINE_CONFIRMATION_DELAY_MS);
    };

    const handleOnline = () => {
      if (offlineTimer.current !== null) {
        window.clearTimeout(offlineTimer.current);
        offlineTimer.current = null;
      }

      if (!hasConfirmedOffline.current) return;
      hasConfirmedOffline.current = false;
      present({
        toast: {
          id: `network-restored-${Date.now()}`,
          type: "success",
          title: "인터넷에 다시 연결되었습니다",
          message: "검색과 저장 기능을 다시 사용할 수 있습니다.",
        },
        duration: 3500,
      });
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      if (offlineTimer.current !== null) {
        window.clearTimeout(offlineTimer.current);
      }
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [present]);

  const closeNotice = useCallback(() => setNotice(null), []);

  return (
    <ToastNotification
      toast={notice?.toast ?? null}
      duration={notice?.duration}
      actionLabel={notice?.actionLabel}
      onAction={notice?.onAction}
      onClose={closeNotice}
      // 모달(Bottom Sheet 등)이 열려 있으면 바로 보여야 하는 알림은 위에 띄워
      // 시트의 닫기·확정 버튼을 덮지 않는다.
      placement={surface.modal ? "top" : "bottom"}
      source="pwa"
    />
  );
}
