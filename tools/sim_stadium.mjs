// 구장 키우기 밸런스: 같은 구단을 '실제 구장 그대로'와 '작은 구장에서 시작 + 알아서 증축'으로 N시즌 돌려 재정을 비교한다.
// 실행: node tools/sim_stadium.mjs [구단=ARS] [시즌 수=3] [리그=premier-league]
//   감독은 선수 영입·판매 없이, 구장만 운영: 돈(기금+현금 − 비상금)이 되면 '시즌 수입 대비 비용'이 가장 좋은 공사부터, 상태 65 아래면 보수.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FE = path.join(ROOT, 'frontend')
const imp = (f) => import(pathToFileURL(path.join(FE, 'src', f)).href)
const { roundRobin } = await imp('engine/engine.js')
const { applyRound } = await imp('game/season.js')
const { effectiveTeams } = await imp('game/roster.js')
const { nextSeason, newBoard } = await imp('game/career.js')
const F = await imp('game/finance.js')
const S = await imp('game/stadium.js')
const { mergeTeams } = await imp('game/merge.js')

const [MY = 'ARS', SEA = '3', LID = 'premier-league'] = process.argv.slice(2)
const SEASONS = Number(SEA)
const index = JSON.parse(fs.readFileSync(path.join(FE, 'public/data/index.json'), 'utf8'))
const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null)
const l = index.leagues.find((x) => x.id === LID)
const d0 = readJson(path.join(FE, 'public/data', l.seasons[0].file))
const src = Object.fromEntries(['ratings', 'wages', 'attrs', 'market'].map((k) => [k, readJson(path.join(FE, 'public/data', k, `${LID}.json`))]))
const data = { ...d0, teams: mergeTeams(d0, src) }
const ref = readJson(path.join(FE, 'public/data/stadiums.json'))?.[LID]?.[MY]?.cap || 20000
const schedule = roundRobin(data.teams.map((t) => t.id))
const N = schedule.length
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1)

const table = (teams, results) => {
  const T = Object.fromEntries(teams.map((t) => [t.id, { id: t.id, pts: 0, gd: 0, gf: 0 }]))
  for (const r of results) {
    const [h, a] = r.score
    T[r.home].gf += h; T[r.away].gf += a; T[r.home].gd += h - a; T[r.away].gd += a - h
    if (h > a) T[r.home].pts += 3; else if (h < a) T[r.away].pts += 3; else { T[r.home].pts++; T[r.away].pts++ }
  }
  return Object.values(T).sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf)
}

function run(mode) {
  const my0 = data.teams.find((t) => t.id === MY)
  const fin0 = F.newFinance(my0, LID)
  F.setClubK(fin0.clubK)
  F.setFx({ mode: 'eur' })
  let save = { league: LID, teamId: MY, seasonNo: 1, round: 0, results: [], pstats: {}, status: {}, lineup: [], formation: '4-4-2', inbox: [], contracts: {}, finance: fin0, fans: 60 }
  save.contracts = Object.fromEntries(my0.players.map((p) => [p.id, F.contractOf(save, p, LID)]))
  save.board = newBoard(data.teams, MY)
  save.stadium = mode === 'real' ? S.realStadium(ref) : S.starterStadium(ref, fin0.base)
  const rows = []
  for (let sn = 1; sn <= SEASONS; sn++) {
    const built = []
    let gate = 0, ops = 0, crowd = 0, homes = 0, infra = 0, repair = 0
    for (let r = 0; r < N; r++) {
      // 구장 운영 (새 구장만): 보수 → 공사
      if (mode !== 'real') {
        const sd = save.stadium
        if (sd.cond < 65 && save.finance.cash > S.repairCost(sd) + 10) { repair += S.repairCost(sd); save = { ...save, finance: F.book(save.finance, -S.repairCost(sd), '구장 보수'), stadium: { ...sd, cond: 100 } } }
        const att = F.gateModel(save.finance, save.fans, save).att
        const cw = S.crowdOf(save.stadium, att)
        const perHead = ((save.finance.base * 0.3) / (N / 2)) / (save.stadium.ref * Math.max(0.01, att))
        const reserve = Math.max(10, save.finance.base * 0.08) // 비상금은 남긴다
        const value = (u) => {
          if (u.kind === 'tier') return (Math.max(0, Math.min(cw.demand, cw.seats + S.PER_TIER[S.sideKind(u.side)]) - cw.crowd) * perHead * (N / 2)) / u.cost
          if (u.kind === 'lights') return (save.finance.base * 0.45 * 0.05) / u.cost
          if (u.kind === 'screen') return (save.finance.base * 0.25 * 0.04) / u.cost
          return (cw.crowd * 0.03 * perHead * (N / 2)) / u.cost // 지붕
        }
        const best = S.upgradesOf(save.stadium).filter((u) => u.ok).sort((a, b) => value(b) - value(a))[0]
        if (best && value(best) > 0.12 && (save.stadium.fund || 0) + save.finance.cash - reserve >= best.cost) {
          const w = S.startWork(save.stadium, best.key, save.finance.cash - reserve)
          if (!w.error) { save = { ...save, stadium: w.stadium, finance: F.cashOnly(save.finance, -w.fromCash) }; built.push(`${best.key}@${r + 1}`); infra += best.cost }
        }
      }
      const teams = effectiveTeams(data.teams, save)
      const teamsById = Object.fromEntries(teams.map((t) => [t.id, t]))
      const round = save.round
      save = applyRound(save, { teamsById, schedule, myTeamId: MY, mine: null, buyers: [] })
      const fx = schedule[round].find((f) => f.home === MY || f.away === MY)
      const res = save.results.find((x) => x.round === round && x.home === fx.home && x.away === fx.away)
      const dd = fx.home === MY ? res.score[0] - res.score[1] : res.score[1] - res.score[0]
      const m = F.settleMatch(save, { team: teamsById[MY], leagueId: LID, home: fx.home === MY, result: Math.sign(dd), totalRounds: N })
      for (const [k, v] of m.finance.last.items) { if (k === '관중 수입') gate += v; if (k === '운영비') ops += v }
      if (fx.home === MY) { homes++; crowd += m.finance.last.crowd ?? Math.round(ref * Math.min(1, m.finance.last.att)) }
      save = { ...save, ...m, inbox: [] }
    }
    const teams = effectiveTeams(data.teams, save)
    const st = table(teams, save.results)
    const my = teams.find((t) => t.id === MY)
    const pos = st.findIndex((x) => x.id === MY) + 1
    const bill = F.wageBill(save, my, LID)
    const prize = F.prizeMoney(pos, st.length, save.finance.base)
    const ffp = F.ffpReview(F.book(save.finance, prize, '리그 상금'), bill, sn)
    rows.push({ sn, pos, seats: S.seatsOf(save.stadium), crowd: crowd / Math.max(1, homes), gate, ops, net: ffp.st.cur, total: ffp.st.total, allow: ffp.st.allowance, cash: ffp.finance.cash, ffp: ffp.st.label, fund: save.stadium.fund || 0, infra, repair, built: built.join(' ') })
    const r = nextSeason(save, { teams, baseTeams: data.teams, standings: st, country: '잉글랜드', baseSeason: data.season })
    const finance = F.boardBudgets(ffp.finance, { success: r.review.success, confidence: r.conf, bill })
    const sd = r.save.stadium || save.stadium
    const stadium = sd && !sd.real ? { ...sd, fund: Math.round(((sd.fund || 0) + finance.base * (r.review.success ? 0.05 : 0.03)) * 10) / 10 } : sd
    save = { ...r.save, finance, stadium, inbox: [], board: newBoard(effectiveTeams(data.teams, r.save), MY, { confidence: r.conf, fails: r.review.fails }) }
  }
  return rows
}

const team = data.teams.find((t) => t.id === MY)
console.log(`■ ${team.name} · 실제 구장 ${ref.toLocaleString()}석 · 기준 매출 €${f1(F.newFinance(team, LID).base * 1.15)}M · ${SEASONS}시즌`)
for (const mode of ['real', 'starter']) {
  console.log(`\n[${mode === 'real' ? '실제 구장 그대로' : '작은 구장에서 시작 + 증축'}]`)
  console.log('시즌 | 순위 | 좌석 | 평균 관중 | 관중 수입 | 운영비 | 시즌 손익 | 3시즌 합(허용) | 현금 | FFP | 기금 | 공사비 · 보수 | 착공')
  for (const x of run(mode)) console.log(`${x.sn}    | ${String(x.pos).padStart(2)}위 | ${String(x.seats).padStart(6)} | ${String(Math.round(x.crowd)).padStart(6)} | €${f1(x.gate)}M | €${f1(x.ops)}M | ${x.net >= 0 ? '+' : ''}${f1(x.net)} | ${f1(x.total)} (−${f1(x.allow)}) | €${f1(x.cash)}M | ${x.ffp} | €${f1(x.fund)}M | €${f1(x.infra)}M · €${f1(x.repair)}M | ${x.built}`)
}
