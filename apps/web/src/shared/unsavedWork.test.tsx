import { act, render, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { hasUnsavedWork, useFormBaseline, useTrackedFormModel } from "./unsavedWork";

describe("useFormBaseline", () => {
  it("처음 값은 깨끗하고, 바꾸면 dirty, 기준값으로 되돌리면 다시 깨끗하다", () => {
    const { result, rerender } = renderHook(({ values }) => useFormBaseline(values), {
      initialProps: { values: ["", ""] },
    });
    expect(result.current.isDirty).toBe(false);
    rerender({ values: ["2026-12-15", "2026-12-15"] });
    expect(result.current.isDirty).toBe(true);
    rerender({ values: ["", ""] });
    expect(result.current.isDirty).toBe(false);
  });

  it("markClean은 같은 이벤트에서 바뀐 값(저장 뒤 남긴 값)을 새 기준으로 삼는다", () => {
    const { result, rerender } = renderHook(({ values }) => useFormBaseline(values), {
      initialProps: { values: ["departure", "", "2026-12-15"] },
    });
    rerender({ values: ["departure", "KE123", "2026-12-15"] });
    expect(result.current.isDirty).toBe(true);
    // 저장 성공 처리처럼 값 변경과 markClean이 한 배치에서 일어난다.
    act(() => {
      result.current.markClean();
      rerender({ values: ["departure", "", "2026-12-15"] });
    });
    expect(result.current.isDirty).toBe(false);
    rerender({ values: ["arrival", "", "2026-12-15"] });
    expect(result.current.isDirty).toBe(true);
  });
});

function Tracked({ values }: { values: unknown[] }) {
  useTrackedFormModel(values);
  return null;
}

describe("저장하지 않은 작업 등록", () => {
  it("dirty인 동안에만 등록되고, 숨겨도 남으며, 언마운트(화면 이동)되면 빠진다", () => {
    const { rerender, unmount } = render(<Tracked values={[""]} />);
    expect(hasUnsavedWork()).toBe(false);
    rerender(<Tracked values={["2026-12-15"]} />);
    expect(hasUnsavedWork()).toBe(true);
    rerender(
      <div hidden>
        <Tracked values={["2026-12-15"]} />
      </div>,
    );
    // 부모가 바뀌면 다시 마운트되므로 새 컴포넌트의 처음 값이 기준이 된다. 같은 위치에서 숨기는 경우를 따로 본다.
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });

  it("같은 위치에서 hidden으로 감춘 편집 화면의 입력은 계속 저장하지 않은 작업이다", () => {
    function Surface({ hidden, values }: { hidden: boolean; values: unknown[] }) {
      return (
        <div hidden={hidden}>
          <Tracked values={values} />
        </div>
      );
    }
    const { rerender, unmount } = render(<Surface hidden={false} values={[""]} />);
    rerender(<Surface hidden={false} values={["13:00"]} />);
    rerender(<Surface hidden values={["13:00"]} />);
    expect(hasUnsavedWork()).toBe(true);
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });
});
