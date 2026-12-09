// 홈구장: 네 면 스탠드(0~3층·지붕) + 조명탑 + 전광판 + 상태(노후도) + 공사 목록.
//   새 게임은 어떤 구단이든 작은 구장에서 시작해 돈을 모아 증축한다.
//   ref = 이 구단의 실제 구장 수용 인원 = 팬 수요의 크기 (좌석을 이보다 많이 지어도 다 차지 않는다)
//   예전 세이브는 실제 구장 그대로(손해 없이) 이어 간다.

/** 네 면: N·S는 터치라인 쪽 긴 스탠드, E·W는 골대 뒤 짧은 스탠드 */
export const SIDES = [
  ['N', '북쪽 메인 스탠드', 'long'],
  ['S', '남쪽 스탠드', 'long'],
  ['E', '동쪽 골대 뒤', 'end'],
  ['W', '서쪽 골대 뒤', 'end'],
]
export const MAX_TIERS = 3
/** 한 층 좌석 수 */
export const PER_TIER = { long: 7000, end: 4200 }
const kindOf = (side) => SIDES.find(([k]) => k === side)?.[2] || 'long'
const nameOf = (side) => SIDES.find(([k]) => k === side)?.[1] || side
const r1 = (v) => Math.round(v * 10) / 10
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/** 수용 인원 → 스탠드 층·지붕 (긴 쪽부터 한 층씩 올린다) — 예전 세이브·다른 구단 모양 짐작 */
export function layoutFromCap(cap = 20000) {
  const stands = Object.fromEntries(SIDES.map(([k]) => [k, { tiers: 1, roof: false }]))
  const total = () => SIDES.reduce((s, [k, , kind]) => s + stands[k].tiers * PER_TIER[kind], 0)
  const order = ['N', 'S', 'E', 'W']
  let guard = 0
  while (total() < cap * 0.97 && guard++ < 12) {
    const k = order.find((x) => stands[x].tiers < MAX_TIERS && stands[x].tiers === Math.min(...order.map((y) => stands[y].tiers)))
    if (!k) break
    stands[k].tiers++
  }
  for (const [k, , kind] of SIDES) stands[k].roof = cap >= 30000 || (kind === 'long' && cap >= 12000)
  return { stands, lights: cap >= 8000 ? 4 : 2, screen: cap >= 25000 }
}

/** 예전 세이브: 실제 구장 그대로, 실제 수용 인원을 좌석 수로 */
export const realStadium = (ref) => ({ v: 1, ref, real: true, ...layoutFromCap(ref), cond: 90, works: [], fund: 0 })

/** 새 게임: 어떤 구단이든 작은 구장 — 메인 스탠드(지붕) + 맞은편 1층 + 기본 조명, 골대 뒤는 빈 땅. 이사회가 첫 공사 자금을 준다 */
export function starterStadium(ref, base = 40) {
  return {
    v: 1, ref,
    stands: { N: { tiers: 1, roof: true }, S: { tiers: 1, roof: false }, E: { tiers: 0, roof: false }, W: { tiers: 0, roof: false } },
    lights: 2, screen: false, cond: 72, works: [],
    fund: r1(Math.max(8, base * 0.12)), // 이사회 구장 개발 기금 (구장 공사에만 쓴다)
  }
}

/** 지금 쓸 수 있는 좌석 (공사 중인 스탠드는 절반만 연다) */
export function seatsOf(m) {
  if (!m) return 0
  if (m.real && m.ref) return m.ref
  return SIDES.reduce((s, [k, , kind]) => {
    const busy = (m.works || []).some((w) => w.side === k && w.kind === 'tier')
    return s + Math.round(m.stands[k].tiers * PER_TIER[kind] * (busy ? 0.5 : 1))
  }, 0)
}
/** 다 지었을 때의 좌석 (공사 중 포함) */
export const fullSeatsOf = (m) => (m?.real && m.ref ? m.ref : SIDES.reduce((s, [k, , kind]) => s + m.stands[k].tiers * PER_TIER[kind], 0))

/** 각 스탠드 좌석 (3D·정보용) */
export function seatsBySide(model, cap) {
  const w = SIDES.map(([k, , kind]) => model.stands[k].tiers * PER_TIER[kind])
  const sum = w.reduce((a, b) => a + b, 0) || 1
  const total = model.real ? cap : sum
  return Object.fromEntries(SIDES.map(([k], i) => [k, Math.round((total * w[i]) / sum)]))
}

/** 내 구장 모델: 저장된 구성이 있으면 그것, 없으면 수용 인원으로 짐작 */
export const stadiumModel = (save, cap) => save?.stadium || layoutFromCap(cap)

// ── 효과 ──
/** 지붕 덮인 좌석 비율 → 비·추위에도 오는 관중 (지붕 없는 구장 −5%) */
const roofShare = (m) => { const all = fullSeatsOf(m) || 1; return SIDES.reduce((s, [k, , kind]) => s + (m.stands[k].roof ? m.stands[k].tiers * PER_TIER[kind] : 0), 0) / all }
/** 노후도: 60 아래로 떨어지면 관중이 줄어든다 (낡은 화장실·좌석·안전 문제) */
export const condK = (cond = 100) => (cond >= 60 ? 1 : 0.8 + (0.2 * cond) / 60)

/**
 * 관중: 팬 수요(실제 구장 크기 × 관중률) vs 좌석.
 *   att = 티켓·민심·성적으로 정한 관중률(gateModel). 반환 k = 예전 관중 수입 대비 배수(실제 구장 그대로면 1)
 */
export function crowdOf(m, att) {
  if (!m || m.real) { const ref = m?.ref || 0; return { seats: ref, demand: Math.round(ref * att), crowd: Math.round(ref * Math.min(1, att)), k: 1, sellout: att >= 1 } }
  const seats = seatsOf(m)
  const demand = Math.round(m.ref * att * (m.real ? 1 : 0.95 + 0.05 * roofShare(m)) * condK(m.cond))
  const crowd = Math.min(seats, demand)
  return { seats, demand, crowd, k: att > 0 ? crowd / (m.ref * att) : 0, sellout: demand >= seats }
}
/** 중계권: 조명이 부족하면 야간 경기 중계가 안 잡힌다 */
export const tvK = (m) => (!m || m.real ? 1 : m.lights >= 4 ? 1 : m.lights >= 2 ? 0.95 : 0.88)
/** 스폰서: 전광판 광고 */
export const sponsorK = (m) => (m?.screen && !m.real ? 1.04 : 1)
/** 운영비 중 구장 몫(1/4)은 좌석 수를 따른다 */
export const opsK = (m) => (!m || m.real ? 1 : 0.75 + 0.25 * (seatsOf(m) / Math.max(1, m.ref)))

// ── 공사 ──
const PRICE_SEAT = 0.0045 // €M / 좌석 (층이 높을수록 비싸다)

/** 할 수 있는 공사 목록: { key, kind, side?, title, what, cost, rounds, ok, why } */
export function upgradesOf(m) {
  if (!m || m.real) return [] // 예전 세이브: 실제 구장 그대로
  const busy = (side, kind) => (m.works || []).some((w) => (side ? w.side === side : true) && (!kind || w.kind === kind))
  const out = []
  for (const [k, name, kind] of SIDES) {
    const st = m.stands[k]
    if (st.tiers < MAX_TIERS) {
      const add = PER_TIER[kind]
      const cost = r1(add * PRICE_SEAT * (1 + 0.3 * st.tiers))
      out.push({ key: `tier-${k}`, kind: 'tier', side: k, title: st.tiers ? `${name} ${st.tiers + 1}층 증축` : `${name} 새로 짓기`, what: `좌석 +${add.toLocaleString()}석${st.tiers ? ' · 공사 중엔 이 스탠드 절반만 엽니다' : ''}`, cost, rounds: 4 + st.tiers * 2, ok: !busy(k), why: busy(k) ? '이 스탠드는 공사 중' : '' })
    }
    if (st.tiers > 0 && !st.roof) {
      const cost = r1((kind === 'long' ? 9 : 6) * (1 + 0.35 * (st.tiers - 1)))
      out.push({ key: `roof-${k}`, kind: 'roof', side: k, title: `${name} 지붕`, what: '궂은 날에도 관중이 덜 빠집니다 (지붕 없는 구장 관중 −5%까지)', cost, rounds: 3, ok: !busy(k), why: busy(k) ? '이 스탠드는 공사 중' : '' })
    }
  }
  if (m.lights < 4) out.push({ key: 'lights', kind: 'lights', title: m.lights ? '조명탑 4기로 교체' : '조명탑 설치', what: `야간 경기 중계가 잡혀 중계권 수입이 ${m.lights >= 2 ? '+5%' : '+12%'} (지금 −${m.lights >= 2 ? 5 : 12}%)`, cost: m.lights ? 7 : 11, rounds: 2, ok: !busy(null, 'lights'), why: busy(null, 'lights') ? '공사 중' : '' })
  if (!m.screen) out.push({ key: 'screen', kind: 'screen', title: '대형 전광판', what: '경기장 광고로 스폰서 수입 +4%', cost: 4, rounds: 2, ok: !busy(null, 'screen'), why: busy(null, 'screen') ? '공사 중' : '' })
  return out
}

/** 보수 비용: 낡은 만큼 × 좌석 수 */
export const repairCost = (m) => r1(Math.max(0.3, ((100 - (m?.cond ?? 100)) / 100) * fullSeatsOf(m) * 0.0007))

/** 공사 시작: 구장 기금부터 쓰고 모자라면 현금. → { stadium, fromFund, fromCash } | { error } */
export function startWork(m, key, cash) {
  const u = upgradesOf(m).find((x) => x.key === key)
  if (!u) return { error: '할 수 없는 공사입니다.' }
  if (!u.ok) return { error: u.why }
  const fromFund = Math.min(m.fund || 0, u.cost)
  const fromCash = r1(u.cost - fromFund)
  if (fromCash > 0 && (cash || 0) < fromCash) return { error: `돈이 모자랍니다 (현금 €${r1(cash || 0)}M · 필요 €${fromCash}M)` }
  const work = { key, kind: u.kind, side: u.side, title: u.title, left: u.rounds, total: u.rounds, cost: u.cost }
  return { stadium: { ...m, fund: r1((m.fund || 0) - fromFund), works: [...(m.works || []), work] }, fromFund, fromCash, work }
}

/** 한 라운드 지남: 공사 진행 · 홈경기마다 조금씩 낡음. → { stadium, done: [work] } */
export function tickStadium(m, { home = false } = {}) {
  if (!m) return { stadium: m, done: [] }
  const done = []
  const stands = Object.fromEntries(Object.entries(m.stands).map(([k, v]) => [k, { ...v }]))
  let { lights, screen } = m
  const works = []
  for (const w of m.works || []) {
    const left = w.left - 1
    if (left > 0) { works.push({ ...w, left }); continue }
    done.push(w)
    if (w.kind === 'tier') stands[w.side].tiers = Math.min(MAX_TIERS, stands[w.side].tiers + 1)
    if (w.kind === 'roof') stands[w.side].roof = true
    if (w.kind === 'lights') lights = 4
    if (w.kind === 'screen') screen = true
  }
  const cond = home && !m.real ? r1(clamp((m.cond ?? 100) - 0.6, 0, 100)) : m.cond
  return { stadium: { ...m, stands, lights, screen, works, cond }, done }
}

export const sideName = nameOf
export const sideKind = kindOf
