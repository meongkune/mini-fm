// 팀 판단: 선수 각자가 따로 정하던 것(누가 누구를 맡나)을 팀이 한 번에 정한다
//   0.25초마다(공 주인이 바뀌면 바로) 다시 본다. 결과는 L.team에 평범한 객체로 둔다 — 장면 저장·이어 하기에 그대로 실린다
//   난수를 쓰지 않는다: 같은 경기 상태면 같은 판단
//   설계는 open-football(Apache-2.0)의 teamplay(소유 판정 하나 · 국면 · 계획 값 · 임무 배정)를 본떴다

const W = 105
const H = 68

/** 국면 8가지 — 공 있을 때 4, 없을 때 4 */
export type Phase =
  | 'buildUp' // 자기 진영에서 풀어 나온다
  | 'progression' // 가운데를 넘어간다
  | 'attack' // 상대 골문 앞 3분의 1
  | 'attackTransition' // 막 빼앗았다
  | 'defTransition' // 막 잃었다
  | 'highPress' // 상대 진영에서 막는다
  | 'midBlock' // 가운데에서 기다린다
  | 'lowBlock' // 자기 골문 앞에 내려앉는다

/** 감독이 고른 값(0~1). 화면의 전술 값에서 만든다 */
export interface Plan {
  blockHeight: number // 수비 블록 높이
  press: number // 압박 빈도
  compact: number // 앞뒤 간격(1 = 촘촘)
  width: number // 공격 폭
  tempo: number
  direct: number // 패스 길이·직선성
  commit: number // 공격에 싣는 인원
}

export type DutyKind = 'press' | 'cover' | 'mark' | 'zone'
export interface Duty { k: DutyKind; a?: string | number; since: number }

export interface TeamState {
  at: number // 마지막으로 판단한 시각
  poss: number // 공 소유 팀(주인 없는 공은 마지막에 가졌던 팀)
  flipAt: number // 소유가 넘어간 시각 (멈춘 공으로 넘어간 것은 전환으로 치지 않는다: -99)
  phase: [Phase, Phase]
  plan: [Plan, Plan]
  duty: Record<string, Duty> // 수비 팀 선수 id → 임무
  free: number // 진단: 골문 앞에서 아무도 맡지 못한 공격수 수
}

interface P { id: string | number; side: number; x: number; y: number; gk?: boolean; pos: string; slot: string; stun: number; run?: boolean; posn?: number; tackle?: number }
interface LiveLike { t: number; poss: number; dead: unknown; players: P[]; byId: Record<string, P>; ball: { x: number; y: number; owner: string | number | null; to: string | number | null }; anchors: Record<string, { x: number; y: number }>; tactics: any[]; team?: TeamState }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const uOf = (side: number, x: number) => (side === 0 ? x : W - x)
const tt = (L: LiveLike, side: number) => L.tactics?.[side]?.T || L.tactics?.[side] || {}

/** 전술 값(0~100) → 계획 값(0~1) */
export function planOf(T: any): Plan {
  const line = (T.line ?? 50) / 100
  return {
    blockHeight: line,
    press: (T.press ?? 50) / 100,
    compact: clamp(0.5 + (0.5 - line) * 0.7 + (T.approach === 'counter' ? 0.15 : 0), 0, 1), // 내려앉을수록 촘촘
    width: (T.width ?? 50) / 100,
    tempo: (T.tempo ?? 50) / 100,
    direct: (T.passing ?? 50) / 100,
    commit: (T.mentality ?? 50) / 100,
  }
}

/** 전환으로 보는 시간(초): 빠르게 치고 나가는 팀·역압박하는 팀일수록 길다 */
const transitionT = (pl: Plan) => 2.4 + pl.press * 1.2 + pl.direct * 0.8

function phaseOf(L: LiveLike, side: number, S: TeamState): Phase {
  const pl = S.plan[side]
  const fresh = L.t - S.flipAt < transitionT(pl)
  const u = uOf(side, L.ball.x) // 자기 골문에서 공까지
  if (S.poss === side) {
    if (fresh) return 'attackTransition'
    return u < 38 ? 'buildUp' : u < 70 ? 'progression' : 'attack'
  }
  if (fresh) return 'defTransition'
  const engage = 105 - clamp(68 - pl.blockHeight * 60, 14, 60) // 여기보다 공이 가까워지면 막으러 나간다 (live.js의 engageU와 같은 선)
  if (u < 36) return 'lowBlock'
  if (u > 66 && u <= engage + 6 && pl.blockHeight >= 0.55) return 'highPress'
  return pl.blockHeight < 0.3 && u < 58 ? 'lowBlock' : 'midBlock'
}

/** 선수가 계획을 얼마나 따르나(0.6~1). 지금은 위치 선정만 — 판단·팀워크·활동량 능력치가 붙으면 여기에 넣는다 */
export const adherence = (p: { posn?: number }) => clamp(0.6 + ((p.posn ?? 70) - 50) / 100, 0.6, 1)

/**
 * 수비 임무 배정
 *  압박 1: 공에 가장 가까운 선수(공보다 골문 쪽에 있는 선수 우선)
 *  전담: 골문 가까이 들어온 상대를 위험한 순서대로 한 명씩. 지금 맡고 있는 선수가 계속 맡기 쉽다(자주 안 바뀌게)
 *  나머지는 구역(자기 자리)
 */
function assign(L: LiveLike, S: TeamState): void {
  const atk = S.poss
  const ds = 1 - atk
  const prev = S.duty
  const duty: Record<string, Duty> = {}
  for (const id in prev) if (L.byId[id] && L.byId[id].side === atk) duty[id] = prev[id] // 공을 가진 팀의 옛 임무는 남겨 둔다 — 공이 금방 다시 넘어오면 맡던 상대를 그대로 맡는다
  S.free = 0
  if (L.dead) { S.duty = {}; return }
  const b = L.ball
  const dirA = atk === 0 ? 1 : -1 // 공격 방향
  const keep = (id: string | number, k: DutyKind, a?: string | number): Duty => { const q = prev[id]; return { k, a, since: q && q.k === k && q.a === a ? q.since : L.t } }
  const defs = L.players.filter((p) => p.side === ds && !p.gk && p.stun <= 0 && (p.pos === 'DF' || p.pos === 'MF'))
  const all = L.players.filter((p) => p.side === ds && !p.gk && p.stun <= 0)
  // 압박
  let presser: P | null = null
  let pd = 1e9
  for (const p of all) { const d = Math.hypot(p.x - b.x, p.y - b.y) + ((p.x - b.x) * dirA < -1.5 ? 6 : 0) - (prev[p.id]?.k === 'press' ? 1.5 : 0); if (d < pd) { pd = d; presser = p } }
  if (presser) duty[presser.id] = keep(presser.id, 'press')
  // 수비 줄 높이(뒤에서 두 번째 수비수의 자리)
  const us = defs.filter((p) => p.pos === 'DF').map((p) => uOf(ds, L.anchors[p.id]?.x ?? p.x)).sort((x, y) => x - y)
  const lineU = us[1] ?? us[0] ?? 25
  // 위험한 상대부터
  const atts = L.players.filter((a) => a.side === atk && !a.gk && a.id !== b.owner).map((a) => {
    const du = uOf(ds, a.x)
    const nearBall = Math.hypot(a.x - b.x, a.y - b.y) < 18
    const central = 1 - Math.min(1, Math.abs(a.y - H / 2) / 30)
    const threat = clamp(1 - du / 55, 0, 1) * (0.7 + 0.3 * central) + (a.run ? 0.25 : 0) + (nearBall ? 0.12 : 0) + (a.pos === 'FW' ? 0.12 : 0) + (a.id === b.to ? 0.2 : 0)
    return { a, du, threat }
  }).filter((q) => q.du < 46 || (q.du < 60 && Math.hypot(q.a.x - b.x, q.a.y - b.y) < 16)).sort((x, y) => y.threat - x.threat || (String(x.a.id) < String(y.a.id) ? -1 : 1))
  const used = new Set<string | number>(presser ? [presser.id] : [])
  // 맡던 선수가 아직 따라갈 만하면 그대로 둔다 (임무가 0.25초마다 바뀌면 아무도 끝까지 따라붙지 못한다)
  const holder: Record<string, P> = {}
  for (const p of defs) { const q = prev[p.id]; if (q && q.k === 'mark' && q.a != null && !used.has(p.id)) holder[String(q.a)] = p }
  for (const { a, du } of atts) {
    let best: P | null = null
    let bc = 1e9
    const inc = holder[String(a.id)]
    if (inc && !used.has(inc.id)) {
      const an = L.anchors[inc.id] || inc
      const dNow = Math.hypot(a.x - inc.x, a.y - inc.y)
      const pulled = Math.hypot(a.x - an.x, a.y - an.y) // 자기 자리에서 얼마나 끌려 나왔나
      const wide = inc.slot === 'LB' || inc.slot === 'RB' || inc.slot === 'LWB' || inc.slot === 'RWB'
      const lim = inc.pos === 'DF' ? (wide ? 24 : du < 30 ? 20 : 15) : du < 30 ? 16 : 12
      if (dNow < 12 && pulled < lim && !(inc.pos === 'DF' && du - lineU > 13)) { used.add(inc.id); duty[inc.id] = keep(inc.id, 'mark', a.id); continue }
    }
    for (const p of defs) {
      if (used.has(p.id)) continue
      const an = L.anchors[p.id] || p
      const wide = p.slot === 'LB' || p.slot === 'RB' || p.slot === 'LWB' || p.slot === 'RWB'
      const ballSide = wide && Math.sign(b.y - H / 2) === Math.sign(an.y - H / 2)
      const d0 = Math.min(Math.hypot(a.x - an.x, a.y - an.y), Math.hypot(a.x - p.x, a.y - p.y) + 1)
      const reach = p.pos === 'DF' ? (ballSide ? 20 : du < 30 ? 14 : 11) : du < 30 ? 11 : 8
      if (d0 > reach) continue
      let c = d0
      if (prev[p.id]?.k === 'mark' && prev[p.id].a === a.id) c -= 4 // 맡던 선수가 계속 맡는다
      if (p.pos === 'DF') {
        const ahead = du - lineU // 수비 줄보다 앞에 있는 상대를 맡으면 줄에서 끌려 나온다
        if (ahead > 6) c += (ahead - 6) * 1.1
        if (!wide) c += Math.max(0, Math.abs(a.y - an.y) - 10) * 0.6 // 센터백은 옆으로 멀리 끌려가지 않는다
      } else if (du < lineU - 2) c += 3 // 수비 줄 뒤로 들어간 상대는 수비수 몫
      if (c < bc) { bc = c; best = p }
    }
    if (best) { used.add(best.id); duty[best.id] = keep(best.id, 'mark', a.id) }
    else if (du < 30) S.free++
  }
  for (const p of all) if (!duty[p.id]) duty[p.id] = keep(p.id, 'zone')
  S.duty = duty
}

/** 매 걸음 부른다. 0.25초가 지났거나 공 소유가 바뀌었을 때만 다시 판단한다 */
export function updateTeam(L: LiveLike): TeamState {
  let S = L.team
  if (!S) S = L.team = { at: -1, poss: L.poss, flipAt: -99, phase: ['buildUp', 'midBlock'], plan: [planOf(tt(L, 0)), planOf(tt(L, 1))], duty: {}, free: 0 }
  const flipped = S.poss !== L.poss
  if (flipped) { S.flipAt = L.dead ? -99 : L.t; S.poss = L.poss }
  if (!flipped && S.at >= 0 && L.t - S.at < 0.25 - 1e-6) return S
  S.at = L.t
  S.plan = [planOf(tt(L, 0)), planOf(tt(L, 1))]
  S.phase = [phaseOf(L, 0, S), phaseOf(L, 1, S)]
  assign(L, S)
  return S
}

/** 그 선수의 전담 상대(없으면 null) */
export function markOf(L: LiveLike, p: P): P | null {
  const q = L.team?.duty[p.id]
  if (!q || q.k !== 'mark' || q.a == null) return null
  const a = L.byId[q.a]
  return a && a.id !== L.ball.owner ? a : null
}
