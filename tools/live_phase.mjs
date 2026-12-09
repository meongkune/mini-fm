// 전개 단계 들여다보기: 상대 3분의 1에 들어간 뒤의 장면을 0.5초마다 글로 찍는다 (누가 공을 갖고, 곁에 몇 명, 수비가 얼마나 붙었고, 어떻게 끝났나)
//   node tools/live_phase.mjs [장면 수=10] [seed=4000]   (LIVE='{"develop":0}' · PH=possession · ONLY=intercept 는 그렇게 끝난 장면만)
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
const MAX = Number(process.argv[2] || 10), seed = Number(process.argv[3] || 4000)
const ph = process.env.PH ? { phil: process.env.PH } : {}
const FMN = process.env.FM || '4-3-3'
const L = LV.createLive({ lineups: [xi(d.teams[0], FMN), xi(d.teams[5], FMN)], tactics: [tac({ formation: FMN, ...ph }), tac({ formation: FMN, ...ph })], rng: rngOf(seed) })
const ONLY = process.env.ONLY
let buf = []
const out = (t) => buf.push(t)
let ei = 0, at = null, side = -1, shown = 0, lastS = -9
LV.runLive(L, (S) => {
  if (shown >= MAX) return
  const U = (sd, x) => (sd === 0 ? x : 105 - x)
  const o = S.ball.owner ? S.byId[S.ball.owner] : null
  if (at == null && o && !S.dead && U(o.side, S.ball.x) > 70) {
    at = S.t; side = o.side; lastS = -9; ei = S.events.length
    buf = ['', `── ${S.t.toFixed(1)}초 · ${side ? '원정' : '홈'}${S.brk && S.brk.side === side && S.t < S.brk.until ? ' (역습 상태)' : ''}`]
  }
  if (at == null) return
  const n = (id) => S.byId[id]?.slot ?? '?'
  const T = `   +${(S.t - at).toFixed(1)}`
  for (; ei < S.events.length; ei++) {
    const e = S.events[ei]
    if (e.type === 'pass') {
      const p = S.byId[e.from], m = S.byId[e.to], de = S.ball.dest
      let nd = 99, nl = 99
      for (const q of S.players) if (q.side !== p.side && !q.gk) {
        nd = Math.min(nd, Math.hypot(q.x - de.x, q.y - de.y))
        const vx = de.x - p.x, vy = de.y - p.y
        const k = Math.max(0, Math.min(1, ((q.x - p.x) * vx + (q.y - p.y) * vy) / (vx * vx + vy * vy)))
        if (k > 0.05) nl = Math.min(nl, Math.hypot(q.x - p.x - vx * k, q.y - p.y - vy * k))
      }
      out(`${T} 패스 ${n(e.from)}→${n(e.to)}${e.loft ? ' (띄움)' : ''}${e.through ? ' (뒷공간)' : ''} ${Math.hypot(de.x - p.x, de.y - p.y).toFixed(0)}m · 앞으로 ${((de.x - p.x) * (p.side ? -1 : 1)).toFixed(0)}m · 받는 선수가 갈 거리 ${Math.hypot(de.x - m.x, de.y - m.y).toFixed(1)}m · 도착점 수비 ${nd.toFixed(1)}m · 길 옆 수비 ${nl.toFixed(1)}m`)
    } else if (e.type === 'shot') out(`${T} 슛 ${n(e.p)} ${e.d?.toFixed(0)}m xg ${e.xg?.toFixed(2)} ${e.res}${e.head ? ' 머리' : ''}`)
    else if (['tackle', 'intercept', 'foul', 'heavy', 'takeon', 'clear', 'offside'].includes(e.type)) out(`${T} ${e.type} ${n(e.p)}${e.ok != null ? (e.ok ? ' 성공' : ' 실패') : ''}`)
  }
  if ((o && o.side !== side) || S.dead) {
    out(`   끝 ${(S.t - at).toFixed(1)}초 — ${S.dead ? S.dead.type : '상대 공'}`)
    if (!ONLY || buf.slice(-3).join(' ').includes(ONLY)) { console.log(buf.join('\n')); shown++ }
    at = null
    return
  }
  if (o && S.t - lastS >= 0.5) {
    lastS = S.t
    let sup = 0, bx = 0, nod = 99, rest = 0
    for (const m of S.players) {
      if (m.side === side && !m.gk && m.id !== o.id) { if (U(side, m.x) > U(side, o.x) - 14) sup++; if (U(side, m.x) > 88.5 && Math.abs(m.y - 34) < 20.2) bx++; if (U(side, m.x) < U(side, o.x) - 12) rest++ }
      if (m.side !== side && !m.gk) nod = Math.min(nod, Math.hypot(m.x - o.x, m.y - o.y))
    }
    const off = (f) => S.players.filter((m) => m.side === side && f(m)).map((m) => (U(side, m.x) - U(side, o.x)).toFixed(0)).join('/')
    out(`${T} ${o.slot} u${U(side, o.x).toFixed(0)} y${o.y.toFixed(0)} · 수비 ${nod.toFixed(1)}m · 곁 ${sup} 박스 ${bx} 뒤 ${rest} · 풀백 ${off((m) => /^(LB|RB|LWB|RWB)$/.test(m.slot))} 미드 ${off((m) => m.pos === 'MF' && m.id !== o.id)} 센터백 ${off((m) => m.slot === 'CB')}${(o.shield ?? 0) > S.t ? ' · 지킴' : ''}${(o.hold ?? 0) > S.t ? ' · 천천히' : ''}`)
  }
})
