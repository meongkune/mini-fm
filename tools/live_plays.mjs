// 개인·소그룹 플레이가 실제로 나오는지 센다: 1대1 돌파 · 원투 패스 · 제3자 연결 · 오버래핑 · 뒷공간 패스
//   node tools/live_plays.mjs [경기 수=20]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const { detailOf } = await imp('game/attributes.js')
const N = Number(process.argv[2]) || 20
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const dmap = (p) => { const x = detailOf(p); return Object.fromEntries(x.labels.map((l, i) => [l, x.values[i]])) }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role, D: dmap(p) } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const PH = ['possession', 'balanced', 'counter', 'direct']
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
const C = { try: 0, beat: 0, onetwo: 0, give: 0, third: 0, lap: 0, through: 0, after: { takeon: [0, 0], onetwo: [0, 0], thirdman: [0, 0], overlap: [0, 0] } }
const top = {}
let games = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20]
  const b = d.teams[(g * 7 + 5) % 20]
  if (a === b) continue
  games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(5000 + g) })
  let seen = 0
  const pend = [] // 그 플레이 뒤 6초 안에 같은 팀 슛·골이 나왔나
  LV.runLive(L, (S) => {
    for (; seen < S.events.length; seen++) {
      const e = S.events[seen]
      if (e.type === 'takeon') { C.try++; if (e.ok) { C.beat++; pend.push({ k: 'takeon', t: S.t, side: e.side }); const n = S.byId[e.p]?.name; if (n) top[n] = (top[n] || 0) + 1 } }
      else if (e.type === 'onetwo') { C.onetwo++; pend.push({ k: 'onetwo', t: S.t, side: e.side }) }
      else if (e.type === 'thirdman') { C.third++; pend.push({ k: 'thirdman', t: S.t, side: e.side }) }
      else if (e.type === 'overlap') { C.lap++; pend.push({ k: 'overlap', t: S.t, side: e.side }) }
      else if (e.type === 'pass' && e.through) C.through++
      else if (e.type === 'shot') for (const q of pend) if (!q.done && q.side === e.side && S.t - q.t < 6) { q.done = true; C.after[q.k][0]++; if (e.res === 'goal') C.after[q.k][1]++ }
    }
  })
}
const f = (v) => (v / games).toFixed(1)
console.log(`${games}경기 (경기당, 양 팀 합)`)
console.log(`1대1 돌파 시도 ${f(C.try)} · 성공 ${f(C.beat)} (${((C.beat / Math.max(1, C.try)) * 100).toFixed(0)}%) → 6초 안에 슛 ${f(C.after.takeon[0])} · 골 ${(C.after.takeon[1] / games).toFixed(2)}`)
console.log(`원투 패스 완성 ${f(C.onetwo)} → 슛 ${f(C.after.onetwo[0])} · 골 ${(C.after.onetwo[1] / games).toFixed(2)}`)
console.log(`제3자 연결 ${f(C.third)} → 슛 ${f(C.after.thirdman[0])} · 골 ${(C.after.thirdman[1] / games).toFixed(2)}`)
console.log(`오버래핑으로 받은 패스 ${f(C.lap)} → 슛 ${f(C.after.overlap[0])} · 골 ${(C.after.overlap[1] / games).toFixed(2)}`)
console.log(`뒷공간 패스 ${f(C.through)}`)
console.log(`돌파를 많이 성공한 선수: ${Object.entries(top).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([n, v]) => `${n.split(' ').at(-1)} ${v}`).join(' · ')}`)
