# Cloudflare 운영 안내 (혼자서 보고 고치기)

관리 화면 `/admin` → [Cloudflare 운영 안내] 탭에도 같은 내용과 지금 상태가 나온다.

## 구성
| 무엇 | 어디 | 하는 일 |
|---|---|---|
| 게임 화면 | GitHub Pages (`meongkune.github.io/mini-fm`) | main에 올리면 GitHub Actions가 검사 후 자동 배포 |
| 서버 | Cloudflare Worker `mini-fm-talk` | AI 면담 · 기록 옮기기 · 관리 화면 저장 |
| 데이터베이스 | Cloudflare D1 `mini-fm-db` | `overrides`(손질) · `overrides_log`(변경 기록) · `admin_guard`(키 잠금) · `transfers`(기록 옮기기) |
| 원본 데이터 | 저장소 `frontend/public/data` | 수입 작업이 갱신, 손질은 그 위에 덮임 |

상태 확인: `https://mini-fm-talk.meongkune.workers.dev/health` → `ok`(서버) · `key`(AI 키) · `transfer`(D1) · `admin`(관리자 키)

## 1. 대시보드 들어가기
- https://dash.cloudflare.com 로그인 (무료 요금제).
- 메뉴 이름은 가끔 바뀐다. 못 찾으면 위쪽 검색창에 `mini-fm-talk` / `mini-fm-db`.

## 2. 서버(worker) — Workers & Pages → mini-fm-talk
- **Metrics**: 하루 요청·오류 수. 무료 하루 10만 요청(넘으면 그날만 오류, 다음 날 복구).
- **Logs**: 실시간·최근 3일 로그 (wrangler.toml `[observability]`로 켜 둠).
- **Settings → Variables and Secrets**: `ADMIN_KEY`, `GEMINI_API_KEY`. 값은 다시 볼 수 없고 바꾸기만 된다.
- **Deployments**: 배포 기록. 문제가 생기면 예전 버전의 **Rollback**.

## 3. 데이터베이스 — Storage & Databases → D1 → mini-fm-db
- **Tables**: 표 내용 보기.
- **Console**: SQL 직접 실행 (읽기부터)
  ```sql
  SELECT * FROM overrides ORDER BY updated_at DESC LIMIT 50;
  SELECT * FROM overrides_log ORDER BY id DESC LIMIT 50;
  SELECT kind, COUNT(*) FROM overrides GROUP BY kind;
  ```
- **Time Travel**: 최근 7일 안의 시점으로 DB 전체 되돌리기(무료).
- 무료 한도: 저장 5GB, 하루 읽기 500만 줄·쓰기 10만 줄.

## 4. 자주 하는 일
- **관리자 키 만들기·바꾸기** (잊었을 때도): 저장소 폴더에서
  `powershell -ExecutionPolicy Bypass -File worker\set-admin-key.ps1`
  → 새 키가 클립보드로 → 비밀번호 관리자에 저장 → /admin 오른쪽 위 키 칸에 붙여넣기. 예전 키는 즉시 무효.
  대시보드로 하려면 mini-fm-talk → Settings → Variables and Secrets → ADMIN_KEY 편집(20자 이상).
- **키를 여러 번 틀려 잠김**: 15분(반복 시 더 길게) 기다리거나 D1 Console에서 `DELETE FROM admin_guard;`
- **손질 백업**: /admin [백업] 탭 → JSON 받기. DB 전체: `npx wrangler d1 export mini-fm-db --remote --output backup.sql`
- **서버 코드 배포**: `cd worker` → `npx wrangler deploy` (처음이면 `npx wrangler login`)
- **표 구조 반영**: `npx wrangler d1 execute mini-fm-db --remote --file=schema.sql` (여러 번 실행해도 안전)
- **게임 화면 배포 확인**: GitHub → Actions → "Deploy to GitHub Pages"가 초록이면 완료

## 5. 문제가 생겼을 때
- 서버에 닿지 않음 → Metrics 오류·하루 한도 확인. 게임은 원본 데이터로 계속 동작.
- "관리자 키가 맞지 않습니다" → 다시 붙여넣기, 안 되면 키 바꾸기 스크립트.
- "서버 오류" → Logs에서 같은 시각 오류.
- 새 배포 뒤 이상 → Deployments → Rollback.
- 손질이 게임에 안 보임 → 새 게임을 시작해야 반영(진행 중인 게임은 시작할 때 값 고정).

## 6. 도메인을 살 때
- Cloudflare에 도메인을 연결하면 게임은 그 도메인, 서버는 `api.도메인`으로 붙일 수 있다.
- 코드에서 바꿀 곳: `worker/src/index.js`의 `ALLOWED`, `frontend/src/game/aiTalk.js`의 `TALK_API`.
