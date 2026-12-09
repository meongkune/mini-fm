// 빌드업과 세컨드볼을 잰다: 자기 진영 3분의 1에서 공을 잡은 뒤 하프라인을 넘기까지, 그리고 긴 공 뒤 떨어지는 공을 누가 줍는가
//   node tools/live_build.mjs [경기 수]   (LIVE='{"build":0}' 로 손잡이 비교 · PH=possession[,counter] 로 철학 지정 · SHOW=3 이면 장면 3개를 0.5초마다 글로)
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
const TA = process.env.TA ? JSON.parse(process.env.TA) : {} // 원정 팀 전술 덮어쓰기 (예: TA='{"pressing":80}')
const FMS = process.env.FM ? process.env.FM.split(',') : ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
let SHOW = Number(process.env.SHOW || 0)
const Z = () => ({ n: 0, ok: 0, lostOwn: 0, lostMid: 0, out: 0, dur: 0, durOk: 0, pass: 0, long: 0, opt: 0, wide: 0, tri: 0, over: 0, hN: 0, lostU: [], lb: 0, lbWin: 0, lbKeep: 0, lbMate: 0, lbOpp: 0, why: {} })
const R = [Z(), Z()]
let G = 0, goals = 0, shots = 0, pass = 0, passOk = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  const fa = FMS[g % FMS.length], fb = FMS[(g + 1) % FMS.length]
  const L = LV.createLive({ lineups: [xi(a, fa), xi(b, fb)], tactics: [tac({ formation: fa, ...(PH[0] ? { phil: PH[0] } : {}) }), tac({ formation: fb, ...(PH[1] || PH[0] ? { phil: PH[1] || PH[0] } : {}), ...TA })], rng: rngOf(4000 + g) })
  let ei = 0
  const ep = [null, null] // 진행 중인 빌드업
  const lbs = [] // 날아가는 긴 공
  let log = null
  LV.runLive(L, (S) => {
    const U = (side, x) => (S.players.find((p) => p.side === side && p.gk).x < 52 ? x : 105 - x)
    const o = S.ball.owner ? S.byId[S.ball.owner] : null
    for (; ei < S.events.length; ei++) {
      const e = S.events[ei]
      if (e.type === 'pass') {
        const E = ep[e.side]; if (E) { E.pass++; { const f0 = S.byId[e.from], t0 = S.byId[e.to], dd = S.ball.dest || t0; if (f0 && t0 && dd) { const len = Math.hypot(dd.x - f0.x, dd.y - f0.y), du = U(e.side, dd.x) - U(e.side, f0.x); E.lastP = (e.loft ? '뜬' : e.through ? '침투' : '땅') + ' ' + f0.pos + '→' + t0.pos + ' ' + (len < 12 ? '짧게' : len < 22 ? '중간' : '길게') + ' ' + (du < -3 ? '뒤로' : du < 8 ? '옆' : '앞으로') } } const f = S.byId[e.from], t = S.byId[e.to]; if (e.loft && f && t && Math.hypot(S.ball.dest?.x - f.x, S.ball.dest?.y - f.y) > 28) E.long++ }
        const f = S.byId[e.from]
        if (e.loft && f && S.ball.dest && U(e.side, f.x) < 50 && Math.hypot(S.ball.dest.x - f.x, S.ball.dest.y - f.y) > 30) lbs.push({ side: e.side, at: S.t, dest: { ...S.ball.dest }, first: null, snap: false })
      }
      if (ep[0] || ep[1]) for (const s of [0, 1]) if (ep[s]) ep[s].ev.push(e.type + (e.side === s ? '' : '(상대)'))
    }
    // 긴 공: 떨어질 즈음 주변 12m 인원, 첫 접촉, 4초 뒤 누가 갖고 있나
    for (const q of lbs) {
      const Q = R[q.side]
      if (!q.snap && (S.ball.z < 2.2 && S.t - q.at > 0.5 || S.ball.owner)) { q.snap = true; Q.lb++; for (const m of S.players) if (!m.gk && Math.hypot(m.x - q.dest.x, m.y - q.dest.y) < 12) { if (m.side === q.side) Q.lbMate++; else Q.lbOpp++ } }
      if (q.snap && q.first == null && o) { q.first = o.side; if (o.side === q.side) Q.lbWin++ }
      if (!q.done && (S.t - q.at > 5 || S.dead)) { q.done = true; if (q.snap && !S.dead && (o ? o.side : S.poss) === q.side) Q.lbKeep++ }
    }
    for (let i = lbs.length - 1; i >= 0; i--) if (lbs[i].done) lbs.splice(i, 1)
    for (const side of [0, 1]) {
      const Q = R[side]
      let E = ep[side]
      const ub = U(side, S.ball.x)
      if (!E && o && o.side === side && !S.dead && ub < 36) { E = ep[side] = { at: S.t, pass: 0, long: 0, ev: [], maxU: ub }; if (SHOW > 0 && !log) { SHOW--; log = { side, E, last: -9 }; console.log(`\n── 장면 (경기 ${g}, ${side ? '원정' : '홈'} ${S.tactics?.[side]?.formation} ${S.tactics?.[side]?.phil} · 상대 압박 ${S.tactics?.[1 - side]?.T?.press}) ──`) } }
      if (!E) continue
      E.maxU = Math.max(E.maxU, ub)
      if (o && o.side === side) {
        // 공 가진 선수 주변: 18m 안 동료(선택지), 그중 서로 40도 넘게 벌어진 쌍이 있나(삼각형), 공 뒤쪽 내 선수 대 달려드는 상대(자기 진영 안 공 22m 이내)
        const near = S.players.filter((m) => m.side === side && m.id !== o.id && Math.hypot(m.x - o.x, m.y - o.y) < 18)
        const ang = near.map((m) => Math.atan2(m.y - o.y, m.x - o.x))
        let tri = false; for (let i = 0; i < ang.length; i++) for (let j = i + 1; j < ang.length; j++) { let da = Math.abs(ang[i] - ang[j]); if (da > Math.PI) da = 2 * Math.PI - da; if (da > 0.7 && da < 2.6) tri = true }
        const mine = S.players.filter((m) => m.side === side && U(side, m.x) < ub + 12).length
        const opp = S.players.filter((m) => m.side !== side && !m.gk && U(side, m.x) < ub + 22).length
        Q.opt += near.length; Q.tri += tri ? 1 : 0; Q.over += mine - opp; Q.wide += S.players.filter((m) => m.side === side && !m.gk && Math.abs(m.y - 34) > 22 && U(side, m.x) > ub - 5 && U(side, m.x) < ub + 25).length; Q.hN++
      }
      let end = null
      if (o && o.side === side && ub > 55) end = 'ok'
      else if (o && o.side !== side) end = E.maxU > 50 || ub > 50 ? 'lostMid' : 'lostOwn'
      else if (S.dead) end = S.dead.side === side && E.maxU > 55 ? 'ok' : 'out'
      if (log && log.E === E && (S.t - log.last >= 0.5 || end)) {
        log.last = S.t
        const row = S.players.filter((m) => !m.gk).map((m) => `${m.side === side ? '' : '·'}${m.slot}(${U(side, m.x) | 0},${m.y | 0})${m.id === S.ball.owner ? '*' : ''}`)
        console.log(`${(S.t - E.at).toFixed(1)}s ${S.brk && S.brk.side === side && S.t < S.brk.until ? '[역습]' : ''}공(${ub | 0},${S.ball.y | 0}${S.ball.z > 1 ? ' 뜸' : ''}) | ${row.filter((x) => x[0] !== '·').join(' ')}\n      상대 ${row.filter((x) => x[0] === '·').join(' ')}`)
      }
      if (end) {
        Q.n++; Q[end]++; Q.dur += S.t - E.at; Q.pass += E.pass; Q.long += E.long
        if (end === 'ok') Q.durOk += S.t - E.at
        if (end === 'lostOwn' || end === 'lostMid') { Q.lostU.push(ub); const last = [...E.ev].reverse().find((x) => /상대/.test(x) && /tackle|intercept/.test(x)) || [...E.ev].reverse().find((x) => /heavy|clear|offside/.test(x)) || '흐른 공'; Q.why[last] = (Q.why[last] || 0) + 1; if (/intercept/.test(last) && E.lastP) { Q.ip = Q.ip || {}; Q.ip[E.lastP] = (Q.ip[E.lastP] || 0) + 1 } } if (E.lastP && end) { }
        if (log && log.E === E) { console.log(`  → ${end} · ${E.ev.join(' ')}`); log = null }
        ep[side] = null
      }
    }
  })
  G++; for (const i of [0, 1]) { goals += L.stats[i].goals; shots += L.stats[i].shots; pass += L.stats[i].passes; passOk += L.stats[i].passOk }
}
console.log(`\n${G}경기${PH.length ? ' (' + PH.join(' 대 ') + ')' : ''} · 골 ${(goals / G).toFixed(2)} · 슛 ${(shots / G).toFixed(1)} · 패스 성공 ${(passOk / pass * 100).toFixed(0)}% (${(pass / G).toFixed(0)}개)`)
const show = (Q, name) => {
  const pc = (v) => (v / Math.max(1, Q.n) * 100).toFixed(0) + '%'
  console.log(`${name}빌드업 경기당 ${(Q.n / G).toFixed(0)}번 · 하프라인 넘김 ${pc(Q.ok)} (평균 ${(Q.durOk / Math.max(1, Q.ok)).toFixed(1)}초) · 자기 진영에서 뺏김 ${pc(Q.lostOwn)} · 중원에서 뺏김 ${pc(Q.lostMid)} · 밖으로 ${pc(Q.out)}`)
  console.log(`  한 번에 패스 ${(Q.pass / Q.n).toFixed(1)}개 · 긴 공 ${(Q.long / Q.n).toFixed(2)}개 · 공 주변 18m 동료 ${(Q.opt / Q.hN).toFixed(1)}명 · 삼각형이 있던 비율 ${(Q.tri / Q.hN * 100).toFixed(0)}% · 공 근처 인원 차(내 팀 − 상대) ${(Q.over / Q.hN).toFixed(1)} · 앞쪽 측면에 벌린 동료 ${(Q.wide / Q.hN).toFixed(1)}명`)
  console.log(`  뺏긴 이유: ${Object.entries(Q.why).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(' · ')}`)
  if (Q.ip) console.log('  끊긴 패스: ' + Object.entries(Q.ip).sort((x, y) => y[1] - x[1]).slice(0, 9).map(([k, v]) => k + ' ' + v).join(' · '))
  console.log(`  긴 공 경기당 ${(Q.lb / G).toFixed(1)}개 · 첫 접촉을 내 팀이 ${(Q.lbWin / Math.max(1, Q.lb) * 100).toFixed(0)}% · 5초 뒤 내 공 ${(Q.lbKeep / Math.max(1, Q.lb) * 100).toFixed(0)}% · 떨어지는 곳 12m 안 내 팀 ${(Q.lbMate / Math.max(1, Q.lb)).toFixed(1)}명 대 상대 ${(Q.lbOpp / Math.max(1, Q.lb)).toFixed(1)}명`)
}
if (PH.length === 2 && PH[0] !== PH[1] || process.env.TA) { show(R[0], `[홈] `); show(R[1], `[원정] `) }
else { const Q = Z(); for (const k of Object.keys(Q)) if (typeof Q[k] === 'number') Q[k] = R[0][k] + R[1][k]; for (const i of [0, 1]) { for (const k in R[i].why) Q.why[k] = (Q.why[k] || 0) + R[i].why[k]; for (const k in (R[i].ip || {})) { Q.ip = Q.ip || {}; Q.ip[k] = (Q.ip[k] || 0) + R[i].ip[k] } } show(Q, '') }
