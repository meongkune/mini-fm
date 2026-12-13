import MoneyInput, { bothText } from '../components/MoneyInput.jsx'
import RichText from '../components/RichText.jsx'
import MailFacts from '../components/MailFacts.jsx'
import Avatar from '../components/Avatar.jsx'
import PlayerSheet from '../components/PlayerSheet.jsx'
import Rating from '../components/Rating.jsx'
import { abilityStars, starText } from '../components/Stars.jsx'
import { moraleLabel } from '../game/season.js'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useGame } from '../store.jsx'
import { TALK_ACTIONS } from '../game/season.js'
import NeedTeam from './NeedTeam.jsx'
import TalkRoom from '../components/TalkRoom.jsx'
import { applyDeal, situationOf } from '../game/aiTalk.js'
import TalkLog, { talkOf } from '../components/TalkLog.jsx'

const NL = String.fromCharCode(10)
export const ICON = { 'talk-log': '🗣️', offer: '💰', contract: '📝', finance: '💼', owner: '🏢', press: '📰', talk: '💬', promise: '💔', request: '✈️', sulk: '😤', injury: '🚑', susp: '🟥', mom: '🏅', board: '🏛️', trade: '🔄', season: '🏁', youth: '🌱', cup: '🏆', streak: '📈', stadium: '🏗️' }
// 메시지 분류: 색·필터
export const CAT = {
  squad: ['선수단', ['injury', 'susp', 'mom', 'sulk', 'request', 'talk', 'talk-log', 'promise', 'youth', 'contract']],
  transfer: ['이적', ['offer', 'trade']],
  club: ['재정·구단', ['finance', 'owner', 'board', 'press', 'stadium']],
  season: ['시즌·대회', ['season', 'cup']],
}
export const catOf = (type) => Object.entries(CAT).find(([, [, ts]]) => ts.includes(type))?.[0] || 'club'
/** 종류 이름표 (줄 오른쪽에 작게) */
export const KIND = { 'talk-log': '면담 기록', offer: '이적 제안', contract: '계약', finance: '재정', owner: '구단주', press: '언론', talk: '면담 요청', promise: '약속', request: '이적 요청', sulk: '태업', injury: '부상', susp: '출전 정지', mom: 'MOM', board: '이사회', trade: '이적', season: '시즌', youth: '유스', cup: '대회', streak: '기록', stadium: '경기장' }
/** 이 메시지와 이어지는 화면: [버튼 글, 주소] — 읽고 바로 처리하러 가게 */
export function goOf(m, { mine, inLineup, cupTab } = {}) {
  const t = m.title || ''
  switch (m.type) {
    case 'injury': case 'susp': case 'sulk':
      return [inLineup ? ['🔁 선발에서 바꾸기', '/squad'] : ['👥 스쿼드 보기', '/squad']]
    case 'mom': case 'youth': return [['👥 스쿼드 보기', '/squad']]
    case 'request': return mine ? [['💰 판매 목록 보기', '/transfer?tab=sell'], ['👥 스쿼드', '/squad']] : []
    case 'contract': case 'promise': return [['📝 계약 현황', '/club?tab=contracts']]
    case 'offer': return [['📞 이적 담당 연락망에서 비교', '/transfer?tab=sell']]
    case 'trade': return /영입|FA/.test(t) ? [['📋 전술에 넣기', '/tactics'], ['💰 이적 시장', '/transfer']] : [['💰 이적 시장', '/transfer?tab=sell']]
    case 'finance': return /이사회 예산|FFP/.test(t) ? [['💰 재정 보기', '/club?tab=money'], ['🛒 이적 시장', '/transfer']] : [['💰 재정 보기', '/club?tab=money']]
    case 'stadium': return [['🏟️ 경기장', '/club?tab=stadium']]
    case 'owner': return [['🎲 구단주 결정', '/club?tab=owner']]
    case 'board': return [['🏠 보드 목표', '/'], ['🏆 순위표', '/league']]
    case 'press': return [['📱 SNS 반응', '/social']]
    case 'season': return [['🏆 순위표', '/league'], ['🏛️ 트로피', '/club?tab=honours']]
    case 'cup': return [['🏆 대회 대진', cupTab || '/league?tab=cup']]
    case 'streak': return [['🏆 순위표', '/league']]
    default: return []
  }
}
/** 답(선택)이 필요한 메시지 */
export const needsAnswer = (m) => !m.resolved && (m.type === 'talk' || !!m.actions)
/** 미리보기 한 줄 */
export const preview = (m, n = 70) => { const t = (m.type === 'talk-log' ? (m.body || '').split(NL)[0] : m.body || '').replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n)}…` : t }

export default function Inbox() {
  const { teams, myTeam, save, readInbox, answerTalk, answerOffer, finishTalk, ignoreTalk, status, totalRounds, contractOf, renewalAsk, renew, addPromise } = useGame()
  const [battle, setBattle] = useState(null) // 면담 요청 메일
  const [log, setLog] = useState(null) // 다시 볼 면담 기록
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null) // 펼친 메시지
  const [detail, setDetail] = useState(null) // 메시지의 선수 카드를 눌러 연 선수 상세
  const items = save.inbox || []
  // 열어 보면 (선택이 필요한 메시지를 빼고) 읽음 처리
  useEffect(() => {
    if (items.some((x) => !x.read && !needsAnswer(x))) {
      const t = setTimeout(() => items.filter((x) => !x.read && !needsAnswer(x)).forEach((x) => readInbox(x.id)), 600)
      return () => clearTimeout(t)
    }
  }, [items.length])
  if (!myTeam) return <NeedTeam />

  const todo = items.filter(needsAnswer)
  const shown = items.filter((m) => (filter === 'all' ? !needsAnswer(m) : filter === 'todo' ? needsAnswer(m) : catOf(m.type) === filter && !needsAnswer(m)))
  const count = (k) => items.filter((m) => !needsAnswer(m) && catOf(m.type) === k).length
  // 라운드별로 묶기
  const groups = []
  for (const m of shown) { const g = groups.at(-1); if (g && g.round === m.round) g.list.push(m); else groups.push({ round: m.round, list: [m] }) }

  // 선수 관련 메시지: 맨 위에 그 선수 카드 (얼굴·포지션·나이·능력, 내 선수면 사기·폼 — 누르면 선수 상세)
  const PlayerStrip = ({ m }) => {
    if (!m.playerId) return null
    const mine = myTeam.players.find((x) => x.id === m.playerId)
    const team = mine ? myTeam : (teams || []).find((x) => x.players?.some((y) => y.id === m.playerId))
    const p = mine || team?.players.find((x) => x.id === m.playerId)
    if (!p) return null
    const st = status[p.id] || {}
    const [face, mLabel] = moraleLabel(st.morale)
    return (
      <button type="button" className={`m2-player ${mine ? '' : 'other'}`} disabled={!mine} onClick={() => mine && setDetail(p)}>
        <Avatar player={p} color={team?.color} size={40} number={false} />
        <span className="m2p-id"><b>{p.name}</b><small>{p.role || p.pos} · {p.age}세 · 능력 {starText(abilityStars(p))}{mine ? '' : ` · ${team?.short || team?.name || ''}`}</small></span>
        {mine && (
          <span className="m2p-now">
            <span title="지금 사기">{face} {mLabel}</span>
            {st.fr?.length ? <span title="최근 폼(평점)">폼 <Rating value={st.form} /></span> : null}
          </span>
        )}
        {mine && <i className="m2p-go">›</i>}
      </button>
    )
  }

  const Mail = ({ m }) => {
    const t = talkOf(m)
    const isOpen = open === m.id || needsAnswer(m)
    return (
      <li className={`mail2 cat-${catOf(m.type)} ${m.read ? '' : 'unread'} ${needsAnswer(m) ? 'todo' : ''}`}>
        <button className="m2-head" onClick={() => setOpen(isOpen && !needsAnswer(m) ? null : m.id)}>
          <span className="m2-ico">{ICON[m.type] || '📩'}</span>
          <span className="m2-title"><strong>{m.title}</strong>{!isOpen && <small>{preview(m)}</small>}</span>
          {KIND[m.type] && <span className="m2-kind">{KIND[m.type]}</span>}
          {needsAnswer(m) ? <em className="m2-badge">답 필요</em> : !m.read && <i className="m2-dot" />}
        </button>
        {isOpen && (
          <div className="m2-body">
            {t ? (
              <div className="talk-sum">
                <span>{m.type === 'talk-log' ? (m.body || '').split(NL)[0] : m.reply}</span>
                <button className="btn small" onClick={() => setLog(t)}>💬 대화 보기 ({t.lines.length})</button>
              </div>
            ) : <>{!t && <PlayerStrip m={m} />}<MailFacts m={m} st={status[m.playerId] || {}} mine={myTeam.players.some((p) => p.id === m.playerId)} save={save} Body={RichText} /></>}
            {m.actions && !m.resolved && m.type !== 'talk' && (
              <div className="options">
                {m.actions.filter(([k]) => k !== 'sellon').map(([k, label, desc]) => (
                  <button key={k} className="option" onClick={() => (m.offer ? answerOffer(m.id, k) : answerTalk(m.id, k))}>
                    <strong>{label}</strong><span className="small muted">{desc}</span>
                  </button>
                ))}
              </div>
            )}
            {m.offer && !m.resolved && m.actions?.some(([k]) => k === 'counter') && <AskBox offer={m.offer} onAsk={(v) => answerOffer(m.id, 'counter', v)} />}
            {!m.resolved && m.type === 'talk' && (
              <>
                <div className="row talk-choice">
                  <button className="btn talk-start" onClick={() => setBattle(m)}>🗣️ 지금 면담하기</button>
                  <button className="btn ghost" onClick={() => ignoreTalk(m.id)}>🙅 넘기기</button>
                </div>
                <p className="small muted" style={{ margin: '4px 0 0' }}>다음 경기 전에 답하지 않으면 넘긴 것으로 처리됩니다 (그 선수 사기 −4).</p>
              </>
            )}
            {m.resolved === 'ignored' && (
              <div className="ignored-note">
                <span>🙅 {m.ignoredByChoice ? '넘김' : '답하지 않음'} · {(m.ignoredAt ?? m.round) + 1}라운드 · 사기 −4</span>
                {myTeam.players.some((p) => p.id === m.playerId) && <button className="btn small ghost" onClick={() => setBattle(m)}>지금이라도 면담</button>}
              </div>
            )}
            {m.resolved === 'expired' && <p className="small muted">⌛ {m.offer ? (m.reply || '만료된 제안입니다.') : '시즌이 끝나 지나간 요청입니다 — 답하지 않았지만 새 시즌에 사기 감점은 없습니다.'}</p>}
            {m.said && !t && <p className="small muted">내가 한 말: "{m.said}"</p>}
            {(() => {
              const mine = myTeam.players.some((p) => p.id === m.playerId)
              const go = goOf(m, { mine, inLineup: !!m.playerId && save.lineup.includes(m.playerId) })
              return go.length > 0 && <div className="m2-go">{go.map(([l, to]) => <Link key={to + l} className="btn small ghost" to={to}>{l} ›</Link>)}</div>
            })()}
            {m.resolved && m.resolved !== 'ignored' && m.resolved !== 'expired' && m.reply && !t && <p className="notice">{(m.actions || TALK_ACTIONS).find((a) => a[0] === m.resolved)?.[1] ?? '답변'} → {m.reply}</p>}
          </div>
        )}
      </li>
    )
  }

  return (
    <section>
      <div className="section-head">
        <div>
          <h1>메시지함</h1>
          <p className="muted">줄을 누르면 내용이 펼쳐집니다.</p>
        </div>
      </div>
      {items.length === 0 && <div className="card muted">아직 소식이 없습니다. 경기를 치르면 하나둘 도착합니다.</div>}

      {todo.length > 0 && filter === 'all' && (
        <div className="card todo-box">
          <h3>⚡ 답이 필요한 메시지 <b>{todo.length}</b></h3>
          <ul className="inbox2">{todo.map((m) => <Mail key={m.id} m={m} />)}</ul>
        </div>
      )}

      <div className="chips-scroll inbox-filter">
        <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>전체</button>
        {todo.length > 0 && <button className={`chip ${filter === 'todo' ? 'on' : ''}`} onClick={() => setFilter('todo')}>⚡ 답 필요 {todo.length}</button>}
        {Object.entries(CAT).map(([k, [label]]) => count(k) > 0 && <button key={k} className={`chip cat-chip cat-${k} ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{label} {count(k)}</button>)}
      </div>

      {groups.map((g) => (
        <div key={`${g.round}-${g.list[0].id}`} className="inbox-group">
          <h4 className="ig-head">{g.round + 1}라운드</h4>
          <ul className="inbox2">{g.list.map((m) => <Mail key={m.id} m={m} />)}</ul>
        </div>
      ))}

      {battle && (() => {
        const p = myTeam.players.find((x) => x.id === battle.playerId)
        if (!p) return null
        return (
          <TalkRoom player={p} team={myTeam} status={status[p.id]} reason={battle.body} topic={battle.topic || 'minutes'}
            wage={contractOf(p).wage} totalRounds={totalRounds}
            situation={situationOf(p, myTeam, status[p.id] || {}, { inLineup: save.lineup.includes(p.id), round: save.round, apps: save.pstats?.[p.id]?.apps ?? 0 })}
            onClose={() => setBattle(null)}
            deal={['contract', 'wage'].includes(battle.topic) && !renewalAsk(p).refuse ? { kind: 'renew', ask: renewalAsk(p).wage, current: contractOf(p).wage, maxYears: renewalAsk(p).maxYears } : null}
            onFinish={(r) => { finishTalk(p.id, r, battle.id); if (r.deal) applyDeal({ player: p, deal: r.deal, renew, addPromise, round: save.round }); setBattle(null) }} />
        )
      })()}
      {log && <TalkLog talk={log} onClose={() => setLog(null)} />}
      {detail && <PlayerSheet player={detail} onClose={() => setDetail(null)} />}
    </section>
  )
}

/** 판매 제안에 직접 원하는 금액을 적어 역제안 */
function AskBox({ offer, onAsk }) {
  const [v, setV] = useState(Math.round((offer.ask ?? offer.fee * 1.2) * 10) / 10)
  return (
    <div className="ask-box">
      <span className="small">💬 직접 금액 요구</span>
      <MoneyInput value={v} onChange={setV} min={0.1} />
      <button className="btn small" disabled={!(v > 0)} onClick={() => onAsk(v)}>이 금액 요구</button>
      <small className="muted">지금 제안 {bothText(offer.fee)} · 너무 높게 부르면 협상이 깨질 수 있습니다</small>
    </div>
  )
}
