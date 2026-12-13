// 팀 모양 측정: 블록 길이·폭, 놓친 공격수, 수비 줄 간격, 서 있는 선수, 이동 거리 — 전술(기본·로우 블록·하이 블록)별로 나란히
//   node tools/live_shape.mjs [경기 수=12]        손잡이 실험: LIVE='{"team":1}' node tools/live_shape.mjs
//   홈 팀만 그 전술을 쓰고 원정은 기본. 표의 값은 홈 팀이 수비할 때(공 없을 때)·공격할 때의 모양이다
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
if (process.env.LIVE) Object.assign(LV.LIVE, JSON.parse(process.env.LIVE))
const { buildSlots } = await imp('engine/formation.js')
const { tacOf } = await imp('engine/tactics.js')
const N = Number(process.argv[2]) || 12
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const rngOf = (seed) => { let a = seed | 0; return { random: () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } } }
const WANT = { GK: 'GK', LB: 'DF', CB: 'DF', RB: 'DF', LWB: 'DF', RWB: 'DF', DM: 'MF', CM: 'MF', AM: 'MF', LM: 'MF', RM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' }
const xi = (t, fm) => { const pool = [...t.players].sort((a, b) => Math.max(b.att, b.def) - Math.max(a.att, a.def)); const u = new Set(); return buildSlots(fm).map((s) => { const p = pool.find((x) => !u.has(x.id) && x.pos === WANT[s.role]) || pool.find((x) => !u.has(x.id)); u.add(p.id); return { ...p, sx: s.x, sy: s.y, slot: s.role } }) }
const tac = (o) => { const T = tacOf(o); return { ...o, phil: T.phil, press: T.press, T } }
const FM = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2']
const W = 105, H = 68

export const SCEN = {
  '기본': {},
  '로우 블록': { block: 15, pressing: 25 },
  '하이 블록': { block: 85, pressing: 80 },
  '좁게': { width: 15 },
  '넓게': { width: 85 },
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
const pct = (n, m) => (m ? (100 * n) / m : 0)

function measure(extra) {
  const M = { games: 0, goals: 0, shots: 0, dLen: [], dWid: [], dBack: [], dBackBy: [[], [], []], aLen: [], aWid: [], free3: 0, free5: 0, attN: 0, attNear: [], gap: [], flat: [], still: 0, stillN: 0, mate: [], bunch: 0, bunchN: 0, pressD: [], walk: {}, walkN: {}, midGap: [], aN: 0, box: [], slot: [0, 0, 0, 0], wideL: 0, wideR: 0, wideBoth: 0, rest: [], restAhead: [], sup: [], cover: 0, coverN: 0, crossBox: [], shotBox: [], hShots: 0, hGoals: 0, shotPos: {} }
  for (let g = 0; g < N; g++) {
    const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]; if (a === b) continue
    const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], ...extra }), tac({ formation: FM[(g + 1) % 4] })], rng: rngOf(7000 + g) })
    M.games++
    let n = 0, prev = null, ei = 0
    LV.runLive(L, (S) => {
      for (; ei < S.events.length; ei++) {
        const e = S.events[ei]
        if (e.side !== 0 || (e.type !== 'cross' && e.type !== 'shot') || e.pen) continue
        const who = e.type === 'cross' ? e.from : e.p
        const inb = S.players.filter((p) => p.side === 0 && !p.gk && p.id !== who && p.x > 88.5 && Math.abs(p.y - 34) < 20.16).length
        ;(e.type === 'cross' ? M.crossBox : M.shotBox).push(inb)
        if (e.type === 'shot') { M.hShots++; if (e.res === 'goal') M.hGoals++; const sp = S.byId[e.p]; if (sp) M.shotPos[sp.pos] = (M.shotPos[sp.pos] || 0) + 1 }
      }
      // 이동 거리(홈 팀)
      if (prev) for (const p of S.players) { const q = prev[p.id]; if (q && p.side === 0 && !p.gk) { M.walk[p.pos] = (M.walk[p.pos] || 0) + Math.hypot(p.x - q.x, p.y - q.y) } }
      prev = Object.fromEntries(S.players.map((p) => [p.id, { x: p.x, y: p.y }]))
      if (++n % 5 || S.dead) return
      const home = S.players.filter((p) => p.side === 0 && !p.gk), away = S.players.filter((p) => p.side === 1 && !p.gk)
      const us = home.map((p) => p.x), vs = home.map((p) => p.y)
      const len = Math.max(...us) - Math.min(...us), wid = Math.max(...vs) - Math.min(...vs)
      for (const p of home) { M.stillN++; if (Math.hypot(p.vx, p.vy) < 0.6) M.still++; const m = Math.min(...home.filter((q) => q !== p).map((q) => Math.hypot(q.x - p.x, q.y - p.y))); M.mate.push(m); M.bunchN++; if (m < 3) M.bunch++ }
      if (S.poss === 0) {
        M.aLen.push(len); M.aWid.push(wid)
        const bx = S.ball.x
        if (bx > 70) {
          // 공이 상대 골문 앞 3분의 1: 박스 안 인원과 네 자리(가까운 포스트·페널티 지점·먼 포스트·컷백), 양쪽 폭, 뒤에 남은 인원
          M.aN++
          const others = home.filter((p) => p.id !== S.ball.owner)
          const inb = others.filter((p) => p.x > 88.5 && Math.abs(p.y - 34) < 20.16)
          M.box.push(inb.length)
          const ns = Math.sign(S.ball.y - 34) || 1
          const spots = [{ x: 99.5, y: 34 + ns * 4.5 }, { x: 94, y: 34 }, { x: 99, y: 34 - ns * 5 }, { x: 87, y: 34 + ns * 3 }]
          spots.forEach((q, i) => { if (others.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 4.5)) M.slot[i]++ })
          const l = home.some((p) => p.y < 12 && p.x > 55), r = home.some((p) => p.y > 56 && p.x > 55)
          if (l) M.wideL++; if (r) M.wideR++; if (l && r) M.wideBoth++
          M.rest.push(home.filter((p) => p.x < bx - 22).length)
          M.restAhead.push(away.filter((p) => p.x < bx - 22).length)
          const ow = S.ball.owner ? S.byId[S.ball.owner] : null
          if (ow && ow.side === 0) M.sup.push(home.filter((p) => p !== ow && Math.hypot(p.x - ow.x, p.y - ow.y) < 14).length)
        }
        return
      }
      // 홈 팀이 수비 중
      const bu = S.ball.x
      M.dLen.push(len); M.dWid.push(wid)
      const dfs = home.filter((p) => p.pos === 'DF').sort((p, q) => p.y - q.y)
      if (dfs.length >= 3) {
        const back = mean(dfs.map((p) => p.x)); M.dBack.push(back); M.dBackBy[bu < 35 ? 0 : bu < 70 ? 1 : 2].push(back)
        let mg = 0; for (let i = 1; i < dfs.length; i++) mg = Math.max(mg, dfs[i].y - dfs[i - 1].y); M.gap.push(mg)
        const mu = mean(dfs.map((p) => p.x)); M.flat.push(Math.sqrt(mean(dfs.map((p) => (p.x - mu) ** 2))))
        const mfs = home.filter((p) => p.pos === 'MF'); if (mfs.length) M.midGap.push(mean(mfs.map((p) => p.x)) - back)
      }
      for (const q of away) {
        if (q.x > 40 || q.id === S.ball.owner) continue // 홈 골문 40m 안에 들어온 공격수(공 가진 선수 제외)
        const nd = Math.min(...home.map((p) => Math.hypot(p.x - q.x, p.y - q.y)))
        M.attN++; M.attNear.push(nd); if (nd > 3) M.free3++; if (nd > 5) M.free5++
      }
      const ow = S.ball.owner ? S.byId[S.ball.owner] : null
      if (ow && ow.side === 1 && ow.x < 60) { M.coverN++; const gs = home.filter((p) => p.x < ow.x - 2 && Math.hypot(p.x - ow.x, p.y - ow.y) < 9); if (gs.length >= 2) M.cover++ }
      if (ow && ow.side === 1) M.pressD.push(Math.min(...home.map((p) => Math.hypot(p.x - ow.x, p.y - ow.y))))
    })
    for (const k in M.walk) M.walkN[k] = (M.walkN[k] || 0) + L.players.filter((p) => p.side === 0 && p.pos === k).length
    M.goals += L.score[0] + L.score[1]; M.shots += L.stats[0].shots + L.stats[1].shots
  }
  return M
}

const only = process.argv[3]
const rows = []
for (const [name, extra] of Object.entries(SCEN)) {
  if (only && !name.includes(only)) continue
  const M = measure(extra)
  rows.push([name, {
    '골/슛(경기당)': `${(M.goals / M.games).toFixed(2)} / ${(M.shots / M.games).toFixed(1)}`,
    '수비 때 블록 길이(m)': mean(M.dLen).toFixed(1),
    '수비 때 블록 폭(m)': mean(M.dWid).toFixed(1),
    '수비 줄 높이(골문에서 m)': mean(M.dBack).toFixed(1),
    ' └ 공이 우리 3분의 1': mean(M.dBackBy[0]).toFixed(1),
    ' └ 공이 가운데': mean(M.dBackBy[1]).toFixed(1),
    ' └ 공이 상대 3분의 1': mean(M.dBackBy[2]).toFixed(1),
    '수비 줄~미드필드 줄 간격(m)': mean(M.midGap).toFixed(1),
    '수비수 사이 가장 큰 틈(m)': mean(M.gap).toFixed(1),
    '수비 줄 들쭉날쭉(m)': mean(M.flat).toFixed(1),
    '골문 40m 안 공격수: 3m 안에 수비 없음': pct(M.free3, M.attN).toFixed(0) + '%',
    ' └ 5m 안에도 없음': pct(M.free5, M.attN).toFixed(0) + '%',
    ' └ 가장 가까운 수비까지(m)': mean(M.attNear).toFixed(1),
    '공 가진 상대와 가장 가까운 수비(m)': mean(M.pressD).toFixed(1),
    '공격 때 블록 길이(m)': mean(M.aLen).toFixed(1),
    '공격 때 블록 폭(m)': mean(M.aWid).toFixed(1),
    '공 가진 상대 9m 안 골문 쪽에 수비 둘 이상': pct(M.cover, M.coverN).toFixed(0) + '%',
    '[공격 3분의 1] 박스 안 동료 수': mean(M.box).toFixed(2),
    ' └ 가까운 포스트/지점/먼 포스트/컷백': M.slot.map((n) => pct(n, M.aN).toFixed(0)).join('/') + '%',
    ' └ 크로스/슛 순간 박스 안 동료': mean(M.crossBox).toFixed(2) + '/' + mean(M.shotBox).toFixed(2),
    ' └ 크로스(경기당) · 홈 슛 FW/MF/DF': (M.crossBox.length / M.games).toFixed(1) + ' · ' + ['FW', 'MF', 'DF'].map((k) => pct(M.shotPos[k] || 0, M.hShots).toFixed(0)).join('/') + '%',
    ' └ 양쪽 폭을 다 잡음': pct(M.wideBoth, M.aN).toFixed(0) + '%',
    ' └ 공 22m 뒤에 남은 우리/상대': mean(M.rest).toFixed(1) + '/' + mean(M.restAhead).toFixed(1),
    ' └ 공 가진 선수 14m 안 동료': mean(M.sup).toFixed(1),
    '서 있는 선수 비율': pct(M.still, M.stillN).toFixed(0) + '%',
    '가장 가까운 동료까지(m)': mean(M.mate).toFixed(1),
    ' └ 3m 안에 동료(뭉침)': pct(M.bunch, M.bunchN).toFixed(0) + '%',
    '경기당 이동 DF/MF/FW(m)': ['DF', 'MF', 'FW'].map((k) => ((M.walk[k] || 0) / Math.max(1, M.walkN[k] || 1)).toFixed(0)).join('/'),
  }])
}
console.log(`경기 ${N} (홈 팀 기준 · 실제: 수비 블록 길이 30~40m·폭 35~45m)\n`)
const keys = Object.keys(rows[0][1])
console.log(''.padEnd(40) + rows.map(([n]) => n.padStart(14)).join(''))
for (const k of keys) console.log(k.padEnd(40 - [...k].filter((c) => c.charCodeAt(0) > 0x2e80).length) + rows.map(([, r]) => String(r[k]).padStart(14)).join(''))
