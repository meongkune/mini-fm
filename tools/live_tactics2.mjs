// 실제 경기 엔진에서(체력 소모 포함) 전술 효과 확인: 같은 팀끼리, 홈만 전술을 바꾼다
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const M = await import(pathToFileURL(path.join(FE, 'src/engine/match.js')).href)
const N = Number(process.argv[2]) || 40
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', index.leagues.find((x) => x.id === 'premier-league').seasons[0].file), 'utf8'))
const BASE = { formation: '4-3-3', phil: 'balanced', pressing: 50 }
const CASES = [['기준', BASE], ['하이 블록+강한 압박', { ...BASE, pressing: 90, line: 80 }], ['로우 블록+약한 압박', { ...BASE, pressing: 20, line: 20 }], ['점유', { ...BASE, phil: 'possession' }], ['역습', { ...BASE, phil: 'counter', pressing: 35 }], ['직선', { ...BASE, phil: 'direct' }]]
for (const [name, tac] of CASES) {
  const S = { w: [0, 0, 0], g: [0, 0], sh: [0, 0], poss: 0, e: [0, 0], late: [0, 0] }
  for (let g = 0; g < N; g++) {
    const t = d.teams[(g * 3) % d.teams.length]
    const home = t, away = { ...t, id: t.id + 'B', name: t.name + 'B', players: t.players.map((p) => ({ ...p, id: p.id + '_b' })) }
    const ctx = { teams: [home, away], status: {} }
    const m = M.createMatch({ home, away, seed: 7000 + g, status: {}, myIdx: 0, homeCfg: { tactics: tac }, awayCfg: { tactics: BASE } })
    m.rec = false
    let s70 = null
    while (!M.halfOver(m, 2)) { M.step(m, ctx); if (m.minute === 70 && !s70) s70 = [...m.score] }
    S.w[m.score[0] > m.score[1] ? 0 : m.score[0] === m.score[1] ? 1 : 2]++
    for (const i of [0, 1]) { S.g[i] += m.score[i]; S.sh[i] += m.stats[i].shots; const sd = m.sides[i]; S.e[i] += sd.onPitch.reduce((a, id) => a + (sd.energy[id] ?? 100), 0) / sd.onPitch.length; S.late[i] += m.score[i] - (s70?.[i] ?? 0) }
    S.poss += m.stats[0].poss / Math.max(1, m.stats[0].poss + m.stats[1].poss)
  }
  const f = (v, k = 2) => (v / N).toFixed(k)
  console.log(`${name.padEnd(12)} 승무패 ${S.w.join('-').padEnd(9)} 골 ${f(S.g[0])}:${f(S.g[1])} · 슛 ${f(S.sh[0], 1)}:${f(S.sh[1], 1)} · 점유율 ${((S.poss / N) * 100).toFixed(0)}% · 끝날 때 체력 ${f(S.e[0], 0)}:${f(S.e[1], 0)} · 70분 이후 골 ${f(S.late[0])}:${f(S.late[1])}`)
}
