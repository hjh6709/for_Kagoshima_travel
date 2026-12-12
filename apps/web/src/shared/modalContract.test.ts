import { describe, expect, it } from "vitest";

// aria-modal을 쓰는 모든 컴포넌트는 활성 모달 목록(activeDialogs)에 등록되어야 한다.
// 등록하지 않으면 배경 상태 알림이 모달 위에 겹치거나, 숨은 화면의 모달이 활성으로 오인된다.
const sources = import.meta.glob("../**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("모달 계약", () => {
  it("aria-modal을 쓰는 컴포넌트는 모두 활성 모달로 등록한다", () => {
    const modalFiles = Object.entries(sources).filter(
      ([path, source]) => !path.endsWith(".test.tsx") && /aria-modal=/.test(source),
    );
    expect(modalFiles.length).toBeGreaterThan(0);

    const unregistered = modalFiles
      .filter(([, source]) => !/useDialogFocusTrap|useActiveDialog/.test(source))
      .map(([path]) => path);
    expect(unregistered).toEqual([]);
  });


  // 폼마다 저장하지 않은 작업의 소유자는 하나다(docs/design/PWA_UPDATE_SAFETY.md).
  // 모델이 소유하는 폼은 아래 목록에, 모델이 없는 폼은 data-unsaved-fallback으로 HTML 추적기에 맡긴다. 둘 다이거나
  // 둘 다 아니면 실패한다. 새 폼을 추가하면 어느 쪽인지 정해야 한다.
  it("모든 폼은 dirty 소유자가 정확히 하나다", () => {
    const modelOwned = new Set([
      "TripCreateSection.tsx", // useTripCreateFormState
      "TripBasicInfoForm.tsx", // useTripEditFormState
      "ManageScheduleCreateForm.tsx", // useScheduleManageFormState
      "ManageScheduleList.tsx",
      "ManagePlaceCreateForm.tsx", // usePlaceManageFormState (+ 검색어 useUnsavedWork)
      "ManagePlaceList.tsx",
      "ManageFlightCreateForm.tsx", // useFlightManageFormState
      "ManageFlightList.tsx",
      "ManageChecklistSection.tsx", // useTripManageChecklistActions
      "ChecklistSection.tsx", // useTripPageController
    ]);
    const formFiles = Object.entries(sources).filter(([path, source]) => !path.endsWith(".test.tsx") && /<form\b/.test(source));
    const problems = formFiles.flatMap(([path, source]) => {
      const name = path.split("/").pop()!;
      const forms = source.match(/<form\b[^>]*>/gs) ?? [];
      return forms
        .map((tag) => ({ fallback: /data-unsaved-fallback/.test(tag), model: modelOwned.has(name) }))
        .filter(({ fallback, model }) => fallback === model)
        .map(() => path);
    });
    expect(problems).toEqual([]);
  });
});
