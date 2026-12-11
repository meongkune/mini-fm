// 경기 박자: 90분 동안 패스·슛·경합이 몇 번인지, 소유권 한 번이 얼마나 길고 어떻게 끝나는지, 선수가 얼마나 뛰는지
//   실제(프리미어리그·open-football 기준): 패스 약 900 · 슛 25 · 골 2.75 · 파울 22 · 코너 10 · 소유권 한 번 약 15초 · 슛으로 끝나는 소유권 약 12% · 선수당 10~13km
//   node tools/live_tempo.mjs [경기 수=8]      손잡이 실험: LIVE='{"hold":2}' node tools/live_tempo.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 8
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
const PH = process.env.PH ? process.env.PH.split(',') : [undefined, undefined]
const E = {}, ends = {}, T = { games: 0, t: 0, clock: 0, poss: 0, possDur: 0, km: 0, walk: 0, samples: 0, third: [0, 0, 0], ms: 0 }
const C = { own: 0, c15: 0, two: 0, three: 0, run: 0, id: null, eps: 0, dur: 0, long: 0, vlong: 0, elong: 0, edge: false }
const PE = { n: 0, d: 0, s: 0, l: 0 }
const PL = { n: 0, d: 0, s: 0, l: 0, st: null, po: null, hold: 0, holdN: 0, hs: 0 }
const V = { own: 0, dist: 0, fly: 0, flyD: 0, still: 0, lb: null }
const add = (o, k, v = 1) => { o[k] = (o[k] || 0) + v }
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]; if (a === b) continue
  const mk = (i, fm) => tac({ formation: fm, ...(PH[i] ? { philosophy: PH[i] } : {}) })
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [mk(0, FM[g % 4]), mk(1, FM[(g + 1) % 4])], rng: rngOf(7000 + g) })
  T.games++
  let ei = 0, cur = L.poss, t0 = 0, shot = false, last = {}
  const t1 = Date.now()
  LV.runLive(L, (S) => {
    for (; ei < S.events.length; ei++) { const e = S.events[ei]; add(E, e.type === 'result' ? 'res_' + e.res : e.type === 'restart' ? 'r_' + e.kind : e.type); if (e.type === 'shot') shot = true; if (e.type === 'pass' && S.byId[e.from] && S.byId[e.to]) { const a = S.byId[e.from], c = S.byId[e.to], dd = Math.hypot(a.x - c.x, a.y - c.y); PE.n++; PE.d += dd; if (dd < 10) PE.s++; if (dd > 20) PE.l++ } }
    if (S.poss !== cur || S.dead) { if (S.t - t0 > 0.5) { T.poss++; T.possDur += S.t - t0; add(ends, shot ? '슛' : S.dead ? '멈춘 공' : '뺏김') } cur = S.poss; t0 = S.t; shot = false }
    if (!S.dead) { const u = S.poss === 0 ? S.ball.x : 105 - S.ball.x; T.third[u < 35 ? 0 : u < 70 ? 1 : 2]++ }
    { const o = S.ball.owner ? S.byId[S.ball.owner] : null; if (o && !o.gk && !S.dead) { let n15 = 0, n4 = 0; for (const p of S.players) if (p.side !== o.side && !p.gk) { const dd = Math.hypot(p.x - o.x, p.y - o.y); if (dd < 1.5) n15++; if (dd < 4) n4++ } C.own++; if (n15) C.c15++; if (n4 >= 2) C.two++; if (n4 >= 3) C.three++; if (n15 && C.id === o.id) C.run += LV.LIVE.dt; else { if (C.run > 0) { C.eps++; C.dur += C.run; if (C.run > 2) { C.long++; if (C.edge) C.elong++ } ; if (C.run > 4) C.vlong++ } C.run = n15 ? LV.LIVE.dt : 0; C.id = o.id; C.edge = Math.min(o.y, 68 - o.y) < 9 || (o.side === 0 ? o.x : 105 - o.x) > 88 } } }
    { const bb = S.ball; if (PL.po && !bb.owner) PL.st = { x: bb.x, y: bb.y, side: S.byId[PL.po]?.side }; if (!PL.po && bb.owner) { if (PL.st && !S.dead && S.byId[bb.owner].side === PL.st.side) { const dd = Math.hypot(bb.x - PL.st.x, bb.y - PL.st.y); PL.n++; PL.d += dd; if (dd < 10) PL.s++; if (dd > 20) PL.l++ } PL.st = null; PL.hs = S.t } if (PL.po && !bb.owner && !S.dead) { PL.hold += S.t - PL.hs; PL.holdN++ } PL.po = S.dead ? null : bb.owner }
    if (!S.dead) { const bb = S.ball, q = V.lb; if (q) { const dd = Math.hypot(bb.x - q.x, bb.y - q.y); if (dd < 6) { if (bb.owner) { V.own++; V.dist += dd; if (dd / LV.LIVE.dt < 1.5) V.still++ } else if (bb.z < 0.5) { V.fly++; V.flyD += dd } } } V.lb = { x: bb.x, y: bb.y } } else V.lb = null
    for (const p of S.players) { if (p.gk) continue; const q = last[p.id]; if (q) { const dd = Math.hypot(p.x - q.x, p.y - q.y); if (dd < 3) { T.km += dd; T.samples++; if (dd / LV.LIVE.dt < 2) T.walk++ } } last[p.id] = { x: p.x, y: p.y } }
  })
  T.ms += Date.now() - t1; T.t += L.t; T.clock += L.clock
}
const n = T.games, f = (k, dg = 1) => ((E[k] || 0) / n).toFixed(dg)
const th = T.third[0] + T.third[1] + T.third[2]
console.log(`${n}경기 · ${(T.ms / n).toFixed(0)}ms/경기 · 전체 ${(T.t / n / 60).toFixed(1)}분 · 공이 살아 있는 시간 ${(T.clock / n / 60).toFixed(1)}분 (실제 52~62)`)
console.log(`골 ${f('res_goal', 2)} (2.75) · 슛 ${f('shot')} (25) · 패스 ${f('pass', 0)} (900) · 파울 ${f('foul')} (22) · 코너 ${f('r_corner')} (10) · 스로인 ${f('r_throw')} (30~55) · 골킥 ${f('r_goalkick')} (10~22) · 오프사이드 ${f('offside')} (2~6)`)
console.log(`태클 ${f('tackle')} · 차단 ${f('intercept')} · 1대1 ${f('takeon')} (20~45) · 걷어냄 ${f('clear')} · 크로스 ${f('cross')} · 긴 터치 ${f('heavy')}`)
console.log(`소유권 ${(T.poss / n).toFixed(0)}번 (약 200) · 한 번 ${(T.possDur / T.poss).toFixed(1)}초 (약 15) · 끝: ${Object.entries(ends).map(([k, v]) => `${k} ${((v / T.poss) * 100).toFixed(0)}%`).join(' · ')} (슛 약 12%)`)
console.log(`공 위치(공 가진 팀 기준): 자기 진영 ${((T.third[0] / th) * 100).toFixed(0)}% · 가운데 ${((T.third[1] / th) * 100).toFixed(0)}% · 상대 진영 ${((T.third[2] / th) * 100).toFixed(0)}% (실제 약 30 · 45 · 25)`)
console.log(`선수당 뛴 거리 ${(T.km / n / 20 / 1000).toFixed(1)}km (10~13) · 걷기 이하 ${((T.walk / T.samples) * 100).toFixed(0)}% (45~75)`)
console.log(`붙은 수비: 공 가진 시간 중 1.5m 안에 수비 ${((C.c15 / C.own) * 100).toFixed(0)}% · 4m 안에 둘 이상 ${((C.two / C.own) * 100).toFixed(0)}% · 셋 이상 ${((C.three / C.own) * 100).toFixed(0)}% · 붙은 채 이어진 장면 ${(C.eps / n).toFixed(0)}번 평균 ${(C.dur / C.eps).toFixed(2)}초 · 2초 넘게 ${(C.long / n).toFixed(1)}번 · 4초 넘게 ${(C.vlong / n).toFixed(1)}번 · 그중 옆줄·골라인 근처 2초 넘게 ${(C.elong / n).toFixed(1)}번`)
console.log(`빠르기: 공 가진 선수 평균 초속 ${(V.dist / V.own / LV.LIVE.dt).toFixed(2)}m (실제 약 3~4) · 거의 서 있는 시간 ${((V.still / V.own) * 100).toFixed(0)}% · 땅볼 패스 평균 초속 ${(V.flyD / V.fly / LV.LIVE.dt).toFixed(1)}m (실제 약 12~15) · 공이 발에 있는 시간 ${((V.own / (V.own + V.fly)) * 100).toFixed(0)}%`)
console.log(`패스 길이: 평균 ${(PL.d / PL.n).toFixed(1)}m (실제 약 17~19) · 10m 안 ${((PL.s / PL.n) * 100).toFixed(0)}% · 20m 넘게 ${((PL.l / PL.n) * 100).toFixed(0)}% (실제 약 30%) · 공 잡고 놓기까지 평균 ${(PL.hold / PL.holdN).toFixed(1)}초 (실제 약 2~2.5)`)
console.log(`패스(찬 순간 받는 동료까지): 평균 ${(PE.d / PE.n).toFixed(1)}m · 10m 안 ${((PE.s / PE.n) * 100).toFixed(0)}% · 20m 넘게 ${((PE.l / PE.n) * 100).toFixed(0)}% · 공이 발을 떠났다 같은 팀에 닿은 횟수 ${(PL.n / n).toFixed(0)}`)
