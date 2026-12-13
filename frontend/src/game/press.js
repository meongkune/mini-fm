// 기자회견과 SNS 반응: 감독의 말 한마디가 선수 사기·신뢰, 팬 민심, 이사회 신뢰, 언론 관계, 다음 경기 기세로 이어진다
//   경기 전 회견: 상대에 대한 발언 → 그 경기 기세(talk 보정)와 '공약' (경기 결과로 판정)
//   경기 후 회견: 결과·선수·팀 상황 질문 → 즉시 효과
//   답할 때마다 SNS(팬·기자·선수·상대 팬·해설가) 반응이 쌓인다 → save.social
import { analyzeSpeech, personality } from './speech.js'
import { news } from './season.js'
import { playerOvrOf } from '../engine/engine.js'
import { windowState } from './trade.js'

const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const pick = (arr, seed) => arr[hash(seed) % arr.length]
const last = (name = '') => name.split(' ').at(-1)
const tagOf = (t) => (t?.short || t?.name || '').replace(/[^0-9A-Za-z가-힣]/g, '')
// 조사: 한글로 끝나면 받침으로 고르고, 아니면 받침 없는 쪽
const jong = (w = '') => { const c = String(w).trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0 }
const eun = (w) => `${w}${jong(w) ? '은' : '는'}`
const reul = (w) => `${w}${jong(w) ? '을' : '를'}`
const ga = (w) => `${w}${jong(w) ? '이' : '가'}`
const wa = (w) => `${w}${jong(w) ? '과' : '와'}`

/** 가상의 매체 (실제 언론사 이름은 쓰지 않는다) */
export const OUTLETS = [
  { id: 'daily', name: '데일리 풋볼', color: '#ef4444' },
  { id: 'today', name: '스포츠 투데이', color: '#3b82f6' },
  { id: 'kick', name: '킥오프 매거진', color: '#22c55e' },
  { id: 'inside', name: '풋볼 인사이드', color: '#f59e0b' },
  { id: 'ground', name: '그라운드 뉴스', color: '#a855f7' },
  { id: 'weekly', name: '사커 위클리', color: '#14b8a6' },
]
const REPORTERS = ['김도윤', '이서연', '박준혁', '최하은', '정민재', '한지우', '오세린', '윤태호']

/** 언론 관계 단계 */
export function mediaLabel(v = 50) {
  if (v >= 70) return ['🤝', '우호적']
  if (v >= 40) return ['🙂', '무난']
  if (v >= 25) return ['😒', '날카로움']
  return ['🗞️', '적대적']
}

/** 효과를 사람이 읽는 칩으로 */
export function fxChips(fx = {}, names = {}) {
  const out = []
  const sign = (v) => (v > 0 ? `+${v}` : `${v}`)
  if (fx.team) out.push([`팀 사기 ${sign(fx.team)}`, fx.team > 0])
  const pl = Object.entries(fx.players || {}).filter(([, d]) => d)
  if (pl.length > 3) {
    // 여러 선수에게 걸친 효과는 묶어서
    const up = pl.filter(([, d]) => d > 0), down = pl.filter(([, d]) => d < 0)
    const avg = (a) => Math.round(a.reduce((x, [, d]) => x + d, 0) / a.length)
    if (down.length) out.push([`선수 ${down.length}명 사기 ${avg(down)}`, false])
    if (up.length) out.push([`선수 ${up.length}명 사기 +${avg(up)}`, true])
  } else for (const [id, d] of pl) out.push([`${last(names[id] || '선수')} 사기 ${sign(d)}`, d > 0])
  for (const [id, d] of Object.entries(fx.trust || {})) if (d) out.push([`${last(names[id] || '선수')} 신뢰 ${sign(d)}`, d > 0])
  if (fx.fans) out.push([`민심 ${sign(fx.fans)}`, fx.fans > 0])
  if (fx.board) out.push([`이사회 ${sign(fx.board)}`, fx.board > 0])
  if (fx.media) out.push([`언론 ${sign(fx.media)}`, fx.media > 0])
  if (fx.boost) out.push([`이번 경기 기세 ${fx.boost > 0 ? '↑' : '↓'}`, fx.boost > 0])
  if (fx.oppBoost) out.push(['상대도 자극받음', false])
  if (fx.fine) out.push([`벌금 €${Math.round(fx.fine * 1000)}K`, false])
  if (fx.pledge) out.push([`공약: "${fx.pledge.say || fx.pledge.text}"`, null])
  return out
}

// ───────────────────────── 질문 만들기 ─────────────────────────

const reporterOf = (seed, i) => {
  const o = OUTLETS[(hash(`${seed}-o${i}`) + i) % OUTLETS.length]
  return { name: REPORTERS[(hash(`${seed}-r${i}`) + i * 3) % REPORTERS.length], outlet: o.name, color: o.color }
}

/**
 * 경기 전 회견 질문
 * c: { key, team, opp, oppGap(상대 - 우리 전력), home, save, cup }
 */
export function preQuestions(c) {
  const { key, team, opp, oppGap = 0, save } = c
  const qs = []
  const strong = oppGap >= 2
  const weak = oppGap <= -2
  qs.push({
    id: 'opp', topic: '상대 팀',
    text: strong ? `${eun(opp.name)} 객관적으로 한 수 위라는 평가입니다. 승산이 있다고 보십니까?`
      : weak ? `${eun(opp.name)} 전력상 약체로 꼽힙니다. 방심할 위험은 없을까요?`
      : `${wa(opp.name)}는 전력이 비슷하다는 평가입니다. 어떤 경기를 예상하십니까?`,
    options: [
      { key: 'respect', tone: 'calm', label: '존중', line: `${eun(opp.name)} 좋은 팀입니다. 우리가 준비한 것을 보여주는 데 집중하겠습니다.`, fx: { media: 2, boost: strong ? 0.005 : 0 }, react: 'respect' },
      { key: 'confident', tone: 'bold', label: '자신감', line: '우리는 이기러 갑니다. 선수들을 믿습니다.', fx: { team: 2, boost: 0.012, pledge: { kind: 'win', text: '이기겠다', say: '이기러 간다', win: strong ? 7 : 3, lose: strong ? -2 : -6 } }, react: 'confident' },
      { key: 'taunt', tone: 'harsh', label: '도발', line: `솔직히 ${ga(opp.name)} 왜 그렇게 높게 평가받는지 모르겠네요.`, fx: { team: 3, media: -2, boost: 0.02, oppBoost: 0.015, pledge: { kind: 'win', text: '큰소리', say: '상대는 과대평가됐다', win: strong ? 12 : 6, lose: weak ? -12 : -8 } }, react: 'taunt' },
    ],
  })
  // 두 번째 질문: 출전 불만 선수 → 부상 스타 → 폼 좋은 선수 → 경기 계획
  const st = save.status || {}
  const ovr = (p) => playerOvrOf(p)
  const players = team.players
  const unhappy = players.filter((p) => (st[p.id]?.benched || 0) >= 3 || st[p.id]?.wantsOut).sort((a, b) => (st[a.id]?.morale ?? 60) - (st[b.id]?.morale ?? 60))[0]
  const hurt = players.filter((p) => (st[p.id]?.inj || 0) > 0).sort((a, b) => ovr(b) - ovr(a))[0]
  const hot = players.filter((p) => (st[p.id]?.form ?? 6.6) >= 7.2).sort((a, b) => (st[b.id]?.form ?? 0) - (st[a.id]?.form ?? 0))[0]
  if (unhappy) {
    qs.push({
      id: 'unhappy', topic: '선수단', playerId: unhappy.id,
      text: `${unhappy.name} 선수가 출전 시간에 불만이 있다는 이야기가 들립니다. 사실입니까?`,
      options: [
        { key: 'back', tone: 'soft', label: '감싸기', line: `${last(unhappy.name)} 선수는 우리 팀의 중요한 선수입니다. 곧 기회가 올 겁니다.`, fx: { players: { [unhappy.id]: 5 }, trust: { [unhappy.id]: 3 } }, react: 'protect_player' },
        { key: 'compete', tone: 'calm', label: '경쟁 강조', line: '누구든 훈련에서 증명하면 뜁니다. 예외는 없습니다.', fx: 'compete', react: 'one_game' },
        { key: 'dismiss', tone: 'harsh', label: '일축', line: '불만이 있으면 나한테 직접 말하면 됩니다. 언론에 흘릴 일이 아니죠.', fx: 'criticize', react: 'criticize_player' },
      ],
    })
  } else if (hurt) {
    qs.push({
      id: 'injury', topic: '부상', playerId: hurt.id,
      text: `${hurt.name} 선수의 부상 공백이 큽니다. 대안이 있습니까?`,
      options: [
        { key: 'depth', tone: 'calm', label: '선수층 믿음', line: '우리 선수층은 충분히 두껍습니다. 다른 선수들에게 기회입니다.', fx: { team: 2 }, react: 'one_game' },
        { key: 'miss', tone: 'soft', label: '공백 인정', line: `${last(hurt.name)} 선수가 없는 건 큰 타격이죠. 빨리 돌아오길 바랍니다.`, fx: { players: { [hurt.id]: 4 }, team: -1, fans: 1 }, react: 'praise_player' },
      ],
    })
  } else if (hot) {
    qs.push({
      id: 'form', topic: '선수 폼', playerId: hot.id,
      text: `${hot.name} 선수의 최근 폼이 대단합니다. 어떻게 보십니까?`,
      options: [
        { key: 'praise', tone: 'soft', label: '극찬', line: `${last(hot.name)} 선수는 지금 리그 최고 수준입니다. 이대로만 해 주면 됩니다.`, fx: 'praise', react: 'praise_player' },
        { key: 'calm', tone: 'calm', label: '절제', line: '좋은 흐름이지만 아직 보여줄 게 많은 선수입니다.', fx: 'demand', react: 'one_game' },
      ],
    })
  } else {
    qs.push({
      id: 'plan', topic: '경기 계획',
      text: '이번 경기, 어떤 축구를 보여주실 생각입니까?',
      options: [
        { key: 'attack', tone: 'bold', label: '공격 예고', line: '팬들이 즐거워할 공격 축구를 하겠습니다. 골을 많이 넣을 겁니다.', fx: { fans: 1, pledge: { kind: 'goals', text: '두 골 이상', say: '골 많이 넣겠다', win: 3, lose: -3 } }, react: 'confident' },
        { key: 'solid', tone: 'calm', label: '실리', line: '결과가 먼저입니다. 실점하지 않는 게 우선이에요.', fx: { board: 1 }, react: 'one_game' },
      ],
    })
  }
  // 세 번째 질문: 이적 시장이 열려 있으면 보강 계획 / 아니면 선발 피로
  const win = windowState(save.round || 0, c.totalRounds || 38)
  const xi = (save.lineup || []).filter(Boolean)
  const cond = xi.length ? Math.round(xi.reduce((a, id) => a + (st[id]?.cond ?? 100), 0) / xi.length) : 100
  if (win.open) {
    qs.push({
      id: 'window', topic: '이적 시장',
      text: `${win.label}이 열려 있습니다. 보강 계획이 있습니까?`,
      options: [
        { key: 'sign', tone: 'bold', label: '영입 예고', line: '보강이 필요한 자리가 있습니다. 구단과 함께 움직이고 있어요.', fx: { fans: 2, board: -1 }, react: 'sign' },
        { key: 'trust_squad', tone: 'soft', label: '지금 선수단 믿음', line: '지금 선수들로 충분합니다. 이 선수단을 믿어요.', fx: { team: 2, fans: -1 }, react: 'credit_players' },
        { key: 'budget', tone: 'calm', label: '구단 사정 존중', line: '구단의 재정 상황 안에서 할 수 있는 걸 하겠습니다.', fx: { board: 2 }, react: 'one_game' },
      ],
    })
  } else if (cond < 85) {
    qs.push({
      id: 'fatigue', topic: '체력', data: { cond },
      text: `선발 선수들의 체력이 떨어져 있습니다(평균 컨디션 ${cond}%). 걱정되지 않습니까?`,
      options: [
        { key: 'push', tone: 'bold', label: '정신력으로', line: '피로는 핑계입니다. 정신력으로 이겨낼 겁니다.', fx: { boost: 0.008, team: -1 }, react: 'confident' },
        { key: 'protect', tone: 'soft', label: '선수 보호', line: '선수들 몸이 먼저입니다. 무리하게 몰아붙이지 않겠습니다.', fx: { team: 2, boost: -0.004 }, react: 'credit_players' },
      ],
    })
  }
  return qs.map((q, i) => explain({ ...q, reporter: reporterOf(`${key}-pre`, i) }, c))
}

/**
 * 경기 후 회견 질문
 * c: { key, team, opp, res(1/0/-1), gf, ga, oppGap, summary, myIdx, save, standings, totalRounds }
 */
export function postQuestions(c) {
  const { key, team, opp, res, gf, ga, oppGap = 0, summary, myIdx, save, standings = [], totalRounds = 38 } = c
  const qs = []
  const score = `${gf}-${ga}`
  const media = save.media ?? 50
  const sharp = media < 30 // 언론과 사이가 나쁘면 질문이 날카롭다
  // 1. 결과
  if (res > 0) {
    qs.push({
      id: 'result', topic: '경기 결과',
      text: oppGap >= 2 ? `${reul(opp.name)} 상대로 ${score} 승리, 이변이라는 평가입니다. 소감은?` : `${score} 승리입니다. 오늘 경기 어떻게 보셨습니까?`,
      options: [
        { key: 'credit', tone: 'soft', label: '선수들 덕분', line: '모든 공은 선수들에게 돌리고 싶습니다. 정말 잘 싸워 줬어요.', fx: { team: 3, fans: 1 }, react: 'credit_players' },
        { key: 'plan', tone: 'bold', label: '계획대로', line: '준비한 그대로 됐습니다. 우리가 더 나은 팀이었어요.', fx: { board: 2, media: 1, fans: oppGap >= 2 ? 2 : 0 }, react: 'confident' },
        { key: 'more', tone: 'calm', label: '아직 부족', line: '이겼지만 만족하지 않습니다. 고칠 점이 많아요.', fx: 'pro_team', react: 'one_game' },
      ],
    })
  } else if (res < 0) {
    qs.push({
      id: 'result', topic: '경기 결과',
      text: sharp ? `${score} 패배입니다. 팬들은 감독님의 전술을 문제 삼고 있는데요?` : `${score} 패배입니다. 무엇이 부족했습니까?`,
      options: [
        { key: 'blame_self', tone: 'soft', label: '내 책임', line: '패배의 책임은 전적으로 저에게 있습니다. 선수들은 최선을 다했어요.', fx: { team: 3, fans: 1, board: -1 }, react: 'self_blame' },
        { key: 'blame_players', tone: 'harsh', label: '선수 질책', line: '오늘 선수들의 정신력은 받아들일 수 없는 수준이었습니다.', fx: 'blame_team', react: 'blame_players' },
        { key: 'blame_ref', tone: 'harsh', label: '판정 탓', line: '오늘 판정은 납득하기 어렵습니다. 다들 경기를 보셨잖아요.', fx: { fans: 2, media: -4, fine: 0.02 }, react: 'blame_ref' },
        { key: 'unlucky', tone: 'calm', label: '운이 없었다', line: '경기 내용은 나쁘지 않았습니다. 운이 따르지 않았을 뿐이에요.', fx: { fans: -1, media: -1 }, react: 'unlucky' },
      ],
    })
  } else {
    qs.push({
      id: 'result', topic: '경기 결과',
      text: `${score} 무승부입니다. 승점 1점, 만족하십니까?`,
      options: [
        { key: 'fair', tone: 'calm', label: '공정한 결과', line: '양 팀 모두 잘 싸웠습니다. 공정한 결과라고 봅니다.', fx: { media: 1 }, react: 'respect' },
        { key: 'two_lost', tone: 'bold', label: '승점 2점 놓쳤다', line: '이겼어야 하는 경기였습니다. 승점 2점을 잃은 거죠.', fx: 'pro_team', react: 'one_game' },
        { key: 'credit', tone: 'soft', label: '투지 칭찬', line: '끝까지 포기하지 않은 선수들이 자랑스럽습니다.', fx: { team: 2 }, react: 'credit_players' },
      ],
    })
  }
  // 2. 선수 질문: 퇴장 > (패·무) 최저 평점 > 멀티골·MOM
  const mine = Object.entries(summary?.players || {}).filter(([, s]) => s.team === myIdx)
  const byId = Object.fromEntries(team.players.map((p) => [p.id, p]))
  const red = mine.find(([, s]) => s.rc)
  const worst = mine.filter(([, s]) => s.min >= 45).sort((a, b) => a[1].r - b[1].r)[0]
  const star = mine.sort((a, b) => (b[1].g - a[1].g) || (b[1].r - a[1].r))[0]
  const ask = (id, kind) => {
    const p = byId[id]
    if (!p) return
    const nm = p.name
    if (kind === 'red' || kind === 'poor') {
      qs.push({
        id: kind, topic: kind === 'red' ? '퇴장' : '선수 평가', playerId: id,
        text: kind === 'red' ? `${nm} 선수의 퇴장이 경기 흐름을 바꿨습니다. 한마디 하시겠습니까?` : `${nm} 선수가 오늘 부진했다는 지적이 많습니다.`,
        options: [
          { key: 'protect', tone: 'soft', label: '감싸기', line: `${last(nm)} 선수는 누구보다 열심히 하는 선수입니다. 제가 감쌀 겁니다.`, fx: { players: { [id]: 5 }, trust: { [id]: 4 }, fans: -1 }, react: 'protect_player' },
          { key: 'criticize', tone: 'harsh', label: '공개 비판', line: kind === 'red' ? '변명의 여지가 없는 행동이었습니다. 팀을 위험에 빠뜨렸어요.' : '오늘 그 선수의 플레이는 기준에 못 미쳤습니다.', fx: 'criticize', react: 'criticize_player' },
          { key: 'private', tone: 'calm', label: '내부에서', line: '그 이야기는 선수와 따로 나누겠습니다.', fx: { trust: { [id]: 2 }, media: -1 }, react: 'no_comment' },
        ],
      })
    } else {
      const s = summary.players[id]
      qs.push({
        id: 'star', topic: '선수 평가', playerId: id,
        text: s.g >= 2 ? `${nm} 선수가 ${s.g}골을 넣었습니다. 어떤 선수라고 평가하십니까?` : `${nm} 선수가 오늘 최고의 활약을 했습니다.`,
        options: [
          { key: 'praise', tone: 'soft', label: '극찬', line: `${last(nm)} 선수는 월드클래스입니다. 이 팀에 있어 줘서 고마울 따름이에요.`, fx: 'praise', react: 'praise_player' },
          { key: 'team_win', tone: 'calm', label: '팀의 승리', line: '한 선수가 아니라 팀 전체가 만든 결과입니다.', fx: { players: { [id]: 1 }, team: 1 }, react: 'credit_players' },
          { key: 'more', tone: 'bold', label: '더 할 수 있다', line: `${last(nm)} 선수는 아직 보여줄 게 더 많습니다. 이걸로 만족하면 안 돼요.`, fx: 'demand', react: 'one_game' },
        ],
      })
    }
  }
  if (red) ask(red[0], 'red')
  else if (res <= 0 && worst && worst[1].r < 6.0) ask(worst[0], 'poor')
  else if (star && (star[1].g >= 2 || summary.mom === star[0])) ask(star[0], 'star')
  // 2-2. 경기에서 생긴 일: 부상 > 페널티 실점 판정 > 유스 활약 > 주전 미기용
  const st = save.status || {}
  const hurt = (summary?.injuries || []).filter((x) => x.team === myIdx && byId[x.id]).sort((a, b) => b.games - a.games)[0]
  const pen = (summary?.scorers || []).find((x) => x.team !== myIdx && x.how === 'pen')
  const young = mine.filter(([id, s]) => (byId[id]?.age ?? 99) <= 20 && s.min >= 30 && s.r >= 7).sort((a, b) => b[1].r - a[1].r)[0]
  const stars = [...team.players].sort((a, b) => playerOvrOf(b) - playerOvrOf(a)).slice(0, 3)
  const rested = stars.find((p) => !summary?.players?.[p.id] && !(st[p.id]?.inj > 0) && !(st[p.id]?.susp > 0))
  if (hurt) {
    const p = byId[hurt.id]
    qs.push({
      id: 'hurt', topic: '부상', playerId: p.id, data: { games: hurt.games, kind: hurt.kind },
      text: `${p.name} 선수가 다쳐서 나갔습니다. 상태는 어떻습니까?`,
      options: [
        { key: 'back_soon', tone: 'soft', label: '곧 돌아온다', line: `${last(p.name)} 선수는 강한 선수입니다. 빨리 돌아올 거예요.`, fx: { players: { [p.id]: 3 }, fans: 1 }, react: 'protect_player' },
        { key: 'next_man', tone: 'calm', label: '다른 선수에게 기회', line: '안타깝지만 다른 선수들에게는 기회입니다.', fx: 'compete', react: 'one_game' },
      ],
    })
  } else if (pen && res <= 0) {
    qs.push({
      id: 'penalty', topic: '판정',
      text: `${pen.minute}분 페널티 판정이 결과를 갈랐습니다. 어떻게 보셨습니까?`,
      options: [
        { key: 'accept', tone: 'calm', label: '판정 존중', line: '심판도 어려운 결정을 했을 겁니다. 받아들입니다.', fx: { media: 2, board: 1 }, react: 'respect' },
        { key: 'blame_ref', tone: 'harsh', label: '판정 비판', line: '그건 페널티가 아니었습니다. 다들 화면을 보셨잖아요.', fx: { fans: 2, media: -4, fine: 0.02 }, react: 'blame_ref' },
        { key: 'none', tone: 'calm', label: '노코멘트', line: '판정에 대해서는 말하지 않겠습니다.', fx: { media: -1 }, react: 'no_comment' },
      ],
    })
  } else if (young) {
    const p = byId[young[0]]
    qs.push({
      id: 'youth', topic: '어린 선수', playerId: p.id, data: { r: young[1].r },
      text: `${p.age}살 ${p.name} 선수가 인상적인 활약을 했습니다.`,
      options: [
        { key: 'hype', tone: 'bold', label: '대형 유망주', line: `${last(p.name)} 선수는 앞으로 이 팀의 얼굴이 될 겁니다.`, fx: { players: { [p.id]: 6 }, fans: 2 }, react: 'praise_player' },
        { key: 'patience', tone: 'calm', label: '천천히 키운다', line: '재능은 있지만 부담을 주고 싶지 않습니다. 천천히 키우겠습니다.', fx: { players: { [p.id]: 2 }, trust: { [p.id]: 4 } }, react: 'protect_player' },
      ],
    })
  } else if (rested && hash(`${key}-rest`) % 2 === 0) {
    qs.push({
      id: 'rested', topic: '선발 선택', playerId: rested.id,
      text: `${rested.name} 선수가 오늘 뛰지 않았습니다. 이유가 뭡니까?`,
      options: [
        { key: 'manage', tone: 'soft', label: '체력 관리', line: '시즌은 깁니다. 핵심 선수는 관리가 필요해요.', fx: { trust: { [rested.id]: 2 }, players: { [rested.id]: -1 } }, react: 'protect_player' },
        { key: 'tactic', tone: 'calm', label: '전술적 선택', line: '오늘 경기 계획에 다른 선수가 더 맞았을 뿐입니다.', fx: { players: { [rested.id]: -3 }, board: 1 }, react: 'one_game' },
        { key: 'compete', tone: 'bold', label: '경쟁', line: '이름값으로 뛰는 팀이 아닙니다. 누구든 경쟁해야 해요.', fx: 'compete', react: 'one_game' },
      ],
    })
  }
  // 3. 팀 상황: 이적 원하는 스타 > 성난 팬 > 이사회 압박 > 연승·연패 > 순위 경쟁
  const out = team.players.filter((p) => st[p.id]?.wantsOut).sort((a, b) => playerOvrOf(b) - playerOvrOf(a))[0]
  const fans = save.fans ?? 60
  const conf = save.board?.confidence ?? 60
  const streak = save.streak || {}
  const pos = standings.findIndex((x) => x.id === team.id) + 1
  const late = save.round >= Math.round(totalRounds * 0.3)
  if (out && hash(`${key}-out`) % 2 === 0) {
    qs.push({
      id: 'transfer', topic: '이적설', playerId: out.id,
      text: `${out.name} 선수가 팀을 떠나고 싶어 한다는 보도가 있습니다.`,
      options: [
        { key: 'not_for_sale', tone: 'bold', label: '안 판다', line: `${last(out.name)} 선수는 팔지 않습니다. 이 팀의 미래예요.`, fx: { fans: 3, trust: { [out.id]: -3 }, players: { [out.id]: -2 } }, react: 'not_for_sale' },
        { key: 'open', tone: 'calm', label: '제안은 듣겠다', line: '좋은 제안이 오면 구단이 판단할 문제입니다.', fx: { fans: -3, players: { [out.id]: 3 } }, react: 'open_sale' },
        { key: 'none', tone: 'calm', label: '노코멘트', line: '선수 거취에 대해서는 말하지 않겠습니다.', fx: { media: -1 }, react: 'no_comment' },
      ],
    })
  } else if (fans < 35) {
    qs.push({
      id: 'fans', topic: '팬 여론',
      text: '팬들 사이에서 감독 퇴진 요구까지 나오고 있습니다. 어떻게 받아들이십니까?',
      options: [
        { key: 'apology', tone: 'soft', label: '사과', line: '팬들의 분노를 이해합니다. 실망시켜 드려 죄송합니다.', fx: { fans: 4, media: 1 }, react: 'apology_fans' },
        { key: 'results', tone: 'bold', label: '결과로 증명', line: '말보다 결과로 보여드리겠습니다. 조금만 믿어 주세요.', fx: { fans: 2, pledge: { kind: 'win', text: '다음 경기 승리', say: '결과로 보여주겠다', win: 4, lose: -5 } }, react: 'confident' },
        { key: 'ignore', tone: 'harsh', label: '신경 안 쓴다', line: 'SNS 여론에 흔들리지 않습니다. 제 일을 할 뿐이에요.', fx: { fans: -6, board: -2, team: 1 }, react: 'defy_fans' },
      ],
    })
  } else if (conf < 35) {
    qs.push({
      id: 'board', topic: '거취',
      text: '이사회가 감독 교체를 검토 중이라는 소문이 있습니다.',
      options: [
        { key: 'trust', tone: 'calm', label: '이사회 믿음', line: '이사회와는 계속 소통하고 있습니다. 저는 제 일에 집중합니다.', fx: { board: 2 }, react: 'one_game' },
        { key: 'fight', tone: 'bold', label: '버티겠다', line: '저는 이 팀을 포기하지 않습니다. 반드시 반등시킵니다.', fx: { team: 2, fans: 2, board: -1 }, react: 'confident' },
      ],
    })
  } else if ((streak.n || 0) >= 3) {
    const w = streak.kind === 'w'
    qs.push({
      id: 'streak', topic: w ? '연승' : '연패',
      text: w ? `리그 ${streak.n}연승입니다. 이 기세의 비결은?` : `리그 ${streak.n}연패입니다. 반전할 방법이 있습니까?`,
      options: w ? [
        { key: 'humble', tone: 'calm', label: '겸손', line: '연승은 신경 쓰지 않습니다. 다음 경기만 봅니다.', fx: { media: 1, team: 1 }, react: 'one_game' },
        { key: 'title', tone: 'bold', label: '더 높이', line: '이 팀은 더 높은 곳을 볼 자격이 있습니다.', fx: { fans: 3, team: 2, board: 1 }, react: 'title_talk' },
      ] : [
        { key: 'unity', tone: 'soft', label: '단결', line: '이럴 때일수록 뭉쳐야 합니다. 선수들을 믿어요.', fx: { team: 3 }, react: 'credit_players' },
        { key: 'change', tone: 'harsh', label: '변화 예고', line: '변화가 필요합니다. 이름값으로 뛰는 시대는 끝났어요.', fx: 'pro_team', react: 'blame_players' },
      ],
    })
  } else if (late && pos > 0 && pos <= 3) {
    qs.push({
      id: 'title', topic: '순위 경쟁',
      text: `지금 ${pos}위입니다. 우승 경쟁을 말할 때가 됐습니까?`,
      options: [
        { key: 'title', tone: 'bold', label: '우승 도전', line: '숨길 이유가 없죠. 우리는 우승을 노립니다.', fx: { fans: 4, team: 2, board: 1 }, react: 'title_talk' },
        { key: 'humble', tone: 'calm', label: '한 경기씩', line: '아직 갈 길이 멉니다. 한 경기씩 치르겠습니다.', fx: { media: 1 }, react: 'one_game' },
      ],
    })
  } else if (late && pos > 0 && pos > standings.length - 3) {
    qs.push({
      id: 'drop', topic: '강등권',
      text: `${pos}위, 강등권입니다. 잔류할 수 있다고 보십니까?`,
      options: [
        { key: 'survive', tone: 'bold', label: '반드시 잔류', line: '우리는 이 리그에 남습니다. 의심하지 않습니다.', fx: { team: 2, fans: 2 }, react: 'confident' },
        { key: 'honest', tone: 'calm', label: '현실 인정', line: '어려운 상황인 건 맞습니다. 냉정하게 싸우겠습니다.', fx: { board: 1, fans: -1 }, react: 'one_game' },
      ],
    })
  }
  return qs.slice(0, 4).map((q, i) => explain({ ...q, reporter: reporterOf(`${key}-post`, i) }, c))
}

// ───────────────────────── 질문 설명 ─────────────────────────
// 플레이어가 바로 알 수 있게: 왜 이 질문이 나왔는지(게임 데이터), 어디서 확인·조정하는지, 답마다 무엇에 영향을 주는지

const IMPACT = { team: '팀 사기', players: '선수 사기', trust: '선수 신뢰', fans: '팬 민심', board: '이사회 신뢰', media: '언론 관계', boost: '이번 경기 기세', oppBoost: '상대 기세', fine: '벌금', pledge: '공약(결과로 판정)' }
const NAMED = { criticize: ['players', 'trust', 'fans'], praise: ['players', 'trust', 'fans'], demand: ['players'], compete: ['players', 'board'], pro_team: ['players', 'board'], blame_team: ['players', 'fans'] }
export function impactOf(fx) {
  const keys = typeof fx === 'string' ? NAMED[fx] || [] : Object.keys(fx || {}).filter((k) => IMPACT[k] && fx[k])
  return [...new Set(keys.map((k) => IMPACT[k]))]
}

function explain(q, c) {
  const { team, save, oppGap = 0, standings = [] } = c
  const st = save.status?.[q.playerId] || {}
  const p = q.playerId ? team.players.find((x) => x.id === q.playerId) : null
  const pos = standings.findIndex((x) => x.id === team.id) + 1
  const s = c.summary?.players?.[q.playerId]
  const gap = Math.abs(Math.round(oppGap * 10) / 10)
  const why = {
    opp: `상대 전력: ${oppGap >= 0.5 ? `우리보다 ${gap} 높음` : oppGap <= -0.5 ? `우리보다 ${gap} 낮음` : '비슷함'} (선발 11명 평균 능력치)`,
    unhappy: p && `${p.name}: 사기 ${Math.round(st.morale ?? 60)} · 벤치 ${st.benched || 0}경기${st.wantsOut ? ' · 이적 요청 중' : ''}`,
    injury: p && `${p.name}: ${st.injKind || '부상'} · ${st.inj}경기 결장`,
    form: p && `${p.name}: 최근 폼 ${(st.form ?? 6.6).toFixed(1)}`,
    window: '이적 시장이 열려 있음',
    fatigue: q.data?.cond != null && `선발 평균 컨디션 ${q.data.cond}%`,
    plan: '다음 경기 준비',
    result: `${c.gf}-${c.ga} ${c.res > 0 ? '승리' : c.res < 0 ? '패배' : '무승부'}`,
    red: p && `${p.name}: 퇴장`,
    poor: p && s && `${p.name}: 평점 ${s.r.toFixed(1)}`,
    star: p && s && `${p.name}: 평점 ${s.r.toFixed(1)}${s.g ? ` · ${s.g}골` : ''}`,
    hurt: p && q.data?.games != null && `${p.name}: ${q.data.kind || '부상'} · ${q.data.games}경기 결장 예상`,
    penalty: '페널티로 실점',
    youth: p && q.data?.r != null && `${p.age}살 · 평점 ${q.data.r.toFixed(1)}`,
    rested: p && `${p.name}: 팀 최고 선수 3명 중 한 명인데 오늘 안 뜀`,
    transfer: p && `${p.name}: 이적 요청 중 · 감독 신뢰 ${Math.round(st.trust ?? 52)}`,
    fans: `팬 민심 ${Math.round(save.fans ?? 60)}/100`,
    board: `이사회 신뢰 ${Math.round(save.board?.confidence ?? 60)}/100`,
    streak: `리그 ${save.streak?.n || 0}${save.streak?.kind === 'w' ? '연승' : '연패'}`,
    title: pos && `현재 ${pos}위`,
    drop: pos && `현재 ${pos}위 (강등권)`,
  }[q.id]
  const link = {
    unhappy: ['/squad', '스쿼드에서 보기'], injury: ['/squad', '스쿼드에서 보기'], form: ['/squad', '스쿼드에서 보기'], hurt: ['/squad', '부상 기간 보기'],
    rested: ['/tactics', '선발 바꾸기'], fatigue: ['/tactics', '선발 바꾸기'], window: ['/transfer', '이적 시장 가기'], transfer: ['/squad', '선수 보기'],
    fans: ['/club', '민심 보기'], board: ['/club', '이사회 목표 보기'], title: ['/league', '순위 보기'], drop: ['/league', '순위 보기'], streak: ['/league', '순위 보기'],
  }[q.id]
  return { ...q, why: why || '', link: link || null, options: q.options.map((o) => ({ ...o, impact: impactOf(o.fx) })) }
}

// ───────────────────────── 직접 답변 ─────────────────────────
// 감독이 직접 친 문장을 읽어 그 질문의 답변 중 가장 가까운 것으로 해석한다 (효과는 그 답변 것, 인용은 내 문장)
const PRESS_LEX = {
  ref: ['심판', '판정', 'var', '오심', '휘슬', '주심'],
  self: ['내 책임', '제 책임', '내 잘못', '제 잘못', '책임은 나', '책임은 저', '책임지'],
  title: ['우승', '트로피', '정상'],
  keep: ['안 판다', '안 팔', '팔지 않', '팔 생각 없', '남을 것', '남는다', '못 보내'],
  sell: ['제안이 오면', '팔 수도', '보낼 수', '협상', '이적료'],
  hush: ['노코멘트', '말하지 않', '말씀드릴 수 없', '따로 얘기', '따로 이야기', '내부에서', '안에서 해결'],
  luck: ['운이', '불운', '운 탓', '운도'],
  fair: ['공정', '비길 만', '무승부가 맞'],
  team: ['팀 전체', '모두가', '다 같이', '팀으로'],
  attack: ['공격', '골을 많이', '많이 넣'],
  solid: ['실점', '수비', '안정', '실리'],
  depth: ['선수층', '대체', '다른 선수'],
  apology: ['죄송', '사과', '미안'],
}
// 단어 묶음 → 그 단어가 가리키는 답변 키
const LEX_TO_KEY = { ref: ['blame_ref'], self: ['blame_self'], title: ['title'], keep: ['not_for_sale'], sell: ['open'], hush: ['none', 'private'], luck: ['unlucky'], fair: ['fair'], team: ['team_win', 'credit'], attack: ['attack'], solid: ['solid'], depth: ['depth'], apology: ['apology', 'blame_self'] }
const RUDE = ['시발', '씨발', '병신', '존나', '닥쳐', '꺼져', '쓰레기', '개새']

// 질문 대상 선수에 대해 한 말의 뜻 (미리 만든 선택지에 없는 말도 그 뜻대로 효과·반응을 낸다)
const NEG = /(안|못)\s?(떠|나가|나갈|팔|보내|보낼)|(떠나|나가|팔|보내)지\s?(않|말|못)|안 판|팔 생각 없|남을|남는다|잔류/
const INTENTS = [
  // 결별 암시: 곧 떠난다·판다·마지막이다
  ['exit', /떠날|떠난|떠나|나갈|나간다|내보낼|내보내|작별|이별|마지막 시즌|마지막 경기|팔 거|팔겠|팔 예정|팔아야|팔 생각|보낼 거|보낼 생각|이적할|이적한다|곧 이적|이적 시킬|이적시킬/, { label: '결별 암시', fx: 'exit', react: 'exit_hint', tone: 'harsh' }],
  // 잔류 확언
  ['stay', NEG, { label: '잔류 확언', fx: 'stay', react: 'not_for_sale', tone: 'bold', prefer: 'not_for_sale' }],
  // 공개 비판
  ['crit', /실망|못했|부족했|형편없|기준에 못|최악|한심|정신 ?차려|게을/, { label: '공개 비판', fx: 'criticize', react: 'criticize_player', tone: 'harsh', prefer: 'criticize' }],
  // 칭찬
  ['praise', /최고|훌륭|대단|월드클래스|잘했|잘 했|자랑스|고맙|믿음직|에이스|핵심/, { label: '칭찬', fx: 'praise', react: 'praise_player', tone: 'soft', prefer: 'praise' }],
]
function intentOf(q, t) {
  if (!q.playerId) return null
  for (const [k, re, o] of INTENTS) {
    if (k === 'exit' && NEG.test(t)) continue // '안 떠난다'·'팔지 않는다'는 잔류
    if (!re.test(t)) continue
    const pre = o.prefer && q.options.find((x) => x.key === o.prefer || (o.prefer === 'criticize' && x.fx === 'criticize') || (o.prefer === 'praise' && x.fx === 'praise'))
    return pre ? { ...pre } : { key: `say_${k}`, tone: o.tone, label: o.label, line: t, fx: o.fx, react: o.react }
  }
  return null
}

/**
 * 기자단이 알고 있는 사실 (직접 답변을 해석할 때 대화 서버에 준다 — 진위를 맞춰 보는 근거)
 * 팀 순위·승점·최근 결과·이사회 목표·민심·언론 관계. 게임 안 숫자만.
 */
export function pressFacts({ team, save, standings = [], totalRounds = 38 }) {
  const out = []
  const row = standings.findIndex((s) => s.id === team?.id)
  if (row >= 0 && save.round > 0) {
    const recent = (save.results || []).filter((r) => r.home === team.id || r.away === team.id).slice(-5)
      .map((r) => { const [a, b] = r.home === team.id ? r.score : [...r.score].reverse(); return a > b ? '승' : a < b ? '패' : '무' }).join('')
    out.push(`리그 ${row + 1}위/${standings.length}팀 · 승점 ${standings[row].pts} · ${save.round}/${totalRounds}라운드 · 최근 ${recent || '-'}`)
  } else out.push('시즌 개막 전')
  if (save.board?.label) out.push(`이사회 목표: ${save.board.label} (이사회 신뢰 ${Math.round(save.board.confidence ?? 60)}/100)`)
  out.push(`팬 민심 ${Math.round(save.fans ?? 60)}/100 · 언론 관계 ${Math.round(save.media ?? 50)}/100`)
  return out.join(' · ')
}

/** 질문 대상 선수에 대해 기자들이 아는 사실 */
export function pressPlayerFacts(q, team, save) {
  const p = q.playerId && team.players.find((x) => x.id === q.playerId)
  if (!p) return ''
  const st = save.status?.[p.id] || {}
  const all = [...team.players].sort((a, b) => playerOvrOf(b) - playerOvrOf(a)).findIndex((x) => x.id === p.id) + 1
  const ps = save.pstats?.[p.id]
  return [
    `${p.name} · ${p.pos} · ${p.age}살 · 팀 내 능력 ${all}위/${team.players.length}명`,
    ps?.apps ? `이번 시즌 ${ps.apps}경기 · 골 ${ps.g} · 도움 ${ps.a} · 평균 평점 ${(ps.rsum / ps.apps).toFixed(2)}` : '이번 시즌 출전 없음',
    (save.forSale || []).includes(p.id) ? '판매 목록에 올라 있음' : '판매 목록에 없음',
    st.wantsOut ? '본인이 이적을 요청한 상태' : '이적 요청 안 함',
    st.inj > 0 ? `부상 중(${st.inj}경기 결장)` : '',
  ].filter(Boolean).join(' · ')
}

// 대화 서버가 고른 유형(say_*) → 이 질문의 답변 (선택지에 같은 뜻이 있으면 그것, 없으면 INTENTS의 뜻으로)
const SAY = { say_exit: 'exit', say_stay: 'stay', say_crit: 'crit', say_praise: 'praise' }

/**
 * 대화 서버의 해석 → 답변 하나 (효과는 여전히 게임 규칙: 고른 답변의 효과 + 말투 덤)
 * ai: { pick, intensity, truth, reply(해석), headline, followUp, fans, pundit, playerLine }
 */
export function aiOption(q, text, ai, rule) {
  const t = String(text || '').trim()
  let opt = q.options.find((o) => o.key === ai.pick)
  const k = SAY[ai.pick]
  if (!opt && k && q.playerId) {
    const [, , o] = INTENTS.find(([x]) => x === k)
    const pre = o.prefer && q.options.find((x) => x.key === o.prefer || (o.prefer === 'criticize' && x.fx === 'criticize') || (o.prefer === 'praise' && x.fx === 'praise'))
    opt = pre ? { ...pre } : { key: `say_${k}`, tone: o.tone, label: o.label, fx: o.fx, react: o.react }
  }
  if (!opt) opt = { key: 'vague', tone: 'calm', label: '애매한 답변', fx: {}, react: 'vague' }
  const rude = rule?.rude || false
  // 덤 효과: 막말(단어로 판단) · 고성/도발(세기 3) · 사실과 다른 말(언론이 바로 짚는다)
  const extra = { ...(rude ? { media: -8, fans: -3, board: -2 } : {}) }
  if (!rude && ai.intensity >= 3) extra.media = (extra.media || 0) - 1
  if (ai.truth === 'false') extra.media = (extra.media || 0) - 2
  return {
    ...opt, line: t, custom: true, rude, extra, as: opt.label, why: ai.reply || '',
    truth: ai.truth, intensity: ai.intensity,
    ai: { headline: ai.headline || '', fans: ai.fans || [], pundit: ai.pundit || '', playerLine: ai.playerLine || '' },
  }
}

/** 기자의 재질문 (직접 답변에 이어서). 선택지는 가볍게 — 같은 효과를 두 번 받지 않게 */
export function followUpQuestion(q, text) {
  return {
    id: `${q.id}-re`, topic: '재질문', text, reporter: q.reporter, playerId: q.playerId || null, followUp: true,
    why: '방금 답에 대해 같은 기자가 다시 묻습니다', link: null, data: q.data,
    options: [
      { key: 'clarify', tone: 'calm', label: '해명', line: '제 말의 뜻은 그게 아니었습니다. 오해가 없었으면 합니다.', fx: { media: 1 }, react: 'respect', impact: ['언론 관계'] },
      { key: 'repeat', tone: 'bold', label: '같은 말 반복', line: '이미 말씀드린 그대로입니다. 더 보탤 말은 없습니다.', fx: {}, react: 'one_game', impact: [] },
      { key: 'refuse', tone: 'harsh', label: '답변 거부', line: '그 질문에는 더 답하지 않겠습니다. 다음 질문 받겠습니다.', fx: { media: -2 }, react: 'no_comment', impact: ['언론 관계'] },
    ],
  }
}

/** 직접 답변 → { opt(그 질문의 답변 하나 + 내 문장), why, rude } */
export function classifyAnswer(q, text) {
  const t = String(text || '').trim()
  const low = t.toLowerCase()
  const has = (k) => q.options.find((o) => o.key === k)
  let opt = null
  let why = ''
  // 0) 질문 대상 선수에 대한 말의 뜻 (결별 암시·잔류·비판·칭찬)
  const it = intentOf(q, t)
  if (it) { opt = it; why = '선수에 대해 한 말' }
  // 1) 주제 단어가 있으면 그 답변
  if (!opt) for (const [lex, words] of Object.entries(PRESS_LEX)) {
    if (!words.some((w) => low.includes(w))) continue
    const k = LEX_TO_KEY[lex].find(has)
    if (k) { opt = has(k); why = '말한 내용'; break }
  }
  // 2) 아니면 말투로: 비난·조롱·위협 → 도발·비판 / 칭찬·사과 → 온화 / 약속·자신감 → 강경 / 설득 → 차분
  const a = analyzeSpeech(t)
  const sc = a.score
  const tone = { harsh: (sc.hostile || 0) + (sc.mock || 0) + (sc.threat || 0) + (sc.leave || 0), soft: (sc.praise || 0) + (sc.sorry || 0), bold: (sc.promise || 0) + (/이긴다|이길|자신|반드시|무조건/.test(t) ? 2 : 0), calm: (sc.reason || 0) }
  const rude = RUDE.some((w) => low.includes(w))
  // 막말은 선수가 아니라 기자를 향한 것 — 선수 질책으로 읽지 않고 덤 벌점만
  if (!opt && rude) { opt = q.options.find((o) => o.tone === 'calm') || q.options.find((o) => o.tone === 'bold') || q.options[0]; why = '막말' }
  if (!opt) {
    const order = Object.entries(tone).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).map(([k]) => k)
    for (const k of order) { const o = q.options.find((x) => x.tone === k); if (o) { opt = o; why = '말투'; break } }
  }
  if (!opt) { opt = { key: 'vague', tone: 'calm', label: '애매한 답변', fx: {}, react: 'vague' }; why = '뜻이 분명하지 않아 효과 없음' }
  const loud = (t.match(/!/g) || []).length >= 3
  const extra = { ...(rude ? { media: -8, fans: -3, board: -2 } : {}), ...(loud && !rude ? { media: -1 } : {}) }
  return { opt: { ...opt, line: t, custom: true, rude, extra, as: opt.label }, why, rude }
}

// ───────────────────────── 답변 효과 ─────────────────────────

/** 이름만 정해 둔 효과(문자열)를 선수 성격에 맞춰 숫자로 */
export function resolveFx(fx, q, team, save = null) {
  if (typeof fx !== 'string') return fx || {}
  const id = q.playerId
  const p = team.players.find((x) => x.id === id)
  const t = p ? personality(p) : null
  if (fx === 'criticize') {
    // 공개 비판: 자존심이 강할수록 크게 다친다. 프로의식 높고 차분한 선수는 오히려 자극을 받는다
    const tough = t.pro >= 70 && t.temper < 40
    const d = tough ? 2 : -Math.min(12, Math.round(6 + t.pride * 0.07))
    return { players: { [id]: d }, trust: { [id]: tough ? -2 : -7 }, team: -1, fans: 1, leak: !tough && t.temper >= 65 }
  }
  if (fx === 'praise') {
    // 공개 칭찬: 자존심이 강한 선수일수록 크게 기뻐하지만, 다른 선수들이 살짝 서운해할 수 있다
    return { players: { [id]: Math.round(4 + t.pride * 0.04) }, trust: { [id]: 2 }, fans: 1, team: t.pride >= 70 ? -1 : 0 }
  }
  if (fx === 'demand') return { players: { [id]: t.pro >= 60 ? 3 : -2 } }
  if (fx === 'exit') {
    // 결별 암시: 선수는 크게 상처받고(사기·신뢰↓), 동료들도 흔들리고, 핵심 선수일수록 팬이 분노한다. 언론은 특종이라 반긴다
    const rank = [...team.players].sort((a, b) => playerOvrOf(b) - playerOvrOf(a)).findIndex((x) => x.id === id)
    const star = rank >= 0 && rank < 5
    return { players: { [id]: -Math.round(7 + (t?.pride || 50) * 0.05) }, trust: { [id]: -10 }, team: -2, fans: star ? -5 : -1, media: 3, rumor: id }
  }
  if (fx === 'exit_true') {
    // 이미 판매 목록에 있거나 선수가 떠나길 원하면: 공식 확인일 뿐이라 충격이 작다 (떠나고 싶은 선수는 오히려 반긴다)
    const wants = save?.status?.[id]?.wantsOut
    return { players: { [id]: wants ? 3 : -3 }, trust: { [id]: wants ? 2 : -2 }, team: -1, media: 2 }
  }
  if (fx === 'stay') return { players: { [id]: 3 }, trust: { [id]: 3 }, fans: 2 }
  if (fx === 'compete') {
    const d = {}
    for (const x of team.players) { const k = personality(x); if (k.pro >= 70) d[x.id] = 1 }
    if (id) { const k = personality(team.players.find((x) => x.id === id) || { id }); d[id] = k.pro >= 60 ? 2 : -3 }
    return { players: d, board: 1 }
  }
  if (fx === 'pro_team' || fx === 'blame_team') {
    // 팀 전체 질책: 프로의식 높은 선수는 받아들이고, 자존심·다혈질은 반발
    const d = {}
    const hard = fx === 'blame_team'
    for (const x of team.players) {
      const k = personality(x)
      d[x.id] = k.pro >= 65 ? (hard ? 0 : 1) : k.pride >= 70 || k.temper >= 70 ? (hard ? -6 : -2) : hard ? -3 : 0
    }
    return { players: d, fans: hard ? 2 : 0, board: hard ? 0 : 1 }
  }
  return {}
}

/**
 * 답변 적용 → { save, fx, posts }
 * ctx: { kind: 'pre'|'post', key, team, opp }
 */
export function applyAnswer(save, q, opt, ctx) {
  const { team, kind, key } = ctx
  // 결별 발언의 사실 여부: 판매 목록에 올렸거나 선수가 이적을 요청했으면 '사실 인정', 아니면 근거 없는 발언(허위)
  const exitTrue = opt.fx === 'exit' && q.playerId && ((save.forSale || []).includes(q.playerId) || save.status?.[q.playerId]?.wantsOut)
  if (exitTrue) opt = { ...opt, label: '판매 인정', react: 'exit_true', fx: 'exit_true' }
  const fx = { ...resolveFx(opt.fx, q, team, save) }
  // 직접 답변의 덤 효과 (막말·고성)
  for (const [k, v] of Object.entries(opt.extra || {})) fx[k] = (fx[k] || 0) + v
  const status = { ...(save.status || {}) }
  const touch = (id, patch) => { status[id] = { ...(status[id] || {}), ...patch(status[id] || {}) } }
  if (fx.team) for (const p of team.players) touch(p.id, (s) => ({ morale: clamp((s.morale ?? 60) + fx.team, 0, 100) }))
  for (const [id, d] of Object.entries(fx.players || {})) touch(id, (s) => ({ morale: clamp((s.morale ?? 60) + d, 0, 100) }))
  for (const [id, d] of Object.entries(fx.trust || {})) touch(id, (s) => ({ trust: clamp((s.trust ?? 52) + d, 0, 100) }))
  // 회견에서 한 말을 기억한다: 그 선수에 대한 말은 선수 상태에(면담에서 선수가 꺼낸다), 경기 결과에 대한 말은 팀 전체 기록에
  const said = { round: save.round, season: save.seasonNo || 1, kind, label: opt.label || '', line: String(opt.line || '').slice(0, 100), ...(opt.truth ? { truth: opt.truth } : {}) }
  if (q.playerId && !q.followUp) touch(q.playerId, (s) => ({ press: [...(s.press || []), said].slice(-3) }))
  else if (q.playerId && q.followUp) touch(q.playerId, (s) => ({ press: (s.press || []).map((x, i, a) => (i === a.length - 1 && x.round === save.round ? { ...x, more: said.line } : x)) }))
  let next = { ...save, status, fans: clamp(Math.round(((save.fans ?? 60) + (fx.fans || 0)) * 10) / 10, 0, 100), media: clamp((save.media ?? 50) + (fx.media || 0), 0, 100) }
  if (!q.playerId && q.id === 'result' && kind === 'post') next.pressTeam = [...(save.pressTeam || []).filter((x) => x.season === said.season), said].slice(-2)
  if (fx.board && next.board) next.board = { ...next.board, confidence: clamp((next.board.confidence ?? 60) + fx.board, 0, 100) }
  if (fx.fine && next.finance) {
    const f = next.finance
    next.finance = { ...f, cash: Math.round((f.cash - fx.fine) * 100) / 100 }
    next.inbox = [news(save.round, 'owner', '⚖️ 판정 비판으로 벌금', `기자회견에서 심판 판정을 비판해 리그 사무국이 벌금 €${Math.round(fx.fine * 1000)}K를 부과했습니다.`), ...(next.inbox || [])].slice(0, 80)
  }
  if (fx.rumor) {
    // 근거 없는 결별 발언: 이적설이 퍼지고 → 에이전트가 해명을 요구하고 → 다른 구단이 문의하고 → 몇 주 안에 실제로 안 팔면 '허언'으로 판정된다 (game/season.js applyRound)
    const rp = team.players.find((x) => x.id === fx.rumor)
    if (rp) {
      next.rumors = { ...(save.rumors || {}), [rp.id]: { round: save.round, season: save.seasonNo || 1, line: String(opt.line || '').slice(0, 80) } }
      next.inbox = [
        news(save.round, 'talk', `${rp.name} 에이전트 · 거취 해명 요구`, `${rp.name} 선수의 에이전트가 "기자회견 발언이 사실입니까? 선수는 처음 듣는 이야기라 큰 충격을 받았습니다"라며 구단의 계획을 분명히 해 달라고 면담을 요청했습니다. 답하지 않고 경기를 치르면 사기가 더 떨어집니다.`, { playerId: rp.id, topic: 'general' }),
        news(save.round, 'press', `📰 ${rp.name} 이적설 확산`, `감독이 기자회견에서 "${opt.line}"라고 말해 ${rp.name} 선수의 이적설이 퍼지고 있습니다. 판매 목록에 없는 선수라 언론은 '내부 갈등'을 의심합니다. 이적 시장이 열려 있으면 다른 구단의 문의가 들어올 수 있습니다. 6라운드 안에 팔거나 판매 목록에 올리지 않으면 '허언'으로 보도됩니다.`, { playerId: rp.id }),
        ...(next.inbox || []),
      ].slice(0, 80)
    }
  }
  if (kind === 'pre' && (fx.boost || fx.oppBoost || fx.pledge)) {
    const prev = save.pressPre?.key === key ? save.pressPre : { key, boost: 0, oppBoost: 0, pledges: [] }
    next.pressPre = { key, boost: Math.round((prev.boost + (fx.boost || 0)) * 1000) / 1000, oppBoost: Math.round((prev.oppBoost + (fx.oppBoost || 0)) * 1000) / 1000, pledges: [...prev.pledges, ...(fx.pledge ? [fx.pledge] : [])], opp: ctx.opp?.name }
  }
  // 경기 후 회견의 '다음 경기 승리' 공약은 다음 경기 결과로 판정
  if (kind === 'post' && fx.pledge) next.pressNext = { pledge: fx.pledge, made: save.round }
  // 첫 답을 하는 순간 '이 경기 회견은 함'으로 기록 (답하다 새로고침해서 같은 회견을 다시 열면 효과가 두 번 들어갔다)
  if (key) next.pressDone = { ...(save.pressDone || {}), [kind]: key }
  const posts = reactions(next, q, opt, ctx, fx)
  next.social = [...posts, ...(save.social || [])].slice(0, 80)
  return { save: next, fx, posts }
}

/** 회견을 마칠 때 기록 (같은 경기 회견을 두 번 하지 않게) */
export function closePress(save, ctx, answered) {
  const done = { ...(save.pressDone || {}), [ctx.kind]: ctx.key }
  const note = answered.length
    ? [news(save.round, 'press', `🎙️ ${ctx.kind === 'pre' ? '경기 전' : '경기 후'} 기자회견`, answered.map((a) => `Q. ${a.q}\nA. "${a.a}"`).join('\n\n'), { read: true })]
    : []
  return { ...save, pressDone: done, inbox: [...note, ...(save.inbox || [])].slice(0, 80) }
}

// ───────────────────────── SNS 반응 ─────────────────────────

const FAN_NAMES = ['원정석지기', '킥오프러버', '북쪽스탠드', '골망흔들어', '90분의기적', '시즌권12년차', '라커룸소식통', '전술노트', '측면돌파', '하프라인']
const HANDLES = ['ultra', 'standfan', 'away_day', 'tifo', 'matchday', 'boxtobox', 'nutmeg', 'curler', 'falsenine', 'gegenpress']
let postSeq = 0

function fanAuthor(seed, team, rival = false, n = 0) {
  const i = (hash(`${seed.replace(/-\d+$/, '')}-fan`) + n * 3) % FAN_NAMES.length // 같은 글타래에서 이름이 겹치지 않게
  const club = rival ? '' : tagOf(team).slice(0, 6)
  return { k: rival ? 'rival' : 'fan', name: rival ? `${FAN_NAMES[i]}` : `${club} ${FAN_NAMES[i]}`, handle: `@${HANDLES[(i + hash(seed)) % HANDLES.length]}_${(hash(seed) % 900) + 100}` }
}

/** 좋아요·리트윗 수: 팬 민심이 높을수록·화제가 클수록 많다 */
function reach(seed, kind, heat = 1) {
  const base = { press: 2400, pundit: 3800, player: 9000, club: 6000, fan: 260, rival: 420 }[kind] || 300
  const likes = Math.round(base * heat * (0.5 + (hash(`${seed}-l`) % 100) / 60))
  return { likes, rts: Math.round(likes * (0.08 + (hash(`${seed}-t`) % 20) / 100)), replies: Math.round(likes * (0.03 + (hash(`${seed}-c`) % 10) / 100)) }
}

export function makePost(seed, round, who, text, mood = 0, heat = 1, extra = {}) {
  return { id: `${round}-${hash(seed).toString(36)}-${(Date.now() % 1e6).toString(36)}${postSeq++}`, r: round, ...who, text, mood, ...reach(seed, who.k, heat), ...extra }
}

// 반응 문구: 기자 헤드라인 · 팬 반응(좋음/나쁨) · 해설가 · 상대 팬
const RX = {
  respect: { head: ['{mgr}, 차분한 기자회견'], good: ['품격 있는 인터뷰 👏', '말보다 경기력으로. 이런 태도 좋다'], bad: ['또 무난한 인터뷰… 재미없다', '좀 더 자신감을 보여줘요'], heat: 0.7 },
  confident: { head: ['{mgr}, 자신감 넘치는 발언', '{mgr}, 거침없는 기자회견'], good: ['이게 우리 감독이지 🔥', '말한 대로만 하자!! #{tag}', '자신감 미쳤다 ㅋㅋ 믿는다'], bad: ['큰소리는 이기고 치세요', '이러다 지면 어쩌려고…'], heat: 1.2 },
  taunt: { head: ['[단독] {mgr}, {opp} 도발 "왜 높게 평가받는지 모르겠다"', '{mgr} 발언에 {opp} 팬들 격분'], good: ['ㅋㅋㅋㅋ 감독님 사이다', '이 맛에 축구 본다 🍿 #{tag}'], bad: ['굳이 저런 말을…', '이러고 지면 평생 조롱각'], rival: ['너네 감독 입 조심해라 경기장에서 보자', '스크린샷 저장했다 ㅋ 경기 끝나고 보자', '말은 누구나 하지 ㅋㅋ'], heat: 2 },
  credit_players: { head: ['{mgr}, 선수들에게 힘 실어줘'], good: ['선수 감싸는 감독 최고 💙', '분위기 좋다 이 팀'], bad: ['겸손도 좋지만 전술 얘기도 좀', '오늘은 개인 활약도 컸는데'], lean: 0.25, player: ['감독님과 팀 동료들 모두 고맙습니다 🙏 #{tag}', '다 같이 만든 승리 💪'], heat: 0.9 },
  one_game: { head: ['{mgr}, 담담한 기자회견'], good: ['냉정해서 좋다', '들뜨지 않는 게 맞지'], bad: ['매번 같은 말…', '복붙 인터뷰 ㅋㅋ'], heat: 0.6 },
  self_blame: { head: ['{mgr} "패배는 내 책임"'], good: ['책임지는 모습 좋다', '선수 탓 안 하는 건 인정'], bad: ['책임진다면서 계속 지잖아요', '말로만 책임… 행동으로 보여줘'], heat: 1 },
  blame_players: { head: ['[속보] {mgr}, 선수단 공개 질책 "정신력 받아들일 수 없다"', '라커룸 균열? {mgr} 작심 발언'], good: ['맞는 말 했다. 오늘은 정신 나간 경기', '누군가는 말해야 했음'], bad: ['선수 탓하는 감독은 오래 못 간다', '라커룸 잃는 소리 들린다…'], pundit: ['공개 질책은 양날의 검입니다. 다음 경기 반응을 봐야죠.'], heat: 1.6 },
  blame_ref: { head: ['{mgr}, 판정 작심 비판… 징계 가능성', '"납득하기 어렵다" {mgr} 판정 불만'], good: ['감독님 말 맞음 오늘 심판 진짜…', '할 말은 했다 👍'], bad: ['또 심판 탓', '변명은 그만'], pundit: ['판정 비판은 리그 징계로 이어질 수 있습니다.'], heat: 1.4 },
  unlucky: { head: ['{mgr} "운이 따르지 않았을 뿐"'], good: ['내용은 나쁘지 않았음 인정'], bad: ['운 탓 ㅋㅋㅋ 진짜?', '운이 아니라 실력이죠'], heat: 0.9 },
  praise_player: { head: ['{mgr}, {player} 극찬 "월드클래스"', '"{player} 선수는 리그 최고" {mgr}의 찬사'], good: ['{player} 진짜 미쳤다 🐐', '{player} 재계약 해줘 제발'], bad: ['한 명만 띄우면 다른 선수들은?', '칭찬은 좋은데 너무 띄우면 몸값만 오름'], lean: 0.3, player: ['감독님 믿음에 보답하겠습니다 🔥', '이제 시작입니다. 계속 갑니다 #{tag}'], heat: 1.3 },
  criticize_player: { head: ['[단독] {mgr}, {player} 공개 비판', '{mgr}-{player} 불화설 수면 위로'], good: ['비판받을 만했다', '프로라면 받아들여야지'], bad: ['선수를 언론 앞에서 깎아내리다니', '{player} 이러다 떠난다…'], player: ['…'], playerAngry: ['할 말은 많지만 참겠습니다.', '언론으로 듣고 싶진 않았네요.'], heat: 1.5 },
  protect_player: { head: ['{mgr}, {player} 감싸기 "누구보다 열심히 하는 선수"'], good: ['이런 감독 밑에서 뛰고 싶다', '선수 보호하는 거 멋짐'], bad: ['감싸는 것도 정도껏…', '오늘은 감쌀 경기가 아니었는데'], lean: 0.1, player: ['믿어 주셔서 감사합니다. 경기장에서 갚겠습니다.'], heat: 0.9 },
  no_comment: { head: ['{mgr}, 질문에 침묵'], good: ['내부 일은 내부에서 👍'], bad: ['노코멘트는 대답이 아니죠'], heat: 0.6 },
  not_for_sale: { head: ['{mgr} "{player} 선수는 팔지 않는다"'], good: ['절대 팔지 마!!! 💙', '이게 맞다 #{tag}'], bad: ['본인이 떠나고 싶다는데…', '말은 쉽지 제안 오면 팔 거면서'], lean: 0.3, heat: 1.4 },
  open_sale: { head: ['{mgr}, {player} 이적 가능성 열어 둬'], good: ['돈 잘 받고 보내자'], bad: ['핵심 선수를 판다고?? 😡', '보드진 또 장사하네 #{tag}OUT'], heat: 1.5 },
  apology_fans: { head: ['{mgr}, 팬들에게 공개 사과'], good: ['사과는 받아들인다. 이제 결과로', '진심은 느껴짐'], bad: ['사과 말고 승리를 원한다'], heat: 1.1 },
  defy_fans: { head: ['{mgr} "SNS 여론에 흔들리지 않는다"… 팬심 역풍'], good: ['소신 있네'], bad: ['우리가 그냥 SNS 여론이냐? #{tag}OUT', '팬을 무시하는 감독은 필요 없다', '시즌권 환불 각'], heat: 1.8 },
  sign: { head: ['{mgr}, 영입 예고 "보강 필요한 자리 있다"'], good: ['드디어 영입!! 👀', '누구 데려올지 기대된다'], bad: ['말만 하지 말고 데려와요', '예산은 있긴 한가…'], heat: 1.3 },
  exit_hint: { head: ['[단독] {mgr}, {player} 결별 암시', '{player} 이적설 점화… {mgr} 발언 파장'], good: ['좋은 값 받고 보내면 나쁘지 않지', '대체자만 확실하면 OK'], bad: ['선수를 언론 앞에서 이렇게 다뤄도 되나?? 😡', '{player} 팔면 시즌권 환불한다', '보드진 또 장사하네 #{tag}OUT', '선수를 언론 앞에서 내보내다니…'], pundit: ['경기 직후 선수 거취를 공개적으로 언급하는 건 라커룸에 좋은 신호가 아닙니다.'], playerAngry: ['처음 듣는 이야기네요.', '…🤐', '기자회견으로 알게 되다니 씁쓸합니다.'], lean: -0.25, heat: 2 },
  exit_true: { head: ['{mgr}, {player} 판매 공식 인정', '{player} 이별 수순… {mgr} 직접 언급'], good: ['솔직해서 좋네', '이미 나온 얘기였지 뭐', '좋은 값만 받자'], bad: ['결국 파는구나…', '대체자부터 데려와라'], pundit: ['이미 판매 목록에 오른 선수라 놀랍지는 않습니다. 이제 관건은 이적료입니다.'], lean: 0.1, heat: 1 },
  vague: { head: ['{mgr}, 알쏭달쏭한 답변'], good: ['무슨 뜻인지는 모르겠지만 ㅋㅋ', '여유는 있어 보임'], lean: -0.2, bad: ['그래서 무슨 말이에요?', '질문이랑 답이 따로 노네'], heat: 0.6 },
  title_talk: { head: ['{mgr}, 우승 도전 공식 선언'], good: ['가자 우승!!! 🏆', '이 시즌 뭔가 된다 #{tag}'], bad: ['설레발은 필패…'], heat: 1.6 },
}

const GEN_GOOD = ['ㅇㅈ 이번엔 감독 말이 맞다', '👏👏👏', '이 감독 점점 좋아진다']
const GEN_BAD = ['흠… 이건 좀 아닌 듯 🙄', '인터뷰 듣다가 한숨 나옴', '말은 됐고 경기로 보여줘']
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '')

/** 회견 답변 → SNS 반응 여러 개 */
export function reactions(save, q, opt, ctx, fx = {}) {
  const rx = RX[opt.react] || RX.one_game
  const { team, opp, key } = ctx
  const round = save.round
  const p = q.playerId ? team.players.find((x) => x.id === q.playerId) : null
  const v = { mgr: `${team.short || team.name} 감독`, opp: opp?.name || '상대', oppEun: eun(opp?.name || '상대'), player: p ? last(p.name) : '', tag: tagOf(team) }
  const seed = `${key}-${q.id}-${opt.key}`
  const fans = save.fans ?? 60
  const posts = []
  const heat = rx.heat * (0.7 + fans / 120) * (opt.ai ? 0.8 + (opt.intensity || 0) * 0.25 : 1)
  if (opt.rude) posts.push(makePost(`${seed}-rude`, round, { k: 'press', name: '그라운드 뉴스', handle: '@ground_news', verified: true, color: '#a855f7' }, `[논란] ${v.mgr}, 기자회견서 막말… 리그 징계 검토`, -1, heat * 2.2, { quote: opt.line }))
  posts.push(makePost(`${seed}-h`, round, { k: 'press', name: q.reporter.outlet, handle: `@${OUTLETS.find((o) => o.name === q.reporter.outlet)?.id || 'press'}_news`, verified: true, color: q.reporter.color }, opt.custom && opt.react !== 'exit_hint' ? `${v.mgr} "${opt.line.length > 40 ? `${opt.line.slice(0, 38)}…` : opt.line}"` : fill(pick(rx.head, seed), v), 0, heat, opt.custom && opt.react !== 'exit_hint' && opt.line.length <= 40 ? {} : { quote: opt.line }))
  // 팬 반응 2~3개: 좋은 반응 비율은 답변 성향과 민심에 따라
  const goodShare = clamp(0.35 + (rx.lean || 0) + (fans - 50) / 120 + (fx.fans || 0) * 0.08 + (fx.team || 0) * 0.04, 0.1, 0.9) // lean: 그 답변에 팬들이 대체로 반기는지
  const n = 2 + (hash(`${seed}-n`) % 2)
  const used = []
  for (let i = 0; i < n; i++) {
    const good = (hash(`${seed}-g${i}`) % 100) / 100 < goodShare
    // 답변에 맞는 반응을 먼저 한 번씩, 다 쓰면 일반 반응 (같은 문구가 겹치지 않게)
    const own = good ? rx.good : rx.bad
    const gen = good ? GEN_GOOD : GEN_BAD
    const k = good ? 1 : 0
    used[k] = (used[k] ?? -1) + 1
    const start = hash(`${seed}-p${good}`) % Math.max(1, own.length)
    const line = used[k] < own.length ? own[(start + used[k]) % own.length] : gen[(used[k] - own.length + hash(seed)) % gen.length]
    posts.push(makePost(`${seed}-f${i}`, round, fanAuthor(`${seed}-${i}`, team, false, i), fill(line, v), good ? 1 : -1, 0.6 + (hash(`${seed}-x${i}`) % 10) / 8))
  }
  if (opt.ai) return aiPosts(posts, { rx, seed, round, team, opp, p, v, fx, opt })
  if (rx.rival && opp) posts.push(makePost(`${seed}-rv`, round, fanAuthor(`${seed}-rv`, opp, true), `${fill(pick(rx.rival, seed), v)} #${tagOf(opp)}`, -1, 1.2, { club: opp.name }))
  if (rx.pundit) posts.push(makePost(`${seed}-pd`, round, { k: 'pundit', name: '축구 해설가 정우진', handle: '@woojin_tactics', verified: true }, fill(pick(rx.pundit, seed), v), 0, 1))
  if (p && (rx.player || rx.playerAngry)) {
    const angry = fx.leak || (fx.players?.[p.id] ?? 0) <= -6
    const pool = angry && rx.playerAngry ? rx.playerAngry : rx.player
    if (pool && (angry || (fx.players?.[p.id] ?? 0) > 0)) posts.push(makePost(`${seed}-pl`, round, { k: 'player', name: p.name, handle: `@${(p.name.split(' ').at(-1) || 'player').toLowerCase().replace(/[^a-z]/g, '') || 'player'}${p.number || ''}`, verified: true, playerId: p.id }, fill(pick(pool, seed), v), angry ? -1 : 1, angry ? 2 : 1.2))
  }
  return posts
}

/** 직접 답변을 기자단이 해석했을 때: 기사 제목·팬 반응·해설·선수 반응을 그 문장에 맞게 쓴 것으로 바꾼다 */
function aiPosts(posts, { rx, seed, round, team, opp, p, v, fx, opt }) {
  const a = opt.ai
  const head = posts.findIndex((x) => x.k === 'press' && !String(x.text).startsWith('[논란]'))
  if (head >= 0 && a.headline) posts[head] = { ...posts[head], text: a.headline, quote: opt.line }
  if (a.fans.length) {
    posts = [...posts.filter((x) => x.k !== 'fan'), ...a.fans.map((f, i) => makePost(`${seed}-af${i}`, round, fanAuthor(`${seed}-a-${i}`, team, false, i), f.text, f.good ? 1 : -1, 0.6 + (hash(`${seed}-ax${i}`) % 10) / 8))]
  }
  if (rx.rival && opp && (opt.intensity || 0) >= 2) posts.push(makePost(`${seed}-rv`, round, fanAuthor(`${seed}-rv`, opp, true), `${fill(pick(rx.rival, seed), v)} #${tagOf(opp)}`, -1, 1.2, { club: opp.name }))
  if (a.pundit) posts.push(makePost(`${seed}-pd`, round, { k: 'pundit', name: '축구 해설가 정우진', handle: '@woojin_tactics', verified: true }, a.pundit, 0, 1))
  if (p && a.playerLine) {
    const d = fx.players?.[p.id] ?? 0
    posts.push(makePost(`${seed}-pl`, round, { k: 'player', name: p.name, handle: `@${(p.name.split(' ').at(-1) || 'player').toLowerCase().replace(/[^a-z]/g, '') || 'player'}${p.number || ''}`, verified: true, playerId: p.id }, a.playerLine, d < 0 ? -1 : d > 0 ? 1 : 0, d <= -6 ? 2 : 1.2))
  }
  return posts
}

/** 경기 결과 SNS (구단 공식 + 팬 + 상대 팬/해설가) */
export function matchPosts(save, { team, opp, gf, ga, oppGap = 0, cup = false, label = '', key = '' }) {
  const round = save.round
  const res = Math.sign(gf - ga)
  const fans = save.fans ?? 60
  const v = { tag: tagOf(team), opp: opp?.name || '상대' }
  const seed = `${key || round}-m-${gf}-${ga}`
  const posts = []
  posts.push(makePost(`${seed}-club`, round, { k: 'club', name: team.name, handle: `@${tagOf(team).toLowerCase() || 'club'}_official`, verified: true }, `${res > 0 ? '🟢 승리!' : res < 0 ? '🔴 경기 종료' : '⚪ 경기 종료'} ${team.short || team.name} ${gf}-${ga} ${opp?.short || opp?.name || ''}${label ? ` · ${label}` : ''} #${v.tag}`, res, 1.2, { card: { gf, ga, opp: opp?.name, cup } }))
  const upset = res > 0 && oppGap >= 2
  const shame = res < 0 && oppGap <= -2
  const lines = res > 0
    ? [upset ? `${reul(v.opp)} 잡았다고?!?! 미쳤다 🔥🔥` : '승점 3점 챙겼다 👍', '오늘 경기력 좋았다 #{tag}', '이 맛에 응원한다 💙', '다음 경기도 이렇게만!']
    : res < 0
      ? [shame ? `${v.opp}한테 진다고? 실화냐` : '아쉽다… 다음엔 이기자', '전술 변화가 필요하다', '오늘은 할 말이 없다 #{tag}', fans < 35 ? '감독 나가 #{tag}OUT' : '그래도 응원한다 💪']
      : ['승점 1점… 아쉽네', '나쁘지 않은 결과', '이길 수 있었는데 #{tag}']
  const n = 2 + (hash(`${seed}-n`) % 2)
  for (let i = 0; i < n; i++) {
    const t = lines[(hash(`${seed}-l`) + i) % lines.length]
    posts.push(makePost(`${seed}-f${i}`, round, fanAuthor(`${seed}-${i}`, team, false, i), fill(t, v), res || (fans >= 50 ? 1 : -1), 0.7 + (hash(`${seed}-h${i}`) % 10) / 10))
  }
  if (opp && res !== 0 && hash(`${seed}-rv`) % 3 !== 0) {
    const rv = res > 0 ? ['운 좋게 이긴 거지 ㅋ', '다음엔 안 진다', '심판 덕 봤네'] : ['ㅋㅋㅋ 고맙다 승점 잘 받아감', '이게 클래스 차이', `#${tagOf(team)} 원정 잘 다녀가세요 ㅋ`]
    posts.push(makePost(`${seed}-rv`, round, fanAuthor(`${seed}-rv`, opp, true), `${pick(rv, seed)} #${tagOf(opp)}`, -1, 1, { club: opp.name }))
  }
  if (upset || shame) posts.push(makePost(`${seed}-pd`, round, { k: 'pundit', name: '축구 해설가 정우진', handle: '@woojin_tactics', verified: true }, upset ? `오늘의 이변. ${team.name}의 준비가 돋보였습니다.` : `${team.name}에게는 뼈아픈 패배. 변화가 필요해 보입니다.`, upset ? 1 : -1, 1.4))
  return posts
}

/**
 * 경기가 끝난 뒤: 경기 전 회견 공약 판정 + 이전 회견의 '다음 경기' 공약 판정 + 결과 SNS
 * info: { key, team, opp, gf, ga, oppGap, cup, label }
 */
export function afterMatchPress(save, info) {
  const { key, gf, ga } = info
  const res = Math.sign(gf - ga)
  let fans = save.fans ?? 60
  const inbox = []
  const posts = matchPosts(save, info)
  const judge = (pl, why) => {
    const ok = pl.kind === 'goals' ? gf >= 2 : res > 0
    const d = ok ? pl.win : res === 0 && pl.kind === 'win' ? Math.round(pl.lose / 2) : pl.lose
    fans += d
    inbox.push(news(save.round, 'press', ok ? `🎙️ 공약 달성: "${pl.say || pl.text}"` : `🎙️ 공약 실패: "${pl.say || pl.text}"`, `${why}에서 한 말${ok ? '을 지켰습니다. 팬들이 환호합니다' : '이 돌아왔습니다. 팬들이 비꼽니다'}. (민심 ${d > 0 ? '+' : ''}${d})`))
    posts.push(makePost(`${key}-pl-${pl.text}`, save.round, fanAuthor(`${key}-pl`, info.team), ok ? `감독이 "${pl.say || pl.text}"더니 진짜 해냈다 🔥` : `"${pl.say || pl.text}" 하더니 이게 뭐냐… 캡처 돌아다니는 중`, ok ? 1 : -1, 1.6))
  }
  // 지난 경기 후 기자회견을 건너뛰었으면: 언론이 '회견 불참'을 쓴다 (언론 관계 −4, 민심 −1)
  let media = save.media ?? 50
  const owed = save.pressOwed
  if (owed && owed.key !== key && save.pressDone?.post !== owed.key) {
    media = clamp(media - 4, 0, 100)
    fans -= 1
    inbox.push(news(save.round, 'press', '📰 감독, 경기 후 기자회견 불참', `${owed.label || '지난 경기'} 뒤 감독이 기자회견에 나타나지 않았다는 기사가 났습니다. (언론 관계 −4, 민심 −1) 언론 관계는 스폰서 수입(최대 ±5%)과 회견 질문의 날카로움에 영향을 줍니다.`, { read: false }))
  }
  let pressPre = save.pressPre
  if (pressPre?.key === key) { for (const pl of pressPre.pledges || []) judge(pl, '경기 전 기자회견'); pressPre = null }
  let pressNext = save.pressNext
  if (pressNext) { judge(pressNext.pledge, '지난 기자회견'); pressNext = null }
  return {
    ...save,
    pressPre,
    pressNext,
    media,
    pressOwed: key ? { key, label: info.label || (info.opp?.name ? `${info.opp.name}전` : '') } : null,
    fans: clamp(Math.round(fans * 10) / 10, 0, 100),
    social: [...posts, ...(save.social || [])].slice(0, 80),
    inbox: [...inbox, ...(save.inbox || [])].slice(0, 80),
  }
}

/** 편지함 소식 → 기자 속보 (저장하지 않고 그때그때 만든다) */
const NEWS_KINDS = { trade: '이적', request: '이적 요청', owner: '구단', promise: '라커룸', contract: '계약', season: '시즌', streak: '기록', board: '이사회' }
export function postsFromInbox(inbox = [], team) {
  const out = []
  for (const m of inbox) {
    if (!NEWS_KINDS[m.type]) continue
    const o = OUTLETS[hash(m.id) % OUTLETS.length]
    const title = String(m.title || '').replace(/^[^\p{L}\p{N}"'(\[]+/u, '')
    out.push(makePost(`n-${m.id}`, m.round ?? 0, { k: 'press', name: o.name, handle: `@${o.id}_news`, verified: true, color: o.color }, `[${NEWS_KINDS[m.type]}] ${team?.name ? `${team.short || team.name} ` : ''}${title}`, 0, 1.1, { id: `n-${m.id}`, newsId: m.id }))
  }
  return out
}

/** 지금 뜨는 해시태그 */
export function trending(save, team) {
  const tag = tagOf(team)
  const fans = save.fans ?? 60
  const s = save.streak || {}
  const out = []
  if (fans < 30) out.push([`#${tag}OUT`, '분노'])
  if (s.kind === 'w' && s.n >= 3) out.push([`#${tag}${s.n}연승`, '열광'])
  if (s.kind === 'l' && s.n >= 3) out.push([`#${tag}위기`, '걱정'])
  if (fans >= 80) out.push([`#우리가${tag}다`, '열광'])
  const counts = {}
  for (const p of (save.social || []).slice(0, 40)) for (const m of String(p.text).match(/#[0-9A-Za-z가-힣]+/g) || []) counts[m] = (counts[m] || 0) + p.likes
  for (const [t] of Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4)) if (!out.some((x) => x[0] === t)) out.push([t, '화제'])
  return out.slice(0, 5)
}

/** 숫자 줄여 쓰기 (1.2천, 3.4만) */
export function compact(n = 0) {
  if (n >= 10000) return `${Math.round(n / 1000) / 10}만`
  if (n >= 1000) return `${Math.round(n / 100) / 10}천`
  return String(n)
}
