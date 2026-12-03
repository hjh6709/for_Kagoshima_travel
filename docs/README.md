# Map Planner 문서

현재 제품과 운영 상태를 설명하는 문서의 단일 진입점입니다. 구현이 바뀌면 같은 PR에서 관련 문서를 함께 갱신합니다.

## 제품과 사용자 경험

1. [`../PRODUCT.md`](../PRODUCT.md) — 사용자, 제품 목적, 범위와 변하지 않는 원칙
2. [`PRD.md`](./PRD.md) — 해결하려는 문제, 대상 사용자와 출시 기준
3. [`FEATURES.md`](./FEATURES.md) — 현재 제공 기능과 다음 개선 범위
4. [`USER_FLOW.md`](./USER_FLOW.md) — 비로그인·소유자·공유 사용자의 실제 이동 흐름
5. [`../DESIGN.md`](../DESIGN.md) — Pocket Atlas 디자인 토큰과 UI 규칙

## 제품·디자인 개발 기준

- [공통 개발 지침](../AGENTS.md) — Claude Code·Codex의 공통 진입점; CLAUDE.md에서 참조합니다.
- [UI 용어와 상호작용](design/UI_PATTERNS.md)
- [참고자료 적용 판단](design/DESIGN_REFERENCES.md)
- [화면 계약](design/SCREEN_CONTRACTS.md)
- [품질 및 실제 화면 증거](design/QUALITY_GATE.md)

## 기술

1. [`TECH_DESIGN.md`](./TECH_DESIGN.md) — 웹·API·DB 경계, 데이터 모델, 보안 원칙
2. [`../apps/api/README.md`](../apps/api/README.md) — Go API 실행, 환경변수와 검증
3. [`../apps/web/README.md`](../apps/web/README.md) — React PWA 실행과 브라우저 환경변수

OpenAPI의 실행 기준은 `apps/api/internal/handler/openapi.json`이며, API 실행 중 `/docs`와 `/openapi.json`에서도 확인할 수 있습니다.

## 개발과 운영

1. [`LOCAL_DEVELOPMENT_RUNBOOK.md`](./LOCAL_DEVELOPMENT_RUNBOOK.md) — 로컬 웹·API·PostgreSQL 실행
2. [`DEPLOYMENT.md`](./DEPLOYMENT.md) — Vercel·OCI·Supabase 운영 구성
3. [`ORACLE_VM_DEPLOYMENT_RUNBOOK.md`](./ORACLE_VM_DEPLOYMENT_RUNBOOK.md) — GitHub Actions 기반 API 배포와 롤백
4. [`../infra/oracle/README.md`](../infra/oracle/README.md) — 수동 서버 초기화·복구용 인프라 스크립트
5. [`TROUBLESHOOTING.md`](./TROUBLESHOOTING.md) — 실제 장애 사례와 재발 방지 조치

## 문서 유지 원칙

- 현재 동작은 소스·테스트·OpenAPI를 우선 근거로 삼습니다.
- 기존 과거 계획·설계 이력은 현재 계약과 구분해 보존합니다. 새 일회성 계획은 현재 문서나 PR에 연결하고 중복을 늘리지 않습니다.
- 시각 토큰과 현재 디자인 규칙은 `DESIGN.md`, 제품 범위는 `PRODUCT.md`, 운영 절차는 런북을 기준으로 삼습니다. docs/design은 화면·동작·검증 계약을 보완하며 토큰 값을 복제하지 않습니다.
- 예시에는 실제 API 키, 비밀번호, JWT, DB URL, 이메일이나 공유 토큰을 넣지 않습니다.
