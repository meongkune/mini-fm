// 역할이 화면 자리로 보이는지 확인: 같은 선수단끼리 붙여 홈만 역할을 바꾼다
//   node tools/live_roles.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
// 역할이 화면 자리로 보이나: 홈만 역할을 바꾼다. 홈이 상대 진영(u>55)에서 공을 가졌을 때의 평균 자리
const GRP = { 풀백: new Set(['LB', 'RB']), 윙어: new Set(['LW', 'RW', 'LM', 'RM']), 스트라이커: new Set(['ST']), 미드필더: new Set(['CM']) }
const CASES = [['기준', {}], ['안쪽 풀백', { fullbacks: 'invert' }], ['벌리는 윙어', { wingers: 'wide' }], ['내려오는 스트라이커', { striker: 'drop' }], ['타깃형 스트라이커', { striker: 'target' }], ['지키는 미드필더', { midfield: 'hold' }], ['뛰어드는 미드필더', { midfield: 'forward' }]]
for (const [name, T0] of CASES) {
  const A = {}; for (const k in GRP) A[k] = { n: 0, edge: 0, rel: 0, touch: 0, shot: 0 }
  let hd = 0, loftN = 0, G = 0, goals = [0, 0], shots = [0, 0], poss = 0, passOk = 0, pass = 0
  for (let g = 0; g < 12; g++) {
    const team = d.teams[(g * 3) % 20]
    const L = LV.createLive({ lineups: [xi(team, '4-3-3'), xi(team, '4-3-3').map((p) => ({ ...p, id: p.id + '_b' }))], tactics: [tac({ formation: '4-3-3', ...T0 }), tac({ formation: '4-3-3' })], rng: rngOf(9000 + g) })
    let last = null, ei = 0
    LV.runLive(L, (S) => { const o = S.ball.owner ? S.byId[S.ball.owner] : null
      for (; ei < S.events.length; ei++) { const e = S.events[ei]; if (e.type === 'pass' && e.side === 0 && e.loft) loftN++; if (e.type === 'shot' && e.side === 0 && e.head && S.byId[e.p]?.slot === 'ST') hd++; if (e.type === 'shot' && e.side === 0) { const p = S.byId[e.p]; for (const k in GRP) if (p && GRP[k].has(p.slot)) A[k].shot++ } }
      if (!o || S.dead || o.side !== 0) return
      if (o.id !== last) { last = o.id; for (const k in GRP) if (GRP[k].has(o.slot)) A[k].touch++ }
      if (o.x < 55) return
      for (const p of S.players) if (p.side === 0) for (const k in GRP) if (GRP[k].has(p.slot)) { A[k].n++; A[k].edge += Math.min(p.y, 68 - p.y); A[k].rel += p.x - o.x } })
    G++; for (const i of [0, 1]) { goals[i] += L.stats[i].goals; shots[i] += L.stats[i].shots } poss += L.stats[0].possT / (L.stats[0].possT + L.stats[1].possT); pass += L.stats[0].passes; passOk += L.stats[0].passOk
  }
  console.log(name.padEnd(12), Object.entries(A).map(([k, a]) => `${k}: 줄에서 ${(a.edge / a.n).toFixed(0)}m·공보다 ${(a.rel / a.n).toFixed(0)}m·공 잡음 ${(a.touch / G / (k === '스트라이커' ? 1 : 2)).toFixed(0)}·슛 ${(a.shot / G / (k === '스트라이커' ? 1 : 2)).toFixed(1)}${k === '스트라이커' ? '·가운데서 ' + (34 - a.edge / a.n).toFixed(0) + 'm·머리 슛 ' + (hd / G).toFixed(1) : ''}`).join(' | '), `| 골 ${(goals[0] / G).toFixed(1)}:${(goals[1] / G).toFixed(1)} 슛 ${(shots[0] / G).toFixed(0)}:${(shots[1] / G).toFixed(0)} 점유 ${(100 * poss / G).toFixed(0)}% 패스 성공 ${(100 * passOk / pass).toFixed(0)}% 띄운 패스 ${(loftN / G).toFixed(0)}`)
}
