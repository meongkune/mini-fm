// 포지션별 세부 능력치: SportsAPI 레이더를 게임용으로 바꾼 값(rad·gk)이 있으면 그대로, 없으면 공격·수비·역할로 추정
import { playerOvrOf } from '../engine/engine.js'
import { roleOf } from '../engine/formation.js'

const FIELD = ['공격', '기술', '전술', '수비', '창의성']
const GK = ['선방', '예측', '빌드업', '공중볼']
const clamp = (v) => Math.max(30, Math.min(99, Math.round(v)))
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

// 역할별 성향 (추정용): [기술, 전술, 창의성] 보정
const BIAS = {
  ST: [0, -3, -2], LW: [3, -4, 2], RW: [3, -4, 2], AM: [3, 0, 5], CM: [2, 3, 1], DM: [-1, 5, -3],
  LM: [1, 0, 1], RM: [1, 0, 1], CB: [-5, 3, -8], LB: [-1, 1, -3], RB: [-1, 1, -3], LWB: [0, 0, -2], RWB: [0, 0, -2],
}
// 레이더 → 절대 척도 보정: [공격, 기술, 전술, 수비, 창의성]
const RAD_FW = [2, -1, -6, -20, -2]
const RAD_W = [0, 1, -6, -18, 0]
const RAD_FB = [-10, -5, -1, 0, -8]
const RAD_WB = [-6, -3, -2, -3, -5]
const RAD_SM = [-3, 0, -4, -10, -1]
const RAD_ROLE = {
  ST: RAD_FW, LW: RAD_W, RW: RAD_W, AM: [-3, 1, -3, -15, 2], LM: RAD_SM, RM: RAD_SM,
  CM: [-7, 0, 0, -6, -2], DM: [-12, -3, 1, 0, -7], LB: RAD_FB, RB: RAD_FB, LWB: RAD_WB, RWB: RAD_WB, CB: [-20, -9, 0, 2, -14],
}
// 포지션별로 카드에 보여줄 핵심 능력치
const KEY = {
  GK: ['선방', '예측', '공중볼'],
  CB: ['수비', '전술', '기술'], LB: ['수비', '공격', '전술'], RB: ['수비', '공격', '전술'], LWB: ['공격', '수비', '전술'], RWB: ['공격', '수비', '전술'],
  DM: ['수비', '전술', '기술'], CM: ['기술', '전술', '창의성'], AM: ['창의성', '기술', '공격'], LM: ['기술', '공격', '창의성'], RM: ['기술', '공격', '창의성'],
  LW: ['공격', '기술', '창의성'], RW: ['공격', '기술', '창의성'], ST: ['공격', '기술', '창의성'],
}

// 선수 객체마다 한 번만 계산 (경기 엔진이 1분마다 부른다)
const cache = new WeakMap()

/** 세부 능력치 → { labels, values, map(이름→값), est(추정 여부), gk } — 값은 30~99 (OVR과 같은 척도) */
export function attrsOf(p) {
  let c = cache.get(p)
  if (!c) { c = calcAttrs(p); cache.set(p, c) }
  return c
}
function calcAttrs(p) {
  const ovr = playerOvrOf(p)
  const role = roleOf(p)
  if (p.pos === 'GK' || role === 'GK') {
    const r = (k) => (hash(`${k}-${p.id}`) % 7) - 3
    const values = Array.isArray(p.gk) ? p.gk : [p.def, p.def - 1 + r('a'), ovr - 6 + r('b'), p.def - 2 + r('c')].map(clamp)
    return { labels: GK, values, map: Object.fromEntries(GK.map((l, i) => [l, values[i]])), est: !Array.isArray(p.gk), gk: true }
  }
  // SportsAPI 레이더는 '같은 포지션 안에서의 위치'다 (윙어의 수비 91 = 윙어 중 수비 기여 최상위).
  // 포지션별 기준을 더해 모든 포지션이 같은 척도가 되게 바꾼다 (예: 사카 수비 91 → 73, 홀란 수비 93 → 71)
  let values = Array.isArray(p.rad) ? p.rad.map((v, i) => clamp(v + (RAD_ROLE[role]?.[i] ?? 0))) : null
  if (!values) {
    const [t, ta, c] = BIAS[role] || [0, 0, 0]
    const r = (k) => (hash(`${k}-${p.id}`) % 5) - 2
    values = [p.att, ovr + t + r('t'), ovr + ta + r('ta'), p.def, ovr + c + r('c')].map(clamp)
  }
  return { labels: FIELD, values, map: Object.fromEntries(FIELD.map((l, i) => [l, values[i]])), est: !Array.isArray(p.rad), gk: false }
}

// ---------- 세부 능력치 3층 (실제 경기 기록 기반, 시험) ----------
// tools/kaggle_attrs.mjs가 계산한 '중심값과의 차이'(det, 추정 비트 detE)가 있으면 중심값 + 차이, 없으면 중심값(레이더 추정)
// 차이로 두기 때문에 시즌이 지나 공격·수비·레이더가 성장·노화하면 세부 능력치도 같이 움직인다
// 뒤의 4개(침투·운반·압박·투쟁심)는 '결과 능력치': 속도·활동량·공격성처럼 직접 잴 수 없는 능력을 그 능력이 남긴 기록으로 매긴다
export const DETAIL = ['결정력', '슈팅', '패스', '찬스 창출', '드리블', '크로스', '태클', '위치 선정', '공중볼', '안정성', '규율', '침투', '운반', '압박', '투쟁심']
export const DETAIL_GK = ['선방률', 'PK 선방', '빌드업']
const DETAIL_ANCHOR = {
  결정력: (a) => a.공격, 슈팅: (a) => a.공격, 패스: (a) => a.기술 * 0.6 + a.전술 * 0.4, '찬스 창출': (a) => a.창의성,
  드리블: (a) => a.기술, 크로스: (a) => (a.기술 + a.창의성) / 2, 태클: (a) => a.수비, '위치 선정': (a) => a.수비 * 0.5 + a.전술 * 0.5,
  공중볼: (a, p) => p.def * 0.45 + p.att * 0.35 + (p.sta ?? 70) * 0.2, 안정성: (a) => a.전술, 규율: (a) => a.전술,
  침투: (a) => a.공격, 운반: (a) => (a.기술 + a.공격) / 2, 압박: (a, p) => (a.수비 + (p.sta ?? 70)) / 2, 투쟁심: (a) => a.수비,
  선방률: (a) => a.선방, 'PK 선방': (a) => a.선방 - 4, 빌드업: (a) => a.빌드업,
}
// 포지션 성향: FM처럼 포지션마다 잘하는 능력과 못하는 능력이 갈리게 (1~20점 기준 목표 모양, 능력 80 이상 선수 평균 정도)
//   실제 기록은 '같은 포지션 안 백분위'라서 포지션 사이 차이는 레이더만으로는 약했다 — 센터백 결정력 10·스트라이커 태클 10처럼 모두가 만능형으로 보였다
//   포지션마다 평균은 그대로 두고 모양만 바꾼다(전체 수준·경기 밸런스 유지): 보정 = (목표 − 목표 평균) − (지금 − 지금 평균), 1점 = 3
//                결정 슈팅 패스 찬스 드리 크로 태클 위치 공중 안정 규율 침투 운반 압박 투쟁
const ROLE_SHAPE = {
  ST: { now: [14, 15, 13, 14, 13, 13, 10, 11, 13, 12, 13, 14, 14, 11, 10], want: [15, 15, 12, 12, 13, 10, 6, 8, 13, 12, 13, 15, 13, 11, 10] },
  W: { now: [15, 15, 14, 15, 15, 15, 11, 12, 13, 13, 14, 16, 15, 12, 10], want: [13, 13, 13, 14, 16, 14, 7, 8, 8, 12, 13, 15, 16, 12, 10] },
  AM: { now: [14, 14, 16, 16, 15, 14, 12, 12, 14, 14, 14, 13, 14, 13, 11], want: [13, 13, 15, 16, 15, 12, 7, 9, 8, 14, 13, 13, 14, 12, 10] },
  CM: { now: [14, 13, 15, 15, 14, 14, 14, 14, 14, 15, 15, 13, 14, 14, 13], want: [12, 13, 15, 14, 13, 11, 13, 13, 11, 15, 14, 12, 13, 14, 14] },
  DM: { now: [12, 10, 15, 13, 14, 11, 16, 16, 15, 16, 15, 10, 13, 15, 15], want: [8, 10, 15, 12, 11, 9, 15, 15, 13, 15, 14, 8, 11, 15, 15] },
  FB: { now: [13, 13, 14, 13, 13, 12, 14, 13, 13, 13, 14, 13, 13, 14, 14], want: [7, 8, 12, 11, 12, 14, 14, 13, 12, 13, 14, 11, 14, 14, 14] },
  CB: { now: [10, 10, 13, 11, 12, 11, 14, 13, 13, 14, 14, 10, 11, 13, 14], want: [6, 7, 12, 8, 9, 7, 15, 15, 16, 14, 14, 6, 9, 13, 15] },
}
const SHAPE_OF = { ST: 'ST', LW: 'W', RW: 'W', LM: 'W', RM: 'W', AM: 'AM', CM: 'CM', DM: 'DM', LB: 'FB', RB: 'FB', LWB: 'FB', RWB: 'FB', CB: 'CB' }
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const ROLE_SHIFT = Object.fromEntries(Object.entries(ROLE_SHAPE).map(([k, { now, want }]) => {
  const mn = mean(now), mw = mean(want)
  return [k, Object.fromEntries(DETAIL.map((l, i) => [l, 3 * ((want[i] - mw) - (now[i] - mn))]))]
}))
/** 세부 능력치 중심값: 그 항목과 가까운 레이더 값과 전체 수준의 반반 + 포지션 성향 (tools/kaggle_attrs.mjs도 같은 값을 기준으로 기울인다) */
export function detailBase(p, label) {
  const a = attrsOf(p)
  const m = a.map
  const level = a.gk ? (m.선방 + m.예측 + m.빌드업 + m.공중볼) / 4 : (m.공격 + m.기술 + m.전술 + m.수비 + m.창의성) / 5
  const shift = a.gk ? 0 : ROLE_SHIFT[SHAPE_OF[roleOf(p)]]?.[label] ?? 0
  return (DETAIL_ANCHOR[label](m, p) + level) / 2 + shift
}
/** 세부 능력치 천장 완화: 85를 넘는 부분은 0.55배로 — 스타는 중심값이 높아 99에서 잘리면 모든 항목이 20점으로 뭉친다 */
export const softTop = (v) => (v <= 85 ? v : 85 + (v - 85) * 0.55)
const detailCache = new WeakMap()
/** { labels, values(30~99), est: [추정 여부] } */
export function detailOf(p) {
  let c = detailCache.get(p)
  if (c) return c
  const a = attrsOf(p)
  const labels = a.gk ? DETAIL_GK : DETAIL
  if (Array.isArray(p.det) && p.det.length === labels.length) {
    c = { labels, values: labels.map((l, i) => clamp(softTop(detailBase(p, l) + p.det[i]))), est: labels.map((_, i) => !!(p.detE & (1 << i))) }
  } else {
    c = { labels, values: labels.map((l) => clamp(softTop(detailBase(p, l)))), est: labels.map(() => true) }
  }
  detailCache.set(p, c)
  return c
}

// ---------- 플레이 스타일 태그 ----------
// 세부 능력치 중 '실제 기록 기반'이고 중심값보다 확실히 높은(=그 선수만의 강점) 항목만 태그로 — 추정값으로는 붙이지 않는다
//   [태그, 능력치, 최소 값(30~99), 중심값보다 최소 몇 높아야, 역할 조건]
const WIDE = ['LB', 'RB', 'LWB', 'RWB', 'LM', 'RM', 'LW', 'RW']
const STYLE_RULES = [
  ['해결사', '결정력', 82, 5, ['ST', 'LW', 'RW', 'AM']],
  ['뒷공간 침투', '침투', 80, 5, null],
  ['볼 운반', '운반', 78, 6, null],
  ['드리블러', '드리블', 80, 6, null],
  ['플레이메이커', '찬스 창출', 80, 6, null],
  ['패스 마스터', '패스', 82, 6, ['CB', 'DM', 'CM', 'AM', 'LB', 'RB']],
  ['크로서', '크로스', 78, 7, WIDE],
  ['타깃맨', '공중볼', 80, 5, ['ST']],
  ['공중볼 장악', '공중볼', 82, 5, ['CB', 'DM']],
  ['압박 엔진', '압박', 78, 6, null],
  ['파이터', '투쟁심', 78, 6, null],
  ['볼 탈취', '태클', 80, 6, null],
  ['수비 리더', '위치 선정', 82, 6, ['CB', 'DM', 'LB', 'RB']],
  ['볼 지킴이', '안정성', 82, 6, ['DM', 'CM', 'CB']],
  ['선방 장인', '선방률', 82, 5, ['GK']],
  ['빌드업 골키퍼', '빌드업', 80, 6, ['GK']],
]
/** 최대 3개 [{ tag, label(능력치), v }] — 강점이 클수록 앞 */
export function styleTags(p) {
  const d = detailOf(p)
  const role = roleOf(p)
  const out = []
  for (const [tag, label, min, edge, roles] of STYLE_RULES) {
    const i = d.labels.indexOf(label)
    if (i < 0 || d.est[i] || (roles && !roles.includes(role))) continue
    const v = d.values[i]
    const gap = v - clamp(softTop(detailBase(p, label)))
    // 중심값보다 확실히 높거나, 중심값이 이미 높은 최상위 선수는 값 자체가 아주 높으면(91 이상 ≈ 1~20점의 17 이상) 인정
    if (((v >= min && gap >= edge) || v >= 91) && !out.some((o) => o.label === label)) out.push({ tag, label, v, gap, score: gap + (v - 85) / 2 })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3)
}

/** 카드에 보여줄 포지션 핵심 능력치 3개 [[이름, 값]] */
export function keyAttrs(p) {
  const a = attrsOf(p)
  return (KEY[roleOf(p)] || KEY.CM).map((k) => [k, a.map[k]])
}

/** FM식 1~20점: 30~99 척도를 바꾼다 (99 → 20, 85 → 15, 70 → 10, 55 → 5) */
export const to20 = (v) => Math.max(1, Math.min(20, Math.round((v - 40) / 3)))

/** 카드·목록에 보여줄 핵심 능력치 3개를 1~20점으로 */
export const keyAttrs20 = (p) => keyAttrs(p).map(([k, v]) => [k, to20(v)])

// 역할별로 중요한 능력치 비중 (FM의 역할 적합도처럼)
const W_WIDE_FW = { 공격: 0.35, 기술: 0.3, 창의성: 0.25, 전술: 0.05, 수비: 0.05 }
const W_WIDE_MF = { 기술: 0.3, 창의성: 0.25, 공격: 0.2, 전술: 0.15, 수비: 0.1 }
const W_FB = { 수비: 0.45, 전술: 0.25, 기술: 0.15, 공격: 0.15 }
const W_WB = { 수비: 0.3, 공격: 0.25, 기술: 0.25, 전술: 0.2 }
export const ROLE_W = {
  ST: { 공격: 0.5, 기술: 0.2, 창의성: 0.15, 전술: 0.1, 수비: 0.05 },
  LW: W_WIDE_FW, RW: W_WIDE_FW,
  AM: { 창의성: 0.35, 기술: 0.3, 공격: 0.25, 전술: 0.1 },
  LM: W_WIDE_MF, RM: W_WIDE_MF,
  CM: { 기술: 0.3, 전술: 0.3, 창의성: 0.2, 수비: 0.1, 공격: 0.1 },
  DM: { 전술: 0.35, 수비: 0.35, 기술: 0.2, 창의성: 0.1 },
  LB: W_FB, RB: W_FB, LWB: W_WB, RWB: W_WB,
  CB: { 수비: 0.6, 전술: 0.3, 기술: 0.1 },
  GK: { 선방: 0.55, 예측: 0.25, 공중볼: 0.12, 빌드업: 0.08 },
}

/** 그 역할에서의 능력 (30~99): 역할별 비중으로 세부 능력치를 더한다 */
export function roleScore(p, role) {
  const a = attrsOf(p)
  const w = ROLE_W[role]
  if (!w || a.gk !== (role === 'GK')) return playerOvrOf(p)
  let s = 0
  for (const k in w) s += w[k] * (a.map[k] ?? playerOvrOf(p))
  return s
}

/** 현재 능력·잠재력 별점 (0.5 ~ 5, 반 개 단위) — FM의 코치 평가처럼 숫자 대신 보여준다 */
export function starsOf(v) {
  const steps = [60, 64, 68, 72, 76, 79, 82, 85, 88]
  let s = 0.5
  for (const t of steps) if (v >= t) s += 0.5
  return s
}
