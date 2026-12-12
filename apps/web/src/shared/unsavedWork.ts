import { useCallback, useLayoutEffect, useState } from "react";

/**
 * 저장하지 않은 사용자 작업의 단일 기준.
 *
 * 폼의 실제 데이터 모델(React 상태)을 가진 쪽이 "마지막으로 저장되었거나 초기화된 값"을 기준으로 삼고,
 * 현재 값이 그 기준과 다르면 dirty라고 알린다. 날짜 시트·선택 칩처럼 HTML 입력값에 드러나지 않는 상태도
 * 같은 모델에 있으므로 함께 판정된다. 새 버전 적용(자동·수동)과 재로드는 이 기준을 확인한다.
 *
 * - 저장 성공, 명시적 취소·초기화, 서버 값으로 다시 채우기: 소유자가 markClean()을 호출해 기준을 옮긴다.
 * - 저장 실패: 기준을 옮기지 않으므로 dirty가 유지된다.
 * - 원래 값으로 되돌림: 현재 값이 기준과 같아지므로 dirty가 아니다.
 * - 숨김 처리된 편집 화면: 상태가 남아 있으므로 계속 dirty로 센다(재로드하면 사라지는 작업이다).
 * - 화면 이동으로 소유자가 언마운트됨: 앱이 이미 그 입력을 버렸으므로 더 이상 세지 않는다.
 *
 * 자동 초안 저장은 하지 않는다. 이 신호는 "지금 재로드하면 잃는 작업이 있는가"에만 답한다.
 */
const owners = new Set<symbol>();

export function hasUnsavedWork() {
  return owners.size > 0;
}

/** 마운트되어 있고 dirty인 동안에만 저장하지 않은 작업으로 등록한다. */
// 레이아웃 효과로 등록·해제한다. 확정 전 초안(대화상자)이 닫히고 부모 모델이 dirty가 되는 같은 커밋 안에서
// 보호가 끊기는 틈이 없게 한다.
export function useUnsavedWork(isDirty: boolean) {
  useLayoutEffect(() => {
    if (!isDirty) return;
    const token = Symbol("unsaved-work");
    owners.add(token);
    return () => {
      owners.delete(token);
    };
  }, [isDirty]);
}

/**
 * values(직렬화 가능한 폼 값)를 마지막 markClean() 시점의 값과 비교한다.
 * markClean()은 같은 이벤트에서 함께 바뀐 값이 반영된 다음 렌더의 값을 기준으로 잡는다.
 */
export function useFormBaseline(values: unknown) {
  const current = JSON.stringify(values);
  const [cleanRequest, setCleanRequest] = useState(0);
  const [baseline, setBaseline] = useState({ request: 0, value: current });
  if (baseline.request !== cleanRequest) {
    // 렌더 중 상태 조정: 초기화·저장과 같은 배치에서 바뀐 값을 새 기준으로 삼는다.
    setBaseline({ request: cleanRequest, value: current });
  }
  const isDirty = baseline.request === cleanRequest && current !== baseline.value;
  const markClean = useCallback(() => setCleanRequest((request) => request + 1), []);
  return { isDirty, markClean };
}

/** 기준 비교와 등록을 함께 한다. 폼 상태 훅이 쓰는 형태. */
export function useTrackedFormModel(values: unknown) {
  const baseline = useFormBaseline(values);
  useUnsavedWork(baseline.isDirty);
  return baseline;
}
