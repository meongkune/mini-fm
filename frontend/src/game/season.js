// 시즌 진행 규칙 (순수 함수): 라운드 결과 반영, 선수 기록·컨디션·부상·징계·폼·사기, 메시지함
// 브라우저 저장(save)만 바꾸고 원본 시즌 데이터(JSON)는 건드리지 않는다.
import { playerOvrOf } from '../engine/engine.js'
import { quickMatch } from '../engine/match.js'
import { aiBidFor, windowState } from './trade.js'
import { personality, reactToSpeech } from './speech.js'
import { checkPromises } from './relations.js'
import { contractOf, wageFor } from './finance.js'
import { buildSlots, fitOf } from '../engine/formation.js'

export const RECOVERY = 6 // 라운드 사이 기본 회복량 (+ 부족분의 30% + 지구력 보정)
export const YELLOW_LIMIT = 5 // 경고 누적 출전 정지 기준

const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export const defaultStatus = () => ({ cond: 100, morale: 60, form: 6.6, fr: [], inj: 0, susp: 0, benched: 0 })

/**
 * 시즌 기세: 리그 연승·연패가 쌓이면 팀 전체 사기가 추가로 오르내린다 (경기력에는 사기를 거쳐 반영 — 사기 ±8%)
 *   3연승부터 이길 때마다 +1~+3 / 3연패부터 질 때마다 −2~−5. 무승부는 기세를 끊는다.
 *   성격이 멘탈 역할: 프로의식 65 이상은 연패에 덜 흔들리고(절반), 다혈질 70 이상은 더 흔들린다(1.5배)
 * @returns { streak: { kind: 'w'|'l'|null, n }, bonus: 선수 → 사기 보정, news }
 */
export function streakEffect(prev = {}, res) {
  const kind = res > 0 ? 'w' : res < 0 ? 'l' : null
  const n = kind && prev.kind === kind ? (prev.n || 0) + 1 : kind ? 1 : 0
  const streak = { kind, n }
  const base = n >= 3 ? (kind === 'w' ? Math.min(3, n - 2) : -Math.min(5, n)) : 0
  const bonus = (p) => {
    if (!base) return 0
    if (base > 0) return base
    const t = personality(p)
    return Math.round(base * (t.pro >= 65 ? 0.5 : 1) * (t.temper >= 70 ? 1.5 : 1))
  }
  const milestone = [3, 5, 8, 12].includes(n)
  const title = !milestone ? null : kind === 'w' ? `🔥 ${n}연승 — 팀 분위기 최고조` : `📉 ${n}연패 — 분위기 위기`
  const body = !milestone ? null : kind === 'w'
    ? `리그 ${n}연승입니다. 선수단 사기가 경기마다 조금씩 더 오릅니다. 들뜬 분위기에서 방심하지 않게 관리하세요.`
    : `리그 ${n}연패입니다. 경기마다 사기가 더 떨어지고 있습니다(프로의식이 높은 선수는 덜, 다혈질인 선수는 더). 팀 토크나 개별 면담으로 분위기를 바꾸거나, 이길 수 있는 경기에서 흐름을 끊어야 합니다.`
  return { streak, bonus, title, body }
}

/** 선수 상태 (없으면 기본값) */
export const statusOf = (save, id) => ({ ...defaultStatus(), ...(save.status?.[id] || {}) })

/** 엔진에 넘길 상태 맵 */
export function engineStatus(save, teams) {
  const out = {}
  for (const t of teams) for (const p of t.players) out[p.id] = statusOf(save, p.id)
  return out
}

let newsSeq = 0
export const news = (round, type, title, body, extra = {}) => ({ id: `${Date.now().toString(36)}-${newsSeq++}`, round, type, title, body, read: false, ...extra })

/**
 * 한 라운드 마무리: 내 경기 요약 + 나머지 경기 시뮬레이션 → 결과·기록·상태 갱신
 * @param mine { home, away, summary }
 */
export function applyRound(save, { teamsById, schedule, myTeamId, mine, buyers = [] }) {
  const round = save.round
  const fixtures = schedule[round] || []
  const teams = Object.values(teamsById)
  const status = engineStatus(save, teams)
  const played = []
  for (const f of fixtures) {
    if (mine && f.home === mine.home && f.away === mine.away) { played.push({ ...f, summary: mine.summary, mine: true }); continue }
    const seed = hash(`${save.seasonNo || 1}-${round}-${f.home}-${f.away}`) || 1
    played.push({ ...f, summary: quickMatch(teamsById[f.home], teamsById[f.away], status, seed) })
  }

  const st = { ...(save.status || {}) }
  const ps = { ...(save.pstats || {}) }
  const inbox = []
  const touch = (id) => (st[id] = { ...defaultStatus(), ...(st[id] || {}) })

  // 1) 이번 라운드 이전부터 이어지던 부상·징계는 한 경기씩 줄어든다
  for (const t of teams) for (const p of t.players) {
    const s = st[p.id]
    if (!s) continue
    if (s.inj > 0 || s.susp > 0 || s.sulk > 0) st[p.id] = { ...s, inj: Math.max(0, s.inj - 1), susp: Math.max(0, s.susp - 1), sulk: Math.max(0, (s.sulk || 0) - 1) }
  }

  const results = []
  for (const m of played) {
    const sum = m.summary
    const sides = [m.home, m.away]
    results.push({
      round, home: m.home, away: m.away, score: sum.score, mine: !!m.mine, mom: sum.mom,
      scorers: sum.scorers.map((x) => ({ player_id: x.playerId, name: x.name, team: sides[x.team], minute: x.minute, assist_id: x.assistId, assist_name: x.assistName })),
      ...(m.mine ? { stats: sum.stats } : {}),
    })
    // 2) 선수 시즌 기록
    for (const [id, r] of Object.entries(sum.players)) {
      const cur = ps[id] || { team: sides[r.team], apps: 0, starts: 0, min: 0, g: 0, a: 0, rsum: 0, cs: 0, yc: 0, rc: 0, mom: 0 }
      ps[id] = {
        ...cur, team: sides[r.team], apps: cur.apps + 1, starts: cur.starts + r.start, min: cur.min + r.min,
        g: cur.g + r.g, a: cur.a + r.a, rsum: Math.round((cur.rsum + r.r) * 10) / 10, cs: cur.cs + r.cs,
        yc: cur.yc + r.yc, rc: cur.rc + r.rc, mom: cur.mom + r.mom,
      }
      // 3) 상태: 폼, 컨디션(경기 끝난 체력), 징계
      const s = touch(id)
      s.fr = [...(s.fr || []), r.r].slice(-5)
      s.form = Math.round((s.fr.reduce((a, b) => a + b, 0) / s.fr.length) * 100) / 100
      s.cond = sum.energy[id] ?? s.cond
      if (r.rc) { s.susp = Math.max(s.susp, r.yc ? 1 : 3); s.suspWhy = r.yc ? '경고 누적 퇴장' : '퇴장' }
      else if (r.yc && ps[id].yc > 0 && ps[id].yc % YELLOW_LIMIT === 0) { s.susp = Math.max(s.susp, 1); s.suspWhy = `경고 ${YELLOW_LIMIT}회 누적` }
    }
    for (const inj of sum.injuries) {
      const s = touch(inj.id)
      s.inj = Math.max(s.inj, inj.games)
      s.injKind = inj.kind || '부상'
    }
  }

  // 4) 컨디션 회복 (경기를 뛴 선수도, 안 뛴 선수도)
  for (const t of teams) for (const p of t.players) {
    const s = st[p.id]
    if (s && s.cond < 100) st[p.id] = { ...s, cond: Math.min(100, Math.round(s.cond + RECOVERY + (100 - s.cond) * 0.3 + (p.sta - 70) / 10)) }
  }

  // 5) 내 팀: 사기, 출전 불만, 부상·징계 알림
  const my = teamsById[myTeamId]
  if (my && mine) {
    const myIdx = mine.home === myTeamId ? 0 : 1
    const [gf, ga] = myIdx === 0 ? mine.summary.score : [...mine.summary.score].reverse()
    const res = Math.sign(gf - ga)
    const mo = streakEffect(save.streak, res)
    if (mo.title) inbox.push(news(round, 'streak', mo.title, mo.body))
    // 불만을 낼 만한 선수: GK가 아니고, 같은 포지션 선발 중 가장 낮은 선수와 실력이 비슷하거나 나은 선수
    const starterMin = {}
    for (const p of my.players) if (mine.summary.players[p.id]?.start) starterMin[p.pos] = Math.min(starterMin[p.pos] ?? 99, playerOvrOf(p))
    const deserves = (p) => p.pos !== 'GK' && playerOvrOf(p) >= (starterMin[p.pos] ?? 99) - 1
    let complaints = 0
    // 지금 라인업에서 각 선수가 선 자리 (본 포지션이 아닌 자리에 계속 세우면 '역할' 면담 요청)
    const slotRoles = buildSlots(save.formation || '4-4-2').map((x) => x.role)
    const slotOf = Object.fromEntries((save.lineup || []).map((id, i) => [id, slotRoles[i]]).filter(([id]) => id))
    const talkReq = (p, topic, title, body) => {
      if (complaints >= 2) return
      complaints++
      inbox.push(news(round, 'talk', title, body, { playerId: p.id, topic }))
    }
    for (const p of my.players) {
      const s = touch(p.id)
      const r = mine.summary.players[p.id]
      let dm = (res > 0 ? 3 : res < 0 ? -3 : 0) + mo.bonus(p)
      if (r) {
        dm += clamp((r.r - 6.6) * 2.5, -3, 5) // 뛰는 선수는 평점이 나빠도 사기가 크게 꺾이지 않는다
        s.benched = 0
        s.complained = false
      } else if (s.inj <= 0 && s.susp <= 0) {
        s.benched = (s.benched || 0) + 1
        if (deserves(p) && s.benched >= 3) dm -= 4
        if (deserves(p) && s.benched >= 3 && !s.complained && !(s.promises || []).some((x) => x.kind === 'start')) {
          s.complained = true
          talkReq(p, 'minutes', `${p.name} 면담 요청 · 출전 시간`, `${p.name} 선수가 최근 ${s.benched}경기 연속 출전하지 못해 불만을 드러내며 면담을 요청했습니다.`)
        }
      }
      // 본 포지션이 아닌 자리에서 2경기 연속 선발 → 역할 불만
      const fit = r?.start && slotOf[p.id] ? fitOf(p, slotOf[p.id]) : 1
      s.offpos = fit < 0.82 ? (s.offpos || 0) + 1 : 0
      if (s.offpos >= 2 && !s.roleAsked) { s.roleAsked = true; talkReq(p, 'role', `${p.name} 면담 요청 · 포지션`, `${p.name} 선수가 본 포지션이 아닌 ${slotOf[p.id]} 자리에 계속 기용되는 것에 대해 이야기하고 싶어 합니다.`) }
      if (fit >= 0.9) s.roleAsked = false
      // 계약 마지막 해 + 주전급 → 재계약 요청 (시즌 중반 이후, 한 번)
      const c = save.contracts?.[p.id]
      if (c && c.until <= (save.seasonNo || 1) && round >= Math.floor(schedule.length / 3) && deserves(p) && !s.contractAsked) {
        s.contractAsked = true
        talkReq(p, 'contract', `${p.name} 면담 요청 · 재계약`, `계약이 이번 시즌으로 끝나는 ${p.name} 선수가 앞으로의 거취와 재계약에 대해 이야기하고 싶어 합니다.`)
      }
      // 예전 방식 약속(다음 경기 선발)은 새 약속 기록으로 옮긴다
      if (s.promise !== undefined && s.promise !== null) { s.promises = [...(s.promises || []), { kind: 'start', need: 1, got: 0, made: s.promise, until: s.promise, text: '다음 경기 선발' }]; delete s.promise }
      inbox.push(...checkPromises(p, s, { round, sum: r, fitOk: fit >= 0.9, renewed: false, sold: false }))
      s.morale = Math.round(clamp(s.morale + dm + (60 - s.morale) * 0.05, 0, 100))
      // 연봉 인상 요구: 활약이 좋거나 주전급인데 연봉이 적정 수준보다 한참 낮으면 (시즌에 한 번)
      const cw = contractOf(save, p, save.league)
      const fair = wageFor(p, save.league)
      const hot = (s.fr?.length || 0) >= 4 && (s.form ?? 6.6) >= 7.1
      const underpaid = cw.wage < fair * 0.75
      if ((hot || deserves(p)) && underpaid && s.wageAsked !== (save.seasonNo || 1) && round >= 4) {
        s.wageAsked = save.seasonNo || 1
        talkReq(p, 'wage', `${p.name} 면담 요청 · 연봉 인상`, `${p.name} 선수가 지금 활약에 비해 연봉(${Math.round(cw.wage * 10) / 10}M/년)이 너무 낮다며 연봉 인상을 요구합니다. (적정 수준 약 ${Math.round(fair * 10) / 10}M)`)
      }
      // 이적 요청은 사기가 바닥이면서 '이유'가 분명할 때만: 오래 못 뛰었거나, 감독을 못 믿거나, 연봉이 터무니없이 낮을 때
      const reason = deserves(p) && s.benched >= 5 ? '출전 시간' : (s.trust ?? 52) < 25 ? '감독에 대한 불신' : cw.wage < fair * 0.6 && (hot || deserves(p)) ? '연봉' : null
      if (s.morale < 25 && reason && !s.wantsOut && !(s.promises || []).length) {
        s.wantsOut = true
        inbox.push(news(round, 'talk', `${p.name} 이적 요청`, `${p.name} 선수가 ${reason} 문제로 팀을 떠나고 싶다며 공식적으로 이적을 요청했습니다. 면담으로 설득하거나, 보내줄 수 있습니다.`, { playerId: p.id, topic: 'transfer' }))
      }
    }
    // 판매 목록에 올린 선수·이적을 원하는 선수에게 다른 구단의 이적료 제안 (이적 시장이 열려 있을 때)
    if (windowState(round + 1, schedule.length).open) {
      for (const p of my.players) {
        const s = st[p.id]
        const listed = (save.forSale || []).includes(p.id)
        const nfs = save.notForSale?.[p.id] === (save.seasonNo || 1) // 판매 불가 선언 (이번 시즌)
        const rumored = !!save.rumors?.[p.id] // 감독이 기자회견에서 결별을 암시함 → 다른 구단이 문의
        if (!nfs && (listed || s?.wantsOut || rumored) && (round + hash(p.id)) % (listed ? 1 : 2) === 0) {
          inbox.push(...aiBidFor({ ...save, status: st }, teams, myTeamId, p.id, round, save.league, buyers))
        }
      }
    }
    for (const inj of mine.summary.injuries) {
      const p = my.players.find((x) => x.id === inj.id)
      if (p) inbox.push(news(round, 'injury', `${p.name} 부상 · ${inj.kind || '부상'}`, `${inj.minute}분에 다친 ${p.name} 선수는 ${inj.kind || '부상'}으로 약 ${inj.games}경기 결장할 예정입니다.`, { playerId: p.id }))
    }
    for (const p of my.players) {
      const r = mine.summary.players[p.id]
      if (st[p.id]?.susp > 0 && r && (r.rc || r.yc)) inbox.push(news(round, 'susp', `${p.name} 출전 정지`, `${r.rc ? '퇴장' : `경고 ${YELLOW_LIMIT}회 누적`}으로 다음 ${st[p.id].susp}경기에 나설 수 없습니다.`, { playerId: p.id }))
    }
    if (mine.summary.mom && my.players.some((p) => p.id === mine.summary.mom)) {
      const p = my.players.find((x) => x.id === mine.summary.mom)
      // MOM 보상: 사기 +6 · 시즌 MOM 횟수만큼 몸값 상승(1회당 +3%, 최대 +15%)
      const before = st[p.id]?.morale ?? 60
      st[p.id] = { ...(st[p.id] || {}), morale: Math.min(100, before + 6) }
      const moms = (ps[p.id]?.mom || 0)
      inbox.push(news(round, 'mom', `🏅 경기 최우수 선수: ${p.name}`, `${p.name} 선수가 평점 ${mine.summary.players[p.id].r}로 이 경기 MOM에 선정됐습니다. 사기 ${Math.round(before)} → ${Math.round(st[p.id].morale)} · 이번 시즌 MOM ${moms}회(몸값 +${Math.min(15, moms * 3)}%).`, { playerId: p.id }))
    }
  }

  // 지난 라운드에 온 면담 요청에 답하지 않고 경기를 치렀으면 '무시함'으로 기록 (사기 −4). 기록은 남아서 나중에 따로 면담할 수 있다
  // 다른 구단의 영입 제안은 3라운드가 지나거나 이적 시장이 닫히면 만료 (예전엔 겨울에 온 제안을 시즌 끝에도 수락할 수 있었다)
  const windowOpenNext = windowState(round + 1, schedule.length).open
  const prev = (save.inbox || []).map((m) => {
    if (m.offer && !m.resolved && (!windowOpenNext || round - m.round >= 3)) return { ...m, resolved: 'expired', read: true, reply: !windowOpenNext ? '이적 시장이 닫혀 제안이 만료됐습니다.' : '답을 기다리다 상대 구단이 제안을 거둬들였습니다.' }
    if (m.type !== 'talk' || m.resolved) return m
    if (m.playerId && st[m.playerId]) st[m.playerId] = { ...st[m.playerId], morale: Math.max(0, (st[m.playerId].morale ?? 60) - 4) }
    return { ...m, resolved: 'ignored', read: true, ignoredAt: round }
  })
  // 기자회견 결별 발언 뒤처리: 팔았거나 판매 목록에 올렸으면 '사실'이 돼 끝. 6라운드가 지나도 그대로면 '허언' 보도
  let rumors = save.rumors
  let media = save.media
  let board = save.board
  if (rumors && my) {
    rumors = { ...rumors }
    for (const [id, r] of Object.entries(rumors)) {
      const p = my.players.find((x) => x.id === id)
      if (!p || (save.forSale || []).includes(id) || st[id]?.wantsOut || r.season !== (save.seasonNo || 1)) { delete rumors[id]; continue }
      if (round - r.round < 6) continue
      delete rumors[id]
      media = clamp((media ?? 50) - 4, 0, 100)
      if (board) board = { ...board, confidence: clamp((board.confidence ?? 60) - 2, 0, 100) }
      st[id] = { ...(st[id] || {}), trust: clamp((st[id]?.trust ?? 52) + 3, 0, 100) }
      inbox.push(news(round, 'press', `📰 '${p.name} 결별' 발언, 결국 없던 일?`, `감독이 ${r.round + 1}라운드 기자회견에서 "${r.line}"라고 했지만, ${p.name} 선수는 6라운드가 지나도록 팔리지도 판매 목록에 오르지도 않았습니다. 언론은 "감독 말을 그대로 믿기 어렵다"고 보도했습니다 — 언론 관계 −4 · 이사회 신뢰 −2. 선수는 일단 안도했습니다(신뢰 +3).`, { playerId: id }))
    }
  }
  // 시즌 기세(리그 연승·연패) 기록 — 내 경기가 있는 라운드만
  let streak = save.streak
  if (my && mine) {
    const myIdx = mine.home === myTeamId ? 0 : 1
    const [gf, ga] = myIdx === 0 ? mine.summary.score : [...mine.summary.score].reverse()
    streak = streakEffect(save.streak, Math.sign(gf - ga)).streak
  }
  return {
    ...save,
    streak,
    ...(rumors !== save.rumors ? { rumors, media, board } : {}),
    round: round + 1,
    results: [...save.results, ...results],
    status: st,
    pstats: ps,
    inbox: [...inbox, ...prev].slice(0, 80),
  }
}

// 면담 선택지
export const TALK_ACTIONS = [
  ['promise', '다음 경기 선발을 약속한다', '사기가 크게 오르지만, 지키지 않으면 크게 실망합니다'],
  ['persuade', '경쟁에서 이겨내라고 설득한다', '선수 성격에 따라 결과가 갈립니다'],
  ['refuse', '지금은 기회를 줄 수 없다고 말한다', '사기가 떨어지고 이적을 요청할 수 있습니다'],
]

/** 면담 결과 */
export function resolveTalk(save, itemId, action) {
  const item = (save.inbox || []).find((x) => x.id === itemId)
  if (!item || item.resolved) return save
  const s = { ...defaultStatus(), ...(save.status?.[item.playerId] || {}) }
  let reply
  if (action === 'promise') {
    s.morale = Math.min(100, s.morale + 12)
    s.promise = save.round // 다음 라운드(=현재 save.round)에 선발
    reply = '"감사합니다, 감독님. 기대에 보답하겠습니다." (사기 상승 · 다음 경기 선발 약속)'
  } else if (action === 'persuade') {
    const ok = (hash(`${item.playerId}-${save.round}`) % 100) < 55
    s.morale = clamp(s.morale + (ok ? 6 : -6), 0, 100)
    reply = ok ? '"알겠습니다. 훈련에서 보여드리죠." (사기 소폭 상승)' : '"말뿐이네요." (사기 하락)'
  } else {
    s.morale = Math.max(0, s.morale - 10)
    reply = '"…그렇군요." (사기 하락)'
  }
  s.benched = 0
  return {
    ...save,
    status: { ...save.status, [item.playerId]: s },
    inbox: save.inbox.map((x) => (x.id === itemId ? { ...x, resolved: action, reply, read: true } : x)),
  }
}

/** 하프타임 지시: 상황(이기는 중/비김/지는 중)에 따라 후반 경기력 보정과 반응 */
export const TEAM_TALKS = [
  ['praise', '👏 칭찬한다', '잘하고 있다고 북돋운다'],
  ['calm', '🧘 침착하게', '흥분하지 말고 하던 대로'],
  ['demand', '📣 다그친다', '더 많이 뛰라고 요구한다'],
]
export function teamTalkEffect(kind, diff, avgMorale = 60) {
  const lead = diff > 0 ? 'lead' : diff < 0 ? 'trail' : 'draw'
  const table = {
    praise: { lead: [0.02, '선수들이 자신감에 차 있습니다.'], draw: [0.01, '분위기가 좋아졌습니다.'], trail: [-0.015, '지고 있는데 칭찬이라니, 선수들이 어리둥절해합니다.'] },
    calm: { lead: [0.015, '선수들이 차분하게 리드를 지키려 합니다.'], draw: [0.01, '선수들이 집중력을 되찾았습니다.'], trail: [0, '별다른 반응이 없습니다.'] },
    demand: { lead: [-0.015, '이기고 있는데 질책을 받자 선수들이 위축됐습니다.'], draw: [0.015, '선수들이 투지를 불태웁니다.'], trail: avgMorale < 40 ? [-0.01, '사기가 낮은 선수들이 오히려 주눅 들었습니다.'] : [0.025, '선수들이 이를 악물고 나갑니다!'] },
  }
  const [boost, text] = table[kind][lead]
  return { boost, text }
}

/** 사기 단계 */
export function moraleLabel(m = 60) {
  if (m >= 80) return ['😄', '매우 좋음', 'great']
  if (m >= 60) return ['🙂', '좋음', 'good']
  if (m >= 40) return ['😐', '보통', 'ok']
  if (m >= 25) return ['🙁', '나쁨', 'bad']
  return ['😠', '매우 나쁨', 'worst']
}

/** 개별 면담 (라운드당 한 번): 최근 폼에 맞는 말을 해야 효과가 있다 */
export const PLAYER_TALKS = [
  ['praise', '👏 칭찬', '최근 활약을 칭찬한다'],
  ['demand', '📣 분발 요구', '더 잘할 수 있다고 압박한다'],
  ['support', '🤝 격려', '부진해도 믿는다고 말한다'],
]
/**
 * 훈련장에서 건네는 짧은 한마디: 사기만 조금(±1~3) 움직인다. 라운드당 1번, 면담(대화)과는 따로 센다.
 * 신뢰·약속·이적 문제는 대화 면담(TalkRoom)에서만 다룬다 — 예전에는 이 버튼이 면담 기회를 같이 써서 대화 면담을 고를 이유가 없었다(#81)
 */
export function playerTalk(save, playerId, kind) {
  const s = { ...defaultStatus(), ...(save.status?.[playerId] || {}) }
  if (s.wordRound === save.round) return { save, text: '이번 라운드에는 이미 한마디 했습니다.' }
  const good = (s.form ?? 6.6) >= 6.9
  const bad = (s.form ?? 6.6) < 6.4
  const table = {
    praise: good ? [3, '"감사합니다! 계속 이렇게 하겠습니다."'] : bad ? [-2, '"…지금 저한테 칭찬이요?" (진정성이 없다고 느낌)'] : [1, '"힘이 나네요."'],
    demand: bad ? [3, '"알겠습니다. 다음 경기에서 증명하겠습니다."'] : good ? [-3, '"이 정도로 뛰는데 뭘 더 하라는 거죠?"'] : [0, '"…노력하겠습니다."'],
    support: bad ? [2, '"믿어 주셔서 감사합니다."'] : [1, '"네, 감독님."'],
  }
  const [dm, text] = table[kind]
  s.morale = clamp(s.morale + dm, 0, 100)
  s.wordRound = save.round
  return { save: { ...save, status: { ...save.status, [playerId]: s } }, text: `${text} (사기 ${dm >= 0 ? '+' : ''}${dm})` }
}

/** 출전할 수 없는 이유 (없으면 null) */
export function unavailable(st = {}) {
  if (st.inj > 0) return { kind: 'inj', icon: '🚑', label: '부상', why: st.injKind || '부상', games: st.inj, text: `${st.injKind || '부상'} · ${st.inj}경기 결장` }
  if (st.susp > 0) return { kind: 'susp', icon: '🟥', label: '출전 정지', why: st.suspWhy || '징계', games: st.susp, text: `${st.suspWhy || '징계'} · ${st.susp}경기 정지` }
  return null
}

/** 컵 대회 경기 결과를 내 팀 선수 상태에 반영 (리그 기록 pstats는 건드리지 않는다) */
export function applyCupMatch(save, { myTeam, mineIdx, summary, label, oppName }) {
  const st = { ...(save.status || {}) }
  const inbox = []
  const [gf, ga] = mineIdx === 0 ? summary.score : [...summary.score].reverse()
  const res = Math.sign(gf - ga)
  for (const p of myTeam.players) {
    const r = summary.players[p.id]
    if (!r) continue
    const s = { ...defaultStatus(), ...(st[p.id] || {}) }
    s.fr = [...(s.fr || []), r.r].slice(-5)
    s.form = Math.round((s.fr.reduce((a, b) => a + b, 0) / s.fr.length) * 100) / 100
    // 주중 대회 경기 뒤에는 회복 기간이 짧다: 리그 라운드 사이 회복의 절반만
    const after = summary.energy[p.id] ?? s.cond
    s.cond = Math.min(100, Math.round(after + RECOVERY * 0.5 + (100 - after) * 0.15 + (p.sta - 70) / 20))
    s.morale = Math.round(clamp(s.morale + (res > 0 ? 3 : res < 0 ? -3 : 0) + clamp((r.r - 6.6) * 3, -4, 4), 0, 100))
    s.benched = 0
    // 면담에서 한 선발 약속: 대항전 선발도 한 번으로 센다 (기한은 리그 라운드에서 판정)
    if ((s.promises || []).length) inbox.push(...checkPromises(p, s, { round: save.round, sum: r, fitOk: false, renewed: false, sold: false, noDeadline: true }))
    st[p.id] = s
  }
  for (const inj of summary.injuries) {
    const p = myTeam.players.find((x) => x.id === inj.id)
    if (!p) continue
    st[p.id] = { ...defaultStatus(), ...(st[p.id] || {}), inj: Math.max(st[p.id]?.inj || 0, inj.games), injKind: inj.kind || '부상' }
    inbox.push(news(save.round, 'injury', `${p.name} 부상 · ${inj.kind || '부상'}`, `${label} 경기 ${inj.minute}분에 다쳐 약 ${inj.games}경기 결장할 예정입니다.`, { playerId: p.id }))
  }
  inbox.push(news(save.round, 'cup', `${label} ${res > 0 ? '승리' : res < 0 ? '패배' : '무승부'} · ${gf}:${ga}`, `${oppName}와(과)의 대항전 경기 결과입니다.`))
  return { ...save, status: st, inbox: [...inbox, ...(save.inbox || [])].slice(0, 80) }
}

/**
 * 직접 입력한 말로 면담 (편지함 면담 요청 itemId가 있으면 그 요청에 대한 답으로 처리)
 * 결과: 사기 변화, 이적 요청, 언론 폭로(팀 전체 사기↓), 태업(3경기 경기력↓), 선발 약속
 */
export function customTalk(save, player, text, itemId = null) {
  const cur = { ...defaultStatus(), ...(save.status?.[player.id] || {}) }
  if (!itemId && cur.talkRound === save.round) return { save, result: null, blocked: '이번 라운드에는 이미 면담했습니다.' }
  const r = reactToSpeech(player, cur, text)
  const s = { ...cur, morale: clamp(cur.morale + r.dMorale, 0, 100), talkRound: save.round, benched: itemId ? 0 : cur.benched }
  if (r.promise) s.promise = save.round
  if (r.sulk) s.sulk = 3
  const inbox = []
  let status = { ...save.status, [player.id]: s }
  if (r.wantsOut && !cur.wantsOut) {
    s.wantsOut = true
    inbox.push(news(save.round, 'request', `${player.name} 이적 요청`, `면담 뒤 ${player.name} 선수가 공식적으로 이적을 요청했습니다. ("${text.slice(0, 40)}")`, { playerId: player.id }))
  }
  if (r.leak) {
    // 언론 폭로: 선수단 전체 사기 하락
    for (const [id, st] of Object.entries(status)) if (st && id !== player.id && save.lineup?.includes(id)) status[id] = { ...st, morale: clamp((st.morale ?? 60) - 4, 0, 100) }
    inbox.push(news(save.round, 'press', `📰 언론 폭로: "감독이 ${player.name}에게 막말"`, `${player.name} 선수가 면담 내용을 언론에 흘렸습니다. 라커룸 분위기가 나빠졌습니다. (주전 선수 사기 하락)`, { playerId: player.id }))
  }
  if (r.sulk) inbox.push(news(save.round, 'sulk', `${player.name} 태업 조짐`, `${player.name} 선수가 훈련에 성의를 보이지 않습니다. 앞으로 3경기 동안 경기력이 떨어집니다.`, { playerId: player.id }))
  let next = { ...save, status, inbox: [...inbox, ...(save.inbox || [])].slice(0, 80) }
  if (itemId) next = { ...next, inbox: next.inbox.map((x) => (x.id === itemId ? { ...x, resolved: 'custom', said: text, reply: `${r.reply} [${r.toneText}] 사기 ${r.dMorale >= 0 ? '+' : ''}${r.dMorale}${r.extra.length ? ' · ' + r.extra.join(' · ') : ''}`, read: true } : x)) }
  return { save: next, result: r }
}
