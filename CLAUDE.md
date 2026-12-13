# Mini FM — 작업 안내 (새 세션은 여기부터)

## 엔진·전술을 만질 때 먼저 읽을 것 (이 순서로)

1. `docs/ENGINE_REFERENCE.md` **9절 "이어받기"** — 지금 엔진의 뼈대, 기준과 다르게 둔 값, 숫자, 남은 순서, 시험해서 효과 없던 것
2. `docs/ENGINE_REFERENCE.md` 1~8절 — 엔진이 따르는 기준(FM26 가이드 요약)과 골격 로드맵
3. `docs/OPEN_FOOTBALL_NOTES.md` — 기준으로 삼는 open-football 저장소의 구조·식 정리
4. `docs/TROUBLESHOOTING.md` 115번 이후 — 실시간 엔진을 고친 경위(증상·원인·해결·검증)

## 엔진이 어디 있나

- `frontend/src/engine/live.js` — 실시간 엔진(0.1초 틱, 22명이 매 순간 판단). 맨 위 `LIVE` 객체가 모든 손잡이다. 켜고 끄며 비교할 수 있다
- `frontend/src/engine/team.ts` — 팀 단위 판단(누가 압박·커버·마크인지)
- `frontend/src/engine/match.js` — 경기 흐름(실시간 엔진을 감싼다) · `quickMatch`는 빠른 엔진으로 따로 둔다
- 시험 화면: 개발 서버의 `/live-demo`

## 재는 도구 (고치기 전·후에 같은 경기로 비교)

- `node tools/live_tempo.mjs 4` — 박자·붙은 수비·패스 길이
- `node tools/live_shots.mjs 8` — 슛이 어느 거리에서 나오고 얼마나 들어가나
- `node tools/live_snap.mjs` — 22명 위치를 글자 격자로(대형은 평균 말고 이것으로 본다)
- `node tools/check_live.mjs 100` — 결과 분포 + 건너뛰기·이어 하기 결정성(단계 끝에만, 약 10분)
- 손잡이 실험: `LIVE='{"키":값}' node tools/...`

## 일하는 법 (사용자가 정한 것)

- 장면을 지적받으면 규칙을 지어내지 않는다. 기준 문서·open-football 원본의 구조와 식에서 고친다
- 지적받은 장면을 재는 숫자를 먼저 만들고, 같은 4~8경기로 전·후를 비교한다. 효과가 안 보이면 되돌린다
- 골 수보다 움직임이 납득되는 것이 먼저다
- 난수는 `match.rng`·해시만(`Math.random` 금지). 같은 seed면 결과가 같아야 하고, 배속·건너뛰기·이어 하기가 같아야 한다
- 큰 수정은 `docs/TROUBLESHOOTING.md`에 증상·원인·해결·검증으로 남긴다
- 화면 변경은 개발 서버에서 실제 클릭으로 확인한다
