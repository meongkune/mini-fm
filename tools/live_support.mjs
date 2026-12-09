// 공격에 사람이 붙는가: 슛·크로스 순간 공 근처(14m 뒤부터 앞)에 있는 같은 팀 필드 선수 수, 상대 3분의 1에 머문 시간
//   node tools/live_support.mjs [경기 수]   (LIVE='{"develop":0}' 로 손잡이 비교 · PH=possession 으로 두 팀 철학 지정 · PH=possession,counter 는 홈,원정)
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
const N = Number(process.argv[2] || 16)
const PH = (process.env.PH || '').split(',').filter(Boolean)
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
const Z = () => ({ shots: 0, sup: 0, supN: 0, box: 0, stay: 0, stayN: 0, stays: [], fbUp: 0, fbN: 0, by: { DF: 0, MF: 0, FW: 0 }, end: {}, opt: 0, rest: 0, hN: 0, pin: 0, brkN: 0, brkStay: 0, setN: 0, setStay: 0 })
const R = [Z(), Z()] // 홈·원정 따로 (철학을 한쪽만 바꿨을 때 비교)
let G = 0, goals = 0, shots = 0, pass = 0, passOk = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  const fa = FM[g % 4], fb = FM[(g + 1) % 4]
  const L = LV.createLive({ lineups: [xi(a, fa), xi(b, fb)], tactics: [tac({ formation: fa, ...(PH[0] ? { phil: PH[0] } : {}) }), tac({ formation: fb, ...(PH[1] || PH[0] ? { phil: PH[1] || PH[0] } : {}) })], rng: rngOf(4000 + g) })
  let ei = 0, inAt = [null, null], inEv = [0, 0], inBrk = [false, false]
  LV.runLive(L, (S) => {
    const U = (side, x) => (S.players.find((p) => p.side === side && p.gk).x < 52 ? x : 105 - x)
    for (; ei < S.events.length; ei++) { const e = S.events[ei]; if (e.type !== 'shot') continue; const p = S.byId[e.p]; if (!p) continue
      const Q = R[p.side]; const u = U(p.side, p.x); let n = 0, bx = 0
      for (const m of S.players) if (m.side === p.side && !m.gk && m.id !== p.id) { const um = U(p.side, m.x); if (um > u - 14) n++; if (um > 88.5 && Math.abs(m.y - 34) < 20.2) bx++ }
      Q.sup += n; Q.box += bx; Q.supN++; Q.by[p.pos] = (Q.by[p.pos] || 0) + 1 }
    const o = S.ball.owner ? S.byId[S.ball.owner] : null
    for (const side of [0, 1]) {
      const Q = R[side]
      const inThird = o && o.side === side && !S.dead && U(side, S.ball.x) > 70
      if (inThird && inAt[side] == null) { inAt[side] = S.t; inEv[side] = S.events.length; inBrk[side] = !!(S.brk && S.brk.side === side && S.t < S.brk.until) }
      if (o && o.side !== side && inAt[side] != null || S.dead && inAt[side] != null) {
        const dur = S.t - inAt[side]; Q.stay += dur; Q.stayN++; Q.stays.push(dur)
        if (inBrk[side]) { Q.brkN++; Q.brkStay += dur } else { Q.setN++; Q.setStay += dur }
        const evs = S.events.slice(inEv[side]); let why = 'etc'
        if (evs.some((e) => e.type === 'shot' && e.side === side)) why = '슛'
        else if (evs.some((e) => e.type === 'foul')) why = '반칙'
        else if (evs.some((e) => e.type === 'offside')) why = '오프사이드'
        else if (S.dead) why = '밖으로(' + S.dead.type + ')'
        else { const last = [...evs].reverse().find((e) => e.type === 'tackle' || e.type === 'intercept' || e.type === 'heavy'); why = last ? (last.type === 'tackle' ? '태클' : last.type === 'intercept' ? '패스 끊김' : '놓침') : '흐른 공' }
        Q.end[why] = (Q.end[why] || 0) + 1
        for (const e of evs) if (e.type === 'pass' && e.side === side) Q.pin++
        inAt[side] = null
      }
      if (inThird) {
        for (const m of S.players) if (m.side === side && (m.slot === 'LB' || m.slot === 'RB')) { Q.fbN++; Q.fbUp += U(side, S.ball.x) - U(side, m.x) }
        // 공 가진 선수 18m 안의 동료(패스 선택지)와 공보다 12m 넘게 뒤에 남은 필드 선수(뒤에 남는 수비)
        let opt = 0, rest = 0
        for (const m of S.players) if (m.side === side && !m.gk && m.id !== o.id) { if (Math.hypot(m.x - o.x, m.y - o.y) < 18) opt++; if (U(side, m.x) < U(side, o.x) - 12) rest++ }
        Q.opt += opt; Q.rest += rest; Q.hN++
      }
    }
  })
  G++; for (const i of [0, 1]) { goals += L.stats[i].goals; shots += L.stats[i].shots; pass += L.stats[i].passes; passOk += L.stats[i].passOk; R[i].shots += L.stats[i].shots }
}
const sum = (k) => R[0][k] + R[1][k]
console.log(`${G}경기${PH.length ? ' (' + PH.join(' 대 ') + ')' : ''} · 골 ${(goals / G).toFixed(2)} · 슛 ${(shots / G).toFixed(1)} · 패스 성공 ${(passOk / pass * 100).toFixed(0)}% (${(pass / G).toFixed(0)}개)`)
const show = (Q, name) => {
  const tot = Q.by.DF + Q.by.MF + Q.by.FW
  const st = [...Q.stays].sort((x, y) => x - y)
  console.log(`${name}슛 순간 곁에 있는 동료 ${(Q.sup / Q.supN).toFixed(1)}명 · 박스 안 동료 ${(Q.box / Q.supN).toFixed(1)}명 · 상대 3분의 1에 머문 시간 ${(Q.stay / Q.stayN).toFixed(1)}초 (가운데 값 ${st[st.length >> 1]?.toFixed(1)} · 경기당 ${(Q.stayN / G).toFixed(0)}번 · 그동안 패스 ${(Q.pin / Q.stayN).toFixed(1)}개) · 그때 풀백은 공보다 ${(Q.fbUp / Q.fbN).toFixed(0)}m 뒤`)
  console.log(`  역습 상태로 들어감 ${Q.brkN}번 ${(Q.brkStay / Math.max(1, Q.brkN)).toFixed(1)}초 · 아닐 때 ${Q.setN}번 ${(Q.setStay / Math.max(1, Q.setN)).toFixed(1)}초 · 공 주변 18m 동료 ${(Q.opt / Q.hN).toFixed(1)}명 · 공보다 12m 넘게 뒤에 남은 선수 ${(Q.rest / Q.hN).toFixed(1)}명`)
  console.log(`  끝난 이유: ${Object.entries(Q.end).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${(v / Q.stayN * 100).toFixed(0)}%`).join(' · ')}`)
  console.log(`  슛 비중: 공격수 ${(Q.by.FW / tot * 100).toFixed(0)}% · 미드필더 ${(Q.by.MF / tot * 100).toFixed(0)}% · 수비수 ${(Q.by.DF / tot * 100).toFixed(0)}% · 슛 ${(Q.shots / G).toFixed(1)}`)
}
if (PH.length === 2 && PH[0] !== PH[1]) { show(R[0], `[홈 ${PH[0]}] `); show(R[1], `[원정 ${PH[1]}] `) }
else { const Q = Z(); for (const k of Object.keys(Q)) { if (typeof Q[k] === 'number') Q[k] = sum(k) } Q.stays = [...R[0].stays, ...R[1].stays]; for (const i of [0, 1]) { for (const k in R[i].by) Q.by[k] += R[i].by[k]; for (const k in R[i].end) Q.end[k] = (Q.end[k] || 0) + R[i].end[k] } show(Q, '') }
