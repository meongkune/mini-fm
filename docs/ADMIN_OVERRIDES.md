# 관리자 손질 층 (선수 데이터 관리)

원본 데이터(`frontend/public/data` + 수입 데이터 병합)는 그대로 두고, 관리자가 바꾼 칸만 Cloudflare D1 `overrides` 표에 한 줄씩 저장한다.
게임은 원본을 읽은 직후 그 위에 덮는다. 데이터를 다시 수입해도 손질은 남는다.

```
수입 작업(GitHub Actions) ─▶ 저장소 JSON ─▶ GitHub Pages
/admin ─(관리자 키)─▶ Worker(mini-fm-talk) ─▶ D1 overrides · overrides_log · admin_guard
게임: 원본 JSON 읽기 → /overrides 받아 덮기 → 새 게임 시작
```

## 화면 (`/admin`, 게임 틀 밖 전체 화면)
- 위: 리그 고르기, 서버 연결·관리자 키 상태. 키 패널에서 입력(이 브라우저에 저장 / 브라우저를 닫으면 잊기).
- 팀 비교: 팀 선수 전원의 기본·레이더·세부 능력치를 한 표로. 99 척도 / 게임 표시 1~20 / 둘 다, 색 단계, 팀 최고(밑줄), 평균, 열 정렬, 필드·GK·포지션·묶음 거르기. 원본과 다른 칸은 주황 테두리.
- 게임 표시 1~20 = (값 − 40) ÷ 3 반올림 (`game/attributes.js`의 `to20`).
- 선수 편집 패널: 프로필·기본·레이더(GK는 GK 능력치)·세부, 칸마다 1~20 숫자·막대·원본 눈금, 칸별·선수 전체 원래 값으로.
- 원본 바뀜: 재수입으로 내가 고친 칸의 원본이 바뀐 곳 → 내 값 유지(기준을 새 원본으로) / 새 원본 따르기(손질 삭제).
- 사라진 선수: 손질은 있는데 지금 원본에 없는 선수 → 두 번 눌러 정리.
- 변경 기록: 누가(IP 해시 앞 12자)·언제·무엇을·이전→새 값 (관리자 키 필요).
- 백업: 손질 전부 JSON으로 받기, 파일에서 되살리기.
- 예전 커밋 방식 화면은 `/admin/legacy`.

## 동작
- 저장 키: (league, season, kind, target, field). 지금 kind는 `player`만 — `team`·`add`·`transfer`를 같은 표에 얹을 수 있다. `base`에 처음 고칠 때의 원본.
- 고치지 않은 칸은 다른 칸(포지션·레이더 등)이 바뀌어도 고치기 전 화면 값을 유지한다.
- 속도(`pace`): 원본에 없음. 비우면 '자동'. 값은 선수 객체의 `pace`로 들어가고, 엔진이 읽는 부분은 엔진 작업(engine/teamplay)에서 맞춘다.
- 반영 시점: 진행 중인 게임이 없을 때 받은 손질본을 `localStorage['mini-fm-overrides-pin']`에 고정 → 그 게임 동안 계속 그 손질본. 새 게임 때 새로 받는다.
- worker를 못 부르면(오프라인·미배포·2.5초 넘음): 고정본, 없으면 원본 그대로.

## 보안 (무료 요금제 안)
- 쓰기는 `X-Admin-Key`가 Cloudflare 비밀값 `ADMIN_KEY`와 같을 때만. 비밀값은 코드·저장소에 없다. 20자 미만이면 쓰기 자체를 막는다.
- 일정 시간 비교, 틀린 키 5번이면 그 IP 15분 잠금(다시 틀릴 때마다 두 배, 최대 24시간).
- 화면은 틀린 키를 저장해 두지 않는다(열 때마다 틀림이 쌓여 잠기는 것 방지).
- 모든 쓰기·지우기는 `overrides_log`에 남는다. IP는 원문 대신 해시 앞 12자.
- 본문 256KB·항목 500개·값 2000자·이름 형식 제한. 공개 읽기는 15초 메모리 캐시(D1 무료 읽기 한도 보호).
- 허용 주소(CORS)는 운영 `https://meongkune.github.io`와 기존 개발 주소만. 새 개발 주소는 `worker/.dev.vars`의 `DEV_ORIGINS`로만 연다.
- 응답에 `nosniff`·`no-store`·`no-referrer`.

## 배포 (2026-12-13 worker 배포됨)
```
cd worker
npx wrangler d1 execute mini-fm-db --remote --file=schema.sql   # 표 만들기 (여러 번 실행해도 안전)
npx wrangler secret put ADMIN_KEY                               # 관리자 키 (20자 이상, 어디에도 적지 말 것)
npx wrangler deploy
```
확인: `https://mini-fm-talk.meongkune.workers.dev/health`에 `"admin":true`. 프런트(/admin 화면·게임 덮어쓰기)는 이 브랜치가 main에 합쳐져 Pages가 다시 배포돼야 github.io에 보인다.

## 로컬 시험
```
cd worker
# .dev.vars (gitignore): ADMIN_KEY=20자 이상 아무 키 / DEV_ORIGINS=http://localhost:5310
npx wrangler d1 execute mini-fm-db --local --file=schema.sql
npx wrangler dev --local --port 8800
```
프런트는 `frontend/.env.development.local`에 `VITE_CLOUD_API=http://localhost:8800`, 개발 서버 포트 5310.

## 후속 작업
- 굳히기: 손질 층을 원본 JSON에 반영해 저장소에 커밋(원본으로 승격) — 예전 /admin/legacy의 GitHub 커밋 기능과 연결.
- 구단 정보 수정(kind `team`), 선수 추가(`add`)·이적(`transfer`), 팀·리그 추가.
- 여러 칸 한꺼번에 고치기(팀 전체 속도 등), 다른 팀 선수와 나란히 비교.
- 엔진에서 `pace` 읽기 (engine/teamplay).
- 기록 옮기기로 가져온 게임은 그 기기에 고정본이 없어 지금의 서버 손질본을 쓴다 — 세이브에 손질본을 담는 것은 세이브 작업 때.
- 더 강한 보호가 필요하면: 관리 쓰기를 별도 worker로 떼고 Cloudflare Access(무료 50명)로 감싸기, 또는 WAF 속도 제한 규칙(무료 1개).
- 도메인을 옮기면 worker의 `ALLOWED`와 프런트의 worker 주소만 바꾼다.
