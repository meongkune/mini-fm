// 세부 능력치가 경기에 실제로 반영되는지 확인: 같은 선수단끼리 붙이고 홈 팀의 능력치 하나만 올려(내려) 본다
//   node tools/live_attrs.mjs [경기 수=40]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const { detailOf } = await imp('game/attributes.js')
const N = Number(process.argv[2]) || 40
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const dmap = (p) => { const x = detailOf(p); return Object.fromEntries(x.labels.map((l, i) => [l, x.values[i]])) }
const xi = (t, sfx, bump) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots('4-3-3').map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); const D = dmap(p); for (const [k, v] of Object.entries(bump || {})) if (D[k] != null) D[k] = Math.max(20, Math.min(99, D[k] + v)); return { ...p, id: p.id + sfx, sx: s.x, sy: s.y, slot: s.role, D } }) }
const tac = () => { const t = { formation: '4-3-3', phil: 'balanced', pressing: 50 }; const T = tacOf(t); return { ...t, phil: T.phil, press: T.press, T } }
const CASES = [['기준', {}], ['결정력 +15', { 결정력: 15 }], ['슈팅 +15', { 슈팅: 15 }], ['패스 +15', { 패스: 15 }], ['찬스 창출 +15', { '찬스 창출': 15 }], ['드리블 +15', { 드리블: 15 }], ['크로스 +15', { 크로스: 15 }], ['태클 +15', { 태클: 15 }], ['위치 선정 +15', { '위치 선정': 15 }], ['공중볼 +15', { 공중볼: 15 }], ['안정성 −20', { 안정성: -20 }], ['규율 −25', { 규율: -25 }], ['골키퍼 선방률 +15', { 선방률: 15 }]]
const ONLY = process.argv[3] ? process.argv[3].split(',') : null
console.log('홈 팀의 능력치 하나만 바꾼다 (같은 선수단). 값은 홈 : 원정')
for (const [name, bump] of CASES) {
  if (ONLY && !ONLY.some((k) => name.includes(k))) continue
  const S = { w: [0, 0, 0], g: [0, 0], sh: [0, 0], on: [0, 0], pass: [0, 0], ok: [0, 0], tk: [0, 0], foul: [0, 0], head: [0, 0], long: [0, 0], heavy: [0, 0], poss: 0, drib: [0, 0] }
  for (let g = 0; g < N; g++) {
    const t = d.teams[(g * 3) % d.teams.length]
    const L = LV.createLive({ lineups: [xi(t, '_a', bump), xi(t, '_b')], tactics: [tac(), tac()], rng: rngOf(12000 + g) })
    LV.runLive(L)
    for (const i of [0, 1]) { const s = L.stats[i]; S.g[i] += s.goals; S.sh[i] += s.shots; S.on[i] += s.on; S.pass[i] += s.passes; S.ok[i] += s.passOk; S.tk[i] += s.tackles; S.foul[i] += s.fouls }
    S.poss += L.stats[0].possT / Math.max(1, L.stats[0].possT + L.stats[1].possT)
    S.w[L.score[0] > L.score[1] ? 0 : L.score[0] === L.score[1] ? 1 : 2]++
    for (const e of L.events) { if (e.type === 'goal' && !e.pen) { const r = L.events.find((x) => x.type === 'result' && x.p === e.p && Math.abs(x.t - e.t) < 0.2); if (r?.head) S.head[e.side]++; if (r && r.d > 20) S.long[e.side]++ } if (e.type === 'heavy') S.heavy[e.side]++ }
  }
  const f = (v, k = 2) => (v / N).toFixed(k)
  console.log(`${name.padEnd(13)} 승무패 ${S.w.join('-').padEnd(9)} 골 ${f(S.g[0])}:${f(S.g[1])} · 슛 ${f(S.sh[0], 1)}:${f(S.sh[1], 1)} · 유효 ${f(S.on[0], 1)}:${f(S.on[1], 1)} · 점유율 ${((S.poss / N) * 100).toFixed(0)}% · 패스 성공 ${((S.ok[0] / S.pass[0]) * 100).toFixed(0)}%:${((S.ok[1] / S.pass[1]) * 100).toFixed(0)}% · 태클 ${f(S.tk[0], 1)}:${f(S.tk[1], 1)} · 파울 ${f(S.foul[0], 1)}:${f(S.foul[1], 1)} · 헤더 골 ${f(S.head[0])}:${f(S.head[1])} · 먼 거리 골 ${f(S.long[0])}:${f(S.long[1])} · 긴 첫 터치 ${f(S.heavy[0], 1)}:${f(S.heavy[1], 1)}`)
}
