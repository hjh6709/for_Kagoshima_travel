import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// pwaStatus와 활성 모달 목록은 상태를 모듈 전역에 기억하므로 테스트마다 새로 불러온다.
let openModal: () => { close: () => void };

async function loadModules() {
  vi.resetModules();
  const status = await import("../pwaStatus");
  const dialogs = await import("../activeDialogs");
  const banner = await import("./PwaStatusBanner");
  openModal = () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    const unregister = dialogs.registerActiveDialog(dialog);
    return {
      close: () => {
        unregister();
        dialog.remove();
      },
    };
  };
  return {
    ...status,
    registerActiveDialog: dialogs.registerActiveDialog,
    PwaStatusBanner: banner.PwaStatusBanner,
    selectNotice: banner.selectNotice,
    reduceConnectivity: banner.reduceConnectivity,
  };
}

const READY = "오프라인 사용 준비 완료";
const OFFLINE = "인터넷 연결이 끊겼습니다";
const RESTORED = "인터넷에 다시 연결되었습니다";
const UPDATE = "지금 업데이트";
const REGISTER_ERROR = "오프라인 기능을 준비하지 못했습니다";

function mountFrame({ withTabs = true } = {}) {
  const frame = document.createElement("section");
  frame.className = "phone-frame";
  frame.innerHTML = `<div class="content"></div>${withTabs ? '<nav class="bottom-tabs"></nav>' : ""}`;
  document.body.appendChild(frame);
  return frame;
}

// 구독 콜백과 React 상태 갱신을 모두 흘려보낸다.
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function closeModal(modal: { close: () => void }) {
  modal.close();
  await flush();
}

async function setOnline(value: boolean) {
  const spy = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(value);
  return spy;
}

describe("PwaStatusBanner", () => {
  let online: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    document.body.innerHTML = "";
    mountFrame();
    online = null;
  });

  afterEach(() => {
    cleanup();
    online?.mockRestore();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  async function setup() {
    const modules = await loadModules();
    render(<modules.PwaStatusBanner />);
    await flush();
    return modules;
  }

  async function goOffline() {
    online = await setOnline(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
      vi.advanceTimersByTime(2000);
    });
  }

  function goOnline() {
    online?.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  }

  describe("배치", () => {
    it("알림은 떠 있지 않고 본문과 하단 탭 사이의 줄에 놓인다", async () => {
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));

      const notice = screen.getByText(READY).closest(".toast-viewport");
      expect(notice).toHaveClass("toast-viewport-inline");
      const slot = notice!.parentElement!;
      expect(slot).toHaveClass("notice-slot");
      const frame = slot.parentElement!;
      expect(Array.from(frame.children).map((child) => child.className)).toEqual(["content", "notice-slot", "bottom-tabs"]);
      expect(screen.getByRole("status")).toBeInTheDocument();
    });

    it("하단 탭이 없는 화면에서는 프레임 맨 아래에 놓인다", async () => {
      document.body.innerHTML = "";
      mountFrame({ withTabs: false });
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));
      const frame = document.querySelector(".phone-frame")!;
      expect(frame.lastElementChild).toHaveClass("notice-slot");
    });

    it("프레임이 나중에 생기면 그때 보여 준다", async () => {
      document.body.innerHTML = "";
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();

      act(() => {
        mountFrame();
      });
      await flush();
      expect(screen.getByText(READY)).toBeInTheDocument();
    });

    it("화면이 바뀌어 프레임이 새로 만들어져도 알림이 새 프레임으로 따라간다", async () => {
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();

      act(() => {
        document.querySelector(".phone-frame")!.remove();
        mountFrame();
      });
      await flush();
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
      expect(document.querySelectorAll(".notice-slot")).toHaveLength(1);
    });
  });

  describe("일시적인 성공 안내", () => {
    it("정해진 시간이 지나면 사라진다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));
      expect(screen.getByText(READY)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(4499));
      expect(screen.getByText(READY)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(2));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("닫기 버튼으로 닫는다", async () => {
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));
      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("오프라인인 동안의 오프라인 준비 완료는 보여 주지 않는다", async () => {
      online = await setOnline(false);
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
      expect(screen.getByText(OFFLINE)).toBeInTheDocument();
    });
  });

  describe("모달", () => {
    it("모달이 열려 있는 동안에는 어떤 알림도 그리지 않고 닫으면 보인다", async () => {
      const { publishPwaStatus } = await setup();
      const modal = openModal();
      await flush();
      act(() => publishPwaStatus("offline-ready"));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
      expect(screen.queryByRole("status")).not.toBeInTheDocument();

      await closeModal(modal);
      expect(screen.getByText(READY)).toBeInTheDocument();
    });

    it("보이던 안내는 모달이 열리면 멈췄다가 닫은 뒤 표시 시간을 처음부터 다시 갖는다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("offline-ready"));
      act(() => vi.advanceTimersByTime(3000));

      const modal = openModal();
      await flush();
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(60_000));

      await closeModal(modal);
      expect(screen.getByText(READY)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(4499));
      expect(screen.getByText(READY)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(2));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("업데이트 알림도 모달 밖에 조작 요소를 남기지 않고 닫은 뒤 나타난다", async () => {
      const { publishPwaStatus } = await setup();
      const modal = openModal();
      await flush();
      act(() => publishPwaStatus("update-ready"));
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
      expect(document.querySelectorAll("button")).toHaveLength(0);

      await closeModal(modal);
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
    });

    it("모달이 여러 번 열고 닫혀도 알림 상태는 그대로다", async () => {
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      for (let i = 0; i < 3; i++) {
        const modal = openModal();
        await flush();
        expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
        await closeModal(modal);
        expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
      }
    });
  });

  describe("업데이트 대기(지속 상태)", () => {
    it("자동으로 사라지지 않고 닫기 전까지 유지된다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      act(() => vi.advanceTimersByTime(10 * 60_000));
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
    });

    it("모달 중 업데이트 → 뒤이은 오프라인 준비 완료 → 모달 닫기: 업데이트 행동이 유지된다", async () => {
      const { publishPwaStatus } = await setup();
      const modal = openModal();
      await flush();
      act(() => publishPwaStatus("update-ready"));
      act(() => publishPwaStatus("offline-ready"));

      await closeModal(modal);
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("모달 중 오프라인 준비 완료 → 뒤이은 업데이트 → 모달 닫기: 업데이트 행동이 먼저 보인다", async () => {
      const { publishPwaStatus } = await setup();
      const modal = openModal();
      await flush();
      act(() => publishPwaStatus("offline-ready"));
      act(() => publishPwaStatus("update-ready"));

      await closeModal(modal);
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("모달이 없을 때도 어느 순서로든 성공 안내가 업데이트를 대체하지 않는다", async () => {
      const first = await setup();
      act(() => first.publishPwaStatus("update-ready"));
      act(() => first.publishPwaStatus("offline-ready"));
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
      cleanup();

      const second = await setup();
      act(() => second.publishPwaStatus("offline-ready"));
      act(() => second.publishPwaStatus("update-ready"));
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
    });

    it("업데이트를 닫으면 밀려 있던 성공 안내가 처음부터 보이고 유실되지 않는다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      act(() => publishPwaStatus("offline-ready"));
      act(() => vi.advanceTimersByTime(30_000));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
      expect(screen.getByText(READY)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(4501));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("같은 이벤트가 반복되어도 알림은 하나이고 표시 시간이 늘어나지 않는다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => {
        publishPwaStatus("update-ready");
        publishPwaStatus("update-ready");
        publishPwaStatus("offline-ready");
        publishPwaStatus("update-ready");
      });
      expect(screen.getAllByRole("button", { name: UPDATE })).toHaveLength(1);

      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      act(() => publishPwaStatus("offline-ready"));
      act(() => vi.advanceTimersByTime(3000));
      act(() => publishPwaStatus("offline-ready"));
      act(() => vi.advanceTimersByTime(1501));
      expect(screen.queryByText(READY)).not.toBeInTheDocument();
    });

    it("닫은 업데이트는 같은 상태를 다시 구독해도 되살아나지 않는다", async () => {
      const { publishPwaStatus, PwaStatusBanner } = await setup();
      act(() => publishPwaStatus("update-ready"));
      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
    });

    it("닫지 않은 업데이트는 새로 마운트해도 다시 알려 준다", async () => {
      const { publishPwaStatus, PwaStatusBanner } = await setup();
      act(() => publishPwaStatus("update-ready"));
      act(() => publishPwaStatus("offline-ready"));
      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
    });
  });

  describe("업데이트 적용 수명", () => {
    let worker: { listeners: Map<string, () => void>; waiting: unknown } | null = null;

    function installServiceWorker(waiting: unknown) {
      worker = { listeners: new Map(), waiting };
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: {
          getRegistration: async () => ({ waiting: worker!.waiting }),
          addEventListener: (name: string, listener: () => void) => worker!.listeners.set(name, listener),
          removeEventListener: (name: string) => worker!.listeners.delete(name),
        },
      });
    }

    afterEach(() => {
      Reflect.deleteProperty(navigator, "serviceWorker");
      worker = null;
    });

    async function click() {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: UPDATE }));
      });
    }

    it("안전하면 적용을 요청하고, 활성화 증거가 없으면 완료로 보지 않아 다시 시도할 수 있다", async () => {
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      const apply = vi.fn().mockResolvedValue(undefined);
      setPwaUpdateHandler(apply, () => true);
      act(() => publishPwaStatus("update-ready"));

      await click();
      expect(apply).toHaveBeenCalledTimes(1);
      expect(apply).toHaveBeenCalledWith(true);
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();

      await click();
      expect(apply).toHaveBeenCalledTimes(2);
    });

    it("요청을 처리하는 동안에는 버튼이 잠기고 반복 클릭은 요청을 한 번만 보낸다", async () => {
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      let finish!: () => void;
      const apply = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
      setPwaUpdateHandler(apply);
      act(() => publishPwaStatus("update-ready"));

      fireEvent.click(screen.getByRole("button", { name: UPDATE }));
      fireEvent.click(screen.getByRole("button", { name: UPDATE }));
      expect(screen.getByRole("button", { name: UPDATE })).toBeDisabled();
      expect(screen.getByText("새 버전을 적용하는 중입니다.")).toBeInTheDocument();
      expect(apply).toHaveBeenCalledTimes(1);

      await act(async () => finish());
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();
    });

    it("적용이 실패하면 실패를 알리고 다시 시도할 수 있으며, 다시 마운트해도 시도 이력을 잃지 않는다", async () => {
      const { publishPwaStatus, setPwaUpdateHandler, PwaStatusBanner } = await setup();
      const apply = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);
      setPwaUpdateHandler(apply);
      act(() => publishPwaStatus("update-ready"));

      await click();
      expect(screen.getByText(/업데이트를 적용하지 못했습니다/)).toBeInTheDocument();

      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();

      await click();
      expect(apply).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(/업데이트를 적용하지 못했습니다/)).not.toBeInTheDocument();
    });

    it("끝나지 않는 요청은 제한 시간 뒤 실패로 보고 다시 시도할 수 있다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus, setPwaUpdateHandler, PWA_UPDATE_TIMEOUT_MS } = await setup();
      const apply = vi.fn(() => new Promise<void>(() => {}));
      setPwaUpdateHandler(apply);
      act(() => publishPwaStatus("update-ready"));

      fireEvent.click(screen.getByRole("button", { name: UPDATE }));
      expect(screen.getByRole("button", { name: UPDATE })).toBeDisabled();
      await act(async () => {
        vi.advanceTimersByTime(PWA_UPDATE_TIMEOUT_MS + 1);
      });
      expect(screen.getByText(/업데이트를 적용하지 못했습니다/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();
    });

    it("B4: 끝나지 않은 시도 뒤 다시 마운트해도 재시도 행동이 남는다", async () => {
      const { publishPwaStatus, setPwaUpdateHandler, PwaStatusBanner } = await setup();
      const interrupted = vi.fn(async () => {});
      setPwaUpdateHandler(interrupted);
      act(() => publishPwaStatus("update-ready"));
      await click();

      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();
    });

    it("대기 중인 워커가 사라졌다는 실제 증거가 있어야 완료로 본다", async () => {
      installServiceWorker(null);
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      setPwaUpdateHandler(vi.fn().mockResolvedValue(undefined));
      act(() => publishPwaStatus("update-ready"));

      await click();
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
    });

    it("대기 중인 워커가 그대로면 완료가 아니다", async () => {
      installServiceWorker({});
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      setPwaUpdateHandler(vi.fn().mockResolvedValue(undefined));
      act(() => publishPwaStatus("update-ready"));

      await click();
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();
    });

    it("새 워커가 제어를 넘겨받으면(controllerchange) 완료로 본다", async () => {
      installServiceWorker({});
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      let finish!: () => void;
      setPwaUpdateHandler(() => new Promise<void>((resolve) => (finish = resolve)));
      act(() => publishPwaStatus("update-ready"));

      fireEvent.click(screen.getByRole("button", { name: UPDATE }));
      act(() => worker!.listeners.get("controllerchange")!());
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
      await act(async () => finish());
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();
    });

    it("수동 적용도 자동 적용과 같은 안전 검사를 거친다: 저장하지 않은 입력이 있으면 적용하지 않고 안내한다", async () => {
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      const apply = vi.fn().mockResolvedValue(undefined);
      let safe = false;
      setPwaUpdateHandler(apply, () => safe);
      act(() => publishPwaStatus("update-ready"));

      await click();
      expect(apply).not.toHaveBeenCalled();
      expect(screen.getByText(/저장하지 않은 입력이나 진행 중인 요청이 남아 있어/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: UPDATE })).toBeEnabled();

      safe = true;
      await click();
      expect(apply).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/저장하지 않은 입력이나 진행 중인 요청이 남아 있어/)).not.toBeInTheDocument();
    });

    it("닫은 업데이트는 다시 마운트해도 되살아나지 않고, 새 업데이트 이벤트가 오면 다시 알린다", async () => {
      const { publishPwaStatus, PwaStatusBanner } = await setup();
      act(() => publishPwaStatus("update-ready"));
      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();

      act(() => publishPwaStatus("update-ready"));
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
    });
  });

  describe("등록 오류", () => {
    it("경고로 보이고 업데이트 안내보다 먼저 보이며 시간이 지나도 사라지지 않는다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      act(() => publishPwaStatus("register-error"));
      expect(screen.getByRole("alert")).toHaveTextContent(REGISTER_ERROR);
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();

      act(() => vi.advanceTimersByTime(10 * 60_000));
      expect(screen.getByText(REGISTER_ERROR)).toBeInTheDocument();
    });

    it("닫으면 업데이트가 돌아오고, 다시 마운트해도 닫은 오류는 되살아나지 않는다", async () => {
      const { publishPwaStatus, PwaStatusBanner } = await setup();
      act(() => publishPwaStatus("update-ready"));
      act(() => publishPwaStatus("register-error"));
      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      expect(screen.queryByText(REGISTER_ERROR)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();

      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.queryByText(REGISTER_ERROR)).not.toBeInTheDocument();
    });

    it("닫지 않은 오류는 다시 마운트해도 남아 있다", async () => {
      const { publishPwaStatus, PwaStatusBanner } = await setup();
      act(() => publishPwaStatus("register-error"));
      cleanup();
      render(<PwaStatusBanner />);
      await flush();
      expect(screen.getByText(REGISTER_ERROR)).toBeInTheDocument();
    });

    it("B3: 연결이 복구되어도 서비스 워커 등록 오류는 해소되지 않는다(아직 한 번도 보이지 않았어도)", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      await goOffline();
      act(() => publishPwaStatus("register-error"));
      expect(screen.queryByText(REGISTER_ERROR)).not.toBeInTheDocument();

      goOnline();
      expect(screen.getByRole("alert")).toHaveTextContent(REGISTER_ERROR);
      expect(screen.queryByText(RESTORED)).not.toBeInTheDocument();
    });

    it("B3: 오류가 보이는 동안 오프라인이 되었다 복구되어도 오류가 남고, 복구 안내는 오류가 닫힌 뒤에 보인다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("register-error"));
      await goOffline();
      expect(screen.getByText(OFFLINE)).toBeInTheDocument();
      goOnline();
      expect(screen.getByText(REGISTER_ERROR)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      expect(screen.getByText(RESTORED)).toBeInTheDocument();
    });

    it("B3: 오류가 반복되거나 오류 뒤에 오프라인 준비가 성공하면 실제로 해소된 것으로 본다", async () => {
      const { publishPwaStatus } = await setup();
      act(() => {
        publishPwaStatus("register-error");
        publishPwaStatus("register-error");
      });
      expect(screen.getAllByText(REGISTER_ERROR)).toHaveLength(1);

      act(() => publishPwaStatus("offline-ready"));
      expect(screen.queryByText(REGISTER_ERROR)).not.toBeInTheDocument();
      expect(screen.getByText(READY)).toBeInTheDocument();
    });

    it("닫은 오류도 새 등록 실패가 다시 보고되면 다시 알린다", async () => {
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("register-error"));
      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      act(() => publishPwaStatus("register-error"));
      expect(screen.getByText(REGISTER_ERROR)).toBeInTheDocument();
    });
  });

  describe("연결 상태", () => {
    it("처음부터 오프라인이면 바로 경고한다", async () => {
      online = await setOnline(false);
      await setup();
      expect(screen.getByRole("alert")).toHaveTextContent(OFFLINE);
    });

    it("2초보다 짧은 끊김은 알리지 않는다", async () => {
      vi.useFakeTimers();
      await setup();
      online = await setOnline(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
        vi.advanceTimersByTime(1000);
      });
      goOnline();
      act(() => vi.advanceTimersByTime(5000));
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      expect(screen.queryByText(RESTORED)).not.toBeInTheDocument();
    });

    it("끊긴 것이 확인되면 경고하고, 돌아오면 경고를 즉시 거두고 복구 안내를 보여 준다", async () => {
      vi.useFakeTimers();
      await setup();
      await goOffline();
      expect(screen.getByText(OFFLINE)).toBeInTheDocument();

      goOnline();
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      expect(screen.getByText(RESTORED)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(3501));
      expect(screen.queryByText(RESTORED)).not.toBeInTheDocument();
    });

    it("A3: 모달이 열린 채 오프라인에서 복귀하면 오래된 경고는 없고 복구 안내만 닫은 뒤 보인다", async () => {
      vi.useFakeTimers();
      await setup();
      const modal = openModal();
      await flush();
      await goOffline();
      goOnline();
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      expect(screen.queryByText(RESTORED)).not.toBeInTheDocument();

      await closeModal(modal);
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      expect(screen.getByText(RESTORED)).toBeInTheDocument();
    });

    it("A3: 복구 안내가 보류된 사이 다시 끊기면 오래된 복구 안내는 버려지고 경고만 보인다", async () => {
      vi.useFakeTimers();
      await setup();
      const modal = openModal();
      await flush();
      await goOffline();
      goOnline();
      await goOffline();

      await closeModal(modal);
      expect(screen.getByText(OFFLINE)).toBeInTheDocument();
      expect(screen.queryByText(RESTORED)).not.toBeInTheDocument();

      goOnline();
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      expect(screen.getByText(RESTORED)).toBeInTheDocument();
    });

    it("오프라인 경고를 닫으면 다음 끊김까지 다시 나타나지 않는다", async () => {
      vi.useFakeTimers();
      await setup();
      await goOffline();
      fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();

      goOnline();
      await goOffline();
      expect(screen.getByText(OFFLINE)).toBeInTheDocument();
    });

    it("오프라인 경고는 대기 중인 업데이트보다 먼저 보이고 복귀하면 업데이트가 돌아온다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      await goOffline();
      expect(screen.getByText(OFFLINE)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();

      goOnline();
      expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
    });
  });
});

describe("selectNotice / reduceConnectivity", () => {
  const idle = { update: "idle", updateDismissed: false, updateNote: null, registerError: false, offlineReady: false } as const;
  const quiet = { offline: false, offlineDismissed: false, restoredId: null };

  it("우선순위: 오프라인 경고 > 등록 오류 > 업데이트 > 성공 안내, 모달이면 아무것도 없다", async () => {
    const { selectNotice } = await loadModules();
    const all = { ...idle, update: "available", registerError: true, offlineReady: true } as const;

    expect(selectNotice({ ...all, registerError: false }, quiet, false)?.kind).toBe("update");
    expect(selectNotice(all, quiet, false)?.kind).toBe("register-error");
    expect(selectNotice(all, { ...quiet, offline: true }, false)?.kind).toBe("offline");
    expect(selectNotice({ ...idle, offlineReady: true }, quiet, false)?.kind).toBe("offline-ready");
    expect(selectNotice({ ...idle, offlineReady: true }, { ...quiet, restoredId: "r" }, false)?.kind).toBe("restored");
    expect(selectNotice(all, { ...quiet, offline: true }, true)).toBeNull();
  });

  it("닫은 업데이트와 닫은 오프라인 경고는 선택에서 빠지고 아래 순위가 드러난다", async () => {
    const { selectNotice } = await loadModules();
    const pending = { ...idle, update: "available", offlineReady: true } as const;
    expect(selectNotice({ ...pending, updateDismissed: true }, quiet, false)?.kind).toBe("offline-ready");
    expect(selectNotice(pending, { ...quiet, offline: true, offlineDismissed: true }, false)?.kind).toBe("update");
  });

  it("선택은 입력 상태를 바꾸지 않는다", async () => {
    const { selectNotice } = await loadModules();
    const pwa = { ...idle, update: "available" } as const;
    const snapshot = JSON.stringify([pwa, quiet]);
    selectNotice(pwa, quiet, true);
    selectNotice(pwa, quiet, false);
    expect(JSON.stringify([pwa, quiet])).toBe(snapshot);
  });

  it("확인된 오프라인이 없으면 online 이벤트는 상태를 바꾸지 않는다", async () => {
    const { reduceConnectivity } = await loadModules();
    expect(reduceConnectivity(quiet, { type: "online", restoredId: "r" })).toBe(quiet);
  });

  it("다시 끊기면 복구 안내를 버리고, 확정된 오프라인에서 복귀하면 경고를 거둔다", async () => {
    const { reduceConnectivity } = await loadModules();
    const restored = { ...quiet, restoredId: "r" };
    expect(reduceConnectivity(restored, { type: "offline-event" }).restoredId).toBeNull();
    const offline = reduceConnectivity(quiet, { type: "offline-confirmed" });
    expect(offline.offline).toBe(true);
    expect(reduceConnectivity(offline, { type: "online", restoredId: "r2" })).toEqual({
      offline: false,
      offlineDismissed: false,
      restoredId: "r2",
    });
  });
});
