# 관리자 손질 층 (선수 데이터 관리)

원본 데이터(`frontend/public/data` + 수입 데이터 병합)는 그대로 두고, 관리자가 바꾼 칸만 Cloudflare D1 `overrides` 표에 한 줄씩 저장한다.
게임은 원본을 읽은 직후 그 위에 덮는다. 데이터를 다시 수입해도 손질은 남는다.

```
수입 작업(GitHub Actions) ─▶ 저장소 JSON ─▶ GitHub Pages
/admin ─(관리자 키)─▶ Worker(mini-fm-talk) ─▶ D1 overrides
게임: 원본 JSON 읽기 → /overrides 받아 덮기 → 새 게임 시작
```

## 동작
- 화면: `/admin` (리그 → 팀 → 선수 → 프로필·기본 능력치·속도·레이더(GK는 GK 능력치)·세부 능력치). 예전 커밋 방식 화면은 `/admin/legacy`.
- 원본과 다른 칸은 노란 줄, 칸별·선수 전체 '원래 값으로'(저장해야 반영). 고치지 않은 칸은 다른 칸이 바뀌어도 화면 값 그대로 유지.
- 저장 키: (league, season, kind, target, field). 지금 kind는 `player`만. `base`에 처음 고칠 때의 원본을 남겨, 재수입으로 원본이 바뀌면 '원본 바뀜 a→b'를 표시.
- 속도(`pace`): 원본에 없음. 비우면 '자동'. 값은 선수 객체의 `pace`로 들어가고, 엔진이 읽는 부분은 엔진 작업(engine/teamplay)에서 맞춘다.
- 반영 시점: 진행 중인 게임이 없을 때 받은 손질본을 `localStorage['mini-fm-overrides-pin']`에 고정 → 그 게임 동안은 계속 그 손질본. 새 게임(세이브에 팀 없음)일 때 새로 받는다.
- worker를 못 부르면(오프라인·미배포·2.5초 넘음): 고정본, 없으면 원본 그대로 게임 진행.
- 권한: 읽기(GET /overrides)는 누구나(허용 주소에서), 쓰기(PUT/DELETE)는 `X-Admin-Key`가 Cloudflare 비밀값 `ADMIN_KEY`와 같을 때만. 키는 관리자 화면에서 한 번 입력 → 그 브라우저 localStorage에만.

## 배포하려면 (사용자가 직접)
```
cd worker
npx wrangler d1 execute mini-fm-db --remote --file=schema.sql   # overrides 표 만들기 (여러 번 실행해도 안전)
npx wrangler secret put ADMIN_KEY                               # 관리자 키 (아무 데도 적지 말 것)
npx wrangler deploy                                             # worker 배포
```
그다음 이 브랜치를 main에 합치면 Pages가 프런트를 다시 배포한다. 확인: `https://mini-fm-talk.meongkune.workers.dev/health`에 `"admin":true`.

## 로컬 시험
```
cd worker
echo ADMIN_KEY=아무키 > .dev.vars                                # .gitignore에 있음
npx wrangler d1 execute mini-fm-db --local --file=schema.sql
npx wrangler dev --local --port 8800
```
프런트는 `frontend/.env.development.local`에 `VITE_CLOUD_API=http://localhost:8800`. 개발 서버 포트 5310은 worker 허용 주소에 추가해 둠.

## 후속 작업
- 재수입 뒤 비교 화면: '원본 바뀜' 칸만 모아 보기, 칸별 '내 값 유지 / 새 원본 따르기'.
- 원본에 없는 선수(이적·은퇴로 사라진 id)의 손질 목록과 정리 버튼.
- 굳히기: 손질 층을 JSON으로 내보내 저장소에 커밋(원본으로 승격).
- 구단 정보 수정(kind `team`), 선수 추가(`add`)·이적(`transfer`), 팀·리그 추가 — 같은 표에 kind만 늘린다.
- 변경 기록(누가·언제·무엇을), 여러 칸 한꺼번에 고치기(팀 전체 속도 등).
- 엔진에서 `pace` 읽기 (engine/teamplay).
- 기록 옮기기로 가져온 게임은 그 기기에 고정본이 없어 지금의 서버 손질본을 쓴다 — 세이브에 손질본 버전을 함께 담는 것은 세이브 작업 때.
- 도메인을 옮기면 worker의 `ALLOWED`(CORS)와 프런트의 worker 주소만 바꾼다.
