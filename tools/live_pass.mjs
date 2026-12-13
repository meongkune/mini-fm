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
// 패스가 왜 끊기나: 종류(짧은·중간·긴·뒷공간·띄운)와 구역별 성공률, 실패한 패스가 어떻게 끝났는지
//   node tools/live_pass.mjs [경기 수=20]
const T = {}
const add = (k, res) => { const t = (T[k] ??= { n: 0, ok: 0, cut: 0, out: 0, off: 0, loose: 0 }); t.n++; t[res]++ }
let games = 0
for (let g = 0; g < N; g++) {
  const a = d.teams[(g * 3) % 20], b = d.teams[(g * 7 + 5) % 20]
  if (a === b) continue
  games++
  const L = LV.createLive({ lineups: [xi(a, FM[g % 4]), xi(b, FM[(g + 1) % 4])], tactics: [tac({ formation: FM[g % 4], phil: PH[g % 4], pressing: 30 + ((g * 17) % 60) }), tac({ formation: FM[(g + 1) % 4], phil: PH[(g + 2) % 4], pressing: 30 + ((g * 29) % 60) })], rng: rngOf(5000 + g) })
  let seen = 0
  let cur = null
  const C = (globalThis.C ||= {}); const close = (res, S) => { if (!cur) return; if (res === 'cut' && S) { const b = S.ball, m = S.byId[cur.mid]; const k = Math.hypot(b.x - cur.px, b.y - cur.py) / Math.max(1, cur.len); const dm = m ? Math.hypot(m.x - b.x, m.y - b.y) : 99; const w = k < 0.25 ? '차는 선수 근처' : dm < 2.5 ? '받는 선수 바로 옆(경합)' : dm < 6 ? '받는 선수 근처(빗나감·먼저 닿음)' : k > 1.15 ? '받는 선수를 지나침' : '중간에서 가로챔'; const key = (cur.kind.startsWith('짧은') ? '짧은 ' : cur.kind.includes('땅볼') ? '땅볼 ' : '뜬 공 ') + w + (cur.kind.startsWith('짧은') ? ' · ' + (S.events[S.events.length-1]?.type) + ' · 걸린 시간 ' + (S.t - cur.t < 0.5 ? '<0.5초' : S.t - cur.t < 1.2 ? '0.5~1.2초' : '1.2초+') : ''); C[key] = (C[key] || 0) + 1; C.n = (C.n || 0) + 1 } for (const k of cur.keys) add(k, res); cur = null }
  LV.runLive(L, (S) => {
    for (; seen < S.events.length; seen++) {
      const e = S.events[seen]
      if (e.type === 'pass') {
        close('loose')
        const p = S.byId[e.from], m = S.byId[e.to]
        if (!p) continue
        const u = p.side === 0 ? p.x : 105 - p.x
        const len = m ? Math.hypot(m.x - p.x, m.y - p.y) : 30
        let near = 99
        for (const o of S.players) if (o.side !== p.side) near = Math.min(near, Math.hypot(o.x - p.x, o.y - p.y))
        const kind = e.through ? '뒷공간' : e.loft ? (len > 28 ? '띄운 긴 패스' : '띄운 패스(크로스 포함)') : len < 12 ? '짧은 땅볼(<12m)' : len < 22 ? '중간 땅볼(12~22m)' : '긴 땅볼(22m+)'
        const fwd = m ? (m.x - p.x) * (p.side === 0 ? 1 : -1) : 0
        cur = { px: p.x, py: p.y, mid: e.to, len, kind, side: e.side, t: S.t, keys: ['전체', '종류: ' + kind, '구역: ' + (u < 35 ? '자기 진영 뒤' : u < 70 ? '가운데' : '상대 진영 앞'), '방향: ' + (fwd > 5 ? '앞으로' : fwd < -5 ? '뒤로' : '옆으로'), '압박: ' + (near < 2.5 ? '붙어 있음(<2.5m)' : near < 5 ? '가까움' : '여유'), '포지션: ' + (p.gk ? 'GK' : p.pos), '자리(주는 쪽): ' + p.slot, ...(m ? ['자리(받는 쪽): ' + m.slot] : []), ...(kind.startsWith('짧은') ? ['짧은@' + (S.dead || S.t - (S.lastDeadT ?? -9) < 0.3 ? '정지 상황' : u < 35 ? '뒤' : u < 70 ? '가운데' : u < 88 ? '앞' : '골라인 근처') + (near < 2.5 ? ' 압박' : ' 여유')] : [])] }
      } else if (e.type === 'offside') close('off')
      else if (e.type === 'intercept') close('cut', S)
      else if (e.type === 'restart') close(e.kind === 'fk' || e.kind === 'fkx' || e.kind === 'pen' || e.kind === 'kickoff' ? 'ok' : 'out')
    }
    if (cur && S.ball.owner) { const o = S.byId[S.ball.owner]; if (S.t - cur.t > 0.25) close(o.side === cur.side ? 'ok' : 'cut', S) }
  })
}
const pc = (v, n) => ((v / Math.max(1, n)) * 100).toFixed(0).padStart(3) + '%'
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)))
console.log(pad(`${games}경기`, 30) + '경기당   성공   끊김  밖으로  오프사이드  흘러감')
for (const k of Object.keys(T).sort()) { const t = T[k]; console.log(pad(k, 30) + String((t.n / games).toFixed(0)).padStart(5) + '  ' + pc(t.ok, t.n) + '  ' + pc(t.cut, t.n) + '  ' + pc(t.out, t.n) + '     ' + pc(t.off, t.n) + '      ' + pc(t.loose, t.n)) }

console.log('끊긴 자리:'); for (const [k, v] of Object.entries(globalThis.C).filter(([k]) => k !== 'n').sort((a, b) => b[1] - a[1])) console.log('  ' + k + ' ' + (v / games).toFixed(1) + '회/경기 (' + (v / globalThis.C.n * 100).toFixed(0) + '%)')
