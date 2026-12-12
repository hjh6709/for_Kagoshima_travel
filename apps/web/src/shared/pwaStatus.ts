/**
 * 서비스 워커 수명(등록·대기 중인 업데이트·오프라인 준비)의 현재 상태.
 *
 * registerSW 콜백은 React 밖에서 한 번 호출되므로 상태를 모듈에 둔다. 이 모듈이 "현재 사실"의 유일한
 * 소유자이고, 화면(PwaStatusBanner)은 이 상태를 구독해 그릴 뿐이다. 구독자가 다시 마운트되어도 마지막
 * 이벤트를 되풀이하지 않고 현재 상태만 읽는다.
 *
 * 네트워크 연결 상태는 여기에 두지 않는다. 연결 복구는 서비스 워커 등록 결과를 바꾸지 않는다.
 *
 * 업데이트 수명(vite-plugin-pwa 1.3 registerType "prompt" + workbox-window 7.4 기준):
 * - available: 새 워커가 waiting 상태다(onNeedRefresh).
 * - applying: 적용 시도 한 건이 진행 중이다. 시도는 시작할 때의 waiting 워커(대상)를 붙잡고, 그 대상이 이
 *   페이지의 controller가 되는 것을 확인할 때까지 끝나지 않는다. 핸들러(updateServiceWorker)는 skipWaiting
 *   메시지를 보낸 뒤 바로 반환하므로 반환은 완료가 아니다. 등록 조회·메시지 전송·활성화 관찰 전체에 시간 제한을
 *   둔다. 진행 중에는 수동 클릭·자동 이벤트·재마운트가 모두 같은 시도를 돌려받는다.
 * - reload-pending: 새 버전이 이 페이지를 제어하지만 문서는 아직 이전 코드다. 실제 재로드 직전에 저장하지 않은
 *   작업과 진행 중인 요청을 다시 확인하고, 남아 있으면 재로드하지 않고 사용자가 마친 뒤 누르도록 기다린다.
 * - 실패(시간 초과, 대상이 다른 워커로 대체되어 redundant, 대기 워커 없음, 메시지 전송 실패)는 available로
 *   돌아가 다시 시도할 수 있다. null controller나 대상이 아닌 워커의 controllerchange는 활성화 증거가 아니다.
 *
 * 무효화 조건(상태가 사라지는 경우):
 * - registerError: 사용자가 닫을 때, 또는 이후 오프라인 준비가 성공해 실제로 해소됐을 때.
 * - update: 실제 재로드로 문서가 바뀔 때, 또는 사용자가 닫을 때(새 업데이트 이벤트가 오면 다시 알린다).
 * - offlineReady: 사용자가 닫거나 표시 시간이 지나 소비되었을 때.
 */
export type PwaStatus = "offline-ready" | "update-ready" | "register-error";

/** idle: 대기 중인 업데이트 없음. available: 적용 가능. applying: 적용 시도 진행 중. reload-pending: 새 버전이 제어 중이며 재로드 대기. */
export type PwaUpdatePhase = "idle" | "available" | "applying" | "reload-pending";
/** blocked: 저장하지 않은 입력/진행 중 요청 때문에 적용·재로드하지 않음. failed: 적용을 시도했으나 끝나지 못함. */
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
export type PwaUpdateSource = "manual" | "auto";

/** 적용 시도 전체(등록 조회 → 메시지 전송 → 대상 활성화 관찰)가 이 시간 안에 끝나지 않으면 실패로 본다. */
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
let reloadDocument: () => void = () => window.location.reload();
/** 핸들러를 등록할 때 이 페이지를 제어하던 워커. 이후 다른 non-null 워커가 제어하면 새 버전이 활성화된 것이다. */
let initialController: ServiceWorker | null = null;
let attemptSeq = 0;
let attempt: { id: number; promise: Promise<void> } | null = null;
let reloadRequested = false;

function setSnapshot(patch: Partial<PwaSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

function serviceWorkerContainer(): ServiceWorkerContainer | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
}

const safeNow = () => !isUpdateSafe || isUpdateSafe();

export const getPwaSnapshot = () => snapshot;

export function subscribePwaSnapshot(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishPwaStatus(status: PwaStatus) {
  if (status === "update-ready") {
    // 적용 중이거나 이미 새 버전이 제어 중이면 같은 이벤트가 또 와도 진행 중인 흐름을 되돌리지 않는다.
    if (snapshot.update === "applying" || snapshot.update === "reload-pending") return;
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
 * 업데이트 적용 핸들러와 안전 검사(저장하지 않은 작업·진행 중인 요청)를 등록한다.
 * 자동·수동 적용과 실제 재로드가 모두 이 검사와 같은 시도 직렬화를 거친다.
 */
export function setPwaUpdateHandler(
  handler: UpdateServiceWorker,
  safety?: UpdateSafetyCheck,
  options: { reload?: () => void } = {},
) {
  updateServiceWorker = handler;
  isUpdateSafe = safety ?? null;
  if (options.reload) reloadDocument = options.reload;
  initialController = serviceWorkerContainer()?.controller ?? null;
}

function requestReload() {
  if (reloadRequested) return;
  reloadRequested = true;
  setSnapshot({ update: "reload-pending", updateNote: null });
  reloadDocument();
}

/**
 * 새 버전이 이 페이지를 제어하기 시작했다(registerSW onNeedReload, 또는 적용 시도의 활성화 확인).
 * 재로드 직전에 안전 검사를 다시 한다. 시도를 시작한 뒤 입력이나 요청이 생겼을 수 있기 때문이다.
 */
export function handleUpdateControlling() {
  // controller가 사라진 것은 새 버전이 활성화된 증거가 아니다.
  if (!serviceWorkerContainer()?.controller) return;
  if (!safeNow()) {
    setSnapshot({ update: "reload-pending", updateDismissed: false, updateNote: "blocked" });
    return;
  }
  requestReload();
}

/** reload-pending에서 사용자가 "새로고침"을 눌렀다. 남은 작업이 있으면 재로드하지 않는다. */
export function reloadForPwaUpdate() {
  if (snapshot.update !== "reload-pending") return;
  if (!safeNow()) {
    setSnapshot({ updateNote: "blocked" });
    return;
  }
  requestReload();
}

class PwaUpdateFailure extends Error {}

/** 대상 워커가 이 페이지의 controller가 될 때까지 기다린다. 대상이 redundant가 되면(대체·설치 실패) 실패다. */
function waitUntilControlling(container: ServiceWorkerContainer, target: ServiceWorker, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      container.removeEventListener("controllerchange", check);
      target.removeEventListener?.("statechange", check);
      signal.removeEventListener("abort", cleanup);
    };
    function check() {
      if (container.controller && container.controller === target) {
        cleanup();
        resolve();
      } else if (target.state === "redundant") {
        cleanup();
        reject(new PwaUpdateFailure("superseded"));
      }
    }
    container.addEventListener("controllerchange", check);
    target.addEventListener?.("statechange", check);
    signal.addEventListener("abort", cleanup);
    check();
  });
}

/**
 * skipWaiting 요청을 보내고, 그 요청이 향하는 대상 워커가 이 페이지를 제어할 때까지 기다린다.
 * 요청은 registerSW가 보관한 등록의 waiting 워커로 가므로 같은 등록에서 대상을 확인한다.
 */
async function activateWaitingWorker(signal: AbortSignal, onDispatched: () => void) {
  const container = serviceWorkerContainer();
  if (!container?.getRegistration) throw new PwaUpdateFailure("unsupported");
  const sent = updateServiceWorker!(true);
  sent.catch(() => {});
  const registration = await container.getRegistration();
  if (signal.aborted) throw new PwaUpdateFailure("aborted");
  let target = registration?.waiting ?? null;
  if (!target) {
    // 대기 워커가 이미 없다. 다른 non-null 워커가 등록의 active로 바뀌어 있을 때만 그 워커를 대상으로 본다
    // (요청 직후 이미 활성화됐거나 이전 시도가 늦게 끝난 경우). 기존 활성 워커가 그대로면 활성화가 아니다.
    const active = registration?.active ?? null;
    if (active && active !== initialController) target = active;
    else throw new PwaUpdateFailure("no-waiting-worker");
  }
  const controlling = waitUntilControlling(container, target, signal);
  controlling.catch(() => {});
  await sent;
  onDispatched();
  await controlling;
}

/**
 * 새 버전 적용을 요청한다. 수동("지금 업데이트")과 자동(onNeedRefresh) 모두 이 함수를 쓴다.
 * 저장하지 않은 작업이나 진행 중인 요청이 있으면 적용하지 않는다(수동이면 이유를 알린다).
 * 진행 중인 시도가 있으면 새 요청을 보내지 않고 그 시도를 돌려준다.
 *
 * 돌려주는 Promise는 요청이 서비스 워커에 전달되었거나 시도가 그 전에 끝났을 때 처리된다. 활성화·재로드 같은
 * 완료 여부는 Promise가 아니라 스냅샷(update)으로 관찰한다. 전달 이후에도 시도는 대상 활성화나 실패·시간 초과까지
 * 유지되므로 그동안의 요청은 같은 시도로 합쳐진다.
 */
export function requestPwaUpdate({ source = "manual" }: { source?: PwaUpdateSource } = {}): Promise<void> {
  if (attempt) return attempt.promise;
  if (snapshot.update !== "available") return Promise.resolve();

  if (!safeNow()) {
    if (source === "manual") setSnapshot({ updateNote: "blocked" });
    return Promise.resolve();
  }
  if (!updateServiceWorker) {
    setSnapshot({ updateNote: "failed" });
    return Promise.resolve();
  }

  const id = ++attemptSeq;
  const isCurrent = () => attempt?.id === id;
  setSnapshot({ update: "applying", updateNote: null });

  const abort = new AbortController();
  let timer: number | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new PwaUpdateFailure("timeout")), PWA_UPDATE_TIMEOUT_MS);
  });

  let markDispatched: () => void = () => {};
  const dispatched = new Promise<void>((resolve) => {
    markDispatched = resolve;
  });

  void (async () => {
    try {
      await Promise.race([activateWaitingWorker(abort.signal, markDispatched), timedOut]);
      // 대상이 이 페이지를 제어한다. onNeedReload가 먼저 처리했다면 상태가 이미 바뀌어 있다.
      if (isCurrent() && snapshot.update === "applying") handleUpdateControlling();
    } catch {
      if (isCurrent() && snapshot.update === "applying") setSnapshot({ update: "available", updateNote: "failed" });
    } finally {
      window.clearTimeout(timer);
      abort.abort();
      if (isCurrent()) attempt = null;
      markDispatched();
    }
  })();
  attempt = { id, promise: dispatched };
  return dispatched;
}
