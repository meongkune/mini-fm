// 판단 규칙 확인: 둘이서만 주고받는 패스(A→B→A) 비율, 수비가 붙었을 때 강팀·약팀이 공을 지키는 정도
//   node tools/live_rules.mjs [경기 수=6]      손잡이 실험: LIVE='{"pressOut":0}' node tools/live_rules.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 6
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const ovr = (t) => { const a = [...t.players].sort((x, y) => Math.max(y.att, y.def) - Math.max(x.att, x.def)).slice(0, 11); return a.reduce((s, p) => s + Math.max(p.att, p.def), 0) / 11 }
const teams = [...d.teams].sort((a, b) => ovr(b) - ovr(a))
const strong = teams.slice(0, 5), weak = teams.slice(-5)
// 강팀 대 약팀, 둘 다 강한 압박. side 0 = 강팀, 1 = 약팀 (홈·원정을 번갈아 — 엔진에는 홈 이점이 없다)
const T = [0, 1].map(() => ({ pass: 0, back: 0, pressed: 0, lost: 0, out: 0, kept: 0, heldSum: 0 }))
for (let g = 0; g < N; g++) {
  const A = strong[g % 5], B = weak[(g * 2) % 5]
  const L = LV.createLive({ lineups: [xi(A, '4-3-3'), xi(B, '4-3-3')], tactics: [tac({ formation: '4-3-3', pressing: 80 }), tac({ formation: '4-3-3', pressing: 80 })], rng: rngOf(9100 + g) })
  let ei = 0, last2 = [null, null], cur = null
  LV.runLive(L, (S) => {
    for (; ei < S.events.length; ei++) {
      const e = S.events[ei]
      if (e.type === 'pass') { T[e.side].pass++; if (last2[0] && last2[0].side === e.side && last2[0].from === e.to && last2[0].to === e.from) T[e.side].back++; last2 = [e, last2[0]] }
      else if (e.type === 'tackle' || e.type === 'intercept') last2 = [null, null]
    }
    // 수비가 2.5m 안에 붙은 채 공을 가진 구간: 그 구간이 어떻게 끝났나
    const ow = S.ball.owner ? S.byId[S.ball.owner] : null
    let near = 99
    if (ow && !ow.gk) for (const o of S.players) if (o.side !== ow.side) near = Math.min(near, Math.hypot(o.x - ow.x, o.y - ow.y))
    if (cur && (!ow || ow.id !== cur.id)) {
      const t = T[cur.side]; t.pressed++; t.heldSum += S.t - cur.t0
      if (ow && ow.side !== cur.side) t.lost++; else if (S.dead && S.dead.side !== cur.side) t.out++; else t.kept++
      cur = null
    }
    if (!cur && ow && near < 2.5 && !S.dead) cur = { id: ow.id, side: ow.side, t0: S.t }
    if (cur && ow && ow.id === cur.id && near > 4.5) { T[cur.side].pressed++; T[cur.side].kept++; T[cur.side].heldSum += S.t - cur.t0; cur = null } // 몰고 빠져나왔다
  })
}
const pc = (a, b) => ((a / Math.max(1, b)) * 100).toFixed(0) + '%'
for (const [i, nm] of [[0, '강팀(상위 5)'], [1, '약팀(하위 5)']]) { const t = T[i]; console.log(`${nm}: 패스 ${(t.pass / N).toFixed(0)} · 받은 사람에게 바로 되돌려 준 패스 ${pc(t.back, t.pass)} · 수비가 붙은 상황 ${(t.pressed / N).toFixed(0)}번 — 지켜 냄 ${pc(t.kept, t.pressed)} · 바로 뺏김 ${pc(t.lost, t.pressed)} · 밖으로 ${pc(t.out, t.pressed)} · 버틴 시간 ${(t.heldSum / Math.max(1, t.pressed)).toFixed(1)}초`) }
