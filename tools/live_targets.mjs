// 실시간 시뮬레이션 어색함 점검: 여러 경기를 돌리며 '말이 안 되는 상태'를 센다
//   node tools/live_audit.mjs [경기 수=20]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 20
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const PH = ['possession', 'balanced', 'counter', 'direct']
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
// 패스 후보 평가: 공 가진 선수가 중원(30~75m)에 있을 때, 받는 자리별로 평균 가치·전진·빈 정도·위험·거리
//   (엔진에 임시로 globalThis.__dbg 훅을 넣었을 때만 값이 나온다)
const A = {}
globalThis.__dbg = (p, m, o) => {
  if (p.gk || o.u < 30 || o.u > 75) return
  const k = m.gk ? 'GK' : m.slot
  const t = (A[k] ??= { n: 0, v: 0, gain: 0, space: 0, risk: 0, len: 0, mxg: 0, loft: 0, wide: 0 })
  t.n++; t.v += o.v; t.gain += o.gain; t.space += o.space; t.risk += o.risk; t.len += o.len; t.mxg += o.mxg; t.loft += o.loft ? 1 : 0; t.wide += Math.abs(m.y - 34)
}
for (let g = 0; g < 6; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  const L = LV.createLive({ lineups: [xi(a, '4-3-3'), xi(b, '4-4-2')], tactics: [tac({ formation: '4-3-3', phil: 'balanced', pressing: 50 }), tac({ formation: '4-4-2', phil: 'balanced', pressing: 50 })], rng: rngOf(5000 + g) })
  LV.runLive(L, () => {})
}
console.log('받는 자리   후보 수   가치   전진   빈 정도   위험   거리   띄움  중앙에서')
for (const [k, t] of Object.entries(A).sort((x, y) => y[1].v / y[1].n - x[1].v / x[1].n)) console.log(k.padEnd(6), String(t.n).padStart(8), (t.v / t.n).toFixed(2).padStart(7), (t.gain / t.n).toFixed(2).padStart(6), (t.space / t.n).toFixed(2).padStart(7), (t.risk / t.n).toFixed(2).padStart(7), (t.len / t.n).toFixed(0).padStart(5), ((t.loft / t.n) * 100).toFixed(0).padStart(6) + '%', (t.wide / t.n).toFixed(0).padStart(6) + 'm')
