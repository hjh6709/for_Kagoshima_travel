# 배포 아키텍처

## 운영 구성

```mermaid
flowchart LR
  Browser["사용자 브라우저"] -->|HTTPS| Vercel["Vercel · kagoshima.hjh-dev.site"]
  Vercel -->|HTTPS /api| Caddy["OCI VM · api.hjh-dev.site · Caddy"]
  Caddy -->|127.0.0.1:8080| API["Go API · systemd"]
  API -->|localhost:5432| DB["OCI VM · PostgreSQL"]
  API -->|HTTPS| Places["Google Places API (New)"]
  Browser -->|HTTPS| Maps["Google Maps JavaScript API"]
```

프런트엔드는 PostgreSQL에 직접 연결하지 않습니다. 모든 사용자·여행·체크리스트 데이터는 Go API의 인증·소유권 검사를 통과한 뒤 PostgreSQL에 접근합니다.

## 프런트엔드: Vercel

- 기준 브랜치: `main`
- 프로젝트: `apps/web`
- 빌드: `npm run build`
- 산출물: `apps/web/dist`
- SPA 경로와 `/api` 프록시: `vercel.json`

필수 Production 환경변수:

| 이름 | 역할 | 보호 방식 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Go API 기준 URL | 운영 도메인만 사용 |
| `VITE_GOOGLE_MAPS_BROWSER_KEY` | 앱 내부 지도 렌더링 | 웹사이트·Maps JavaScript API 제한 |
| `VITE_GOOGLE_MAPS_MAP_ID` | Advanced Marker용 Map ID | 비밀 값은 아니며 환경별 분리 |

브라우저 지도 키는 번들에서 확인될 수 있으므로 숨김이 아니라 HTTP referrer, 허용 API와 일별·월별 할당량 제한으로 보호합니다. Places 검색용 서버 키와 브라우저 키는 분리합니다.

## API: Oracle Cloud VM

- 아키텍처: ARM64
- 외부 연결: Caddy 443 → `127.0.0.1:8080`
- 실행: `/home/opc/travel-api/travel-api`
- 환경 파일: `/home/opc/travel-api/.env` (`0600`)
- 서비스: `/etc/systemd/system/travel-api.service`
- 프로세스 생존 확인: `GET /healthz`
- DB 포함 서비스 준비 확인: `GET /readyz`

API 변경이 main에 병합되면 `.github/workflows/api-release-build.yml`이 ARM64 바이너리를 빌드하고 VM에 `travel-api.next`로 전송합니다. 서버 배포 스크립트는 production 환경을 검증하고 이전 바이너리를 백업한 뒤 재시작·`/readyz` 검사를 수행합니다. API 또는 PostgreSQL이 준비되지 않으면 이전 바이너리로 복구합니다.

운영 환경변수와 GitHub Secrets의 실제 값은 저장소에 기록하지 않습니다. 이름과 등록 위치는 [`ORACLE_VM_DEPLOYMENT_RUNBOOK.md`](./ORACLE_VM_DEPLOYMENT_RUNBOOK.md)를 기준으로 합니다.

## 데이터베이스: OCI VM 로컬 PostgreSQL

- 2026-10-30 VM의 systemd `EnvironmentFile`과 `DATABASE_URL` 호스트를 읽기 전용으로 확인한 결과, 운영 API는 같은 VM의 `localhost:5432` PostgreSQL 데이터베이스 `travel_db`를 사용합니다.
- 초기 스키마: `apps/api/schema.sql`
- 증분 마이그레이션: `apps/api/internal/db/migrations/*.sql`
- API 시작 시 증분 마이그레이션을 파일명 순서로 반복 적용합니다.
- `DATABASE_URL`은 VM의 `/home/opc/travel-api/.env`에 보관합니다. 비밀번호나 전체 URL은 문서와 로그에 기록하지 않습니다.

VM 손실에 대비해 외부 백업과 복구 절차를 확인합니다. 2026-10-30 최초 점검 당시에는 예약 백업이나 OCI 부트 볼륨 백업 정책을 찾지 못했습니다. 이후 [2026-12-01 읽기 전용 확인](https://github.com/hjh6709/for_Kagoshima_travel/pull/342#issuecomment-7301246235)에서는 11월 30일까지 일일 외부 백업 객체가 확인됐습니다. 객체 목록 확인과 별개로 스키마 배포 전에 최신 백업의 무결성과 격리 복원 결과, 롤백 조건을 확인합니다.

## 배포 후 확인

1. `https://api.hjh-dev.site/healthz`와 `https://api.hjh-dev.site/readyz`가 모두 성공하는지 확인합니다.
2. 시작 화면과 로그인 세션 복구가 정상인지 확인합니다.
3. 여행 목록·공유 링크·장소 검색 중 변경과 관련된 대표 흐름을 확인합니다.
4. Vercel과 API 로그에 새 오류가 없는지 확인합니다.
5. PWA가 입력 중인 폼을 잃지 않고 새 버전을 적용하는지 확인합니다.

GitHub Actions 실행을 기다리지 않는 작업 방식이라도 실패 알림이 오면 해당 커밋의 배포 로그와 VM의 `journalctl -u travel-api`를 기준으로 진단합니다.

지도·장소 검색 변경은 테스트 mock만으로 완료 처리하지 않습니다. 배포 전에는 로컬 실제 화면에서 검색 오류·직접 입력 대안과 지도 탭 왕복을 확인하고, 운영 검증은 배포 전까지 `pending deployment`로 기록합니다. 배포 후에는 실제 사용자 계정으로 대표 장소 한 건만 검색해 핀 좌표와 Google 지도·고덕지도 길찾기 링크를 확인하여 불필요한 Places 호출을 피합니다.
