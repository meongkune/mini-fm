// 괄호 속 실제 값 = FotMob 프리미어리그 2025/26 (tools/real/pl_season_2025_26.json)
// 내 경기 엔진(실시간 시뮬레이션) 검사: 수치 · 건너뛰기와 결과가 같은가 · 저장 후 이어 해도 같은가
//   node tools/check_live.mjs [경기 수=60] [리그=premier-league]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const FE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const M = await imp('engine/match.js')
if (process.env.LIVE) Object.assign((await imp('engine/live.js')).LIVE, JSON.parse(process.env.LIVE)) // 손잡이 실험: LIVE='{"team":1}' node tools/check_live.mjs
const N = Number(process.argv[2]) || 60
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const l = index.leagues.find((x) => x.id === (process.argv[3] || 'premier-league'))
const d = JSON.parse(fs.readFileSync(path.join(FE, 'public/data', l.seasons[0].file), 'utf8'))
const T = { g: 0, sh: 0, on: 0, hw: 0, dr: 0, big: 0, cor: 0, foul: 0, off: 0, yc: 0, rc: 0, pens: 0, ticks: 0, frames: 0, ms: 0, pass: 0, ok: 0, poss: 0, sp: 0 }
const pos = { FW: 0, MF: 0, DF: 0, GK: 0 }
let skipBad = 0, saveBad = 0, n = 0
const sig = (m) => JSON.stringify([m.score, m.scorers.map((s) => [s.minute, s.playerId]), m.stats.map((s) => [s.shots, s.onTarget, s.fouls, s.corners])])
for (let g = 0; g < N; g++) {
  const home = d.teams[(g * 3) % d.teams.length], away = d.teams[(g * 7 + 5) % d.teams.length]
  if (home === away) continue
  n++
  const ctx = { teams: [home, away], status: {} }
  const mk = () => M.createMatch({ home, away, seed: 4000 + g, status: {}, myIdx: 0 })
  // 1) 분마다 계산 (화면이 보는 방식, 프레임 기록)
  const a = mk()
  const t0 = Date.now()
  while (!M.halfOver(a, 2)) M.step(a, ctx)
  T.ms += Date.now() - t0
  // 2) 건너뛰기 (프레임 없이 한 번에)
  const b = mk()
  b.rec = false
  M.advance(b, ctx, 45); M.advance(b, ctx, 90)
  while (!M.halfOver(b, 2)) M.step(b, ctx)
  if (sig(a) !== sig(b)) skipBad++
  // 3) 30분에 저장했다가(JSON) 이어 하기
  let c = mk()
  c.rec = false
  while (c.minute < 30) M.step(c, ctx)
  c = JSON.parse(JSON.stringify(c))
  while (!M.halfOver(c, 2)) M.step(c, ctx)
  if (sig(a) !== sig(c)) saveBad++
  const [x, y] = a.stats
  T.g += a.score[0] + a.score[1]; T.sh += x.shots + y.shots; T.on += x.onTarget + y.onTarget; T.cor += x.corners + y.corners; T.foul += x.fouls + y.fouls; T.off += x.offsides + y.offsides
  T.yc += x.yellow + y.yellow; T.rc += x.red + y.red; T.pens += x.pens + y.pens; T.pass += x.passes + y.passes; T.ok += x.passesOk + y.passesOk; T.poss += x.poss / Math.max(1, x.poss + y.poss)
  if (a.score[0] > a.score[1]) T.hw++; else if (a.score[0] === a.score[1]) T.dr++
  if (Math.abs(a.score[0] - a.score[1]) >= 3) T.big++
  T.ticks += a.timeline.length; T.frames += a.timeline.reduce((s, t) => s + (t.track?.f.length || 0), 0)
  for (const s of a.scorers) { const p = [...home.players, ...away.players].find((q) => q.id === s.playerId); if (p) pos[p.pos]++; if (s.how !== 'open' && s.how !== 'long') T.sp++ }
}
const f = (v, k = 2) => (v / n).toFixed(k)
const gs = pos.FW + pos.MF + pos.DF + pos.GK || 1
console.log(`${l.name || l.id} ${n}경기 · ${(T.ms / n).toFixed(0)}ms/경기 · 장면 ${f(T.ticks, 0)}개 · 화면 길이(1배속) ${(T.frames / n / 600).toFixed(1)}분`)
console.log(`골 ${f(T.g)} (실제 2.75) · 슛 ${f(T.sh, 1)} (실제 약 25) · 유효 ${f(T.on, 1)} (실제 8.4) · 홈승 ${((T.hw / n) * 100).toFixed(0)}% · 무 ${((T.dr / n) * 100).toFixed(0)}% (실제 27) · 3골 차+ ${((T.big / n) * 100).toFixed(0)}% (실제 약 17)`)
console.log(`득점 FW ${((pos.FW / gs) * 100).toFixed(0)}% · MF ${((pos.MF / gs) * 100).toFixed(0)}% · DF ${((pos.DF / gs) * 100).toFixed(0)}% · 세트피스 골 ${((T.sp / gs) * 100).toFixed(0)}%`)
console.log(`코너 ${f(T.cor, 1)} · 파울 ${f(T.foul, 1)} · 오프사이드 ${f(T.off, 1)} · 경고 ${f(T.yc, 1)} · 퇴장 ${f(T.rc)} · 페널티 ${f(T.pens)} · 패스 ${f(T.pass, 0)} (성공 ${((T.ok / Math.max(1, T.pass)) * 100).toFixed(0)}%) · 홈 점유율 ${((T.poss / n) * 100).toFixed(0)}%`)
console.log(`${skipBad ? '✖' : '✔'} 건너뛰기와 결과가 다른 경기 ${skipBad} · ${saveBad ? '✖' : '✔'} 저장 후 이어 하기와 다른 경기 ${saveBad}`)
if (skipBad || saveBad) process.exitCode = 1
