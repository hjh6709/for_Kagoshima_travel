import { useEffect, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastType = "success" | "error" | "info" | "warning";

export type ToastMessage = {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
};

type ToastNotificationProps = {
  toast: ToastMessage | null;
  onClose: () => void;
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  /** false이면 닫기 버튼을 두지 않는다(사라지면 안전한 다음 행동을 잃는 상태 안내용). */
  dismissible?: boolean;
  /**
   * top: 화면 위에 떠서 일시적으로 알린다(사용자 동작의 결과).
   * inline: 화면 배치 안에 자리를 차지하는 줄. 아래 조작 영역을 가리지 않는다(앱 상태 안내).
   */
  placement?: "top" | "inline";
};

const ICONS: Record<ToastType, ReactNode> = {
  success: <CheckCircle2 size={20} aria-hidden="true" />,
  error: <AlertCircle size={20} aria-hidden="true" />,
  warning: <AlertTriangle size={20} aria-hidden="true" />,
  info: <Info size={20} aria-hidden="true" />,
};

export function ToastNotification({
  toast,
  onClose,
  duration = 4000,
  actionLabel,
  onAction,
  actionDisabled = false,
  dismissible = true,
  placement = "top",
}: ToastNotificationProps) {
  useEffect(() => {
    if (!toast || duration <= 0) return;

    const timer = window.setTimeout(onClose, duration);
    return () => window.clearTimeout(timer);
  }, [toast, duration, onClose]);

  if (!toast) return null;

  const isUrgent = toast.type === "error" || toast.type === "warning";

  return (
    <div className={`toast-viewport toast-viewport-${placement}`}>
      <div
        className={`toast-card toast-${toast.type}`}
        role={isUrgent ? "alert" : "status"}
        aria-live={isUrgent ? "assertive" : "polite"}
      >
        <span className="toast-icon">{ICONS[toast.type]}</span>
        <div className="toast-content">
          {toast.title && <h2>{toast.title}</h2>}
          <p>{toast.message}</p>
          {actionLabel && onAction && (
            <button type="button" className="toast-action" disabled={actionDisabled} onClick={onAction}>
              {actionLabel}
            </button>
          )}
        </div>
        {dismissible && (
          <button type="button" className="toast-close" onClick={onClose} aria-label="알림 닫기">
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
