import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { philOf, tacOf } from './engine/tactics.js'
import { api, loadSeasonFile, loadStadiums } from './api.js'
import { playerOvrOf, roundRobin } from './engine/engine.js'
import { available } from './engine/match.js'
import { assignSlots, buildSlots, fitOf, setCustomLayout, shapeNeeds } from './engine/formation.js'
import { realStadium, starterStadium, startWork, repairCost, crowdOf } from './game/stadium.js'
import { applyCupMatch, applyRound, customTalk, engineStatus, news, playerTalk, resolveTalk } from './game/season.js'
import { cleanName, effectiveTeams } from './game/roster.js'
import { applyTalkResult } from './game/aiTalk.js'
import { checkPromises } from './game/relations.js'
import { PATIENCE, SELL_ON, SELL_ON_CUT, SELL_ON_NOW, buyoutOf, evaluateBid, evaluateLoan, executeTransfer, loanTargets, optionFee, swapCredit, valueCtx, windowState } from './game/trade.js'
import { boardMidCheck, newBoard, nextSeason, seasonLabel, seasonReview } from './game/career.js'
import { COMPS, CUP_LEAGUES, LC_LEAGUES, buildCups, buildLeagueCup, compOf, cupKey, cupPrizes, cupStatus, dueMatchday, lcName, myCupFixture, playMatchday } from './game/cup.js'
import { FX_DEFAULT, FIN_MODEL, boardBudgets, payFee, takeFee, toFinanceV5, transferFunds, shiftRange, cashOnly, gateModel, clubKOf, legacyWageV3, setClubK, setFx, wageInfo, ROSTER_MAX, book, checkBankruptcy, contractOf, eur, faDecision, ffpReview, newFinance, prizeMoney, releaseCost, renewalAsk, settleMatch, wageBill, wageBudget, wageFor, wageShock } from './game/finance.js'
import { afterMatchOwner, decide } from './game/owner.js'
import { afterMatchPress, applyAnswer, closePress } from './game/press.js'
import { valueOf } from './game/trade.js'
import { inDeficit, runMarket, strengthOf } from './game/market.js'
import { LOW, PAIR, RELEGATION_REVENUE, TOP, promoteRelegate, simulateDivision } from './game/promotion.js'
// 받침에 따라 '로/으로'
const ro = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c < 0 || c > 11171 ? '(으)로' : c % 28 === 0 || c % 28 === 8 ? '로' : '으로') }

// 시즌 진행 상황은 서버가 아니라 브라우저 localStorage에 저장한다 (서버는 stateless).
// v2: 프리미어리그 구단 데이터로 바뀌면서 이전 저장(가상 구단 ID)과 호환되지 않아 키를 올림
const STORAGE_KEY = 'mini-fm-save-v1'
try { indexedDB.deleteDatabase('mini-fm') } catch { /* 예전 VRM 감독 파일 정리 */ }
const EMPTY_SAVE = {
  league: null, // 리그 ID (예: premier-league) — null이면 index.json 기본값
  season: null, // 시즌 ID (예: 2025-26)
  teamId: null,
  formation: '4-4-2',
  mentality: 'balanced',
  pressing: 'normal',
  lineup: [], // 포메이션 자리 순서대로 선수 ID (빈 자리는 null)
  line: 'normal', // 수비 라인
  tempo: 'normal', // 템포
  round: 0,
  results: [],
  // 감독 모드
  seasonNo: 1, // 같은 시즌 데이터로 몇 번째 시즌인지
  status: {}, // 선수 상태: 컨디션·사기·폼·부상·징계
  pstats: {}, // 선수 시즌 기록: 출전·골·도움·평점·클린시트·카드·MOM
  inbox: [], // 메시지함
  rosters: null, // 트레이드로 바뀐 선수단 { teamId: [playerId] }
  mods: {}, // 성장·노화로 바뀐 능력치
  youth: [], // 유스 입단 선수
  history: [], // 지난 시즌 기록
  finance: null, // 구단 재정 { cash, ticket, last, ledger }
  fans: 60, // 팬 민심 0~100
  owner: {}, // 구단주 결정 상태
  contracts: {}, // 선수 계약 { until(시즌 번호), wage(€M/년) }
  signed: [], // FA로 영입한 선수
  released: [], // 방출한 선수 (다시 FA 시장에)
  board: null, // 보드 목표·신뢰도
}

// 게임은 이 브라우저(localStorage)에 저장한다. 다른 기기로는 '기록 옮기기' 코드로 옮긴다 (game/transfer.js)
export const SAVE_KEY = STORAGE_KEY
export const emptySave = () => ({ ...EMPTY_SAVE })

function loadSave() {
  try {
    const s = { ...EMPTY_SAVE, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }
    // 예전 버그로 생긴 중복 영입·괄호 붙은 이름 정리
    if (s.rosters) s.rosters = Object.fromEntries(Object.entries(s.rosters).map(([k, ids]) => [k, [...new Set(ids)]]))
    if (s.signed) s.signed = s.signed.map((p) => ({ ...p, name: cleanName(p.name) }))
    return s
  } catch {
    return EMPTY_SAVE
  }
}

export const playerOvr = playerOvrOf

// 좁은 화면용 짧은 구단명 (예: 맨체스터 유나이티드 → 맨유)
export const short = (team) => team?.short || team?.name || ''

// 두 팀 색이 비슷하면(예: 아스널·리버풀 둘 다 빨강) 원정팀은 원정 유니폼 색을 쓴다
export function kitColors(home, away) {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [a, b] = [rgb(home.color), rgb(away.color)]
  const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  return [home.color, dist < 140 && away.alt ? away.alt : away.color]
}

// 밝은 색(흰 유니폼 등) 위에는 어두운 글자를 쓴다
export function ink(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#111827' : '#ffffff'
}

// 어두운 배경 위 막대·테두리용: 팀 색이 너무 어두우면(예: 뉴캐슬 검정) 밝은 회색으로
export function onDark(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b < 60 ? '#cbd5e1' : hex
}

export function teamOvr(team) {
  const top = [...team.players].map(playerOvr).sort((a, b) => b - a).slice(0, 11)
  return Math.round(top.reduce((s, v) => s + v, 0) / top.length)
}

/** 저장된 내 팀 전술 (경기 엔진에 넘기는 형태) */
//   전술 구조: 철학(phil) + 공격 방향 + 세부 조정(공격 가담·템포·패스 길이, 없으면 철학 기본값) + 수비 성향(압박·태클·트랩)
//   수비 라인 높이·공격 폭은 저장하지 않는다 — 배치(드래그)와 철학·압박에서 계산된다 (engine/tactics.js tacOf·shapeOf)
export const myTactics = (save) => ({
  formation: save.formation, phil: save.phil, focus: save.focus || 'mixed',
  mentality: save.mentality ?? null, tempo: save.tempo ?? null, passing: save.passing ?? null,
  // 예전 전술 저장(tacSets)을 불러온 직후처럼 철학이 없을 때만 예전 '공격 방식'으로 철학을 알아낸다
  approach: save.phil ? null : save.approach || null,
  pressing: save.pressing, trap: !!save.trap, tackling: save.tackling || 'normal',
  // 쉬운 말 지시 (없으면 알아서·선수 판단): 수비 위치 · 뺏긴 직후 · 뺏은 직후 · 1대1 · 풀백 · 먼 거리 슛 · 골킥
  block: save.block ?? null, afterLoss: save.afterLoss || null, afterWin: save.afterWin || null, dribbling: save.dribbling || null, fullbacks: save.fullbacks || null, wingers: save.wingers || null, striker: save.striker || null, midfield: save.midfield || null, longShots: save.longShots || null, goalKick: save.goalKick || null,
  // 세트피스: 코너킥 루틴 · 상대 코너킥 수비 · 키커(없으면 자동)
  corner: save.corner || 'mixed', cornerDef: save.cornerDef || 'zonal', spTaker: save.spTaker || null, penTaker: save.penTaker || null,
})

/** 다른 리그 구단 명단에 이적 결과 반영: 내가 데려온 선수(gone)는 빼고, 내가 판 선수(abroad)는 넣는다 */
export function applyWorld(team, lid, save) {
  const gone = save.gone || {}
  const extra = Object.values(save.abroad || {}).filter((a) => a.lid === lid && a.teamId === team.id).map((a) => a.player)
  if (!extra.length && !team.players.some((p) => gone[p.id])) return team
  return { ...team, players: [...team.players.filter((p) => !gone[p.id]), ...extra] }
}
const adjustMap = (map, save) => Object.fromEntries(Object.entries(map).map(([k, t]) => [k, applyWorld(t, k.split('/')[0], save)]))

/** 이번 시즌 FFP 승점 감점 */
const penaltyOf = (save) => (save.pointsPenalty?.seasonNo === (save.seasonNo || 1) ? save.pointsPenalty : null)

const hashStr = (t) => { let h = 2166136261; for (const c of String(t)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

export const formationNeeds = shapeNeeds

/**
 * 지금 라인업 기준 팀 OVR: 자리마다 (선수 OVR × 자리 적합도), 빈 자리는 0으로 계산
 * → 포지션이 맞지 않는 선수를 세우거나 자리를 비우면 그만큼 떨어진다
 */
export function lineupOvr(team, formation, lineup) {
  const slots = buildSlots(formation)
  const byId = Object.fromEntries(team.players.map((p) => [p.id, p]))
  let sum = 0
  slots.forEach((s, i) => { const p = byId[lineup?.[i]]; if (p) sum += playerOvr(p) * fitOf(p, s.role) })
  return Math.round(sum / slots.length)
}

/** 컨디션·출전 가능을 고려한 자동 배치 (자리 순서, 빈 자리는 null) */
export function autoSlots(team, formation, status = {}, keep = {}) {
  return assignSlots(team, formation, { status, keep, available: (id) => available(status, id) })
}

/** 고른 선수들은 그대로 두고 새 포메이션의 가장 알맞은 자리로 옮긴다 (남는 자리는 null) */
export function alignLineup(team, formation, ids) {
  const chosen = { players: ids.filter(Boolean).map((id) => team.players.find((p) => p.id === id)).filter(Boolean) }
  const out = assignSlots(chosen, formation, { useCondition: false })
  return out.slice(0, buildSlots(formation).length)
}

/** 빈 자리 중 이 선수에게 가장 알맞은 자리 인덱스 */
export function bestEmptySlot(formation, lineup, player) {
  const slots = buildSlots(formation)
  let best = -1
  let bestFit = -1
  slots.forEach((s, i) => {
    if (lineup[i]) return
    const f = fitOf(player, s.role)
    if (f > bestFit) { bestFit = f; best = i }
  })
  return best
}

export function computeStandings(teams, results, penalty = null) {
  const table = Object.fromEntries(
    teams.map((t) => [t.id, { id: t.id, name: t.name, color: t.color, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: [] }]),
  )
  for (const r of results) {
    const [hg, ag] = r.score
    const h = table[r.home]
    const a = table[r.away]
    if (!h || !a) continue // 다른 시즌 데이터가 섞인 경우 무시
    h.p++; a.p++
    h.gf += hg; h.ga += ag; a.gf += ag; a.ga += hg
    if (hg > ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L') }
    else if (hg < ag) { a.w++; h.l++; a.pts += 3; h.form.push('L'); a.form.push('W') }
    else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D') }
  }
  if (penalty?.points && table[penalty.teamId]) table[penalty.teamId].pts -= penalty.points // FFP 승점 감점
  return Object.values(table).sort(
    (x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || x.name.localeCompare(y.name),
  )
}

const GameContext = createContext(null)

const FX_KEY = 'mini-fm-fx' // 통화 표시 설정·오늘 환율

export function GameProvider({ children }) {
  const [data, setData] = useState(null) // { league, teams, formations, schedule }
  const [error, setError] = useState(null)
  const [save, setSave] = useState(loadSave)
  // 직접 조정한 배치(경기장에서 끌어 옮긴 자리 좌표)를 자리 계산에 등록 — 렌더 전에
  if (save.layout?.name) setCustomLayout(save.layout.name, save.layout.pos)
  // 연봉 계산에 쓰는 내 구단 규모 (구단 재정에 저장해 둔 값)
  setClubK(save.finance?.clubK)
  const [cupTeams, setCupTeams] = useState({}) // 대항전에 나오는 다른 리그 팀 (키: 리그/팀ID)
  const [world, setWorld] = useState({}) // 이적 시장용 다른 리그 (K리그 포함): { 리그ID: { name, teams } }
  const [stadiums, setStadiums] = useState({}) // 홈구장 { 리그ID: { 구단ID: { name, cap } } }
  useEffect(() => { loadStadiums().then(setStadiums) }, [])
  // 통화 표시(유로·원화·둘 다)와 오늘 환율 — 바뀌면 화면 전체를 다시 그린다
  const [fx, setFxState] = useState(() => {
    let saved = null
    try { saved = JSON.parse(localStorage.getItem(FX_KEY) || 'null') } catch { /* 없음 */ }
    const v = { rate: saved?.rate || FX_DEFAULT, date: saved?.date || null, rateDate: saved?.rateDate || null, mode: saved?.mode || 'both' }
    setFx(v)
    return v
  })
  const changeFx = (patch) => setFxState((f) => {
    const v = { ...f, ...patch }
    setFx(v)
    try { localStorage.setItem(FX_KEY, JSON.stringify(v)) } catch { /* 저장 못 해도 이번 화면에는 적용 */ }
    return v
  })
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10)
    if (fx.date === today) return
    // 유럽중앙은행 기준 환율 (영업일마다 갱신). 예전 주소 api.frankfurter.app은 .dev로 넘겨 주기만 하고(301) CORS 헤더가 없어 브라우저가 막는다 → .dev만
    const urls = ['https://api.frankfurter.dev/v1/latest?base=EUR&symbols=KRW']
    ;(async () => {
      for (const u of urls) {
        try {
          const j = await fetch(u).then((r) => r.json())
          if (j?.rates?.KRW) { changeFx({ rate: j.rates.KRW, date: today, rateDate: j.date }); return }
        } catch { /* 다음 주소 */ }
      }
    })()
  }, [])

  // 승격·강등으로 바뀐 다른 리그 구성 (내 리그의 짝 리그만 해당 — 나머지는 파일 그대로)
  const divisionOf = (lid, raw) => {
    const ids = save.divisions?.[lid]
    if (!ids?.length || !data?.pool) return raw
    return ids.map((id) => data.pool[id]).filter(Boolean)
  }
  // 리그·시즌이 바뀔 때마다 해당 시즌 데이터를 불러온다
  useEffect(() => {
    let alive = true
    setData(null)
    setError(null)
    ;(async () => {
      const sel = await api.selectSeason(save.league, save.season)
      const [t0, s0, index] = await Promise.all([api.teams(), api.schedule(), api.index()])
      // 승격·강등: 프리미어리그·챔피언십은 두 파일의 팀을 함께 들고, 세이브에 기록된 리그 구성대로 팀 목록·일정을 다시 만든다
      let t = t0
      let s = s0
      let pool = null
      // 승강제를 끈 뒤에도(PAIR가 비어도) 이미 승격·강등이 반영된 예전 세이브는 그 구성을 유지한다 — 시즌 중간 세이브의 일정·기록이 어긋나지 않게.
      //   챔피언십은 리그 목록(index)에서 빠졌지만 데이터 파일은 남아 있어 경로로 직접 읽는다
      const otherId = PAIR[sel.leagueId] || (sel.leagueId === TOP && save.divisions?.[TOP]?.length ? LOW : null)
      if (otherId) {
        const ol = index.leagues.find((l) => l.id === otherId) || { seasons: [{ id: sel.seasonId, file: `${otherId}/${sel.seasonId}.json` }] }
        const os = ol && (ol.seasons.find((x) => x.id === sel.seasonId) || ol.seasons[0])
        const od = os ? await loadSeasonFile(os.file).catch(() => null) : null
        pool = Object.fromEntries([...(od?.teams || []), ...t0.teams].map((x) => [x.id, x]))
        const ids = save.divisions?.[sel.leagueId]
        if (ids?.length) {
          const list = ids.map((id) => pool[id]).filter(Boolean)
          t = { ...t0, teams: list }
          s = { rounds: roundRobin(list.map((x) => x.id)) }
        }
      }
      // 시즌 데이터를 다시 가져와 선수 ID가 바뀌었으면 선발을 자동으로 다시 고른다
      const team = effectiveTeams(t.teams, save).find((x) => x.id === save.teamId)
      // 선발: 없는 선수가 있거나 예전(자리 순서가 아닌) 형식이면 고른 선수를 유지한 채 자리에 맞춰 다시 배치
      const invalid = team && save.lineup.some((id) => id && !team.players.some((p) => p.id === id))
      const legacy = team && !save.slotLineup
      const fresh = team && (invalid || legacy || save.lineup.length !== 11)
        ? (() => {
            const kept = alignLineup(team, save.formation, save.lineup.filter((id) => id && team.players.some((p) => p.id === id)))
            const keep = Object.fromEntries(kept.map((id, i) => [i, id]).filter(([, id]) => id))
            return autoSlots(team, save.formation, {}, keep)
          })()
        : null
      if (!alive) return
      setData({ ...t, schedule: s.rounds, index, leagueId: sel.leagueId, seasonId: sel.seasonId, pool })
      setSave((cur) => {
        // 저장된 팀이 이 시즌에 없으면(시즌 파일 교체 등) 팀 선택부터 다시
        const teamMissing = cur.teamId && !t.teams.some((x) => x.id === cur.teamId)
        if (teamMissing) return { ...EMPTY_SAVE, league: sel.leagueId, season: sel.seasonId }
        if (fresh && cur.teamId === team.id) cur = { ...cur, lineup: fresh, slotLineup: true }
        if (cur.league === sel.leagueId && cur.season === sel.seasonId) return cur
        return { ...cur, league: sel.leagueId, season: sel.seasonId }
      })
    })().catch((e) => alive && setError(e.message))
    return () => { alive = false }
  }, [save.league, save.season, (save.divisions?.[save.league] || []).join()])

  // 예전 저장(보드 목표 없음)이면 지금 전력으로 목표를 정한다
  useEffect(() => {
    if (data && save.teamId && !save.board) setSave((s) => ({ ...s, board: newBoard(effectiveTeams(data.teams, s), s.teamId, null, data.leagueId) }))
    // 승강제를 끄기 전의 목표('1부 잔류')나 대항전 축소 전 목표('대항전 진출 (7위 이내)')는 지금 기준으로 다시 (신뢰도·경고 기록은 유지)
    else if (data && save.teamId && save.board && data.leagueId === save.league) {
      const nb = newBoard(effectiveTeams(data.teams, save), save.teamId, save.board, data.leagueId)
      if (/잔류/.test(save.board.label || '') || (/대항전 진출|챔피언스리그 진출/.test(save.board.label || '') && save.board.pos !== nb.pos && /대항전 진출|챔피언스리그 진출/.test(nb.label))) {
        setSave((s) => ({ ...s, board: { ...s.board, pos: nb.pos, label: nb.label } }))
      }
    }
  }, [data, save.teamId, save.board])

  // 전술 구조 옮기기: 예전 세이브(운영 성향·공격 방식·수비 라인·공격 폭을 따로 고르던 구조)를 철학 중심 구조로
  //   철학은 예전 공격 방식·패스 길이에서 알아내고, 공격 가담·템포·패스 길이는 '세부 조정'으로 그대로 남긴다 (경기력이 갑자기 달라지지 않게)
  //   수비 라인·공격 폭 값은 버린다 — 이제 배치와 철학·압박에서 계산된다. 예전 문자열 값('balanced'·'normal')도 지운다
  useEffect(() => {
    if (!save.teamId || save.phil) return
    setSave((s) => {
      if (!s.teamId || s.phil) return s // 두 번 실행돼도 한 번만
      const phil = philOf(s)
      const old = tacOf({ mentality: s.mentality, tempo: s.tempo, passing: s.passing, pressing: s.pressing, approach: s.approach }) // 예전 값(문자열 포함)을 숫자로
      const base = tacOf({ phil }) // 그 철학의 기본값
      // 철학 기본값과 다른 것만 세부 조정으로 남긴다
      const keep = (k) => (s[k] != null && old[k] !== base[k] ? old[k] : null)
      return { ...s, phil, mentality: keep('mentality'), tempo: keep('tempo'), passing: keep('passing'), pressing: old.press, approach: null, line: null, width: null }
    })
  }, [save.teamId, save.phil])

  // 홈구장: 새 게임은 작은 구장(이사회 기금 포함), 예전 세이브는 실제 구장 그대로
  useEffect(() => {
    if (!data || !save.teamId || save.stadium || !save.finance?.base || !Object.keys(stadiums).length) return
    const ref = stadiums[save.league]?.[save.teamId]?.cap ?? Object.values(stadiums).map((x) => x?.[save.teamId]?.cap).find(Boolean) ?? 20000
    setSave((s) => (s.stadium || s.teamId !== save.teamId ? s : { ...s, stadium: s.stadiumNew ? starterStadium(ref, s.finance?.base || 40) : realStadium(ref) }))
  }, [data, save.teamId, !!save.stadium, !!save.finance?.base, stadiums])

  // 재정 5판으로 옮기기: 매출 고정 · 운영비 · 이사회 예산(이적 자금/임금 예산) · 이적료 분할
  useEffect(() => {
    if (!data || !save.teamId || !save.finance?.base || save.finance.wageModel !== 4 || save.finance.fm >= FIN_MODEL) return
    const team = effectiveTeams(data.teams, save).find((t) => t.id === save.teamId)
    if (!team || team.players.some((p) => !save.contracts?.[p.id])) return
    setSave((s) => {
      if (!s.finance || s.finance.fm >= FIN_MODEL) return s // 두 번 실행돼도 한 번만
      const bill = wageBill(s, team, data.leagueId)
      const nf = toFinanceV5(s.finance, bill)
      const note = news(s.round, 'finance', '💼 구단 재정 개편', `돈 구조를 실제 구단처럼 바꿨습니다. ① 매출은 구단 규모로 고정(예상 ${eur(Math.round(nf.base * 1.15 * 10) / 10)}/년)이고 연봉을 바꿔도 따라 움직이지 않습니다. ② 운영비(매출의 31%)가 라운드마다 나갑니다. ③ 이사회가 이적 자금 ${eur(nf.tb)}과 임금 예산 ${eur(nf.wb)}/년을 줬습니다 — 구단 운영에서 둘을 맞바꿀 수 있습니다. ④ 이적료는 FFP 손익에 계약 기간으로 나눠 잡힙니다.`)
      return { ...s, finance: nf, inbox: [note, ...(s.inbox || [])].slice(0, 80) }
    })
  }, [data, save.teamId, save.finance?.fm, save.finance?.wageModel, Object.keys(save.contracts || {}).length])

  // 구단주 모드: 재정 시작, 내 선수 모두에게 계약을 고정 (없으면 생성)
  useEffect(() => {
    if (!data || !save.teamId) return
    const team = effectiveTeams(data.teams, save).find((t) => t.id === save.teamId)
    if (!team) return
    const missing = team.players.filter((p) => !save.contracts?.[p.id])
    const oldWages = save.finance && !(save.finance.wageModel >= 2) // 예전 연봉 공식(구단 규모 무시)으로 만든 세이브
    // 실제 보도 연봉이 새로 들어온 선수가 있는데 계약은 아직 추정 연봉 (재계약한 계약은 제외) — 매일 수집되므로 계속 확인
    const noReal = save.finance && save.finance.wageModel >= 2 && team.players.some((p) => { const c = save.contracts?.[p.id]; return c && !c.real && !c.renewed && wageInfo(p, data.leagueId, save.finance.clubK).real })
    const toV4 = save.finance && (save.finance.wageModel === 2 || save.finance.wageModel === 3) // 구단 연봉 총액 방식(4판) 전
    if (save.finance?.base && !missing.length && !oldWages && !noReal && !toV4) return
    setSave((s) => {
      // 조건은 최신 상태로 다시 본다 (두 번 실행돼도 한 번만 바뀌게)
      const oldWages = s.finance && !(s.finance.wageModel >= 2)
      const noReal = s.finance && s.finance.wageModel >= 2 && team.players.some((p) => { const c = s.contracts?.[p.id]; return c && !c.real && !c.renewed && wageInfo(p, data.leagueId, s.finance.clubK).real })
      const missing = team.players.filter((p) => !s.contracts?.[p.id])
      const toV4 = s.finance && (s.finance.wageModel === 2 || s.finance.wageModel === 3)
      if (s.finance?.base && !missing.length && !oldWages && !noReal && !toV4) return s
      const k = !s.finance || oldWages || toV4 ? clubKOf(team, data.leagueId) : s.finance.clubK
      setClubK(k)
      const contracts = { ...(s.contracts || {}) }
      let finance = s.finance
      const inbox = []
      if (oldWages) {
        // 연봉 개편: 예전 공식 대비 협상으로 더 받던 비율은 유지하고 새 기준으로 다시 매긴다. 수입 규모도 연봉 총액 비율만큼 맞춘다
        const legacy = (p) => { const m = { 'premier-league': 1.6, 'la-liga': 1.25, bundesliga: 1.2, 'serie-a': 1.1, 'ligue-1': 1.0, eredivisie: 0.55, 'primeira-liga': 0.5, championship: 0.45, brasileirao: 0.4 }[data.leagueId] ?? 1; const ageK = p.age <= 21 ? 0.6 : p.age <= 24 ? 0.85 : p.age <= 30 ? 1 : 0.85; return Math.max(0.1, 0.9 * Math.pow(1.11, playerOvr(p) - 72) * m * ageK) }
        let before = 0
        let after = 0
        for (const p of team.players) {
          const c = contracts[p.id]
          if (!c) continue
          const premium = Math.max(0.8, Math.min(1.6, c.wage / legacy(p)))
          const wage = Math.round(wageFor(p, data.leagueId, k) * premium * 10) / 10
          before += c.wage
          after += wage
          contracts[p.id] = { ...c, wage }
        }
        const ratio = before > 0 ? after / before : 1
        finance = { ...s.finance, base: Math.round(s.finance.base * ratio * 10) / 10, clubK: k, wageModel: 4 }
        inbox.push(news(s.round, 'finance', '💶 연봉 체계 개편', `선수 연봉을 실제 시세에 맞게 다시 매겼습니다 (구단 규모·리그·선수 가치 기준). 연봉 총액 ${eur(before)} → ${eur(after)}/년, 구단 수입 규모도 같은 비율로 맞췄습니다. 협상으로 더 받던 선수는 그 비율을 유지합니다.`, { read: false }))
      }
      if (toV4) {
        // 연봉 기준 4판: 구단 연봉 총액을 먼저 정하고 선수 가치 비율대로 나눈다. 협상으로 더 받던 비율·실제 보도 연봉·재계약 연봉은 유지
        let before = 0
        let after = 0
        for (const p of team.players) {
          const c = contracts[p.id]
          if (!c) continue
          before += c.wage
          if (c.real || c.renewed) { after += c.wage; continue }
          const premium = Math.max(0.8, Math.min(1.6, c.wage / Math.max(0.1, legacyWageV3(p, data.leagueId, s.finance.clubK))))
          const w = wageInfo(p, data.leagueId, k)
          const wage = w.real ? w.wage : Math.round(w.wage * premium * 10) / 10
          after += wage
          contracts[p.id] = { ...c, wage, ...(w.real ? { real: true } : {}) }
        }
        const ratio = before > 0 ? after / before : 1
        finance = { ...s.finance, base: Math.round(s.finance.base * ratio * 10) / 10, clubK: k, wageModel: 4 }
        inbox.push(news(s.round, 'finance', '💶 연봉 기준 조정', `연봉을 실제 구단들처럼 '구단 연봉 총액 → 선수 가치 비율로 나누기' 방식으로 다시 매겼습니다. 연봉 총액 ${eur(before)} → ${eur(after)}/년, 구단 수입 규모도 같은 비율로 맞췄습니다 (FFP 비율은 그대로).`, { read: false }))
      }
      if (noReal || oldWages) {
        // 실제 보도 연봉이 있는 선수는 계약 연봉을 그 값으로 (재계약으로 바뀐 계약은 그대로)
        const fixed = []
        let before = 0
        let after = 0
        for (const p of team.players) {
          const c = contracts[p.id]
          const w = wageInfo(p, data.leagueId, k)
          if (!c || c.renewed || !w.real) continue
          before += c.wage
          after += w.wage
          contracts[p.id] = { ...c, wage: w.wage, real: true }
          fixed.push(p.name.split(' ').at(-1))
        }
        if (fixed.length) {
          const bill = team.players.reduce((a, p) => a + (contracts[p.id]?.wage || 0), 0)
          const prev = bill - after + before
          const cur = finance || s.finance
          finance = { ...cur, base: cur.fm >= FIN_MODEL ? cur.base : Math.round(cur.base * (prev > 0 ? bill / prev : 1) * 10) / 10, clubK: k, wageModel: 4 } // 5판: 매출은 연봉을 따라 움직이지 않는다
          inbox.push(news(s.round, 'finance', '📰 실제 보도 연봉 반영', `${fixed.length}명의 연봉을 실제 보도 값으로 바꿨습니다: ${fixed.slice(0, 8).join(', ')}${fixed.length > 8 ? ' 외' : ''}. 나머지 선수는 추정 연봉입니다. 이 선수들 연봉 합계 ${eur(before)} → ${eur(after)}/년.`, { read: false }))
        }
      }
      for (const p of missing) contracts[p.id] = contractOf({ ...s, contracts }, p, data.leagueId)
      const fresh = newFinance(team, data.leagueId)
      // 예전 재정(수입 기준 없음)은 수입 기준만 채운다
      finance = finance ? { ...finance, base: finance.base || fresh.base, cash: finance.base ? finance.cash : fresh.cash, clubK: k, wageModel: 4 } : { ...fresh, clubK: k }
      return { ...s, contracts, finance, fans: s.fans ?? 60, inbox: [...inbox, ...(s.inbox || [])].slice(0, 80) }
    })
  }, [data, save.teamId, save.rosters, save.signed?.length, save.youth?.length, save.finance?.base ? 1 : 0])

  // 이적 시장이 닫혔는데 답하지 않은 영입 제안이 남아 있으면 만료 처리 (예전 세이브: 겨울 제안이 시즌 끝까지 '답 필요'로 남았다)
  useEffect(() => {
    if (!data || !save.teamId || windowState(save.round, data.schedule.length).open) return
    if (!(save.inbox || []).some((m) => m.offer && !m.resolved)) return
    setSave((s) => ({ ...s, inbox: (s.inbox || []).map((m) => (m.offer && !m.resolved ? { ...m, resolved: 'expired', read: true, reply: '이적 시장이 닫혀 제안이 만료됐습니다.' } : m)) }))
  }, [data, save.teamId, save.round])

  // FFP 징계 취소 (1회): 예전 규칙 오류로 받은 징계 — 사채 상환을 손실로 셈 + 연봉 개편으로 시즌 중간에 수입 규모가 바뀜
  //   연봉 개편 알림과 FFP 징계가 둘 다 있는 세이브만, 이번 시즌 징계를 취소하고 벌금을 돌려준다
  useEffect(() => {
    const f = save.finance
    if (!f || f.ffpAppeal || f.ban !== (save.seasonNo || 1)) return
    const inbox = save.inbox || []
    const verdict = inbox.find((m) => m.title === '⚖️ FFP 위반 징계')
    if (!verdict || !inbox.some((m) => m.title === '💶 연봉 체계 개편')) return
    const fine = Number(verdict.body?.match(/벌금 -?€([\d.]+)M/)?.[1] || 0)
    setSave((s) => {
      if (!s.finance || s.finance.ffpAppeal) return s // 이미 처리됨 (두 번 실행돼도 한 번만)
      const nf = { ...s.finance, ban: null, ffpAppeal: true, breaches: Math.max(0, (s.finance.breaches || 1) - 1), cash: Math.round(((s.finance.cash || 0) + fine) * 10) / 10 }
      const note = news(s.round, 'finance', '⚖️ FFP 징계 취소', `지난 시즌 FFP 심사에 계산 오류가 있었습니다 (사채 상환을 손실로 계산, 연봉 체계 개편으로 시즌 중간에 수입 기준이 바뀜). 징계를 취소하고 벌금${fine ? ` ${eur(fine)}` : ''}을 돌려드립니다. 이번 시즌 선수 영입이 가능합니다.`, { read: false })
      return { ...s, finance: nf, pointsPenalty: s.pointsPenalty?.seasonNo === (s.seasonNo || 1) ? null : s.pointsPenalty, inbox: [note, ...(s.inbox || [])].slice(0, 80) }
    })
  }, [save.finance?.ban, save.seasonNo])

  // FFP 기록 다시 시작 (1회): 연봉 개편 전 시즌 손익은 예전(높은) 연봉 기준이라, 줄어든 새 허용 기준으로 심사하면 부당하다
  //   연봉 개편을 거친 세이브만: 지난 시즌들 손익 기록을 지우고 새 기준으로 다시 쌓는다
  useEffect(() => {
    const f = save.finance
    if (!f || f.ffpReset || !(f.history || []).length) return
    if (!(save.inbox || []).some((m) => m.title === '💶 연봉 체계 개편')) return
    setSave((s) => {
      if (!s.finance || s.finance.ffpReset) return s
      const note = news(s.round, 'finance', '⚖️ FFP 기록 다시 시작', '연봉 체계가 바뀌기 전 시즌들의 손익은 예전 연봉 기준이라 새 기준과 맞지 않습니다. 최근 3시즌 FFP 기록을 지우고 이번 시즌부터 새 기준으로 다시 쌓습니다.', { read: false })
      return { ...s, finance: { ...s.finance, history: [], ffpReset: true }, inbox: [note, ...(s.inbox || [])].slice(0, 80) }
    })
  }, [save.finance?.history?.length])

  // 이적 시장: 내 리그 말고 모든 리그(K리그 같은 '이적 시장 전용' 리그 포함) 명단을 불러 둔다
  useEffect(() => {
    if (!data) return
    let alive = true
    ;(async () => {
      const out = {}
      for (const l of data.index.leagues) {
        if (l.id === data.leagueId) continue
        const s = l.seasons.find((x) => x.id === data.seasonId) || l.seasons[0]
        try { out[l.id] = { name: l.name, teams: divisionOf(l.id, (await loadSeasonFile(s.file)).teams) } } catch { /* 그 리그만 건너뜀 */ }
      }
      if (alive) setWorld(out)
    })()
    return () => { alive = false }
  }, [data?.leagueId, data?.seasonId, data?.pool])

  // 대항전(챔스·유로파·컨퍼런스): 시즌마다 참가팀을 뽑고(다른 리그 파일을 읽어서) 대진을 만든다
  const seasonNo = save.seasonNo || 1
  useEffect(() => {
    if (!data || !save.teamId || data.leagueId !== save.league) return // 리그가 막 바뀌어(승격·강등) 데이터가 아직 예전 리그면 기다린다
    let alive = true
    ;(async () => {
      const euro = CUP_LEAGUES.includes(data.leagueId)
      const lcIds = LC_LEAGUES[data.leagueId] || [data.leagueId]
      const leagues = data.index.leagues.filter((l) => (euro && CUP_LEAGUES.includes(l.id)) || lcIds.includes(l.id))
      const loaded = []
      for (const l of leagues) {
        const s = l.seasons.find((x) => x.id === data.seasonId)
        if (!s) continue
        if (l.id === data.leagueId) loaded.push({ leagueId: l.id, teams: effectiveTeams(data.teams, save), order: seasonNo > 1 ? (save.lastOrders?.[l.id] || ((save.lastOrderLeague ?? l.id) === l.id ? save.lastOrder : null)) : null }) // 승격 팀은 지난 시즌 1부 순위에 없어서 유럽 대항전에 뽑히지 않는다
        else loaded.push({ leagueId: l.id, teams: divisionOf(l.id, (await loadSeasonFile(s.file)).teams) })
      }
      if (!alive) return
      const map = {}
      for (const l of loaded) for (const t of l.teams) map[cupKey(l.leagueId, t.id)] = t
      setCupTeams(map)
      if (!save.cups || save.cupSeason !== seasonNo || (save.cupLeague && save.cupLeague !== data.leagueId) || (!euro && save.cups.some((c) => c.kind !== 'league'))) {
        const cups = euro ? buildCups(loaded.filter((l) => CUP_LEAGUES.includes(l.leagueId)), { seed: seasonNo * 101 + (save.teamId || '').length, totalRounds: data.schedule.length }) : []
        // 리그컵: 유럽 대항전에 나가는 팀은 부전승을 먼저 받는다
        const euroKeys = new Set(cups.flatMap((c) => c.teams.map((t) => t.key)))
        const lcTeams = loaded.filter((l) => lcIds.includes(l.leagueId)).flatMap((l) => l.teams.map((t) => ({ key: cupKey(l.leagueId, t.id), id: t.id, leagueId: l.leagueId, name: t.name, short: t.short, color: t.color, ext: t.ext, t })))
        const lc = buildLeagueCup(lcTeams, { name: lcName(data.leagueId), seed: seasonNo * 977 + 3, totalRounds: data.schedule.length, euroKeys })
        if (lc) cups.push(lc)
        setSave((cur) => { const { cup: _old, ...rest } = cur; return { ...rest, cups, cupSeason: seasonNo, cupLeague: data.leagueId } })
      } else if (!save.cups.some((c) => c.kind === 'league')) {
        // 리그컵이 생기기 전의 세이브: 이번 시즌 리그컵만 새로 만든다
        const euroKeys = new Set(save.cups.flatMap((c) => c.teams.map((t) => t.key)))
        const lcTeams = loaded.filter((l) => lcIds.includes(l.leagueId)).flatMap((l) => l.teams.map((t) => ({ key: cupKey(l.leagueId, t.id), id: t.id, leagueId: l.leagueId, name: t.name, short: t.short, color: t.color, ext: t.ext, t })))
        const lc = buildLeagueCup(lcTeams, { name: lcName(data.leagueId), seed: seasonNo * 977 + 3, totalRounds: data.schedule.length, euroKeys })
        if (lc) setSave((cur) => (cur.cups?.some((c) => c.kind === 'league') ? cur : { ...cur, cups: [...(cur.cups || []), lc] }))
      }
    })().catch((e) => console.warn('대항전 준비 실패', e))
    return () => { alive = false }
  }, [data, save.teamId, save.league, seasonNo, save.cupSeason, save.cupLeague])

  // 내 팀 경기가 없는 대회 매치데이(미참가·탈락·다른 조)는 자동으로 진행
  useEffect(() => {
    const cups = save.cups || []
    if (!data || !cups.length || !cups.every((c) => c.teams.every((t) => cupTeams[t.key] || t.leagueId === data.leagueId))) return
    const myKey = cupKey(data.leagueId, save.teamId)
    const due = cups.map((c) => { const md = dueMatchday(c, save.round); return md && !myCupFixture(c, md, myKey) ? md : null })
    if (!due.some(Boolean)) return
    const leagueKeyed = Object.fromEntries(effectiveTeams(data.teams, save).map((t) => [cupKey(data.leagueId, t.id), t]))
    const all = { ...adjustMap(cupTeams, save), ...leagueKeyed }
    setSave((s) => {
      const st = engineStatus(s, Object.values(all))
      return { ...s, cups: s.cups.map((c, i) => (due[i] ? playMatchday(c, due[i], all, st, null, s.seasonNo || 1).cup : c)) }
    })
  }, [data, save.cups, save.round, cupTeams])

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)) } catch { /* 저장 실패해도 게임은 계속 */ }
  }, [save])

  const value = useMemo(() => {
    const teams = data ? effectiveTeams(data.teams, save) : []
    const teamsById = Object.fromEntries(teams.map((t) => [t.id, t]))
    const status = data ? engineStatus(save, teams) : {}
    const myTeam = save.teamId ? teamsById[save.teamId] : null
    const totalRounds = data ? data.schedule.length : 0
    const seasonOver = data ? save.round >= totalRounds : false
    // 대항전: 내 팀 키, 다른 리그 팀을 포함한 팀 찾기, 내가 나가는 대회와 이번에 치를 매치데이
    const myKey = data && save.teamId ? cupKey(data.leagueId, save.teamId) : null
    const leagueKeyed = data ? Object.fromEntries(teams.map((t) => [cupKey(data.leagueId, t.id), t])) : {}
    const allTeams = { ...adjustMap(cupTeams, save), ...leagueKeyed }
    // 이적 시장용 다른 리그 구단 (내가 데려온 선수는 빠지고, 내가 판 선수는 들어간다)
    const worldTeams = Object.entries(world).flatMap(([lid, L]) => L.teams.map((t) => ({ lid, league: L.name, team: applyWorld(t, lid, save) })))
    const findTeam = (ref) => (typeof ref === 'string' ? teamsById[ref] : ref.lid === data?.leagueId ? teamsById[ref.id] : worldTeams.find((w) => w.lid === ref.lid && w.team.id === ref.id)?.team)
    // 다른 리그 선수를 내 팀으로: 선수 정보를 세이브에 복사하고 원래 구단 명단에서는 빼 둔다
    const bringIn = (s, player, contract) => {
      const rosters = s.rosters || Object.fromEntries(teams.map((t) => [t.id, t.players.map((x) => x.id)]))
      const used = new Set(myTeam.players.map((x) => x.number))
      const number = !player.number || used.has(player.number) ? Array.from({ length: 98 }, (_, i) => i + 2).find((n) => !used.has(n)) : player.number
      const abroad = { ...(s.abroad || {}) }
      delete abroad[player.id]
      return { ...s, signed: [...(s.signed || []).filter((x) => x.id !== player.id), { ...player, number, from: undefined }], rosters: { ...rosters, [s.teamId]: [...rosters[s.teamId].filter((id) => id !== player.id), player.id] }, gone: { ...(s.gone || {}), [player.id]: true }, abroad, contracts: { ...s.contracts, [player.id]: contract }, status: { ...s.status, [player.id]: { morale: 74, cond: 100 } } }
    }
    // 내 선수를 다른 구단으로 (같은 리그면 명단 이동, 다른 리그면 그 구단 명단에 들어간 것으로 기록)
    const sendOut = (s, p, teamId, lid) => {
      if (!lid || lid === data.leagueId) return executeTransfer(s, teams, s.teamId, teamId, p.id)
      const rosters = s.rosters || Object.fromEntries(teams.map((t) => [t.id, t.players.map((x) => x.id)]))
      const gone = { ...(s.gone || {}) }
      delete gone[p.id]
      return { ...s, rosters: { ...rosters, [s.teamId]: rosters[s.teamId].filter((id) => id !== p.id) }, lineup: s.lineup.map((id) => (id === p.id ? null : id)), forSale: (s.forSale || []).filter((id) => id !== p.id), gone, abroad: { ...(s.abroad || {}), [p.id]: { lid, teamId, player: { ...p } } } }
    }
    const isLoanIn = (id) => save.loans?.[id]?.dir === 'in'
    // 선수+현금: 끼워 넣는 내 선수 (임대 온 선수는 안 됨)
    const swapOf = (theirs, swapId) => {
      const mine = swapId && !isLoanIn(swapId) ? myTeam.players.find((x) => x.id === swapId) : null
      return mine ? swapCredit(theirs, mine, valueOf(mine, status[mine.id], valueCtx(save, mine, data.leagueId))) : null
    }
    const cups = save.cups || []
    // 내가 나가는 대회 중 지금 치러야 할 내 경기가 있는 대회 (유럽 대항전과 리그컵에 동시에 나갈 수 있다 — 먼저 잡힌 경기부터)
    const mine = cups.map((c, i) => ({ c, i })).filter(({ c }) => c.teams.some((t) => t.key === myKey))
    const live = mine.map(({ c, i }) => {
      const ready = c.teams.every((t) => allTeams[t.key])
      const md = ready ? dueMatchday(c, save.round) : null
      const fx = md ? myCupFixture(c, md, myKey) : null
      return fx ? { i, md, fx } : null
    }).filter(Boolean).sort((a, b) => a.md.after - b.md.after)[0]
    const euroIdx = mine.find(({ c }) => c.kind !== 'league')?.i ?? mine[0]?.i ?? -1
    const cupIdx = live ? live.i : euroIdx
    const cup = cupIdx >= 0 ? cups[cupIdx] : null
    const comp = cup ? compOf(cup) : null
    const cupMd = live ? live.md : null
    const myCup = live ? live.fx : null
    const leagueFixture = data && myTeam && !seasonOver
      ? data.schedule[save.round].find((m) => m.home === myTeam.id || m.away === myTeam.id)
      : null
    // 다음 경기: 유럽 대항전이 끼어 있으면 그것부터. homeTeam/awayTeam은 팀 객체, isHome은 내 팀이 홈인지
    const nextFixture = myCup
      ? { ...myCup, cup: true, label: `${comp.short} ${cupMd.label}`, comp, homeTeam: allTeams[myCup.home], awayTeam: allTeams[myCup.away], isHome: myCup.home === myKey }
      : leagueFixture
        ? { ...leagueFixture, homeTeam: teamsById[leagueFixture.home], awayTeam: teamsById[leagueFixture.away], isHome: leagueFixture.home === myTeam.id, label: `${save.round + 1}라운드` }
        : null

    const update = (patch) => setSave((s) => ({ ...s, ...patch }))

    /** 이 경기의 구장·관중: 홈 구단 구장, 내 홈경기는 티켓 가격·민심으로 정한 관중률, 다른 경기는 82~99% */
    const venueOf = (homeId, lid = data?.leagueId, seed = '') => {
      const st0 = stadiums[lid]?.[homeId] ?? stadiums[PAIR[lid] || (lid === TOP ? LOW : '')]?.[homeId] ?? null // 승격·강등된 팀은 원래 리그 기준으로 저장돼 있다 (승강을 끈 뒤의 예전 세이브 포함)
      // 명명권을 팔았으면 내 구장 이름이 바뀐다
      const nm = homeId === save.teamId && save.owner?.naming && save.owner.naming.until >= (save.seasonNo || 1) ? save.owner.naming.name : null
      const st = nm ? { ...(st0 || {}), name: nm } : st0
      if (!st) return null
      let rate = 0.82 + ((([...String(`${homeId}-${seed}`)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)) % 1000) / 1000) * 0.17
      if (homeId === save.teamId && save.finance) rate = gateModel(save.finance, save.fans ?? 60, save).att
      // 내 구장(새 게임: 직접 키우는 구장)은 좌석 수와 팬 수요로
      if (homeId === save.teamId && save.stadium && !save.stadium.real) {
        const cw = crowdOf(save.stadium, rate)
        return { name: st.name, cap: cw.seats, crowd: cw.crowd, rate: cw.seats ? cw.crowd / cw.seats : 0, demand: cw.demand, sellout: cw.sellout, ref: save.stadium.ref }
      }
      return { name: st.name, cap: st.cap, crowd: st.cap ? Math.round(st.cap * Math.min(1, rate)) : null, rate }
    }
    return {
      venueOf,
      fx, changeFx,
      data, error, save, teams, teamsById, myTeam, totalRounds, seasonOver, nextFixture, update, status,
      cups, cup, cupIdx, cupMd, allTeams, myKey, worldTeams, cupState: cup ? cupStatus(cup, myKey) : null,
      standings: data ? computeStandings(teams, save.results, penaltyOf(save)) : [],
      unread: (save.inbox || []).filter((x) => !x.read).length,
      /** 컨디션·부상·징계를 고려한 베스트 11 */
      autoPick(formation = save.formation, teamId = save.teamId) {
        return autoSlots(teamsById[teamId], formation, status)
      },
      chooseTeam(teamId) {
        const lineup = autoSlots(teamsById[teamId], '4-4-2', {})
        const base = effectiveTeams(data.teams, EMPTY_SAVE)
        setSave((s) => ({ ...EMPTY_SAVE, league: s.league, season: s.season, teamId, lineup, slotLineup: true, board: newBoard(base, teamId, null, data.leagueId), stadiumNew: true })) // 새 게임은 작은 구장에서 시작
      },
      seasonText: data ? `${data.leagueInfo.name} ${seasonLabel(data.season, save.seasonNo)}` : '',
      review: data && save.teamId && save.round >= data.schedule.length ? seasonReview(save, computeStandings(teams, save.results, penaltyOf(save))) : null,
      /** 시즌 마감 → 다음 시즌 (경질되면 팀 선택으로) */
      startNextSeason() {
        setSave((s) => {
          const standingsNow = computeStandings(teams, s.results, penaltyOf(s))
          const r = nextSeason(s, { teams, baseTeams: data.teams, standings: standingsNow, country: data.leagueInfo.country, baseSeason: data.season })
          if (r.review.sacked) {
            return { ...EMPTY_SAVE, league: s.league, season: s.season, sacked: { team: s.teamId, history: r.save.history } }
          }
          // 구단주 결산: 순위 상금, 사채 상환, 계약 만료 선수 이탈
          const pos = standingsNow.findIndex((x) => x.id === s.teamId) + 1
          const prize = prizeMoney(pos, standingsNow.length, s.finance?.base || 40)
          const repay = Math.min(s.owner?.debt || 0, Math.round(((s.owner?.debt || 0) / 2) * 10) / 10)
          // 사채 상환은 빌린 돈을 갚는 것이라 FFP 손익에 넣지 않는다 (빌릴 때도 수입으로 치지 않았다)
          const settled = cashOnly(book(r.save.finance || {}, prize, '리그 상금'), -repay)
          const ffp = ffpReview(settled, wageBill(s, myTeam, data.leagueId), s.seasonNo || 1)
          let finance = boardBudgets({ ...ffp.finance, ...(ffp.penalty ? { ban: (s.seasonNo || 1) + 1 } : {}) }, { success: r.review.success, confidence: r.conf, bill: wageBill(s, myTeam, data.leagueId) })
          const owner = { ...(r.save.owner || {}), debt: Math.round(((s.owner?.debt || 0) - repay) * 10) / 10, used: {}, youthBoost: false, sponsorBoost: 0, wageCut: 0, freeGate: false, winBonus: null } // 주급 삭감·도박 스폰서는 그 시즌까지만
          // 임대 복귀: 빌려 온 선수는 원래 구단으로, 빌려 준 선수는 우리 팀으로
          if (s.loans && Object.keys(s.loans).length) {
            const rs = { ...r.save.rosters }
            let signed = r.save.signed || []
            const gone = { ...(r.save.gone || {}) }
            const abroad = { ...(r.save.abroad || {}) }
            const contracts = { ...(r.save.contracts || {}) }
            const back = []
            const bought = []
            let optionIn = 0
            for (const [id, L] of Object.entries(s.loans)) {
              // 빌려 준 선수에 완전 영입 옵션이 붙어 있으면: 그 구단에서 14번째 선수 이상으로 자리 잡았을 때 70% 확률로 행사한다
              if (L.dir === 'out' && L.option && L.lid === data.leagueId) {
                const club = teams.find((t) => t.id === L.teamId)
                const pl = club?.players.find((x) => x.id === id)
                const line = club ? club.players.map(playerOvr).sort((a, b) => b - a)[Math.min(13, club.players.length - 1)] : 99
                if (pl && playerOvr(pl) >= line && hashStr(`opt-${id}-${s.seasonNo || 1}`) % 100 < 70 && (rs[L.teamId] || []).includes(id)) {
                  optionIn += L.option
                  delete contracts[id]
                  bought.push(`${L.name || '선수'} → ${L.club} (${eur(L.option)})`)
                  continue
                }
              }
              if (L.dir === 'in') {
                rs[s.teamId] = rs[s.teamId].filter((x) => x !== id)
                if (L.lid === data.leagueId) rs[L.teamId] = [...(rs[L.teamId] || []).filter((x) => x !== id), id]
                else { signed = signed.filter((x) => x.id !== id); delete gone[id] }
                delete contracts[id]
                back.push(`${L.name || '선수'} → ${L.club}`)
              } else {
                if (L.lid === data.leagueId) rs[L.teamId] = (rs[L.teamId] || []).filter((x) => x !== id)
                else delete abroad[id]
                rs[s.teamId] = [...rs[s.teamId].filter((x) => x !== id), id]
                back.push(`${L.name || '선수'} ← ${L.club}`)
              }
            }
            if (optionIn) finance = takeFee(finance, optionIn, '완전 영입 옵션 수입')
            r.save = { ...r.save, rosters: rs, signed, gone, abroad, contracts, loans: {}, inbox: [...(bought.length ? [news(0, 'trade', `✍️ 완전 영입 옵션 행사 ${bought.length}명`, `${bought.join(', ')}. 임대 보낸 구단이 옵션을 행사해 선수를 완전히 데려갔습니다. 이적료 ${eur(optionIn)}이 들어왔습니다.`)] : []), news(0, 'trade', `🔁 임대 종료 ${back.length}명`, `${back.join(', ')}. 임대 기간이 끝나 선수들이 원래 팀으로 돌아갔습니다.`), ...(r.save.inbox || [])] }
          }
          const leaving = Object.entries(s.contracts || {}).filter(([id, c]) => c.until < (s.seasonNo || 1) + 1 && r.save.rosters?.[s.teamId]?.includes(id)).map(([id]) => id)
          const byIdNow = Object.fromEntries(teams.flatMap((t) => t.players).map((p) => [p.id, p]))
          const rosters = { ...r.save.rosters, [s.teamId]: r.save.rosters[s.teamId].filter((id) => !leaving.includes(id)) }
          const released = [...(s.released || []), ...leaving.map((id) => byIdNow[id]).filter(Boolean).map((p) => ({ ...p, from: s.teamId }))]
          const closing = [
            ...(finance.fm >= FIN_MODEL ? [news(0, 'finance', '🏛️ 이사회 예산', `새 시즌 이적 자금 ${eur(transferFunds(finance))} · 임금 예산 ${eur(finance.wb)}/년 (예상 매출 ${eur(Math.round(finance.base * 1.15 * 10) / 10)}). ${r.review.success ? '목표를 이뤄 매출 전망이 올랐습니다.' : '목표에 못 미쳐 매출 전망이 조금 내려갔습니다.'} 구단 운영에서 둘을 맞바꿀 수 있습니다.`)] : []),
            news(0, 'finance', `💼 시즌 결산: 상금 ${eur(prize)}`, `${pos}위 상금 ${eur(prize)}${repay ? ` · 사채 상환 ${eur(repay)}` : ''}. 시즌 손익 ${eur(ffp.st.cur)} · FFP ${ffp.st.label}. 현재 현금 ${eur(finance.cash)}.`),
            ...(ffp.penalty ? [news(0, 'finance', '⚖️ FFP 위반 징계', `최근 3시즌 손익 ${eur(ffp.st.total)} (허용 -${eur(ffp.st.allowance)}) · 매출 대비 연봉 ${Math.round(ffp.st.ratio * 100)}%. 벌금 ${eur(ffp.penalty.fine)}, 이번 시즌 선수 영입 금지${ffp.penalty.points ? `, 승점 ${ffp.penalty.points}점 감점` : ''}.`)] : []),
            ...(leaving.length ? [news(0, 'contract', `📄 계약 만료 ${leaving.length}명 이탈`, `${leaving.map((id) => byIdNow[id]?.name).join(', ')} 선수가 계약이 끝나 팀을 떠났습니다. FA 시장에서 다시 영입할 수 있습니다.`)] : []),
          ]
          // 구장 기금: 새 시즌마다 이사회가 조금 더 넣는다 (목표를 이루면 더)
          const sd = r.save.stadium || s.stadium
          const stadium = sd && !sd.real ? { ...sd, fund: Math.round(((sd.fund || 0) + (finance.base || 40) * (r.review.success ? 0.05 : 0.03)) * 10) / 10 } : sd
          r.save = { ...r.save, finance, owner, rosters, released, ...(stadium ? { stadium } : {}), lineup: r.save.lineup.map((id) => (leaving.includes(id) ? null : id)), inbox: [...closing, ...(r.save.inbox || [])].slice(0, 80) }
          const nextTeams = effectiveTeams(data.teams, r.save)
          const mine = nextTeams.find((t) => t.id === s.teamId)
          const keep = Object.fromEntries(r.save.lineup.map((id, i) => [i, id]).filter(([, id]) => id && mine.players.some((p) => p.id === id)))
          const lineup = autoSlots(mine, s.formation, {}, keep)
          const pointsPenalty = ffp.penalty?.points ? { seasonNo: (s.seasonNo || 1) + 1, teamId: s.teamId, points: ffp.penalty.points } : null
          // ── 승격·강등 (프리미어리그 ↔ 챔피언십) ──
          const other = PAIR[data.leagueId]
          let league = data.leagueId
          let boardTeams = nextTeams
          let extra = {}
          if (other && world[other]?.teams?.length && data.pool) {
            const no = s.seasonNo || 1
            const myOrder = standingsNow.map((x) => x.id)
            const otherTable = simulateDivision(world[other].teams, no, other) // 내가 안 뛰는 쪽 리그는 빠른 모델로 한 시즌 계산
            const otherOrder = otherTable.map((x) => x.id)
            const topOrder = data.leagueId === TOP ? myOrder : otherOrder
            const lowOrder = data.leagueId === LOW ? myOrder : otherOrder
            const pr = promoteRelegate(topOrder, lowOrder, data.pool, no)
            const divisions = { [TOP]: [...topOrder.filter((id) => !pr.down.includes(id)), ...pr.up], [LOW]: [...lowOrder.filter((id) => !pr.up.includes(id)), ...pr.down] }
            const nm = (id) => data.pool[id]?.name || id
            const relegated = data.leagueId === TOP && pr.down.includes(s.teamId)
            const promoted = data.leagueId === LOW && pr.up.includes(s.teamId)
            league = relegated ? LOW : promoted ? TOP : data.leagueId
            const po = pr.playoff
            const promoNews = news(0, 'season', '🔁 승격·강등', `강등(프리미어리그 → 챔피언십): ${pr.down.map(nm).join(', ')}. 승격(챔피언십 → 프리미어리그): ${pr.up.slice(0, 2).map(nm).join(', ')}(자동)${po ? `, ${nm(po.winner)}(플레이오프 — 4강 ${po.sf.map((m) => `${nm(m.home)} ${m.score[0]}:${m.score[1]} ${nm(m.away)}${m.pens ? ' 승부차기' : ''}`).join(' / ')} · 결승 ${nm(po.final.home)} ${po.final.score[0]}:${po.final.score[1]} ${nm(po.final.away)}${po.final.pens ? ' 승부차기' : ''})` : ''}. ${other === LOW ? '챔피언십' : '프리미어리그'} 우승: ${otherTable[0]?.name} (승점 ${otherTable[0]?.pts}).`)
            let fin = r.save.finance
            let contracts = r.save.contracts
            let status = r.save.status
            let fans = r.save.fans ?? 60
            const myNews = []
            if (relegated) {
              // 강등: 중계권이 크게 줄고 낙하산 지원금이 2시즌 나온다. 대부분의 계약에 있는 '강등 시 연봉 삭감' 조항으로 연봉이 35% 줄고, 스타는 떠나고 싶어 한다
              const preBase = Math.max(fin.preBase || 0, fin.base || 40)
              const base = Math.round(preBase * RELEGATION_REVENUE[0] * 10) / 10
              contracts = Object.fromEntries(Object.entries(contracts || {}).map(([id, c]) => (rosters[s.teamId].includes(id) ? [id, { ...c, wage: Math.max(0.1, Math.round(c.wage * 0.65 * 10) / 10), relCut: true }] : [id, c])))
              const bill = rosters[s.teamId].reduce((a, id) => a + (contracts[id]?.wage || 0), 0)
              fin = { ...fin, preBase, relSeason: no + 1, base, wb: Math.round(Math.max(base * 1.15 * 0.7, bill * 1.03) * 10) / 10, tb: Math.round((fin.tb || 0) * 0.5 * 10) / 10, shift: 0 }
              const stars = (mine?.players || []).filter((p) => playerOvr(p) >= 79).sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 3)
              status = { ...status }
              for (const p of stars) status[p.id] = { ...(status[p.id] || {}), wantsOut: true, morale: Math.max(0, (status[p.id]?.morale ?? 60) - 10) }
              fans = Math.max(0, fans - 15)
              myNews.push(news(0, 'season', '🔻 챔피언십으로 강등', `${standingsNow.findIndex((x) => x.id === s.teamId) + 1}위로 시즌을 마쳐 챔피언십으로 강등됐습니다. 중계권 수입이 크게 줄어 예상 매출이 ${eur(Math.round(preBase * 1.15 * 10) / 10)} → ${eur(Math.round(base * 1.15 * 10) / 10)}이 됩니다(낙하산 지원금 포함, 2시즌 동안 단계적으로 줄어듦). 계약서의 강등 조항으로 선수 연봉이 35% 깎였고, 이적 자금도 절반이 됐습니다.${stars.length ? ` ${stars.map((p) => p.name).join('·')} 선수가 1부 구단으로 이적을 원합니다.` : ''} (민심 -15)`))
            } else if (promoted) {
              // 승격: 프리미어리그 중계권으로 매출이 크게 오른다
              const base = Math.round(Math.max((fin.base || 40) * 2.2, (fin.preBase || 0) * 0.95, 80) * 10) / 10
              const bill = rosters[s.teamId].reduce((a, id) => a + (contracts?.[id]?.wage || 0), 0)
              fin = { ...fin, base, preBase: undefined, relSeason: undefined, wb: Math.round(Math.max(base * 1.15 * 0.7, bill) * 10) / 10, tb: Math.round(((fin.tb || 0) + base * 0.15) * 10) / 10, shift: 0 }
              fans = Math.min(100, fans + 15)
              myNews.push(news(0, 'season', '🔺 프리미어리그 승격!', `챔피언십에서 승격했습니다! 프리미어리그 중계권으로 예상 매출이 ${eur(Math.round(base * 1.15 * 10) / 10)}까지 크게 오르고, 이사회가 이적 자금을 늘려 줬습니다. 1부에서 살아남으려면 선수단 보강이 필요합니다. (민심 +15)`))
            } else if (league === LOW && fin.preBase) {
              // 강등된 뒤 2부에 남아 있으면 낙하산 지원금이 해마다 줄어든다
              const yrs = no + 1 - (fin.relSeason || no + 1)
              fin = { ...fin, base: Math.round(fin.preBase * RELEGATION_REVENUE[Math.min(2, yrs)] * 10) / 10 }
            }
            boardTeams = effectiveTeams(divisions[league].map((id) => data.pool[id]).filter(Boolean), r.save)
            const budgetNews = (relegated || promoted) && fin.fm >= FIN_MODEL ? [news(0, 'finance', '🏛️ 이사회 예산 (새 리그 기준)', `새 시즌 이적 자금 ${eur(transferFunds(fin))} · 임금 예산 ${eur(fin.wb)}/년 (예상 매출 ${eur(Math.round(fin.base * 1.15 * 10) / 10)}).`)] : []
            const oldInbox = (relegated || promoted) ? (r.save.inbox || []).filter((x) => x.title !== '🏛️ 이사회 예산') : (r.save.inbox || [])
            extra = { league, divisions, lastOrders: { [TOP]: topOrder, [LOW]: lowOrder }, finance: fin, contracts, status, fans, inbox: [...myNews, ...budgetNews, promoNews, ...oldInbox].slice(0, 80) }
          }
          return { ...r.save, ...extra, pointsPenalty, lineup, lastOrder: standingsNow.map((x) => x.id), lastOrderLeague: data.leagueId, board: newBoard(boardTeams, s.teamId, { confidence: r.conf, fails: r.review.fails }, league) }
        })
      },
      readInbox(id) {
        setSave((s) => ({ ...s, inbox: s.inbox.map((x) => (x.id === id || id === 'all' ? { ...x, read: true } : x)) }))
      },
      answerTalk(id, action) {
        setSave((s) => resolveTalk(s, id, action))
      },
      transferWindow: data ? windowState(save.round, data.schedule.length) : { open: false },
      /** 영입 제안: 상대 구단에 이적료 제시 → { verdict, reason, ask? } (이적 시장마다 같은 선수에 3번까지) */
      bidFor(ref, playerId, fee, { swapId = null, talk = 0, sellOn = false } = {}) {
        if (!windowState(save.round, data.schedule.length).open) return { verdict: 'reject', reason: '이적 시장이 닫혀 있습니다.' }
        if (save.finance?.ban === (save.seasonNo || 1)) return { verdict: 'reject', reason: 'FFP 위반 징계로 이번 시즌에는 선수를 영입할 수 없습니다.' }
        const key = `${save.seasonNo || 1}-${windowState(save.round, data.schedule.length).label}-${playerId}`
        const tries = save.bidTalks?.[key] || 0
        const theirs = findTeam(ref)
        const player = theirs.players.find((p) => p.id === playerId)
        if (save.aiLoans?.[playerId]) return { verdict: 'reject', reason: '"임대 중인 선수입니다. 시즌이 끝나고 원래 구단으로 돌아간 뒤에 이야기합시다."' }
        // 바이아웃 조항: 그 금액을 현금으로 내면 구단은 거절할 수 없다 (협상 횟수를 다 썼어도, 핵심 선수여도)
        const clause = buyoutOf(player)
        if (clause && !swapId && fee >= clause) return { verdict: 'accept', reason: `"바이아웃 조항 금액 ${eur(clause)}을 채우셨습니다. 구단은 이 제안을 거절할 수 없습니다."`, need: clause, buyout: true, tries, swapId: null }
        if (tries >= PATIENCE) return { verdict: 'reject', reason: '"더 이상 이야기하지 않겠습니다." (이번 이적 시장 협상 횟수 소진)' }
        // 재정난 구단은 원하는 금액을 10% 깎아 준다 (다른 구단끼리 거래할 때와 같은 기준). 셀온을 주겠다고 하면 7% 더 깎아 준다
        const broke = theirs && teams.some((t) => t.id === theirs.id) && inDeficit(save, theirs.id) ? 0.1 : 0
        const r = evaluateBid({ theirs, player, fee, status, tries, talk: talk + broke, swap: swapOf(theirs, swapId), value: valueOf(player, status[player.id], valueCtx(save, player, data.leagueId)) })
        setSave((s) => ({ ...s, bidTalks: { ...(s.bidTalks || {}), [key]: tries + 1 } }))
        return { ...r, tries: tries + 1, swapId, sellOn }
      },
      /** 영입할 때 약속한 셀온을 적어 둔다: 이 선수를 나중에 팔면 이적료의 일부를 원래 구단에 준다 */
      noteSellOn(playerId, club) { setSave((s) => ({ ...s, sellOnOwed: { ...(s.sellOnOwed || {}), [playerId]: { pct: SELL_ON, club } } })) },
      buyoutOf,
      /** 임대 온 선수의 완전 영입 옵션 행사: 정해 둔 이적료를 내고 정식 계약 → { ok, reason } */
      buyLoan(p, years = 3) {
        const L = save.loans?.[p.id]
        if (!L?.option || L.dir !== 'in') return { ok: false, reason: '완전 영입 옵션이 없는 임대입니다.' }
        if (save.finance?.ban === (save.seasonNo || 1)) return { ok: false, reason: 'FFP 위반 징계로 이번 시즌에는 선수를 영입할 수 없습니다.' }
        const cur = contractOf(save, p, data.leagueId).wage // 지금 내는 임대 연봉
        const wage = Math.round(Math.max(wageFor(p, data.leagueId), cur / (L.share || 1)) * 1.1 * 10) / 10
        if (transferFunds(save.finance) < L.option) return { ok: false, reason: `이적 자금이 부족합니다 (이적 자금 ${eur(transferFunds(save.finance))} < 옵션 금액 ${eur(L.option)}).` }
        const billAfter = wageBill(save, myTeam, data.leagueId) - cur + wage
        if (billAfter > wageBudget(save.finance)) return { ok: false, reason: `임금 예산 초과: 정식 연봉 ${eur(wage)}으로 바꾸면 ${eur(billAfter)} > 예산 ${eur(wageBudget(save.finance))}.` }
        setSave((s) => {
          const loans = { ...(s.loans || {}) }
          delete loans[p.id]
          return {
            ...s, loans,
            contracts: { ...(s.contracts || {}), [p.id]: { until: (s.seasonNo || 1) + years - 1, wage } },
            finance: payFee(s.finance, L.option, years, '이적료 지출'),
            tradeLog: [...(s.tradeLog || []), { round: s.round, in: p.id, from: L.teamId, fee: L.option }],
            inbox: [news(s.round, 'trade', `✍️ 완전 영입: ${p.name}`, `임대 중이던 ${p.name} 선수의 완전 영입 옵션을 행사했습니다. ${L.club}에 ${eur(L.option)}, ${years}년 계약에 연봉 ${eur(wage)}.`, { read: true }), ...(s.inbox || [])],
          }
        })
        return { ok: true, wage }
      },
      /** 상대 구단이 끼워 넣을 내 선수를 얼마로 쳐주는지 (미리보기) */
      swapPreview: (ref, swapId) => { const t = findTeam(ref); return t ? swapOf(t, swapId) : null },
      /** 임대 영입 제안: 임대료 + 우리가 낼 연봉 비율(share) → { verdict, reason, ask? } */
      loanBid(ref, playerId, fee, share, option = false) {
        if (!windowState(save.round, data.schedule.length).open) return { verdict: 'reject', reason: '이적 시장이 닫혀 있습니다.' }
        if (save.finance?.ban === (save.seasonNo || 1)) return { verdict: 'reject', reason: 'FFP 위반 징계로 이번 시즌에는 선수를 영입할 수 없습니다.' }
        const key = `${save.seasonNo || 1}-${windowState(save.round, data.schedule.length).label}-${playerId}`
        const tries = save.bidTalks?.[key] || 0
        if (tries >= PATIENCE) return { verdict: 'reject', reason: '"더 이상 이야기하지 않겠습니다." (이번 이적 시장 협상 횟수 소진)' }
        const theirs = findTeam(ref)
        const player = theirs.players.find((p) => p.id === playerId)
        if (save.aiLoans?.[playerId]) return { verdict: 'reject', reason: '"이미 다른 구단에 임대 보낸 선수입니다."' }
        const value = valueOf(player, status[player.id], valueCtx(save, player, data.leagueId))
        const r = evaluateLoan({ theirs, player, fee, share, tries, value, option })
        setSave((s) => ({ ...s, bidTalks: { ...(s.bidTalks || {}), [key]: tries + 1 } }))
        return { ...r, tries: tries + 1, ...(option ? { option: optionFee(value, 'in') } : {}) }
      },
      /** 임대 선수의 원래 연봉 (지금 구단 기준) */
      loanWage: (p, team, lid) => wageFor(p, lid, clubKOf(team, lid)),
      /** 임대 영입 확정: 시즌이 끝나면 원래 구단으로 돌아간다 */
      loanIn(ref, playerId, fee, share, option = null) {
        const theirs = findTeam(ref)
        const lid = typeof ref === 'string' ? data.leagueId : ref.lid
        const player = theirs.players.find((p) => p.id === playerId)
        const pay = Math.round(wageFor(player, lid, clubKOf(theirs, lid)) * share * 10) / 10
        if (myTeam.players.length >= ROSTER_MAX) return { ok: false, reason: `로스터가 가득 찼습니다 (${ROSTER_MAX}명).` }
        if (transferFunds(save.finance) < fee) return { ok: false, reason: `이적 자금이 부족합니다 (이적 자금 ${eur(transferFunds(save.finance))} < 임대료 ${eur(fee)}).` }
        const billNow = wageBill(save, myTeam, data.leagueId)
        if (billNow + pay > wageBudget(save.finance)) return { ok: false, reason: `임금 예산 초과: 연봉 부담 ${eur(pay)}을 더하면 ${eur(billNow + pay)} > 예산 ${eur(wageBudget(save.finance))}.` }
        setSave((s) => {
          const contract = { until: s.seasonNo || 1, wage: pay, loan: true }
          const moved = lid !== data.leagueId ? bringIn(s, player, contract) : executeTransfer(s, teams, theirs.id, s.teamId, playerId, { contract })
          const item = news(s.round, 'trade', `🔁 임대 영입: ${player.name}`, `${theirs.name}에서 시즌 끝까지 임대. 임대료 ${eur(fee)}, 연봉 ${Math.round(share * 100)}% 부담(${eur(pay)}/년). 시즌이 끝나면 돌아갑니다.`, { read: true })
          return { ...moved, loans: { ...(s.loans || {}), [playerId]: { dir: 'in', teamId: theirs.id, lid, club: theirs.name, name: player.name, fee, share, season: s.seasonNo || 1, ...(option ? { option } : {}) } }, finance: payFee(moved.finance, fee, 1, '임대료 지출'), tradeLog: [...(s.tradeLog || []), { round: s.round, in: playerId, from: theirs.id, lid: lid !== data.leagueId ? lid : undefined, fee, loan: true }], inbox: [item, ...(moved.inbox || [])] }
        })
        return { ok: true, wage: pay }
      },
      /** 내 선수 임대 보낼 곳 후보 (같은 리그, 출전 기회가 있는 구단) */
      loanOptions: (p) => (isLoanIn(p.id) ? [] : loanTargets(teams, save.teamId, p, valueOf(p, status[p.id], valueCtx(save, p, data.leagueId)))),
      /** 임대 보내기: 상대가 연봉을 전부 내고, 시즌이 끝나면 돌아온다 */
      loanOut(p, target, withOption = false) {
        const option = withOption ? optionFee(valueOf(p, status[p.id], valueCtx(save, p, data.leagueId)), 'out') : null
        if (!windowState(save.round, data.schedule.length).open) return { ok: false, reason: '이적 시장이 닫혀 있습니다.' }
        if (isLoanIn(p.id)) return { ok: false, reason: '임대 온 선수는 다시 임대 보낼 수 없습니다.' }
        const rank = [...myTeam.players].sort((a, b) => playerOvr(b) - playerOvr(a)).findIndex((x) => x.id === p.id)
        setSave((s) => {
          const moved = sendOut(s, p, target.team.id, data.leagueId)
          // 출전 기회를 찾아 가는 어린·후보 선수는 반기고, 주전급 베테랑은 서운해한다
          const happy = p.age <= 23 || rank >= 15
          const st = { ...(moved.status?.[p.id] || {}), morale: Math.max(0, Math.min(100, (s.status?.[p.id]?.morale ?? 60) + (happy ? 8 : -10))) }
          const item = news(s.round, 'trade', `🔁 임대 보냄: ${p.name}`, `${ro(target.team.name)} 시즌 끝까지 임대 (${target.role}). 임대료 ${eur(target.fee)}을 받고 연봉은 ${target.team.name}이 냅니다. ${happy ? '선수는 출전 기회가 생겨 반기고 있습니다.' : '선수는 밀려났다고 느껴 서운해합니다.'}`, { read: true })
          return { ...moved, status: { ...moved.status, [p.id]: st }, loans: { ...(s.loans || {}), [p.id]: { dir: 'out', teamId: target.team.id, lid: data.leagueId, club: target.team.name, name: p.name, fee: target.fee, season: s.seasonNo || 1, ...(option ? { option } : {}) } }, finance: takeFee(moved.finance, target.fee, '임대료 수입'), tradeLog: [...(s.tradeLog || []), { round: s.round, out: p.id, to: target.team.id, fee: target.fee, loan: true }], inbox: [item, ...(moved.inbox || [])] }
        })
        return { ok: true }
      },
      isLoanIn,
      /** 이적 확정: 이적료 + 개인 조건(연봉은 선수 요구액) → { ok, reason } */
      signTransfer(ref, playerId, fee, years, agreedWage = null, { swapId = null } = {}) {
        const theirs = findTeam(ref)
        const foreign = typeof ref !== 'string' && ref.lid !== data.leagueId
        const theirId = typeof ref === 'string' ? ref : ref.id
        const player = theirs.players.find((p) => p.id === playerId)
        // 요구 연봉: 우리 구단 기준과 지금 구단에서 받는 연봉 중 큰 쪽 + 15% (빅클럽 선수는 연봉을 깎고 오지 않는다)
        const fromLid = typeof ref === 'string' ? data.leagueId : ref.lid
        // 연봉 협상(대화)으로 합의했으면 그 금액, 아니면 요구 연봉
        const wage = agreedWage ?? Math.round(Math.max(wageFor(player, data.leagueId), wageFor(player, fromLid, clubKOf(theirs, fromLid))) * 1.15 * 10) / 10
        const swap = swapId ? myTeam.players.find((x) => x.id === swapId && !isLoanIn(x.id)) : null
        if (swapId && !swap) return { ok: false, reason: '거래에 포함하기로 한 선수가 이미 팀에 없습니다.' }
        if (!swap && myTeam.players.length >= ROSTER_MAX) return { ok: false, reason: `로스터가 가득 찼습니다 (${ROSTER_MAX}명).` }
        if (transferFunds(save.finance) < fee) return { ok: false, reason: `이적 자금이 부족합니다 (이적 자금 ${eur(transferFunds(save.finance))} < 이적료 ${eur(fee)}). 구단 운영에서 임금 예산을 줄여 이적 자금으로 돌릴 수 있습니다.` }
        // 끼워 넣는 선수의 연봉은 빠진다
        const billNow = wageBill(save, myTeam, data.leagueId) - (swap ? contractOf(save, swap, data.leagueId).wage : 0)
        if (billNow + wage > wageBudget(save.finance)) return { ok: false, reason: `임금 예산 초과: 연봉 ${eur(wage)}을 더하면 ${eur(billNow + wage)} > 예산 ${eur(wageBudget(save.finance))}.` }
        setSave((s) => {
          const contract = { until: (s.seasonNo || 1) + years - 1, wage }
          // 다른 리그에서 데려오면: 선수 정보를 내 세이브에 복사하고, 원래 구단 명단에서는 빼 둔다
          let moved = foreign ? bringIn(s, player, contract) : executeTransfer(s, teams, theirId, s.teamId, playerId, { contract })
          // 선수+현금: 끼워 넣은 내 선수는 상대 구단으로
          if (swap) moved = sendOut(moved, swap, theirId, fromLid)
          const item = news(s.round, 'trade', `✍️ 영입: ${player.name}`, `${theirs.name}${foreign ? ` (${world[ref.lid]?.name})` : ''}에서 이적료 ${eur(fee)}${swap ? ` + ${swap.name}(우리 선수)` : ''}, 연봉 ${eur(wage)}/년 · ${years}년 계약.`, { read: true })
          return { ...moved, finance: payFee(moved.finance, fee, years), tradeLog: [...(s.tradeLog || []), { round: s.round, in: playerId, from: theirId, lid: foreign ? ref.lid : undefined, fee, ...(swap ? { swap: swap.id } : {}) }, ...(swap ? [{ round: s.round, out: swap.id, to: theirId, fee: 0, swap: true }] : [])], inbox: [item, ...(moved.inbox || [])] }
        })
        return { ok: true, wage }
      },
      /** 판매 목록 등록·해제 (이적 시장이 열려 있으면 다른 구단 제안이 들어온다) */
      /** 판매 희망 가격 */
      setAskPrice(playerId, fee) { setSave((s) => ({ ...s, askPrice: { ...(s.askPrice || {}), [playerId]: fee } })) },
      /** 판매 불가 선언 해제 (선수 상세에서) */
      clearNotForSale(playerId) { setSave((s) => { const n = { ...(s.notForSale || {}) }; delete n[playerId]; return { ...s, notForSale: n } }) },
      toggleSale(playerId) {
        if (isLoanIn(playerId)) return
        setSave((s) => {
          const on = (s.forSale || []).includes(playerId)
          const n = { ...(s.notForSale || {}) }
          // 판매 불가라고 해 놓고 같은 시즌에 판매 목록에 올리면: 선수는 배신감을 느끼고, 스타라면 팬도 실망한다
          const betray = !on && n[playerId] === (s.seasonNo || 1)
          if (!on) delete n[playerId] // 판매 목록에 올리면 판매 불가 선언은 풀린다
          const next = { ...s, notForSale: n, forSale: on ? s.forSale.filter((x) => x !== playerId) : [...(s.forSale || []), playerId] }
          if (!betray) return next
          const p = myTeam.players.find((x) => x.id === playerId)
          const star = [...myTeam.players].sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 3).some((x) => x.id === playerId)
          const st0 = s.status?.[playerId] || {}
          const st1 = { ...st0, morale: Math.max(0, (st0.morale ?? 60) - 8), trust: Math.max(0, (st0.trust ?? 52) - 10) }
          const note = news(s.round, 'trade', `💔 ${p?.name || '선수'}: "남으라고 할 때는 언제고"`, `판매 불가를 선언했던 선수를 같은 시즌에 판매 목록에 올렸습니다. 선수가 배신감을 느낍니다 (사기 -8, 신뢰 -10).${star ? ' 팀의 핵심 선수라 팬들도 실망했습니다 (민심 -3).' : ''}`, { playerId })
          return { ...next, status: { ...s.status, [playerId]: st1 }, fans: Math.max(0, (s.fans ?? 60) - (star ? 3 : 0)), inbox: [note, ...(s.inbox || [])].slice(0, 80) }
        })
      },
      /** 편지함의 다른 구단 이적료 제안에 답 */
      answerOffer(id, action, amount = null) {
        setSave((s) => {
          const item = s.inbox.find((x) => x.id === id)
          if (!item?.offer || item.resolved) return s
          const mark = (sv, reply) => ({ ...sv, inbox: sv.inbox.map((x) => (x.id === id ? { ...x, resolved: action, reply, read: true } : x)) })
          // 이적 시장이 닫혔으면 판매·협상은 안 된다 (예전 세이브에 남은 지난 제안)
          if (action !== 'decline' && action !== 'nfs' && data && !windowState(s.round, data.schedule.length).open) return { ...s, inbox: s.inbox.map((x) => (x.id === id ? { ...x, resolved: 'expired', reply: '이적 시장이 닫혀 제안이 만료됐습니다.', read: true } : x)) }
          if (action === 'decline') return mark(s, '제안을 거절했습니다.')
          if (action === 'nfs') {
            // 판매 불가 선언: 이번 시즌 이 선수에게 오는 제안을 모두 막는다 (판매 목록에서도 내린다)
            //   선수 반응 — 남고 싶은 선수는 '구단이 나를 믿는다'며 사기·신뢰가 오르고, 떠나고 싶던 선수는 크게 실망한다
            const pid = item.offer.playerId
            const p = teamsById[s.teamId]?.players.find((x) => x.id === pid)
            const st0 = s.status?.[pid] || {}
            const out = !!st0.wantsOut
            const st1 = { ...st0, morale: Math.max(0, Math.min(100, (st0.morale ?? 60) + (out ? -10 : 5))), trust: Math.max(0, Math.min(100, (st0.trust ?? 52) + (out ? -8 : 4))) }
            const club = teamsById[item.offer.teamId]?.name || '상대 구단'
            const note = news(s.round, 'trade', `🔒 ${p?.name || '선수'} 판매 불가 선언`, out
              ? `${club}의 제안을 거절하고 '판매 불가'를 선언했습니다. 이적을 원하던 ${p?.name || '선수'}는 크게 실망했습니다 (사기 -10). 면담으로 달래 주세요.`
              : `${club}의 제안을 거절하고 '판매 불가'를 선언했습니다. 이번 시즌에는 이 선수에게 오는 제안을 받지 않습니다. 선수는 구단의 믿음에 고마워합니다 (사기 +5).`, { read: true, playerId: pid })
            const marked = mark({ ...s, notForSale: { ...(s.notForSale || {}), [pid]: s.seasonNo || 1 }, forSale: (s.forSale || []).filter((x) => x !== pid), status: { ...s.status, [pid]: st1 } }, '판매 불가를 선언했습니다.')
            return { ...marked, inbox: [note, ...marked.inbox.map((x) => (x.id !== id && x.offer?.playerId === pid && !x.resolved ? { ...x, resolved: 'nfs', reply: '판매 불가 선언으로 거절했습니다.', read: true } : x))] }
          }
          if (action === 'counter') {
            // 더 달라고 하기: 상대 최대 금액 안이면 희망 가격에 합의, 넘으면 한 번은 중간 금액으로 '최종 제안', 그 뒤엔 협상 결렬
            const o = item.offer
            // 직접 적은 금액이 있으면 그 금액, 없으면 희망 가격(또는 제안의 1.1배)
            const want = amount ? Math.round(amount * 10) / 10 : Math.max(o.ask ?? o.fee * 1.15, Math.round(o.fee * 1.1 * 10) / 10)
            const club = teamsById[o.teamId]?.name || '상대 구단'
            const pName = teamsById[s.teamId]?.players.find((x) => x.id === o.playerId)?.name || '선수'
            const acts = (fee, last) => [['accept', '✅ 수락', `${eur(fee)}에 판매합니다`], ...(last ? [] : [['counter', '↗️ 한 번 더 요구', '더 올려 달라고 합니다']]), ['decline', '❌ 거절', '제안을 거절합니다'], ['nfs', '🔒 판매 불가', '이번 시즌에는 어떤 제안도 받지 않습니다 (다른 제안도 모두 거절)']]
            let follow
            if (want <= o.fee) follow = news(s.round, 'offer', `🤝 ${club}: ${pName} ${eur(o.fee)}에 합의`, `요구한 금액이 이미 제안보다 낮아, 제안 금액 ${eur(o.fee)} 그대로 판매할 수 있습니다.`, { offer: { ...o, tries: (o.tries || 0) + 1 }, actions: acts(o.fee, true) })
            else if (want <= o.cap) follow = news(s.round, 'offer', `🤝 ${club}: ${pName} ${eur(want)}에 합의`, `${club}이(가) 요구를 받아들였습니다. ${eur(want)}에 판매할 수 있습니다.`, { offer: { ...o, fee: want, tries: (o.tries || 0) + 1 }, actions: acts(want, true) })
            else if (want > o.cap * 1.6) follow = news(s.round, 'offer', `🚪 ${club}: 협상 결렬`, `"${eur(want)}이라니요. 말이 안 되는 금액입니다." ${club}이(가) 협상을 접었습니다.`)
            else if ((o.tries || 0) < 2) { const mid = Math.round(Math.min(o.cap, (o.fee + o.cap) / 2 + (o.tries || 0) * (o.cap - o.fee) / 4) * 10) / 10; follow = news(s.round, 'offer', `📈 ${club}의 수정 제안: ${pName} ${eur(mid)}`, `"${eur(want)}은 무리입니다. ${eur(mid)}이 우리 최종 제안입니다."`, { offer: { ...o, fee: mid, tries: (o.tries || 0) + 1 }, actions: acts(mid, (o.tries || 0) >= 1) }) }
            else follow = news(s.round, 'offer', `🚪 ${club}: 협상 결렬`, `${club}이(가) 더 이상 금액을 올릴 수 없다며 협상을 접었습니다.`)
            return { ...mark(s, `${eur(want)}을 요구했습니다.`), inbox: [follow, ...mark(s, `${eur(want)}을 요구했습니다.`).inbox] }
          }
          // 셀온은 뺐다(#83): 다른 리그로 간 선수는 다시 팔리지 않아 받을 일이 거의 없었다. 예전 메일의 '셀온 붙여 수락'은 그냥 수락으로 처리
          const withSellOn = false
          const { teamId, playerId } = item.offer
          const fee = withSellOn ? Math.round(item.offer.fee * SELL_ON_NOW * 10) / 10 : item.offer.fee
          if (!playerId || !teamsById[s.teamId]?.players.some((p) => p.id === playerId)) return mark(s, '이미 선수 구성이 바뀌어 제안이 무효가 됐습니다.')
          if (s.loans?.[playerId]?.dir === 'in') return mark(s, '임대 온 선수라 팔 수 없습니다.')
          if (!windowState(s.round, data.schedule.length).open) return mark(s, '이적 시장이 닫혀 진행할 수 없습니다.')
          const p = teamsById[s.teamId].players.find((x) => x.id === playerId)
          const lid = item.offer.lid
          // 다른 리그 구단에 팔면: 내 명단에서 빼고, 그 구단 명단에 들어간 것으로 기록 (대항전 등에서 보인다)
          const moved = lid && lid !== data.leagueId
            ? (() => {
                const rosters = s.rosters || Object.fromEntries(teams.map((t) => [t.id, t.players.map((x) => x.id)]))
                const gone = { ...(s.gone || {}) }
                delete gone[playerId]
                return { ...s, rosters: { ...rosters, [s.teamId]: rosters[s.teamId].filter((id) => id !== playerId) }, lineup: s.lineup.map((id) => (id === playerId ? null : id)), forSale: (s.forSale || []).filter((id) => id !== playerId), gone, abroad: { ...(s.abroad || {}), [playerId]: { lid, teamId, player: { ...p } } } }
              })()
            : executeTransfer(s, teams, s.teamId, teamId, playerId)
          // 이 선수를 살 때 셀온을 약속했다면 그 몫을 원래 구단에 준다
          const owed = s.sellOnOwed?.[playerId]
          const cut = owed ? Math.round(fee * owed.pct) / 100 : 0
          const owedRest = { ...(s.sellOnOwed || {}) }
          delete owedRest[playerId]
          const fin = cut ? book(takeFee(moved.finance, fee), -cut, '셀온 지급') : takeFee(moved.finance, fee)
          const sold = mark({ ...moved, finance: fin, sellOnOwed: owedRest, ...(withSellOn ? { sellOn: { ...(s.sellOn || {}), [playerId]: { pct: SELL_ON, name: p.name, club: teamsById[teamId]?.name || '상대 구단' } } } : {}), tradeLog: [...(s.tradeLog || []), { round: s.round, out: playerId, to: teamId, ...(lid && lid !== data.leagueId ? { lid } : {}), toName: teamsById[teamId]?.name, fee }] }, `${p.name}을(를) ${eur(fee)}에 팔았습니다.${withSellOn ? ` 다시 팔리면 이적료의 ${SELL_ON}%를 받습니다.` : ''}${cut ? ` 영입 때 약속한 셀온 ${eur(cut)}을 ${owed.club}에 줬습니다.` : ''}`)
          // 같은 선수에게 온 다른 구단 제안은 자동으로 취소 (이미 팔린 선수)
          return { ...sold, inbox: sold.inbox.map((x) => (x.id !== id && x.offer?.playerId === playerId && !x.resolved ? { ...x, resolved: 'void', reply: `${p.name}이(가) 다른 구단으로 이적해 이 제안은 취소됐습니다.`, read: true } : x)) }
        })
      },
      /** 구장 공사 시작 (구장 기금 먼저, 모자라면 현금) → { ok, text } */
      buildStadium(key) {
        const r = startWork(save.stadium, key, save.finance?.cash)
        if (r.error) return { ok: false, text: r.error }
        setSave((s) => {
          const again = startWork(s.stadium, key, s.finance?.cash)
          if (again.error) return s
          // 시설 투자는 FFP 손익에 넣지 않는다 (실제 UEFA 규정도 경기장·훈련장 투자는 제외)
          const finance = again.fromCash ? cashOnly(s.finance, -again.fromCash) : s.finance
          const ss = finance.season || {}
          return { ...s, stadium: again.stadium, finance: { ...finance, season: { ...ss, infra: Math.round(((ss.infra || 0) + again.work.cost) * 10) / 10 } }, inbox: [news(s.round, 'stadium', `🏗️ 착공: ${again.work.title}`, `공사비 €${again.work.cost}M (구장 기금 €${Math.round(again.fromFund * 10) / 10}M${again.fromCash ? ` + 현금 €${again.fromCash}M` : ''}). ${again.work.total}라운드 뒤 완공 예정입니다.`, { read: true }), ...(s.inbox || [])].slice(0, 80) }
        })
        return { ok: true, text: `${r.work.title} 착공 — ${r.work.total}라운드 뒤 완공` }
      },
      /** 구장 보수: 노후도 100으로 (현금) */
      repairStadium() {
        const cost = repairCost(save.stadium)
        if ((save.finance?.cash || 0) < cost) return { ok: false, text: `돈이 모자랍니다 (필요 €${cost}M)` }
        setSave((s) => ({ ...s, stadium: { ...s.stadium, cond: 100 }, finance: book(s.finance, -cost, '구장 보수') }))
        return { ok: true, text: `보수 완료 — €${cost}M` }
      },
      /** 구단주 결정 실행 → { title, text, good } */
      ownerDecide(key) {
        const r = decide(save, key, { team: myTeam, leagueId: data.leagueId, totalRounds: data.schedule.length })
        setSave(r.save)
        return r
      },
      setTicket(pct) { setSave((s) => ({ ...s, finance: { ...s.finance, ticketPct: pct } })) },
      setWageRatio(ratio) { setSave((s) => ({ ...s, finance: { ...s.finance, wageRatio: ratio } })) },
      /** 이적 자금 ↔ 임금 예산 맞바꾸기 (€M/년, 양수 = 임금 예산을 늘리고 이적 자금을 그 2배만큼 줄인다) */
      setBudgetShift(v) {
        setSave((s) => {
          const team = teamsById[s.teamId]
          const { min, max } = shiftRange(s.finance, wageBill(s, team, data.leagueId))
          return { ...s, finance: { ...s.finance, shift: Math.max(min, Math.min(max, Math.round(v * 2) / 2)) } }
        })
      },
      transferFunds: transferFunds(save.finance || {}),
      contractOf: (p) => contractOf(save, p, data?.leagueId),
      wageFor: (p) => wageFor(p, data?.leagueId),
      /** 영입 요구 연봉: 우리 구단 기준과 지금 구단 연봉 중 큰 쪽 + 15% */
      askWage: (p, team, lid = data?.leagueId) => Math.round(Math.max(wageFor(p, data?.leagueId), wageFor(p, lid, clubKOf(team, lid))) * 1.15 * 10) / 10,
      /** 지금 몸값 (폼·공격 포인트·남은 계약 반영) */
      valueFor: (p) => valueOf(p, status[p.id], valueCtx(save, p, data?.leagueId)),
      renewalAsk: (p) => renewalAsk(save, p, data?.leagueId, status[p.id]),
      /** 재계약 */
      renew(p, years, wage) {
        const billNow = wageBill(save, myTeam, data.leagueId)
        const old = contractOf(save, p, data.leagueId).wage
        if (wage > old && billNow - old + wage > wageBudget(save.finance)) return { ok: false, reason: `임금 예산 초과: 재계약하면 연봉 총액 ${eur(billNow - old + wage)} > 예산 ${eur(wageBudget(save.finance))}` }
        setSave((s) => {
          const st = { ...(s.status?.[p.id] || {}), morale: Math.min(100, (s.status?.[p.id]?.morale ?? 60) + 6), contractAsked: false }
          const kept = checkPromises(p, st, { round: s.round, sum: null, fitOk: false, renewed: true, sold: false, wage }) // 재계약 약속을 지켰는지
          return {
            ...s,
            contracts: { ...s.contracts, [p.id]: { until: (s.seasonNo || 1) + years, wage, renewed: true } }, // 재계약한 연봉은 협상 값 (실제 보도 연봉으로 덮지 않는다)
            status: { ...s.status, [p.id]: st },
            inbox: [...kept, news(s.round, 'contract', `✍️ ${p.name} 재계약`, `${years}년 연장, 연봉 ${eur(wage)}.`), ...(s.inbox || [])],
          }
        })
        return { ok: true }
      },
      releaseCost: (p) => releaseCost(save, p, data?.leagueId),
      /** 방출: 위약금을 내고 FA로 내보낸다 */
      release(p) {
        const cost = releaseCost(save, p, data.leagueId)
        setSave((s) => {
          const rosters = s.rosters || Object.fromEntries(teams.map((t) => [t.id, t.players.map((x) => x.id)]))
          return {
            ...s,
            rosters: { ...rosters, [s.teamId]: rosters[s.teamId].filter((id) => id !== p.id) },
            lineup: s.lineup.map((id) => (id === p.id ? null : id)),
            finance: book(s.finance, -cost, '방출 위약금'),
            released: [...(s.released || []), { ...p, from: s.teamId }],
            fans: Math.max(0, (s.fans ?? 60) - (playerOvr(p) >= 80 ? 4 : 0)),
            inbox: [news(s.round, 'contract', `🚪 ${p.name} 방출`, `위약금 ${eur(cost)}을 내고 계약을 해지했습니다.`), ...(s.inbox || [])],
          }
        })
      },
      /** 강제 매각: 감독·선수 의사와 상관없이 AI 구단에 즉시 판다 (가치의 60~120%) */
      forceSell(p) {
        const others = teams.filter((t) => t.id !== save.teamId)
        const buyer = others.sort((a, b) => a.players.filter((x) => x.pos === p.pos).length - b.players.filter((x) => x.pos === p.pos).length)[0]
        const k = 0.75 + ((p.id.length * 7 + save.round * 13) % 26) / 100 // 급매: 몸값의 75~100%
        const fee = Math.round(valueOf(p, status[p.id], valueCtx(save, p, data.leagueId)) * k * 10) / 10
        const star = [...myTeam.players].sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 3).some((x) => x.id === p.id)
        setSave((s) => {
          const rosters = s.rosters || Object.fromEntries(teams.map((t) => [t.id, t.players.map((x) => x.id)]))
          return {
            ...s,
            rosters: { ...rosters, [s.teamId]: rosters[s.teamId].filter((id) => id !== p.id), [buyer.id]: [...rosters[buyer.id], p.id] },
            lineup: s.lineup.map((id) => (id === p.id ? null : id)),
            finance: s.sellOnOwed?.[p.id] ? book(takeFee(s.finance, fee), -Math.round(fee * s.sellOnOwed[p.id].pct) / 100, '셀온 지급') : takeFee(s.finance, fee),
            sellOnOwed: Object.fromEntries(Object.entries(s.sellOnOwed || {}).filter(([id]) => id !== p.id)),
            fans: Math.max(0, (s.fans ?? 60) - (star ? 10 : 2)),
            inbox: [news(s.round, 'trade', `💸 ${p.name} 강제 매각`, `${buyer.name}에 ${eur(fee)}을 받고 팔았습니다.${star ? ' 핵심 선수를 판 구단주에게 팬들이 분노합니다. (민심 -10)' : ''}`), ...(s.inbox || [])],
          }
        })
        return { buyer: buyer.name, fee }
      },
      /** FA 제안 전 미리보기: 임금 체계·주급 총액 영향 */
      faPreview(p, wage) { return myTeam && data ? wageShock(save, myTeam, data.leagueId, p, wage) : null },
      /** FA 영입 제안 */
      offerFA(p, years, offerWage) {
        if (teams.some((t) => t.players.some((x) => x.id === p.id))) return { ok: false, reason: '이미 구단에 소속된 선수입니다.' }
        const size = myTeam.players.length
        if (size >= ROSTER_MAX) return { ok: false, reason: `로스터가 가득 찼습니다 (${ROSTER_MAX}명). 먼저 방출하세요.` }
        const top = myTeam.players.map(playerOvr).sort((a, b) => b - a).slice(0, 11)
        const d = faDecision(p, { offerWage, years, leagueId: data.leagueId, clubOvr: top.reduce((a, b) => a + b, 0) / top.length })
        if (!d.ok) return d
        const fee = Math.round(offerWage * 0.5 * 10) / 10 // 계약금
        if (save.finance?.ban === (save.seasonNo || 1)) return { ok: false, reason: 'FFP 위반 징계로 이번 시즌에는 선수를 영입할 수 없습니다.' }
        const billNow = wageBill(save, myTeam, data.leagueId)
        if (billNow + offerWage > wageBudget(save.finance)) return { ok: false, reason: `임금 예산 초과: 연봉 총액 ${eur(billNow + offerWage)} > 예산 ${eur(wageBudget(save.finance))}. 구단 운영에서 임금 예산을 늘리거나 선수를 정리하세요.` }
        if (transferFunds(save.finance) < fee) return { ok: false, reason: `계약금 ${eur(fee)}을 낼 이적 자금이 없습니다 (이적 자금 ${eur(transferFunds(save.finance))}).` }
        const shock = wageShock(save, myTeam, data.leagueId, p, offerWage)
        const roll = (k) => (hashStr(`${p.id}-${k}-${save.round}`) % 100) / 100
        setSave((s) => {
          const rosters = s.rosters || Object.fromEntries(teams.map((t) => [t.id, t.players.map((x) => x.id)]))
          if (Object.values(rosters).some((ids) => ids.includes(p.id))) return s // 연속 클릭으로 두 번 들어오는 것 방지
          const used = new Set(myTeam.players.map((x) => x.number))
          const number = Array.from({ length: 98 }, (_, i) => i + 2).find((n) => !used.has(n))
          const signedP = { ...p, number, from: undefined }
          return {
            ...s,
            signed: [...(s.signed || []).filter((x) => x.id !== p.id), signedP],
            released: (s.released || []).filter((x) => x.id !== p.id),
            rosters: { ...rosters, [s.teamId]: [...rosters[s.teamId].filter((id) => id !== p.id), p.id] },
            contracts: { ...s.contracts, [p.id]: { until: (s.seasonNo || 1) + years - 1, wage: offerWage } },
            finance: payFee(s.finance, fee, years, 'FA 계약금'),
            status: { ...s.status, [p.id]: { morale: 72, cond: 100 } },
            fans: Math.min(100, (s.fans ?? 60) + (playerOvr(p) >= 75 ? 3 : 1)),
            inbox: [news(s.round, 'trade', `✍️ FA 영입: ${p.name}`, `${years}년 계약, 연봉 ${eur(offerWage)}, 계약금 ${eur(fee)}.`), ...(s.inbox || [])],
          }
        })
        // 후폭풍: 임금 체계 붕괴(더 잘하는데 덜 받는 선수들 반발) · 과다 지출 비판
        const fallout = []
        if (shock.jealous.length) {
          const angry = [...shock.jealous].sort((a, b) => playerOvr(b) - playerOvr(a))
          const leaver = angry[0] && roll('out') < 0.35 ? angry[0] : null
          setSave((s) => {
            const st = { ...s.status }
            for (const x of angry) st[x.id] = { morale: 60, cond: 100, ...(st[x.id] || {}), morale: Math.max(0, (st[x.id]?.morale ?? 60) - 12) }
            if (leaver) st[leaver.id] = { ...st[leaver.id], wantsOut: true }
            const names = angry.slice(0, 3).map((x) => x.name).join('·')
            const item = news(s.round, 'talk', '😤 임금 체계 붕괴', `${p.name}이(가) ${eur(offerWage)}을 받는다는 소식에 ${names}${angry.length > 3 ? ` 등 ${angry.length}명` : ''}이(가) "우리가 더 잘하는데 왜 덜 받냐"며 반발합니다. (사기 -12)${leaver ? ` ${leaver.name}은(는) 결국 이적을 요청했습니다.` : ''}`)
            return { ...s, status: st, inbox: [item, ...(s.inbox || [])] }
          })
          fallout.push(`기존 선수 ${angry.length}명이 반발합니다 (사기 -12)${leaver ? ` · ${leaver.name} 이적 요청` : ''}`)
        }
        if (shock.overpay >= 1.6) {
          setSave((s) => ({ ...s, fans: Math.max(0, (s.fans ?? 60) - 5), inbox: [news(s.round, 'owner', '📰 "돈을 길바닥에 뿌린다"', `언론이 ${p.name}에게 요구액의 ${Math.round(shock.overpay * 100)}%를 준 계약을 맹비난합니다. (민심 -5)`), ...(s.inbox || [])] }))
          fallout.push('과다 지출 비판 (민심 -5)')
        }
        if (shock.newBill > shock.income) fallout.push(`주급 총액 ${eur(shock.newBill)}이 시즌 수입 ${eur(shock.income)}을 넘어 매 경기 적자가 납니다`)
        return { ...d, fee, fallout }
      },
      /** 기자회견 답변 → { fx, posts } (효과는 바로 저장) */
      pressAnswer(q, opt, ctx) {
        const r = applyAnswer(save, q, opt, { ...ctx, team: myTeam })
        setSave(r.save)
        return r
      },
      /** 기자회견 마치기: 답한 내용을 편지함에 남기고 같은 경기 회견을 다시 열지 않는다 */
      pressClose(ctx, answered) {
        setSave((s) => closePress(s, ctx, answered))
      },
      /** 직접 입력한 말로 면담 → 반응 결과 (itemId: 편지함 면담 요청에 대한 답) */
      sayTo(playerId, text, itemId = null) {
        const player = myTeam?.players.find((p) => p.id === playerId)
        if (!player || !text.trim()) return null
        const r = customTalk(save, player, text.trim(), itemId)
        if (r.blocked) return { blocked: r.blocked }
        setSave(r.save)
        return r.result
      },
      /** 배틀식 면담 결과 반영 (itemId: 편지함 면담 요청) */
      /** 면담 요청을 지금은 받지 않기: 기록으로 남고 사기 −4 (나중에 선수 상세에서 따로 면담할 수 있다) */
      ignoreTalk(itemId) {
        setSave((s) => {
          const m = (s.inbox || []).find((x) => x.id === itemId)
          if (!m || m.resolved) return s
          const st = { ...(s.status || {}) }
          if (m.playerId) st[m.playerId] = { ...(st[m.playerId] || {}), morale: Math.max(0, (st[m.playerId]?.morale ?? 60) - 4) }
          return { ...s, status: st, inbox: s.inbox.map((x) => (x.id === itemId ? { ...x, resolved: 'ignored', read: true, ignoredAt: s.round, ignoredByChoice: true } : x)) }
        })
      },
      /** 약속 추가 (연봉 협상의 '활약 시 인상' 등) */
      addPromise(playerId, pr) {
        setSave((s) => ({ ...s, status: { ...s.status, [playerId]: { ...(s.status?.[playerId] || {}), promises: [...(s.status?.[playerId]?.promises || []).filter((x) => x.kind !== pr.kind), pr] } } }))
      },
      finishTalk(playerId, result, itemId = null) {
        const player = myTeam?.players.find((p) => p.id === playerId)
        if (!player) return
        setSave((s) => applyTalkResult(s, player, result, itemId).save)
      },
      /** 개별 면담 → 반응 문구를 돌려준다 */
      talkTo(playerId, kind) {
        const r = playerTalk(save, playerId, kind)
        setSave(r.save)
        return r.text
      },
      /** 리그·시즌 변경 — 진행 중인 시즌 기록은 초기화된다 */
      chooseSeason(league, season) {
        setSave({ ...EMPTY_SAVE, league, season })
      },
      resetSeason() {
        setSave((s) => ({ ...s, round: 0, results: [], status: {}, pstats: {}, inbox: [] }))
      },
      quitTeam() {
        setSave((s) => ({ ...EMPTY_SAVE, league: s.league, season: s.season }))
      },
      /** 내 경기 요약을 넣고 라운드 마무리 (다른 경기는 여기서 시뮬레이션) */
      finishRound(mine) {
        const done = (x) => ({ ...x, lastMatchKey: mine.key || x.lastMatchKey, liveMatch: null })
        if (nextFixture?.cup) {
          // 대항전 경기: 대회 결과 반영 + 내 선수 상태 (리그 라운드는 그대로)
          const md = cupMd
          setSave((s) => {
            if (mine.key && s.lastMatchKey === mine.key) return s // 이미 저장한 경기
            const r = playMatchday(s.cups[cupIdx], md, allTeams, engineStatus(s, Object.values(allTeams)), { home: nextFixture.home, away: nextFixture.away, summary: mine.summary }, seasonNo)
            const mineIdx = nextFixture.isHome ? 0 : 1
            const opp = mineIdx === 0 ? nextFixture.awayTeam : nextFixture.homeTeam
            const after = applyCupMatch({ ...s, cups: s.cups.map((c, i) => (i === cupIdx ? r.cup : c)) }, { myTeam, mineIdx, summary: mine.summary, label: `${cup.name} ${md.label}`, oppName: opp.name })
            const [gf, ga] = mineIdx === 0 ? mine.summary.score : [...mine.summary.score].reverse()
            // 대회 상금: 참가 수당·경기 수당·단계 진출·우승 (상금의 절반은 이사회가 이적 자금으로 돌려준다)
            const prizes = cupPrizes(s.cups[cupIdx], r.cup, md, myKey, Math.sign(gf - ga))
            if (prizes.length) {
              let fin = after.finance
              for (const [k, v] of prizes) fin = book(fin, v, `${compOf(cup).short} ${k}`)
              const sum = prizes.reduce((a, [, v]) => a + v, 0)
              if (fin.fm >= 5) fin = { ...fin, tb: Math.round(((fin.tb || 0) + sum * 0.5) * 10) / 10 }
              after.finance = fin
              after.inbox = [news(s.round, 'finance', `💶 ${cup.name} 상금 ${eur(Math.round(sum * 100) / 100)}`, prizes.map(([k, v]) => `${k} ${eur(v)}`).join(' · ') + '. 절반은 이사회가 이적 자금으로 돌려줬습니다.'), ...(after.inbox || [])].slice(0, 80)
            }
            const oppGap = strengthOf(opp) - strengthOf(myTeam)
            const money = settleMatch(after, { team: myTeam, leagueId: data.leagueId, home: nextFixture.isHome, result: Math.sign(gf - ga), totalRounds: data.schedule.length, cupStage: md.stage, cupPay: comp.pay, oppGap })
            const owned = afterMatchOwner({ ...after, ...money }, Math.sign(gf - ga), { home: nextFixture.isHome, cup: true, oppGap })
            // 대항전 홈경기 적자도 리그와 똑같이 파산 판정
            const b = checkBankruptcy(afterMatchPress(owned, { key: mine.key, team: myTeam, opp, gf, ga, oppGap, cup: true, label: `${cup.name} ${md.label}` }), data.leagueId, { cup: true })
            if (b.bankrupt) return { ...EMPTY_SAVE, league: s.league, season: s.season, sacked: { team: s.teamId, history: s.history, bankrupt: true, cash: b.save.finance.cash } }
            return done(b.save)
          })
          return
        }
        setSave((s) => {
          if (mine.key && s.lastMatchKey === mine.key) return s // 이미 저장한 경기 (두 번 눌러도 한 번만)
          const played = applyRound(s, { teamsById, schedule: data.schedule, myTeamId: s.teamId, mine, buyers: worldTeams })
          // 이적 시장이 열려 있으면 다른 구단들도 서로 선수를 사고판다
          const next = runMarket(played, { teams: effectiveTeams(data.teams, played), myTeamId: s.teamId, leagueId: data.leagueId, round: s.round, totalRounds: data.schedule.length, world: worldTeams })
          const mineIdx = mine.home === s.teamId ? 0 : 1
          const [gf, ga] = mineIdx === 0 ? mine.summary.score : [...mine.summary.score].reverse()
          const oppT = teamsById[mineIdx === 0 ? mine.away : mine.home]
          const oppGap = oppT ? strengthOf(oppT) - strengthOf(myTeam) : 0 // 상대가 강할수록 이겼을 때 민심이 더 오른다
          const money = settleMatch(next, { team: myTeam, leagueId: data.leagueId, home: mineIdx === 0, result: Math.sign(gf - ga), totalRounds: data.schedule.length, oppGap })
          const owned = afterMatchPress(afterMatchOwner({ ...next, ...money }, Math.sign(gf - ga), { home: mineIdx === 0, cup: false, oppGap }), { key: mine.key, team: myTeam, opp: oppT, gf, ga, oppGap })
          // 시즌 반환점: 이사회 중간 평가 (목표와 멀면 남은 이적 자금 삭감)
          const checked = boardMidCheck(owned, computeStandings(effectiveTeams(data.teams, owned), owned.results, penaltyOf(owned)), data.schedule.length)
          const b = checkBankruptcy(checked, data.leagueId)
          if (b.bankrupt) return { ...EMPTY_SAVE, league: s.league, season: s.season, sacked: { team: s.teamId, history: s.history, bankrupt: true, cash: b.save.finance.cash } }
          return done(b.save)
        })
      },
    }
  }, [data, error, save, cupTeams, world, fx, stadiums])

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>
}

export function useGame() {
  return useContext(GameContext)
}
