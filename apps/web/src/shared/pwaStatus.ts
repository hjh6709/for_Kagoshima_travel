/**
 * 서비스 워커 수명(등록·대기 중인 업데이트·오프라인 준비)의 현재 상태와 업데이트·재로드의 단일 소유자.
 * 불변식과 상태 전이표: docs/design/PWA_UPDATE_SAFETY.md
 *
 * registerSW 콜백은 React 밖에서 한 번 호출되므로 상태를 모듈에 둔다. 화면(PwaStatusBanner)은 구독해 그릴 뿐이고,
 * 다시 마운트되어도 마지막 이벤트를 되풀이하지 않고 현재 상태만 읽는다. 연결 상태는 여기에 두지 않는다.
 *
 * 업데이트(vite-plugin-pwa 1.3 prompt, workbox-window 7.4, 생성된 sw.js는 {type:"SKIP_WAITING"}에 skipWaiting):
 * - 시도는 하나다. 수동·자동 요청과 재마운트가 같은 시도를 돌려받는다.
 * - 시도는 등록의 waiting 워커를 먼저 확정(대상)하고, 그 대상에게만 SKIP_WAITING을 보내며, 그 대상이 이 페이지의
 *   controller가 될 때만 완료된다. 대상 없음·대상 redundant·전송 실패·전체 시간 초과는 실패이며 다시 시도할 수 있다.
 * - controller 변경은 handleUpdateControlling 한 곳에서 분류한다(라이브러리 onNeedReload도 여기로 온다).
 *   null controller와 제어받지 않던 문서의 첫 claim은 업데이트가 아니다. 현재 시도의 대상이 아닌 새 controller는
 *   외부 활성화(다른 탭, 끝난 시도의 늦은 활성화)이며 로컬 시도의 완료로 세지 않는다. 진행 중인 시도가 없으면
 *   라이브러리 기본 동작처럼 안전할 때 재로드하고, 시도가 진행 중이면 자동 재로드 없이 reload-pending이 된다.
 * - 재로드는 requestReload 한 곳에서만, 직전의 안전 검사를 통과했을 때 한 번 한다. reload-pending 안내는 닫을 수 없어
 *   안전한 재로드 경로가 항상 남는다.
 *
 * 무효화 조건: registerError는 사용자가 닫거나 오프라인 준비가 성공할 때, offlineReady는 닫거나 표시 시간이 지날 때,
 * 대기 중 업데이트 안내는 사용자가 닫을 때(다음 업데이트 이벤트에 다시 알림), reload-pending은 실제 재로드로만 끝난다.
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

type SendSkipWaiting = (target: ServiceWorker) => void | Promise<void>;
type UpdateSafetyCheck = () => boolean;
export type PwaUpdateSource = "manual" | "auto";

/** 적용 시도 전체(등록 조회 → 대상 확정 → 전송 → 대상 활성화)가 이 시간 안에 끝나지 않으면 실패로 본다. */
export const PWA_UPDATE_TIMEOUT_MS = 10_000;

/** 생성된 sw.js가 처리하는 메시지 형식 그대로 확정한 대상에게만 보낸다(workbox messageSkipWaiting과 같은 내용). */
const postSkipWaiting: SendSkipWaiting = (target) => target.postMessage({ type: "SKIP_WAITING" });

const listeners = new Set<() => void>();
let snapshot: PwaSnapshot = {
  update: "idle",
  updateDismissed: false,
  updateNote: null,
  registerError: false,
  offlineReady: false,
};
let sendSkipWaiting: SendSkipWaiting = postSkipWaiting;
let isUpdateSafe: UpdateSafetyCheck | null = null;
let reloadDocument: () => void = () => window.location.reload();
/** 마지막으로 분류한 controller. undefined는 아직 연결 전. */
let knownController: ServiceWorker | null | undefined;
let listeningForControllers = false;
let attemptSeq = 0;
type Attempt = { id: number; promise: Promise<void>; target: ServiceWorker | null };
let attempt: Attempt | null = null;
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
    // 적용 중이거나 이미 새 버전이 제어 중이면 진행 중인 흐름을 되돌리지 않는다.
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

/** 대기 중인 업데이트 안내를 닫는다. 이미 새 버전이 제어 중인 reload-pending은 닫지 않는다(재로드 경로 유지). */
export function dismissPwaUpdate() {
  if (snapshot.update === "idle" || snapshot.update === "reload-pending" || snapshot.updateDismissed) return;
  setSnapshot({ updateDismissed: true });
}

/**
 * 안전 검사(저장하지 않은 작업·활성 대화상자·진행 중인 요청)와 controller 관찰을 연결한다.
 * send는 시험용 주입점이며 기본값은 확정한 대상에게 SKIP_WAITING을 보내는 것이다.
 */
export function setPwaUpdateHandler(
  send?: SendSkipWaiting,
  safety?: UpdateSafetyCheck,
  options: { reload?: () => void } = {},
) {
  sendSkipWaiting = send ?? postSkipWaiting;
  isUpdateSafe = safety ?? null;
  if (options.reload) reloadDocument = options.reload;
  const container = serviceWorkerContainer();
  knownController = container?.controller ?? null;
  if (container?.addEventListener && !listeningForControllers) {
    container.addEventListener("controllerchange", handleUpdateControlling);
    listeningForControllers = true;
  }
}

function requestReload() {
  if (reloadRequested) return;
  reloadRequested = true;
  setSnapshot({ update: "reload-pending", updateNote: null });
  reloadDocument();
}

/** 재로드 직전 검사. 시도를 시작한 뒤 생긴 입력·대화상자·요청도 여기서 막힌다. */
function reloadIfSafe() {
  if (!safeNow()) {
    setSnapshot({ update: "reload-pending", updateDismissed: false, updateNote: "blocked" });
    return;
  }
  requestReload();
}

/**
 * controller 변경을 분류하는 유일한 곳. controllerchange와 라이브러리 onNeedReload가 모두 부른다(멱등).
 * 현재 시도의 대상이 제어하게 된 경우는 그 시도가 스스로 완료하므로 여기서는 아무것도 하지 않는다.
 */
export function handleUpdateControlling() {
  if (knownController === undefined) return;
  const controller = serviceWorkerContainer()?.controller ?? null;
  if (!controller || controller === knownController) return;
  const previous = knownController;
  knownController = controller;
  // 제어받지 않던 문서가 처음 claim된 것은 같은 버전이다.
  if (previous === null) return;
  if (attempt) {
    if (controller === attempt.target) return;
    // 진행 중인 로컬 시도와 무관한 활성화다. 그 시도를 완료로 보지 않고 재로드 경로만 남긴다.
    if (snapshot.update !== "reload-pending") {
      setSnapshot({ update: "reload-pending", updateDismissed: false, updateNote: null });
    }
    return;
  }
  // 다른 탭이 활성화했거나 끝난 시도의 대상이 늦게 활성화됐다. 이 문서는 이전 코드이므로 안전하면 재로드한다.
  reloadIfSafe();
}

/** reload-pending에서 사용자가 "새로고침"을 눌렀다. 남은 작업이 있으면 재로드하지 않는다. */
export function reloadForPwaUpdate() {
  if (snapshot.update !== "reload-pending") return;
  reloadIfSafe();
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
 * 새 버전 적용을 요청한다. 수동("지금 업데이트")과 자동(onNeedRefresh) 모두 이 함수를 쓴다.
 * 저장하지 않은 작업 등이 있으면 적용하지 않는다(수동이면 이유를 알린다). 진행 중인 시도가 있으면 그 시도를 돌려준다.
 * 돌려주는 Promise는 요청이 대상에게 전달되었거나 시도가 그 전에 끝났을 때 처리된다. 완료는 스냅샷으로 관찰한다.
 */
export function requestPwaUpdate({ source = "manual" }: { source?: PwaUpdateSource } = {}): Promise<void> {
  if (attempt) return attempt.promise;
  if (snapshot.update !== "available") return Promise.resolve();
  if (!safeNow()) {
    if (source === "manual") setSnapshot({ updateNote: "blocked" });
    return Promise.resolve();
  }

  setSnapshot({ update: "applying", updateNote: null });
  const abort = new AbortController();
  let markDispatched: () => void = () => {};
  const dispatched = new Promise<void>((resolve) => {
    markDispatched = resolve;
  });
  const record: Attempt = { id: ++attemptSeq, promise: dispatched, target: null };
  attempt = record;
  const isCurrent = () => attempt === record;

  async function activate() {
    const container = serviceWorkerContainer();
    if (!container?.getRegistration) throw new PwaUpdateFailure("unsupported");
    const registration = await container.getRegistration();
    if (abort.signal.aborted) throw new PwaUpdateFailure("aborted");
    const target = registration?.waiting ?? null;
    if (!target) throw new PwaUpdateFailure("no-waiting-worker");
    record.target = target;
    const controlling = waitUntilControlling(container, target, abort.signal);
    controlling.catch(() => {});
    await sendSkipWaiting(target);
    markDispatched();
    await controlling;
  }

  let timer: number | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new PwaUpdateFailure("timeout")), PWA_UPDATE_TIMEOUT_MS);
  });

  void (async () => {
    try {
      await Promise.race([activate(), timedOut]);
      if (isCurrent() && snapshot.update === "applying") reloadIfSafe();
    } catch {
      if (isCurrent() && snapshot.update === "applying") setSnapshot({ update: "available", updateNote: "failed" });
    } finally {
      window.clearTimeout(timer);
      abort.abort();
      if (isCurrent()) attempt = null;
      markDispatched();
    }
  })();
  return dispatched;
}
