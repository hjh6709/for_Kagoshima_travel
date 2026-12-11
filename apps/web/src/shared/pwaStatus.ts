export type PwaStatus = "offline-ready" | "update-ready" | "register-error";

type PwaStatusListener = (status: PwaStatus) => void;
type UpdateServiceWorker = (reloadPage?: boolean) => Promise<void>;

const listeners = new Set<PwaStatusListener>();
// 새 구독자에게 다시 알려 줄 상태. "업데이트 대기"는 지속 상태라 일시 안내와 따로 기억한다.
// (하나의 latestStatus만 두면 뒤늦게 발생한 오프라인 준비 완료가 업데이트 대기를 지운다.)
let updatePending = false;
let latestTransient: Exclude<PwaStatus, "update-ready"> | null = null;
let updateServiceWorker: UpdateServiceWorker | null = null;

export function publishPwaStatus(status: PwaStatus) {
  if (status === "update-ready") {
    updatePending = true;
  } else {
    latestTransient = status;
  }
  listeners.forEach((listener) => listener(status));
}

/** 사용자가 업데이트 안내를 닫았거나 적용을 시작했다. 이후 새 구독자에게 다시 알리지 않는다. */
export function acknowledgePwaUpdate() {
  updatePending = false;
}

export function subscribePwaStatus(listener: PwaStatusListener) {
  listeners.add(listener);

  if (updatePending) {
    listener("update-ready");
  }
  if (latestTransient) {
    listener(latestTransient);
  }

  return () => {
    listeners.delete(listener);
  };
}

export function setPwaUpdateHandler(handler: UpdateServiceWorker) {
  updateServiceWorker = handler;
}

export function applyPwaUpdate() {
  acknowledgePwaUpdate();
  return updateServiceWorker?.(true);
}
