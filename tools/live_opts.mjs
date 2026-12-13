// 쉬운 말 지시가 실제로 경기를 바꾸는지 본다: 같은 경기를 홈 팀 지시만 바꿔 가며 돌린다
//   node tools/live_opts.mjs [경기 수=40]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const LV = await imp('engine/live.js')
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
const CASES = [
  ['기본', {}],
  ['뺏긴 직후: 바로 되찾기', { afterLoss: 'press' }], ['뺏긴 직후: 물러나 정비', { afterLoss: 'drop' }],
  ['뺏은 직후: 바로 앞으로', { afterWin: 'go' }], ['뺏은 직후: 일단 지키기', { afterWin: 'keep' }],
  ['1대1: 패스 먼저', { dribbling: 'less' }], ['1대1: 과감하게', { dribbling: 'more' }],
  ['풀백: 자리 지키기', { fullbacks: 'stay' }], ['풀백: 적극 가담', { fullbacks: 'attack' }],
  ['중거리: 아끼기', { longShots: 'less' }], ['중거리: 보이면 쏘기', { longShots: 'more' }],
  ['골킥: 짧게', { goalKick: 'short' }], ['골킥: 길게', { goalKick: 'long' }],
]
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)))
console.log(pad('홈 팀 지시', 26) + '득점-실점   슛(먼 슛)  점유  패스성공  1대1(성공)  역압박  오버랩  피로')
for (const [name, o] of CASES) {
  if (ONLY && !name.includes(ONLY) && name !== '기본') continue
  const S = { gf: 0, ga: 0, sh: 0, far: 0, poss: 0, pass: 0, ok: 0, to: 0, tok: 0, cp: 0, lap: 0, tired: 0 }
  let games = 0
  for (let g = 0; g < N; g++) {
    const a = d.teams[(g * 3) % 20]
    const b = d.teams[(g * 7 + 5) % 20]
    if (a === b) continue
    games++
    const L = LV.createLive({ lineups: [xi(a, '4-3-3'), xi(b, '4-4-2')], tactics: [tac({ formation: '4-3-3', phil: 'balanced', pressing: 55, ...o }), tac({ formation: '4-4-2', phil: 'balanced', pressing: 50 })], rng: rngOf(7000 + g) })
    let seen = 0
    LV.runLive(L, (X) => {
      for (; seen < X.events.length; seen++) {
        const e = X.events[seen]
        if (e.side !== 0) continue
        if (e.type === 'takeon') { S.to++; if (e.ok) S.tok++ }
        else if (e.type === 'counterpress') S.cp++
        else if (e.type === 'overlap') S.lap++
        else if (e.type === 'shot') { const p = X.byId[e.p]; if (p && Math.abs((e.x ?? p.x) - 105) > 20) S.far++ }
      }
    })
    S.gf += L.score[0]; S.ga += L.score[1]; S.sh += L.stats[0].shots; S.pass += L.stats[0].passes; S.ok += L.stats[0].passOk ?? 0
    S.poss += L.stats[0].possT / Math.max(1, L.stats[0].possT + L.stats[1].possT)
    S.tired += L.players.filter((p) => p.side === 0 && !p.gk).reduce((s, p) => s + (p.tired ?? 0), 0) / 10
  }
  const f = (v, k = 1) => (v / games).toFixed(k)
  console.log(pad(name, 26) + `${f(S.gf, 2)}-${f(S.ga, 2)}   ${f(S.sh)}(${f(S.far)})   ${(S.poss / games * 100).toFixed(0)}%   ${(S.ok / Math.max(1, S.pass) * 100).toFixed(0)}%      ${f(S.to)}(${f(S.tok)})    ${f(S.cp)}    ${f(S.lap)}   ${(S.tired / games * 100).toFixed(1)}`)
}
