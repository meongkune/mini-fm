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
// 상대 진영 3분의 1에서: 풀백·윙어의 목표 높이와 실제 높이, 공이 머무는 시간 (공격이 얼마나 급하게 끝나는지)
//   node tools/live_final3.mjs
const A = { n: 0, u: 0, tu: 0, sp: 0, lag: 0, dur: [], absY: 0 }, W2 = { n: 0, u: 0, tu: 0, sp: 0, absY: 0 }
for (let g = 0; g < 12; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]; if (a === b) continue
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(5000 + g) })
  let inSince = null, inSide = null
  LV.runLive(L, (S) => {
    const o = S.byId[S.ball.owner]
    const side = S.poss; const uo = side === 0 ? S.ball.x : 105 - S.ball.x
    const inF = !S.dead && uo > 70
    if (inF && (inSince == null || inSide !== side)) { if (inSince != null) A.dur.push(S.t - inSince); inSince = S.t; inSide = side }
    if (!inF && inSince != null) { A.dur.push(S.t - inSince); inSince = null }
    if (inF && o) for (const p of S.players) if (p.side === o.side) {
      const u = p.side === 0 ? p.x : 105 - p.x, tu = p.side === 0 ? p.tx : 105 - p.tx
      if (['LB', 'RB', 'LWB', 'RWB'].includes(p.slot)) { A.n++; A.u += u; A.tu += tu; A.sp += p.sprint ? 1 : 0; A.absY += Math.abs(p.y - 34) }
      if (['LW', 'RW', 'LM', 'RM'].includes(p.slot)) { W2.n++; W2.u += u; W2.tu += tu; W2.sp += p.sprint ? 1 : 0; W2.absY += Math.abs(p.y - 34) }
    }
  })
}
const ds = A.dur.sort((x, y) => x - y)
console.log('풀백: 실제 높이', (A.u / A.n).toFixed(1), '목표 높이', (A.tu / A.n).toFixed(1), '전력 질주 비율', (A.sp / A.n).toFixed(2), '중앙에서 거리', (A.absY / A.n).toFixed(1))
console.log('윙어: 실제 높이', (W2.u / W2.n).toFixed(1), '목표 높이', (W2.tu / W2.n).toFixed(1), '전력 질주 비율', (W2.sp / W2.n).toFixed(2), '중앙에서 거리', (W2.absY / W2.n).toFixed(1))
console.log('공이 상대 3분의 1에 머문 시간: 횟수/경기', (ds.length / 12).toFixed(0), '중앙값', ds[ds.length >> 1].toFixed(1), '평균', (ds.reduce((x, y) => x + y, 0) / ds.length).toFixed(1), '상위 25%', ds[Math.floor(ds.length * 0.75)].toFixed(1))
