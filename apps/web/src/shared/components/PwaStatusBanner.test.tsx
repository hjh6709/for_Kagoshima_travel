import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// pwaStatus는 지속 상태를 모듈 전역에 기억하므로 테스트마다 새로 불러온다.
async function loadModules() {
  vi.resetModules();
  const status = await import("../pwaStatus");
  const banner = await import("./PwaStatusBanner");
  return {
    publishPwaStatus: status.publishPwaStatus,
    setPwaUpdateHandler: status.setPwaUpdateHandler,
    PwaStatusBanner: banner.PwaStatusBanner,
    selectNotice: banner.selectNotice,
    reduceNotice: banner.reduceNotice,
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

function openModal() {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  document.body.appendChild(dialog);
  return {
    close: () => dialog.remove(),
  };
}

// MutationObserver 콜백과 React 상태 갱신을 모두 흘려보낸다.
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

    it("지금 업데이트를 누르면 적용을 요청하되 재시작되기 전까지는 다시 시도할 수 있게 남는다", async () => {
      const { publishPwaStatus, setPwaUpdateHandler } = await setup();
      const apply = vi.fn().mockResolvedValue(undefined);
      setPwaUpdateHandler(apply);
      act(() => publishPwaStatus("update-ready"));

      fireEvent.click(screen.getByRole("button", { name: UPDATE }));
      expect(apply).toHaveBeenCalledWith(true);
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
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

  describe("등록 오류", () => {
    it("바로 경고로 보이고 업데이트 안내보다 먼저 보이다가 사라지면 업데이트가 돌아온다", async () => {
      vi.useFakeTimers();
      const { publishPwaStatus } = await setup();
      act(() => publishPwaStatus("update-ready"));
      act(() => publishPwaStatus("register-error"));
      expect(screen.getByRole("alert")).toHaveTextContent(REGISTER_ERROR);
      expect(screen.queryByRole("button", { name: UPDATE })).not.toBeInTheDocument();

      act(() => vi.advanceTimersByTime(5001));
      expect(screen.queryByText(REGISTER_ERROR)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: UPDATE })).toBeInTheDocument();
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

describe("selectNotice / reduceNotice", () => {
  const base = { offline: false, offlineDismissed: false, updateReady: false, feedback: null };

  it("우선순위: 오프라인 경고 > 등록 오류 > 업데이트 > 성공 안내, 모달이면 아무것도 없다", async () => {
    const { selectNotice, reduceNotice } = await loadModules();
    const ready = reduceNotice(base, {
      type: "feedback",
      notice: { toast: { id: "offline-ready", type: "success", message: "x" }, duration: 1 },
    }).feedback!;
    const error = { toast: { id: "register-error", type: "error" as const, message: "x" }, duration: 1 };

    const withUpdate = { ...base, updateReady: true, feedback: ready };
    expect(selectNotice(withUpdate, false)?.toast.id).toBe("update-ready");
    expect(selectNotice({ ...withUpdate, feedback: error }, false)?.toast.id).toBe("register-error");
    expect(selectNotice({ ...withUpdate, offline: true, feedback: error }, false)?.toast.id).toBe("network-offline");
    expect(selectNotice({ ...base, feedback: ready }, false)).toBe(ready);
    expect(selectNotice({ ...withUpdate, offline: true }, true)).toBeNull();
  });

  it("선택은 모달 여부와 무관하게 상태를 바꾸지 않는다", async () => {
    const { selectNotice } = await loadModules();
    const state = { ...base, updateReady: true };
    selectNotice(state, true);
    expect(state).toEqual({ ...base, updateReady: true });
  });

  it("확인된 오프라인이 없으면 online 이벤트는 상태를 바꾸지 않는다", async () => {
    const { reduceNotice } = await loadModules();
    const restored = { toast: { id: "network-restored-1", type: "success" as const, message: "x" }, duration: 1 };
    expect(reduceNotice(base, { type: "online", restored })).toBe(base);
  });
});
