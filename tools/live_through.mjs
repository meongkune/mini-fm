// 뒷공간 패스가 실제로 속도 경쟁으로 이어지는지 추적: 누가 먼저 닿았나
//   node tools/live_through.mjs [경기 수=12]   (원정 팀이 하이 블록 — 뒤가 넓다)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 12
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots('4-3-3').map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const t = { formation: '4-3-3', ...o }; const T = tacOf(t); return { ...t, phil: T.phil, press: T.press, T } }
const out = { shot: 0, goal: 0, att: 0, def: 0, gk: 0, outp: 0, off: 0 }
const by = [0, 0]
let tot = 0
const lines = []
for (let g = 0; g < N; g++) {
  const L = LV.createLive({ lineups: [xi(d.teams[g % 20]), xi(d.teams[(g + 3) % 20])], tactics: [tac({ phil: 'balanced', pressing: 50 }), tac({ phil: 'balanced', pressing: 80, line: 80 })], rng: rngOf(77 + g) })
  let cur = null
  let seen = 0
  LV.runLive(L, (S) => {
    for (; seen < S.events.length; seen++) {
      const e = S.events[seen]
      if (e.type === 'pass' && e.through) { tot++; by[e.side]++; cur = { t: S.t, side: e.side, to: e.to } }
      else if (cur && S.t - cur.t < 6 && (['shot', 'intercept', 'restart', 'tackle', 'offside'].includes(e.type) || (e.type === 'pass' && e.from === cur.to))) {
        const k = e.type === 'shot' ? 'shot' : e.type === 'intercept' ? (S.byId[e.p]?.gk ? 'gk' : 'def') : e.type === 'restart' ? 'outp' : e.type === 'offside' ? 'off' : e.type === 'pass' ? 'att' : 'def'
        out[k]++
        if (e.type === 'shot' && e.res === 'goal') out.goal++
        if (lines.length < 6) lines.push(`경기${g} ${cur.t.toFixed(0)}초 팀${cur.side} 뒷공간 패스 → ${(S.t - cur.t).toFixed(1)}초 뒤 ${e.type}${e.res ? ':' + e.res : ''}${e.kind ? ':' + e.kind : ''}`)
        cur = null
      }
    }
  })
}
console.log(`${N}경기 뒷공간 패스 ${tot}번 (경기당 ${(tot / N).toFixed(1)} · 보통 라인 상대로 ${(by[1] / N).toFixed(1)} / 하이 블록 상대로 ${(by[0] / N).toFixed(1)})`)
console.log(`받아서 슛 ${out.shot} (골 ${out.goal}) · 받아서 이어 감 ${out.att} · 수비가 먼저 ${out.def} · 골키퍼가 먼저 ${out.gk} · 밖으로·재개 ${out.outp}`)
console.log(lines.join('\n'))
