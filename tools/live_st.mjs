// 스트라이커에게 가는 패스를 주는 선수·종류·여유·수비 상태별로 분해 — node tools/live_st.mjs [경기 수]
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
const B = {}; const add = (k) => { B[k] = (B[k] || 0) + 1 }
let games = 0, nST = 0, sp = 0, n = 0, fw = 0, ln = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]; if (a === b) continue; games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(5000 + g) })
  nST += L.players.filter((p) => p.slot === 'ST').length
  let seen = 0
  LV.runLive(L, (S) => { for (; seen < S.events.length; seen++) { const e = S.events[seen]; if (e.type !== 'pass') continue; const p = S.byId[e.from], m = S.byId[e.to]; if (!p || !m || m.slot !== 'ST') continue
    const dir = p.side === 0 ? 1 : -1; const f = (m.x - p.x) * dir; const len = Math.hypot(m.x - p.x, m.y - p.y); let near = 99; for (const o of S.players) if (o.side !== m.side && !o.gk) near = Math.min(near, Math.hypot(o.x - m.x, o.y - m.y))
    const um = p.side === 0 ? m.x : 105 - m.x
    { const ds = S.players.filter((o) => o.side !== m.side && !o.gk).map((o) => p.side === 0 ? o.x : 105 - o.x).sort((x, y) => y - x); const gap = ds[0] - um; add('수비 라인까지: ' + (gap < 0 ? '라인 뒤' : gap < 3 ? '0~3m' : gap < 8 ? '3~8m' : gap < 15 ? '8~15m' : '15m+')); const ub = p.side === 0 ? p.x : 105 - p.x; add('공 위치: ' + (ub < 35 ? '뒤' : ub < 60 ? '중간' : '앞')) }
    { let no = null, nd = 99; for (const o of S.players) if (o.side !== m.side && !o.gk) { const d = Math.hypot(o.x - m.x, o.y - m.y); if (d < nd) { nd = d; no = o } } const lag = Math.hypot(no.tx - no.x, no.ty - no.y); const tgt = Math.hypot(no.tx - m.x, no.ty - m.y); add('가장 가까운 수비: ' + no.pos + (no.sprint ? ' 뛰는 중' : '')); add('그 수비가 목표까지: ' + (lag < 1.5 ? '도착' : lag < 4 ? '1.5~4m' : '4m+')); add('그 수비 목표와 ST 거리: ' + (tgt < 3 ? '<3m(마크 중)' : tgt < 6 ? '3~6m' : '6m+(안 맡음)')) ; add('ST 속도: ' + (Math.hypot(m.vx, m.vy) > 5 ? '빠름' : Math.hypot(m.vx, m.vy) > 2 ? '보통' : '느림')) }
    if (g === 1 && n % 9 === 0 && (globalThis.pr = (globalThis.pr || 0) + 1) < 14) { const U = (o) => (p.side === 0 ? o.x : 105 - o.x).toFixed(0) + ',' + o.y.toFixed(0); const UT = (o) => (p.side === 0 ? o.tx : 105 - o.tx).toFixed(0) + ',' + o.ty.toFixed(0); console.log('t' + S.t.toFixed(1), '공', U(p), 'ST', U(m), m.run ? 'run' : '', '| 수비:', S.players.filter((o) => o.side !== m.side && o.pos === 'DF').map((o) => o.slot + ' ' + U(o) + '→' + UT(o) + (o.sprint ? '!' : '')).join('  ')) }
    n++; sp += near; fw += f; ln += len
    add('주는: ' + p.slot); add('종류: ' + (e.through ? '뒷공간' : e.loft ? '띄움' : len < 12 ? '짧은' : len < 22 ? '중간' : '긴 땅볼')); add('방향: ' + (f > 5 ? '앞' : f < -5 ? '뒤' : '옆')); add('받는 ST 여유: ' + (near < 2 ? '<2m' : near < 4 ? '2~4m' : near < 7 ? '4~7m' : '7m+')); add('ST 위치: ' + (um < 50 ? '자기 진영' : um < 70 ? '50~70' : um < 88 ? '70~88' : '88+')); add('상태: ' + (S.dead ? '정지' : m.run ? '침투 중' : '서 있음')) } })
}
console.log(`경기당 ST ${(nST / games).toFixed(1)}명 · ST에게 ${(n / games).toFixed(0)}회 · 평균 길이 ${(ln / n).toFixed(0)}m · 전진 ${(fw / n).toFixed(0)}m · ST 여유 ${(sp / n).toFixed(1)}m`)
for (const k of Object.keys(B).sort()) console.log('  ' + k + ' ' + (B[k] / games).toFixed(1))
