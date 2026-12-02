// 쉬운 말 지시가 실제로 경기를 바꾸는지 본다: 같은 경기를 홈 팀 지시만 바꿔 가며 돌린다
//   node tools/live_opts.mjs [경기 수=40]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp(process.argv[3] === 'old' ? 'engine/_old_live.js' : 'engine/live.js')
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const { detailOf } = await imp('game/attributes.js')
const N = Number(process.argv[2]) || 40
const ONLY = process.argv[3]
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const dmap = (p) => { const x = detailOf(p); return Object.fromEntries(x.labels.map((l, i) => [l, x.values[i]])) }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role, D: dmap(p) } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
// 측면 수비 점검: 공 가진 선수가 수비 진영 측면에 있을 때, 앞을 막아선 수비가 있는가 · 그쪽 풀백은 어디 있는가
//   node tools/live_wide.mjs [경기 수=30] [old]
const S = { n: 0, front3: 0, front6: 0, none: 0, fbNear: 0, fbFar: 0, fbDist: 0, fbN: 0, dSum: 0, free2: 0 }
let games = 0
const FM = ['4-4-2', '4-3-3', '4-2-3-1']
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  if (a === b) continue
  games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 3]), xi(b, FM[(g + 1) % 3])], tactics: [tac({ formation: FM[g % 3], phil: 'balanced', pressing: 50 }), tac({ formation: FM[(g + 1) % 3], phil: 'balanced', pressing: 50 })], rng: rngOf(9000 + g) })
  let last = -1
  LV.runLive(L, (X) => {
    if (X.dead || !X.ball.owner || X.t - last < 0.5) return
    const o = X.byId[X.ball.owner]
    const dir = o.side === 0 ? 1 : -1
    const u = o.side === 0 ? o.x : 105 - o.x
    if (o.gk || u < 58 || u > 88 || Math.abs(o.y - 34) < 17) return
    last = X.t
    const B = u < 70 ? (S.A ||= {n:0,f3:0,f6:0,fb5:0,fb12:0}) : (S.B ||= {n:0,f3:0,f6:0,fb5:0,fb12:0}); B.n++
    S.n++
    let best = 99
    for (const q of X.players) if (q.side !== o.side && !q.gk && (q.x - o.x) * dir > -0.5) best = Math.min(best, Math.hypot(q.x - o.x, q.y - o.y))
    S.dSum += Math.min(best, 20)
    if (best < 3) B.f3++; if (best < 6) B.f6++
    if (best < 3) S.front3++
    if (best < 6) S.front6++; else S.none++
    const fb = X.players.find((q) => q.side !== o.side && ['LB', 'RB', 'LWB', 'RWB'].includes(q.slot) && Math.sign(q.y - 34) === Math.sign(o.y - 34))
    if (fb) { const dd = Math.hypot(fb.x - o.x, fb.y - o.y); S.fbN++; if (dd < 5) B.fb5++; if (dd > 12) B.fb12++; S.fbDist += dd; S.du=(S.du||0)+(fb.x-o.x)*dir; S.dy=(S.dy||0)+Math.abs(fb.y-o.y); if((fb.x-o.x)*dir<-2)S.beh=(S.beh||0)+1; if (dd < 5) S.fbNear++; if (dd > 12) S.fbFar++ }
    // 근처(10m)에 맡는 수비가 없는 동료 공격수
    for (const m of X.players) if (m.side === o.side && !m.gk && m.id !== o.id && Math.hypot(m.x - o.x, m.y - o.y) < 10) { let mk = false; for (const q of X.players) if (q.side !== o.side && !q.gk && Math.hypot(q.x - m.x, q.y - m.y) < 4) { mk = true; break } if (!mk) { S.free2++; break } }
  })
}
const pc = (v, n = S.n) => ((v / Math.max(1, n)) * 100).toFixed(0) + '%'
console.log(`${games}경기 · 측면(수비 진영)에서 공을 가진 순간 ${S.n}번 (0.5초마다)`)
console.log(`앞을 막아선 수비가 3m 안 ${pc(S.front3)} · 6m 안 ${pc(S.front6)} · 6m 안에 아무도 없음 ${pc(S.none)} · 평균 거리 ${(S.dSum / S.n).toFixed(1)}m`)
console.log(`그쪽 풀백: 5m 안 ${pc(S.fbNear, S.fbN)} · 12m 넘게 떨어짐 ${pc(S.fbFar, S.fbN)} · 평균 ${(S.fbDist / S.fbN).toFixed(1)}m`)
console.log(`근처에 맡는 수비 없는 동료 공격수가 있음 ${pc(S.free2)}`)

console.log(`풀백 위치: 공보다 골문 쪽으로 평균 ${(S.du/S.fbN).toFixed(1)}m · 옆으로 ${(S.dy/S.fbN).toFixed(1)}m · 공보다 뒤처짐(제쳐짐) ${pc(S.beh||0,S.fbN)} · 풀백 못 찾음 ${S.n-S.fbN}`)

for (const [nm, B] of [['중원 측면(골문까지 35~47m)', S.A], ['골문 가까운 측면(17~35m)', S.B]]) console.log(`${nm}: ${B.n}번 · 앞을 막은 수비 3m 안 ${pc(B.f3,B.n)} · 6m 안 ${pc(B.f6,B.n)} · 풀백 5m 안 ${pc(B.fb5,B.n)} · 풀백 12m 밖 ${pc(B.fb12,B.n)}`)
