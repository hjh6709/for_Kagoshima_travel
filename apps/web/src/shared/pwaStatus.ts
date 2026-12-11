/**
 * 서비스 워커 수명(등록·대기 중인 업데이트·오프라인 준비)의 현재 상태.
 *
 * registerSW 콜백은 React 밖에서 한 번 호출되므로 상태를 모듈에 둔다. 이 모듈이 "현재 사실"의 유일한
 * 소유자이고, 화면(PwaStatusBanner)은 이 상태를 구독해 그릴 뿐이다. 구독자가 다시 마운트되어도 마지막
 * 이벤트를 되풀이하지 않고 현재 상태만 읽는다.
 *
 * 네트워크 연결 상태는 여기에 두지 않는다. 연결 복구는 서비스 워커 등록 결과를 바꾸지 않는다.
 *
 * 무효화 조건(상태가 사라지는 경우):
 * - registerError: 사용자가 닫을 때, 또는 이후 오프라인 준비가 성공해 실제로 해소됐을 때.
 * - update: 활성화 증거(대기 워커 없음 또는 controllerchange)가 있을 때, 또는 사용자가 닫을 때.
 *   "요청을 보냈다"나 "핸들러가 반환했다"만으로는 완료로 보지 않는다.
 * - offlineReady: 사용자가 닫거나 표시 시간이 지나 소비되었을 때.
 */
export type PwaStatus = "offline-ready" | "update-ready" | "register-error";

/** idle: 대기 중인 업데이트 없음. available: 적용 가능. applying: 적용 요청을 처리 중. */
export type PwaUpdatePhase = "idle" | "available" | "applying";
/** blocked: 저장하지 않은 입력/진행 중 요청 때문에 적용하지 않음. failed: 적용을 시도했으나 끝나지 못함. */
export type PwaUpdateNote = "blocked" | "failed" | null;

export type PwaSnapshot = Readonly<{
  update: PwaUpdatePhase;
  updateDismissed: boolean;
  updateNote: PwaUpdateNote;
  registerError: boolean;
  offlineReady: boolean;
}>;

type UpdateServiceWorker = (reloadPage?: boolean) => Promise<void>;
type UpdateSafetyCheck = () => boolean;

/** 적용 요청이 이 시간 안에 끝나지 않으면 실패로 보고 다시 시도할 수 있게 한다. */
export const PWA_UPDATE_TIMEOUT_MS = 10_000;

const listeners = new Set<() => void>();
let snapshot: PwaSnapshot = {
  update: "idle",
  updateDismissed: false,
  updateNote: null,
  registerError: false,
  offlineReady: false,
};
let updateServiceWorker: UpdateServiceWorker | null = null;
let isUpdateSafe: UpdateSafetyCheck | null = null;
let applyAttempt = 0;
let applyInFlight: Promise<void> | null = null;

function setSnapshot(patch: Partial<PwaSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export const getPwaSnapshot = () => snapshot;

export function subscribePwaSnapshot(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishPwaStatus(status: PwaStatus) {
  if (status === "update-ready") {
    // 적용 중에 같은 이벤트가 또 와도 진행 중인 요청을 되돌리지 않는다.
    if (snapshot.update === "applying") return;
    setSnapshot({ update: "available", updateDismissed: false, updateNote: null });
  } else if (status === "register-error") {
    setSnapshot({ registerError: true });
  } else {
    // 오프라인 준비가 끝났다는 것은 이전의 등록 실패가 해소됐다는 실제 증거다.
    setSnapshot({ offlineReady: true, registerError: false });
  }
}

export function dismissPwaRegisterError() {
  if (snapshot.registerError) setSnapshot({ registerError: false });
}

export function consumeOfflineReady() {
  if (snapshot.offlineReady) setSnapshot({ offlineReady: false });
}

/** 사용자가 업데이트 안내를 닫았다. 새 업데이트 이벤트가 오기 전까지 다시 알리지 않는다. */
export function dismissPwaUpdate() {
  if (snapshot.update !== "idle" && !snapshot.updateDismissed) setSnapshot({ updateDismissed: true });
}

/**
 * 업데이트 적용 핸들러와, 수동 적용도 자동 적용과 같은 안전 검사를 거치게 하는 검사 함수를 등록한다.
 */
export function setPwaUpdateHandler(handler: UpdateServiceWorker, safety?: UpdateSafetyCheck) {
  updateServiceWorker = handler;
  isUpdateSafe = safety ?? null;
}

async function hasActivationEvidence() {
  const container = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
  if (!container?.getRegistration) return false;
  try {
    const registration = await container.getRegistration();
    // 등록은 있는데 대기 중인 워커가 없으면 새 워커가 이미 활성화된 것이다.
    return Boolean(registration) && !registration?.waiting;
  } catch {
    return false;
  }
}

/**
 * 사용자가 "지금 업데이트"를 눌렀다. 저장하지 않은 입력이나 진행 중인 요청이 있으면 적용하지 않고 안내만 남긴다.
 * 적용을 시작해도 활성화 증거가 없으면 완료로 기록하지 않아서, 실패하거나 끝나지 않은 시도는 다시 시도할 수 있다.
 */
export function requestPwaUpdate(): Promise<void> {
  if (applyInFlight) return applyInFlight;
  if (snapshot.update !== "available") return Promise.resolve();

  if (isUpdateSafe && !isUpdateSafe()) {
    setSnapshot({ updateNote: "blocked" });
    return Promise.resolve();
  }
  if (!updateServiceWorker) {
    setSnapshot({ updateNote: "failed" });
    return Promise.resolve();
  }

  const attempt = ++applyAttempt;
  const stillCurrent = () => attempt === applyAttempt;
  setSnapshot({ update: "applying", updateNote: null });

  const container = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
  const onControllerChange = () => {
    // 새 워커가 페이지를 제어하기 시작했다. 곧 다시 로드되므로 대기 중인 업데이트는 끝난 것이다.
    if (stillCurrent()) setSnapshot({ update: "idle", updateNote: null });
  };
  container?.addEventListener?.("controllerchange", onControllerChange, { once: true });

  let timer: number | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = window.setTimeout(() => resolve("timeout"), PWA_UPDATE_TIMEOUT_MS);
  });

  applyInFlight = (async () => {
    try {
      const outcome = await Promise.race([updateServiceWorker!(true).then(() => "done" as const), timedOut]);
      if (!stillCurrent()) return;
      if (outcome === "timeout") {
        setSnapshot({ update: "available", updateNote: "failed" });
      } else if (snapshot.update === "applying") {
        const activated = await hasActivationEvidence();
        // 기다리는 사이 controllerchange 등으로 상태가 이미 바뀌었다면 덮어쓰지 않는다.
        if (stillCurrent() && snapshot.update === "applying") {
          setSnapshot({ update: activated ? "idle" : "available" });
        }
      }
    } catch {
      if (stillCurrent()) setSnapshot({ update: "available", updateNote: "failed" });
    } finally {
      window.clearTimeout(timer);
      container?.removeEventListener?.("controllerchange", onControllerChange);
      applyInFlight = null;
    }
  })();
  return applyInFlight;
}
