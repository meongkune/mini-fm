// 실시간 경기 시뮬레이션: 선수 22명이 매 순간 판단하고(패스·드리블·슛·압박·침투) 움직이며, 슛과 골은 그 움직임에서 나온다.
//   지금까지의 방식(엔진이 분마다 결과를 먼저 정하고 화면이 그것을 그림으로 지어낸다)과 순서가 반대다 — 화면에 보이는 것이 곧 결과다.
//   순수 함수·결정적: 난수는 넘겨받은 rng만 쓴다. 화면 없이 돌려도 같은 결과가 나온다(건너뛰기 = 같은 계산).
//   단위: 미터·초. 홈(0)은 x 증가 방향으로, 원정(1)은 x 감소 방향으로 공격한다.
import { H, W, computeFrame, setPieceFrame } from './positions.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const lerp = (a, b, t) => a + (b - a) * t
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const hashId = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const isGk = (p) => p.pos === 'GK' || p.slot === 'GK'
const GOAL_HALF = 3.66
const BOX_X = 16.5
const BOX_HALF = 20.16
import { updateTeam, markOf, adherence } from './team.ts'

/** 조정 손잡이 */
export const LIVE = {
  dt: 0.1,
  playSeconds: 3300, // 한 경기에서 공이 살아 있는 시간(초) — 실제 경기와 같은 55분. 줄이지 않고 전부 계산한다 (750이면 예전의 압축 경기)
  thinkMin: 0.55, thinkMax: 1.5, // 공 가진 선수가 다음 판단까지 걸리는 시간
  hold: 3.4, // 공을 잡고 다음 판단까지의 시간에 곱한다 (경기 박자)
  oneDraw: 1, // 한 번 공을 잡으면 판단의 흔들림(주사위)을 한 번만 뽑는다 — 0.1초마다 마음이 바뀌지 않는다 (0이면 예전 방식)
  pressOut: 1, // 압박 대응: 붙은 수비 앞에서는 침착성·드리블에 따라 0.4~1.2초 안에 결정하고, 잘 지키는 선수는 몰고 빠져나오고 못 지키는 선수는 급히 내준다 (0이면 예전 방식)
  backPen: [0.5, 0.3, 0.15], // 방금 나에게 공을 준 동료(가장 최근·그 앞·그 앞)에게 되돌려 주는 패스를 깎는 정도 — 둘이서만 주고받지 않게
  stroll: 1, // 갈 곳이 가까우면 뛰지 않고 걷는다(0 끔 · 1 켬) — 공과 먼 선수가 늘 조깅하지 않게
  farShot: 0.05, // 박스 밖(17~27m)에서 수비가 붙지 않은 채 공을 잡았을 때 중거리 슛을 때릴 확률 — 슈팅 능력이 좋을수록, 전술의 중거리 지시가 「보이면 쏘기」일수록 높다 (한 번 잡을 때 한 번만 정한다)
  headAt: 11, headFar: 0.3, // 뜬 공을 받았을 때: 골문에서 이 거리(m) 안이면 바로 머리로, 더 멀면 이 확률로만 머리를 댄다 (나머지는 받아 놓는다)
  classK: 1, // 실력 차 반영(과정): 패스가 빗나가는 정도와 상대가 길을 끊는 범위를 패서의 패스 능력과 끊는 선수의 위치 선정의 차이로 더 크게 가른다 (0 끔)
  throwOut: 1, // 터치라인 근처에서 태클·차단·걷어낸 공이 옆줄 밖으로 나가는 정도 (0이면 스로인이 거의 없다)
  carry: 0.62, // 압박 없이 공을 몰 때의 빠르기(배) — 낮추면 서두르지 않고 걸어 나온다
  tackleEvery: 3, tackleBase: 0.2, foulBase: 0.052,
  passSpeed: 17, loftSpeed: 21, shotSpeed: 27,
  xg: [[7, 0.34], [11, 0.17], [15, 0.1], [19, 0.062], [24, 0.038], [30, 0.02]], // 거리별 기본 득점 확률
  boxShot: 0.07, // 박스 안쪽 선(11~17m)에서 쏠 틈이 있을 때 때릴 확률
  shootBias: 0.19, // 슛을 고르는 정도
  xgK: 0.39, fwFar: 0.35, crossV: 0.5, runSpace: 0.3, blockBase: 0.16, lunge: 1.9, // 전체 득점 확률 보정
  tire: 0.0003, rest: 0.00003, pressTire: 3.2,
  throughCost: 0.75, // 뒷공간 패스를 아끼는 정도 (낮추면 더 자주 찌른다) // 전력 질주 1초마다 쌓이는 피로 · 쉬는 동안 회복 (최대 20% 느려진다)
  riskW: { possession: 1.7, balanced: 1.25, counter: 1.05, direct: 0.95 },
  gainW: { possession: 0.75, balanced: 1.0, counter: 1.25, direct: 1.3 },
  teamCompact: 0.6, teamTight: 0.2, teamClose: 1.6, teamMarkDF: 0.85, teamMarkMF: 0.7,
  teamXg: 1.3, teamShoot: 1, // 팀 판단을 켜면 수비가 촘촘해져 슛·골이 준다 — 그만큼 되돌리는 보정 (100경기 분포로 맞춤)
  roles: 1, // 역할: 안쪽 풀백 · 벌리는/파고드는 윙어 · 내려오는/뒤를 노리는 스트라이커 (전술의 fullbacks·wingers·striker)
  patience: 1, // 동료가 따라 올라오기 전에는 혼자 내달리지 않고 공을 돌린다 (0이면 예전 방식)
  tacShape: 1, // 전술 지시가 모양으로 보이게: 라인 높이의 폭을 키우고, 강한 압박은 더 앞에서·한 명 더, 역습 팀은 뺏은 뒤 더 오래 앞으로 (0이면 예전 방식)
  weakSide: 1, // 공 반대쪽 선수들은 안으로 좁혀 선다 — 먼 쪽 풀백이 터치라인에 붙어 있지 않는다 (0이면 예전 방식)
  passFree: 1, // 막 찬 공은 길 위에 선 상대만 끊는다 (0이면 예전 방식)
  passCare: 1, // 먼 땅볼 패스를 꺼리고 가까이 열린 동료를 먼저 본다 (0이면 예전 방식)
  gkSweep: 1, // 공을 처리하러 나선 골키퍼는 상대보다 먼저 닿는 한 박스 밖이라도 끝까지 간다 (0이면 예전 방식)
  spread: 1, // 프리킥·스로인·골킥 때 같은 팀 둘이 붙어 서지 않는다 (0이면 예전 방식)
  softEdge: 1, // 터치라인 쪽으로 주는 땅볼은 약하게 (0이면 예전 방식)
  deflectAt: 1, // 막히거나 굴절된 공은 맞은 선수의 자리에서 꺾인다 (0이면 예전 방식)
  setPlayShape: 1, // 페널티킥 때 박스를 비우고, 프리킥 크로스 때 박스 앞에 줄을 선다 (0이면 예전 방식)
  saveAtGk: 1, // 선방은 골키퍼가 서 있는 곳에서 (0이면 예전처럼 골라인 앞에서)
  lastMan: 1, // 골문 앞에서는 공보다 골문 쪽에 있는 수비가 막으러 나간다 (0이면 예전 방식)
  wingCut: 0.8, // 윙어·공격형 미드필더가 상대 골문 앞에서 안쪽으로 몰고 들어가는 정도
  shareAt: 1.6, // 동료의 자리가 내 자리보다 이만큼(배) 좋아야 슛 대신 내준다 — 낮추면 박스 근처에서 옆 동료를 더 본다
  markXg: 0, // 붙어 있는 수비가 슛을 방해하는 정도를 더 키운다(0~1)
  stPick: 0, // 스트라이커가 확률 낮은 자리(득점 확률 13% 아래)에서 슛 대신 동료를 찾는 정도
  teamWing: 1, // 윙어의 득점 가담(0 끔 · 1 켬): 반대편 공격 때 먼 포스트로 들어오고, 안쪽에서 슛을 더 고른다
  teamTuck: 0.3, // 수비 줄 좁히기(0~0.4): 수비수들이 서는 폭을 그만큼 줄인다
  teamCover: 0, // 커버 임무: 압박하는 선수 뒤를 받치는 한 명 (0 끔 · 1 켬)
  teamBox: 0, teamWide: 0, // 공격 배정: 박스 자리(0 끔 · 1 기본)와 폭 담당(0 끔 · 1 켬)
  passWeight: 1, // 짧은 땅볼은 거리에 맞는 세기로 찬다 — 5m 앞 동료에게 20m짜리 세기로 차서 발 옆을 지나쳐 흐르지 않게 (0이면 예전 방식)
  develop: 1, // 전개 단계: 상대 진영에서 곁의 동료가 모자라면 서둘러 끝내지 않고 공을 지키며 기다리고, 동료는 패스가 떠난 순간 함께 올라가고, 공 뒤에는 정해진 인원이 남는다 (0이면 예전 방식)
  devNeed: { possession: 6, balanced: 6, direct: 4, counter: 3 }, // 공 곁(공보다 14m 뒤부터 앞)에 이만큼 모일 때까지 기다린다
  devMax: { possession: 33, balanced: 28, direct: 10, counter: 7 }, // 상대 진영에 들어간 뒤 기다려 주는 가장 긴 시간(초)
  restN: { possession: 3, balanced: 3, direct: 4, counter: 4 }, // 공 뒤에 남는 필드 선수 수(레스트 디펜스)
  devReach: { possession: 20, balanced: 24, direct: 40, counter: 99 }, devStretch: 0.7, // 팀의 몸통(필드 선수 평균 높이)보다 이만큼(m) 넘게 앞선 동료에게 주는 공은 아낀다 — 혼자 받게 만들지 않는다 (역습 상황은 예외)
  devRisk: 2.6, devFwd: 0.7, // 전개 중에는 수비가 붙어 있는 앞쪽 동료에게 찔러 넣는 공을 아낀다 (옆·뒤로 돌리며 틈을 기다린다) // 전개 중에는 끊길 수 있는 길을 이만큼 더 꺼린다 (길이 열릴 때까지 돌린다)
  devFinish: 0.3, // 마무리: 동료가 다 모였거나 기다릴 만큼 기다렸으면 망설이지 않고 때리고 올린다
  devShoot: { possession: 1, balanced: 1, direct: 1, counter: 1 }, // 전개 단계를 켜면 기다리는 팀(점유·균형)의 슛이 준다 — 그만큼 되돌리는 슛 보정 (100경기 분포로 맞춤)
  devSpace: 6, // 전개 중 공격 팀 동료끼리 벌려 서는 거리(m)
  build: 1, // 빌드업 단계: 자기 진영에서는 서둘러 앞으로 찌르지 않고, 뒷줄이 벌려 서고 한 명이 내려와 받아 주며 열린 선수를 찾아 나온다 (0이면 예전 방식)
  buildCalm: { possession: 1, balanced: 0.75, direct: 0.3, counter: 0.25 }, // 철학마다 빌드업에서 얼마나 참나
  buildRisk: 1.1, // 빌드업 중 끊길 만한 패스를 더 꺼리는 정도
  buildLane: 0.12, // 빌드업 중 먼 땅볼의 길을 수비가 끊으러 올 범위를 더 넓게 본다 (m당)
  buildFwd: 0.6, // 빌드업 중 수비가 붙은 동료에게 앞으로 찌르는 패스를 참는 정도
  buildFree: 0.4, // 빌드업 중 비어 있는 앞쪽 동료(자유로운 선수)를 찾았을 때 그쪽으로 내주는 정도
  buildSwitch: 0.3, // 한쪽이 막혔을 때 반대편 열린 동료에게 돌리는 정도
  secondBall: 2, // 긴 공이 날아가는 동안 떨어질 곳 주변으로 모이는 선수 수(팀마다)
  devStagger: 1, // 박스 앞에 한 줄로 몰리지 않게: 측면 미드필더는 폭을 지키고, 수비형 미드필더가 없으면 가운데 미드필더 하나가 공 뒤에서 받쳐 준다 (0이면 예전처럼 모두 박스 앞으로)
  devShot: 1.6, devXg: 0.09, // 기다리는 동안 참는 슛: 득점 확률이 이보다 낮은 것만 (괜찮은 기회는 혼자여도 때린다) // 기다리는 동안 확률 낮은 슛을 참는 정도
  devCalm: { possession: 0.7, balanced: 0.55, direct: 0.15, counter: 0 }, // 동료가 다 와 있어도, 전개 시간 안에서는 가망 없는 먼 슛과 위험한 패스를 아끼는 정도
  firstMove: 1, // 공을 받으면 서서 생각하지 않는다: 수비가 붙어 있으면 반대쪽으로 공을 돌려 놓고, 비어 있으면 앞의 빈 곳으로 몰고 나가며 다음 판단을 한다
  duelMax: 1.6, duelEdge: 1.0, // 수비가 붙은 채 이만큼(초) 지나면 기다리지 않고 승부를 건다 — 옆줄·골라인 근처에서는 더 빨리(엉켜서 정체되지 않게)
  quick: 1, // 받은 뒤 첫 판단까지의 시간을 상황으로 가른다: 수비가 붙었으면 한두 터치로, 다가오는 중이면 조금 빨리, 비어 있으면 시야 좋은 선수일수록 공을 더 오래 본다
  onePress: 1, // 압박 나갈 선수는 팀 배정(team.ts의 press 임무) 한 곳에서만 정한다 — 자기 상대를 맡은 선수가 가깝다는 이유로 튀어나가 그 상대를 비우지 않는다
  gateBar: 0.82, gateTake: 0.5, gateRun: 0.9, // 패스 기준선의 바닥(원본 0.46 — 우리 압박·열린 정도 값에 맞춰 올림) · 1대1 기준선 · 이만큼 앞이 열려야 내달린다
  gateReach: 8, // 압박으로 치는 거리(원본 11m — 우리 수비는 공 주변에 더 촘촘히 서 있어 줄임)
  backLine: 1.5, // 수비 줄(open-football 5절): 센터백·풀백은 공통의 줄 높이에서 이만큼(m) 안에 선다 — 공에 붙으러 나간 한 명과, 줄 뒤로 뛰어든 상대를 맡은 선수만 예외. 공이 줄 뒤로 가면 다 같이 내려온다
  chase: 1, // 달리기 싸움: 공 가진 선수의 속도는 최고 속도 × 0.95 × (0.8 + 0.2 × 드리블)(open-football 2절). 뒤에서 쫓는 수비는 앞질러 막아서려 하지 않고 곧장 붙으며, 따라잡았을 때의 성패는 속도 차가 가른다
  sureShot: 0.2, // 들어갈 확률이 이만큼 넘으면 패스를 따지지 않고 쏜다 (open-football의 '바로 슛' 문)
  gates: 1, gateEvery: 0.4, // 공 가진 선수의 판단(open-football 방식): 정해진 간격으로 기다리지 않고 0.4초마다 순서대로 묻는다 — 슛·걷어내기 → 1대1 → 억지로 놓는 시계 → 침투·원투 패스 → 패스할 마음이 기준선을 넘었나 → 아니면 몰고 간다
  duelCorner: 0, // 골라인 근처에서 엉켜 막힌 공을 코너로 줄지(1) 스로인으로만 줄지(0) — 코너가 실제의 1.5배라 끔
  chaseGap: 1.2, // 따라잡아 한 번 승부한 뒤 다시 걸 수 있기까지(초)
  contact: 1, tackleRate: 0.8, // 수비 접촉(open-football jockeying/duel): 공 가진 선수의 골문 쪽 1m에 붙어 서고, 닿아 있는 동안 초당 이 확률로 태클을 건다(자기 박스 안에서는 0.44배) — 정해진 간격으로 기다리지 않는다. 한 번 걸면 1초 뒤에 다시 걸 수 있다
  jockeyTo: 80, // 여기(공 가진 팀 기준 전진 m)까지만 물러서며 막는다 — 그 안쪽에서는 바짝 붙는다
  jockey: 2, coverD: 5, // 붙은 수비는 태클할 차례가 올 때까지 두 발 앞에서 길을 막는다(포개지지 않는다) · 둘째 수비는 달려들지 않고 이만큼 뒤 안쪽에서 받친다
  shieldK: 0.4, // 등지고 공을 지키는 선수에게 들어간 태클이 성공하는 비율(배)
  contain: 1, // 내려앉은 수비는 골문에서 먼 곳의 공 가진 선수에게 덤비지 않고 앞을 막아선다 (강한 압박 팀·압박 신호 때는 덤빈다)
  team: 1, // 팀 판단(team.ts): 1이면 수비 전담을 팀이 한 번에 배정하고, 내려앉은 팀은 앞뒤 간격을 좁힌다. 0이면 예전 방식 그대로
}

const WINGS = new Set(['LW', 'RW', 'LM', 'RM'])
const xgK = () => LIVE.xgK * (LIVE.team ? LIVE.teamXg : 1)
const shootBias = () => LIVE.shootBias * (LIVE.team ? LIVE.teamShoot : 1)

/** 경기 상태 만들기. lineups: [[선수…],[선수…]] (id·pos·slot·sx·sy·att·def·sta), tactics: [홈, 원정], rng: { random() } */
/** 선수의 경기 능력(빠르기·기술·패스·태클·결정력·선방). k = 체력·홈·사기 보정(1 = 그대로) */
export function skillsOf(p, k = 1) {
  const h = (key) => (hashId(p.id + key) % 1000) / 1000
  const pos = isGk(p) ? 'GK' : p.pos
  const att = (p.att ?? 65) * k
  const def = (p.def ?? 65) * k
  const sta = p.sta ?? 70
  // 세부 능력치(p.D: 결정력·슈팅·패스·찬스 창출·드리블·크로스·태클·위치 선정·공중볼·안정성·규율, 골키퍼는 선방률·PK 선방·빌드업)가 있으면
  //   큰 능력치(공격·수비)와 반반 섞는다 — 팀 수준은 그대로, 같은 수준 안에서 선수마다 잘하는 것이 갈린다
  const D = p.D || {}
  const mix = (base, key) => (D[key] != null ? base * 0.5 + D[key] * k * 0.5 : base)
  const air = { CB: 8, ST: 5, DM: 2, CM: 0, LB: -3, RB: -3, LWB: -3, RWB: -3, LM: -4, RM: -4, AM: -5, LW: -7, RW: -7 }[p.slot] ?? 0
  return {
    pos, slot: p.slot, name: p.name, number: p.number, gk: pos === 'GK',
    pace: (6.3 + (sta - 70) / 45 + (pos === 'FW' ? 0.35 : pos === 'MF' ? 0.15 : 0) + (h('p') - 0.5) * 0.7) * (0.7 + 0.3 * k),
    tech: mix(pos === 'DF' ? att * 0.8 + 8 : att, '드리블'), // 드리블: 제치기·압박에서 공 지키기
    pass: mix(pos === 'MF' ? att * 0.55 + def * 0.35 + 9 : att * 0.6 + def * 0.3 + 5, '패스'), // 패스 정확도
    vision: mix(att, '찬스 창출'), // 시야: 좋은 선택을 고르는 정도·침투 패스
    cross: mix(att, '크로스'), // 크로스·코너킥 정확도
    tackle: mix(def, '태클'),
    posn: mix(pos === 'FW' ? (att + def) / 2 : def, '위치 선정'), // 패스 길 읽기·마크
    aerial: (D['공중볼'] != null ? (def * 0.45 + att * 0.35 + sta * 0.2) * 0.5 + D['공중볼'] * k * 0.5 : def * 0.45 + att * 0.35 + sta * 0.2) + air,
    finish: mix(pos === 'FW' ? att + 3 : pos === 'MF' ? att - 2 : att - 10, '결정력'), // 가까운 거리 마무리
    shot: mix(att, '슈팅'), // 먼 거리 슛·유효 슛
    calm: D['안정성'] ?? 70, disc: D['규율'] ?? 70, // 압박받을 때의 실수 · 반칙
    keep: pos === 'GK' ? mix(def, '선방률') : def, pkSave: pos === 'GK' ? D['PK 선방'] ?? def : def, gkPass: D['빌드업'] ?? 60,
    aggr: 0.8 + h('a') * 0.5, sta,
  }
}
const newPlayer = (p, side, k = 1) => ({ id: p.id, side, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, sprint: false, think: 0, stun: 0, noTouch: 0, runT: ((hashId(p.id + 'r') % 1000) / 1000) * 3, run: false, ...skillsOf(p, k) })

/** 명단 맞추기(교체·퇴장·포메이션 변경·체력): 나간 선수는 빼고, 들어온 선수는 터치라인에서 들어오고, 능력을 다시 계산한다 */
export function syncLive(L, lineups, tactics, mult = () => 1) {
  L.lineups = lineups
  L.tactics = tactics
  const live = new Set(lineups.flat().map((p) => p.id))
  L.players = L.players.filter((p) => live.has(p.id))
  const have = new Set(L.players.map((p) => p.id))
  lineups.forEach((xi, side) => xi.forEach((p) => {
    if (!have.has(p.id)) { const q = newPlayer(p, side, mult(p, side)); q.x = W / 2 + (side === 0 ? -4 : 4); q.y = 1; L.players.push(q) }
    else Object.assign(L.players.find((q) => q.id === p.id), skillsOf(p, mult(p, side)), { hurt: !!p.hurt })
  }))
  L.byId = Object.fromEntries(L.players.map((p) => [p.id, p]))
  if (L.ball.owner && !L.byId[L.ball.owner]) L.ball.owner = null
  if (L.ball.to && !L.byId[L.ball.to]) L.ball.to = null
  if (L.ball.from && !L.byId[L.ball.from]) L.ball.from = null
  if (L.dead && L.dead.taker && !L.byId[L.dead.taker]) L.dead.taker = nearest(L, L.dead.side, L.dead.spot)?.id ?? null
  if (L.shot && !L.byId[L.shot.p]) L.shot = null
  L.anchorAt = -1
}

export function createLive({ lineups, tactics, rng }) {
  const players = []
  lineups.forEach((xi, side) => xi.forEach((p) => players.push(newPlayer(p, side))))
  const L = {
    t: 0, clock: 0, lineups, tactics, rng, players, byId: Object.fromEntries(players.map((p) => [p.id, p])),
    ball: { x: W / 2, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0, owner: null, to: null, from: null, loft: false },
    poss: 0, anchors: {}, anchorAt: -1, dead: null, shot: null, tackleT: 0, score: [0, 0], events: [],
    stats: [0, 1].map(() => ({ shots: 0, on: 0, goals: 0, passes: 0, passOk: 0, fouls: 0, corners: 0, offsides: 0, tackles: 0, possT: 0, xg: 0 })),
    half: 1,
  }
  const idle = computeFrame(lineups, null, 0, false, tactics).pos
  for (const p of players) { p.x = idle[p.id].x; p.y = idle[p.id].y; p.tx = p.x; p.ty = p.y }
  restart(L, 'kickoff', 0, { x: W / 2, y: H / 2 })
  return L
}

const dirOf = (side) => (side === 0 ? 1 : -1)
const goalX = (side) => (side === 0 ? W : 0) // 그 팀이 공격하는 골문
const uOf = (side, x) => (side === 0 ? x : W - x) // 자기 골문에서의 거리
const team = (L, side) => L.players.filter((p) => p.side === side)
const field = (L, side) => L.players.filter((p) => p.side === side && !p.gk)
const inBox = (side, x, y) => Math.abs(x - goalX(side)) < BOX_X && Math.abs(y - H / 2) < BOX_HALF // side가 공격하는 박스 안인가

/** 멈춘 공으로 다시 시작: 킥오프·골킥·코너킥·프리킥·스로인·페널티킥 */
function restart(L, type, side, spot, extra = {}) {
  const b = L.ball
  Object.assign(b, { x: spot.x, y: spot.y, z: 0, vx: 0, vy: 0, vz: 0, owner: null, to: null, from: null, loft: false })
  L.shot = null
  L.dev = null
  L.poss = side
  let taker
  if (type === 'goalkick') taker = L.players.find((p) => p.side === side && p.gk)
  else if (type === 'kickoff') taker = field(L, side).sort((p, q) => uOf(side, q.x) - uOf(side, p.x) || (p.id < q.id ? -1 : 1))[0]
  else taker = field(L, side).sort((p, q) => dist(p, spot) - dist(q, spot))[0]
  if (type === 'corner') L.lastCorner = L.t
  L.dead = { type, side, spot: { ...spot }, taker: taker?.id ?? null, wait: 0, ...extra }
  L.anchorAt = -1 // 정지 상황의 자리를 바로 다시 계산한다
  L.events.push({ t: L.t, type: 'restart', kind: type, side })
}

/** 팀 대형의 기준 자리(공 위치·소유 팀에 따라). 0.3초마다 다시 계산한다 */
function anchors(L) {
  if (L.t - L.anchorAt < 0.3 && L.anchorAt >= 0) return L.anchors
  const b = L.ball
  const d = L.dead
  let pos
  if (d && d.type === 'kickoff') pos = computeFrame(L.lineups, null, 0, false, L.tactics).pos
  else if (d && d.type === 'corner') pos = setPieceFrame(L.lineups, { t: d.side, m: Math.floor(L.clock / 7), i: 0, sp: 'corner', side: d.spot.y > H / 2 ? 1 : -1, kt: d.taker, p: d.taker, k: 'clear' }, 0, false).pos
  if (d && d.type === 'corner') {
    const gx = goalX(d.side)
    const dir = dirOf(d.side)
    // 누가 올라가나: 공중볼이 좋은 선수(센터백 포함)가 박스로 들어가고, 공중볼이 가장 약한 둘이 뒤에 남아 역습에 대비한다
    const att = L.players.filter((p) => p.side === d.side && !p.gk && p.id !== d.taker && pos[p.id]).sort((p, q) => (p.aerial ?? 60) - (q.aerial ?? 60))
    const spots = att.map((p) => ({ x: pos[p.id].x, y: pos[p.id].y })).sort((a, c) => Math.abs(c.x - gx) - Math.abs(a.x - gx)) // 골문에서 먼 자리부터
    att.forEach((p, i) => { pos[p.id] = { ...pos[p.id], x: spots[i].x, y: spots[i].y } })
    if (att.length >= 7) {
      pos[att[2].id] = { ...pos[att[2].id], x: gx - dir * 20, y: H / 2 + 7 } // 박스 앞: 흘러나오는 공
      pos[att[3].id] = { ...pos[att[3].id], x: gx - dir * 23, y: H / 2 - 4 }
    }
  }
  else {
    const side = L.poss
    const u = uOf(side, b.x)
    const holder = b.owner || nearest(L, side, b)?.id
    pos = computeFrame(L.lineups, { t: side, m: Math.floor(L.clock / 7), i: 0, k: 'build', ev: 'build' }, 0, false, L.tactics, { x: clamp(b.x, 2, W - 2), y: clamp(b.y, 2, H - 2), prog: clamp((u - 28) / 55, 0, 1), holder, lift: 9, roles: LIVE.roles, lineK: LIVE.tacShape, weak: LIVE.weakSide, tuck: LIVE.team ? LIVE.teamTuck : 0 }).pos
  }
  L.anchors = pos
  L.anchorAt = L.t
  return pos
}
/** 그 팀의 전술 값(0~100). 경기에서는 tacOf 결과가 T에 들어 있다 */
const TT = (L, side) => L.tactics?.[side]?.T || L.tactics?.[side] || {}
/** 공 소유가 넘어간 순간: 잃은 팀은 공 주변에 숫자가 있으면 역압박, 아니면 물러선다. 뺏은 팀은 몇 초 동안 빠르게 전진한다 */
function turnover(L, winSide) {
  L.recent = []
  const lose = 1 - winSide
  const b = L.ball
  let mine = 0
  let theirs = 0
  for (const p of L.players) { if (p.gk || dist(p, b) > 12) continue; if (p.side === lose) mine++; else theirs++ }
  const press = TT(L, lose).press ?? 50
  const al = TT(L, lose).afterLoss
  const cp = al === 'press' ? mine >= 2 && mine >= theirs - 1 : al === 'drop' ? false : press >= 50 && mine >= theirs && mine >= 2
  if (cp) { L.trig = { side: lose, until: L.t + 4, why: 'counter' }; L.events.push({ t: L.t, type: 'counterpress', side: lose }) }
  else L.trig = null
  // 역습은 상대가 무너져 있을 때만: 공보다 자기 골문 쪽에 남은 상대 필드 선수가 적어야 한다 (역습·직선 팀은 조금만 틈이 보여도 나간다). 다 돌아와 있으면 서두르지 않고 공부터 지킨다
  L.wonAt = L.wonAt || [-99, -99]; L.wonAt[winSide] = L.t
  let behindBall = 0
  for (const p of L.players) if (p.side === lose && !p.gk && (p.x - b.x) * dirOf(winSide) > 2) behindBall++
  const wphil = L.tactics?.[winSide]?.phil
  const open = !LIVE.patience || behindBall <= (wphil === 'counter' ? 7 : wphil === 'direct' ? 6 : wphil === 'possession' ? 3 : 4)
  L.brk = open ? { side: winSide, until: L.t + 4 + (LIVE.tacShape && wphil === 'counter' ? 2.5 : 0) } : null // 역습 팀은 뺏은 뒤 더 오래 앞만 본다
}
// 내려와 받는 스트라이커는 한 명뿐이다 (투톱이면 패스가 더 좋은 쪽이 내려오고, 다른 한 명은 수비 줄 앞에 남는다)
const dropperOf = (list) => { let best = null; for (const p of list) if (p.slot === 'ST' && (!best || (p.pass ?? 0) > (best.pass ?? 0) || ((p.pass ?? 0) === (best.pass ?? 0) && String(p.id) < String(best.id)))) best = p; return best ? best.id : null }
const dropper = (L, side) => dropperOf(L.players.filter((p) => p.side === side))

function nearest(L, side, pt, skip = null) {
  let best = null
  let bd = 1e9
  for (const p of L.players) { if (p.side !== side || p.id === skip) continue; const d = dist(p, pt); if (d < bd) { bd = d; best = p } }
  return best
}
const nearOppDist = (L, p, pt = p) => { let bd = 99; for (const o of L.players) if (o.side !== p.side && !o.gk) { const d = dist(o, pt); if (d < bd) bd = d } return bd }
/** 상대의 맨 뒤에서 두 번째 선수 위치(오프사이드 선) — side가 공격할 때 */
function offsideLine(L, side) {
  const xs = L.players.filter((p) => p.side !== side).map((p) => uOf(side, p.x)).sort((a, b) => b - a)
  return Math.max(W / 2, xs[1] ?? W / 2, uOf(side, L.ball.x))
}
const laneDist = (o, a, b) => { const vx = b.x - a.x, vy = b.y - a.y; const k = clamp(((o.x - a.x) * vx + (o.y - a.y) * vy) / Math.max(1e-6, vx * vx + vy * vy), 0, 1); return { d: Math.hypot(o.x - a.x - vx * k, o.y - a.y - vy * k), k } }

/** 그 자리에서 슛했을 때의 득점 확률(xG): 거리·각도·막아선 수비·압박·결정력·골키퍼 */
function xgOf(L, p, pt = p) {
  const g = { x: goalX(p.side), y: H / 2 }
  const d = dist(pt, g)
  if (d > 32) return 0
  let base = LIVE.xg.at(-1)[1] * 0.5
  for (let i = 0; i < LIVE.xg.length; i++) { const [dd, v] = LIVE.xg[i]; if (d <= dd) { const [pd, pv] = i ? LIVE.xg[i - 1] : [0, v * 1.15]; base = lerp(pv, v, (d - pd) / Math.max(0.1, dd - pd)); break } }
  const ang = Math.atan2(GOAL_HALF * 2 * Math.abs(pt.x - g.x), d * d - GOAL_HALF * GOAL_HALF + 1e-6) // 골문이 보이는 각
  const angK = clamp(Math.abs(ang) / 0.5, 0.25, 1.15)
  let block = 0
  for (const o of L.players) if (o.side !== p.side && !o.gk) { const l = laneDist(o, pt, g); if (l.d < 1.3 && l.k > 0.05 && l.k < 0.95) block++ }
  const nod = nearOppDist(L, p, pt)
  const press = nod < 1.6 ? 0.75 - LIVE.markXg * 0.2 : nod < 2.8 ? 1 - LIVE.markXg * 0.2 : 1 // 수비가 바짝 붙어 있으면 넣기 어렵다 (붙어 다니는 수비를 달고 있는 스트라이커보다, 비어서 들어오는 선수의 슛이 값지다)
  // 밀집 수비: 박스 안과 그 앞에 수비가 많을수록 슛이 어렵다 (로우 블록의 이점)
  let crowd = 0
  for (const o of L.players) if (o.side !== p.side && !o.gk && Math.abs(o.x - g.x) < 22 && Math.abs(o.y - H / 2) < 22) crowd++
  const packed = clamp(1 - Math.max(0, crowd - 4) * 0.075, 0.6, 1)
  const gk = L.players.find((o) => o.side !== p.side && o.gk)
  const skill = 1 + ((d > 17 ? p.shot ?? p.finish : p.finish) - 72) / 65 - ((gk?.keep ?? 72) - 72) / 130 // 먼 거리는 슈팅, 가까우면 결정력
  // 경기 흐름: 크게 앞선 팀은 무리하지 않고, 뒤진 팀은 조금 더 몰아친다 (대승이 지나치게 잦아지지 않게)
  const lead = L.score[p.side] - L.score[1 - p.side]
  const flow = (lead >= 3 ? 0.6 : lead === 2 ? 0.78 : lead === 1 ? 0.93 : lead <= -2 ? 1.08 : 1) * (L.brk && L.brk.side === p.side && L.t < L.brk.until ? 1.15 : 1)
  return clamp(base * angK * Math.max(0.35, 1 - block * 0.3) * press * packed * skill * flow * xgK(), 0, 0.75)
}

/** 헤더의 득점 확률: 골문까지 거리 · 공중볼 능력 · 붙어 있는 수비 · 골키퍼 */
function headXg(L, p) {
  const d = dist(p, { x: goalX(p.side), y: H / 2 })
  const base = d < 6.5 ? 0.18 : d < 10 ? 0.11 : d < 14 ? 0.055 : 0.02
  const gk = L.players.find((o) => o.side !== p.side && o.gk)
  let marked = 1
  for (const o of L.players) if (o.side !== p.side && !o.gk && dist(o, p) < 1.3) { marked = (o.aerial ?? 65) > (p.aerial ?? 65) ? 0.6 : 0.82; break }
  return clamp(base * clamp(1 + ((p.aerial ?? 68) - 70) / 40, 0.5, 1.7) * marked * (1 - ((gk?.keep ?? 72) - 72) / 180) * xgK(), 0.005, 0.4)
}

/** 삼각 지원을 설 두 명: 공 가진 선수와 가까운, 뛰어들고 있지 않은 동료 둘 (한 걸음 동안 같은 답을 돌려준다) */
function triOf(L, ow, side) {
  if (L.tri && L.tri.t === L.t && L.tri.ow === ow.id) return L.tri.ids
  const deep = uOf(side, ow.x) > 66
  const ids = L.players.filter((p) => p.side === side && !p.gk && p.id !== ow.id && !p.run && !p.sprint && dist(p, ow) < 22 && (deep || p.slot !== 'ST' || ow.slot === 'ST')).sort((p, q) => dist(p, ow) - dist(q, ow)).slice(0, 2).map((p) => p.id)
  L.tri = { t: L.t, ow: ow.id, ids }
  return ids
}

/** 공 가진 선수의 판단 */
function decide(L, p) {
  const b = L.ball
  const rng = L.rng
  const side = p.side
  const dir = dirOf(side)
  const phil = L.tactics?.[side]?.phil || 'balanced'
  const T = TT(L, side)
  const brk = L.brk && L.brk.side === side && L.t < L.brk.until // 공을 막 뺏은 직후: 빠르게 앞으로
  const riskW = (LIVE.riskW[phil] ?? 1.25) * (1 - ((T.mentality ?? 50) - 50) / 220) * (brk ? (T.afterWin === 'go' ? 0.88 : T.afterWin === 'keep' ? 1.2 : 1) : 1) // 공격 가담이 높을수록 위험한 패스도 한다
  const build = !brk && uOf(side, p.x) < 48 ? clamp(0.62 + (T.tempo ?? 50) / 250 + ((T.passing ?? 50) - 50) / 300, 0.55, 1) : 1 // 템포가 빠르거나 길게 치는 팀은 덜 기다린다
  let gainW = (LIVE.gainW[phil] ?? 1) * (brk ? (T.afterWin === 'go' ? 1.65 : T.afterWin === 'keep' ? 1 : LIVE.tacShape ? ({ possession: 1.0, balanced: 1.2, direct: 1.45, counter: 1.85 }[phil] ?? 1.2) : 1.35) : build) // 뺏은 직후의 서두름은 철학마다 다르다: 점유 팀은 공부터 지키고, 역습 팀은 곧장 앞으로
  const u = uOf(side, p.x)
  const pressure = nearOppDist(L, p)
  // 기다림: 역습 상황이 아니면, 공을 막 잡았거나 뒷줄이 아직 처져 있는 동안은 혼자 앞으로 내달리지 않는다 (공을 돌리며 팀이 올라올 시간을 번다). 얼마나 기다리는지는 철학마다 다르다
  let wait = 0
  if (LIVE.patience && !brk && u > 34 && u < 76) {
    // 팀이 올라왔는가: 맨 뒤 수비 넷의 평균이 공에서 얼마나 처져 있나 + 공을 잡은 지 얼마나 됐나
    const backs = L.players.filter((m) => m.side === side && !m.gk).map((m) => uOf(side, m.x)).sort((x, y) => x - y)
    const lag = u - (backs[0] + backs[1] + backs[2] + backs[3]) / 4 // 공과 뒷줄 사이
    const want = phil === 'possession' ? 24 : phil === 'balanced' ? 28 : 36
    const age = L.t - (L.wonAt?.[side] ?? -99)
    const young = clamp(1 - age / (phil === 'possession' ? 7 : phil === 'balanced' ? 5 : 2.5), 0, 1)
    wait = clamp(Math.max((lag - want) / 10, young), 0, 1) * LIVE.patience * (pressure < 2.5 ? 0.4 : 1)
    gainW *= 1 - 0.5 * wait
  }
  // 전개 단계: 상대 진영에 들어왔는데 곁의 동료가 모자라면 서둘러 끝내지 않는다 — 공을 지키거나 올라오는 동료에게 내주며 기다린다. 얼마나 모여야 하고 얼마나 기다리는지는 철학마다 다르다(역습 상황이면 기다리지 않는다)
  const dead0 = !!(L.dead && L.dead.taker === p.id)
  let dev = 0
  let calm = 0
  let devReady = false
  let fin = 0
  let boxN = 0
  if (LIVE.develop && !brk && !(L.dead && L.dead.taker === p.id) && u > 62 && L.dev && L.dev.side === side) {
    let sup = 0
    for (const m of L.players) if (m.side === side && !m.gk && m.id !== p.id) { if (uOf(side, m.x) > u - 14 && dist(m, p) < 36) sup++; if (inBox(side, m.x, m.y)) boxN++ }
    const need = LIVE.devNeed[phil] ?? 5
    const maxT = (LIVE.devMax[phil] ?? 8) * (1.2 - (T.tempo ?? 50) / 250)
    const left = clamp((maxT - (L.t - L.dev.at)) / 2, 0, 1) * LIVE.develop
    // 동료가 모자라면(곁의 인원·박스 안 둘) 온전히 기다리고, 다 모였어도 남은 시간 동안은 철학만큼 침착하게 — 길이 열릴 때까지 돌린다
    const ready = sup >= need && (boxN >= 2 || u < 74)
    calm = left * (LIVE.devCalm[phil] ?? 0.5)
    dev = ready ? calm : left * clamp(0.5 + (need - sup) / 4 + (boxN < 2 && u >= 74 ? 0.25 : 0), 0, 1)
    gainW *= 1 - 0.4 * dev
    devReady = ready
    fin = u > 70 && (ready || left < 0.5) ? LIVE.devFinish * LIVE.develop : 0
  }
  // 빌드업 단계: 자기 진영에서 역습 상황이 아니면 확실한 길부터 본다 (길게 치는 지시·철학일수록 덜 참는다)
  const bld = LIVE.build && !brk && !dead0 && u < 52 ? (LIVE.buildCalm[phil] ?? 0.6) * clamp(1.15 - (T.passing ?? 50) / 170, 0.5, 1) * clamp((56 - u) / 14, 0, 1) * (pressure < 2.2 ? 0.5 : 1) : 0
  let crowd = 0
  if (bld > 0) for (const o of L.players) if (o.side !== side && !o.gk && dist(o, p) < 15) crowd++
  let teamU = 0
  const reach = LIVE.develop && !brk && !(L.dead && L.dead.taker === p.id) ? LIVE.devReach[phil] ?? 28 : 99
  if (reach < 99) { let n = 0; for (const m of L.players) if (m.side === side && !m.gk) { teamU += uOf(side, m.x); n++ } teamU /= Math.max(1, n) }
  const g = { x: goalX(side), y: H / 2 }
  const dGoal = dist(p, g)
  const opps = L.players.filter((o) => o.side !== side)
  const line = offsideLine(L, side)
  const dead = L.dead && L.dead.taker === p.id ? L.dead.type : null
  // ── 슛 ──
  const xg = dead ? 0 : xgOf(L, p)
  let best = { kind: 'dribble', v: -9 }
  if (xg > 0.014 && dGoal < 27) { // 들어갈 가망이 거의 없는 먼 거리 슛은 하지 않는다
    // 좋은 자리가 아니어도 때린다: 실제 축구의 슛 대부분은 득점 확률 10% 안팎이다
    const v = (xg * 2.2 + (dGoal < 16 ? 0.55 : dGoal < 22 ? 0.5 : 0.38) + (pressure > 2.5 ? 0.12 : 0) + (p.pos === 'MF' && dGoal > 15 ? 0.85 : 0) + (p.pos === 'DF' && dGoal < 24 ? 0.25 : 0) - (p.pos === 'FW' && (!LIVE.teamWing || p.slot === 'ST') && dGoal > 18 && Math.abs(p.y - H / 2) < 12 ? LIVE.fwFar : 0) + (LIVE.teamWing && WINGS.has(p.slot) && dGoal < 24 ? LIVE.teamWing * 0.3 : 0) - (p.slot === 'ST' && xg < 0.13 ? LIVE.stPick * clamp((0.13 - xg) / 0.08, 0, 1) : 0) + (dGoal < 20 && xg > 0.07 ? 0.45 : 0) + (dGoal < 12 ? 0.35 : 0) - (phil === 'possession' && dGoal > 19 ? 0.18 : phil === 'direct' && dGoal > 19 ? -0.06 : 0) + (dGoal > 17 ? clamp(((p.shot ?? 70) - 74) / 70, -0.25, 0.25) : 0) + (dGoal > 18 ? (T.longShots === 'more' ? 0.22 : T.longShots === 'less' ? -0.3 : 0) : 0)) * shootBias() * (LIVE.develop ? LIVE.devShoot[phil] ?? 1 : 1) + (fin > 0 && xg >= 0.05 ? fin : 0) - (dev > 0 && xg < LIVE.devXg ? dev * LIVE.devShot * clamp((LIVE.devXg - xg) / 0.05, 0, 1) : 0) - (calm > 0 && xg < (devReady ? 0.035 : 0.06) ? calm * clamp(((devReady ? 0.035 : 0.06) - xg) / 0.03, 0, 1) : 0) // 골문이 열렸으면 망설이지 않는다 (동료를 기다리는 중이면 확률 낮은 슛은 참는다)
    if (v > best.v) best = { kind: 'shoot', v, xg }
  }
  // 한 번 공을 잡은 동안에는 같은 주사위를 쓴다 (잡은 시각·선수·대상으로 정해진다)
  let bp = null // 가장 좋은 패스(슛·드리블이 더 높아도 따로 기억한다 — 문이 열리면 이 패스를 쓴다)
  const roll = (key) => (LIVE.oneDraw ? (hashId(Math.round((p.gotAt ?? 0) * 10) + p.id + key) % 1000) / 1000 : rng.random())
  const presser = nearest(L, 1 - side, p)
  const duel = presser ? clamp((((p.calm ?? 70) + p.tech) / 2 - presser.tackle) / 14, -1, 1) : 0 // 압박 대결: 내 안정성·드리블과 붙은 수비의 태클 능력의 차이 (절대값이 아니라 차이)
  // ── 패스 ──
  for (const m of L.players) {
    if (m.side !== side || m.id === p.id) continue
    const len = dist(p, m)
    if (len < 5 || len > 52) continue
    if (dead === 'throw' && len > (u > 80 ? 30 : 16)) continue // 스로인은 가까운 동료에게 (상대 골문 근처에서만 롱 스로인)
    if (m.gk && (pressure > 4 || u > 40)) continue
    const um = uOf(side, m.x)
    const off = !dead && um > line + 0.3 && um > u && um > W / 2
    const giveGo = !!m.oneTwo && m.oneTwo.with === p.id && L.t < m.oneTwo.until && um > u - 2 // 나에게 주고 뛰어든 동료
    const third = !!m.third && m.third.for === p.id && L.t < m.third.until // 제3자: 내가 받는 사이 앞으로 뛰어든 동료
    const lap = !!m.lap && m.lap.for === p.id && L.t < m.lap.until // 바깥으로 돌아 뛰는 동료
    const lk = giveGo || third || lap ? (LIVE.passWeight ? 0.9 : 1.2) : Math.min(0.7, 0.12 + len / 22) // 뛰는 방향 앞으로 준다 (가까우면 공이 금방 닿으니 발밑으로)
    const lead = { x: clamp(m.x + m.vx * lk, 1.5, W - 1.5), y: clamp(m.y + m.vy * lk, LIVE.softEdge ? 4.5 : 3.2, H - (LIVE.softEdge ? 4.5 : 3.2)) }
    const cross = !dead && u > 76 && Math.abs(p.y - H / 2) > 15 && len > 11 && inBox(side, m.x, m.y) && Math.abs(m.y - H / 2) < 13 // 측면에서 박스 안 동료에게 올리는 크로스
    const loft = cross || len > (um < u + 3 && !dead ? 35 : 27)
    let risk = 0
    for (const o of opps) {
      if (o.gk) continue
      const l = laneDist(o, p, lead)
      if (l.k <= 0.04) continue
      const reach = 0.9 + len * l.k * (loft ? 0.018 : 0.04 + LIVE.buildLane * bld) // 빌드업 중에는 먼 땅볼이 가는 동안 수비가 얼마나 움직이는지까지 본다
      if (l.d < reach) risk += loft && l.k < 0.75 ? 0.15 : 1 - l.d / reach
    }
    risk += loft ? clamp(0.38 - (T.passing ?? (phil === 'possession' ? 25 : 55)) / 300, 0.08, 0.38) : 0 // 패스 길이 지시: 길게 치는 팀은 긴 패스를 꺼리지 않는다
    const space = clamp(nearOppDist(L, m, lead) - (dead ? 0 : 3 * (len / (loft ? 30 : 20))), 0, 7) / 7
    if (loft && !dead) risk += (1 - space) * 0.45 // 띄운 공은 받는 자리에 상대가 붙어 있으면 따내기 어렵다
    const gain0 = (um - u) / 20
    const gain = gain0 > 1 ? 1 + (gain0 - 1) * 0.4 : gain0 // 멀리 보낸다고 그만큼 좋은 것은 아니다 (무작정 길게 차지 않는다)
    const box = inBox(side, lead.x, lead.y) ? 0.26 : 0
    const mxg = xgOf(L, m, lead)
    // 앞으로 보낸 공은 받는 선수가 돌아설 여유가 있어야 값지다: 수비를 등에 업은 선수에게 찔러 준 공은 전진이 아니다
    //   그리고 끊길 것 같은 길로 보낸 공은 그만큼 전진의 값이 깎인다 (닿아야 전진이다)
    const openRun = m.run && space > LIVE.runSpace // 뛰어든다고 다 열린 게 아니다: 수비가 붙어 따라오면 막힌 길이다
    const room = (openRun || giveGo || third || lap || dead ? 1 : 0.35 + 0.65 * space) * clamp(1 - risk * (0.7), 0.25, 1)
    let v = gainW * (gain < 0 ? Math.max(gain, -0.6) * 0.5 : gain * room) + (loft ? 0.55 : 0.8) * space - (!loft && space < 0.3 && !openRun ? 0.25 : 0) + box - (riskW + LIVE.devRisk * Math.max(dev, calm) + LIVE.buildRisk * bld) * risk + (mxg > xg * LIVE.shareAt ? mxg * 2.4 : mxg * 0.8) * (0.65 + (p.vision ?? 70) / 200) // 나보다 훨씬 좋은 자리일 때만 내준다 (시야가 좋을수록 그 자리를 본다)
    // 먼 땅볼은 가는 동안 읽혀서 끊긴다(25m 넘는 땅볼은 열에 넷만 닿았다): 멀수록 꺼리고, 가까이 열린 동료를 먼저 본다. 길게 치는 팀은 덜 꺼린다
    if (LIVE.passCare && !loft && !dead) v -= LIVE.passCare * clamp((len - 16) / 12, 0, 1) * (phil === 'direct' || phil === 'counter' ? 0.3 : 0.5) - (len < 15 && space > 0.45 ? LIVE.passCare * 0.12 : 0)
    // 긴 패스: 반대편으로 넓게 벌려 주거나, 뒷공간으로 뛰는 동료에게 넘겨 준다
    if (loft && space > 0.8 && Math.abs(m.y - p.y) > 22) v += 0.35
    if (cross) v += LIVE.crossV + ((m.aerial ?? 65) - 65) / 50 + ((p.cross ?? p.pass) - 70) / 80 - (dev > 0 && boxN < 2 ? dev * 0.5 : 0) + (fin > 0 && boxN >= 2 ? fin : 0) // 박스에 받을 사람이 모자라면 일찍 올리지 않는다 · 다 들어와 있으면 올린다
    // 박스 앞으로 올라온 2선에게 내준다 (공격수만 슛하지 않게)
    { const dg = dist(lead, g); if (m.pos !== 'FW' && dg > 14 && dg < 26 && Math.abs(lead.y - H / 2) < 17 && space > 0.4 && u > 64) v += 0.6 }
    if (len > 18 && m.run && um > u + 8) v += (0.3 + (phil === 'direct' || phil === 'counter' ? 0.25 : 0)) * (0.6 + (p.vision ?? 70) / 175) // 시야가 좋을수록 침투를 본다
    if (LIVE.tacShape && brk && phil === 'counter' && um > u + 10 && !off) v += 0.3 + (m.pos === 'FW' ? 0.2 : 0) // 역습 팀: 뺏은 직후에는 앞에 있는 공격수부터 찾는다
    if (LIVE.roles && T.striker === 'target' && m.slot === 'ST' && loft && !off) v += 0.4 + ((m.aerial ?? 65) - 65) / 60 // 타깃형 스트라이커: 막히면 그의 머리를 보고 띄운다
    // 수비 라인이 높을수록 그 뒤로 넘겨 주는 공이 위협적이다 (하이 블록의 대가)
    if (loft && m.run && um > u + 10) v += clamp((105 - line - 30) / 55, 0, 0.55)
    if (T.passing != null && gain > 0) v += ((T.passing - 50) / 100) * clamp((len - 18) / 40, -0.4, 0.6) // 패스 길이 지시
    // 컷백: 골라인 근처 측면에서, 골문으로 달려드는 무리 뒤쪽에 늦게 들어온 동료에게 낮게 내준다
    if (!loft && u > 88 && Math.abs(p.y - H / 2) > 9 && um < u - 2 && um > 80 && Math.abs(lead.y - H / 2) < 12 && space > 0.3) v += 0.55
    // 공격 방향 지시
    if (T.focus === 'wings' && Math.abs(lead.y - H / 2) > 19 && um > 45) v += 0.15
    if (T.focus === 'center' && Math.abs(lead.y - H / 2) < 12 && um > 45) v += 0.15
    // 골킥: 상대가 앞에서 압박하면(또는 길게 치는 팀이면) 압박선 뒤의 공중볼 좋은 선수에게 길게
    if (dead === 'goalkick' && T.goalKick === 'short' && loft) v -= 0.6
    if (dead === 'goalkick' && loft && um > 42 && T.goalKick !== 'short' && (T.goalKick === 'long' || (TT(L, 1 - side).press ?? 50) >= 62 || phil === 'direct')) v += 0.5 + ((m.aerial ?? 65) - 65) / 60
    if (off) v -= (TT(L, 1 - side).trap ? 0.25 : 0.6) + ((p.vision ?? p.pass) - 70) / 60 // 오프사이드인 동료에게는 잘 주지 않는다 (가끔 걸린다)
    if (giveGo && !off) v += 0.6
    if (third && !off) v += 0.45 + (pressure < 3 ? 0.2 : 0) // 압박받는 선수가 뛰어드는 제3자에게 한 번에 내준다
    if (lap && !off) v += T.fullbacks === 'attack' ? 0.95 : 0.65
    if (pressure < 2.2 && gain < 0.1) v += 0.3 // 압박받으면 안전하게 뒤로
    if (dev > 0 && !loft && risk < 0.15 && space > 0.45 && len < 22) v += dev * 0.3 // 기다리는 중: 가까이 열린 동료에게 내주고 다시 받는다
    if (reach < 99 && um > u + 6 && um - teamU > reach) v -= clamp((um - teamU - reach) / 12, 0, 1) * LIVE.devStretch * LIVE.develop // 팀이 따라오지 못할 만큼 앞선 동료에게는 서둘러 주지 않는다
    if (dev > 0 && gain > 0.2 && !giveGo && !third && !lap) v -= dev * LIVE.devFwd * clamp(1.15 - space * 1.4, 0, 1)
    if (bld > 0 && !giveGo && !third && !lap) {
      if (gain > 0.25 && !openRun) v -= bld * LIVE.buildFwd * clamp(1.1 - space * 1.4, 0, 1) // 수비를 등에 업은 동료에게 서둘러 찌르지 않는다
      if (!loft && gain > 0.15 && space > 0.6 && risk < 0.2) v += bld * LIVE.buildFree // 줄 사이에 비어 있는 동료를 찾았다: 그쪽으로 나온다
      if (crowd >= 2 && Math.abs(lead.y - p.y) > 18 && space > 0.7 && risk < (loft ? 0.45 : 0.15) && gain > -0.5) v += bld * LIVE.buildSwitch // 이쪽이 막혔으면 반대편으로 돌린다
    }
    if (calm > 0 && loft && gain < 0) v -= calm * 0.4 // 전개 중: 뒤로 길게 띄워 처음부터 다시 하지 않는다
    if (!dead && gain < -0.45 && pressure > 2.8 && u > 45 && dev < 0.3) v -= 0.3 + (-gain - 0.45) * 0.8 // 압박도 없는데 상대 진영에서 10m 넘게 뒤로 돌리는 패스는 꺼린다
    if (phil === 'possession' && risk < 0.12 && len < 20) v += 0.22 // 점유: 확실한 짧은 패스를 먼저 본다
    if (!dead && !loft && risk < 0.1 && space > 0.7 && u < 68) v += /*circ*/ (u < 48 ? 0.3 : 0.18) // 확실하게 비어 있는 동료에게 돌린다 (앞이 막혔으면 뒤·옆으로 돌리며 기다린다)
    if (dead === 'kickoff') v += um < u - 3 && len < 30 ? 0.9 : -0.4 // 킥오프는 뒤에서 받는 동료에게 내주고 시작한다
    if (m.gk) v -= 0.5
    if (m.id === b.from) v -= 0.3 + (p.gave === m.id ? 0.6 : 0) // 바로 되돌려 주는 패스는 덜 고른다 (방금 그 선수에게 줬다 받은 공이면 더)
    v += (roll('p' + m.id) - 0.5) * 2 * (0.21 - (p.vision ?? 70) / 800) // 시야가 좋을수록 판단이 덜 흔들린다
    { const ri = (L.recent || []).lastIndexOf(m.id); const ago = ri < 0 ? 9 : L.recent.length - 1 - ri; if (ago < LIVE.backPen.length && !giveGo && !third) v -= LIVE.backPen[ago] * (pressure < 2.2 ? 0.4 : 1) } // 방금 준 동료에게 되돌려 주기는 아낀다 (압박받을 때는 덜)
    { const cp = { kind: 'pass', v, to: m.id, lead, loft, off, third: third && !giveGo, lap: lap && !giveGo && !third, gg: giveGo, gain: um - u, space }; if (!bp || v > bp.v) bp = cp; // 오프사이드 위치의 동료도 후보다(위에서 시야에 따라 깎았다) — 가끔 걸린다
      if (v > best.v) best = cp }
  }
  // ── 뒷공간 패스: 수비 라인 뒤 빈 곳으로 찔러 주고, 침투하는 동료와 수비가 그 공을 향해 달린다 ──
  //   수비 라인이 높을수록 뒤가 넓어 위협적이고(하이 블록의 대가), 라인이 낮으면 공간이 없어 거의 쓸 수 없다
  if (!dead && u > 28) {
    const behind = 105 - line // 수비 라인 뒤에 남은 거리
    if (behind > 20) for (const m of L.players) {
      if (m.side !== side || m.id === p.id || m.gk || !m.run) continue
      const um = uOf(side, m.x)
      if (um < u - 2 || um > line + 0.3 || um < 38) continue // 공보다 뒤이거나 이미 오프사이드면 안 준다
      const tu = Math.min(line + 9 + behind * 0.22, 96)
      const lead = { x: side === 0 ? tu : W - tu, y: clamp(m.y + (H / 2 - m.y) * 0.25, 4, H - 4) }
      const len = dist(p, lead)
      if (len < 12 || len > 48) continue
      const loft = len > 24
      let risk = 0
      for (const o of opps) { if (o.gk) continue; const l = laneDist(o, p, lead); if (l.k <= 0.04 || l.k > 0.8) continue; const reach = 0.9 + len * l.k * (loft ? 0.018 : 0.04); if (l.d < reach) risk += loft ? 0.2 : 1 - l.d / reach }
      // 그 공에 먼저 닿을 수 있는가: 침투하는 선수의 빠르기와 가장 가까운 수비의 빠르기
      const dm = dist(m, lead) / m.pace
      let dOpp = 99
      for (const o of opps) { const t = dist(o, lead) / (o.gk ? o.pace * 0.75 : o.pace); if (t < dOpp) dOpp = t }
      const race = clamp((dOpp - dm) * 0.5, -0.6, 0.6)
      if (race < -0.15) continue // 수비가 먼저 닿을 공은 차지 않는다
      const v = gainW * ((tu - u) / 20) * 0.7 - (reach < 99 && tu - teamU > reach + 8 ? clamp((tu - teamU - reach - 8) / 12, 0, 1) * LIVE.devStretch * 0.6 : 0) + clamp((behind - 22) / 40, 0, 0.7) + race - (riskW + LIVE.devRisk * Math.max(dev, calm)) * risk - LIVE.throughCost + ((p.vision ?? 70) - 70) / 60 + (phil === 'counter' || phil === 'direct' ? 0.15 : 0) + (rng.random() - 0.5) * 0.25
      { const cp = { kind: 'pass', v, to: m.id, lead, loft, off: false, through: true, gain: tu - u, space: 1 }; if (!bp || v > bp.v) bp = cp; if (v > best.v) best = cp }
    }
  }
  // ── 드리블 ──
  if (!dead && !p.gk) {
    let ahead = 99
    for (const o of opps) { const dx = (o.x - p.x) * dir; if (dx > 0 && dx < 7 && Math.abs(o.y - p.y) < 3.5) ahead = Math.min(ahead, dx) }
    const held = L.t - (p.gotAt ?? L.t)
    const v = 0.3 - wait * 0.15 + (ahead > 6 ? 0.45 : ahead > 3.5 ? 0.1 : -0.25 + (p.tech - 72) / 60) + (u > 60 ? 0.1 : 0) - (pressure < 1.5 ? 0.35 * (1 - dev) : 0) + dev * 0.3 - (held > 4 ? (held - 4) * 0.35 : 0) + (roll('d') - 0.5) * 0.25 + (LIVE.pressOut && pressure < 2.5 ? duel * 0.45 : 0) + (LIVE.wingCut && (WINGS.has(p.slot) || p.slot === 'AM') && u > 64 && dGoal > 13 && dGoal < 30 && ahead > 3.5 ? LIVE.wingCut : 0) // 윙어·공격형 미드필더: 앞이 열려 있으면 내주기 전에 골문 쪽으로 몰고 들어간다
    if (v > best.v) best = { kind: 'dribble', v, wait: Math.max(wait, dev), shield: dev > 0.2 && (pressure < 3.4 || ahead < 5) }
    // 1대1: 3.5m 안에서 앞을 막아선 수비
    let d1 = null
    let dd1 = 3.6
    for (const o of opps) { if (o.gk || o.stun > 0) continue; const dx = (o.x - p.x) * dir; const dy = Math.abs(o.y - p.y); if (dx > 0.3 && dx < dd1 && dy < 2.6) { dd1 = dx; d1 = o } }
    if (d1 && u > 38 && L.t - (p.lastTry ?? -9) > 2.5) {
      let cover = 0
      for (const o of opps) if (!o.gk && o.id !== d1.id) { const dx = (o.x - d1.x) * dir; if (dx > -1 && dx < 7 && Math.abs(o.y - d1.y) < 5) cover++ }
      const wide = Math.abs(p.y - H / 2) > 16
      const edge = (p.tech - (d1.tackle * 0.6 + (d1.posn ?? d1.tackle) * 0.4)) / 40 + (p.pace - d1.pace) * 0.3
      const tv = 0.3 + edge + (u > 62 ? 0.3 : 0) + (wide ? 0.15 : 0) - cover * 0.3 + ((T.mentality ?? 50) - 50) / 250 + (T.dribbling === 'more' ? 0.2 : T.dribbling === 'less' ? -0.3 : 0) - (dev > 0 && !devReady ? dev * 0.35 : 0) + (roll('t') - 0.5) * 0.3
      if (tv > best.v) best = { kind: 'takeon', v: tv, vs: d1.id, cover }
    }
  }
  // ── 걷어내기: 자기 박스 근처에서 압박받고 줄 곳이 없을 때 ──
  if (!dead && u < 24 && pressure < 2.5 && best.v < 0.15) best = { kind: 'clear', v: 0.2 }
  // 중거리 슛: 점수 경쟁으로는 거의 뽑히지 않아서(득점 확률이 낮다) 따로 정한다 — 실제 슛의 열에 넷은 박스 밖에서 나온다
  if (!dead && LIVE.farShot && best.kind !== 'shoot' && dGoal > 17 && dGoal < 27 && Math.abs(p.y - H / 2) < 20 && pressure > 2.5 && xg > 0.006 && !p.gk && p.pos !== 'DF') {
    const pf = LIVE.farShot * clamp(1 + ((p.shot ?? 70) - 74) / 20, 0.4, 2) * (T.longShots === 'more' ? 2 : T.longShots === 'less' ? 0.3 : 1) * (phil === 'possession' ? 0.7 : 1) * (dGoal < 22 ? 1.3 : 0.7)
    if (roll('far') < pf) best = { kind: 'shoot', v: 2, xg }
  }
  // 박스 안쪽 선(11~17m): 박스 밖은 중거리 규칙, 골문 앞은 '바로 슛'이 맡는데 그 사이가 비어 69번 들어와 1.3번 쐈다 — 쏠 틈(수비가 1.5m 넘게 떨어짐)이 있으면 슈팅 능력만큼 때린다
  if (!dead && LIVE.boxShot && best.kind !== 'shoot' && dGoal > 11 && dGoal <= 17 && Math.abs(p.y - H / 2) < 16 && pressure > 1.5 && xg > 0.01 && !p.gk) {
    const pb = LIVE.boxShot * clamp(1 + ((p.shot ?? 70) - 74) / 25, 0.5, 1.8) * clamp(pressure / 3, 0.5, 1.4) * (p.pos === 'DF' ? 0.5 : 1)
    if (roll('box') < pb) best = { kind: 'shoot', v: 2, xg }
  }
  best.bp = bp
  best.xg0 = dead ? 0 : xg // 지금 자리에서 쏘면 들어갈 확률 (문에서 '확실한 기회'를 가릴 때 쓴다)
  return best
}

function kickTo(L, p, target, speed, loft, head = false, acc = p.pass) {
  const b = L.ball
  const d = Math.max(0.5, dist(p, target))
  const pressed = nearOppDist(L, p) < 2.5 ? clamp(1 + (75 - (p.calm ?? 70)) / 70, 0.8, 1.6) : 1 // 압박받으면 안정성이 낮은 선수의 패스가 흔들린다
  const err = (1 - clamp(acc / 100, 0.4, 0.97)) * d * 0.24 * pressed * clamp(1 + ((80 - acc) / 22) * LIVE.classK, 0.5, 1.8) // 패스 정확도: 멀수록·능력이 낮을수록 빗나간다
  const tx = target.x + (L.rng.random() - 0.5) * 2 * err
  const ty = target.y + (L.rng.random() - 0.5) * 2 * err
  const dd = Math.max(0.5, Math.hypot(tx - p.x, ty - p.y))
  const T = dd / speed
  b.owner = null
  b.vx = ((tx - p.x) / dd) * speed * (loft ? 1 : 1.22) // 땅볼은 굴러가며 느려진다
  b.vy = ((ty - p.y) / dd) * speed * (loft ? 1 : 1.22)
  b.z = loft ? 0.3 : 0
  b.vz = loft ? 4.9 * T + (head ? 1.4 / T : 0) : 0 // 도착할 때 내려오게 (크로스는 머리 높이로)
  b.loft = loft
  b.soft = false
  b.from = p.id
  b.q = acc // 패스의 질: 받는 선수가 받기 쉽고, 상대가 끊기 어렵다
  b.dest = { x: tx, y: ty } // 공이 갈 곳: 동료는 공이 도착하기 전에 그 자리를 기준으로 움직인다
  b.kickT = L.t // 찬 시각: 상대는 공이 떠난 것을 보고 나서야 움직인다 (반응 시간)
  p.noTouch = 0.45
  if (!head) for (const o of L.players) {
    if (o.side === p.side || o.gk) continue
    const ox = o.x - p.x, oy = o.y - p.y
    const od = Math.hypot(ox, oy)
    if (od < 2.6 && (ox * (tx - p.x) + oy * (ty - p.y)) / (Math.max(0.1, od) * dd) < 0.75) o.noTouch = Math.max(o.noTouch, 0.35)
  }
}

function act(L, p, c) {
  const b = L.ball
  const side = p.side
  const S = L.stats[side]
  if (c.kind === 'takeon') {
    // 1대1 승부: 제치면 수비가 뒤처지고 치고 나간다. 지면 뺏기거나(가끔 반칙) 공이 흐른다
    const o = L.byId[c.vs]
    const rng = L.rng
    const dir = dirOf(side)
    p.lastTry = L.t
    if (!o) return
    const pBeat = clamp(0.44 + (p.tech - (o.tackle * 0.6 + (o.posn ?? o.tackle) * 0.4)) / 85 + (p.pace - o.pace) * 0.09 - (p.tired ?? 0) * 0.5 + (o.tired ?? 0) * 0.5, 0.15, 0.8)
    const r = rng.random()
    const sideY = (p.y - o.y > 0 ? 1 : -1) * (Math.abs(p.y - H / 2) > 28 ? -1 : 1) // 터치라인에 붙었으면 안쪽으로
    if (r < pBeat) {
      o.stun = 1.0
      p.burst = L.t + 1.3
      p.drib = { x: clamp(o.x + dir * 8, 2, W - 2), y: clamp(o.y + sideY * 3.5, 2, H - 2) }
      p.think = 0.9
      L.tackleT = 0.9
      L.stats[side].takeons = (L.stats[side].takeons || 0) + 1
      L.events.push({ t: L.t, type: 'takeon', side, p: p.id, vs: o.id, ok: true })
    } else if (r < pBeat + (1 - pBeat) * 0.62) {
      L.stats[o.side].tackles++
      b.owner = o.id; b.from = null; o.think = 0.45; p.stun = 0.8
      L.events.push({ t: L.t, type: 'takeon', side, p: p.id, vs: o.id, ok: false })
      L.events.push({ t: L.t, type: 'tackle', side: o.side, p: o.id, from: p.id, duel: true })
      turnover(L, o.side)
    } else if (r < pBeat + (1 - pBeat) * (inBox(side, p.x, p.y) ? 0.65 : 0.74)) { // 박스 안에서는 수비가 발을 함부로 뻗지 않는다
      // 다리를 걸었다
      L.stats[o.side].fouls++
      const pen = inBox(side, p.x, p.y)
      L.events.push({ t: L.t, type: 'takeon', side, p: p.id, vs: o.id, ok: false })
      L.events.push({ t: L.t, type: 'foul', side: o.side, p: o.id, on: p.id, pen })
      const spot = pen ? { x: goalX(side) - dir * 11, y: H / 2 } : { x: p.x, y: p.y }
      restart(L, pen ? 'pen' : uOf(side, spot.x) > 70 && Math.abs(spot.y - H / 2) > 16 ? 'fkx' : 'fk', side, spot)
    } else {
      // 공이 둘 사이에서 흐른다
      b.owner = null; b.to = null; b.from = p.id; b.vx = dir * 3 + (rng.random() - 0.5) * 6; b.vy = (rng.random() - 0.5) * 8; b.vz = 0; p.noTouch = 0.4
      L.events.push({ t: L.t, type: 'takeon', side, p: p.id, vs: o.id, ok: false })
    }
  } else if (c.kind === 'pass') {
    S.passes++
    if (c.off) { // 오프사이드: 공이 떠난 뒤 깃발
      S.offsides++
      L.events.push({ t: L.t, type: 'offside', side, p: c.to })
      kickTo(L, p, c.lead, c.loft ? LIVE.loftSpeed : LIVE.passSpeed, c.loft)
      b.to = c.to
      L.pendingOff = { at: L.t + 0.7, side: 1 - side, spot: { x: L.byId[c.to].x, y: L.byId[c.to].y } }
      return
    }
    const toBox = c.loft && inBox(side, c.lead.x, c.lead.y)
    let weight = c.through && !c.loft ? clamp(dist(p, c.lead) * 0.6, 9, LIVE.passSpeed) : c.loft ? LIVE.loftSpeed : LIVE.passSpeed // 뒷공간 땅볼은 그 자리에서 멈출 만큼만
    if (LIVE.passWeight && !c.loft && !c.through) weight = Math.min(weight, clamp((1.5 * dist(p, c.lead) + 2.5) / 1.22, 7.5, LIVE.passSpeed)) // 도착할 때쯤 받기 좋게 느려지는 세기
    // 터치라인 쪽으로 내주는 땅볼은 세기를 죽인다: 받는 선수가 한 발 늦어도 공이 줄 밖으로 굴러 나가지 않게
    if (LIVE.softEdge && !c.loft) {
      const edgeD = Math.min(c.lead.y, H - c.lead.y)
      const outward = (c.lead.y - p.y) * (c.lead.y > H / 2 ? 1 : -1) > 1
      // 공이 가는 방향으로 줄까지 남은 거리를 재서, 받는 선수가 놓쳐도 줄 앞에서 멈출 세기로
      if (edgeD < 16 && outward) { const dl = dist(p, c.lead); const toLine = dl * (1 + edgeD / Math.max(0.5, Math.abs(c.lead.y - p.y))); weight = Math.min(weight, clamp(0.6 * (toLine - 1.5), 7.5, LIVE.passSpeed)) }
    }
    kickTo(L, p, c.lead, weight, c.loft, toBox, toBox ? p.cross ?? p.pass : p.pass + (c.loft && TT(L, side).phil === 'direct' ? 7 : 0)) // 박스 안으로 띄운 공은 머리 높이 (크로스 능력). 길게 치는 팀은 긴 패스가 손에 익다
    // 압박 신호: 자기 진영 쪽으로 길게 돌린 백패스 — 상대가 압박을 걸 줄 아는 팀이면 뛰어나온다
    if (uOf(side, c.lead.x) - uOf(side, p.x) < -8 && uOf(side, p.x) < 72 && (TT(L, 1 - side).press ?? 50) >= 45) L.trig = { side: 1 - side, until: L.t + 2.6, why: 'back' }
    b.to = c.to
    b.soft = !!c.loft // 띄운 패스는 떨어진 뒤 멀리 구르지 않는다 (걷어낸 공·슛은 구른다)
    p.gave = c.to
    const ret = L.byId[c.to]?.oneTwo && L.byId[c.to].oneTwo.with === p.id && L.t < L.byId[c.to].oneTwo.until // 되돌려 주는 패스
    if (ret) { L.byId[c.to].oneTwo = null; L.stats[side].oneTwos = (L.stats[side].oneTwos || 0) + 1; L.events.push({ t: L.t, type: 'onetwo', side, p: c.to, with: p.id }) }
    else if (c.third) { L.stats[side].thirds = (L.stats[side].thirds || 0) + 1; L.events.push({ t: L.t, type: 'thirdman', side, p: c.to, via: p.id }) }
    else if (c.lap) { L.stats[side].laps = (L.stats[side].laps || 0) + 1; L.events.push({ t: L.t, type: 'overlap', side, p: c.to }) }
    // 주고 뛴다: 짧은 패스를 준 뒤 앞에 수비가 있으면, 그 뒤 공간으로 뛰어들어 되받으려 한다 (시야·템포·공격 가담에 따라)
    const len0 = dist(p, c.lead)
    if (!ret && !c.loft && !c.through && len0 < 16 && uOf(side, p.x) > 42 && !p.gk && L.rng.random() < clamp(0.22 + ((p.vision ?? 70) - 70) / 120 + ((TT(L, side).tempo ?? 50) - 50) / 300 + ((TT(L, side).mentality ?? 50) - 50) / 300, 0.05, 0.55)) {
      p.run = true; p.runT = 2.4; p.early = false
      p.oneTwo = { with: c.to, until: L.t + 3 }
    }
    L.recent = [...(L.recent || []), p.id].slice(-4)
    L.events.push({ t: L.t, type: 'pass', side, from: p.id, to: c.to, loft: c.loft, through: !!c.through })
  } else if (c.kind === 'clear') {
    const dir = dirOf(side)
    const far = c.short ? 15 + L.rng.random() * 11 : 42
    kickTo(L, p, { x: clamp(p.x + dir * far, 3, W - 3), y: clamp(c.short ? p.y + (H / 2 - p.y) * 0.3 + (L.rng.random() - 0.5) * 14 : p.y + (p.y > H / 2 ? 10 : -10) * (LIVE.throwOut && Math.min(p.y, H - p.y) < 16 ? 2.2 : 1), LIVE.throwOut ? -4 : 3, H - (LIVE.throwOut ? -4 : 3)) }, c.short ? 14 : LIVE.loftSpeed, true)
    b.to = null
    L.events.push({ t: L.t, type: 'clear', side, from: p.id })
  } else if (c.kind === 'shoot') {
    const rng = L.rng
    const g = { x: goalX(side), y: H / 2 }
    const feeder = p.recvFrom && L.byId[p.recvFrom] && L.byId[p.recvFrom].side === side ? L.byId[p.recvFrom] : null
    const xg = clamp(c.xg * (feeder && !c.fk ? clamp(1 + ((feeder.vision ?? 70) - 72) / 110, 0.85, 1.3) : 1), 0, 0.8) // 찬스 창출이 좋은 선수가 만들어 준 슛은 더 좋은 기회다
    S.shots++
    S.xg += xg
    const d = dist(p, g)
    // 막힘 → 유효 → 골. 유효 슛 비율은 거리·결정력에 따라
    let blockers = 0
    for (const o of L.players) if (o.side !== side && !o.gk) { const l = laneDist(o, p, g); if (l.d < 1.6 && l.k > 0.04 && l.k < 0.7) blockers++ }
    const pBlock = c.head || c.pen ? 0 : clamp((d > 11 ? LIVE.blockBase : LIVE.blockBase * 0.4) + blockers * 0.2, 0, 0.6) // 박스 밖·앞에서 때린 슛은 수비가 몸으로 막는 일이 잦다
    const pOn = clamp(0.5 - d / 90 + ((p.shot ?? p.finish) - 72) / 140, 0.2, 0.7)
    const r1 = rng.random()
    let res
    if (r1 < pBlock) res = 'block'
    else if (rng.random() < pOn) { S.on++; res = rng.random() < clamp(xg / pOn / (1 - pBlock), 0.03, 0.9) ? 'goal' : 'save' }
    else res = 'miss'
    const j = rng.random() - 0.5
    const end = res === 'goal' ? { x: g.x + dirOf(side) * 1.2, y: g.y + j * 6 } : res === 'save' ? { x: g.x - dirOf(side) * 1.0, y: g.y + j * 5 } : res === 'miss' ? { x: g.x + dirOf(side) * 3, y: g.y + (j > 0 ? 1 : -1) * (4.5 + Math.abs(j) * 10) } : null
    if (res === 'save' && LIVE.saveAtGk) {
      // 선방으로 정해진 슛은 골키퍼가 서 있는 곳에서 막힌다 — 골키퍼를 지나 골라인까지 굴러간 뒤에 '선방'이 되지 않게 (골키퍼가 슛 길 위에 있을 때만)
      const gk = L.players.find((o) => o.side !== side && o.gk)
      if (gk && (gk.x - p.x) * dirOf(side) > 1) { end.x = gk.x - dirOf(side) * 0.4; end.y = gk.y + j * 1.6 } // 골키퍼가 슛하는 선수보다 골문 쪽에 있을 때
    }
    // 막힌 슛: 슛 길에 가장 가까이 선 수비가 몸으로 막는다 — 공은 그 선수에게 가서 맞는다
    let blocker = null
    if (res === 'block' && LIVE.deflectAt) {
      let bd = 1e9
      for (const o of L.players) if (o.side !== side && !o.gk) { const l = laneDist(o, p, g); const far = dist(o, p); if (l.k < 0.03 || far > 26) continue; const c = l.d * 2 + far * 0.25; if (c < bd) { bd = c; blocker = o } }
    }
    const target = blocker ? { x: blocker.x, y: blocker.y } : end || { x: lerp(p.x, g.x, 0.35), y: lerp(p.y, g.y, 0.35) }
    const dd = Math.max(0.5, dist(p, target))
    b.owner = null; b.to = null; b.from = p.id
    b.vx = ((target.x - p.x) / dd) * LIVE.shotSpeed; b.vy = ((target.y - p.y) / dd) * LIVE.shotSpeed
    b.z = 0.2; b.vz = res === 'miss' ? 5 + Math.abs(j) * 5 : 2.2; b.loft = true
    p.noTouch = 0.6
    const assist = p.recvFrom && L.byId[p.recvFrom] && L.byId[p.recvFrom].side === side ? p.recvFrom : null
    const sp = L.setPlay && L.t < L.setPlay.until && L.setPlay.side === side ? 'corner' : c.fk ? 'fk' : null
    L.shot = { side, p: p.id, res, at: L.t + dd / LIVE.shotSpeed, end: target, xg, d, assist, head: !!c.head, sp, blocker: blocker ? blocker.id : null }
    L.events.push({ t: L.t, type: 'shot', side, p: p.id, res, xg, d, assist, head: !!c.head, sp })
  }
}

/** 한 걸음(dt초) 진행 */
export function stepLive(L, dt = LIVE.dt) {
  const b = L.ball
  const rng = L.rng
  L.t += dt
  const A = anchors(L)
  const owner = b.owner ? L.byId[b.owner] : null
  if (owner) { L.poss = owner.side; if (!L.dead) L.stats[owner.side].possT += dt }
  if (LIVE.develop && owner && !L.dead) {
    const uw = uOf(owner.side, owner.x)
    if (L.dev && (L.dev.side !== owner.side || uw < 50)) L.dev = null
    if (!L.dev && uw > 62) L.dev = { side: owner.side, at: L.t }
  }
  if (!L.dead) L.clock += dt

  // ── 목표 자리 ──
  for (const p of L.players) { const a = A[p.id]; p.tx = a ? a.x : p.x; p.ty = a ? a.y : p.y; p.sprint = false; if (p.stun > 0) p.stun -= dt; if (p.noTouch > 0) p.noTouch -= dt }
  const TS = LIVE.team ? updateTeam(L, { attack: LIVE.teamBox || LIVE.teamWide ? { box: LIVE.teamBox, wide: LIVE.teamWide } : null, cover: LIVE.teamCover }) : null
  if (TS && !L.dead) {
    // 앞뒤 간격: 내려앉는 팀일수록 앞선이 수비 줄 쪽으로 내려와 촘촘하게 선다 (공 없는 팀만)
    const ds = 1 - L.poss
    const kc = 1 - Math.max(0, TS.plan[ds].compact - 0.5) * LIVE.teamCompact
    if (kc < 0.999) {
      const mates = L.players.filter((p) => p.side === ds && !p.gk)
      const back = Math.min(...mates.map((p) => uOf(ds, p.tx)))
      for (const p of mates) { const nu = back + (uOf(ds, p.tx) - back) * kc; p.tx = ds === 0 ? nu : W - nu }
    }
  }

  if (L.dead) {
    // 멈춘 공: 차는 선수가 공으로 가고, 나머지는 자리를 잡는다. 준비되면 찬다
    const d = L.dead
    d.wait += dt
    const tk = d.taker ? L.byId[d.taker] : null
    b.x = d.spot.x; b.y = d.spot.y; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = null
    if (tk) {
      const dir = dirOf(tk.side)
      tk.tx = d.type === 'throw' ? d.spot.x : d.spot.x - dir * 0.7; tk.ty = d.spot.y; tk.sprint = true
      if (d.type === 'kickoff') {
        // 킥오프: 양 팀 모두 자기 진영 안에 선다 (차는 선수도 중앙선을 넘지 않는다). 동료 한 명이 바로 옆에서 받는다
        //   중앙선을 넘는 자리를 선 위로 잘라 붙이지 않는다 — 팀 전체의 앞뒤 간격을 같은 비율로 줄여 자기 진영 안에 넣는다 (줄 간격·좌우 순서 유지)
        for (const sd of [0, 1]) {
          const team = L.players.filter((p) => p.side === sd && !p.gk)
          const us = team.map((p) => uOf(sd, p.tx))
          const lo = Math.min(...us), hi = Math.max(...us)
          const top = sd === tk.side ? 51.6 : 47 // 받는 팀 앞줄은 센터서클에 걸리지 않게 조금 뒤
          if (hi > top) for (const p of team) { const nu = lo + ((uOf(sd, p.tx) - lo) / Math.max(1, hi - lo)) * (top - lo); p.tx = sd === 0 ? nu : W - nu }
        }
        tk.tx = d.spot.x - dir * 0.6; tk.ty = d.spot.y
        // 차는 선수는 한 명. 뒤에서 받는 선수는 공격수가 아닌 가장 가까운 선수(보통 중앙 미드필더)가 11m 뒤에서
        const mates = field(L, tk.side).filter((p) => p.id !== tk.id)
        const mate = (mates.filter((p) => p.pos !== 'FW').length ? mates.filter((p) => p.pos !== 'FW') : mates).sort((p, q) => dist({ x: p.tx, y: p.ty }, d.spot) - dist({ x: q.tx, y: q.ty }, d.spot))[0]
        if (mate) { mate.tx = d.spot.x - dir * 11; mate.ty = d.spot.y + (mate.ty >= d.spot.y ? 2 : -2) }
        // 받는 팀은 센터서클 밖: 원 안에 걸린 선수는 원 둘레로 (자기 골문 쪽으로) 물러선다
        for (const o of L.players) if (o.side !== tk.side) { const dd = dist({ x: o.tx, y: o.ty }, d.spot); if (dd < 9.8) { const dy = o.ty - d.spot.y; o.tx = d.spot.x + dir * Math.sqrt(Math.max(0, 9.8 * 9.8 - dy * dy)) } }
      }
      if (d.type === 'throw') {
        // 스로인: 가까운 동료 둘이 받으러 온다 (한 명은 터치라인을 따라 앞, 한 명은 안쪽 뒤)
        const inY = d.spot.y < H / 2 ? 1 : -1
        const near2 = field(L, tk.side).filter((p) => p.id !== tk.id).sort((p, q) => dist(p, d.spot) - dist(q, d.spot)).slice(0, 2)
        if (near2[0]) { near2[0].tx = clamp(d.spot.x + dir * 7, 2, W - 2); near2[0].ty = d.spot.y + inY * 4 }
        if (near2[1]) { near2[1].tx = clamp(d.spot.x - dir * 4, 2, W - 2); near2[1].ty = d.spot.y + inY * 9 }
      }
      if (LIVE.setPlayShape && d.type === 'pen') {
        // 페널티킥: 박스 안에는 차는 선수와 골키퍼뿐. 나머지는 박스와 아크 밖에서 기다린다
        const gxp = goalX(tk.side)
        for (const o of L.players) {
          if (o.id === tk.id) continue
          if (o.gk && o.side !== tk.side) { o.tx = gxp - dir * 0.4; o.ty = H / 2; continue }
          if (o.gk) continue
          if (Math.abs(o.tx - gxp) < BOX_X + 1.5 && Math.abs(o.ty - H / 2) < BOX_HALF + 1) o.tx = gxp - dir * (BOX_X + 1.5 + (hashId(o.id) % 30) / 10)
          const dd = Math.hypot(o.tx - d.spot.x, o.ty - d.spot.y)
          if (dd < 9.6) { const dy = clamp(o.ty - d.spot.y, -9.5, 9.5); o.tx = d.spot.x - dir * (Math.sqrt(9.6 * 9.6 - dy * dy) + 0.3) } // 아크 밖
        }
      }
      if (LIVE.setPlayShape && d.type === 'fkx') {
        // 프리킥 크로스: 공중볼 좋은 다섯이 박스 앞 수비 줄에 맞춰 서고(오프사이드가 되지 않게), 둘은 박스 앞에서 흐르는 공을, 나머지는 뒤에 남는다. 수비는 줄을 맞추고 한 명씩 맡는다
        const gxf = goalX(tk.side)
        const spotD = Math.abs(d.spot.x - gxf)
        const lineD = clamp(spotD * 0.55, 9, 17) // 골라인에서 수비 줄까지
        const att = L.players.filter((o) => o.side === tk.side && !o.gk && o.id !== tk.id).sort((a, c) => (c.aerial ?? 60) - (a.aerial ?? 60) || (a.id < c.id ? -1 : 1))
        const far = d.spot.y > H / 2 ? -1 : 1 // 공 반대쪽
        const ys = [far * 2, -far * 3.5, far * 7, -far * 8.5, far * 11.5]
        att.forEach((o, i) => {
          if (i < 5) { o.tx = gxf - dir * (lineD + 1.2); o.ty = H / 2 + ys[i] }
          else if (i < 7) { o.tx = gxf - dir * (lineD + 8); o.ty = H / 2 + (i === 5 ? -6 : 7) }
          else { o.tx = gxf - dir * Math.max(lineD + 28, 42); o.ty = H / 2 + (i - 8) * 12 }
        })
        const def = L.players.filter((o) => o.side !== tk.side && !o.gk).sort((a, c) => (c.aerial ?? 60) - (a.aerial ?? 60) || (a.id < c.id ? -1 : 1))
        def.forEach((o, i) => {
          if (i < 5) { o.tx = gxf - dir * lineD; o.ty = H / 2 + ys[i] + (ys[i] > 0 ? -0.8 : 0.8) }
          else if (i === 5) { o.tx = gxf - dir * lineD; o.ty = H / 2 - far * 13 } // 공 쪽 끝
          else if (i < 8) { o.tx = gxf - dir * (lineD + 6); o.ty = H / 2 + (i === 6 ? -5 : 6) }
          else { o.tx = gxf - dir * (lineD + 16 + (i - 8) * 6); o.ty = H / 2 + (i === 8 ? -far * 12 : 0) }
        })
      }
      // 상대는 프리킥·코너킥에서 9m 떨어진다
      for (const o of L.players) if (o.side !== tk.side && dist({ x: o.tx, y: o.ty }, d.spot) < 9.15 && d.type !== 'goalkick') { const dd = Math.max(0.1, dist({ x: o.tx, y: o.ty }, d.spot)); o.tx = d.spot.x + ((o.tx - d.spot.x) / dd) * 9.3; o.ty = d.spot.y + ((o.ty - d.spot.y) / dd) * 9.3 }
      if (d.type === 'goalkick') {
        const ks = tk.side
        const os = 1 - ks
        const xOf = (u) => (ks === 0 ? u : W - u)
        const press = TT(L, os).press ?? 50
        const frontU = press >= 65 ? 19 : press >= 40 ? 25 : 33 // 몰아붙이는 팀은 박스 바로 앞, 기다리는 팀은 물러서서
        // 골킥 수비는 전형과 상관없이 같은 원리로 선다: 맨 앞줄은 상대 수비수들 앞에 폭을 맞춰 벌려 서서 나가는 길을 하나씩 막고,
        // 그 뒤는 한 줄 물러서서 받친다. (공격수가 다섯이어도 한곳에 몰려 서지 않는다)
        const adv = L.players.filter((p) => p.side === os && !p.gk).sort((p, q) => uOf(ks, p.tx) - uOf(ks, q.tx))
        const fw = adv.filter((p) => p.pos === 'FW').slice(0, 5)
        const row = (fw.length ? fw : adv.slice(0, 1)).sort((p, q) => p.ty - q.ty) // 맨 앞줄 = 공격수 전원 (없으면 가장 앞선 한 명)
        const n = row.length
        const allBacks = L.players.filter((p) => p.side === ks && !p.gk && p.pos === 'DF')
        // 앞줄이 둘이면 센터백 둘을, 셋 이상이면 풀백까지 폭 전체를 나눠 맡는다
        const backs = (n <= 2 ? [...allBacks].sort((p, q) => Math.abs(p.ty - H / 2) - Math.abs(q.ty - H / 2)).slice(0, 2) : allBacks).sort((p, q) => p.ty - q.ty)
        row.forEach((f, i) => {
          let ty = H / 2, bu = frontU
          if (n > 1 && backs.length >= 2) {
            const t = (i / (n - 1)) * (backs.length - 1)
            const a = backs[Math.floor(t)], c = backs[Math.min(backs.length - 1, Math.floor(t) + 1)]
            const k = t - Math.floor(t)
            ty = H / 2 + (lerp(a.ty, c.ty, k) - H / 2) * 0.82 // 상대 수비수보다 반 발 안쪽: 가운데로 들어오는 길을 가린다
            bu = lerp(uOf(ks, a.tx), uOf(ks, c.tx), k) + 3.5
          } else if (n > 1) ty = H / 2 + (i - (n - 1) / 2) * 13
          f.tx = xOf(Math.max(frontU, bu)); f.ty = clamp(ty, 4, H - 4)
        })
        const rowIds = new Set(row.map((p) => p.id))
        const rowU = Math.max(...row.map((p) => uOf(ks, p.tx)))
        for (const o of adv) if (!rowIds.has(o.id) && uOf(ks, o.tx) < rowU + 9) o.tx = xOf(rowU + 9 + (uOf(ks, o.tx) - uOf(ks, adv[0].tx)) * 0.4) // 둘째 줄은 앞줄 뒤에서 받친다
        // 상대는 공이 살아날 때까지 박스 밖에 있는다
        for (const o of L.players) if (o.side === os && uOf(ks, o.tx) < 18.5 && Math.abs(o.ty - H / 2) < 21) o.tx = xOf(18.5)
      }
      if (LIVE.spread && (d.type === 'fk' || d.type === 'throw' || d.type === 'goalkick')) {
        // 같은 팀 둘이 한자리에 붙어 서지 않는다: 목표 자리가 5m 안에 겹치면 서로 밀어 벌린다
        for (let pass = 0; pass < 2; pass++) for (let i = 0; i < L.players.length; i++) for (let j = i + 1; j < L.players.length; j++) {
          const p = L.players[i], q = L.players[j]
          if (p.side !== q.side || p.gk || q.gk || p.id === tk.id || q.id === tk.id) continue
          let dx = q.tx - p.tx, dy = q.ty - p.ty; const dd = Math.hypot(dx, dy)
          if (dd >= 5) continue
          if (dd < 0.3) { dx = 0; dy = 1 } else { dx /= dd; dy /= dd }
          const push = (5 - dd) / 2
          p.tx = clamp(p.tx - dx * push, 2, W - 2); p.ty = clamp(p.ty - dy * push, 3, H - 3)
          q.tx = clamp(q.tx + dx * push, 2, W - 2); q.ty = clamp(q.ty + dy * push, 3, H - 3)
        }
      }
      if (!d.snapped) {
        // 장면 전환: 모두 준비된 자리에 선 모습으로 바로 넘어간다 (자리 잡으러 뛰어가는 과정은 보여 주지 않는다)
        d.snapped = true
        for (const p of L.players) { p.x = clamp(p.tx, 0.5, W - 0.5); p.y = clamp(p.ty, 0.5, H - 0.5); p.vx = 0; p.vy = 0; p.stun = 0; p.run = false }
      }
      let settled = 0
      for (const p of L.players) if (Math.hypot(p.x - p.tx, p.y - p.ty) < 4) settled++
      for (const p of L.players) if (Math.hypot(p.x - p.tx, p.y - p.ty) > 6) p.sprint = true
      const ready = d.wait > ({ kickoff: 1.3, corner: 1.6, fk: 1.1, fkx: 1.5, goalkick: 1.2, throw: 0.9 }[d.type] ?? 1.1) && d.type !== 'pen' // 잠깐 멈춘 뒤 찬다
      if (ready) {
        L.dead = null
        b.owner = tk.id
        if ((d.type === 'corner' || d.type === 'fkx') && L.tactics?.[tk.side]?.corner !== 'short') {
          // 박스 안으로 올린다: 공중볼이 좋은 동료일수록 자주 노린다 (니어·파 포스트 루틴이면 그쪽으로)
          const dirA = dirOf(tk.side)
          const gxA = goalX(tk.side)
          const routine = d.type === 'corner' ? L.tactics?.[tk.side]?.corner : null
          const cands = L.players.filter((p) => p.side === tk.side && !p.gk && p.id !== tk.id && Math.abs(p.x - gxA) < (LIVE.setPlayShape && d.type === 'fkx' ? 19.5 : 15) && Math.abs(p.y - H / 2) < 15)
          let target = null
          if (cands.length) {
            const ws = cands.map((p) => Math.max(2, (p.aerial ?? 65) - 52) ** 2)
            let r = rng.random() * ws.reduce((a, c) => a + c, 0)
            for (let i = 0; i < cands.length; i++) { r -= ws[i]; if (r <= 0) { target = cands[i]; break } }
          } else rng.random()
          const nearSide = Math.sign(d.spot.y - H / 2) || 1
          const ty = routine === 'near' ? H / 2 + nearSide * 3.5 : routine === 'far' ? H / 2 - nearSide * 4 : target ? clamp(target.y, H / 2 - 7, H / 2 + 7) : H / 2 + (rng.random() - 0.5) * 9
          const tgt = { x: gxA - dirA * (target ? clamp(Math.abs(target.x - gxA) - 1.5, 5, 11) : 6 + rng.random() * 5), y: ty }
          L.stats[tk.side].passes++
          kickTo(L, tk, tgt, LIVE.loftSpeed, true, true, tk.cross ?? tk.pass)
          b.to = target ? target.id : null
          L.setPlay = { until: L.t + 6, side: tk.side } // 이 공에서 나온 슛은 세트피스 득점
          L.events.push({ t: L.t, type: 'cross', side: tk.side, from: tk.id })
        } else if (d.type === 'fk' && dist(d.spot, { x: goalX(tk.side), y: H / 2 }) < 29 && Math.abs(d.spot.y - H / 2) < 15 && rng.random() < clamp((dist(d.spot, { x: goalX(tk.side), y: H / 2 }) <= 23 ? 0.6 : 0.3) + (tk.finish - 75) / 50, 0.05, 0.9)) {
          const dg = dist(d.spot, { x: goalX(tk.side), y: H / 2 })
          act(L, tk, { kind: 'shoot', fk: true, xg: clamp(0.075 - (dg - 20) * 0.004 + (tk.finish - 75) / 700, 0.02, 0.11) })
        } else {
          L.dead = { ...d, kicking: true } // decide가 '멈춘 공'으로 본다
          const c = decide(L, tk)
          L.dead = null
          if (c.kind === 'pass') act(L, tk, c)
          else { const m = nearest(L, tk.side, tk, tk.id); if (m) act(L, tk, { kind: 'pass', to: m.id, lead: { x: m.x, y: m.y }, loft: dist(tk, m) > 27 }) }
        }
      }
    }
  } else if (owner) {
    // ── 공을 가진 선수 ──
    const dir = dirOf(owner.side)
    owner.think -= dt
    const pressure = nearOppDist(L, owner)
    if (owner.think <= 0) {
      let c = decide(L, owner)
      if (!LIVE.gates || owner.gk) {
        owner.think = LIVE.hold * lerp(LIVE.thinkMin, LIVE.thinkMax, rng.random()) * (pressure < 2.5 ? 0.7 : 1) * (owner.gk ? 1.8 : 1) * (1.25 - (TT(L, owner.side).tempo ?? 50) / 200) // 템포가 빠르면 공을 오래 끌지 않는다
        if (LIVE.pressOut && pressure < 2.5 && !owner.gk) owner.think = Math.min(owner.think, 0.4 + 0.8 * clamp((((owner.calm ?? 70) + owner.tech) / 2 - 30) / 69, 0, 1)) // 수비가 붙으면 오래 끌 수 없다 — 침착한 선수일수록 조금 더 버틴다
      } else {
        // ── 순서대로 여는 문 (open-football midfielders/states/running) ──
        owner.think = LIVE.gateEvery
        const T1 = TT(L, owner.side)
        const held = L.t - (owner.gotAt ?? L.t)
        // 압박 세기: 11m 안의 상대마다 (1 − 거리/11)², 나에게 다가오는 중이면 최대 1.6배, 합은 1까지
        let pr = 0
        for (const o of L.players) { if (o.side === owner.side || o.gk) continue; const d = dist(o, owner); if (d >= LIVE.gateReach) continue; let w = (1 - d / LIVE.gateReach) ** 2; const sp = Math.hypot(o.vx ?? 0, o.vy ?? 0); if (sp > 0.2 && d > 0.01) w *= 1 + 0.6 * Math.max(0, ((o.vx * (owner.x - o.x) + o.vy * (owner.y - o.y)) / (sp * d))); pr += w }
        pr = Math.min(1, pr)
        // 앞이 열린 정도: 달릴 길(반폭 1.6m, 1m마다 0.22m씩 넓어짐) 위의 가장 가까운 상대까지의 거리 / 18m
        let near = 26
        for (const o of L.players) { if (o.side === owner.side || o.gk) continue; const dx = (o.x - owner.x) * dir; if (dx > 0 && dx < near && Math.abs(o.y - owner.y) < 1.6 + 0.22 * dx) near = dx }
        const open = clamp(near / 18, 0, 1)
        const n01 = (v, lo = 40, hi = 95) => clamp(((v ?? 70) - lo) / (hi - lo), 0, 1)
        const comp = n01(owner.calm), resist = n01(((owner.calm ?? 70) + owner.tech) / 2), vis = n01(owner.vision), pas = n01(owner.pass)
        if (pressure < 2.5) owner.prAt ??= L.t; else owner.prAt = null
        const phil1 = L.tactics?.[owner.side]?.phil || 'balanced'
        const forced = (owner.prAt != null && L.t - owner.prAt > 0.4 + 0.8 * comp) || (held > (phil1 === 'possession' ? 15 : 9) && open < 0.9) // 억지로 놓는 시계 (앞이 뚫려 달리는 중에는 세지 않는다)
        const bp = c.bp
        const fwd0 = uOf(owner.side, owner.x) > 50 // 상대 진영에서 앞이 뚫려 있으면 오래 잡았다는 이유로 내주지 않는다
        let go = null
        const rl = (k) => (hashId(Math.round((owner.gotAt ?? 0) * 10) + owner.id + k) % 1000) / 1000 // 한 소유권에 한 번 뽑는 기준선
        if (c.kind === 'shoot' || c.kind === 'clear') go = c // 슛·걷어내기는 먼저 걸린다
        else if (LIVE.sureShot && (c.xg0 ?? 0) >= LIVE.sureShot && !(bp && (bp.gain ?? 0) > 2 && inBox(owner.side, bp.lead.x, bp.lead.y) && (bp.space ?? 0) > 0.6)) go = { kind: 'shoot', v: 2, xg: c.xg0 } // 확실한 기회는 돌리지 않고 쏜다 (더 좋은 자리에 완전히 빈 동료가 있을 때만 내준다)
        else if (c.kind === 'takeon' && held > 0.15 && c.v >= LIVE.gateTake + 0.34 * rl('to')) go = c // 1대1: 기준선을 넘을 때만
        else if (c.kind === 'pass' && (c.through || c.third || c.lap || c.gg)) go = c // 침투 패스·제3자·돌아 뛰는 동료·원투
        else if (forced) go = bp || c
        else if (held > 0.15 && bp) {
          const outlet = clamp(Math.max(0, bp.gain) / 30, 0, 1) * (0.4 + 0.6 * (bp.space ?? 0.5)) + (bp.gain <= 0 ? 0.12 * (bp.space ?? 0.5) : 0) // 더 좋은 자리의 동료: 얼마나 앞이고 얼마나 비었나
          const urge = 1.25 * clamp(pr - 0.55 * resist, 0, 1) + outlet * (0.35 + 0.65 * vis) + 0.55 * Math.min(held / 4.5, 1.4) * (open >= 0.9 && fwd0 ? 0.3 : 1) + 0.3 * pas - 0.85 * open
          const patience = clamp(({ possession: 0.8, balanced: 0.5, direct: 0.25, counter: 0.2 }[phil1] ?? 0.5) - ((T1.tempo ?? 50) - 50) / 150, 0, 1)
          const bar = LIVE.gateBar + 0.34 * rl('rel') + 0.22 * patience
          if (urge >= bar) go = bp
        }
        const fwd = uOf(owner.side, owner.x) > 50 || (!!L.brk && L.brk.side === owner.side && L.t < L.brk.until)
        let hunted = false // 뒤에서 쫓아오는 수비가 5m 안에 있다
        if (LIVE.chase) for (const o of L.players) if (o.side !== owner.side && !o.gk && (o.x - owner.x) * dir < -0.5 && dist(o, owner) < 5) { hunted = true; break }
        owner.run1 = (open >= LIVE.gateRun && pressure > 3 && fwd) || (hunted && open > 0.45) // 쫓기는데 앞이 비었으면 전력으로 달아난다 — 누가 이기는지는 속도가 정한다
        owner.openK = clamp((open - 0.3) / 0.6, 0, 1) * (fwd ? 1 : 0.35) // 공 모는 속도는 앞이 열린 만큼 이어서 변한다 — 문턱에서 갑자기 느려지지 않는다 // 앞이 뚫렸으면 내달린다
        if (LIVE.gateLog) { const k = !go ? 'carry' : go.kind !== 'pass' ? go.kind : go.through ? 'through' : go.third || go.lap || go.gg ? 'combo' : forced ? 'forced' : 'urge'; (L.gateN ||= {})[k] = (L.gateN[k] || 0) + 1 }
        c = go || (c.kind === 'dribble' ? c : { kind: 'dribble', v: 0, wait: 0, shield: false })
      }
      if (c.kind === 'dribble') {
        // 골문 쪽으로, 앞이 막혔으면 빈 쪽으로 비켜서 몰고 간다
        const g = { x: goalX(owner.side), y: H / 2 }
        let ay = 0
        for (const o of L.players) if (o.side !== owner.side) { const dx = (o.x - owner.x) * dir; if (dx > 0 && dx < 8 && Math.abs(o.y - owner.y) < 5) ay += (owner.y - o.y > 0 ? 1 : -1) * (8 - dx) }
        const gy = uOf(owner.side, owner.x) > 70 ? (g.y - owner.y) * 0.6 : 0
        owner.drib = { x: clamp(owner.x + dir * 9, 2, W - 2), y: clamp(owner.y + clamp(ay, -6, 6) + gy, 2, H - 2) }
        // 바깥으로 돌아 뛰는 동료가 있으면 속도를 늦추고 안쪽으로 몰아 바깥 길을 열어 준다 (그래야 동료가 앞질러 나간다)
        const lapper = L.players.find((m) => m.side === owner.side && m.lap && m.lap.for === owner.id && L.t < m.lap.until && dist(m, owner) < 16)
        // 기다리는 중: 내달리지 않고 공을 지키며 천천히 나아간다 (동료가 올라올 시간)
        if (c.wait > 0) { owner.drib = { x: clamp(owner.x + dir * 3.5, 2, W - 2), y: owner.drib.y }; owner.hold = L.t + 0.9 }
        if (c.shield) {
          // 등지고 지킨다: 가장 가까운 수비 반대쪽으로 한두 발 물러서며 몸으로 공을 가린다 (동료가 올라올 시간을 번다)
          const o = nearest(L, 1 - owner.side, owner)
          const dd = o ? Math.max(0.5, dist(o, owner)) : 1
          owner.drib = { x: clamp(owner.x + (o ? ((owner.x - o.x) / dd) * 1.5 : 0) - dir * 1.2, 2, W - 2), y: clamp(owner.y + (o ? ((owner.y - o.y) / dd) * 1.5 : 0), 3, H - 3) }
          owner.hold = L.t + 1.2; owner.shield = L.t + 1.3
        }
        if (lapper) { owner.drib = { x: clamp(owner.x + dir * 3, 2, W - 2), y: clamp(owner.y + Math.sign(owner.y - lapper.y || H / 2 - owner.y) * 4, 2, H - 2) }; owner.hold = L.t + 0.3 }
      } else if (c.kind === 'takeon') act(L, owner, c)
      else { owner.drib = null; act(L, owner, c) }
    }
    if (b.owner === owner.id) {
      if (LIVE.firstMove && owner.drib && (owner.hold ?? 0) > L.t && dist(owner, owner.drib) < 1.2) owner.drib = { x: clamp(owner.drib.x + dir * 4, 2, W - 2), y: owner.drib.y } // 몰던 자리에 닿았으면 서지 않고 조금 더 나아간다
      if (owner.drib) { owner.tx = owner.drib.x; owner.ty = owner.drib.y; owner.sprint = (LIVE.gates && !owner.gk ? owner.run1 || (owner.burst ?? 0) > L.t : pressure > 3 || (owner.burst ?? 0) > L.t) && !((owner.hold ?? 0) > L.t) }
      else { owner.tx = owner.x + dir * 1.5; owner.ty = owner.y }
      // 압박: 가까운 수비가 붙고, 붙으면 태클을 시도한다
      const gside = (o) => dist(o, owner) + ((o.x - owner.x) * dir < -1.5 ? (LIVE.lastMan && uOf(owner.side, owner.x) > 74 ? 16 : 6) : 0) // 공보다 뒤에서 쫓는 선수는 막지 못한다 — 골문 앞에서는 골문 쪽에 있는 수비가 나간다
      const dfn = field(L, 1 - owner.side).filter((o) => o.stun <= 0).sort((p, q) => gside(p) - gside(q))
      if (LIVE.onePress && TS) { const k = dfn.findIndex((o) => TS.duty[o.id]?.k === 'press'); if (k > 0 && dist(dfn[k], owner) < dist(dfn[0], owner) + 6) { const pr = dfn[k]; dfn.splice(k, 1); dfn.unshift(pr) } }
      const T2 = TT(L, 1 - owner.side)
      const press = T2.press ?? 50
      const uo = uOf(owner.side, owner.x)
      // 측면으로 공이 오면 그쪽 풀백이 나가서 막는다 (가까이 있던 동료는 커버로 돈다). 풀백이 이미 제쳐졌으면 가까운 선수가 맡는다
      if (uo > 48 && Math.abs(owner.y - H / 2) > 14) {
        const sgn = Math.sign(owner.y - H / 2)
        const k = dfn.findIndex((o) => (o.slot === 'LB' || o.slot === 'RB' || o.slot === 'LWB' || o.slot === 'RWB') && Math.sign((A[o.id]?.y ?? o.y) - H / 2) === sgn && (o.x - owner.x) * dir > -2 && dist(o, owner) < 28)
        if (k > 0) { const fb = dfn[k]; dfn.splice(k, 1); dfn.unshift(fb); L.wideFb = fb.id } else L.wideFb = k === 0 ? dfn[0].id : null
      } else L.wideFb = null
      // 블록 높이와 압박 강도는 별개다: 블록 높이 = 어디서부터 압박을 시작하나 (하이 블록은 상대 박스 앞부터, 로우 블록은 자기 진영에 들어와야)
      const engageU = clamp(68 - (T2.line ?? 50) * 0.6 - (LIVE.tacShape ? Math.max(0, press - 50) * 0.3 : 0), 14, 60) // 강하게 압박하는 팀은 같은 블록 높이에서도 더 앞에서 덤빈다
      const trig = !!L.trig && L.trig.side === 1 - owner.side && L.t < L.trig.until // 압박 신호(백패스·불안한 첫 터치) 또는 역압박
      const engaged = uo >= engageU || trig || (!!L.wideFb && uo > 55)
      const n = !engaged ? 1 : Math.max(L.wideFb && uo > 55 ? 2 : 1, (trig ? 1 : 0) + (uo > 62 || press >= 65 ? 2 : 1) + (LIVE.tacShape && press >= 75 && uo < 55 ? 1 : 0)) // 아주 강한 압박: 상대 진영에서는 한 명 더 붙는다
      const inside = Math.sign(H / 2 - owner.y) || 1
      const dGo = dist(owner, { x: goalX(owner.side), y: H / 2 })
      const contain = !!LIVE.contain && !!LIVE.develop && uo > 60 && (dGo > 23 || (Math.abs(owner.y - H / 2) > 17 && dGo > 13)) && !trig && press < 65 && !inBox(owner.side, owner.x, owner.y) // 슛 거리 밖이거나 측면이면 덤비지 않는다
      const shielded = !!LIVE.develop && (owner.shield ?? 0) > L.t
      dfn.slice(0, n).forEach((o, i) => {
        if (!engaged) { o.tx = owner.x + dir * 5; o.ty = owner.y + inside * 1.6 } // 지켜본다: 중앙 패스 길을 등 뒤로 가리며 선다 (커버 섀도)
        else if (i === 0 && uo > 45 && uo < 80 && (() => {
          for (const a of L.players) {
            if (a.side !== owner.side || a.gk || a.id === owner.id || dist(a, o) > 9 || (a.x - o.x) * dir < -6) continue
            let free = true
            for (const q of L.players) if (q.side === o.side && !q.gk && q.id !== o.id && dist(q, a) < 5) { free = false; break }
            if (free) { o.tx = owner.x + dir * 2.8; o.ty = owner.y + clamp((a.y - owner.y) * 0.35, -3.5, 3.5); o.sprint = true; return true }
          }
          return false
        })()) { /* 지연: 공 가진 선수의 앞을 막되 옆으로 내주는 길도 가린다 — 동료가 돌아오면(비어 있는 공격수가 없어지면) 붙는다 */ }
        else if (contain) { if (i === 0) { o.tx = owner.x + dir * 2.3; o.ty = owner.y + inside * 0.7; o.sprint = dist(o, owner) > 4 } else { o.tx = owner.x + dir * 5; o.ty = owner.y + inside * (i === 1 ? 4 : -4.5); o.sprint = dist(o, { x: o.tx, y: o.ty }) > 5 } } // 막아서기: 골문에서 먼 곳에서는 덤비지 않고 두 발 앞에서 길을 막는다 (둘째는 안쪽 패스 길)
        else if (i === 0) { const behind = LIVE.chase && (o.x - owner.x) * dir < -0.5 && Math.hypot(owner.vx ?? 0, owner.vy ?? 0) > 3; const wait = behind ? 0 : LIVE.contact ? 1 : LIVE.jockey && L.tackleT > 0.35 && uo < LIVE.jockeyTo ? LIVE.jockey : 0.6; if (behind) { o.tx = owner.x + (owner.vx ?? 0) * 0.3; o.ty = owner.y + (owner.vy ?? 0) * 0.3; o.sprint = true; o.hard = uo < 66 } else { o.tx = owner.x + dir * wait + (wait > 1 ? (owner.vx ?? 0) * 0.5 : 0); o.ty = owner.y + inside * 0.5 + (wait > 1 ? (owner.vy ?? 0) * 0.5 : 0); o.sprint = dist(o, { x: o.tx, y: o.ty }) > 0.8 || !wait; o.hard = uo < 66 } } // 첫 수비: 안쪽을 막으며 붙어 바깥으로 몬다 (자기 골문 앞이 아닌 곳에서 달려드는 것은 체력이 많이 든다)
        else if (i === 1) { const cd = LIVE.coverD && !trig && uo < 80 ? LIVE.coverD : 2.4; o.tx = owner.x + dir * cd; o.ty = owner.y + inside * (cd > 3 ? 3 : 2.2); o.sprint = cd < 3 || dist(o, { x: o.tx, y: o.ty }) > 6; o.hard = cd < 3 && uo < 66 } // 커버: 첫 수비가 뚫렸을 때의 안쪽 길
        else { const cd = LIVE.coverD && !trig && uo < 80 ? LIVE.coverD + 1 : 3.2; o.tx = owner.x + dir * cd; o.ty = owner.y - inside * (cd > 4 ? 5 : 3); o.sprint = cd < 4 || dist(o, { x: o.tx, y: o.ty }) > 6; o.hard = cd < 4 && uo < 66 } // 균형: 반대 출구
      })
      L.tackleT -= dt
      const tk = dfn[0]
      if (LIVE.duelMax && !LIVE.contact && tk && !contain && !owner.gk) {
        if (L.duelId === owner.id && dist(tk, owner) < 2.6) L.duelT = (L.duelT ?? 0) + dt; else { L.duelId = owner.id; L.duelT = 0 }
        const edge = Math.min(owner.y, H - owner.y) < 9 || uo > 88
        if (L.duelT > (edge ? LIVE.duelEdge : LIVE.duelMax)) L.tackleT = Math.min(L.tackleT, 0)
      }
      const oSp = Math.hypot(owner.vx ?? 0, owner.vy ?? 0)
      const chased = !!LIVE.chase && !!tk && (tk.x - owner.x) * dir < -0.3 && oSp > 3 // 뒤에서 쫓아와 붙었다
      if (chased && dist(tk, owner) < 1.2 && L.tackleT > 0 && (L.chaseId !== owner.id || L.t - (L.chaseT ?? -9) > LIVE.chaseGap)) { L.tackleT = 0; L.chaseId = owner.id; L.chaseT = L.t } // 따라잡은 순간 한 번 승부한다
      if (tk && dist(tk, owner) < (chased ? 1.2 : contain ? 1.3 : uo > 70 ? LIVE.lunge : 1.5) && L.tackleT <= 0 && !owner.gk && (!LIVE.contact || chased || rng.random() < 1 - Math.pow(1 - clamp(LIVE.tackleRate * (0.75 + press / 200) * (inBox(owner.side, owner.x, owner.y) ? 0.44 : 1) * (uo > 70 ? 1.3 : 1), 0, 0.95), dt))) { // 자기 골문 앞에서는 몸을 던져서라도 막는다
        L.duelT = 0
        L.tackleT = LIVE.contact ? 1 : LIVE.tackleEvery * (uo > 68 ? 0.9 : 1.2 - press / 300) // 압박이 강하면 더 자주 달려든다. 자기 골문 앞에서는 누구나 붙는다
        const r = rng.random()
        if (chased) L.events.push({ t: L.t, type: 'chase', side: tk.side, p: tk.id, from: owner.id, dv: Math.hypot(tk.vx ?? 0, tk.vy ?? 0) - oSp, dp: tk.pace - owner.pace })
        const hard = T2.tackling === 'hard' ? 1 : T2.tackling === 'soft' ? -1 : 0
        const pWin = clamp(LIVE.tackleBase + (tk.tackle - owner.tech) / 180 + hard * 0.025 - (tk.tired ?? 0) * 0.6 + (owner.tired ?? 0) * 0.3, 0.05, 0.45) * (shielded ? LIVE.shieldK : 1) + (chased ? clamp((tk.pace - owner.pace) * 0.3, -0.16, 0.25) : 0) // 지친 선수는 태클이 늦다 · 뒤에서 따라잡았을 때는 속도 차가 가른다(훨씬 빠르면 어깨를 넣고, 겨우 붙었으면 헛발)
        // · 등지고 지키는 공은 뺏기 어렵다
        const pFoul = LIVE.foulBase * tk.aggr * clamp(1 + (70 - (tk.disc ?? 70)) / 70, 0.5, 1.7) * (1 + hard * 0.28) * (inBox(owner.side, owner.x, owner.y) ? 0.08 : 1) * (shielded ? 1.3 : 1) * (chased ? 1.6 : 1) // 뒤에서 건드리면 반칙이 잦다 · 규율이 낮거나 거칠게 붙으면 반칙이 잦다. 박스 안에서는 조심한다
        if (r < pWin && uOf(tk.side, tk.x) < 20 && L.t - (L.lastCorner ?? -99) > 12 && rng.random() < 0.3) { L.stats[tk.side].tackles++; L.events.push({ t: L.t, type: 'tackle', side: tk.side, p: tk.id, from: owner.id, out: true }); deflectOut(L, tk) } // 걷어낸 공이 골라인 밖으로
        else if (r < pWin && Math.min(owner.y, H - owner.y) < 17 && rng.random() < 0.6 * LIVE.throwOut) { L.stats[tk.side].tackles++; L.events.push({ t: L.t, type: 'tackle', side: tk.side, p: tk.id, from: owner.id, out: true }); sideOut(L, tk) } // 옆줄 근처에서 걷어낸 공은 밖으로 나간다 → 스로인
        else if (r < pWin) { L.stats[tk.side].tackles++; b.owner = tk.id; tk.think = 0.4; owner.stun = 0.7; b.from = null; L.events.push({ t: L.t, type: 'tackle', side: tk.side, p: tk.id, from: owner.id }); turnover(L, tk.side) }
        else if (r < pWin + pFoul) {
          L.stats[tk.side].fouls++
          const pen = inBox(owner.side, owner.x, owner.y)
          L.events.push({ t: L.t, type: 'foul', side: tk.side, p: tk.id, on: owner.id, pen })
          const spot = pen ? { x: goalX(owner.side) - dir * 11, y: H / 2 } : { x: owner.x, y: owner.y }
          const uu = uOf(owner.side, spot.x)
          restart(L, pen ? 'pen' : uu > 70 && Math.abs(spot.y - H / 2) > 16 ? 'fkx' : 'fk', owner.side, spot)
        } else if (LIVE.duelMax && (Math.min(owner.y, H - owner.y) < 9 || uo > 88) && !inBox(owner.side, owner.x, owner.y) && rng.random() < 0.45) { L.events.push({ t: L.t, type: 'blockout', side: tk.side, p: tk.id, from: owner.id }); if (Math.min(owner.y, H - owner.y) < 9 || !LIVE.duelCorner) sideOut(L, tk); else deflectOut(L, tk) } // 줄 근처에서 엉키면 수비 발에 맞고 밖으로 나간다 (스로인·코너)
        else { tk.stun = 0.65 + (n >= 2 && uo < 62 ? 0.4 : 0); if (n >= 2 && uo < 62) { L.brk = { side: owner.side, until: L.t + 3.5 }; L.trig = null } } // 제쳐졌다: 높은 곳에서 여럿이 달려들다 뚫리면 복귀가 늦고, 상대는 압박을 벗어나 빠르게 전진한다
      }
    }
  } else {
    // ── 주인 없는 공: 받을 선수와 가장 빨리 닿을 수 있는 선수들이 쫓는다 ──
    const fut = []
    { let x = b.x, y = b.y, vx = b.vx, vy = b.vy, z = b.z, vz = b.vz
      for (let i = 1; i <= 14; i++) { for (let k = 0; k < 2; k++) { x += vx * 0.1; y += vy * 0.1; if (z > 0 || vz > 0) { vz -= 9.8 * 0.1; z = Math.max(0, z + vz * 0.1) } else { vx *= 0.94; vy *= 0.94 } } fut.push({ t: i * 0.2, x: clamp(x, 0, W), y: clamp(y, 0, H), z }) } }
    const eta = (p) => { for (const f of fut) if (f.z < (p.gk ? 2.5 : 1.9) && dist(p, f) <= p.pace * f.t * (p.id === b.to ? 1 : 0.86) + 0.45 + (p.posn ?? 70) / 220 - (p.id === b.to || !b.q ? 0 : (b.q - 72) / 90 + (LIVE.classK * (b.q - (p.posn ?? 72))) / 40)) return f; return null } // 위치 선정이 좋으면 한 발 먼저 읽는다
    // 골키퍼의 판단: 한번 공을 처리하러 나섰으면, 공이 박스 밖에 멈추더라도 상대보다 먼저 닿는 한 끝까지 간다 (나오다 말고 돌아서지 않는다)
    const sweepOk = (p) => {
      if (!LIVE.gkSweep || L.t - (p.swpT ?? -9) > 0.3) return false
      const end = fut.at(-1)
      if (Math.abs(end.x - (p.side === 0 ? 0 : W)) > 30 || end.z > 0.5) return false
      let opp = 9; for (const o of L.players) if (o.side !== p.side) opp = Math.min(opp, dist(o, end) / o.pace)
      return dist(p, end) / p.pace - 0.15 < opp
    }
    for (const side of [0, 1]) {
      const since = L.t - (b.kickT ?? -9)
      const kicker = b.from ? L.byId[b.from] : null
      const c = L.players.filter((p) => p.side === side && p.stun <= 0 && p.noTouch <= 0 && (p.id === b.to || !kicker || since >= (kicker.side === side ? 0.15 : inBox(kicker.side, p.x, p.y) ? 0.18 : clamp(0.42 - ((p.posn ?? 70) - 70) / 150, 0.25, 0.6))) && (!p.gk || inBox(1 - side, b.x, b.y) || fut.some((f) => inBox(1 - side, f.x, f.y) && f.z < 2.4) || sweepOk(p)))
        .map((p) => ({ p, f: eta(p) })).filter((q) => q.f || q.p.id === b.to).sort((q, r) => (q.f?.t ?? 9) - (r.f?.t ?? 9)).slice(0, 2)
      for (const q of c) { const f = q.f || fut.at(-1); q.p.tx = f.x; q.p.ty = f.y; q.p.sprint = true; if (q.p.gk) q.p.swpT = L.t }
      // 세컨드볼: 뜬 공이 떨어질 곳에서 자기 골문 쪽으로 6m — 경합에서 흐른 공을 받을 자리
      if (b.loft && b.z > 1.5) {
        const land = fut.find((f) => f.z < 0.3) || fut.at(-1)
        const taken = new Set(c.map((q) => q.p.id))
        const sups = L.players.filter((p) => p.side === side && !p.gk && !taken.has(p.id) && p.id !== b.to && p.stun <= 0).sort((p, q) => dist(p, land) - dist(q, land))
        const sup = sups[0]
        if (sup && dist(sup, land) < 22) { sup.tx = land.x - dirOf(side) * 6; sup.ty = land.y + (sup.y > land.y ? 3 : -3); sup.sprint = true }
        // 긴 공이면 한 명 더: 떨어질 곳 옆 8m(첫 선수 반대쪽), 골문 쪽 2m — 머리에 맞고 옆으로 흐르는 공
        if (LIVE.secondBall >= 2 && sup && sups[1] && sups[1].pos !== 'DF' && dist(sups[1], land) < 26 && Math.hypot(b.vx, b.vy) > 9) { const s2 = sups[1]; s2.tx = land.x - dirOf(side) * 2; s2.ty = clamp(land.y + (sup.y > land.y ? -8 : 8), 4, H - 4); s2.sprint = true }
      }
      // 아무도 닿을 수 없다고 본 공(멈춘 공·먼 공)은 가장 가까운 선수가 가지러 간다
      if (!c.length) { const m = nearest(L, side, fut.at(-1)); if (m && !m.gk && m.stun <= 0) { m.tx = fut.at(-1).x; m.ty = fut.at(-1).y; m.sprint = true } }
    }
    if (b.to && L.byId[b.to]) { const m = L.byId[b.to]; const f = eta(m) || fut.at(-1); m.tx = f.x; m.ty = f.y; m.sprint = true }
  }

  // ── 공 없는 선수: 침투·지원·마크 ──
  if (!L.dead) {
    const side = L.poss
    const dir = dirOf(side)
    const line = offsideLine(L, side)
    const marked = new Set()
    // 같이 올라간다: 패스가 떠난 순간부터 공이 갈 곳을 기준으로 움직인다 (공이 도착한 뒤에야 출발하면 늘 늦는다)
    const DEV = !!LIVE.develop
    const toMate = DEV && !b.owner && b.to && b.dest && L.byId[b.to]?.side === side
    const uB = toMate ? Math.max(uOf(side, b.x), uOf(side, b.dest.x)) : uOf(side, b.x)
    const yB = toMate ? b.dest.y : b.y
    // 공 뒤에 남는 수비(레스트 디펜스): 센터백 + 모자라면 수비형 미드필더 → 공 반대쪽 풀백 → 공 쪽 풀백 순서로 남는다. 나머지 풀백은 공 높이까지 올라간다
    let rest = null
    if (DEV && uB > 52) {
      const phR = L.tactics?.[side]?.phil || 'balanced'
      const TR = TT(L, side)
      L.bSide = L.bSide || [1, 1]
      if (Math.abs(yB - H / 2) > 7) L.bSide[side] = Math.sign(yB - H / 2) // 공이 가운데를 오갈 때 남는 풀백이 자꾸 바뀌지 않게
      const want = (LIVE.restN[phR] ?? 3) + ((TR.mentality ?? 50) < 35 ? 1 : (TR.mentality ?? 50) > 75 ? -1 : 0)
      const mates = L.players.filter((m) => m.side === side && !m.gk)
      let n = mates.filter((m) => m.slot === 'CB').length
      const isFb = (m) => m.slot === 'LB' || m.slot === 'RB' || m.slot === 'LWB' || m.slot === 'RWB'
      const farK = (m) => (Math.sign((A[m.id]?.y ?? m.y) - H / 2) === L.bSide[side] ? 1 : 0)
      const cand = [...mates.filter((m) => isFb(m) && TR.fullbacks === 'stay'), ...mates.filter((m) => m.slot === 'DM').sort((p, q) => (p.id < q.id ? -1 : 1)), ...mates.filter((m) => isFb(m) && TR.fullbacks !== 'stay' && TR.fullbacks !== 'invert').sort((p, q) => farK(p) - farK(q) || (p.id < q.id ? -1 : 1))]
      rest = new Map()
      for (const m of cand) { if (n >= want) break; rest.set(m.id, m.slot === 'DM' ? 'dm' : 'fb'); n++ }
    }
    // 박스 앞 한 줄 막기: 수비형 미드필더가 없는 대형이면 공 반대쪽 가운데 미드필더 하나가 공 뒤에 남아 받쳐 준다
    const stagger = DEV && !!LIVE.devStagger
    let stay = null
    if (stagger && rest && TT(L, side).midfield !== 'forward' && TT(L, side).midfield !== 'hold') {
      const cms = L.players.filter((m) => m.side === side && m.slot === 'CM')
      if (cms.length >= 2 && !L.players.some((m) => m.side === side && m.slot === 'DM')) stay = cms.sort((p, q) => ((A[p.id]?.y ?? p.y) - (A[q.id]?.y ?? q.y)) * L.bSide[side] || (p.id < q.id ? -1 : 1))[0].id
    }
    // 빌드업 모양: 자기 진영에서 공을 가졌고 역습 상황이 아니면 — 센터백은 벌려 서서 공 뒤를 받치고, 한 명(수비형 미드필더, 없으면 가운데 미드필더)이 그 앞 빈 곳으로 내려와 받아 주며, 풀백·윙어는 폭을 만든다
    const holderB = b.owner ? L.byId[b.owner] : toMate ? L.byId[b.to] : null
    const bldOn = !!LIVE.build && !!holderB && holderB.side === side && uB < 46 && !(L.brk && L.brk.side === side && L.t < L.brk.until)
    let pivot = null
    let shortB = true
    let nCB = 2
    if (bldOn) {
      const phB = L.tactics?.[side]?.phil || 'balanced'
      shortB = phB !== 'direct' && phB !== 'counter'
      const ms = L.players.filter((m) => m.side === side && !m.gk)
      nCB = ms.filter((m) => m.slot === 'CB').length
      const c = [...ms.filter((m) => m.slot === 'DM'), ...ms.filter((m) => m.slot === 'CM')].sort((p, q) => (p.slot === q.slot ? (p.id < q.id ? -1 : 1) : p.slot === 'DM' ? -1 : 1))
      if (c.length && TT(L, side).midfield !== 'forward') pivot = c[0].id
    }
    // 가장 비어 있는 자리: 후보 가운데 상대와 가장 먼 곳 (지금 서 있는 곳은 조금 더 쳐 준다 — 왔다 갔다 하지 않게)
    const freeY = (p, tu, ys) => {
      const x = side === 0 ? tu : W - tu
      let by = ys[0], bd = -1
      for (const y0 of ys) { const y = clamp(y0, 5, H - 5); let d = 99; for (const o of L.players) if (o.side !== side && !o.gk) d = Math.min(d, Math.hypot(o.x - x, o.y - y)); d += Math.abs(y - p.ty) < 3 ? 1.5 : 0; if (d > bd) { bd = d; by = y } }
      return by
    }
    for (const p of L.players) {
      if (p.gk || p.id === b.owner || p.sprint) continue
      if (p.side === side && rest && rest.has(p.id) && p.id !== b.to) {
        // 뒤에 남는 선수: 수비형 미드필더는 공 뒤 가운데에서 되받아 줄 자리, 풀백은 센터백 옆으로 좁혀 선다 (앞으로 뛰어들지 않는다)
        const dm = rest.get(p.id) === 'dm'
        const tu = dm ? clamp(uB - 13, 34, 74) : clamp(uB - 21, 30, 66)
        const sg = Math.sign((A[p.id]?.y ?? p.y) - H / 2) || 1
        p.tx = side === 0 ? tu : W - tu
        p.ty = dm ? lerp(H / 2, yB, 0.45) : H / 2 + sg * 13
        p.run = false
        if (dist(p, { x: p.tx, y: p.ty }) > 9) p.sprint = true
        continue
      }
      if (p.side === side) {
        const ad = TS ? TS.atk[p.id] : null
        if (ad && (ad.s >= 10 || !p.run)) {
          // 팀이 정해 준 공격 자리: 오프사이드가 되지 않는 데까지(공보다 뒤면 괜찮다) 들어가 선다
          const lim = !b.owner && b.loft ? 104 : Math.max(line - 0.5, uOf(side, b.x)) // 공이 떠서 날아오는 동안에는 자리로 뛰어든다 (오프사이드는 찬 순간에 정해졌다)
          const tu = Math.min(uOf(side, ad.x), lim)
          p.tx = side === 0 ? tu : W - tu; p.ty = ad.y
          if (dist(p, { x: p.tx, y: p.ty }) > 5) p.sprint = true
          continue
        }
        // 같이 올라간다: 공 가진 동료보다 한참 뒤에 처진 미드필더·공격수는 따라붙는다 (혼자 몰고 가다 뒤로 돌릴 곳밖에 없는 장면을 줄인다)
        const dropST = LIVE.roles && p.slot === 'ST' && TT(L, side).striker === 'drop' && uOf(side, b.x) < 80 && dropper(L, side) === p.id
        if (dropST && !p.run) {
          // 내려오는 스트라이커: 수비 줄에 붙어 있지 않고 공 앞 8m쯤, 미드필드와 수비 사이로 내려와 발밑으로 받는다 (공이 박스 근처에 가면 다시 올라간다)
          const uo = uOf(side, b.x); const tu = clamp(uo + 8, 30, line - 8)
          p.tx = side === 0 ? tu : W - tu
        } else if (p.slot === 'ST' && !p.run) {
          const uo = uOf(side, b.x)
          const high = Math.max(Math.min(line - 1.2, uo + 30), uo + 12, 40) // 수비 라인 바로 앞 (공이 아주 뒤에 있으면 공보다 30m 앞까지만)
          if (uOf(side, p.tx) < high) p.tx = side === 0 ? Math.min(high, 100) : W - Math.min(high, 100)
        }
        if (p.pos !== 'DF' && !dropST) {
          const uo = uB
          const ut = uOf(side, p.tx)
          const midRole = LIVE.roles && (p.slot === 'CM' || p.slot === 'DM') ? TT(L, side).midfield : 'normal'
          const want = uo - (p.pos === 'FW' ? -3 : midRole === 'hold' ? 13 : 5) // 자리 지키는 미드필더는 공 뒤 13m에서 받쳐 준다
          if (uo > 42 && ut < want) { const nu = Math.min(want, line - 0.6); if (nu > ut) { p.tx = side === 0 ? nu : W - nu; if (uOf(side, p.x) < nu - (DEV && uo > 55 ? 4 : 7)) p.sprint = true } }
          if (midRole === 'hold' && uo > 40 && uOf(side, p.tx) > uo - 8) { const nu = uo - 8; p.tx = side === 0 ? nu : W - nu } // 자리 지키는 미드필더: 공보다 앞서 나가지 않는다
          if (midRole === 'forward' && p.slot === 'CM' && uo > 46 && !p.run && p.id !== b.to) { const nu = Math.min(uo + 6, line - 0.6); if (nu > uOf(side, p.tx)) { p.tx = side === 0 ? nu : W - nu; if (uOf(side, p.x) < nu - 8) p.sprint = true } } // 뛰어드는 미드필더: 공보다 앞으로 나가 공격수 사이로 들어간다
          // 2선 가담: 공이 상대 골문 앞 3분의 1에 들어가면 가운데 미드필더는 박스 앞(골문 18~22m)까지 올라와 흘러나오는 공·컷백·중거리 슛 자리를 잡는다
          if (stay === p.id && uo > 66 && !p.run && p.id !== b.to) {
            // 받쳐 주는 미드필더: 공 뒤 10m, 가운데와 공 사이에서 되받아 줄 자리 (박스 앞 줄에 끼지 않는다)
            const nu = clamp(uo - 10, 56, 78)
            p.tx = side === 0 ? nu : W - nu
            p.ty = lerp(H / 2, yB, 0.4)
          } else if (p.pos === 'MF' && p.slot !== 'DM' && !p.run && uo > 70 && p.id !== b.to && midRole !== 'hold' && !(stagger && WINGS.has(p.slot))) {
            const edge = midRole === 'forward' ? clamp(uo + 8, 88, line - 0.6) : clamp(uo + 1, 80, 86.5) // 뛰어드는 미드필더는 박스 앞이 아니라 박스 안까지 들어간다
            if (uOf(side, p.tx) < edge) {
              p.tx = side === 0 ? edge : W - edge
              p.ty = H / 2 + clamp(p.ty - H / 2, -13, 13)
              if (uOf(side, p.x) < edge - (DEV ? 4 : 8)) p.sprint = true
            }
          }
        }
        // 반대편 윙어: 공이 내 쪽 측면이 아닌 곳에서 상대 골문 앞으로 가면, 벌려 서 있지 않고 먼 포스트 쪽으로 들어온다 (수비 줄에 맞춰 — 오프사이드가 되지 않게)
        if (LIVE.teamWing && WINGS.has(p.slot) && !p.run) {
          const uo = uOf(side, b.x)
          const ms = Math.sign((A[p.id]?.y ?? p.y) - H / 2) || 1
          if (uo > 62 && (b.y - H / 2) * ms < 6) {
            const tu = Math.min(line - 0.6, Math.max(uo + 5, 87))
            p.tx = side === 0 ? tu : W - tu
            p.ty = H / 2 + ms * (uo > 80 ? 6 : 10)
            if (dist(p, { x: p.tx, y: p.ty }) > 7) p.sprint = true
          }
        }
        // 공격 대형: 풀백은 공 높이까지 넓게 올라와 옆에서 받아 주고, 센터백 라인도 공을 따라 올라온다 (뒤에 남아 구경하지 않는다)
        if (p.pos === 'DF' && !(L.trig && L.trig.side !== side && L.t < L.trig.until)) {
          const uo = uB // 공이 패스로 이동 중일 때도 같은 대형을 유지한다
          const fbk = TT(L, side).fullbacks
          const wideD = p.slot === 'LB' || p.slot === 'RB' || p.slot === 'LWB' || p.slot === 'RWB'
          if (wideD && uo > 28 && !(LIVE.roles && fbk === 'invert')) {
            const want = clamp(uo + (fbk === 'attack' ? 4 : fbk === 'stay' ? -16 : rest ? -1 : -4) + ((TT(L, side).mentality ?? 50) - 50) / 8, 18, rest ? 90 : 84) // 뒤에 남을 사람이 정해졌으면 나머지 풀백은 공 높이까지 올라가 옆에서 받아 준다
            if (uOf(side, p.tx) < want) p.tx = side === 0 ? want : W - want
            const sgn = Math.sign(p.ty - H / 2) || 1
            p.ty = lerp(p.ty, H / 2 + sgn * 25.5, 0.7)
            if (uOf(side, p.x) < want - (rest ? 5 : 10)) p.sprint = true
          } else if (!wideD && uo > 34) {
            const phC = DEV ? L.tactics?.[side]?.phil : null
            const want = phC === 'possession' ? clamp(uo - 22, 16, 64) : phC === 'direct' || phC === 'counter' ? clamp(uo - 28, 16, 54) : clamp(uo - 24, 16, 58) // 짧게 푸는 팀은 뒷줄이 따라 올라와 좁히고, 길게 치는 팀은 뒷줄이 깊게 남는다
            if (uOf(side, p.tx) < want) p.tx = side === 0 ? want : W - want
          }
        }
        if (bldOn && !p.run && p.id !== b.to) {
          const sg = Math.sign((A[p.id]?.y ?? p.y) - H / 2) || 1
          const ut = uOf(side, p.tx)
          const setU = (tu) => { p.tx = side === 0 ? tu : W - tu }
          const fb = p.slot === 'LB' || p.slot === 'RB' || p.slot === 'LWB' || p.slot === 'RWB'
          if (p.slot === 'CB') {
            // 센터백: 벌려 서고(셋이면 가운데 하나) 공보다 뒤에서 되받아 줄 자리
            const mid = nCB >= 3 && Math.abs((A[p.id]?.y ?? p.y) - H / 2) < 5
            p.ty = mid ? H / 2 : H / 2 + sg * (nCB >= 3 ? 19 : shortB ? 15 : 11)
            if (holderB.pos === 'DF' || holderB.gk) setU(clamp(Math.min(ut, uB - (holderB.gk ? -9 : 3)), 7, 40))
          } else if (fb && TT(L, side).fullbacks !== 'invert') {
            // 풀백: 터치라인까지 벌려 공보다 조금 앞에서 받아 준다
            const near = Math.sign(yB - H / 2) === sg
            const tu = clamp(uB + (TT(L, side).fullbacks === 'stay' ? 0 : shortB ? (near ? 9 : 6) : 3), 14, 56)
            if (ut < tu) setU(tu)
            p.ty = H / 2 + sg * 29.5
          } else if (p.id === pivot) {
            // 받아 주는 미드필더: 공이 뒷줄에 있으면 그 앞 9m 빈 곳, 공이 앞에 있으면 공 뒤에서 되받아 줄 자리
            const back = holderB.pos === 'DF' || holderB.gk
            const tu = clamp(back ? uB + 9 : uB - 8, 13, 50)
            const cy = H / 2 + clamp((yB - H / 2) * 0.4, -9, 9)
            setU(tu); p.ty = freeY(p, tu, [cy - 9, cy, cy + 9])
          } else if (p.pos === 'MF' && !WINGS.has(p.slot)) {
            // 나머지 가운데 미드필더: 짧게 푸는 팀은 공 앞 17m 줄 사이 빈 곳, 길게 치는 팀은 더 올라가 떨어지는 공을 노린다
            const tu = clamp(uB + (shortB ? 17 : 24), 24, Math.min(line - 5, 68))
            if (ut < tu || shortB) setU(tu)
            p.ty = freeY(p, tu, [p.ty - 7, p.ty, p.ty + 7].map((y) => H / 2 + clamp(y - H / 2, -21, 21)))
          } else if (WINGS.has(p.slot)) {
            // 측면: 앞에서 폭을 지켜 수비 줄을 벌려 놓는다
            const tu = clamp(uB + 24, 30, line - 1)
            if (ut < tu) setU(tu)
            p.ty = lerp(p.ty, H / 2 + sg * 28, 0.6)
          }
        }
        p.runT -= dt
        if (p.runT <= 0) { p.run = !p.run && rng.random() < (p.pos === 'FW' ? 0.7 : p.pos === 'MF' ? 0.6 : TT(L, side).fullbacks === 'attack' ? 0.3 : TT(L, side).fullbacks === 'stay' ? 0.07 : 0.16) * (0.8 + (TT(L, side).mentality ?? 50) / 250) * (L.brk && L.brk.side === side && L.t < L.brk.until && p.pos !== 'DF' ? (TT(L, side).afterWin === 'go' ? 1.95 : TT(L, side).afterWin === 'keep' ? 1 : 1.6) : 1); p.runT = p.run ? 1.6 + rng.random() * 1.6 : 1.2 + rng.random() * 2.2; p.early = rng.random() < (TT(L, 1 - side).trap ? 0.4 : 0.24) }
        const u = uOf(side, p.x)
        if (p.run && uOf(side, b.x) > 30 && (u >= uOf(side, b.x) - 4 || (p.pos === 'MF' && uOf(side, b.x) > 68))) {
          // 뒷공간으로 뛴다 — 공이 떠나기 전에는 오프사이드 선에 맞춘다
          const tu = Math.min(line + (p.early ? 1.2 : -0.4) + (b.owner ? 0 : 6), 101) // 가끔 너무 일찍 뛰어 오프사이드에 걸린다
          p.tx = side === 0 ? tu : W - tu
          p.ty = p.ty + (H / 2 - p.ty) * 0.2
          p.sprint = true
        } else if (b.owner && dist(p, L.byId[b.owner]) < (TT(L, side).fullbacks === 'attack' && p.pos === 'DF' && p.slot !== 'CB' ? 32 : 22)) {
          const ow = L.byId[b.owner]
          const tri = triOf(L, ow, side)
          const k = tri.indexOf(p.id)
          const wideBall = Math.abs(ow.y - H / 2) > 17 && uOf(side, ow.x) > 48
          if (wideBall && !tri.lap && (p.slot === 'LB' || p.slot === 'RB' || p.slot === 'LWB' || p.slot === 'RWB' || p.slot === 'LM' || p.slot === 'RM') && Math.sign(p.y - H / 2) === Math.sign(ow.y - H / 2) && (ow.x - p.x) * dir > (TT(L, side).fullbacks === 'attack' ? -9 : -2) && (ow.x - p.x) * dir < (TT(L, side).fullbacks === 'attack' ? 30 : 22) && (TT(L, side).fullbacks === 'attack' || ((TT(L, side).mentality ?? 50) >= 40 && (TT(L, side).fullbacks !== 'stay' || (p.slot !== 'LB' && p.slot !== 'RB' && p.slot !== 'LWB' && p.slot !== 'RWB'))))) {
            // 오버래핑: 같은 쪽 측면의 풀백·윙이 공 가진 선수 바깥으로 돌아 뛴다 (공 가진 선수가 터치라인에 붙었으면 안쪽으로 — 언더래핑)
            tri.lap = p.id
            const out = Math.sign(ow.y - H / 2)
            const hug = Math.abs(ow.y - H / 2) > 28
            p.tx = clamp(ow.x + dir * 10, 2, W - 2); p.ty = clamp(ow.y + out * (hug ? -7 : 6), LIVE.softEdge ? 4 : 2, H - (LIVE.softEdge ? 4 : 2)); p.sprint = true
            p.lap = { for: ow.id, until: L.t + (TT(L, side).fullbacks === 'attack' ? 4 : 3) }
          } else if (k >= 0) {
            // 삼각형: 한 명은 앞쪽 대각선, 한 명은 뒤쪽 대각선 9~11m. 패스 길에 상대가 있으면 옆으로 비켜 선다
            const open = Math.sign(H / 2 - ow.y) || 1
            const px = ow.x + dir * (k === 0 ? 7.5 : -6.5)
            const py = ow.y + (k === 0 ? open : -open) * 7.5
            let tx = lerp(p.tx, px, 0.6)
            let ty = lerp(p.ty, py, 0.6)
            for (const o of L.players) if (o.side !== side && !o.gk) { const l = laneDist(o, ow, { x: tx, y: ty }); if (l.d < 1.6 && l.k > 0.1 && l.k < 0.95) { ty += (ty - o.y > 0 ? 1 : -1) * 2.6; break } }
            p.tx = clamp(tx, 1.5, W - 1.5); p.ty = clamp(ty, 1.5, H - 1.5)
          } else {
            const o = nearest(L, 1 - side, { x: p.tx, y: p.ty })
            if (o && dist(o, { x: p.tx, y: p.ty }) < 5) { const dd = Math.max(0.5, dist(o, { x: p.tx, y: p.ty })); p.tx += ((p.tx - o.x) / dd) * 3; p.ty += ((p.ty - o.y) / dd) * 3 }
          }
        }
        // 오프사이드 자리에 서 있지 않는다
        if (!p.run && uOf(side, p.tx) > line - 0.3 && uOf(side, p.tx) > W / 2) p.tx = side === 0 ? line - 0.5 : W - (line - 0.5)
      } else if (p.pos === 'DF' || p.pos === 'MF') {
        // 수비: 자기 구역에 들어온 공격수를 골문 쪽에서 막아선다
        let m = null
        const wideD = p.slot === 'LB' || p.slot === 'RB' || p.slot === 'LWB' || p.slot === 'RWB'
        const ballSide = wideD && Math.sign(b.y - H / 2) === Math.sign(p.ty - H / 2)
        let md = p.pos === 'DF' ? (ballSide ? 20 : 9) : 6
        // 가운데 수비수 한 명은 라인 앞으로 내려와 받으려는 공격수를 따라 나간다 (나머지가 뒤를 받친다) — 앞쪽 거리는 덜 멀게 친다
        const canStep = p.pos === 'DF' && !wideD && !marked.step
        let far = false
        const tm = TS ? markOf(L, p) : null
        if (!TS) for (const a of L.players) if (a.side === side && !a.gk && a.id !== b.owner && !marked.has(a.id)) {
          const d0 = Math.min(dist(a, { x: p.tx, y: p.ty }), dist(a, p) + 1) // 자리 기준만이 아니라, 지금 내 옆에 서 있는 공격수도 내 몫이다
          const ahead = (a.x - p.tx) * dir < 0
          const d = canStep && ahead && !a.run && d0 > 9 ? Math.hypot((a.x - p.tx) * 0.55, a.y - p.ty) + 1.5 : d0
          if (d < md) { md = d; m = a; far = d0 > 9 && !ballSide }
        }
        if (m && far) marked.step = true
        const cvr = TS && !tm ? TS.duty[p.id] : null
        if (cvr && cvr.k === 'cover') { p.tx = cvr.x; p.ty = cvr.y; if (dist(p, { x: p.tx, y: p.ty }) > 5) p.sprint = true }
        if (tm) {
          // 팀이 정해 준 전담: 골문에 가까울수록 바짝 붙는다 (골문 쪽 한 발, 안쪽 반 발)
          const du = uOf(1 - side, tm.x)
          const near = clamp((44 - du) / 26, 0, 1)
          const k = clamp((p.pos === 'DF' ? LIVE.teamMarkDF : LIVE.teamMarkMF) + near * LIVE.teamTight, 0, 1) * (0.8 + 0.2 * adherence(p))
          const ax = tm.x + (tm.vx ?? 0) * 0.35, ay = tm.y + (tm.vy ?? 0) * 0.35 // 상대가 가는 쪽을 반 발 먼저 읽는다
          p.tx = lerp(p.tx, ax + dir * lerp(2.4, 1.5, near), k); p.ty = lerp(p.ty, ay + Math.sign(H / 2 - ay) * 0.8, k)
          if (dist(p, { x: p.tx, y: p.ty }) > lerp(p.pos === 'DF' ? 3 : 4.5, LIVE.teamClose, near)) p.sprint = true // 골문 앞에서는 한 발만 떨어져도 뛰어서 붙는다
        }
        if (m) marked.add(m.id) // 한 공격수는 한 명만 맡는다 (여럿이 한 명에게 몰리지 않게)
        if (m) {
          // 공이 온 쪽 풀백은 자기 쪽 측면 공격수에게 미리 붙어 선다 (공을 받은 뒤에야 멀리서 뛰어나오지 않게). 골문 쪽으로 3m, 안쪽으로 반 발 — 뒷공간과 안쪽 길을 먼저 지운다
          const tight = ballSide && Math.abs(m.y - H / 2) > 12
          const k = (tight ? 0.8 : p.pos === 'DF' ? 0.72 : 0.4) * (0.7 + (p.posn ?? 70) / 230)
          p.tx = lerp(p.tx, m.x + dir * (tight ? 3 : 1.8), k); p.ty = lerp(p.ty, tight ? m.y + Math.sign(H / 2 - m.y) * 1.2 : m.y, k)
          // 맡은 선수에게서 멀어졌으면 뛰어서 붙는다 (걸어서는 공이 도는 속도를 못 따라가 늘 몇 발 늦었다)
          if (dist(p, { x: p.tx, y: p.ty }) > (tight ? 7 : p.pos === 'DF' ? 3.5 : 6)) p.sprint = true
        }
      }
    }
    {
      const ds = 1 - side
      const dfs = L.players.filter((p) => p.side === ds && p.pos === 'DF' && !p.sprint && p.stun <= 0)
      if (dfs.length >= 3) {
        const us = dfs.map((p) => uOf(ds, p.tx)).sort((a, c) => a - c)
        const lineU = us[1] // 뒤에서 두 번째 수비의 높이를 기준으로
        for (const p of dfs) {
          const up = uOf(ds, p.tx)
          if (up >= lineU - 1.5) continue
          // 자기보다 깊이 들어온 공격수가 가까이 있으면 따라간 것 — 그대로 둔다
          let chasing = false
          for (const a of L.players) if (a.side === side && !a.gk && dist(a, { x: p.tx, y: p.ty }) < 7 && uOf(ds, a.x) < lineU + 3) { chasing = true; break }
          if (!chasing) { p.tx = ds === 0 ? lineU - 1 : W - (lineU - 1); if (lineU - uOf(ds, p.x) > 3) p.sprint = true } // 혼자 처져 상대를 온사이드로 만들지 않는다
        }
        // 라인보다 앞으로 나가 있는 센터백은 (공이나 맡은 선수를 쫓는 게 아니면) 등 뒤에 공격수를 두지 않게 라인으로 내려와 선다
        for (const p of dfs) {
          if (p.slot !== 'CB' || uOf(ds, p.tx) <= lineU + 2) continue
          let behind = false
          for (const a of L.players) if (a.side === side && !a.gk && a.id !== b.owner && uOf(ds, a.x) < uOf(ds, p.tx) - 1 && Math.abs(a.y - p.ty) < 14) { behind = true; break }
          if (behind) { p.tx = ds === 0 ? lineU + 0.5 : W - (lineU + 0.5); if (uOf(ds, p.x) - lineU > 3) p.sprint = true }
        }
      }
    }
    // 골키퍼: 공과 골문 사이
    for (const s of [0, 1]) {
      const k = L.players.find((p) => p.side === s && p.gk)
      if (k && LIVE.saveAtGk && L.shot && L.shot.res === 'save' && L.shot.side !== s) { k.tx = L.shot.end.x; k.ty = L.shot.end.y; k.sprint = true; continue } // 막을 슛: 공이 올 자리로 몸을 옮긴다 (공이 다가온다고 골라인으로 물러서거나 엉뚱한 데로 뛰어나가지 않는다)
      if (!k || k.id === b.owner || k.sprint) continue
      const gx = s === 0 ? 0 : W
      const d = Math.hypot(b.x - gx, b.y - H / 2)
      const out = clamp(d * 0.11, 1.2, 7)
      k.tx = gx + ((b.x - gx) / Math.max(1, d)) * out
      k.ty = H / 2 + ((b.y - H / 2) / Math.max(1, d)) * out * 0.8
    }
  }

  // 같은 팀 선수끼리 겹쳐 서지 않는다 (목표 자리가 1.6m 안으로 붙으면 서로 비켜 선다)
  //   전개 중인 공격 팀은 더 넓게: 공 주변에 서넛이 한 뭉치로 서면 패스 길이 하나뿐이다 — 6m(박스 안은 3.5m)씩 벌려 선택지를 여럿으로 만든다
  const devSide = LIVE.develop && LIVE.devSpace && !L.dead && owner && b.owner === owner.id && uOf(owner.side, owner.x) > 60 ? owner.side : -1
  for (let i = 0; i < L.players.length; i++) for (let j = i + 1; j < L.players.length; j++) {
    const p = L.players[i]
    const q = L.players[j]
    if (p.side !== q.side || p.gk || q.gk) continue
    const dx = q.tx - p.tx
    const dy = q.ty - p.ty
    const dd = Math.hypot(dx, dy)
    const minD = p.side === devSide && p.id !== b.owner && q.id !== b.owner ? (inBox(p.side, p.tx, p.ty) && inBox(q.side, q.tx, q.ty) ? 3.5 : LIVE.devSpace) : 1.6
    if (dd >= minD) continue
    const push = (minD - dd) / 2
    const ux = dd > 0.01 ? dx / dd : (i % 2 ? 1 : -1)
    const uy = dd > 0.01 ? dy / dd : 0.5
    if (p.id !== b.owner && p.id !== b.to) { p.tx -= ux * push; p.ty -= uy * push }
    if (q.id !== b.owner && q.id !== b.to) { q.tx += ux * push; q.ty += uy * push }
  }
  if (LIVE.backLine && !L.dead && b.owner != null) {
    const ds = 1 - L.poss, ow = L.byId[b.owner]
    if (ow && ow.side === L.poss) {
      const line = L.players.filter((p) => p.side === ds && !p.gk && p.stun <= 0 && (p.slot === 'CB' || p.slot === 'LB' || p.slot === 'RB'))
      const free = line.filter((p) => { if (Math.hypot(p.tx - ow.x, p.ty - ow.y) < 4) return false; const q = TS?.duty[p.id]; const a = q && q.k === 'mark' ? L.byId[q.a] : null; p._deep = !!a && uOf(ds, a.x) < uOf(ds, p.tx) + 1 && !!a.run; return true }) // 공에 붙으러 나간 선수는 뺀다
      if (free.length >= 2) {
        const us = free.map((p) => uOf(ds, p.tx)).sort((x, y) => x - y)
        let lu = us.length % 2 ? us[(us.length - 1) / 2] : (us[us.length / 2 - 1] + us[us.length / 2]) / 2
        lu = Math.max(6, Math.min(lu, uOf(ds, ow.x) + 12)) // 공보다 한참 앞에 줄을 세우지 않는다
        for (const p of free) { const u = uOf(ds, p.tx); const nu = p._deep ? Math.min(u, lu + LIVE.backLine) : clamp(u, lu - LIVE.backLine, lu + LIVE.backLine); if (nu !== u) p.tx = ds === 0 ? nu : W - nu }
      }
    }
  }
  // ── 선수 이동 ──
  for (const p of L.players) {
    if (p.stun > 0.3) { p.vx *= 0.7; p.vy *= 0.7 }
    const dx = p.tx - p.x
    const dy = p.ty - p.y
    const d = Math.hypot(dx, dy)
    p.tired = clamp((p.tired ?? 0) + (p.sprint && !L.dead ? LIVE.tire * (p.hard ? LIVE.pressTire : 1) * (1.6 - (p.sta ?? 70) / 100) : -LIVE.rest) * dt, 0, 0.22)
    p.hard = false
    // 복귀: 공이 없는 팀 선수가 자기 골문 쪽으로 돌아갈 때는 걷지 않는다 (걸어서는 공이 전진하는 속도를 못 따라가 수비 블록이 늘 10m 넘게 늦었다)
    const back = !p.sprint && !L.dead && p.side !== L.poss && !p.gk ? clamp(((p.x - p.tx) * dirOf(p.side) - 2) / 8, 0, 1) : 0
    if (p.hurt) p.sprint = false // 다친 채 남은 선수: 절뚝이며 자리만 지킨다 (전력 질주·압박을 못 한다)
    const top = p.pace * (p.hurt ? 0.55 : 1) * (p.sprint ? 1 : (LIVE.stroll && !back && p.id !== b.owner ? clamp(0.28 + (d / 14) * 0.34, 0.28, 0.62) : 0.62) + 0.22 * back) * (p.id === b.owner ? (LIVE.chase && !p.gk ? 0.95 * (0.8 + 0.2 * clamp((p.tech - 40) / 55, 0, 1)) : 0.86) * (p.sprint ? 1 : LIVE.gates && !p.gk ? LIVE.carry + (1 - LIVE.carry) * (p.openK ?? 0) : LIVE.carry) : 1) * (p.gk ? 0.8 : 1) * (1 - p.tired)
    const want = Math.min(top, d * 2.6)
    const wx = d > 0.05 ? (dx / d) * want : 0
    const wy = d > 0.05 ? (dy / d) * want : 0
    const acc = clamp(dt * 3.2, 0, 1)
    p.vx += (wx - p.vx) * acc
    p.vy += (wy - p.vy) * acc
    p.x = clamp(p.x + p.vx * dt, 0.5, W - 0.5)
    p.y = clamp(p.y + p.vy * dt, 0.5, H - 0.5)
  }

  // 같은 팀 선수끼리 몸이 겹치지 않게 살짝 밀어낸다
  for (let i = 0; i < L.players.length; i++) for (let j = i + 1; j < L.players.length; j++) {
    const p = L.players[i]
    const q = L.players[j]
    if (p.side !== q.side) continue
    const dx = q.x - p.x
    const dy = q.y - p.y
    const dd = Math.hypot(dx, dy)
    if (dd >= 0.9) continue
    const k = (0.9 - dd) / 2
    const ux = dd > 0.01 ? dx / dd : 1
    const uy = dd > 0.01 ? dy / dd : 0
    if (p.id !== b.owner) { p.x = clamp(p.x - ux * k, 0.5, W - 0.5); p.y = clamp(p.y - uy * k, 0.5, H - 0.5) }
    if (q.id !== b.owner) { q.x = clamp(q.x + ux * k, 0.5, W - 0.5); q.y = clamp(q.y + uy * k, 0.5, H - 0.5) }
  }
  // ── 공 ──
  if (L.dead) return L
  if (b.owner) {
    const o = L.byId[b.owner]
    const sp = Math.hypot(o.vx, o.vy)
    const dir = dirOf(o.side)
    b.x = o.x + (sp > 0.5 ? (o.vx / sp) * 0.8 : dir * 0.8)
    b.y = o.y + (sp > 0.5 ? (o.vy / sp) * 0.8 : 0)
    b.z = 0; b.vx = o.vx; b.vy = o.vy; b.vz = 0
  } else {
    const bx0 = b.x, by0 = b.y
    b.x += b.vx * dt
    b.y += b.vy * dt
    // 빠른 공이 한 틱 사이에 선수를 그냥 지나쳐 버리지 않게, 이번 틱에 공이 지나간 선분과의 거리로 닿았는지 본다
    const swept = (p) => { const vx = b.x - bx0, vy = b.y - by0; const k = clamp(((p.x - bx0) * vx + (p.y - by0) * vy) / Math.max(1e-6, vx * vx + vy * vy), 0, 1); return Math.hypot(p.x - bx0 - vx * k, p.y - by0 - vy * k) }
    if (b.z > 0 || b.vz > 0) { b.vz -= 9.8 * dt; b.z += b.vz * dt; if (b.z <= 0) { b.z = 0; b.vz = b.vz < -3 ? -b.vz * 0.35 : 0; const k = L.shot && LIVE.saveAtGk ? 1 : b.soft ? 0.42 : 0.75; b.vx *= k; b.vy *= k } }
    else if (!(L.shot && LIVE.saveAtGk)) { const f = Math.pow(0.55, dt); b.vx *= f; b.vy *= f } // 슛은 결과가 날 때까지 힘을 잃지 않는다 (먼 슛이 골키퍼 몇 걸음 앞에서 멈춘 채 '선방'이 되지 않게)
    // 슛 결과
    if (L.shot && L.t >= L.shot.at) { finishShot(L); return L }
    // 오프사이드 깃발
    if (L.pendingOff && L.t >= L.pendingOff.at) { const o = L.pendingOff; L.pendingOff = null; restart(L, 'fk', o.side, o.spot); return L }
    // 공 잡기: 닿은 선수들 가운데 한 명 (둘이 다투면 능력치로)
    if (!L.shot && !(L.outUntil && L.t < L.outUntil)) {
      // 막 발을 떠난 공: 옆에 붙어 있다는 것만으로 끊지는 못한다 — 공이 가는 길 위에 발이 있어야 한다 (압박받는 짧은 패스가 차자마자 끊기던 문제)
      const fresh = LIVE.passFree && b.from && L.t - (b.kickT ?? -9) < 0.3 ? L.byId[b.from]?.side : -1
      const near = L.players.filter((p) => p.noTouch <= 0 && p.stun <= 0 && b.z < (p.gk && inBox(1 - p.side, p.x, p.y) ? 2.5 : 1.9) && swept(p) < (p.gk ? 1.5 : fresh >= 0 && p.side !== fresh ? 0.5 : 1.05))
      if (near.length) {
        let win = near[0]
        if (near.length > 1) {
          const ws = near.map((p) => Math.max(5, (b.z > 1 ? p.aerial ?? p.tackle : p.tech) - 40) * (p.id === b.to ? 1.5 * clamp(1 + ((b.q ?? 72) - 72) / 50, 0.6, 1.6) : 1) / (0.4 + swept(p)))
          let r = rng.random() * ws.reduce((a, c) => a + c, 0)
          for (let i = 0; i < near.length; i++) { r -= ws[i]; if (r <= 0) { win = near[i]; break } }
        }
        const from = b.from ? L.byId[b.from] : null
        if (from && from.side === win.side && from.id !== win.id) L.stats[win.side].passOk++
        if (from && from.side !== win.side) {
          L.events.push({ t: L.t, type: 'intercept', side: win.side, p: win.id })
          turnover(L, win.side)
          if (!win.gk && b.z < 1 && Math.min(win.y, H - win.y) < 17 && rng.random() < 0.45 * LIVE.throwOut) { sideOut(L, win); return L } // 옆줄 근처에서 발끝으로 끊은 공은 밖으로 흐른다 → 스로인
          // 자기 박스 안에서 끊은 공은 자주 골라인 밖으로 나간다 (측면에서 올라온 공이면 더)
          if (!win.gk && inBox(from.side, win.x, win.y)) {
            const recent = L.t - (L.lastCorner ?? -99) < 7 // 방금 코너킥이었으면 다시 주지 않는다
            if (!recent && rng.random() < (Math.abs(from.y - H / 2) > 14 ? 0.38 : 0.2)) { deflectOut(L, win); return L }
            if (b.z > 0.8 || rng.random() < 0.5) { const hd = b.z > 0.8; b.owner = win.id; act(L, win, { kind: 'clear', short: hd }); return L } // 머리·발로 멀리 걷어낸다
          }
        }
        // 박스 안에서 뜬 공을 공격수가 따내면 바로 헤더
        win.recvFrom = from && from.side === win.side && from.id !== win.id ? from.id : null
        win.gotAt = L.t
        if (from && from.side === win.side && uOf(win.side, win.x) > 40 && nearOppDist(L, win) < 3.5) {
          const dw = dirOf(win.side)
          const c3 = L.players.filter((p) => p.side === win.side && !p.gk && p.id !== win.id && p.id !== from.id && p.pos !== 'DF' && dist(p, win) < 17 && (p.x - win.x) * dw < 4 && !p.run).sort((p, q) => dist(p, win) - dist(q, win))[0]
          if (c3 && rng.random() < 0.55) { c3.run = true; c3.runT = 2.2; c3.early = false; c3.third = { for: win.id, until: L.t + 2.6 } }
        }
        // 압박 탈출: 둘 이상이 달려든 압박 속에서 앞으로 나가는 패스가 연결되면, 몇 초 동안 수비가 정리되지 않은 틈을 빠르게 찌른다
        if (from && from.side === win.side && (L.pressN ?? 0) >= 2 && (win.x - from.x) * dirOf(win.side) > 9) { L.brk = { side: win.side, until: L.t + 4 }; L.trig = null; L.events.push({ t: L.t, type: 'escape', side: win.side }) }
        L.pressN = 0
        if (b.z > 1 && !win.gk && inBox(win.side, win.x, win.y) && from && from.side === win.side && (Math.hypot(goalX(win.side) - win.x, H / 2 - win.y) < LIVE.headAt || rng.random() < LIVE.headFar)) { b.owner = win.id; act(L, win, { kind: 'shoot', xg: headXg(L, win), head: true }); return L }
        b.owner = win.id; b.to = null; b.loft = false; b.z = 0
        if (!win.gk && from && from.side === win.side && nearOppDist(L, win) < 2.3 && rng.random() < clamp((80 - (win.calm ?? 70)) / 200, 0, 0.22)) {
          const dd = dirOf(win.side)
          b.owner = null; b.to = null; b.from = win.id; b.vx = -dd * 2 + (rng.random() - 0.5) * 6; b.vy = (rng.random() - 0.5) * 7; b.vz = 0; win.noTouch = 0.5
          L.trig = { side: 1 - win.side, until: L.t + 2.2, why: 'touch' }
          L.events.push({ t: L.t, type: 'heavy', side: win.side, p: win.id })
          return L
        }
        win.think = inBox(win.side, win.x, win.y) ? 0.12 : LIVE.gates && !win.gk ? 0.16 : LIVE.hold * (LIVE.quick ? lerp(0.3, 1.0, rng.random()) * (nearOppDist(L, win) < 2.5 ? 0.4 : nearOppDist(L, win) < 5 ? 0.7 : clamp(1 + ((win.vision ?? 70) - 72) / 60, 0.85, 1.25)) : lerp(0.45, 1.0, rng.random()) * (nearOppDist(L, win) < 2.5 ? 0.6 : 1)) * (b.from && from && from.side !== win.side ? 1.2 : 1) // 박스 안에서는 바로 때리거나 내준다
        win.drib = null
        win.prAt = null
        if (LIVE.gates) win.hold = 0
        if (LIVE.firstMove && !LIVE.gates && !win.gk && !inBox(win.side, win.x, win.y)) {
          const dd = dirOf(win.side), o = nearest(L, 1 - win.side, win), od = o ? Math.max(0.5, dist(o, win)) : 99
          if (od < 3.5) win.drib = { x: clamp(win.x + ((win.x - o.x) / od) * 3, 2, W - 2), y: clamp(win.y + ((win.y - o.y) / od) * 3, 3, H - 3) } // 붙은 수비 반대쪽으로 첫 터치
          else { let ay = 0, blocked = false; for (const q of L.players) if (q.side !== win.side) { const dx = (q.x - win.x) * dd; if (dx > 0 && dx < 9 && Math.abs(q.y - win.y) < 5) { ay += (win.y - q.y > 0 ? 1 : -1) * (9 - dx); if (dx < 5 && Math.abs(q.y - win.y) < 2.5) blocked = true } }
            win.drib = { x: clamp(win.x + dd * (blocked ? 1.5 : 5), 2, W - 2), y: clamp(win.y + clamp(ay, -5, 5), 3, H - 3) } }
          { let ahead = 0; for (const q of L.players) if (q.side !== win.side && !q.gk) { const dx = (q.x - win.x) * dd; if (dx > -1 && dx < 22 && Math.abs(q.y - win.y) < 11) ahead++ }
            if (ahead === 0 && uOf(win.side, win.x) > 45) { win.drib = { x: clamp(win.x + dd * 14, 2, W - 2), y: clamp(win.y + (H / 2 - win.y) * 0.35, 3, H - 3) }; win.think = Math.min(win.think, 0.7); win.burst = L.t + 3; win.hold = 0 } // 앞이 뚫렸다: 기다리지 않고 골문으로 내달린다
            else win.hold = L.t + win.think } // 앞이 비었으면 몰고 나간다 · 막혔으면 옆으로 비킨다
        }
        L.pendingOff = null
      }
    }
    // 밖으로 나간 공
    if (!b.owner && !L.shot) {
      const last = b.from ? L.byId[b.from].side : L.poss
      if (b.y < 0 || b.y > H) restart(L, 'throw', 1 - last, { x: clamp(b.x, 1, W - 1), y: b.y < 0 ? 0.4 : H - 0.4 })
      else if (b.x < 0 || b.x > W) {
        const atGoalOf = b.x < 0 ? 0 : 1 // 그 골문을 지키는 팀
        if (last === atGoalOf) { L.stats[1 - atGoalOf].corners++; restart(L, 'corner', 1 - atGoalOf, { x: b.x < 0 ? 0.5 : W - 0.5, y: b.y < H / 2 ? 0.5 : H - 0.5 }) }
        else restart(L, 'goalkick', atGoalOf, { x: b.x < 0 ? 5.5 : W - 5.5, y: H / 2 + (b.y < H / 2 ? -7 : 7) })
      }
    }
  }
  return L
}

/** 수비가 건드린 공이 자기 골라인 밖으로 흘러 나간다 → 코너킥 (공이 실제로 나간 뒤에 선언된다 — 공중에 있는 공이 갑자기 코너로 옮겨지지 않게) */
function deflectOut(L, by) {
  const b = L.ball
  if (LIVE.deflectAt && Math.hypot(by.x - b.x, by.y - b.y) > 0.8) { b.x = by.x; b.y = by.y } // 공은 맞은 선수의 자리에서 꺾인다 (아무도 없는 데서 꺾이지 않게)
  const gx = by.side === 0 ? 0 : W // 그 선수가 지키는 골라인
  const sy = b.y < H / 2 ? -1 : 1
  const ty = clamp(b.y + sy * (5 + Math.abs(b.y - H / 2) * 0.3), 1, H - 1)
  const tyOut = Math.abs(ty - H / 2) < 5.5 ? H / 2 + sy * 6.5 : ty // 골문 안으로는 가지 않는다
  const dx = gx + (by.side === 0 ? -2 : 2) - b.x
  const dy = tyOut - b.y
  const dd = Math.max(0.5, Math.hypot(dx, dy))
  b.owner = null; b.to = null; b.from = by.id; b.loft = false
  b.vx = (dx / dd) * 15; b.vy = (dy / dd) * 15; b.z = Math.max(b.z, 0.4); b.vz = 2.5
  L.outUntil = L.t + 2 // 나갈 때까지 아무도 잡지 않는다
}

/** 옆줄 근처에서 건드린 공이 터치라인 밖으로 흘러 나간다 → 상대 스로인 */
function sideOut(L, by) {
  const b = L.ball
  if (Math.hypot(by.x - b.x, by.y - b.y) > 0.8) { b.x = by.x; b.y = by.y }
  const sy = b.y < H / 2 ? -1 : 1
  b.owner = null; b.to = null; b.from = by.id; b.loft = false
  b.vx = dirOf(by.side) * 5; b.vy = sy * 13; b.z = Math.max(b.z, 0.2); b.vz = 1.5
  L.outUntil = L.t + 2
}

function finishShot(L) {
  const s = L.shot
  const b = L.ball
  const rng = L.rng
  L.shot = null
  L.events.push({ t: L.t, type: 'result', res: s.res, side: s.side, p: s.p, xg: s.xg, d: s.d, assist: s.assist, head: s.head, sp: s.sp }) // 경기 엔진이 기록에 쓴다
  const dfn = 1 - s.side
  const gk = L.players.find((p) => p.side === dfn && p.gk)
  if (s.res === 'goal') {
    L.score[s.side]++
    L.stats[s.side].goals++
    L.events.push({ t: L.t, type: 'goal', side: s.side, p: s.p, clock: L.clock })
    restart(L, 'kickoff', dfn, { x: W / 2, y: H / 2 })
  } else if (s.res === 'save') {
    L.events.push({ t: L.t, type: 'save', side: dfn, p: gk?.id })
    if (LIVE.saveAtGk && s.end) { b.x = clamp(s.end.x, 0.3, W - 0.3); b.y = s.end.y } // 공은 막힌 자리에 있다 (한 걸음 사이에 지나쳐 간 만큼 되돌린다)
    if (rng.random() < 0.55 && gk) { b.owner = gk.id; b.vx = b.vy = b.vz = 0; b.z = 0; b.from = null; gk.x = clamp(b.x, 0.6, W - 0.6); gk.y = b.y; gk.think = 1.6 }
    else if (rng.random() < (L.t - (L.lastCorner ?? -99) < 12 ? 0.25 : 0.7)) { if (gk) deflectOut(L, gk); else restart(L, 'goalkick', dfn, { x: dfn === 0 ? 5.5 : W - 5.5, y: H / 2 + 7 }) }
    else { b.vx = -b.vx * 0.3 + (rng.random() - 0.5) * 8; b.vy = (rng.random() - 0.5) * 14; b.vz = 3; b.from = gk?.id ?? null } // 쳐낸 공이 흐른다
  } else if (s.res === 'block') {
    L.events.push({ t: L.t, type: 'block', side: dfn })
    const blk = s.blocker ? L.byId[s.blocker] : null
    if (blk) { b.x = blk.x; b.y = blk.y } // 막은 선수의 몸에 맞았다
    if (rng.random() < (L.t - (L.lastCorner ?? -99) < 7 ? 0.2 : 0.55)) { deflectOut(L, blk || nearest(L, dfn, b) || gk) }
    else { b.vx = -b.vx * 0.25 + (rng.random() - 0.5) * 6; b.vy = (rng.random() - 0.5) * 12; b.vz = 2; b.z = 0.3; b.from = null }
  } else restart(L, 'goalkick', dfn, { x: dfn === 0 ? 5.5 : W - 5.5, y: H / 2 + (b.y < H / 2 ? -7 : 7) })
}

/** 페널티킥은 직접 차기 화면과 같은 확률(약 76%)로 정한다 — 멈춘 공 처리에서 불린다 */
export function resolvePen(L, forced = null) {
  const d = L.dead
  if (!d || d.type !== 'pen') return null
  const tk = L.byId[d.taker]
  const gk = L.players.find((p) => p.side !== d.side && p.gk)
  const p = clamp(0.76 + ((tk?.finish ?? 72) - 75) / 250 - ((gk?.pkSave ?? gk?.keep ?? 72) - 75) / 300, 0.6, 0.9)
  const r = L.rng.random()
  const res = forced || (r < p ? 'goal' : r < p + (1 - p) * 0.7 ? 'save' : 'miss')
  L.stats[d.side].shots++
  if (res !== 'miss') L.stats[d.side].on++
  L.events.push({ t: L.t, type: 'shot', side: d.side, p: d.taker, res, pen: true, xg: p })
  L.dead = null
  if (res === 'goal') { L.score[d.side]++; L.stats[d.side].goals++; L.events.push({ t: L.t, type: 'goal', side: d.side, p: d.taker, pen: true, clock: L.clock }); restart(L, 'kickoff', 1 - d.side, { x: W / 2, y: H / 2 }) }
  else restart(L, 'goalkick', 1 - d.side, { x: d.side === 0 ? W - 5.5 : 5.5, y: H / 2 + 7 })
  return res
}

/** 후반 시작: 원정이 킥오프 */
export function secondHalf(L) { L.half = 2; L.events.push({ t: L.t, type: 'half' }); restart(L, 'kickoff', 1, { x: W / 2, y: H / 2 }) }

/** 한 경기를 끝까지 돌린다 (화면 없이) */
export function runLive(L, onFrame = null) {
  const half = LIVE.playSeconds / 2
  let guard = 0
  while (L.clock < LIVE.playSeconds && guard++ < 60000) {
    if (L.dead && L.dead.type === 'pen' && L.dead.wait > 1.8) resolvePen(L)
    if (L.half === 1 && L.clock >= half) secondHalf(L)
    stepLive(L)
    if (onFrame) onFrame(L)
  }
  return L
}
