// 팀 전술(연속값) · AI 구단 스타일 · 전술 상성
// 전술 값은 0~100 (50 = 보통). 예전 저장값(문자열: 'attacking', 'high' …)도 그대로 읽는다.
import { buildSlots, layoutShift, ROLE_POS } from './formation.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

const OLD = {
  mentality: { parkbus: 10, defensive: 30, balanced: 50, attacking: 70, allout: 90 },
  pressing: { low: 25, normal: 50, high: 80 },
  line: { low: 25, normal: 50, high: 80 },
  tempo: { slow: 25, normal: 50, fast: 80 },
}
const num = (v, key) => (typeof v === 'number' ? v : OLD[key]?.[v] ?? 50)

// ── 전술 구조 ──
// 감독이 정하는 것은 세 덩어리다:
//   ① 어디에 서나 — 포메이션·드래그 배치(formation.js). 수비 라인 높이와 공격 폭은 여기서 '계산'된다 (따로 고르지 않는다)
//   ② 어떻게 공격하나 — 철학(phil: 점유·균형·역습·직선) + 공격 방향(focus). 철학이 공격 가담·템포·패스 길이의 기본값을 정한다 (세부 조정 가능)
//   ③ 어떻게 뺏나 — 압박 강도(pressing)·태클(tackling)·오프사이드 트랩(trap)
//   경기 중 터치라인 지시는 adj(잠깐 더하는 값)에 따로 쌓인다 → 무엇이 바뀌었는지 보여 주고 한 번에 되돌릴 수 있다
// 엔진이 읽는 값(tacOf 결과)은 예전과 같다. 값이 명시돼 있으면(AI 구단 프리셋·예전 세이브·세부 조정) 그대로, 없으면 철학의 기본값.
export const PHILS = [
  ['possession', '점유', '짧은 패스로 공을 지키며 상대를 끌어냅니다. 공을 오래 갖지만 찬스는 천천히 납니다', { approach: 'possession', mentality: 55, tempo: 35, passing: 20, line: 62 }],
  ['balanced', '균형', '상황에 맞춰 짧게도 길게도 풉니다. 가장 무난합니다', { approach: 'balanced', mentality: 50, tempo: 50, passing: 50, line: 50 }],
  ['counter', '역습', '내려서 버티다가 공을 잡으면 빠르게 수비 뒤를 노립니다. 공은 덜 갖습니다', { approach: 'counter', mentality: 40, tempo: 75, passing: 65, line: 35 }],
  ['direct', '직선', '최전방으로 길게 넘겨 떨어지는 공을 노립니다. 키 크고 공중볼 좋은 공격수가 있어야 통합니다', { approach: 'balanced', mentality: 55, tempo: 70, passing: 90, line: 45 }],
]
const PHIL_BASE = Object.fromEntries(PHILS.map(([k, , , v]) => [k, v]))
const has = (v) => v !== undefined && v !== null
/** 철학: 저장된 값이 없으면(예전 세이브·AI 프리셋) 공격 방식·패스 길이로 알아낸다 */
export const philOf = (t = {}) => (PHIL_BASE[t.phil] ? t.phil : t.approach === 'possession' ? 'possession' : t.approach === 'counter' ? 'counter' : typeof t.passing === 'number' && t.passing >= 80 ? 'direct' : 'balanced')
/** 세부 조정을 지우는 patch (철학·빠른 설정을 고를 때 같이 쓴다) */
export const TAC_CLEAR = { mentality: null, tempo: null, passing: null, approach: null, line: null, width: null, adj: null }

// ── 쉬운 말로 고르는 지시 ──
// 감독에게 질문 하나씩 던지고, 답을 서너 개 중에서 고르게 한다. 고르지 않으면 '알아서'(철학·압박을 따른다)로 돌아간다.
// 각 항목: [값, 이름, 이렇게 뜁니다(좋은 점 — 조심할 점)]
export const BLOCK_OPTS = [
  [25, '깊이 내려서', '우리 골문 앞을 촘촘히 막습니다. 뒷공간은 안전하지만 상대가 공을 오래 갖습니다'],
  [50, '중간에서', '하프라인 근처에서 기다렸다가 넘어오면 막습니다. 가장 무난합니다'],
  [75, '앞에서부터', '상대 진영에서부터 막습니다. 뺏으면 골문이 가깝지만 우리 수비 뒤가 넓게 빕니다'],
]
export const PRESS_OPTS = [
  [30, '기다리기', '자리를 지키며 상대 실수를 기다립니다. 체력을 아끼지만 상대가 편하게 공을 돌립니다'],
  [50, '보통', '가까이 오면 한두 명이 붙습니다'],
  [80, '몰아붙이기', '여럿이 달려들어 뺏습니다. 높은 곳에서 뺏지만 빨리 지치고, 뚫리면 크게 열립니다'],
]
export const AFTER_LOSS_OPTS = [
  ['auto', '알아서', '압박 강도를 따릅니다 (보통 이상이면 주변에 수가 맞을 때 바로 달려듭니다)'],
  ['press', '바로 되찾기', '뺏긴 자리에서 곧바로 달려듭니다. 다시 뺏으면 좋은 기회지만, 벗겨지면 복귀가 늦습니다'],
  ['drop', '물러나 정비', '쫓지 않고 자리부터 잡습니다. 안전하지만 상대가 여유 있게 올라옵니다'],
]
export const AFTER_WIN_OPTS = [
  ['auto', '알아서', '공격 방식(철학)을 따릅니다'],
  ['go', '바로 앞으로', '뺏자마자 앞으로 뛰고 앞으로 찹니다. 역습이 날카롭지만 공을 다시 잃기 쉽습니다'],
  ['keep', '일단 지키기', '서두르지 않고 공부터 지킵니다. 덜 잃지만 상대 수비가 자리를 잡습니다'],
]
export const DRIBBLE_OPTS = [
  ['less', '패스 먼저', '수비가 앞에 서면 무리하지 않고 동료를 찾습니다'],
  ['normal', '선수 판단', '기술·속도가 앞설 때만 제치려 합니다'],
  ['more', '과감하게', '1대1을 자주 겁니다. 제치면 크게 열리지만 자주 뺏깁니다'],
]
export const FULLBACK_OPTS = [
  ['stay', '자리 지키기', '풀백이 올라가지 않습니다. 측면 뒤가 안전하지만 공격 숫자가 줄어듭니다'],
  ['normal', '상황 봐서', '측면에 공이 가면 가끔 돌아 뜁니다'],
  ['attack', '적극 가담', '윙어 바깥으로 자주 돌아 뜁니다. 측면에서 수가 남지만 뺏기면 그 뒤가 빕니다'],
  ['invert', '안쪽으로', '공격 때 터치라인이 아니라 가운데 미드필드 옆으로 들어옵니다. 가운데가 두꺼워져 역습을 덜 맞지만 측면 폭은 윙어 혼자 맡습니다'],
]
// ── 역할: 포지션마다 '이 선수는 이 일을 한다' ──
export const WINGER_OPTS = [
  ['normal', '안으로 들기', '올라갈수록 골문 쪽으로 좁혀 들어가 직접 슛을 노립니다'],
  ['wide', '벌려 서기', '공이 어디 있든 터치라인을 지킵니다. 수비가 벌어져 스트라이커에게 기회가 가지만 윙어의 슛은 줄어듭니다'],
]
export const STRIKER_OPTS = [
  ['normal', '수비 앞에서', '마지막 수비 바로 앞에 서서 뒤로 빠질 틈을 봅니다'],
  ['drop', '내려와 받기', '미드필드와 수비 사이로 내려와 발밑으로 받아 줍니다. 공을 더 자주 만지지만 본인 슛은 줄어듭니다'],
  ['target', '머리로 받기', '가운데서 버티고, 동료들이 막히면 그의 머리를 보고 띄웁니다. 공중볼이 좋은 선수에게 맞습니다'],
]
export const MIDFIELD_OPTS = [
  ['hold', '뒤에서 받치기', '공보다 앞서 나가지 않습니다. 뺏겼을 때 가운데가 든든하지만 미드필더의 슛이 줄어듭니다'],
  ['normal', '상황 봐서', '공이 상대 골문 앞에 가면 박스 앞까지 올라옵니다'],
  ['forward', '박스로 뛰어들기', '공보다 앞으로 나가 공격수 사이로 들어갑니다. 골문 앞 숫자가 늘지만 뺏기면 가운데가 빕니다'],
]
// 자리(슬롯)를 눌렀을 때 그 자리에서 고를 수 있는 역할: { key: 전술 값 이름, label, opts }. 역할이 없는 자리는 null
//   역할은 포지션 단위다 (왼쪽 풀백에서 골라도 양쪽 풀백이 같이 바뀐다)
export const slotRoleOf = (role) =>
  role === 'LB' || role === 'RB' || role === 'LWB' || role === 'RWB' ? { key: 'fullbacks', label: '풀백', opts: FULLBACK_OPTS }
    : role === 'LW' || role === 'RW' || role === 'LM' || role === 'RM' ? { key: 'wingers', label: '윙어', opts: WINGER_OPTS }
      : role === 'ST' ? { key: 'striker', label: '스트라이커', opts: STRIKER_OPTS } : null
// 경기장 그림에서 그 자리 옆에 붙는 표시 (고른 역할이 한눈에 보이게). 기본값이면 표시 없음. x: 자리의 좌우(0~100)
export const slotRoleMark = (role, t = {}, x = 50) => {
  const r = slotRoleOf(role)
  if (!r) return null
  const v = t[r.key] || 'normal'
  if (v === 'normal') return null
  const left = role[0] === 'L' ? true : role[0] === 'R' ? false : x < 50
  const arrow = { 'fullbacks:stay': '■', 'fullbacks:attack': '↑', 'fullbacks:invert': left ? '↗' : '↖', 'wingers:wide': left ? '←' : '→', 'striker:drop': '↓', 'striker:target': '◎' }[r.key + ':' + v]
  const name = r.opts.find(([k]) => k === v)?.[1]
  return arrow ? { arrow, name } : null
}
export const LONGSHOT_OPTS = [
  ['less', '아끼기', '박스 밖에서는 거의 쏘지 않고 더 좋은 자리를 만듭니다'],
  ['normal', '선수 판단', '슈팅이 좋은 선수는 열리면 때립니다'],
  ['more', '보이면 쏘기', '멀어도 자주 때립니다. 슛은 늘지만 들어갈 확률이 낮은 슛이 많아집니다'],
]
export const GOALKICK_OPTS = [
  ['auto', '알아서', '상대가 앞에서 압박하면 길게, 아니면 짧게 풉니다'],
  ['short', '짧게', '수비수에게 주고 풀어 나옵니다. 공을 지키지만 압박에 걸리면 위험합니다'],
  ['long', '길게', '공중볼 좋은 선수에게 멀리 찹니다. 안전하지만 공을 자주 내줍니다'],
]
/** 가장 가까운 선택지 (슬라이더 값 → 버튼) */
export const nearOpt = (opts, v) => opts.reduce((a, o) => (Math.abs(o[0] - v) < Math.abs(a[0] - v) ? o : a))
/** 지금 우리 팀이 어떻게 뛰는지 쉬운 말 한 문단 */
export function tacSummary(t = {}, formation = t.formation) {
  const x = tacOf(t)
  const s = shapeOf(t, formation)
  const atk = { possession: '짧은 패스로 공을 지키며 천천히 풀어 나가고', balanced: '상황에 맞춰 짧게도 길게도 풀고', counter: '내려서 버티다가 공을 잡으면 빠르게 뒷공간을 노리고', direct: '길게 넘겨 최전방에서 싸우게 하고' }[x.phil]
  const dir = x.focus === 'wings' ? ' 주로 측면으로 공격합니다' : x.focus === 'center' ? ' 주로 중앙으로 공격합니다' : ' 좌우·중앙을 골고루 씁니다'
  const blk = nearOpt(BLOCK_OPTS, s.line)[1]
  const prs = x.press >= 65 ? '여럿이 달려들어' : x.press >= 40 ? '가까이 오면 붙어서' : '자리를 지키며 기다렸다가'
  const loss = x.afterLoss === 'press' || (x.afterLoss === 'auto' && x.press >= 50) ? '뺏기면 바로 되찾으러 달려듭니다' : '뺏기면 물러나 자리부터 잡습니다'
  return `공을 잡으면 ${atk}${dir}. 수비는 ${blk} 막고, ${prs} 뺏습니다. ${loss}.`
}

/** 엔진이 읽는 전술 값 (0~100, 50 = 보통). 예전 저장값(문자열: 'attacking', 'high' …)도 그대로 읽는다 */
export function tacOf(t = {}) {
  const phil = philOf(t)
  const P = PHIL_BASE[phil]
  const adj = t.adj || {}
  const n = (v, key, d) => (has(v) ? num(v, key) : d)
  const c = (v, key) => (adj[key] ? clamp(v + adj[key], 0, 100) : v)
  const press = n(t.pressing, 'pressing', 50)
  return {
    phil,
    mentality: c(n(t.mentality, 'mentality', P.mentality), 'mentality'),
    tempo: c(n(t.tempo, 'tempo', P.tempo), 'tempo'),
    width: c(has(t.width) ? t.width : 50, 'width'), // 드래그 배치의 폭은 edges에서 더해진다
    passing: c(has(t.passing) ? t.passing : P.passing, 'passing'), // 0 짧게 ~ 100 길게(직선적)
    approach: t.approach || P.approach, // possession | balanced | counter
    focus: adj.focus || t.focus || 'mixed', // mixed | wings | center
    press: c(press, 'pressing'),
    // 수비 라인: 감독이 고른 수비 위치(block)가 있으면 그 높이. 없으면 철학 기본 + 압박 강도 (전방 압박을 하면 블록 전체가 올라간다). 드래그 배치의 높이는 edges에서 더해진다
    line: c(has(t.block) ? t.block : has(t.line) ? num(t.line, 'line') : clamp(P.line + (press - 50) * 0.5, 5, 95), 'line'),
    trap: !!t.trap, // 오프사이드 트랩
    tackling: t.tackling || 'normal', // soft | normal | hard
    // 쉬운 말 지시 (실시간 엔진이 읽는다). 고르지 않으면 알아서·선수 판단
    afterLoss: t.afterLoss || 'auto', // auto | press | drop — 공을 뺏긴 직후
    afterWin: t.afterWin || 'auto', // auto | go | keep — 공을 뺏은 직후
    dribbling: t.dribbling || 'normal', // less | normal | more — 1대1 돌파
    fullbacks: t.fullbacks || 'normal', // stay | normal | attack | invert — 풀백 공격 가담 (invert = 공격 때 안쪽 미드필드로 들어온다)
    wingers: t.wingers || 'normal', // wide | normal — 윙어: 터치라인에 벌려 서기 (보통은 올라갈수록 안으로 든다)
    striker: t.striker || 'normal', // drop | normal | target — 스트라이커: 내려와 받아 주기 / 가운데서 버티며 머리로 받기
    midfield: t.midfield || 'normal', // hold | normal | forward — 중앙 미드필더: 공 뒤에서 받치기 / 박스 안까지 뛰어들기
    longShots: t.longShots || 'normal', // less | normal | more — 중거리 슛
    goalKick: t.goalKick || 'auto', // auto | short | long
  }
}

/** 화면 표시용: 드래그 배치까지 더한 수비 라인 높이·공격 폭 (엔진의 edges와 같은 계산) */
export function shapeOf(t = {}, formation = t.formation) {
  const x = tacOf(t)
  const g = layoutShift(formation)
  return { line: clamp(x.line + g.line, 0, 100), width: clamp(x.width + g.width, 0, 100), dragged: !!g.d }
}

/** 빠른 설정 (내 구단용): 예전 스타일 프리셋을 새 구조(철학 + 수비 성향 + 세부 조정)로 옮긴 것 */
export const QUICK_SETUPS = [
  ['gegen', '게겐프레싱', { phil: 'balanced', focus: 'mixed', mentality: 65, tempo: 75, passing: 40, pressing: 90, trap: true, tackling: 'hard' }],
  ['tiki', '점유율 축구', { phil: 'possession', focus: 'center', pressing: 65, trap: false, tackling: 'normal' }],
  ['counter', '역습', { phil: 'counter', focus: 'mixed', pressing: 35, trap: false, tackling: 'normal' }],
  ['wing', '측면 공격', { phil: 'balanced', focus: 'wings', mentality: 60, tempo: 60, pressing: 55, trap: false, tackling: 'normal' }],
  ['route1', '롱볼', { phil: 'direct', focus: 'center', pressing: 45, trap: false, tackling: 'hard' }],
  ['bus', '버스 세우기', { phil: 'counter', focus: 'mixed', mentality: 12, tempo: 30, pressing: 20, trap: false, tackling: 'hard' }],
].map(([k, label, p]) => [k, label, { ...TAC_CLEAR, ...p }])

/**
 * 서로 어긋나는 조합 경고 (고르는 즉시 보여 준다). 드래그 배치까지 더한 값으로 본다
 * @returns [문구…]
 */
export function tacWarnings(t = {}, formation = t.formation) {
  const x = tacOf(t)
  const s = shapeOf(t, formation)
  const out = []
  if (x.approach === 'counter' && s.line >= 65) out.push('역습인데 앞에서부터 막습니다 — 내려서야 상대 뒤에 공간이 생기고, 지금은 우리 뒤만 내줍니다')
  if (x.approach === 'counter' && x.tempo <= 35) out.push('역습인데 템포가 느립니다 — 공을 잡은 뒤 빨리 나가지 못하면 역습이 되지 않습니다')
  if (x.approach === 'counter' && x.mentality >= 75) out.push('역습인데 공격 가담이 너무 많습니다 — 다 올라가면 버틸 사람이 없습니다')
  if (x.approach === 'possession' && x.passing >= 70) out.push('점유인데 패스가 깁니다 — 롱볼은 공을 자주 잃어 점유가 되지 않습니다')
  if (x.approach === 'possession' && x.tempo >= 75) out.push('점유인데 템포가 아주 빠릅니다 — 서두르면 패스 실수가 늘어납니다')
  if (x.press >= 75 && s.line <= 35) out.push('몰아붙이는데 수비는 깊이 내려서 있습니다 — 앞과 뒤 사이가 벌어져 가운데가 뚫립니다')
  if (x.press <= 35 && s.line >= 70) out.push('앞에서부터 막는데 달려들지 않습니다 — 상대가 편하게 우리 수비 뒤로 공을 넣습니다')
  if (x.trap && s.line <= 40) out.push('오프사이드 트랩은 높은 곳에서 막을 때 통합니다 — 지금 높이에서는 효과가 거의 없습니다')
  if (x.focus === 'wings' && s.width <= 35) out.push('측면 공격인데 배치가 좁습니다 — 윙어·풀백을 바깥으로 벌려 세우세요')
  if (x.focus === 'center' && s.width >= 75) out.push('중앙 공격인데 배치가 아주 넓습니다 — 중앙에 숫자가 부족합니다')
  if (x.afterLoss === 'press' && s.line <= 35) out.push('깊이 내려서 막는데 뺏기면 바로 되찾으려 합니다 — 뒤에 있는 선수들이 멀어 혼자 달려들게 됩니다')
  if (x.afterWin === 'keep' && x.approach === 'counter') out.push('역습인데 뺏은 뒤 공부터 지킵니다 — 상대가 자리를 잡으면 뒷공간이 사라집니다')
  if (x.afterWin === 'go' && x.approach === 'possession') out.push('점유인데 뺏자마자 앞으로 찹니다 — 공을 자주 잃어 점유가 되지 않습니다')
  if (x.goalKick === 'short' && x.passing >= 80) out.push('롱볼인데 골킥은 짧게 풉니다 — 앞에서 기다리는 타깃이 쓰이지 않습니다')
  if (x.fullbacks === 'attack' && x.approach === 'counter' && s.line <= 35) out.push('내려서 지키는데 풀백이 적극적으로 올라갑니다 — 뺏겼을 때 측면 뒤가 빕니다')
  if (x.mentality <= 20 && x.press >= 75) out.push('잠그는 운영인데 압박이 아주 강합니다 — 체력만 쓰고 자리를 비우게 됩니다')
  return out
}

// ── 터치라인 지시: 전술값에 잠깐 더하는 값(adj)으로 쌓인다. 저장된 팀 전술은 그대로 ──
export const SHOUTS = [
  ['push', '⚔️ 공격 앞으로', '라인을 올리고 더 많이 공격합니다', { mentality: 20, line: 10 }],
  ['hold', '🛡️ 지키자', '내려앉아 리드를 지킵니다', { mentality: -20, line: -15 }],
  ['press', '🔥 압박 올려', '전방에서 공을 뺏습니다 (체력 소모 ↑)', { pressing: 25 }],
  ['breathe', '😮‍💨 숨 고르기', '압박·템포를 낮춰 체력을 아낍니다', { pressing: -25, tempo: -20 }],
  ['wings', '↔️ 측면으로', '넓게 벌려 측면을 공략합니다', { width: 25, focus: 'wings' }],
  ['direct', '🎯 뒷공간으로', '길고 빠르게 수비 뒤를 노립니다', { passing: 25, tempo: 15 }],
  ['waste', '⏳ 시간 끌기', '템포를 늦추고 볼을 돌립니다', { tempo: -30, mentality: -10, passing: -20 }],
]
const ADJ_LABEL = { mentality: '공격 가담', line: '수비 라인', pressing: '압박', tempo: '템포', width: '공격 폭', passing: '패스 길이' }
const ADJ_MAX = 50
/** 지시 한 번 적용 → 새 전술 (여러 번 누르면 더 세지고, 반대 지시는 서로 지운다) */
export function applyShout(t, key) {
  const d = SHOUTS.find((s) => s[0] === key)?.[3]
  if (!d) return t
  const adj = { ...(t.adj || {}) }
  for (const [k, v] of Object.entries(d)) {
    if (k === 'focus') adj.focus = v
    else { adj[k] = clamp((adj[k] || 0) + v, -ADJ_MAX, ADJ_MAX); if (!adj[k]) delete adj[k] }
  }
  return { ...t, adj: Object.keys(adj).length ? adj : null }
}
/** 지금 걸려 있는 지시 효과 → ['공격 가담 +20', '수비 라인 +10', '측면 집중'] */
export function adjText(t = {}) {
  const adj = t.adj || {}
  return [...Object.entries(ADJ_LABEL).filter(([k]) => adj[k]).map(([k, l]) => `${l} ${adj[k] > 0 ? '+' : ''}${adj[k]}`), ...(adj.focus === 'wings' ? ['측면 집중'] : [])]
}

/** 전술 프리셋 (AI 구단용 — 값이 모두 명시돼 있다. 내 구단 화면은 QUICK_SETUPS를 쓴다) */
export const TAC_PRESETS = [
  ['gegen', '게겐프레싱', { mentality: 65, tempo: 75, width: 55, passing: 40, approach: 'balanced', focus: 'mixed', pressing: 90, line: 80, trap: true, tackling: 'hard', afterLoss: 'press', afterWin: 'go', fullbacks: 'attack' }],
  ['tiki', '점유율 축구', { mentality: 55, tempo: 30, width: 60, passing: 15, approach: 'possession', focus: 'center', pressing: 65, line: 70, trap: false, tackling: 'normal', afterWin: 'keep', longShots: 'less', goalKick: 'short', dribbling: 'less' }],
  ['counter', '역습', { mentality: 40, tempo: 80, width: 50, passing: 75, approach: 'counter', focus: 'mixed', pressing: 35, line: 30, trap: false, tackling: 'normal', afterLoss: 'drop', afterWin: 'go' }],
  ['wing', '측면 공격', { mentality: 60, tempo: 60, width: 90, passing: 55, approach: 'balanced', focus: 'wings', pressing: 55, line: 55, trap: false, tackling: 'normal', fullbacks: 'attack', dribbling: 'more' }],
  ['route1', '롱볼', { mentality: 55, tempo: 70, width: 60, passing: 95, approach: 'balanced', focus: 'center', pressing: 45, line: 45, trap: false, tackling: 'hard', goalKick: 'long', longShots: 'more' }],
  ['bus', '버스 세우기', { mentality: 12, tempo: 30, width: 25, passing: 70, approach: 'counter', focus: 'mixed', pressing: 20, line: 15, trap: false, tackling: 'hard', afterLoss: 'drop', fullbacks: 'stay', goalKick: 'long' }],
]
export const presetOf = (key) => TAC_PRESETS.find((p) => p[0] === key)

/** 이 전술이 어떤 스타일에 가까운지 (화면 표시용) */
export function styleName(t) {
  const x = tacOf(t)
  if (x.mentality <= 20 && x.line <= 30) return '버스 세우기'
  if (x.approach === 'counter') return '역습'
  if (x.press >= 80 && x.line >= 70) return '게겐프레싱'
  if (x.approach === 'possession' || x.passing <= 25) return '점유율 축구'
  if (x.passing >= 85) return '롱볼'
  if (x.width >= 80 || x.focus === 'wings') return '측면 공격'
  return '균형'
}

/** AI 구단 스타일: 강팀은 점유·압박, 약팀은 역습·수비 — 구단마다 고정 */
export function aiTactics(team, strength = 75) {
  const h = hash(team.id)
  const pool = strength >= 82 ? ['gegen', 'tiki', 'wing', 'tiki'] : strength >= 76 ? ['wing', 'counter', 'gegen', 'route1'] : ['counter', 'bus', 'route1', 'counter']
  const [, , t] = presetOf(pool[h % pool.length])
  return { ...t, corner: ['mixed', 'near', 'far', 'short'][(h >>> 5) % 4], cornerDef: ['zonal', 'man', 'mixed'][(h >>> 9) % 3] }
}

/** 전형의 측면 자원 수 (풀백·윙백·측면 미드·윙어) */
function wideCount(formation) {
  return buildSlots(formation).filter((s) => ['LB', 'RB', 'LWB', 'RWB', 'LM', 'RM', 'LW', 'RW'].includes(s.role)).length
}
function centralMid(formation) {
  return buildSlots(formation).filter((s) => ['CM', 'DM', 'AM'].includes(s.role)).length
}

/**
 * 전술 상성: 내 전술 vs 상대 전술·선수 → 공격·중원·수비 보정과 이유 목록
 * me/opp: { tac, formation, fwAtt, mfAtt, dfDef }
 */
export function edges(me, opp) {
  // 직접 조정한 배치의 수비 라인 높이·폭은 팀 지시(라인·폭)에 더해진다
  const withLayout = (t, f) => { const g = layoutShift(f); return { ...t, line: clamp(t.line + g.line, 0, 100), width: clamp(t.width + g.width, 0, 100) } }
  const a = withLayout(tacOf(me.tac), me.formation)
  const b = withLayout(tacOf(opp.tac), opp.formation)
  const out = { att: 0, mid: 0, def: 0, chance: 0, quality: 0, foul: 1, offside: 1, notes: [] }
  const add = (k, v, note) => { out[k] += v; if (note && Math.abs(v) >= 0.8) out.notes.push([note, v > 0 ? 1 : -1]) }

  // 운영 성향 (0 버스 세우기 ~ 100 노빠꾸)
  const m = (a.mentality - 50) / 50
  add('att', m * 12)
  add('def', -m * (m < 0 ? 11 : 12))
  // 템포·패스 길이
  add('att', ((a.tempo - 50) / 50) * 3)
  add('mid', ((50 - a.tempo) / 50) * 2 + ((50 - a.passing) / 50) * 2)
  add('chance', ((a.passing - 50) / 50) * 0.012) // 길게 차면 기회는 빨리, 대신 정확도는 낮다
  add('quality', ((50 - a.passing) / 50) * 0.02)
  // 압박 강도 (체력 소모는 엔진에서)
  add('mid', ((a.press - 50) / 50) * 4)
  // 수비 라인
  add('mid', ((a.line - 50) / 50) * 3)
  add('def', ((50 - a.line) / 50) * 3)
  out.offside = 0.6 + (a.line / 100) * 1.1 + (a.trap ? 0.6 : 0)
  // 태클
  if (a.tackling === 'hard') { add('def', 1.5); out.foul = 1.4 }
  if (a.tackling === 'soft') { add('def', -1.5); out.foul = 0.7 }

  // ── 상성 ──
  // 1) 역습 vs 높은 라인·공격적인 상대
  if (a.approach === 'counter') {
    add('mid', -4)
    add('def', 3) // 내려앉아 촘촘하게 버틴다
    // 공을 덜 갖는 대신, 공을 잡으면 빠르게 결정적 기회를 만든다 (상대 라인이 높을수록 더)
    add('chance', 0.02 + Math.max(0, b.line - 50) / 50 * 0.03)
    add('quality', 0.03 + Math.max(0, b.line - 50) / 50 * 0.04)
    add('att', ((b.line - 50) / 50) * 5 + ((b.mentality - 50) / 50) * 3, b.line >= 65 ? '역습: 상대 라인이 높아 뒷공간이 넓다' : b.line <= 35 ? '역습: 상대가 내려앉아 뒷공간이 없다' : null)
    if (me.fwAtt > opp.dfDef + 4 && b.line >= 60) add('quality', 0.05, '역습: 우리 공격수가 상대 수비보다 빠르고 강하다')
  }
  // 2) 점유율 vs 강한 압박 (중원 기술이 약하면 공을 뺏긴다)
  if (a.approach === 'possession') {
    add('mid', 4)
    add('chance', -0.01)
    add('quality', 0.03)
    if (b.press >= 70) add('att', me.mfAtt >= 78 ? 1.5 : -4, me.mfAtt >= 78 ? '점유율: 압박을 기술로 벗겨낸다' : '점유율: 상대 압박에 중원에서 공을 자주 뺏긴다')
  }
  // 3) 내 압박 vs 상대 빌드업
  if (a.press >= 70) {
    if (b.passing <= 35 && opp.mfAtt < 78) add('att', 3, '압박: 상대가 짧은 패스로 풀다가 공을 잃는다')
    if (b.passing >= 70) add('def', -2.5, '압박: 상대가 롱볼로 압박을 건너뛴다')
  }
  // 4) 측면 공격 vs 측면 자원이 적은 상대
  const wide = a.width >= 70 || a.focus === 'wings'
  if (wide) {
    const ow = wideCount(opp.formation)
    add('att', ow <= 3 ? 3.5 : ow >= 6 ? -2 : 1, ow <= 3 ? '측면 공격: 상대 전형에 측면 수비가 부족하다' : ow >= 6 ? '측면 공격: 상대 윙백·윙어가 측면을 막는다' : null)
  }
  if (a.width <= 30 && b.line <= 35 && b.width <= 40) add('att', -2.5, '좁은 공격: 내려앉은 상대 중앙이 너무 촘촘하다')
  // 5) 중앙 숫자 싸움
  const cm = centralMid(me.formation) - centralMid(opp.formation)
  if (cm) add('mid', cm * 2, cm > 0 ? '중원: 중앙 미드필더 숫자가 많다' : '중원: 중앙에서 숫자가 밀린다')
  // 6) 내 라인 높이 vs 상대의 빠른 공격수·역습
  if (a.line >= 65 && (b.approach === 'counter' || opp.fwAtt >= 82)) add('def', -((a.line - 50) / 50) * (b.approach === 'counter' ? 7 : 4), '높은 라인: 상대 공격수에게 뒷공간을 내준다')
  // 7) 롱볼 vs 수비 공중볼 (공격수 힘 vs 수비)
  if (a.passing >= 80) add('att', (me.fwAtt - opp.dfDef) / 6, me.fwAtt > opp.dfDef ? '롱볼: 우리 공격수가 상대 수비와의 경합에서 이긴다' : '롱볼: 상대 수비가 경합에서 강하다')
  return out
}
