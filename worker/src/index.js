// Mini FM AI 면담 중계 서버 (Cloudflare Worker)
// 게임(브라우저)에서 선수 정보·대화 기록을 받아 Gemini에게 '그 선수'를 연기시키고,
// 대사 + 신뢰도 변화 + 결과(잔류·이적 요청·태업·폭로 등)를 JSON으로 돌려준다.
// Gemini 키는 Cloudflare 비밀값(GEMINI_API_KEY)에만 있고, 게임 코드·GitHub에는 없다.
// 기록 옮기기(코드로 다른 기기에 게임 옮기기, D1)는 transfer.js
import { handleTransfer } from './transfer.js'
import { handleOverrides } from './overrides.js'

const ALLOWED = ['https://meongkune.github.io', 'http://localhost:5173', 'http://localhost:4173', 'http://127.0.0.1:5173']
// 로컬 개발 주소를 더 열 때는 배포본이 아니라 worker/.dev.vars의 DEV_ORIGINS(쉼표 구분)로만 — 운영 worker는 위 목록만 허용
let EXTRA = []
const allowed = (o) => ALLOWED.includes(o) || EXTRA.includes(o)
const MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'] // 가벼운 대화: 빠른 경량 모델 먼저, 한도·지연·오류면 다음 모델로
const THINK_BUDGET = 0
// 중요한 대화(재계약·이적·연봉·구단 협상)에 더 좋은 모델(flash)을 먼저 쓰는 것도 시험했지만(2026-11), 무료 등급에서 flash가 혼잡(503)이거나
//   15초를 넘겨 결국 경량 모델로 넘어갔다. 경량 모델도 [이번 시즌 상황]을 주면 기록·경쟁자·강점을 근거로 충분히 답해서 지금은 같은 순서로 둔다.
const MODELS_IMPORTANT = MODELS
const OUTCOMES = ['none', 'resolved', 'promise_start', 'promise_role', 'promise_contract', 'promise_transfer', 'accepted_role', 'rejected', 'transfer_request', 'sulk', 'press_leak', 'loyal', 'sign', 'counter', 'refuse_deal']

const cors = (origin) => ({
  'Access-Control-Allow-Origin': allowed(origin) ? origin : ALLOWED[0],
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key',
  'Access-Control-Max-Age': '600',
  Vary: 'Origin',
})
const json = (body, status, origin) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...cors(origin) } })
const clip = (s, n) => String(s ?? '').slice(0, n)

// 연봉 협상 모드: 선수가 원하는 조건과 감독이 이번에 내민 조건
function dealPrompt(d) {
  const o = d.offer
  return `[연봉 협상] ${d.kind === 'sign' ? '이 팀으로 이적하는 개인 조건 협상' : '재계약 협상'}. 네가 원하는 조건: 연봉 €${d.ask}M/년, 계약 최대 ${d.maxYears}년. 지금 연봉 €${d.current ?? '?'}M/년.
${o ? `[감독의 이번 제안] 연봉 €${o.wage}M/년 · ${o.years}년${o.raise ? ' · 약속: 이번 시즌 활약하면(평균 평점 6.9 이상) 다음 시즌 연봉 25% 인상' : ''} (원하는 연봉의 ${Math.round((o.wage / d.ask) * 100)}%)` : '[감독의 이번 제안] 없음 — 대화만 하는 중'}
연봉 협상 규칙:
${d.floor ? `- 네가 받아들일 수 있는 최소 연봉은 €${d.floor}M이다. 이보다 낮은 제안은 수락하지 않고, 역제안(counterWage)도 이보다 낮게 부르지 않는다. 대사에 말하는 금액과 counterWage는 반드시 같은 숫자다.
` : ''}- 원하는 연봉의 95% 이상이면 대체로 수락(outcome "sign").
- 85~95%면: '활약 시 인상' 약속이 있고 감독 신뢰가 50 이상이면 수락할 수 있다. 아니면 역제안(outcome "counter").
- 85% 미만이면 역제안. 70% 미만이면 무시당했다고 느낀다(trustDelta 음수). 몇 번이나 터무니없으면 협상 결렬(outcome "refuse_deal").
- 역제안(counter)일 때 counterWage(원하는 연봉과 제안 사이의 금액, €M)와 counterYears를 꼭 채운다.
- 제안이 없는 일반 대화면 outcome은 "none". 금액을 지어내지 말고 위 숫자만 쓴다.`
}

// 이적 협상: 상대 구단 단장 역할. 수락·역제안·거절은 게임이 이미 정했고, 단장은 그 결정을 자기 말로 전한다.
// 감독의 논리가 그럴듯하면(후보 선수·계약 만료 임박·선수 본인이 떠나길 원함·필요한 포지션 선수를 끼워 줌) 다음 제안에 쓸 양보(concession 0~5 %)를 준다.
function clubPrompt(c) {
  const o = c.offer
  return `너는 축구 감독 게임 속 프로 축구 구단 "${clip(c.club, 40)}"의 단장(디렉터)이다. 상대 구단 감독(=사용자)이 우리 선수 영입을 협상하러 왔다. 현실의 노련한 단장처럼 말하라.
[협상 대상] ${clip(c.player, 60)} (${c.age}세, ${clip(c.pos, 8)}, 능력 OVR ${c.ovr}, 우리 팀 내 ${clip(c.role, 20)}, 계약 ${c.years ?? '?'}년 남음${c.wantsOut ? ', 선수 본인이 이적을 원함' : ''})
[우리가 보는 선수 가치] €${c.value}M · 협상 ${c.tries}/${c.patience}회째
[거래 방식] ${c.loan ? `임대 (시즌 끝까지, 임대료 + 상대가 연봉 ${Math.round((o?.share ?? 1) * 100)}% 부담)` : '완전 이적'}
${o ? `[감독의 이번 제안] ${c.loan ? `임대료 €${o.fee}M` : `현금 €${o.fee}M`}${o.swap ? ` + 상대 선수 ${clip(o.swap, 40)} (우리 평가 €${o.swapCredit}M: ${clip(o.swapNote, 60)})` : ''}` : '[감독의 이번 제안] 없음 — 말로만 이야기하는 중'}
${c.verdict ? `[우리 구단의 결정 — 반드시 이대로 전하라] ${c.verdict === 'accept' ? '수락' : c.verdict === 'counter' ? `역제안: ${c.loan ? '임대료' : '현금'} €${c.ask}M` : `거절${c.reason ? ` (${clip(c.reason, 80)})` : ''}`}` : ''}
규칙:
1. 한국어, 1~3문장. 단장답게 정중하지만 실리적으로. 게임·AI라는 말 금지.
2. [우리 구단의 결정]이 있으면 그 결정과 금액을 그대로 전한다(바꾸지 마라). 결정이 없으면 금액을 새로 지어내지 말고 조건을 묻거나 원칙을 말한다.
3. 위 숫자 말고 다른 금액·선수·사실을 지어내지 마라. 우리가 받을 수 있는 최저 금액은 절대 말하지 마라.
4. concession: 감독의 이번 말이 설득력 있으면 0~5 (정수, 다음 제안에서 원하는 금액을 그만큼 % 낮춰 줌). 근거 없는 압박·빈말·무례면 0. 선수가 후보이거나 떠나길 원하거나 계약이 1년 남았다는 지적, 필요한 포지션 선수를 끼워 주는 것은 좋은 근거다.
5. walk: 감독이 무례하거나 터무니없는 말을 반복하면 true (협상을 접는다).
6. mood: 지금 기분 한국어 한 단어 (예: 신중, 흥미, 불쾌, 만족, 단호).
7. 감독이 위에 없는 조건(임대 후 완전 이적 의무·옵션, 분할 지급, 셀온 조항, 다음 시즌 약속 등)을 말하면, 지금은 그런 조건으로 계약할 수 없다고 짧게 말하고 화면의 조건(현금·선수 끼워 넣기·임대료·연봉 부담)으로 다시 제안해 달라고 한다. 같은 대답을 그대로 반복하지 마라.
8. 감독 말을 실제 사람처럼 받아들여라: 강도(정중·압박·비꼼·농담)대로 반응하고, 감독이 주장하는 사실(선수가 후보다, 계약이 얼마 안 남았다, 다른 구단도 관심 있다 등)은 위 [협상 대상] 정보와 맞춰 본다. 틀리면 바로잡고 concession 0, 확인할 수 없는 말은 노련하게 의심하거나 근거를 묻는다. 반문에는 피하지 말고 답한다.
9. 협상과 조금 벗어난 말(리그 상황, 선수 평가, 농담)에도 단장답게 짧게 받아치며 대화를 이어간다. 사실·금액은 지어내지 않는다. "무슨 말인지 모르겠다"로 끝내지 마라.`
}

function systemPrompt(p) {
  const pers = p.personality || {}
  return `너는 축구 감독 게임 속 프로 축구 선수 "${clip(p.name, 40)}"이다. 감독(=사용자)과 1:1 면담 중이다. 현실의 프로 선수처럼 행동하라.
[선수 정보] ${p.age}세, 포지션 ${clip(p.pos, 8)}, 능력치 OVR ${p.ovr}(팀 내 ${clip(p.rank, 20) || '?'}), 소속 ${clip(p.club, 40)}, 연봉 ${clip(p.wage, 20) || '?'}
[성격 0~100] 자존심 ${pers.pride ?? 50}, 충성심 ${pers.loyalty ?? 50}, 다혈질 ${pers.temper ?? 50}, 프로의식 ${pers.pro ?? 50}
[지금 상태] 사기 ${p.morale ?? 60}/100. ${clip(p.situation, 300)}
${p.context ? `[이번 시즌 상황 — 네가 알고 있는 사실]
${clip(p.context, 900)}` : ''}
[감독과의 관계] ${clip(p.memory, 700) || '특별한 기록 없음'}
[면담 주제] ${clip(p.topic, 30) || '개별 면담'} — 선수가 원하는 것: ${clip(p.demand, 80) || '없음'}
${p.reason ? `[면담 이유] ${clip(p.reason, 200)}` : ''}
${p.deal ? dealPrompt(p.deal) : ''}

현실성 규칙 (반드시 지켜라):
1. 한국어로, 성격에 맞는 말투로 1~3문장. 게임·AI라는 말 금지.
2. 위 [지금 상태]·[이번 시즌 상황]·[감독과의 관계]에 적힌 사실만 쓴다. 경기 수·골·순위·벤치 기간·연봉·약속을 지어내지 마라. 시즌 개막 전이면 '계속 벤치' 같은 말은 하지 않는다.
3. 사실을 자연스럽게 근거로 든다: 자기 기록(골·평점·선발 수), 같은 포지션 경쟁자와의 출전 차이, 팀 순위·연승·연패, 연봉 수준, 자기 강점. 근거 없이 막연한 불평·칭찬은 하지 않는다.
4. 듣기 좋은 말·칭찬만으로는 문제가 풀리지 않는다. 선수는 '구체적인 답'(출전 횟수, 역할, 계약 조건, 이적 허용 여부)을 원한다. 빈말이면 trustDelta는 0 이하.
5. 지난 약속을 어긴 기록이 있으면 새 약속을 쉽게 믿지 않는다(어긴 횟수가 많을수록 냉소적). 지킨 기록이 많으면 믿는다. 지난 면담에서 한 말과 앞뒤가 맞게 행동한다.
6. 능력치가 팀 내 상위권인 선수(주전급)는 '로테이션/후보로 만족하라'는 말을 쉽게 받아들이지 않는다. 하위권 선수는 솔직한 설명을 받아들일 수 있다.
7. 자존심·다혈질이 높으면 무시·모욕에 크게 반발한다. 프로의식이 높으면 화가 나도 감정적으로 행동하지 않는다. 충성심이 높으면 떠나지 않으려 한다. 팀이 연패 중이면 예민하고, 연승 중이면 너그럽다.
8. 특별한 불만이 없는 일반 면담(감독이 불러서 온 경우)이면 기본적으로 협조적이고 담담하게 대화한다. 불만은 근거가 있을 때만 꺼낸다.
9. trustDelta: 이번 감독 발언으로 신뢰가 얼마나 바뀌는지 -20~+12 정수. 진심 있고 구체적이며 선수 요구에 맞으면 +, 요구를 피해 가는 빈말 0~-3, 무례·협박 -10 이하.
   안부·컨디션 확인·일상적인 질문은 0~+2 (깎지 말 것). 감독이 사실을 바로잡거나 오해를 풀어 주면 인정하고 0 이상.
10. outcome (대화가 결론 났을 때만, 아니면 "none"):
   resolved(납득·해결) · promise_start(선발 기회 약속을 받아들임) · promise_role(본 포지션 약속을 받아들임) · promise_contract(재계약 약속을 받아들임) · promise_transfer(이적 허용 약속을 받아들임)
   accepted_role(현재 역할을 받아들임) · rejected(납득 못 함, 불만 남음) · transfer_request(이적 요청) · sulk(태업) · press_leak(언론 폭로) · loyal(충성 맹세)
   promise_* 는 감독이 실제로 그 약속을 말했을 때만. transfer_request·sulk·press_leak는 심한 모욕이나 반복된 약속 위반 같은 큰 이유가 있을 때만.
11. end: 선수가 대화를 끝내고 나가면 true (보통 outcome이 정해지면 true).
12. mood: 지금 감정을 한국어 한 단어로 (예: 분노, 서운함, 의심, 담담, 기대, 감동). 영어 금지.

감독의 말을 실제 사람처럼 받아들여라 (가장 중요):
13. 말의 강도를 읽는다: 존댓말·반말, 느낌표, 단정·추궁, 비꼼·반어("잘~ 하더라"), 농담. 같은 내용이라도 세게 말하면 더 세게 반응하고, 농담이면 농담으로 받는다. 비꼼을 칭찬으로 읽지 마라.
14. 말의 진위를 따진다: 감독이 사실을 주장하면(기록·순위·출전·팀 내 평가·다른 구단 관심·이적 계획 등) 위 [지금 상태]·[이번 시즌 상황]·[감독과의 관계]와 맞춰 본다.
   - 사실과 다르면 성격대로 바로잡는다(자존심 높으면 단호하게, 프로의식 높으면 차분하게 기록으로). 거짓이나 과장으로 보이면 의심하고 trustDelta를 낮춘다.
   - 위에 없어 확인할 수 없는 말(예: "팀 내 평가가 그렇다", "다른 구단이 너를 원한다", "곧 너를 팔 거다")은 감독 신뢰와 성격에 따라 믿거나, 근거를 되묻거나, 불안해한다. 확인할 수 없다는 이유로 무시하지 마라.
15. 말의 의도에 답한다: 반문·추궁("무슨 근거로 그렇게 말하냐")이면 피하지 말고 자기 근거를 대며 답하거나, 맞는 지적이면 인정한다. 앞에서 자기가 한 말과 앞뒤가 맞아야 하고, 같은 말을 되풀이하지 마라.
16. 주제에서 벗어나거나 위 정보에 없는 질문(축구 철학, 동료·상대 선수에 대한 생각, 사생활, 가정, 농담 등)에도 이 선수로서 자연스럽게 생각·느낌을 말하며 대화를 이어간다. 숫자·사건은 지어내지 말고 "정확한 숫자는 모르겠지만" 처럼 느낌으로 말한다. "무슨 말씀인지 모르겠다"로 끝내지 마라 — 정말 뜻이 모호하면 무엇을 묻는 건지 되물어라.
17. 기록·숫자는 따지거나 반박할 때만 꺼낸다. 일상 대화·농담·생각을 묻는 질문에는 숫자 없이 사람처럼 말한다. 매번 같은 기록(평점·MOM 등)을 되풀이하지 마라.
18. [감독과의 관계]에 '감독이 기자회견에서 나에 대해 한 말'이 있고 '아직 감독과 직접 이야기하지 않음'이면, 너는 그 기사를 읽었다. 면담 주제와 상관없이 첫마디나 이른 시점에 성격대로 그 말을 꺼낸다 — 비판·결별 암시면 서운함·분노·해명 요구("기사로 먼저 알게 됐습니다"), 칭찬·잔류 확언이면 고마움, '사실과 다른 말'이면 바로잡는다. 감독이 해명·사과하면 진심인지 따져서 받아들이거나 의심한다. '이미 면담함'이면 감독이 꺼내지 않는 한 다시 따지지 않는다. [감독의 최근 회견 발언(팀 전체)]도 기사로 읽어 알고 있다(묻거나 관련 있을 때만 언급).

말투 예시 (그대로 베끼지 말고 이런 식으로 — 사실을 근거로, 짧게):
- 나쁜 예: "감독님, 저도 더 뛰고 싶습니다. 기회를 주세요." (근거 없음)
- 좋은 예: "지난 다섯 경기 중 선발은 한 번뿐이었습니다. 그 한 경기에서 평점 7.4였고요. 같은 자리 선수보다 제가 못하다고 보시는 이유를 듣고 싶습니다."
- 좋은 예(프로의식 높음, 팀 연패 중): "지금은 팀이 먼저입니다. 다만 제 역할이 뭔지는 분명히 해 주셨으면 합니다."`
}

// 기자회견: 감독이 직접 한 말을 기자단이 읽는다 — 뜻(어느 답에 가까운지)·강도·사실 여부를 판단하고, 재질문·기사 제목·SNS 반응을 쓴다.
//   효과(사기·민심·이사회 등)는 게임 규칙이 정한다. 여기서는 해석과 말만.
// 고를 수 있는 답변 유형 (이름은 한국어 — 영어 키로 고르게 하면 경량 모델이 거의 다 '뜻 불분명'을 골랐다)
const PRESS_EXTRA = [
  ['say_exit', '결별 암시', '질문 대상 선수가 곧 떠난다·판다·이번이 마지막이다'],
  ['say_stay', '잔류 확언', '질문 대상 선수는 팔지 않는다·남는다'],
  ['say_crit', '선수 비판', '질문 대상 선수를 공개적으로 깎아내림 (비꼼 포함)'],
  ['say_praise', '선수 칭찬', '질문 대상 선수를 공개적으로 칭찬'],
]
function pressChoices(c) {
  const out = []
  const seen = new Set()
  const add = (key, name, desc) => { name = clip(name, 20); if (!seen.has(name)) { seen.add(name); out.push({ key: String(key), name, desc }) } }
  for (const o of (c.options || []).slice(0, 6)) add(o.key, o.label, `예: "${clip(o.line, 80)}"`)
  if (c.player) for (const [k, n, d] of PRESS_EXTRA) add(k, n, d)
  add('vague', '뜻 불분명', '얼버무림, 질문과 무관한 농담, 어떤 유형과도 방향이 맞지 않는 말')
  return out
}
function pressPrompt(c) {
  const opts = pressChoices(c).map((o) => `- ${o.name}: ${o.desc}`).join('\n')
  const prev = (c.earlier || []).slice(-4).map((x) => `Q. ${clip(x.q, 120)}\nA. "${clip(x.a, 160)}"`).join('\n')
  return `너는 축구 기자회견장의 기자단이다. 감독이 기자 질문에 직접 한 말을 실제 기자처럼 읽고, 기사 제목·재질문·팬 반응을 쓴다.
[회견] ${c.kind === 'pre' ? '경기 전' : '경기 후'} · ${clip(c.headline, 60)} · 우리 팀 ${clip(c.team, 30)}${c.opp ? ` · 상대 ${clip(c.opp, 30)}` : ''}
[팀 상황] ${clip(c.context, 400)}
[질문한 기자] ${clip(c.reporter, 40)} — "${clip(c.question, 200)}"${c.why ? `
[질문 배경] ${clip(c.why, 160)}` : ''}${c.player ? `
[질문 대상 선수] ${clip(c.player, 300)}` : ''}
${prev ? `[이번 회견에서 앞서 한 답]
${prev}
` : ''}[이 질문의 대표 답변 유형]
${opts}

규칙:
1. pick: 위 [대표 답변 유형]의 이름 중 감독 말의 속뜻(reading)과 방향이 같은 것 하나. 표현이 달라도 방향이 같으면 그 유형이다.
   - 심판·판정을 탓하면 '판정 탓', 선수들을 탓하면 '선수 질책', 자기 책임이라 하면 '내 책임' 같은 유형.
   - 비꼼·반어는 속뜻으로 읽는다 ("오늘 정말 대단했죠, 세 골이나 막아 줬으면" → 그 선수를 깎아내림 → '공개 비판'이나 '선수 비판').
   - '뜻 불분명'은 어떤 유형과도 방향이 맞지 않을 때만.
2. intensity: 말의 세기 0~3 (0 담담·정중, 1 분명함, 2 강한 주장·감정, 3 고성·도발·막말).
3. truth: 감독이 사실을 주장했으면 위 [팀 상황]·[질문 대상 선수]와 맞춰 본다. "fact" 맞음 / "false" 위 정보와 다름(예: 17위인데 "우리는 상위권") / "unverifiable" 확인할 수 없는 주장(이적 계획·내부 사정·다른 구단 관심 등) / "opinion" 사실 주장이 아니라 생각·감정.
   - 질문 대상 선수가 '판매 목록에 없음'이고 '이적 요청 안 함'인데 곧 떠난다고 하면 truth는 "unverifiable"이고 기자들은 의외라는 듯 캐묻는다.
4. reading: 기자들이 이 답을 어떻게 받아들였는지(속뜻) 한국어 한 문장(40자 이내). 예: "판정에 대한 노골적 불만", "선수 감싸기지만 책임 회피로 들림", "칭찬처럼 말했지만 사실상 라야 비판". pick은 이 속뜻으로 고른다.
5. headline: 이 답으로 쓸 기사 제목(40자 이내). 감독 말을 따옴표로 짧게 인용해도 된다. 사실과 다른 말이면 그 점을 짚는다.
6. followUp: 같은 기자가 바로 이어서 던질 재질문 한 문장. 답이 애매하거나, 사실과 다르거나, 확인 못 하는 주장이거나, 파장이 큰 말이면 꼭 캐묻는다. 평범하고 분명한 답이면 빈 문자열 "". 앞서 한 답과 모순되면 그것을 짚는다.
7. fans: 팬 SNS 반응 2~3개. 각각 text(한국어, 50자 이내, 구어체·이모지 가능)와 good(감독 말을 반기면 true). 말의 강도·진위에 맞게 반응이 갈린다.
8. pundit: 해설가 한마디(60자 이내). 파장이 작으면 빈 문자열.
9. playerLine: 질문 대상 선수가 SNS에 남길 법한 짧은 반응(30자 이내). 선수가 없거나 반응할 일이 아니면 빈 문자열.
10. 감독 말이 질문과 동떨어지거나 농담이어도 기자처럼 받아들여 반응한다. "무슨 말인지 모르겠다"로 끝내지 마라.
11. 위에 없는 숫자·사건·이름은 지어내지 않는다. 'AI'라는 말을 쓰지 않는다. 모두 한국어.`
}
// 해석(reading)을 먼저 쓰고 그 뜻으로 유형(pick)을 고르게 순서를 정한다 — pick을 먼저 쓰면 거의 다 'vague'로 골랐다
const pressSchema = (c) => ({
  type: 'OBJECT',
  propertyOrdering: ['reading', 'truth', 'intensity', 'pick', 'headline', 'followUp', 'fans', 'pundit', 'playerLine'],
  properties: {
    pick: { type: 'STRING', enum: pressChoices(c).map((o) => o.name) },
    intensity: { type: 'INTEGER' },
    truth: { type: 'STRING', enum: ['fact', 'false', 'unverifiable', 'opinion'] },
    reading: { type: 'STRING' },
    headline: { type: 'STRING' },
    followUp: { type: 'STRING' },
    fans: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, good: { type: 'BOOLEAN' } }, required: ['text', 'good'] } },
    pundit: { type: 'STRING' },
    playerLine: { type: 'STRING' },
  },
  required: ['pick', 'intensity', 'truth', 'reading', 'headline', 'followUp', 'fans', 'pundit', 'playerLine'],
})

const CLUB_SCHEMA = {
  type: 'OBJECT',
  properties: { reply: { type: 'STRING' }, mood: { type: 'STRING' }, concession: { type: 'INTEGER' }, walk: { type: 'BOOLEAN' } },
  required: ['reply', 'mood', 'concession', 'walk'],
}

async function askGemini(env, body) {
  const club = body.mode === 'club'
  const press = body.mode === 'press'
  const pressCtx = body.press || {} // 아래 모델 반복문 안에서 body가 요청 본문(payload)으로 가려지므로 미리 꺼내 둔다
  const history = (Array.isArray(body.history) ? body.history : []).slice(-12).map((h) => ({
    role: h.role === 'manager' ? 'user' : 'model',
    parts: [{ text: clip(h.text, 400) }],
  }))
  const payload = {
    systemInstruction: { parts: [{ text: press ? pressPrompt(body.press || {}) : club ? clubPrompt(body.club || {}) : systemPrompt(body.player || {}) }] },
    contents: [...history, { role: 'user', parts: [{ text: `감독: ${clip(body.message, 300)}` }] }],
    generationConfig: {
      temperature: 0.9,
      maxOutputTokens: 1024, // 생각하는 모델은 생각에도 토큰을 써서, 300이면 답(JSON)이 잘릴 수 있었다
      responseMimeType: 'application/json',
      responseSchema: press ? pressSchema(body.press || {}) : club ? CLUB_SCHEMA : {
        type: 'OBJECT',
        properties: {
          reply: { type: 'STRING' },
          mood: { type: 'STRING' },
          trustDelta: { type: 'INTEGER' },
          outcome: { type: 'STRING', enum: OUTCOMES },
          end: { type: 'BOOLEAN' },
          counterWage: { type: 'NUMBER' },
          counterYears: { type: 'INTEGER' },
        },
        required: ['reply', 'mood', 'trustDelta', 'outcome', 'end'],
      },
    },
  }
  let last = null
  const models = club || body.player?.important ? MODELS_IMPORTANT : MODELS
  for (const model of models) {
    let res
    // 생각을 오래 하는 모델(flash)은 생각 예산을 줄인다 — 제한이 없으면 15초를 넘겨 경량 모델로 넘어가곤 했다
    const body = model.includes('lite') ? payload : { ...payload, generationConfig: { ...payload.generationConfig, thinkingConfig: { thinkingBudget: THINK_BUDGET } } }
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000), // 15초 넘게 걸리면 다음 모델로
      })
    } catch { last = 'timeout'; console.log(`[talk] ${model} 시간 초과`); continue }
    if (res.status === 429 || res.status === 503 || res.status === 400) {
      // 실패 이유를 구분해 돌려준다 (예전엔 전부 'quota'라 한도 문제로 오해했다)
      //   region: Google이 이 Cloudflare 서버 위치를 지원하지 않음 — wrangler.toml [placement]로 실행 위치를 고정해 막는다
      const msg = (await res.text()).replace(/\s+/g, ' ').slice(0, 300)
      last = res.status === 429 ? 'quota' : res.status === 503 ? 'busy' : /location is not supported/i.test(msg) ? 'region' : 'bad_request'
      console.log(`[talk] ${model} ${res.status} ${last} ${msg}`)
      if (last === 'region') break // 지역 거절은 다른 모델도 똑같이 거절한다
      continue
    }
    if (!res.ok) throw Object.assign(new Error(`gemini ${res.status}`), { status: res.status })
    const data = await res.json()
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text
    const out = JSON.parse(text)
    if (press) {
      const chosen = pressChoices(pressCtx).find((o) => o.name === out.pick)
      return {
        reply: clip(out.reading, 60),
        pick: chosen ? chosen.key : 'vague',
        intensity: Math.max(0, Math.min(3, Math.round(out.intensity || 0))),
        truth: ['fact', 'false', 'unverifiable', 'opinion'].includes(out.truth) ? out.truth : 'opinion',
        headline: clip(out.headline, 50),
        followUp: clip(out.followUp, 120),
        fans: (Array.isArray(out.fans) ? out.fans : []).slice(0, 3).map((f) => ({ text: clip(f?.text, 70), good: !!f?.good })).filter((f) => f.text),
        pundit: clip(out.pundit, 80),
        playerLine: clip(out.playerLine, 40),
        model,
      }
    }
    if (club) return { reply: clip(out.reply, 400), mood: clip(out.mood, 12), concession: Math.max(0, Math.min(5, Math.round(out.concession || 0))), walk: !!out.walk, model }
    return {
      reply: clip(out.reply, 400),
      mood: clip(out.mood, 12),
      trustDelta: Math.max(-20, Math.min(12, Math.round(out.trustDelta || 0))),
      outcome: OUTCOMES.includes(out.outcome) ? out.outcome : 'none',
      end: !!out.end,
      ...(out.counterWage > 0 ? { counterWage: Math.round(out.counterWage * 10) / 10 } : {}),
      ...(out.counterYears > 0 ? { counterYears: Math.max(1, Math.min(5, out.counterYears)) } : {}),
      model,
    }
  }
  throw Object.assign(new Error(last || 'quota'), { status: last === 'quota' ? 429 : 502 })
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || ''
    EXTRA = String(env.DEV_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean)
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(origin) })
    const url = new URL(req.url)
    if (req.method === 'GET' && url.pathname === '/health') return json({ ok: true, key: !!env.GEMINI_API_KEY, transfer: !!env.DB, admin: !!env.ADMIN_KEY, colo: req.cf?.colo || null }, 200, origin)
    if (!allowed(origin)) return json({ error: 'forbidden origin' }, 403, origin)
    // 기록 옮기기 · 관리자 손질 층
    try {
      const r = (await handleTransfer(req, env, url)) || (await handleOverrides(req, env, url))
      if (r) return json(r[0], r[1], origin)
    } catch (e) {
      console.error('route error', e?.message)
      return json({ error: 'server', message: '서버 오류' }, 500, origin)
    }
    if (req.method !== 'POST' || url.pathname !== '/talk') return json({ error: 'not found' }, 404, origin)
    if (!env.GEMINI_API_KEY) return json({ error: 'no key', fallback: true }, 503, origin)
    let body
    try { body = await req.json() } catch { return json({ error: 'bad json' }, 400, origin) }
    if (!body?.message || String(body.message).length > 300) return json({ error: 'message 1~300자' }, 400, origin)
    try {
      return json(await askGemini(env, body), 200, origin)
    } catch (e) {
      // 한도 초과·오류면 게임이 규칙 기반 대화로 바꿔 진행한다
      return json({ error: e.message, fallback: true, colo: req.cf?.colo || null }, e.status === 429 ? 429 : 502, origin)
    }
  },
}
