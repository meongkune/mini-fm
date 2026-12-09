// 공격에 사람이 붙는가: 슛·크로스 순간 공 근처(14m 뒤부터 앞)에 있는 같은 팀 필드 선수 수, 상대 3분의 1에 머문 시간
//   node tools/live_support.mjs [경기 수]   (LIVE='{"settle":1}' 로 손잡이 비교)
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
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
let G = 0, goals = 0, shots = 0, sup = 0, supN = 0, box = 0, stay = 0, stayN = 0, fbUp = 0, fbN = 0, by = { DF: 0, MF: 0, FW: 0 }, pass = 0, passOk = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  const fa = FM[g % 4], fb = FM[(g + 1) % 4]
  const L = LV.createLive({ lineups: [xi(a, fa), xi(b, fb)], tactics: [tac({ formation: fa }), tac({ formation: fb })], rng: rngOf(4000 + g) })
  let ei = 0, inAt = [null, null]
  LV.runLive(L, (S) => {
    const U = (side, x) => (S.players.find((p) => p.side === side && p.gk).x < 52 ? x : 105 - x)
    for (; ei < S.events.length; ei++) { const e = S.events[ei]; if (e.type !== 'shot') continue; const p = S.byId[e.p]; if (!p) continue
      const u = U(p.side, p.x); let n = 0, bx = 0
      for (const m of S.players) if (m.side === p.side && !m.gk && m.id !== p.id) { const um = U(p.side, m.x); if (um > u - 14) n++; if (um > 88.5 && Math.abs(m.y - 34) < 20.2) bx++ }
      sup += n; box += bx; supN++; by[p.pos] = (by[p.pos] || 0) + 1 }
    const o = S.ball.owner ? S.byId[S.ball.owner] : null
    for (const side of [0, 1]) {
      const inThird = o && o.side === side && !S.dead && U(side, S.ball.x) > 70
      if (inThird && inAt[side] == null) inAt[side] = S.t
      if (o && o.side !== side && inAt[side] != null || S.dead && inAt[side] != null) { stay += S.t - inAt[side]; stayN++; inAt[side] = null }
      if (inThird) for (const m of S.players) if (m.side === side && (m.slot === 'LB' || m.slot === 'RB')) { fbN++; fbUp += U(side, S.ball.x) - U(side, m.x) }
    }
  })
  G++; for (const i of [0, 1]) { goals += L.stats[i].goals; shots += L.stats[i].shots; pass += L.stats[i].passes; passOk += L.stats[i].passOk }
}
const tot = by.DF + by.MF + by.FW
console.log(`${G}경기 · 골 ${(goals / G).toFixed(2)} · 슛 ${(shots / G).toFixed(1)} · 패스 성공 ${(passOk / pass * 100).toFixed(0)}% (${(pass / G).toFixed(0)}개)`)
console.log(`슛 순간 곁에 있는 동료 ${(sup / supN).toFixed(1)}명 · 박스 안 동료 ${(box / supN).toFixed(1)}명 · 상대 3분의 1에 머문 시간 ${(stay / stayN).toFixed(1)}초 · 그때 풀백은 공보다 ${(fbUp / fbN).toFixed(0)}m 뒤`)
console.log(`슛 비중: 공격수 ${(by.FW / tot * 100).toFixed(0)}% · 미드필더 ${(by.MF / tot * 100).toFixed(0)}% · 수비수 ${(by.DF / tot * 100).toFixed(0)}%`)
