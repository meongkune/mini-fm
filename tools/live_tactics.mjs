// 전술이 실제로 경기 모습을 바꾸는지 확인: 같은 팀끼리 붙여 한쪽 전술만 바꿔 본다
//   node tools/live_tactics.mjs [경기 수=40]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 40
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, sfx) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots('4-3-3').map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, id: p.id + sfx, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const t = { formation: '4-3-3', ...o }; const T = tacOf(t); return { ...t, phil: T.phil, press: T.press, T } }
const BASE = { phil: 'balanced', pressing: 50 }
const CASES = [
  ['기준(균형·보통 압박) 대 기준', BASE, BASE],
  ['하이 블록+강한 압박 대 기준', { phil: 'balanced', pressing: 90, line: 80 }, BASE],
  ['라인만 높게(압박 보통) 대 기준', { phil: 'balanced', pressing: 50, line: 80 }, BASE],
  ['압박만 강하게(라인 보통) 대 기준', { phil: 'balanced', pressing: 90, line: 50 }, BASE],
  ['로우 블록+약한 압박 대 기준', { phil: 'balanced', pressing: 20, line: 20 }, BASE],
  ['점유 대 기준', { phil: 'possession', pressing: 50 }, BASE],
  ['역습(내려앉음) 대 기준', { phil: 'counter', pressing: 35 }, BASE],
  ['직선 대 기준', { phil: 'direct', pressing: 50 }, BASE],
  ['거친 태클 대 기준', { phil: 'balanced', pressing: 50, tackling: 'hard' }, BASE],
  ['오프사이드 트랩 대 기준', { phil: 'balanced', pressing: 50, trap: true }, BASE],
]
const ONLY = process.argv[3] ? process.argv[3].split(',') : null
console.log('홈 팀만 전술을 바꾼다 (같은 선수단). 값은 홈 : 원정')
for (const [name, a, b] of CASES) {
  if (ONLY && !ONLY.some((k) => name.includes(k))) continue
  const S = { g: [0, 0], sh: [0, 0], poss: 0, pass: [0, 0], ok: [0, 0], tk: [0, 0], foul: [0, 0], off: [0, 0], w: [0, 0, 0], winU: [0, 0], winN: [0, 0], loft: [0, 0], pn: [0, 0], tired: [0, 0], tkN: [0, 0], gh: [[0, 0], [0, 0]] }
  const z = () => [0, 0]; const M = { line: z(), len: z(), dn: z(), winU: z(), winN: z(), winHigh: z(), shotT: z(), shotP: z(), shotN: z(), fast: z(), pressN: z(), pn2: z() }
  for (let g = 0; g < N; g++) {
    const team = d.teams[(g * 3) % d.teams.length]
    const L = LV.createLive({ lineups: [xi(team, '_a'), xi(team, '_b')], tactics: [tac(a), tac(b)], rng: rngOf(9000 + g) })
    // 화면에 보이는 모양: 수비 줄 높이 · 공을 되찾은 자리 · 되찾은 뒤 슛까지 · 상대 진영 압박 인원 · 수비 블록 길이
    let ps = -1, won = null, ei = 0
    LV.runLive(L, (X) => {
      const o = X.ball.owner ? X.byId[X.ball.owner] : null
      for (; ei < X.events.length; ei++) { const e = X.events[ei]; if (e.type === 'shot' && won && won.side === e.side) { M.shotT[e.side] += X.t - won.t; M.shotP[e.side] += won.p; M.shotN[e.side]++; if (X.t - won.t < 8) M.fast[e.side]++ } if (e.type === 'pass' && won && won.side === e.side) won.p++ }
      if (!o || X.dead) return
      const U = (side, x) => (side === 0 ? x : 105 - x)
      if (o.side !== ps) { ps = o.side; won = { side: o.side, t: X.t, p: 0 }; M.winU[o.side] += U(o.side, o.x); M.winN[o.side]++; if (U(o.side, o.x) > 60) M.winHigh[o.side]++ }
      const dfn = 1 - o.side, D = X.players.filter((p) => p.side === dfn && !p.gk)
      const us = D.map((p) => U(dfn, p.x)).sort((a, b) => a - b)
      M.line[dfn] += (us[0] + us[1] + us[2] + us[3]) / 4; M.len[dfn] += us[9] - us[0]; M.dn[dfn]++
      if (U(o.side, o.x) < 40) { M.pressN[dfn] += D.filter((p) => Math.hypot(p.x - o.x, p.y - o.y) < 10).length; M.pn2[dfn]++ }
    })
    for (const i of [0, 1]) { const s = L.stats[i]; S.g[i] += s.goals; S.sh[i] += s.shots; S.pass[i] += s.passes; S.ok[i] += s.passOk; S.tk[i] += s.tackles; S.foul[i] += s.fouls; S.off[i] += s.offsides }
    S.poss += L.stats[0].possT / Math.max(1, L.stats[0].possT + L.stats[1].possT)
    S.w[L.score[0] > L.score[1] ? 0 : L.score[0] === L.score[1] ? 1 : 2]++
    for (const i of [0, 1]) { const f = L.players.filter((p) => p.side === i && !p.gk); S.tired[i] += f.reduce((a, p) => a + (p.tired || 0), 0) / f.length }
    for (const e of L.events) { if (e.type === 'tackle') { S.tkN[e.side]++; const q = L.byId[e.p]; } if (e.type === 'goal') { const half = e.clock < LV.LIVE.playSeconds / 2 ? 0 : 1; S.gh[e.side][half]++ } }
    for (const e of L.events) { if (e.type === 'pass') { S.pn[e.side]++; if (e.loft) S.loft[e.side]++ } }
  }
  const f = (v, k = 1) => (v / N).toFixed(k)
  const r = (a, b, k = 1) => [0, 1].map((i) => (a[i] / Math.max(1, b[i])).toFixed(k)).join(':')
  const shape = `  모양 — 수비 줄 높이 ${r(M.line, M.dn, 0)}m · 블록 길이 ${r(M.len, M.dn, 0)}m · 공 되찾은 자리 ${r(M.winU, M.winN, 0)}m (상대 진영에서 ${[0, 1].map((i) => (M.winHigh[i] / N).toFixed(1)).join(':')}번) · 상대 빌드업 때 10m 안 압박 ${r(M.pressN, M.pn2, 2)}명 · 되찾고 슛까지 ${r(M.shotT, M.shotN)}초·패스 ${r(M.shotP, M.shotN)}개 · 8초 안 슛 ${[0, 1].map((i) => (M.fast[i] / N).toFixed(1)).join(':')}`
  console.log(`\n${name}\n  승무패 ${S.w.join('-')} · 골 ${f(S.g[0], 2)}:${f(S.g[1], 2)} · 슛 ${f(S.sh[0])}:${f(S.sh[1])} · 점유율 ${((S.poss / N) * 100).toFixed(0)}% · 패스 ${f(S.pass[0], 0)}:${f(S.pass[1], 0)} (성공 ${((S.ok[0] / S.pass[0]) * 100).toFixed(0)}%:${((S.ok[1] / S.pass[1]) * 100).toFixed(0)}%) · 긴 패스 ${((S.loft[0] / S.pn[0]) * 100).toFixed(0)}%:${((S.loft[1] / S.pn[1]) * 100).toFixed(0)}% · 태클 ${f(S.tk[0])}:${f(S.tk[1])} · 파울 ${f(S.foul[0])}:${f(S.foul[1])} · 오프사이드 ${f(S.off[0])}:${f(S.off[1])}
  끝날 때 피로 ${((S.tired[0] / N) * 100).toFixed(0)}%:${((S.tired[1] / N) * 100).toFixed(0)}% · 전반 골 ${f(S.gh[0][0], 2)}:${f(S.gh[1][0], 2)} · 후반 골 ${f(S.gh[0][1], 2)}:${f(S.gh[1][1], 2)}
${shape}`)
}
