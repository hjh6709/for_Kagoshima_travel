import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const viteConfig = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const mainEntry = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");

test("PWA는 입력 중인 폼을 보호하면서 최신 배포를 자동 적용한다", () => {
  assert.match(viteConfig, /registerType:\s*["']prompt["']/);
  assert.match(mainEntry, /onNeedRefresh/);
  // 자동 적용은 수동 적용과 같은 시도 직렬화·안전 검사를 거친다.
  assert.match(mainEntry, /requestPwaUpdate\(\{\s*source:\s*["']auto["']\s*\}\)/);
  // 라이브러리 기본 재로드(location.reload)를 쓰지 않고, 재로드 직전에 다시 안전을 확인한다.
  assert.match(mainEntry, /onNeedReload:\s*handleUpdateControlling/);
});
