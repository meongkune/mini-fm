// AI 면담: Cloudflare Worker(중계 서버)를 거쳐 Gemini가 선수를 연기한다.
// 선수는 주제(출전 시간·재계약·이적·역할)에 맞는 구체적인 답을 원하고, 감독과의 관계(신뢰·지킨/어긴 약속)를 기억한다.
// 서버가 없거나 한도 초과·오류면 규칙 기반으로 자동 전환한다.
import { playerOvrOf } from '../engine/engine.js'
import { news } from './season.js'
import { personality, reactToSpeech } from './speech.js'
import { TOPICS, makePromise, memoryText, relOf } from './relations.js'
import { contractOf, wageFor } from './finance.js'
import { styleTags } from './attributes.js'

// 개발 모드에서만: localStorage 'talk-api'에 미리보기 버전 주소를 넣으면 그 서버로 시험한다 (배포 전 확인용)
const devApi = () => { try { return import.meta.env.DEV && localStorage.getItem('talk-api') } catch { return null } }
export const TALK_API = devApi() || 'https://mini-fm-talk.meongkune.workers.dev/talk'
export const MAX_TURNS = 6
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

/** 면담 시작 신뢰: 저장된 감독 신뢰 (없으면 52, 이적 요청 중이면 낮게) */
export const startTrust = (st = {}) => clamp(Math.round(relOf(st).trust - (st.wantsOut ? 10 : 0)), 0, 100)

/** 팀 내 위치 (같은 포지션 순위·전체 순위) */
export function rankOf(player, team) {
  const pos = [...team.players].filter((p) => p.pos === player.pos).sort((a, b) => playerOvrOf(b) - playerOvrOf(a)).findIndex((p) => p.id === player.id) + 1
  const all = [...team.players].sort((a, b) => playerOvrOf(b) - playerOvrOf(a)).findIndex((p) => p.id === player.id) + 1
  return { pos, all, star: all <= 6, text: `포지션 ${pos}순위 · 전체 ${all}위/${team.players.length}명` }
}

/** 선수 상황 설명 (AI에게 주는 배경) */
export function situationOf(player, team, st = {}, { contractYears = null, inLineup = false, round = null, apps = null } = {}) {
  const out = []
  // 사실만 준다 (AI가 경기 수·벤치 기간을 지어내지 않게): 시즌 진행·출전 기록·다음 경기 선발 여부
  if (round === 0) out.push('시즌 개막 전 — 아직 이번 시즌 공식 경기를 한 번도 치르지 않았다 (벤치·출전 기록 없음)')
  else if (round !== null) out.push(`시즌 ${round}경기 치름, 이 선수 출전 ${apps ?? 0}경기`)
  out.push(inLineup ? '다음 경기 선발 명단에 들어 있음' : '다음 경기 선발 명단에는 없음')
  if (st.benched > 0) out.push(`최근 ${st.benched}경기 연속 결장`)
  if (st.fr?.length) out.push(`최근 평점 ${st.form}`)
  if (st.inj > 0) out.push(`부상 중 (${st.injKind || '부상'}, ${st.inj}경기 결장)`)
  if (st.offpos >= 2) out.push('본 포지션이 아닌 자리에 계속 기용됨')
  if (st.wantsOut) out.push('이미 이적을 요청한 상태')
  if (st.sulk > 0) out.push('태업 중')
  if (contractYears !== null) out.push(`계약 ${contractYears}년 남음`)
  return out.join(', ')
}

/**
 * 선수가 알고 있을 '이번 시즌 상황' (AI에게 주는 사실 목록, 짧게) — 예전엔 출전 수·최근 평점 한 줄뿐이라
 * 선수가 팀 순위·자기 기록·경쟁자·연봉 수준을 몰라서 일반적인 말만 했다.
 * 모두 게임 안 사실만 넣는다 (AI가 숫자를 지어내지 않게, 워커 지시문에도 '여기 없는 사실은 말하지 마라').
 */
export function contextOf(player, team, { save = {}, standings = [], totalRounds = 38, leagueId = null } = {}) {
  const out = []
  const mine = save.teamId === team?.id
  const st = save.status?.[player.id] || {}
  // 팀 상황 (내 팀일 때만 — 다른 팀 선수와의 이적 협상에서는 그 팀 사정을 모른다)
  const row = standings.findIndex((s) => s.id === team?.id)
  if (mine && row >= 0 && save.round > 0) {
    const s = standings[row]
    const recent = (save.results || []).filter((r) => r.home === team.id || r.away === team.id).slice(-5)
      .map((r) => { const [a, b] = r.home === team.id ? r.score : [...r.score].reverse(); return a > b ? '승' : a < b ? '패' : '무' }).join('')
    out.push(`[팀] 리그 ${row + 1}위/${standings.length}팀 · 승점 ${s.pts} · ${save.round}/${totalRounds}라운드 · 최근 ${recent || '-'}${save.streak?.n >= 3 ? ` · ${save.streak.n}${save.streak.kind === 'w' ? '연승' : '연패'} 중` : ''}`)
  }
  if (mine && save.board?.label) out.push(`[이사회 목표] ${save.board.label}`)
  // 이번 시즌 내 기록
  const ps = save.pstats?.[player.id]
  if (ps?.apps) out.push(`[이번 시즌 기록] 출전 ${ps.apps}(선발 ${ps.starts}) · 골 ${ps.g} · 도움 ${ps.a} · 평균 평점 ${(ps.rsum / ps.apps).toFixed(2)}${ps.mom ? ` · MOM ${ps.mom}회` : ''}`)
  if (st.fr?.length) out.push(`[최근 평점] ${st.fr.join(', ')}`)
  // 같은 포지션 경쟁자 (나보다 능력 높은 선수 · 그 선수 출전)
  if (team?.players) {
    const ovr = playerOvrOf(player)
    const rivals = team.players.filter((p) => p.id !== player.id && p.pos === player.pos).sort((a, b) => playerOvrOf(b) - playerOvrOf(a)).slice(0, 3)
      .map((p) => `${p.name.split(' ').at(-1)}(능력 ${playerOvrOf(p) > ovr ? '나보다 위' : playerOvrOf(p) < ovr ? '나보다 아래' : '비슷'}, 선발 ${save.pstats?.[p.id]?.starts ?? 0}경기)`)
    if (rivals.length) out.push(`[같은 포지션] ${rivals.join(', ')}`)
  }
  // 연봉 수준 (내 팀)
  if (mine && leagueId) {
    const cw = contractOf(save, player, leagueId)
    const fair = wageFor(player, leagueId)
    const wages = team.players.map((p) => contractOf(save, p, leagueId).wage).sort((a, b) => b - a)
    const wr = wages.findIndex((w) => w <= cw.wage) + 1
    out.push(`[연봉] €${Math.round(cw.wage * 10) / 10}M/년 · 팀 내 연봉 ${wr}위 · 능력 대비 적정 수준의 ${Math.round((cw.wage / Math.max(0.1, fair)) * 100)}%`)
  }
  // 플레이 스타일 강점 (실제 기록 기반)
  const tags = styleTags(player).map((t) => t.tag)
  if (tags.length) out.push(`[내 강점] ${tags.join(', ')}`)
  // 이 선수 관련 최근 소식 (메시지함)
  const newsAbout = (save.inbox || []).filter((m) => m.playerId === player.id && m.type !== 'talk-log').slice(0, 3).map((m) => m.title)
  if (newsAbout.length) out.push(`[최근 소식] ${newsAbout.join(' / ')}`)
  // 감독이 경기 후 회견에서 팀 전체에 대해 한 말 (선수들도 기사를 읽는다)
  const team_ = mine ? (save.pressTeam || []).filter((x) => x.season === (save.seasonNo || 1)) : []
  if (team_.length) out.push(`[감독의 최근 회견 발언(팀 전체)] ${team_.map((x) => `${x.round + 1}R "${x.line}"(${x.label})`).join(' / ')}`)
  return out.join('\n')
}

/** 규칙 기반 반응: 선택지(intent)나 직접 입력한 말 → 결과. AI가 없을 때 쓴다 */
function ruleReply(player, st, { intent, message, topic, rank }) {
  const p = personality(player)
  const rel = relOf(st)
  const roll = (hash(`${player.id}-${message}-${rel.talks.length}`) % 100) / 100
  const distrust = rel.broken >= 1 && rel.trust < 45
  const pick = (outcome, trustDelta, reply, mood) => ({ outcome, trustDelta, reply, mood, end: outcome !== 'none' })
  if (intent?.startsWith('promise_')) {
    if (distrust) return pick('rejected', -4, '전에도 그렇게 말씀하셨죠. 이번엔 말이 아니라 행동으로 보여주세요.', '냉소')
    const accepted = { promise_start: '그 말 믿겠습니다. 기회가 오면 반드시 보여드릴게요.', promise_role: '알겠습니다. 제 자리에서 증명하겠습니다.', promise_contract: '감사합니다. 그럼 조건 이야기는 곧 하는 걸로 알겠습니다.', promise_transfer: '이해해 주셔서 감사합니다. 남은 기간 성실히 뛰겠습니다.' }
    return pick(intent, 8, accepted[intent], '기대')
  }
  if (intent === 'honest' || intent === 'rotation' || intent === 'team_first' || intent === 'perform') {
    if (rank.star && p.pride >= 50) return pick('rejected', -6, '저는 이 팀 주전급입니다. 그런 설명으로는 납득이 안 됩니다.', '불만')
    if (p.pro >= 55 || roll < 0.5) return pick(intent === 'rotation' || intent === 'team_first' ? 'accepted_role' : 'resolved', 4, '솔직하게 말씀해 주셔서 고맙습니다. 훈련에서 보여드리겠습니다.', '담담')
    return pick('rejected', -3, '말씀은 알겠는데… 솔직히 받아들이기 어렵네요.', '서운함')
  }
  if (intent === 'let_go') return p.loyalty >= 65 ? pick('loyal', 2, '떠날 생각은 없습니다. 여기서 이겨내겠습니다.', '결연') : pick('transfer_request', -6, '그럼 그렇게 하죠. 에이전트에게 연락하겠습니다.', '실망')
  if (intent === 'harsh' || intent === 'adapt' || intent === 'contract' || intent === 'fair' || intent === 'demand') {
    if (p.temper >= 70 && p.pride >= 60) return pick(roll < 0.5 ? 'transfer_request' : 'sulk', -14, '이런 대우를 받으려고 여기 있는 게 아닙니다.', '분노')
    return pick('rejected', -7, '…알겠습니다.', '불만')
  }
  if (intent === 'refuse') return p.loyalty >= 55 ? pick('accepted_role', 2, '…알겠습니다. 일단 남아서 뛰겠습니다.', '체념') : pick('rejected', -8, '제 커리어는 제가 정하고 싶습니다.', '불만')
  if (intent === 'convince') return p.loyalty >= 45 || roll < 0.4 ? pick('loyal', 6, '그 말씀, 믿어보겠습니다. 함께 우승해 봅시다.', '감동') : pick('rejected', -2, '좋은 말씀이지만 제 마음은 이미 정해졌습니다.', '단호')
  if (intent === 'praise') return pick('resolved', st.form >= 6.9 ? 4 : 1, '감사합니다. 계속 이렇게 하겠습니다.', '기쁨')
  if (intent === 'criticize') return st.form < 6.5 ? pick('resolved', 1, '맞는 말씀입니다. 더 노력하겠습니다.', '반성') : pick('rejected', -6, '제 경기력이 그렇게 나쁘진 않았다고 생각합니다.', '억울')
  if (intent === 'ask') return pick('resolved', 3, (st.morale ?? 60) < 45 ? '사실 요즘 많이 힘듭니다. 들어주셔서 고맙습니다.' : '괜찮습니다. 신경 써 주셔서 감사합니다.', '담담')
  // 직접 입력: 말투 분석
  const r = reactToSpeech(player, st, message)
  const outcome = r.wantsOut ? 'transfer_request' : r.leak ? 'press_leak' : r.sulk ? 'sulk' : 'none'
  return { reply: r.reply.replace(/^["“]|["”]$/g, ''), mood: r.dMorale > 3 ? '누그러짐' : r.dMorale < -3 ? '불만' : '담담', trustDelta: clamp(Math.round(r.dMorale * 0.8), -20, 8), outcome, end: outcome !== 'none' }
}

/**
 * 한 번 말하기 → { reply, mood, trustDelta, outcome, end, ai(bool) }
 * history: [{ role: 'manager'|'player', text }], intent: 고른 답변 종류(직접 입력이면 없음)
 */
/**
 * 연봉 협상 하한: 선수가 실제로 받아들이는 최저 연봉 (AI가 '수락'해도 이 밑이면 역제안으로 바꾼다 — 말로 후려치기 방지)
 *  원하는 연봉의 95% 기준 · '활약 시 인상' 약속 + 신뢰 50 이상이면 −7% · 충성심 높으면 −5% · 자존심 높으면 +5% (80~100%)
 */
export function dealFloor(player, deal, offer, trust) {
  const p = personality(player)
  let f = 0.95
  if (offer?.raise && trust >= 50) f -= 0.07
  if (p.loyalty >= 65) f -= 0.05
  if (p.pride >= 70) f += 0.05
  return Math.round(deal.ask * clamp(f, 0.8, 1) * 10) / 10
}
/**
 * 연봉 협상 중 채팅으로 쓴 조건을 계약 제안으로 읽는다 — 예전엔 채팅의 "12M에 4년"이 무시되고 제안 칸의 값만 계약으로 쳐서,
 * AI는 긍정적으로 답하는데 게임이 '하한 밑'이라며 거절하는 앞뒤 안 맞는 답이 나왔다.
 *  - 연봉: 처음 나온 금액(€12M · 12M · 12m · 12밀리언 · 1200만 유로). 뒤에 나오는 '나중에 24M' 같은 조건부 금액은 인상 약속으로 본다
 *  - 기간: "4년"  - 인상 약속: 올려·인상·두 배·다음 시즌·챔스 등 → 제안 칸의 '활약 시 인상 약속'과 같게 (지키지 않으면 신뢰 하락)
 * 읽을 게 없으면 null
 */
export function parseOffer(text, base = {}, maxYears = 5) {
  const t = String(text || '')
  const money = [...t.matchAll(/€?\s*(\d+(?:\.\d+)?)\s*(?:M|m|밀리언|백만)|(\d{3,5})\s*만\s*(?:유로|€)/g)]
    .map((m) => (m[1] ? Number(m[1]) : Number(m[2]) / 100))
    .filter((v) => v > 0 && v < 200)
  const yearM = t.match(/([1-9])\s*년\s*(?:계약|짜리|으로|에|\b|$)/)
  const raise = /(올려|인상|두\s*배|2배|다음\s*시즌|담\s*시즌|내년|챔스|챔피언스|파격|더\s*주겠|보장)/.test(t) && (money.length > 1 || /(올려|인상|두\s*배|2배)/.test(t))
  if (!money.length && !yearM && !raise) return null
  return {
    wage: money.length ? Math.round(money[0] * 10) / 10 : base.wage,
    years: yearM ? Math.min(maxYears, Number(yearM[1])) : base.years,
    raise: raise || !!base.raise,
  }
}

/** AI가 안 될 때 규칙으로 답하는 연봉 협상 */
function ruleDeal(player, deal, offer, trust) {
  if (!offer) return { reply: '조건을 말씀해 주시면 검토하겠습니다.', mood: '담담', trustDelta: 0, outcome: 'none', end: false }
  const floor = dealFloor(player, deal, offer, trust)
  const r = offer.wage / deal.ask
  if (offer.wage >= floor) return { reply: '좋습니다. 그 조건이면 사인하겠습니다.', mood: '기대', trustDelta: 3, outcome: 'sign', end: true }
  if (r < 0.6) return { reply: '이건 저를 무시하는 제안입니다. 더 이야기할 게 없네요.', mood: '분노', trustDelta: -8, outcome: 'refuse_deal', end: true }
  const counterWage = Math.round(((deal.ask + offer.wage) / 2) * 10) / 10
  return { reply: `그 금액은 어렵습니다. €${counterWage}M이면 생각해 보겠습니다.`, mood: '신중', trustDelta: r < 0.75 ? -3 : 0, outcome: 'counter', counterWage, counterYears: offer.years, end: false }
}

/**
 * 대화 서버 호출. 일시적인 실패(서버 위치 거절·혼잡·시간 초과·네트워크)는 한 번 더 시도한다.
 * 성공: 서버 답 / 실패: { failed: true, reason } — reason: quota(오늘 한도 소진)·region·busy·timeout·network…
 */
async function callTalk(payload, timeout = 28000) {
  let reason = 'network'
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(TALK_API, { method: 'POST', signal: AbortSignal.timeout(timeout), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const data = await res.json().catch(() => ({}))
      if (res.ok && !data.fallback && data.reply) return data
      reason = data.error || `HTTP ${res.status}`
      if (reason === 'quota' || res.status === 400 || res.status === 403) break // 한도 소진·잘못된 요청은 다시 해도 같다
    } catch (e) {
      reason = e?.name === 'TimeoutError' ? 'timeout' : 'network'
      if (reason === 'timeout') break // 이미 오래 기다렸다
    }
    await new Promise((ok) => setTimeout(ok, 700))
  }
  return { failed: true, reason }
}

/** 실패 이유 → 플레이어에게 보이는 말 (게임 안 표현) */
export function talkFailText(reason) {
  if (reason === 'quota') return '지금은 대화가 몰려 상대가 대답하기 어렵습니다. 잠시 후 다시 보내 보세요'
  if (reason === 'timeout') return '상대가 대답을 너무 오래 고민했습니다'
  return '연결이 불안정해 상대의 대답을 받지 못했습니다'
}

export async function sayToPlayer({ player, team, status, message, intent = null, history, trust, reason, situation, context = '', topic = 'general', wage = null, deal = null, offer = null, simple = false }) {
  const st = status || {}
  const T = TOPICS[topic] || TOPICS.general
  const rank = rankOf(player, team)
  const opening = message.startsWith('(면담이 시작')
  // simple: 서버 없이 간단한 답 (연결이 계속 안 될 때 플레이어가 고른다)
  try {
    if (simple) throw new Error('simple')
    const data = await callTalk({
        message,
        history,
        player: {
          name: player.name, age: player.age, pos: player.role || player.pos, ovr: playerOvrOf(player), club: team.name, rank: rank.text,
          wage: wage ? `€${wage}M/년` : null, personality: personality(player), morale: st.morale ?? 60, trust,
          situation, reason, topic: T.label, demand: T.demand, memory: memoryText({ ...st, trust }),
          context, // 이번 시즌 상황 (contextOf) — 예전 워커는 이 칸을 무시한다
          important: !!deal || ['contract', 'transfer', 'wage'].includes(topic), // 중요한 대화는 더 좋은 모델로
          // floor: 게임이 정한 이 선수의 최소 연봉 — 말로는 더 낮게 역제안하고 카드엔 최소 연봉이 뜨던 엇갈림을 막는다
          ...(deal ? { deal: { ...deal, offer, floor: dealFloor(player, deal, offer, trust) } } : {}),
        },
      })
    // 대화 중 실패: 엉뚱한 규칙 답 대신 '못 받음'을 알린다 (화면이 보낸 말을 돌려놓고 발언 횟수·신뢰를 건드리지 않는다)
    if (data.failed && !opening) return { failed: true, reason: data.reason }
    if (data.failed) throw new Error(data.reason)
    return { ...data, ai: true }
  } catch (e) {
    if (opening) {
      const reply = topic === 'transfer' ? '감독님, 저는 이 팀을 떠나고 싶습니다. 이적을 허락해 주세요.'
        : topic === 'minutes' ? '감독님, 왜 저를 계속 안 쓰시는지 듣고 싶습니다.'
          : topic === 'contract' ? '제 계약이 곧 끝나는데, 구단의 생각을 듣고 싶습니다.'
            : topic === 'role' ? '감독님, 저는 제 포지션에서 뛰고 싶습니다.'
              : (st.morale ?? 60) < 40 ? '솔직히 요즘 많이 힘듭니다.' : '부르셨어요, 감독님?'
      return { reply, mood: topic === 'general' ? '담담' : '불만', trustDelta: 0, outcome: 'none', end: false, ai: false }
    }
    if (deal) return { ...ruleDeal(player, deal, offer, trust), ai: false }
    return { ...ruleReply(player, st, { intent, message, topic, rank }), ai: false }
  }
}

export const OUTCOME_LABEL = {
  none: ['🤝', '면담 종료'],
  resolved: ['😌', '납득함'],
  promise_start: ['✍️', '출전 약속'],
  promise_role: ['✍️', '포지션 약속'],
  promise_contract: ['✍️', '재계약 약속'],
  promise_transfer: ['✍️', '이적 허용 약속'],
  accepted_role: ['🙂', '역할 수용'],
  rejected: ['😤', '납득 못 함'],
  transfer_request: ['✈️', '이적 요청'],
  sulk: ['😒', '태업'],
  press_leak: ['📰', '언론 폭로'],
  loyal: ['💙', '충성 맹세'],
  sign: ['✍️', '계약 합의'],
  counter: ['💬', '조건 차이로 보류'],
  refuse_deal: ['🚪', '협상 결렬'],
}
// 결과별 사기 변화 (신뢰 변화와 별개로)
const MORALE_BY = { sign: 6, counter: 0, refuse_deal: -6, none: 0, resolved: 5, promise_start: 8, promise_role: 6, promise_contract: 8, promise_transfer: 4, accepted_role: 3, rejected: -6, transfer_request: -10, sulk: -8, press_leak: -10, loyal: 10 }

/**
 * 면담 결과를 세이브에 반영: 신뢰(저장) · 사기 · 약속 등록 · 결론별 효과 · 면담 기록
 * itemId가 있으면 그 면담 요청 메일을 '답함'으로 표시
 */
export function applyTalkResult(save, player, { trustStart, trustEnd, outcome, lines, ai, topic = 'general', totalRounds = 38 }, itemId = null) {
  const cur = { morale: 60, cond: 100, ...(save.status?.[player.id] || {}) }
  const dMorale = clamp(MORALE_BY[outcome] ?? 0, -12, 12) + Math.round((trustEnd - trustStart) * 0.2)
  const s = { ...cur, trust: trustEnd, morale: clamp(cur.morale + dMorale, 0, 100), talkRound: save.round }
  if (topic === 'minutes' && outcome !== 'rejected') s.benched = 0
  const status = { ...save.status, [player.id]: s }
  const inbox = []
  const pr = makePromise(outcome, save.round, totalRounds)
  if (pr) s.promises = [...(s.promises || []).filter((x) => x.kind !== pr.kind), pr]
  if (outcome === 'resolved' || outcome === 'accepted_role') s.complained = true // 같은 불만으로 바로 다시 찾아오지 않음
  if (outcome === 'loyal') s.wantsOut = false
  if (outcome === 'promise_transfer') s.wantsOut = true
  if (outcome === 'sulk') { s.sulk = 3; inbox.push(news(save.round, 'sulk', `${player.name} 태업 조짐`, `면담 뒤 ${player.name} 선수가 훈련에 성의를 보이지 않습니다. 앞으로 3경기 동안 경기력이 떨어집니다.`, { playerId: player.id })) }
  if (outcome === 'transfer_request' && !cur.wantsOut) {
    s.wantsOut = true
    inbox.push(news(save.round, 'request', `${player.name} 이적 요청`, `면담 뒤 ${player.name} 선수가 공식적으로 이적을 요청했습니다.`, { playerId: player.id }))
  }
  if (outcome === 'press_leak') {
    for (const [id, st] of Object.entries(status)) if (st && id !== player.id && save.lineup?.includes(id)) status[id] = { ...st, morale: clamp((st.morale ?? 60) - 4, 0, 100) }
    inbox.push(news(save.round, 'press', `📰 언론 폭로: "${player.name}, 감독과 면담에서 충돌"`, `${player.name} 선수가 면담 내용을 언론에 흘렸습니다. 라커룸 분위기가 나빠졌습니다. (주전 선수 사기 하락)`, { playerId: player.id }))
  }
  const [icon, label] = OUTCOME_LABEL[outcome] || OUTCOME_LABEL.none
  const quote = lines.filter((l) => l.role === 'player').at(-1)?.text?.slice(0, 40) || ''
  if (s.press?.length) s.press = s.press.map((x) => ({ ...x, talked: true })) // 회견 발언은 이 면담으로 이야기한 셈 (다음 면담에선 '이미 면담함')
  s.talks = [...(s.talks || []), { round: save.round, topic: (TOPICS[topic] || TOPICS.general).label, outcome: label, quote }].slice(-6)
  const dealText = arguments[2]?.deal ? ` · 계약: 연봉 €${arguments[2].deal.wage}M × ${arguments[2].deal.years}년${arguments[2].deal.raise ? ' (활약 시 인상 약속)' : ''}` : ''
  const summary = `${icon} ${label} · 신뢰 ${trustStart}→${trustEnd} · 사기 ${dMorale >= 0 ? '+' : ''}${dMorale}${pr ? ` · 약속: ${pr.text}` : ''}${dealText}${ai ? '' : ' (규칙 기반 대화)'}`
  // 대화 기록은 말풍선으로 다시 볼 수 있게 구조 그대로 남긴다
  const talk = { player: player.name, topic: (TOPICS[topic] || TOPICS.general).label, outcome: label, icon, trustStart, trustEnd, dMorale, promise: pr?.text || null, ai, round: save.round, lines: lines.map(({ role, text, mood, delta }) => ({ role, text, mood: mood || null, delta: delta ?? null })) }
  let next = { ...save, status, inbox: [...inbox, ...(save.inbox || [])].slice(0, 80) }
  if (itemId) next = { ...next, inbox: next.inbox.map((x) => (x.id === itemId ? { ...x, resolved: 'custom', reply: summary, talk, read: true } : x)) }
  else next = { ...next, inbox: [news(save.round, 'talk-log', `${player.name} 면담 · ${talk.topic}`, summary, { playerId: player.id, read: true, talk }), ...next.inbox].slice(0, 80) }
  return { save: next, dMorale }
}

/** 연봉 협상 결과: 재계약하고, '활약 시 인상' 약속이 있으면 약속으로 기록 */
export function applyDeal({ player, deal, renew, addPromise, round }) {
  const r = renew(player, deal.years, deal.wage)
  if (r?.ok === false) return r
  if (deal.raise) {
    const target = Math.round(deal.wage * 1.25 * 10) / 10
    addPromise(player.id, { kind: 'raise', cond: 6.9, minApps: 10, target, made: round, text: `이번 시즌 활약(평균 평점 6.9·10경기 이상)하면 다음 시즌 €${target}M으로 인상` })
  }
  return { ok: true }
}

/**
 * 기자회견 직접 답변: 기자단이 내 문장의 뜻·세기·사실 여부를 읽고 기사 제목·재질문·반응을 쓴다.
 * 효과는 게임 규칙(press.js aiOption → applyAnswer)이 정한다. 실패하면 { failed } → 단어 규칙으로 해석.
 */
export async function sayToPress({ q, text, ctx, playerFacts = '', earlier = [] }) {
  return callTalk({
    mode: 'press', message: text, history: [],
    press: {
      kind: ctx.kind, headline: ctx.headline, team: ctx.team.name, opp: ctx.opp?.name || '', context: ctx.facts || '',
      reporter: `${q.reporter.name}(${q.reporter.outlet})`, question: q.text, why: q.why || '', player: playerFacts,
      options: q.options.map((o) => ({ key: o.key, label: o.label, line: o.line })),
      earlier: earlier.slice(-4),
    },
  }, 20000)
}

/** 이적 협상: 상대 구단 단장(AI)에게 말하기. 서버가 안 되면 게임 판단 문구를 그대로 쓴다 */
export async function sayToClub({ message, history, club, fallback = null }) {
  const data = await callTalk({ mode: 'club', message, history, club })
  if (!data.failed) return { ...data, ai: true }
  // 정식 제안을 함께 냈으면 게임이 정한 답(수락·역제안·거절)을 그대로 전한다. 말만 했으면 '못 받음'
  if (fallback) return { reply: fallback, mood: '신중', concession: 0, walk: false, ai: false }
  return { failed: true, reason: data.reason }
}
