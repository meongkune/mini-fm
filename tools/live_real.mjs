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
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE)) // 손잡이 값을 바꿔 가며 재 볼 때: LIVE='{"xgK":1.2}' node tools/...
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const PH = ['possession', 'balanced', 'counter', 'direct']
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
// 실제 리그 통계와 나란히 보기: 포지션별 패스·슛·득점·수비 행동을 실제 프리미어리그(tools/real/pl_2025_26.json)와 비교
//   node tools/live_real.mjs [경기 수=40]
// 경기를 600초로 줄여 돌리므로 횟수는 실제보다 적다 → '포지션끼리의 비'와 '비중'을 본다.
const REAL = JSON.parse(fs.readFileSync(path.join(FE, '..', 'tools/real/pl_2025_26.json'), 'utf8'))
const GRP = { GK: 'GK', CB: 'CB', LB: 'FB', RB: 'FB', LWB: 'FB', RWB: 'FB', DM: 'CM', CM: 'CM', AM: 'AM', LM: 'W', RM: 'W', LW: 'W', RW: 'W', ST: 'ST' }
const ORDER = ['GK', 'CB', 'FB', 'CM', 'AM', 'W', 'ST']
const KEYS = ['accPass', 'recv', 'shots', 'onTarget', 'goals', 'chances', 'dribbles', 'tackles', 'intercept', 'clear', 'fouls']
const E = {}; for (const g of ORDER) { E[g] = { n: 0 }; for (const k of KEYS) E[g][k] = 0 }
const TEAM = { corner: 0, foul: 0, offside: 0, shots: 0, goals: 0, sp: 0, pen: 0 }
let games = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  if (a === b) continue
  games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(5000 + g) })
  const G = (id) => { const p = L.byId[id]; return p ? E[p.gk ? 'GK' : GRP[p.slot] || 'CM'] : null }
  for (const p of L.players) { const e = G(p.id); if (e) e.n++ }
  let seen = 0, cur = null
  const done = (ok) => { if (cur && ok) { const f = G(cur.from), t = G(cur.to); if (f) f.accPass++; if (t) t.recv++ } cur = null }
  LV.runLive(L, (S) => {
    for (; seen < S.events.length; seen++) {
      const e = S.events[seen]
      if (e.type === 'pass') { done(false); cur = { from: e.from, to: e.to, side: e.side, t: S.t } }
      else if (e.type === 'offside') { done(false); TEAM.offside++ }
      else if (e.type === 'intercept') { done(false); const x = G(e.p); if (x) x.intercept++ }
      else if (e.type === 'restart') { done(e.kind === 'fk' || e.kind === 'fkx' || e.kind === 'pen' || e.kind === 'kickoff'); if (e.kind === 'corner') TEAM.corner++; if (e.kind === 'pen') TEAM.pen++ }
      else if (e.type === 'shot') { const x = G(e.p); TEAM.shots++; if (x) { x.shots++; if (e.res === 'goal' || e.res === 'save') x.onTarget++; if (e.res === 'goal') x.goals++ } if (e.res === 'goal') { TEAM.goals++; if (e.sp || e.pen) TEAM.sp++ } const as = e.assist && G(e.assist); if (as) as.chances++ }
      else if (e.type === 'takeon' && e.ok) { const x = G(e.p); if (x) x.dribbles++ }
      else if (e.type === 'tackle') { const x = G(e.p); if (x) x.tackles++ }
      else if (e.type === 'clear') { const x = G(e.from); if (x) x.clear++ }
      else if (e.type === 'foul') { const x = G(e.p); if (x) x.fouls++; TEAM.foul++ }
    }
    if (cur && S.ball.owner && S.t - cur.t > 0.25) done(S.byId[S.ball.owner].side === cur.side)
  })
}
// 실제 값: DM·CM을 출전 시간으로 합친다
const R = (k, g) => { const t = REAL.per90[k]; if (!t) return null; if (g !== 'CM') return t[g]; const m = REAL.minutes; return (t.DM * m.DM + t.CM * m.CM) / (m.DM + m.CM) }
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...String(s)].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)))
const f = (v, n = 2) => (v == null || Number.isNaN(v) ? '-' : v.toFixed(n)).padStart(7)
const NAME = { accPass: '성공한 패스', recv: '받은 패스', shots: '슛', onTarget: '유효 슛', goals: '골', chances: '슛으로 이어진 패스', dribbles: '돌파 성공', tackles: '태클', intercept: '가로채기', clear: '걷어내기', fouls: '파울' }
const per = (k, g) => E[g][k] / Math.max(1, E[g].n) // 한 선수·한 경기당
console.log(`${games}경기 · 실제 = ${REAL.source}`)
console.log('\n[1] 한 선수가 한 경기에 하는 횟수 — 엔진 / 실제 (엔진은 경기를 줄여 돌려 패스·수비 횟수가 적은 게 정상, 슛·골은 실제 수준이어야 함)')
console.log(pad('', 20) + ORDER.map((g) => pad(g, 16)).join(''))
for (const k of KEYS) console.log(pad(NAME[k], 20) + ORDER.map((g) => pad(f(per(k, g)).trim() + ' / ' + f(R(k, g)).trim(), 16)).join(''))
console.log('\n[2] 포지션끼리의 비 — 가장 많은 포지션을 100으로. 엔진 / 실제 (★ = 30 넘게 차이)')
console.log(pad('', 20) + ORDER.map((g) => pad(g, 16)).join(''))
for (const k of KEYS) {
  if (!REAL.per90[k]) continue
  const ev = ORDER.map((g) => per(k, g)), rv = ORDER.map((g) => R(k, g))
  const em = Math.max(...ev, 1e-9), rm = Math.max(...rv, 1e-9)
  console.log(pad(NAME[k], 20) + ORDER.map((g, i) => { const a = (ev[i] / em) * 100, b = (rv[i] / rm) * 100; return pad(a.toFixed(0) + ' / ' + b.toFixed(0) + (Math.abs(a - b) > 30 ? ' ★' : ''), 16) }).join(''))
}
console.log('\n[3] 받은 패스 비중(엔진만, 실제 자료 없음) — 그 포지션 선수 한 명이 팀 패스의 몇 %를 받나')
{ const tot = ORDER.reduce((s, g) => s + E[g].recv, 0) / (games * 2); console.log(pad('', 20) + ORDER.map((g) => pad(g + ' ' + ((per('recv', g) / tot) * 100).toFixed(1) + '%', 16)).join('')) }
console.log('\n[4] 득점 비중 — 엔진 / 실제')
{ const eg = ORDER.map((g) => E[g].goals), et = eg.reduce((a, b) => a + b, 0) || 1; const rg = REAL.goalsTotal, rt = Object.values(rg).reduce((a, b) => a + b, 0); const rr = { GK: 0, CB: rg.CB, FB: rg.FB, CM: rg.DM + rg.CM, AM: rg.AM, W: rg.W, ST: rg.ST }; console.log(pad('', 20) + ORDER.map((g, i) => pad(g + ' ' + ((eg[i] / et) * 100).toFixed(0) + '% / ' + ((rr[g] / rt) * 100).toFixed(0) + '%', 16)).join('')) }
console.log('\n[5] 팀 합계(한 경기, 두 팀 합) — 엔진 / 실제')
{ const T = REAL.teamPerMatch; const sum = (k) => ORDER.reduce((s, g) => s + E[g][k], 0) / games; const rows = [['골', TEAM.goals / games, T.goals * 2], ['코너킥', TEAM.corner / games, T.corners * 2], ['파울', TEAM.foul / games, T.fouls * 2], ['페널티킥', TEAM.pen / games, T.penaltiesWon * 2], ['세트피스 골 비중', TEAM.sp / Math.max(1, TEAM.goals), T.setPieceGoalShare], ['태클', sum('tackles'), T.tackles * 2], ['가로채기', sum('intercept'), T.interceptions * 2], ['걷어내기', sum('clear'), T.clearances * 2], ['성공한 패스', sum('accPass'), T.accuratePasses * 2]]; for (const [n, a, b] of rows) console.log(pad(n, 20) + f(a) + ' /' + f(b)) }
