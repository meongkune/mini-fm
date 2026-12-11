// 22명 위치를 글자 격자로 찍는다 (4-4-2끼리 한 경기, 공이 살아 있는 500·900·1300·1700·2100초). 대문자 = A팀(오른쪽으로 공격), 소문자 = B팀. G 골키퍼 · C 센터백 · F 풀백 · M 미드필더 · S 공격수 · * 공 가진 선수
//   node tools/live_snap.mjs      대형이 무너졌는지는 평균 수치보다 이걸 직접 보는 것이 빠르다 (기록 121)
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'frontend'); const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js'); if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js'); const { tacOf } = await imp('engine/tactics.js')
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const FM = ["4-4-2","4-4-2","4-4-2","4-4-2"]; let shots=[500,900,1300,1700,2100]; let si=0
for (let g = 0; g < 1; g++) { const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4] }), tac({ formation: FM[(g + 1) % 4] })], rng: rngOf(7000 + g) })
  LV.runLive(L, (S) => { if (si >= shots.length || S.clock < shots[si] || S.dead || !S.ball.owner) return; si++; const o=S.byId[S.ball.owner]; console.log(`\n── ${Math.round(S.clock)}초 · 공: ${o.side===0?"A":"B"}팀 ${o.slot} (A는 오른쪽으로 공격) ──`); const G=[]; for(let r=0;r<17;r++){G.push(Array(53).fill(" ."))} for(const p of S.players){const c=Math.min(52,Math.max(0,Math.round(p.x/2))), r=Math.min(16,Math.max(0,Math.round(p.y/4))); const lab=(p.gk?"G":p.slot[0]==="C"&&p.slot[1]==="B"?"c":p.slot==="LB"||p.slot==="RB"?"f":p.pos==="MF"?"m":"s"); G[r][c]=(p.side===0?lab.toUpperCase():lab)+(p.id===o.id?"*":" ")} console.log(G.map(r=>r.join("")).join("\n")) }) }
