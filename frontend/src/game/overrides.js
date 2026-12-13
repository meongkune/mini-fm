// 관리자 손질 층 (worker/src/overrides.js의 짝)
// 원본 데이터(public/data JSON + 수입 데이터 병합)는 그대로 두고, 관리자가 바꾼 칸만 위에 덮는다.
// - 반영 시점: 새 게임부터. 진행 중인 게임은 그 게임을 시작할 때 받아 둔 손질본(PIN_KEY)을 계속 쓴다.
// - worker를 못 부르면(오프라인·미배포) 받아 둔 손질본, 그것도 없으면 원본 그대로 — 게임은 항상 돈다.
import { TALK_API } from './aiTalk.js'
import { attrsOf, detailBase, detailOf, DETAIL, DETAIL_GK } from './attributes.js'

export const OVERRIDE_API = import.meta.env.VITE_CLOUD_API || TALK_API.replace(/\/talk$/, '')
const PIN_KEY = 'mini-fm-overrides-pin'
const SAVE_KEY = 'mini-fm-save-v1' // 읽기만 한다 (진행 중인 게임이 있는지)

export const RAD_LABELS = ['공격', '기술', '전술', '수비', '창의성']
export const GK_LABELS = ['선방', '예측', '빌드업', '공중볼']
export { DETAIL, DETAIL_GK }

/** 관리자 화면에서 고칠 수 있는 항목. type: 값 형식, group: 화면 묶음 */
export const PROFILE_FIELDS = [
  ['name', '이름', 'text'], ['age', '나이', 'int'], ['pos', '포지션', 'pos'], ['role', '세부 포지션', 'role'],
  ['number', '등번호', 'int'], ['nation', '국적', 'text'], ['foot', '주발', 'text'], ['height', '키(cm)', 'int'], ['dob', '생년월일', 'text'],
]
export const BASE_FIELDS = [['att', '공격 기본'], ['def', '수비 기본'], ['sta', '체력'], ['pace', '속도']]
const INT_FIELDS = new Set(['age', 'number', 'height', 'att', 'def', 'sta', 'pace'])

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 저장 못 해도 이번 화면에는 적용 */ } },
}
const inGame = () => !!store.get(SAVE_KEY)?.teamId

/** 서버의 손질 전부 { items, at } — 실패하면 throw */
export async function fetchOverrides(timeout = 4000) {
  const res = await fetch(`${OVERRIDE_API}/overrides`, { cache: 'no-store', signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw new Error(`손질 데이터를 받지 못했습니다 (${res.status})`)
  return res.json()
}

let gameSet = null
/** 게임에 쓸 손질본: 진행 중인 게임이면 고정본, 아니면(새 게임) 서버에서 새로 받아 고정 */
export function overridesForGame() {
  gameSet ??= (async () => {
    const pinned = store.get(PIN_KEY)
    if (inGame()) return pinned || { items: [], at: 0 } // 이 기능 전에 시작한 게임은 원본 그대로
    try {
      const fresh = await fetchOverrides(2500)
      store.set(PIN_KEY, fresh)
      return fresh
    } catch {
      return pinned || { items: [], at: 0 }
    }
  })()
  return gameSet
}

/** items → { 'league/season': { 대상 id: { field: value } } } (kind: 'player' 선수 · 'team' 구단) */
export function indexOverrides(items = [], kind = 'player') {
  const out = {}
  for (const it of items) {
    if (it.kind !== kind) continue
    const k = `${it.league}/${it.season}`
    ;((out[k] ??= {})[it.target] ??= {})[it.field] = it.value
  }
  return out
}

const softTopInv = (v) => (v <= 85 ? v : 85 + (v - 85) / 0.55)
const num = (f, v) => (INT_FIELDS.has(f) ? Number(v) : v)

/**
 * 선수 한 명에 손질을 덮는다 (원본 객체는 그대로, 새 객체를 돌려준다)
 * 원칙: 관리자가 고친 칸만 바뀐다. 레이더·세부 능력치는 다른 값(포지션·기본 능력치·레이더)에서 계산되므로,
 *   고치지 않은 칸은 고치기 전 화면 값을 그대로 붙잡아 둔다 (예: 기술을 올려도 크로스는 그대로).
 */
export function applyPlayer(p, ov) {
  if (!ov) return p
  const before = { a: attrsOf(p), d: detailOf(p) }
  const pick = (prefix, i, v) => (`${prefix}.${i}` in ov ? Number(ov[`${prefix}.${i}`]) : v)
  let q = { ...p, edited: true }
  // 1) 프로필·기본 능력치·속도
  for (const [f, v] of Object.entries(ov)) if (!f.includes('.')) q[f] = num(f, v)
  const gk = attrsOf(q).gk
  if (gk !== before.a.gk) return q // 골키퍼 ↔ 필드 선수로 바꾸면 능력치 묶음이 달라 새 포지션 기준으로 다시 계산
  // 2) 레이더(공격·기술·전술·수비·창의성) / 골키퍼 능력치: 화면에 보이는 최종값 기준
  if (gk) {
    q = { ...q, gk: before.a.values.map((v, i) => pick('gk', i, v)) }
  } else {
    const probe = attrsOf({ ...q, rad: [60, 60, 60, 60, 60] }).values.map((v) => v - 60) // 포지션별 보정량
    q = { ...q, rad: before.a.values.map((v, i) => pick('rad', i, v) - probe[i]) }
  }
  // 3) 세부 능력치: 최종값 → det(중심값과의 차이)
  const labels = before.d.labels
  let est = Array.isArray(p.det) && p.det.length === labels.length ? p.detE || 0 : (1 << labels.length) - 1
  const det = labels.map((l, i) => {
    if (`det.${i}` in ov) est &= ~(1 << i) // 관리자가 정한 값은 추정이 아님
    return softTopInv(pick('det', i, before.d.values[i])) - detailBase(q, l)
  })
  return { ...q, det, detE: est }
}

/** 구단 정보에서 고칠 수 있는 항목 */
export const TEAM_FIELDS = [['name', '구단 이름', 'text'], ['short', '짧은 이름', 'text'], ['color', '대표 색', 'color'], ['alt', '보조 색', 'color']]
export const isHexColor = (v) => /^#[0-9a-fA-F]{6}$/.test(String(v))

/** 시즌 데이터(teams)에 그 리그·시즌의 손질을 덮는다 (선수 · 구단 정보) */
export function applyOverrides(teams, byPlayer, byTeam) {
  const hasP = byPlayer && Object.keys(byPlayer).length
  const hasT = byTeam && Object.keys(byTeam).length
  if (!hasP && !hasT) return teams
  return teams.map((t) => {
    let u = t
    if (hasT && byTeam[t.id]) {
      u = { ...u, edited: true }
      for (const [f, v] of Object.entries(byTeam[t.id])) if (TEAM_FIELDS.some(([k]) => k === f)) u[f] = v
    }
    if (hasP && t.players.some((p) => byPlayer[p.id])) u = { ...u, players: t.players.map((p) => applyPlayer(p, byPlayer[p.id])) }
    return u
  })
}

/** 관리자 화면용: 선수의 항목별 현재 값 (원본 비교·입력 초기값) */
export function fieldValues(p) {
  const out = {}
  for (const [f] of PROFILE_FIELDS) out[f] = p[f] ?? ''
  for (const [f] of BASE_FIELDS) out[f] = p[f] ?? ''
  const a = attrsOf(p)
  if (a.gk) a.values.forEach((v, i) => { out[`gk.${i}`] = v })
  else a.values.forEach((v, i) => { out[`rad.${i}`] = v })
  detailOf(p).values.forEach((v, i) => { out[`det.${i}`] = v })
  return out
}
export const isIntField = (f) => INT_FIELDS.has(f) || /^(rad|gk|det)\./.test(f)
