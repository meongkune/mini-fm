// 실시간 시뮬레이션 어색함 점검: 여러 경기를 돌리며 '말이 안 되는 상태'를 센다
//   node tools/live_audit.mjs [경기 수=20]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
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
// 슛이 어디서 나오고 얼마나 들어가나: 거리별 슛 수·득점률·평균 득점 확률, 머리/발, 세트피스
//   node tools/live_shots.mjs [경기 수=40]
const B = {}
const add = (k, e) => { const t = (B[k] ??= { n: 0, g: 0, xg: 0, on: 0 }); t.n++; t.xg += e.xg || 0; if (e.res === 'goal') t.g++; if (e.res === 'goal' || e.res === 'save') t.on++ }
let games = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  if (a === b) continue
  games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(5000 + g) })
  LV.runLive(L, () => {})
  for (const e of L.events) if (e.type === 'shot') {
    add('전체', e)
    add(e.pen ? '페널티킥' : e.head ? '머리' : '발', e)
    if (!e.pen) add('거리 ' + (e.d < 8 ? '1) 8m 안' : e.d < 12 ? '2) 8~12m' : e.d < 16.5 ? '3) 12~16.5m' : e.d < 22 ? '4) 16.5~22m' : '5) 22m 밖'), e)
    if (e.sp) add('세트피스에서', e)
    const p = L.byId[e.p]; if (p) add('포지션 ' + p.pos, e)
  }
}
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)))
console.log(pad(`${games}경기`, 22) + '슛/경기  골/경기  득점률  평균 확률  유효')
for (const k of Object.keys(B).sort()) { const t = B[k]; console.log(pad(k, 22) + (t.n / games).toFixed(1).padStart(6) + (t.g / games).toFixed(2).padStart(9) + ((t.g / t.n) * 100).toFixed(0).padStart(7) + '%' + ((t.xg / t.n) * 100).toFixed(0).padStart(9) + '%' + ((t.on / t.n) * 100).toFixed(0).padStart(7) + '%') }
