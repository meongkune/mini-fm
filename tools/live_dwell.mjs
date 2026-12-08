// 공격 한 번의 길이: 상대 진영 3분의 1에 들어간 뒤 어떻게 끝나는지, 슛 하나당 패스·박스 안 동작이 몇 번인지
//   실제 기준은 tools/real/pl_matches.json (node tools/pl_matches.mjs)
//   node tools/live_dwell.mjs [경기 수=24]      손잡이 실험: LIVE='{"xgK":1.2}' node tools/live_dwell.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 24
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
const GRP = { ST: 'ST', LW: 'W', RW: 'W', LM: 'W', RM: 'W', AM: 'AM', CM: 'CM', DM: 'CM', LB: 'FB', RB: 'FB', LWB: 'FB', RWB: 'FB', CB: 'CB', GK: 'GK' }

const ends = {}, durBy = {}, T = { games: 0, shots: 0, goals: 0, accOpp: 0, accOwn: 0, pass: 0, boxAct: 0, visits: 0, visitPass: 0, visitPlayers: 0, shotVisitDur: [], dur: [], shotBy: {}, touchBy: {}, held: 0 }
const PT = {}
const ptAdd = (pd, ok) => { if (!pd || !pd.kind) return; (PT[pd.kind] ||= [0, 0])[0]++; if (ok) PT[pd.kind][1]++ }
const add = (o, k, v = 1) => { o[k] = (o[k] || 0) + v }
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]; if (a === b) continue
  // 전술 지시를 건드리지 않은 기본 상태 (전형만 바꾼다)
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4] }), tac({ formation: FM[(g + 1) % 4] })], rng: rngOf(7000 + g) })
  T.games++
  let ei = 0, v = null, pend = null, lastOwner = null
  const close = (why, t) => { if (!v) return; add(ends, why); (durBy[why] ||= []).push(t - v.t0); T.dur.push(t - v.t0); T.visits++; T.visitPass += v.pass; T.visitPlayers += v.who.size; if (why === 'shot') T.shotVisitDur.push(t - v.t0); v = null }
  LV.runLive(L, (S) => {
    const side = S.poss
    const uo = side === 0 ? S.ball.x : 105 - S.ball.x
    const inF = !S.dead && uo > 70
    // 받은 패스가 닿았는가
    const ow = S.ball.owner ? S.byId[S.ball.owner] : null
    if (ow && ow.id !== lastOwner) {
      if (pend) { ptAdd(pend, ow.side === pend.side && ow.id !== pend.from); if (ow.side === pend.side && ow.id !== pend.from) { const fu = pend.side === 0 ? pend.x : 105 - pend.x; if (fu > 52.5) T.accOpp++; else T.accOwn++ } pend = null }
      const ou = ow.side === 0 ? ow.x : 105 - ow.x
      if (ou > 70) add(T.touchBy, GRP[ow.slot] || ow.slot)
      if (ou > 88.5 && Math.abs(ow.y - 34) < 20.16) T.boxAct++
      if (v && ow.side === v.side) v.who.add(ow.id)
      lastOwner = ow.id
    }
    if (!ow) lastOwner = null
    for (; ei < S.events.length; ei++) {
      const e = S.events[ei]
      if (e.type === 'pass') { const p = S.byId[e.from]; T.pass++; if (pend) ptAdd(pend, false); const m = S.byId[e.to]; const pu = e.side === 0 ? p.x : 105 - p.x, mu = e.side === 0 ? m.x : 105 - m.x; const inb = mu > 88.5 && Math.abs(m.y - 34) < 20.16; pend = { side: e.side, from: e.from, x: p.x, y: p.y, kind: pu > 66 ? (e.through ? '침투 패스' : e.loft && inb ? '크로스(박스 안으로 띄움)' : e.loft ? '긴 패스' : inb ? '박스 안으로 땅볼' : mu < pu - 3 ? '뒤로 짧게' : mu > pu + 3 ? '앞으로 짧게' : '옆으로 짧게') + (GRP[m.slot] === 'ST' ? ' →ST' : '') : null }; if (v && e.side === v.side) v.pass++ }
      if (e.type === 'shot') { T.shots++; if (e.res === 'goal') T.goals++; add(T.shotBy, GRP[S.byId[e.p].slot] || '?'); if (v && e.side === v.side) close('shot', S.t); else { add(ends, 'shot(밖에서)') } }
      if (v && e.type === 'tackle' && e.side !== v.side) close(e.out ? 'tackle→코너/밖' : 'tackle', S.t)
      if (v && e.type === 'intercept' && e.side !== v.side) close('intercept', S.t)
      if (v && e.type === 'foul') close(e.side !== v.side ? '반칙 얻음' : '공격 반칙', S.t)
      if (v && e.type === 'offside') close('offside', S.t)
      if (v && e.type === 'restart') close(e.side === v.side ? '다시 시작(우리 공: ' + e.kind + ')' : '다시 시작(상대 공: ' + e.kind + ')', S.t)
    }
    if (v && (!inF || side !== v.side)) close(side !== v.side ? '흐른 공을 잃음' : '뒤로 물러남', S.t)
    if (!v && inF && ow && ow.side === side) v = { side, t0: S.t, pass: 0, who: new Set([ow.id]) } // 공격 선수가 그 지역에서 공을 잡은 때부터 센다
  })
}
const G = T.games, sh = T.shots
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0 }
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)
console.log(`경기 ${G} · 경기당 골 ${(T.goals / G).toFixed(2)} · 슛 ${(sh / G).toFixed(1)} · 패스 ${(T.pass / G).toFixed(0)}`)
console.log('\n[1] 공격 한 번의 길이 (오른쪽은 실제 39경기)')
console.log('슛 하나당 상대 진영 정확한 패스', (T.accOpp / sh).toFixed(1), '   실제 14.1')
console.log('슛 하나당 상대 박스 안에서 공 잡음', (T.boxAct / sh).toFixed(2), ' 실제 2.04(터치)')
console.log('정확한 패스 중 상대 진영 비중  ', (100 * T.accOpp / (T.accOpp + T.accOwn)).toFixed(0) + '%', '   실제 49%')
console.log('\n[2] 상대 3분의 1 진입: 경기당', (T.visits / G).toFixed(0), '번 · 머문 시간 중앙값', med(T.dur).toFixed(1), '평균', mean(T.dur).toFixed(1), '초 · 한 번에 패스', (T.visitPass / T.visits).toFixed(2), '개 · 공 만진 선수', (T.visitPlayers / T.visits).toFixed(2), '명')
console.log('    슛으로 끝난 진입이 머문 시간: 중앙값', med(T.shotVisitDur).toFixed(1), '평균', mean(T.shotVisitDur).toFixed(1))
console.log('\n[3] 진입이 끝난 이유 (경기당 횟수 · 비중 · 그때까지 머문 시간 중앙값)')
const tot = Object.entries(ends).filter(([k]) => durBy[k]).reduce((s, [, n]) => s + n, 0)
for (const [k, n] of Object.entries(ends).sort((x, y) => y[1] - x[1])) console.log(k.padEnd(28), (n / G).toFixed(1).padStart(5), durBy[k] ? ((100 * n / tot).toFixed(0) + '%').padStart(5) : '     ', durBy[k] ? med(durBy[k]).toFixed(1).padStart(5) : '')
console.log('\n[5] 상대 3분의 1에서 찬 패스: 종류별 경기당 횟수 · 성공률')
for (const [k, [n, ok]] of Object.entries(PT).sort((x, y) => y[1][0] - x[1][0])) console.log(k.padEnd(26), (n / G).toFixed(1).padStart(5), ((100 * ok / n).toFixed(0) + '%').padStart(5))
console.log('\n[4] 상대 3분의 1에서 공을 잡은 횟수(경기당) / 슛(경기당)')
for (const k of ['ST', 'W', 'AM', 'CM', 'FB', 'CB']) console.log(k.padEnd(4), ((T.touchBy[k] || 0) / G).toFixed(1).padStart(6), ((T.shotBy[k] || 0) / G).toFixed(1).padStart(6))
