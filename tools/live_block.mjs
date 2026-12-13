// 수비 블록이 목표 자리를 따라가는가: 공 위치별 수비·미드 라인의 목표/실제 깊이 — node tools/live_block.mjs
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
const A = {}
for (let g = 0; g < 6; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  const L = LV.createLive({ lineups: [xi(a, '4-3-3'), xi(b, '4-4-2')], tactics: [tac({ formation: '4-3-3', phil: 'balanced', pressing: 50 }), tac({ formation: '4-4-2', phil: 'balanced', pressing: 50 })], rng: rngOf(5000 + g) })
  let k = 0
  LV.runLive(L, (S) => { if (k++ % 5 || S.dead || !S.ball.owner) return; const ow = S.byId[S.ball.owner]; const as = ow.side; const ub = as === 0 ? S.ball.x : 105 - S.ball.x
    const dfs = S.players.filter((o) => o.side !== as && o.pos === 'DF'); const mfs = S.players.filter((o) => o.side !== as && o.pos === 'MF')
    const own = (x) => (as === 0 ? 105 - x : x) // 수비 팀 골문에서의 거리
    const z = Math.floor(ub / 10) * 10; const t = (A[z] ??= { n: 0, lt: 0, la: 0, mt: 0, ma: 0, lag: 0 }); t.n++
    t.lt += dfs.reduce((s, o) => s + own(o.tx), 0) / dfs.length; t.la += dfs.reduce((s, o) => s + own(o.x), 0) / dfs.length
    t.mt += mfs.reduce((s, o) => s + own(o.tx), 0) / mfs.length; t.ma += mfs.reduce((s, o) => s + own(o.x), 0) / mfs.length
    t.lag += dfs.reduce((s, o) => s + Math.hypot(o.tx - o.x, o.ty - o.y), 0) / dfs.length })
}
console.log('공 위치(공격 기준) | 공~수비 골문 | 수비 라인 목표/실제 (자기 골문에서 m) | 미드 목표/실제 | 수비수 목표까지 평균')
for (const z of Object.keys(A).sort((a, b) => a - b)) { const t = A[z]; const f = (v) => (v / t.n).toFixed(0).padStart(3); console.log(String(z).padStart(3) + '~   ' + String(100 - z).padStart(3) + 'm     ' + f(t.lt) + ' /' + f(t.la) + '      ' + f(t.mt) + ' /' + f(t.ma) + '     ' + (t.lag / t.n).toFixed(1) + 'm  (n=' + t.n + ')') }
