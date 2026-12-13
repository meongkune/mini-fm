// 실시간 시뮬레이션 어색함 점검: 여러 경기를 돌리며 '말이 안 되는 상태'를 센다
//   node tools/live_audit.mjs [경기 수=20]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 20
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const PH = ['possession', 'balanced', 'counter', 'direct']
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
const W = 105
const issues = {}
const bump = (k, ex) => { (issues[k] ??= { n: 0, ex: [] }).n++; if (issues[k].ex.length < 3) issues[k].ex.push(ex) }
const M = { deadT: 0, liveT: 0, deadN: 0, deadMax: 0, len: [0, 0], wid: [0, 0], lenN: 0, ownT: 0, looseT: 0, hold: [], pass: 0, shotD: [], wait: {}, waitN: {}, seq: [] }
let games = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20]
  const b = d.teams[(g * 7 + 5) % 20]
  if (a === b) continue
  games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(3000 + g) })
  let still = 0
  let lastBall = { x: 52, y: 34 }
  let ownerSince = 0
  let lastOwner = null
  let deadStart = null
  let deadType = null
  let seen = 0
  let seq = 0
  let seqSide = null
  let lastPass = null
  let ping = 0
  let lastDead = -99
  const tag = () => `경기${g} ${L.t.toFixed(0)}초`
  LV.runLive(L, (S) => {
    const bl = S.ball
    if (!Number.isFinite(bl.x) || !Number.isFinite(bl.y)) bump('공 좌표가 깨짐', tag())
    for (const p of S.players) if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) bump('선수 좌표가 깨짐', tag())
    if (S.dead) { M.deadT += 0.1; if (deadStart == null) { deadStart = S.t; deadType = S.dead.type } }
    else {
      M.liveT += 0.1
      if (deadStart != null) { const w = S.t - deadStart; M.deadN++; M.deadMax = Math.max(M.deadMax, w); M.wait[deadType] = (M.wait[deadType] || 0) + w; M.waitN[deadType] = (M.waitN[deadType] || 0) + 1; if (w > 12) bump('재개까지 12초 넘게 걸림', `${tag()} ${deadType} ${w.toFixed(0)}초`); deadStart = null; lastDead = S.t }
      if (!bl.owner && Math.hypot(bl.x - lastBall.x, bl.y - lastBall.y) < 0.05) { still += 0.1; if (Math.abs(still - 3) < 0.05) bump('주인 없는 공이 3초 넘게 멈춰 있음', tag()) } else still = 0
      if (bl.owner) M.ownT += 0.1; else M.looseT += 0.1
      if (bl.owner === lastOwner && bl.owner) { ownerSince += 0.1; const p = S.byId[bl.owner]; if (Math.abs(ownerSince - (p.gk ? 9 : 7)) < 0.05) bump(p.gk ? '골키퍼가 공을 9초 넘게 가짐' : '필드 선수가 공을 7초 넘게 가짐', `${tag()} ${p.name}`) }
      else { if (lastOwner && ownerSince > 0) M.hold.push(ownerSince); ownerSince = 0; lastOwner = bl.owner }
      if (Math.round(S.t * 10) % 10 === 0 && S.t - lastDead > 8) {
        for (const s of [0, 1]) {
          const f = S.players.filter((p) => p.side === s && !p.gk)
          const xs = f.map((p) => p.x)
          const ys = f.map((p) => p.y)
          const len = Math.max(...xs) - Math.min(...xs)
          const wid = Math.max(...ys) - Math.min(...ys)
          M.len[s] += len; M.wid[s] += wid
          if (len < 14) bump('팀 길이가 14m보다 짧게 뭉침', `${tag()} 팀${s} ${len.toFixed(0)}m`)
          if (len > 70) bump('팀 길이가 70m 넘게 늘어짐', `${tag()} 팀${s} ${len.toFixed(0)}m`)
          if (wid < 18) bump('팀 폭이 18m보다 좁게 뭉침', `${tag()} 팀${s} ${wid.toFixed(0)}m`)
        }
        M.lenN++
        for (const k of S.players.filter((p) => p.gk)) { const gx = k.side === 0 ? 0 : W; if (Math.abs(k.x - gx) > 30 && S.ball.owner !== k.id) bump('골키퍼가 골문에서 30m 넘게 나감', `${tag()} ${k.name} ${Math.abs(k.x - gx).toFixed(0)}m`) }
        for (let i = 0; i < S.players.length; i++) for (let j = i + 1; j < S.players.length; j++) { const p = S.players[i]; const q = S.players[j]; if (p.side === q.side && Math.hypot(p.x - q.x, p.y - q.y) < 0.4) bump('같은 팀 선수 둘이 겹쳐 섬', `${tag()} ${p.name}/${q.name}`) }
      }
    }
    lastBall = { x: bl.x, y: bl.y }
    for (; seen < S.events.length; seen++) {
      const e = S.events[seen]
      if (e.type === 'pass') {
        M.pass++
        if (e.side === seqSide) seq++; else { if (seq) M.seq.push(seq); seq = 1; seqSide = e.side }
        if (lastPass && e.to === lastPass.from && e.from === lastPass.to) { ping++; if (ping === 3) bump('두 선수가 공을 네 번 연달아 주고받음', tag()) } else ping = 0
        lastPass = e
      } else if (e.type === 'tackle' || e.type === 'intercept' || e.type === 'restart') { if (seq) M.seq.push(seq); seq = 0; seqSide = null; ping = 0; lastPass = null }
      if (e.type === 'shot' && !e.pen) { M.shotD.push(e.d); if (e.d > 32) bump('32m 넘는 거리에서 슛', `${tag()} ${e.d.toFixed(0)}m`); if (e.xg < 0.012 && !e.sp) bump('득점 확률 1.2% 미만인 슛', `${tag()} ${e.d.toFixed(0)}m xg ${e.xg.toFixed(3)}`) }
    }
  })
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)
const pct = (a, q) => [...a].sort((x, y) => x - y)[Math.floor(a.length * q)] ?? 0
console.log(`경기 ${games} · 플레이 ${(M.liveT / games / 60).toFixed(1)}분 + 멈춘 시간 ${(M.deadT / games / 60).toFixed(1)}분 · 재개 ${(M.deadN / games).toFixed(0)}번(평균 ${(M.deadT / Math.max(1, M.deadN)).toFixed(1)}초, 최장 ${M.deadMax.toFixed(0)}초)`)
console.log(`재개 종류별 평균 대기: ${Object.keys(M.wait).map((k) => `${k} ${(M.wait[k] / M.waitN[k]).toFixed(1)}초×${(M.waitN[k] / games).toFixed(1)}`).join(' · ')}`)
console.log(`공: 소유 ${((M.ownT / (M.ownT + M.looseT)) * 100).toFixed(0)}% · 이동 중 ${((M.looseT / (M.ownT + M.looseT)) * 100).toFixed(0)}% · 한 번 잡고 있는 시간 평균 ${avg(M.hold).toFixed(1)}초(90% ${pct(M.hold, 0.9).toFixed(1)}초)`)
console.log(`패스 연속(끊기기 전까지): 평균 ${avg(M.seq).toFixed(1)}번 · 중앙값 ${pct(M.seq, 0.5)} · 90% ${pct(M.seq, 0.9)} · 최장 ${Math.max(0, ...M.seq)}`)
console.log(`팀 길이 평균 ${(M.len[0] / M.lenN).toFixed(0)}m / ${(M.len[1] / M.lenN).toFixed(0)}m · 폭 ${(M.wid[0] / M.lenN).toFixed(0)}m / ${(M.wid[1] / M.lenN).toFixed(0)}m · 슛 거리 평균 ${avg(M.shotD).toFixed(1)}m (10% ${pct(M.shotD, 0.1).toFixed(0)}m ~ 90% ${pct(M.shotD, 0.9).toFixed(0)}m)`)
const keys = Object.keys(issues).sort((x, y) => issues[y].n - issues[x].n)
if (!keys.length) console.log('걸린 항목 없음 (적어 둔 항목만 본다)')
for (const k of keys) { console.log(`✖ ${k}: ${issues[k].n}건 (경기당 ${(issues[k].n / games).toFixed(1)})`); for (const e of issues[k].ex) console.log('     예) ' + e) }
