import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { hasUnsavedWork } from "../../shared/unsavedWork";
import { useFlightManageFormState } from "./useFlightManageFormState";
import { usePlaceManageFormState } from "./usePlaceManageFormState";
import { useScheduleManageFormState } from "./useScheduleManageFormState";
import { useTripCreateFormState } from "./useTripCreateFormState";
import { useTripEditFormState } from "./useTripEditFormState";

// 새 버전 적용·재로드가 확인하는 "저장하지 않은 작업"이 각 폼의 실제 데이터 모델에서 나오는지 본다.
describe("폼 모델의 저장하지 않은 작업", () => {
  it("여행 만들기: 날짜만 고른 상태도, 제목을 지우고 날짜가 남은 상태도 저장하지 않은 작업이다(C1)", () => {
    const { result, unmount } = renderHook(() => useTripCreateFormState());
    expect(hasUnsavedWork()).toBe(false);
    act(() => {
      result.current.setNewTripStartDate("2026-12-15");
      result.current.setNewTripEndDate("2026-12-15");
    });
    expect(result.current.tripCreateHasUnsavedChanges).toBe(true);
    expect(hasUnsavedWork()).toBe(true);

    act(() => result.current.setNewTripTitle("임시"));
    act(() => result.current.setNewTripTitle(""));
    expect(hasUnsavedWork()).toBe(true);

    // 만들기 성공과 명시적 초기화는 같은 reset을 쓴다.
    act(() => result.current.resetTripCreateForm());
    expect(hasUnsavedWork()).toBe(false);
    unmount();
  });

  it("여행 만들기: 바꾼 값을 원래대로 되돌리면 저장하지 않은 작업이 아니다", () => {
    const { result, unmount } = renderHook(() => useTripCreateFormState());
    act(() => result.current.setNewTripDestinationCountry("JP"));
    expect(hasUnsavedWork()).toBe(true);
    act(() => result.current.setNewTripDestinationCountry(""));
    expect(hasUnsavedWork()).toBe(false);
    unmount();
  });

  it("여행 수정: 서버 값으로 채운 직후는 깨끗하고, 날짜를 바꾸면 dirty, 저장 실패는 dirty 유지, 저장 성공(갱신 값으로 다시 채움)은 깨끗하다", () => {
    const trip = { title: "가고시마", startDate: "2026-12-15", endDate: "2026-12-18", travelers: ["나"] };
    const { result, unmount } = renderHook(() => useTripEditFormState());
    act(() => result.current.fillTripEditForm(trip));
    expect(hasUnsavedWork()).toBe(false);

    act(() => result.current.setTripEditEndDate("2026-12-19"));
    expect(hasUnsavedWork()).toBe(true);
    // 저장 실패: 오류만 기록되고 기준은 그대로다.
    act(() => result.current.setTripEditError("저장하지 못했습니다."));
    expect(hasUnsavedWork()).toBe(true);
    act(() => result.current.setTripEditEndDate("2026-12-18"));
    expect(hasUnsavedWork()).toBe(false);

    act(() => result.current.setTripEditEndDate("2026-12-19"));
    act(() => result.current.fillTripEditForm({ ...trip, endDate: "2026-12-19" }));
    expect(hasUnsavedWork()).toBe(false);
    unmount();
  });

  it("일정: 종류(선택 칩)나 시간만 바꿔도 dirty, 추가 성공 뒤 남긴 날짜·종류는 새 기준, 수정 취소는 깨끗하다", () => {
    const { result, unmount } = renderHook(() => useScheduleManageFormState());
    act(() => result.current.prepareScheduleManageForm("2026-12-15"));
    expect(hasUnsavedWork()).toBe(false);

    act(() => result.current.setNewScheduleType("meal"));
    expect(hasUnsavedWork()).toBe(true);
    act(() => {
      result.current.setNewScheduleTitle("저녁");
      result.current.setNewScheduleTime("18:00");
    });
    // 추가 성공: 일부 입력만 비우고 남긴 값을 새 기준으로 삼는다.
    act(() => {
      result.current.setNewScheduleTime("");
      result.current.setNewScheduleTitle("");
      result.current.markScheduleCreateSaved();
    });
    expect(hasUnsavedWork()).toBe(false);

    const saved = {
      id: "s1",
      date: "2026-12-15",
      time: "09:00",
      type: "sightseeing",
      title: "아침",
    } as Parameters<typeof result.current.startScheduleEdit>[0];
    act(() => result.current.startScheduleEdit(saved));
    expect(hasUnsavedWork()).toBe(false);
    act(() => result.current.setEditingScheduleTime("10:00"));
    expect(hasUnsavedWork()).toBe(true);
    act(() => result.current.cancelScheduleEdit());
    expect(hasUnsavedWork()).toBe(false);
    unmount();
  });

  it("일정: 수정을 시작해도 추가 폼에 쓰던 입력은 저장하지 않은 작업으로 남는다", () => {
    const { result, unmount } = renderHook(() => useScheduleManageFormState());
    act(() => result.current.setNewScheduleTitle("쓰던 일정"));
    act(() =>
      result.current.startScheduleEdit({ id: "s1", date: "2026-12-15", time: "09:00", type: "meal", title: "x" } as Parameters<
        typeof result.current.startScheduleEdit
      >[0]),
    );
    expect(hasUnsavedWork()).toBe(true);
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });

  it("항공편: 방향 토글만 바꿔도 dirty, 추가 성공 뒤 남긴 방향·날짜는 새 기준이다", () => {
    const { result, unmount } = renderHook(() => useFlightManageFormState());
    act(() => result.current.prepareFlightManageForm("2026-12-15"));
    expect(hasUnsavedWork()).toBe(false);
    act(() => result.current.setNewFlightDirection("return"));
    expect(hasUnsavedWork()).toBe(true);
    act(() => result.current.setNewFlightNumber("KE123"));
    act(() => {
      result.current.setNewFlightNumber("");
      result.current.markFlightCreateSaved();
    });
    expect(hasUnsavedWork()).toBe(false);
    unmount();
  });

  it("장소: 카테고리나 검색 선택만 바꿔도 dirty, 초기화하면 깨끗하다", () => {
    const { result, unmount } = renderHook(() => usePlaceManageFormState());
    act(() => result.current.setNewPlaceCategory("meal"));
    expect(hasUnsavedWork()).toBe(true);
    act(() => result.current.resetPlaceManageForm());
    expect(hasUnsavedWork()).toBe(false);
    act(() =>
      result.current.setNewPlaceSearchSelection({ googlePlaceId: "g1" } as Parameters<
        typeof result.current.setNewPlaceSearchSelection
      >[0]),
    );
    expect(hasUnsavedWork()).toBe(true);
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });
});
