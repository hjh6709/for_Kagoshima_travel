import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// pwaStatus는 마지막 상태를 모듈 전역에 기억하므로 테스트마다 새로 불러온다.
async function loadModules() {
  vi.resetModules();
  const status = await import("../pwaStatus");
  const banner = await import("./PwaStatusBanner");
  return { publishPwaStatus: status.publishPwaStatus, PwaStatusBanner: banner.PwaStatusBanner };
}

function openModal() {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  document.body.appendChild(dialog);
  return dialog;
}

// MutationObserver 콜백과 React 상태 갱신을 모두 흘려보낸다.
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("PwaStatusBanner", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("모달이 없으면 오프라인 준비 완료를 하단에 바로 보여 준다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("offline-ready"));

    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("오프라인 사용 준비 완료");
    expect(notice.closest(".toast-viewport")).toHaveClass("toast-viewport-bottom");
  });

  it("Bottom Sheet 같은 모달이 열려 있으면 오프라인 준비 완료를 보류했다가 닫힌 뒤 보여 준다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    const dialog = openModal();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("offline-ready"));

    expect(screen.queryByText("오프라인 사용 준비 완료")).not.toBeInTheDocument();

    dialog.remove();
    await flush();

    expect(screen.getByRole("status")).toHaveTextContent("오프라인 사용 준비 완료");
  });

  it("보이던 급하지 않은 알림은 모달이 열리면 멈췄다가 닫힌 뒤 다시 처음부터 보인다", async () => {
    vi.useFakeTimers();
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("offline-ready"));
    expect(screen.getByText("오프라인 사용 준비 완료")).toBeInTheDocument();

    const dialog = openModal();
    await flush();
    expect(screen.queryByText("오프라인 사용 준비 완료")).not.toBeInTheDocument();

    // 모달이 열려 있는 동안 원래 표시 시간이 지나도 알림이 사라지지 않는다.
    act(() => vi.advanceTimersByTime(10_000));
    dialog.remove();
    await flush();
    expect(screen.getByText("오프라인 사용 준비 완료")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(4_499));
    expect(screen.getByText("오프라인 사용 준비 완료")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("오프라인 사용 준비 완료")).not.toBeInTheDocument();
  });

  it("다른 화면 알림이 떠 있으면 급하지 않은 알림을 그 알림이 사라진 뒤 보여 준다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    const otherViewport = document.createElement("div");
    otherViewport.className = "toast-viewport toast-viewport-top";
    const otherCard = document.createElement("div");
    otherCard.className = "toast-card";
    otherViewport.appendChild(otherCard);
    document.body.appendChild(otherViewport);

    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("offline-ready"));
    expect(screen.queryByText("오프라인 사용 준비 완료")).not.toBeInTheDocument();

    otherViewport.remove();
    await flush();
    expect(screen.getByText("오프라인 사용 준비 완료")).toBeInTheDocument();
  });

  it("업데이트 알림은 모달이 열려 있어도 바로 보이고, 시트 버튼을 덮지 않도록 위에 뜬다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    const dialog = openModal();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("update-ready"));

    const action = screen.getByRole("button", { name: "지금 업데이트" });
    expect(action.closest(".toast-viewport")).toHaveClass("toast-viewport-top");

    // 모달이 닫히면 원래 위치(하단)로 돌아가고 알림은 유지된다.
    dialog.remove();
    await flush();
    expect(screen.getByRole("button", { name: "지금 업데이트" }).closest(".toast-viewport")).toHaveClass(
      "toast-viewport-bottom",
    );
  });

  it("오프라인 기능 준비 실패 같은 오류는 모달이 열려 있어도 바로 알린다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    openModal();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("register-error"));

    expect(screen.getByRole("alert")).toHaveTextContent("오프라인 기능을 준비하지 못했습니다");
  });

  it("보류 중인 알림이 있어도 더 최근의 긴급 알림이 우선하고, 모달이 닫힌 뒤 보류 알림이 덮어쓰지 않는다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    const dialog = openModal();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("offline-ready"));
    act(() => publishPwaStatus("register-error"));

    dialog.remove();
    await flush();

    expect(screen.getByRole("alert")).toHaveTextContent("오프라인 기능을 준비하지 못했습니다");
    expect(screen.queryByText("오프라인 사용 준비 완료")).not.toBeInTheDocument();
  });

  it("자기 자신의 알림은 가리는 표면으로 세지 않는다", async () => {
    const { publishPwaStatus, PwaStatusBanner } = await loadModules();
    render(<PwaStatusBanner />);
    act(() => publishPwaStatus("update-ready"));
    expect(screen.getByRole("button", { name: "지금 업데이트" }).closest(".toast-viewport")).toHaveAttribute(
      "data-notice-source",
      "pwa",
    );

    act(() => publishPwaStatus("offline-ready"));
    await flush();
    expect(screen.getByText("오프라인 사용 준비 완료")).toBeInTheDocument();
  });
});
