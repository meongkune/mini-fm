// 이적 시장: 이적료로 영입(상대 구단 AI와 협상) · 판매 목록 등록(제안은 메시지함으로) · FA
import MoneyInput from '../components/MoneyInput.jsx'
import TalkRoom from '../components/TalkRoom.jsx'
import Avatar from '../components/Avatar.jsx'
import Stars, { abilityStars, potentialStarsOf, starText } from '../components/Stars.jsx'
import { useEffect, useMemo, useState } from 'react'
import { inDeficit } from '../game/market.js'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { fmtDate } from '../game/calendar.js'
import SigningCeremony from '../components/SigningCeremony.jsx'
import FreeAgents from './FreeAgents.jsx'
import { Crest, Flag } from '../components/Badges.jsx'
import NeedTeam from './NeedTeam.jsx'
import { CondBar } from '../components/Rating.jsx'
import { PATIENCE, buyoutOf, money, optionFee, potentialStars, valueOf } from '../game/trade.js'
import { eur, eurBrief, transferFunds, wageBill, wageBudget, yearsLeft } from '../game/finance.js'
import { sayToClub, talkFailText } from '../game/aiTalk.js'
import { playerOvr, short, useGame } from '../store.jsx'
import { keyAttrs20 } from '../game/attributes.js'
import { roleOf } from '../engine/formation.js'
import CurrencyToggle from '../components/CurrencyToggle.jsx'
import Money from '../components/Money.jsx'
// 받침에 따라 '로/으로'
const ro = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c < 0 || c > 11171 ? '(으)로' : c % 28 === 0 || c % 28 === 8 ? '로' : '으로') }

const POS = ['전체', 'GK', 'DF', 'MF', 'FW']
const SORTS = [['ovr', '능력'], ['value', '가치'], ['pot', '잠재력'], ['age', '나이']]
const AGES = [['all', '전 연령'], ['u21', '21세 이하'], ['prime', '22~29세'], ['vet', '30세 이상']]
/** 희망 가격 직접 입력 (€M): 입력 중에는 글자를 그대로 두고, 올바른 숫자일 때만 저장한다 */
function AskInput({ value, base, onChange }) {
  return (
    <label className="ask-price" title="희망 가격 — 원하는 금액을 직접 입력 (€M, 100만 유로 단위)">
      <b>희망 가격</b>
      <MoneyInput value={value} min={0.1} onChange={(n) => n !== value && onChange(n)} />
      <small className={value > base * 1.35 ? 'warn-text' : 'muted'}>몸값의 {Math.round((value / base) * 100)}%{value > base * 1.35 ? ' · 비싸서 제안이 낮게 옴' : ''}</small>
      <span className="ask-quick">{[0.8, 1, 1.2, 1.5].map((k) => <button key={k} type="button" onClick={() => onChange(Math.round(base * k * 10) / 10)}>{Math.round(k * 100)}%</button>)}</span>
    </label>
  )
}
const ageOk = (a, k) => k === 'all' || (k === 'u21' ? a <= 21 : k === 'prime' ? a >= 22 && a <= 29 : a >= 30)
const LINE = { GK: 'gk', DF: 'df', MF: 'mf', FW: 'fw' }

export default function Transfer() {
  const { myTeam, teams, teamsById, status, save, data, transferWindow, totalRounds, toggleSale, valueFor, setAskPrice, worldTeams, wageFor, contractOf } = useGame()
  const [expiring, setExpiring] = useState(false) // 계약이 1년 남은 선수만
  const [params] = useSearchParams()
  const [tab, setTab] = useState(params.get('tab') || 'buy')
  const [pos, setPos] = useState('전체')
  const [teamFilter, setTeamFilter] = useState('all')
  const [leagueFilter, setLeagueFilter] = useState('all') // all | mine | 리그ID
  const [sort, setSort] = useState('ovr')
  const [desc, setDesc] = useState(true) // 정렬 방향 (같은 버튼을 다시 누르면 반대로)
  const [q, setQ] = useState('')
  const [age, setAge] = useState('all')
  const [afford, setAfford] = useState(false) // 살 수 있는 선수만 (이적료 ≤ 현금, 연봉 ≤ 임금 예산 여유)
  const [shown, setShown] = useState(40)
  const [pick, setPick] = useState(null) // { p, t }

  const market = useMemo(() => {
    if (!myTeam) return []
    // 전 세계 이적 시장: 내 리그 다른 구단 + 다른 리그 구단(K리그 포함) 선수 전부
    const mineLeague = data.index.leagues.find((l) => l.id === data.leagueId)?.name
    const local = teams.filter((t) => t.id !== myTeam.id).map((t) => ({ lid: data.leagueId, league: mineLeague, team: t }))
    return [...local, ...worldTeams].flatMap(({ lid, league, team: t }) => t.players.map((p) => ({ p, t, lid, league, v: valueFor(p), pot: potentialStars(p) })))
  }, [teams, myTeam, status, save.pstats, worldTeams.length, save.gone, save.abroad])
  if (!myTeam) return <NeedTeam />

  const sorter = { ovr: (a, b) => playerOvr(b.p) - playerOvr(a.p), value: (a, b) => b.v - a.v, pot: (a, b) => b.pot - a.pot || a.p.age - b.p.age, age: (a, b) => a.p.age - b.p.age }[sort]
  const f0 = save.finance || {}
  const room0 = Math.max(0, wageBudget(f0) - wageBill(save, myTeam, data.leagueId))
  const canPay = (p, v) => v <= transferFunds(f0) // 이적료를 이적 자금으로 낼 수 있나
  const wageOk = (p) => wageFor(p) * 1.15 <= room0 // 연봉이 임금 예산 여유 안인가
  const canBuy = (p, v) => canPay(p, v) && wageOk(p)
  const filtered = market
    .filter(({ p, t, lid, v }) => (leagueFilter === 'all' || (leagueFilter === 'mine' ? lid === data.leagueId : lid === leagueFilter)) && (pos === '전체' || p.pos === pos) && ageOk(p.age, age) && (!afford || canPay(p, v)) && (!expiring || yearsLeft(save, contractOf(p)) <= 1) && (teamFilter === 'all' || `${lid}/${t.id}` === teamFilter) && (!q || `${p.name} ${p.nameEn || ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (desc ? sorter(a, b) : -sorter(a, b)))
  const list = filtered.slice(0, shown)
  const mineList = [...myTeam.players].map((p) => ({ p, v: valueFor(p), pot: potentialStars(p) })).sort((a, b) => playerOvr(b.p) - playerOvr(a.p))
  const byId = Object.fromEntries([...teams, ...worldTeams.map((w) => w.team)].flatMap((t) => t.players).concat(save.signed || []).concat(Object.values(save.abroad || {}).map((a) => a.player)).map((p) => [p.id, p]))
  const clubName = (id, lid) => (lid && lid !== data.leagueId ? worldTeams.find((w) => w.lid === lid && w.team.id === id)?.team : teamsById[id])
  // 이적 기록의 상대 구단: 다른 리그 구단에 판 기록은 리그 표시가 없어서 전 세계 구단에서 다시 찾는다
  const clubByName = (n) => (n ? teams.find((t) => t.name === n) || worldTeams.find((w) => w.team.name === n)?.team || null : null)
  const clubOf = (id, lid) => clubName(id, lid) || teamsById[id] || worldTeams.find((w) => w.team.id === id)?.team || null
  const f = save.finance || {}
  const bill = wageBill(save, myTeam, data.leagueId)
  const room = Math.max(0, wageBudget(f) - bill)
  const banned = f.ban === (save.seasonNo || 1)

  return (
    <section>
      <div className="section-head">
        <div>
          <h1>이적 시장</h1>
          <p className="muted">유럽 5대 리그 선수를 이적료로 사고팝니다 · 몸값은 실제 시장가치(2025년 8월)에서 출발하고, 상대 구단은 핵심 선수를 비싸게 부릅니다</p>
        </div>
        <span className={`pill nowrap ${transferWindow.open ? 'ok' : 'bad'}`}>{transferWindow.open ? `🟢 ${transferWindow.label}` : '🔒 닫힘'}</span>
      </div>
      <CurrencyToggle />
      <div className="budget-strip">
        <div className="bs-main"><span>💰 이적 자금 <em>이적료로 쓸 수 있는 돈</em></span><Money v={transferFunds(f)} className={transferFunds(f) <= 0 ? 'bad-text' : 'good-text'} /></div>
        <div><span>💼 연봉 여유 <em>새 선수 연봉 한도</em></span><Money v={room} unit="/년" className={room <= 0 ? 'bad-text' : ''} /></div>
        <button className="bs-sell" onClick={() => setTab('sell')}><span>📤 판매 목록</span><b>{(save.forSale || []).length}명</b><em>팔면 자금 ↑</em></button>
      </div>
      <p className="budget-how small">💡 돈이 모자라면 → <button className="linkish" onClick={() => setTab('sell')}>선수 팔기</button> · <Link className="link" to="/club">구단 운영</Link>에서 이적 자금 ↔ 연봉 예산 비율 바꾸기</p>
      {banned && <p className="notice bad">⚖️ FFP 위반 징계로 이번 시즌 영입이 금지돼 있습니다. 판매는 가능합니다.</p>}
      {!transferWindow.open && (
        <p className="notice">지금은 이적 시장이 닫혀 있습니다. {transferWindow.next !== null ? `${transferWindow.next + 1}라운드부터 겨울 이적 시장이 열립니다.` : '시즌이 끝나고 다음 시즌 초반에 다시 열립니다.'} 선수 탐색과 판매 목록 등록은 할 수 있습니다.</p>
      )}

      <div className="tabs-line">
        <button className={tab === 'buy' ? 'on' : ''} onClick={() => setTab('buy')}>영입</button>
        <button className={tab === 'sell' ? 'on' : ''} onClick={() => setTab('sell')}>판매</button>
        <button className={tab === 'fa' ? 'on' : ''} onClick={() => setTab('fa')}>FA 시장</button>
      </div>

      {tab === 'fa' && <FreeAgents />}

      {tab === 'buy' && (
        <>
          <div className="filters">
            <input className="search" placeholder="선수 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={leagueFilter} onChange={(e) => { setLeagueFilter(e.target.value); setTeamFilter('all') }}>
              <option value="all">🌍 전체 리그</option>
              <option value="mine">내 리그</option>
              {data.index.leagues.filter((l) => l.id !== data.leagueId).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
              <option value="all">전체 구단</option>
              {[...new Map(market.filter(({ lid }) => leagueFilter === 'all' || (leagueFilter === 'mine' ? lid === data.leagueId : lid === leagueFilter)).map(({ t, lid }) => [`${lid}/${t.id}`, t.name])).entries()].map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </div>
          <Guide items={[
            ['★ 노란 별', '현재 능력 (5개 = 월드클래스, 3개 = 중위권 주전)'],
            ['★ 파란 별', '잠재력 — 앞으로 클 수 있는 최대치'],
            ['숫자 3개', '그 포지션의 핵심 능력치 (1~20, 16 이상이면 정상급)'],
            ['초록 금액', '선수 가치(이적료 기준). 아래 작은 글씨는 요구 연봉'],
            ['✔ 영입 가능', '이적료를 이적 자금으로 낼 수 있는 선수 (이적 자금·임금 예산은 구단 운영에서 맞바꿀 수 있다)'],
            ['🔄 스왑딜', '우리 선수를 거래에 포함하면 상대가 매긴 평가액만큼 현금을 덜 낸다. 그 포지션이 부족한 구단일수록 높게 평가한다 (협상 창에서 선택)'],
            ['🔁 임대', '시즌 끝까지 빌려 온다. 임대료 + 연봉 일부 부담. 핵심·주전 선수는 빌려주지 않는다. 내 선수 임대 보내기는 선수 상세 → 계약'],
            ['🗣️ 단장과 협상', '상대 단장에게 근거를 들어 말하면 다음 제안 때 금액을 조금(최대 8%) 낮춰 준다'],
          ]} />
          <div className="mk-filters">
            <div className="chips-scroll">
              {POS.map((x) => <button key={x} className={`chip ${pos === x ? 'on' : ''}`} onClick={() => { setPos(x); setShown(40) }}>{x}</button>)}
              <span className="chip-sep" />
              {AGES.map(([k, l]) => <button key={k} className={`chip ${age === k ? 'on' : ''}`} onClick={() => { setAge(k); setShown(40) }}>{l}</button>)}
            </div>
            <div className="chips-scroll">
              <span className="muted small">정렬</span>
              {SORTS.map(([k, l]) => <button key={k} className={`chip ${sort === k ? 'on' : ''}`} onClick={() => { if (sort === k) setDesc(!desc); else { setSort(k); setDesc(true) } }}>{l}순{sort === k ? (desc === (k !== 'age') ? ' ▼' : ' ▲') : ''}</button>)}
              <span className="chip-sep" />
              <button className={`chip ${afford ? 'on' : ''}`} onClick={() => { setAfford(!afford); setShown(40) }}>💰 이적료 낼 수 있는 선수만</button>
              <button className={`chip ${expiring ? 'on' : ''}`} title="계약이 1년 남은 선수는 몸값이 25% 싸고, 시즌이 끝나면 FA로 풀릴 수 있습니다" onClick={() => { setExpiring(!expiring); setShown(40) }}>⏳ 계약 1년 남음</button>
            </div>
            <p className="small muted mk-count">{filtered.length.toLocaleString()}명 중 {list.length}명 · 줄을 누르면 영입 제안</p>
            {room0 <= 0.05 && <p className="notice bad small">💼 임금 예산 여유가 없습니다 (연봉 총액이 예산을 꽉 채움). 이적료를 낼 수 있어도 새 연봉 때문에 영입이 막힙니다 → 구단 운영에서 임금 예산을 올리거나, 연봉 높은 선수를 판 뒤 영입하세요.</p>}
          </div>
          <div className="mk-cards">
            {list.map(({ p, t, lid, league, v }) => {
              const ok = canBuy(p, v)
              const wage = Math.round(wageFor(p) * 1.15 * 10) / 10
              return (
                <button key={p.id} className={`mk-card line-${LINE[p.pos]}`} onClick={() => setPick({ p, t, lid })}>
                  <span className="mkc-pos"><Avatar player={p} color={t.color} size={34} number={false} /><em>{roleOf(p)}</em></span>
                  <span className="mkc-main">
                    <strong><Flag nation={p.nation} size={14} /> {p.name}{status[p.id]?.inj > 0 ? ' 🚑' : ''}</strong>
                    <small><Crest team={t} size={14} /> {short(t)}{lid !== data.leagueId ? ` · ${league}` : ''} · {p.age}세{yearsLeft(save, contractOf(p)) <= 1 ? <b className="mkc-tag warn" title="계약이 1년 남아 몸값이 싸다"> ⏳계약 1년</b> : null}{lid === data.leagueId && inDeficit(save, t.id) ? <b className="mkc-tag bad" title="재정난 구단 — 원하는 금액을 10% 깎아 준다"> 💸재정난</b> : null}{save.aiLoans?.[p.id] ? <b className="mkc-tag" title="다른 구단에 임대 중 — 시즌이 끝날 때까지 영입할 수 없다"> 🔁임대 중</b> : null}{buyoutOf(p) ? <b className="mkc-tag ok" title={`바이아웃 조항 ${money(buyoutOf(p))} — 이 금액을 내면 구단이 거절할 수 없다`}> 🔓바이아웃</b> : null}</small>
                    <span className="mkc-attrs">{keyAttrs20(p).map(([k, x]) => <span key={k} className={x >= 16 ? 'hi' : x >= 12 ? 'mid' : 'lo'}><b>{x}</b>{k}</span>)}</span>
                  </span>
                  <span className="mkc-side">
                    <span className="mkc-stars"><Stars value={abilityStars(p)} /><Stars value={potentialStarsOf(p)} tone="pot" /></span>
                    <Money v={v} className="mkc-val" />
                    <em className={`mkc-afford ${ok ? 'ok' : canPay(p, v) ? 'warn' : 'bad'}`}>{ok ? '✔ 영입 가능' : canPay(p, v) ? '💼 연봉 한도 초과' : `💸 ${eurBrief(Math.max(0.1, v - transferFunds(f0)))} 부족`}</em>
                  </span>
                </button>
              )
            })}
          </div>
          {filtered.length > list.length && <button className="btn ghost wide" onClick={() => setShown(shown + 40)}>더 보기 ({filtered.length - list.length}명 남음)</button>}
          <p className="small muted">⭐ 노란 별 = 현재 능력 · 🔵 파란 별 = 잠재력 · 숫자 = 포지션 핵심 능력치(1~20)</p>
        </>
      )}

      {tab === 'sell' && (
        <>
          <ContactDesk byId={byId} clubOf={clubOf} />
          <p className="small muted">판매 목록에 올리고 <b>희망 가격을 직접 입력</b>하세요(€M). 제안은 <b>경기를 치를 때마다</b>(라운드가 넘어갈 때) 이적 시장이 열려 있는 동안 메시지함으로 옵니다 — 판매 등록한 선수는 매 라운드 1건(능력 78 이상은 2건), 어느 구단이 얼마를 부를지만 달라집니다. 사는 쪽이 낼 수 있는 상한은 몸값의 약 110~140%라서, 그보다 높게 부르면 제안이 상한에 맞춰 낮게 옵니다. 급하게 팔려면 선수 상세의 "강제 매각"(몸값의 75~100%)을 쓰세요.</p>
          {Object.keys(save.sellOn || {}).length > 0 && (
            <p className="small notice">📎 셀온 보유: {Object.values(save.sellOn).map((e) => `${e.name}(${e.club}) ${e.pct}%`).join(' · ')} — 이 선수들이 이적료를 받고 다시 팔리면 그 몫이 들어옵니다.</p>
          )}
          <div className="card flush">
            <ul className="mk">
              {mineList.map(({ p, v, pot }) => {
                const listed = (save.forSale || []).includes(p.id)
                return (
                  <li key={p.id}>
                    <div className={`mk-row ${listed ? 'on' : ''}`}>
                      <span className="lu-pos">{p.role || p.pos}</span>
                      <span className="mk-name"><strong><Flag nation={p.nation} size={14} /> {p.name}{status[p.id]?.wantsOut ? ' ✈️' : ''}</strong><small>{p.age}세 · 출전 {save.pstats?.[p.id]?.apps ?? 0}경기 <CondBar value={status[p.id]?.cond} /></small></span>
                      <span className="mk-ovr"><Stars value={abilityStars(p)} compact /></span>
                      <span className="mk-val">{money(v)}</span>
                      <button className={`btn small ${listed ? '' : 'ghost'}`} onClick={() => { if (!listed && !save.askPrice?.[p.id]) setAskPrice(p.id, Math.round(v * 1.2 * 10) / 10); toggleSale(p.id) }}>{listed ? '판매 중' : '판매 등록'}</button>
                    </div>
                    {listed && <AskInput value={save.askPrice?.[p.id] ?? Math.round(v * 1.2 * 10) / 10} base={v} onChange={(n) => setAskPrice(p.id, n)} />}
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}

      {(save.tradeLog || []).some((t) => t.fee !== undefined) && (
        <TradeLog log={save.tradeLog} byId={byId} clubOf={clubOf} color={myTeam.color} />
      )}
      <p className="muted small">잠재력 ★은 스카우트 평가입니다 · 총 {totalRounds}라운드 중 초반 4라운드·중반 4라운드에 이적 시장이 열립니다.</p>
      {(save.marketLog || []).length > 0 && (
        <div className="card market-log">
          <h3>📰 다른 구단 이적 소식 <span className="muted small">최근 {Math.min(12, save.marketLog.length)}건</span></h3>
          <ul>
            {save.marketLog.slice(0, 12).map((d, i) => (
              <li key={i} className="ml-row">
                <span className="ml-p"><b>{d.name}</b><small>{d.pos} · {d.age}세</small></span>
                <span className="ml-move">
                  <span className="ml-club">{clubByName(d.from) && <Crest team={clubByName(d.from)} size={18} />}<span>{d.from || 'FA'}</span></span>
                  <i>→</i>
                  <span className="ml-club to">{clubByName(d.to) && <Crest team={clubByName(d.to)} size={18} />}<span>{d.to}</span>{d.league ? <small>{d.league}</small> : null}</span>
                </span>
                <em className={`ml-fee ${d.fa || d.loan ? 'free' : ''}`}>{d.fa ? 'FA 영입' : d.loan ? '임대' : <Money v={d.fee} />}</em>
              </li>
            ))}
          </ul>
        </div>
      )}
      {pick && <BidSheet p={pick.p} t={pick.t} lid={pick.lid} onClose={() => setPick(null)} />}
    </section>
  )
}

/**
 * 📞 이적 담당 연락망: 판매 목록에 올린 선수에게 온 구단 연락을 선수별로 모아 나란히 비교한다.
 * 메신저처럼 담당 실장이 보고하는 말투 + 구단마다 엠블럼·제시액·희망가 대비 막대. 답은 수락 / 금액 요구 / 거절 세 가지.
 */
function ContactDesk({ byId, clubOf }) {
  const { save, answerOffer, transferWindow, myTeam } = useGame()
  const [askFor, setAskFor] = useState(null) // 금액 요구 입력 중인 메시지 id
  const [amt, setAmt] = useState(0)
  const offers = (save.inbox || []).filter((m) => m.type === 'offer' && m.offer)
  const live = offers.filter((m) => !m.resolved && m.actions)
  const past = offers.filter((m) => m.resolved).slice(0, 4)
  const listed = (save.forSale || []).length
  const groups = []
  for (const m of live) { const g = groups.find((x) => x.pid === m.offer.playerId); if (g) g.list.push(m); else groups.push({ pid: m.offer.playerId, list: [m] }) }
  const status = !transferWindow.open ? `이적 시장이 닫혀 있어 연락이 없습니다${transferWindow.next !== null ? ` · ${transferWindow.next + 1}라운드에 열림` : ''}` : live.length ? `답을 기다리는 연락 ${live.length}건` : listed ? `판매 목록 ${listed}명 — 경기를 치를 때마다 연락이 옵니다` : '판매 목록에 올린 선수가 없습니다'
  return (
    <div className="card contact-desk">
      <div className="cd-head">
        <span className="cd-ava">📞</span>
        <div><b>이적 담당 실장</b><small>{status}</small></div>
        {live.length > 0 && <em className="cd-badge">{live.length}</em>}
      </div>
      {groups.length === 0 ? (
        <p className="cd-bubble">{!transferWindow.open ? '감독님, 시장이 열리면 바로 돌려보겠습니다. 팔 선수는 미리 목록에 올려 두세요.' : listed ? '목록에 올린 선수들 관심 구단을 돌려보고 있습니다. 연락이 오면 여기로 바로 올리겠습니다.' : '팔고 싶은 선수가 있으면 아래 목록에서 판매 등록하고 희망 가격을 적어 주세요.'}</p>
      ) : groups.map((g) => {
        const p = byId[g.pid]
        const best = Math.max(...g.list.map((m) => m.offer.fee))
        const askP = g.list[0].offer.ask
        return (
          <div key={g.pid} className="cd-group">
            <p className="cd-bubble">감독님, <b>{p?.name || '선수'}</b> 건으로 {g.list.length > 1 ? `${g.list.length}개 구단이 연락해 왔습니다. 나란히 놓고 보시죠.` : '연락이 왔습니다.'}{askP ? <> 희망가는 <Money v={askP} />입니다.</> : null}</p>
            <ul className="cd-offers">
              {g.list.map((m) => {
                const club = clubOf(m.offer.teamId, m.offer.lid)
                const r = askP ? Math.round((m.offer.fee / askP) * 100) : null
                return (
                  <li key={m.id} className={m.offer.fee === best && g.list.length > 1 ? 'best' : ''}>
                    <div className="cdo-top">
                      {club ? <Crest team={club} size={26} /> : <span className="cd-ph" />}
                      <span className="cdo-club"><b>{club?.name || '상대 구단'}</b><small>{/수정 제안|합의/.test(m.title) ? m.title.replace(/^\S+\s/, '') : '첫 제안'}</small></span>
                      <b className="cdo-fee"><Money v={m.offer.fee} /></b>
                    </div>
                    {r != null && <i className="cdo-bar"><i style={{ width: `${Math.min(100, r)}%` }} className={r >= 100 ? 'ok' : r >= 85 ? 'mid' : 'lo'} /><span>희망가의 {r}%</span></i>}
                    {askFor === m.id ? (
                      <div className="cdo-ask">
                        <MoneyInput value={amt} min={0.1} onChange={setAmt} />
                        <button className="btn small" disabled={!(amt > 0)} onClick={() => { answerOffer(m.id, 'counter', amt); setAskFor(null) }}>이 금액 요구</button>
                        <button className="btn small ghost" onClick={() => setAskFor(null)}>취소</button>
                      </div>
                    ) : (
                      <div className="cdo-act">
                        <button className="btn small" onClick={() => { if (confirm(`${p?.name}을(를) ${club?.name || '상대 구단'}에 ${eur(m.offer.fee)}에 팔까요?`)) answerOffer(m.id, 'accept') }}>✅ 수락</button>
                        {m.actions.some(([k]) => k === 'counter') && <button className="btn small ghost" onClick={() => { setAskFor(m.id); setAmt(Math.round((m.offer.ask ?? m.offer.fee * 1.15) * 10) / 10) }}>↗️ 금액 요구</button>}
                        <button className="btn small ghost" onClick={() => answerOffer(m.id, 'decline')}>거절</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            <button className="linkish small cd-nfs" onClick={() => { if (confirm(`${p?.name}을(를) 판매 불가로 선언할까요? 이번 시즌 모든 제안을 거절합니다.`)) answerOffer(g.list[0].id, 'nfs') }}>🔒 이 선수는 안 팝니다 (판매 불가 선언)</button>
          </div>
        )
      })}
      {past.length > 0 && (
        <details className="cd-past">
          <summary>지난 연락 {past.length}건</summary>
          <ul>{past.map((m) => <li key={m.id}><span>{m.title.replace(/^\S+\s/, '')}</span><small>{m.reply || ''}</small></li>)}</ul>
        </details>
      )}
    </div>
  )
}

/** 이번 시즌 내 이적 기록: 합계(판매 수입·영입 지출·순이익) + 영입/판매 거르기 + 한 줄에 선수·상대 구단·금액 */
function TradeLog({ log, byId, clubOf, color }) {
  const [kind, setKind] = useState('all')
  const [all, setAll] = useState(false)
  const rows = log.filter((t) => t.fee !== undefined).slice().reverse()
  const ins = rows.filter((t) => t.in)
  const outs = rows.filter((t) => t.out)
  const sum = (l) => Math.round(l.reduce((a, t) => a + (t.fee || 0), 0) * 10) / 10
  const got = sum(outs)
  const spent = sum(ins)
  const list = kind === 'in' ? ins : kind === 'out' ? outs : rows
  const shown = all ? list : list.slice(0, 6)
  return (
    <div className="card tlog">
      <div className="tlog-head">
        <h3>🔁 이번 시즌 내 이적</h3>
        <div className="seg small">
          {[['all', `전체 ${rows.length}`], ['in', `📥 영입 ${ins.length}`], ['out', `📤 판매 ${outs.length}`]].map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setAll(false) }}>{l}</button>)}
        </div>
      </div>
      <div className="tlog-sum">
        <div className="good"><small>판매 수입</small><b><Money v={got} /></b><em>{outs.length}명</em></div>
        <div className="bad"><small>영입 지출</small><b><Money v={spent} /></b><em>{ins.length}명</em></div>
        <div className={got - spent >= 0 ? 'good' : 'bad'}><small>순이익</small><b>{got - spent >= 0 ? '+' : ''}<Money v={Math.round((got - spent) * 10) / 10} /></b><em>이적료 기준</em></div>
      </div>
      {list.length === 0 ? <p className="small muted">아직 없습니다.</p> : (
        <ul className="tlog-list">
          {shown.map((t, i) => {
            const pid = t.in || t.out
            const p = byId[pid]
            const club = clubOf(t.in ? t.from : t.to, t.lid)
            const dir = t.in ? 'in' : 'out'
            return (
              <li key={i} className={`tlog-row ${dir}`}>
                <span className="tl-r">{t.round + 1}R</span>
                <span className={`tl-k ${dir}`}>{t.loan ? '임대 ' : ''}{t.in ? '영입' : '판매'}</span>
                <span className="tl-p">
                  {p ? <Avatar player={p} color={color} size={30} number={false} /> : <i className="tl-ph" />}
                  <span><b>{p?.name ?? pid}</b><small>{p ? `${p.role || p.pos} · ${p.age}세` : ''}{t.swap ? ' · 맞교환' : ''}</small></span>
                </span>
                <span className="tl-club">
                  <i className="tl-arrow">{t.in ? '←' : '→'}</i>
                  {club ? <><Crest team={club} size={20} /><span>{club.short || club.name}</span></> : <span className="muted">{t.toName || t.fromName || '해외 구단'}</span>}
                </span>
                <b className={`tl-fee ${dir}`}>{t.fee ? <>{t.in ? '−' : '+'}<Money v={t.fee} /></> : t.swap ? '맞교환' : '무료'}</b>
              </li>
            )
          })}
        </ul>
      )}
      {list.length > 6 && <button className="btn ghost small wide tlog-more" onClick={() => setAll(!all)}>{all ? '접기' : `전체 ${list.length}건 보기`}</button>}
    </div>
  )
}

/** 이 거래로 무엇을 얼마나 쓰는지: 이적료 vs 이적 자금, 연봉 vs 연봉 여유, 계약 기간, 총 비용 */
function DealSummary({ fee, cash, wage, room, years, setYears, age }) {
  const { save, endOf } = useGame()
  const bar = (use, have) => Math.min(100, have > 0 ? (use / have) * 100 : 100)
  const feeOk = fee <= cash
  const wageOk = wage <= room
  return (
    <div className="deal-sum">
      <div className={`ds-row ${feeOk ? 'ok' : 'bad'}`}>
        <span>이적료</span><Money v={fee} />
        <i className="ds-bar"><i style={{ width: `${bar(fee, cash)}%` }} /></i>
        <small>{feeOk ? <>이적 자금 {eurBrief(cash)}의 {Math.round(bar(fee, cash))}%</> : <>이적 자금보다 <b>{eurBrief(fee - cash)}</b> 많음</>}</small>
      </div>
      <div className={`ds-row ${wageOk ? 'ok' : 'bad'}`}>
        <span>연봉</span><Money v={wage} unit="/년" />
        <i className="ds-bar"><i style={{ width: `${bar(wage, room)}%` }} /></i>
        <small>{wageOk ? <>연봉 여유 {eurBrief(room)}의 {Math.round(bar(wage, room))}%</> : <>연봉 여유보다 <b>{eurBrief(wage - room)}</b> 많음</>}</small>
      </div>
      <div className="ds-years">
        <span>계약 기간</span>
        <div className="seg small">{[1, 2, 3, 4, 5].map((y) => <button key={y} type="button" className={years === y ? 'on' : ''} onClick={() => setYears(y)}>{y}년</button>)}</div>
        <b className="ds-until">📅 {fmtDate(endOf((save.seasonNo || 1) + years - 1))}까지</b>
        <small>{age >= 31 ? '31세 이상 — 길게 묶으면 기량이 떨어진 뒤에도 연봉을 줍니다' : age <= 23 ? '어린 선수 — 길게 묶을수록 나중에 팔 때 유리합니다' : '계약이 길수록 나중에 팔 때 몸값이 덜 깎입니다'}</small>
      </div>
      <div className="ds-total"><span>총 비용 ({years}년)</span><Money v={Math.round((fee + wage * years) * 10) / 10} /><small>이적료 + 연봉 × {years}년</small></div>
    </div>
  )
}

/** 영입 협상: 이적료 제시 → 상대 구단 답 → 수락되면 계약 기간 정하고 확정 */
const r1 = (x) => Math.round(x * 10) / 10
const ROLE_TXT = (rank) => (rank < 3 ? '핵심 선수' : rank < 11 ? '주전' : rank < 18 ? '로테이션' : '후보')

const STEPS = [['club', '구단과 이적료'], ['terms', '개인 조건'], ['sign', '서명']]
/** 영입 협상: ① 구단과 이적료(또는 임대 조건) → ② 선수와 개인 조건(연봉·기간) → ③ 서명. 실제 이적 순서대로, 한 번에 한 단계만 보인다 */
function BidSheet({ p, t, lid, onClose }) {
  const { bidFor, loanBid, loanIn, loanWage, swapPreview, signTransfer, askWage, transferWindow, valueFor, save, myTeam, data, totalRounds, addPromise, isLoanIn, contractOf, endOf } = useGame()
  const navigate = useNavigate()
  const [opt, setOpt] = useState(false) // 임대에 완전 영입 옵션을 붙인다
  const clause = buyoutOf(p)
  const cash = transferFunds(save.finance || {})
  const room = Math.max(0, wageBudget(save.finance || {}) - wageBill(save, myTeam, data.leagueId))
  const v = valueFor(p)
  const [mode, setMode] = useState('buy') // buy: 완전 이적 · loan: 임대
  const [fee, setFee] = useState(r1(v))
  const [loanFee, setLoanFee] = useState(r1(v * 0.06))
  const [share, setShare] = useState(1)
  const [swapId, setSwapId] = useState('')
  const [more, setMore] = useState(false) // '다른 방식' 펼침 (맞교환·바이아웃)
  const [years, setYears] = useState(p.age >= 31 ? 2 : 4)
  const [reply, setReply] = useState(null)
  const [done, setDone] = useState(null)
  const [step, setStep] = useState('club')
  const [nego, setNego] = useState(false)
  const [talkCut, setTalkCut] = useState(0) // 단장과의 대화로 얻어 낸 양보 (0~8%)
  const [ceremony, setCeremony] = useState(null)
  const wage = askWage(p, t, lid)
  const fullWage = loanWage(p, t, lid)
  const ref = { lid, id: t.id }
  const swap = mode === 'buy' && swapId ? swapPreview(ref, swapId) : null
  const swapList = useMemo(() => [...myTeam.players].filter((x) => !isLoanIn(x.id)).sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 16).map((x) => ({ x, c: swapPreview(ref, x.id) })), [myTeam.players.length, t.id, more])
  const rank = [...t.players].sort((a, b) => playerOvr(b) - playerOvr(a)).findIndex((x) => x.id === p.id)
  const open = transferWindow.open
  const reset = () => { setReply(null); setDone(null) }
  const ask = () => (mode === 'loan' ? { ...loanBid(ref, p.id, loanFee, share, opt), mode } : { ...bidFor(ref, p.id, fee, { swapId: swapId || null, talk: talkCut }), mode })
  const offer = () => { setDone(null); setReply(ask()) }
  const cashFee = reply ? (reply.verdict === 'counter' ? reply.ask : reply.mode === 'loan' ? loanFee : fee) : 0
  const agreed = reply && (reply.verdict === 'accept' || reply.verdict === 'counter')
  const finishSign = (x, extra) => {
    setDone(x)
    if (!x.ok) return
    setStep('sign')
    setCeremony(extra)
  }
  const signBuy = (yrs, agreedWage = null) => {
    const x = signTransfer(ref, p.id, cashFee, yrs, agreedWage, { swapId: reply.swapId })
    finishSign(x, { kind: 'buy', until: (save.seasonNo || 1) + yrs - 1, terms: [['이적료', <Money key="f" v={cashFee} />], ['연봉', <Money key="w" v={x.wage ?? wage} unit="/년" />], ...(reply.swapId ? [['포함 선수', byName(reply.swapId)]] : [])] })
    return x
  }
  const byName = (id) => myTeam.players.find((x) => x.id === id)?.name || '선수'
  const signLoan = () => {
    const x = { ...loanIn(ref, p.id, cashFee, share, reply.option || null), loan: true, option: reply.option }
    finishSign(x, { kind: 'loan', until: save.seasonNo || 1, terms: [['임대료', <Money key="f" v={cashFee} />], ['연봉 부담', `${Math.round(share * 100)}%`], ...(reply.option ? [['완전 영입 옵션', <Money key="o" v={reply.option} />]] : [])] })
  }
  // 단장에게 넘길 사실 (게임이 정한 결정 포함)
  const facts = (r) => ({
    club: t.name, player: p.name, age: p.age, pos: p.role || p.pos, ovr: playerOvr(p), role: ROLE_TXT(rank), years: yearsLeft(save, contractOf(p)),
    wantsOut: !!save.status?.[p.id]?.wantsOut, value: r1(v), tries: r?.tries ?? 0, patience: PATIENCE, loan: mode === 'loan',
    ...(r ? { offer: { fee: mode === 'loan' ? loanFee : fee, share, ...(swap ? { swap: swap.player.name, swapCredit: swap.credit, swapNote: swap.note } : {}) }, verdict: r.verdict, ask: r.ask, reason: r.verdict === 'reject' ? r.reason : '' } : {}),
  })
  const stepIdx = STEPS.findIndex(([k]) => k === step)
  const pct = Math.round((fee / v) * 100)
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet bid-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h3><Crest team={t} size={20} /> {p.name} 영입</h3><button className="btn ghost small" onClick={onClose}>닫기</button></div>
        <ol className="bid-steps">
          {STEPS.map(([k, l], i) => <li key={k} className={i < stepIdx ? 'done' : i === stepIdx ? 'on' : ''}><b>{i < stepIdx ? '✓' : i + 1}</b>{mode === 'loan' && k === 'terms' ? '임대 조건 확인' : l}</li>)}
        </ol>
        <div className="bid-info">
          <div className="bi-who">
            <Avatar player={p} color={t.color} size={52} number={false} />
            <span><strong>{p.name}</strong><small>{t.name} · {p.role || p.pos} · {p.age}세 · 팀 내 {ROLE_TXT(rank)}</small></span>
            <span className="bi-stars"><Stars value={abilityStars(p)} /><Stars value={potentialStarsOf(p)} tone="pot" /></span>
          </div>
          <div className="bi-grid">
            <div><span>선수 가치</span><Money v={v} className="good-text" /></div>
            <div><span>{mode === 'loan' ? '지금 연봉' : '요구 연봉'}</span><Money v={mode === 'loan' ? fullWage : wage} unit="/년" /></div>
            <div><span>남은 계약</span><b className={yearsLeft(save, contractOf(p)) <= 1 ? 'warn-text' : ''}>{yearsLeft(save, contractOf(p)) <= 1 ? '⏳ 1년 (싸다)' : `${yearsLeft(save, contractOf(p))}년`}</b></div>
            <div><span>이적 자금</span><Money v={cash} /></div>
          </div>
        </div>

        {!open && step === 'club' && (
          <div className="bid-closed">🔒 이적 시장이 닫혀 있습니다. {transferWindow.next !== null ? `${transferWindow.next + 1}라운드에 겨울 시장이 열리면` : '다음 시즌 초반에'} 제안할 수 있습니다. 지금은 조건만 미리 살펴볼 수 있어요.</div>
        )}

        {step === 'club' && (
          <fieldset className="bid-step" disabled={!open}>
            <div className="seg deal-mode">
              <button type="button" className={mode === 'buy' ? 'on' : ''} onClick={() => { setMode('buy'); reset() }}>✍️ 완전 이적</button>
              <button type="button" className={mode === 'loan' ? 'on' : ''} onClick={() => { setMode('loan'); reset() }}>🔁 임대 (이번 시즌 끝까지)</button>
            </div>
            {mode === 'buy' ? (
              <>
                <div className="bid-amount">
                  <span>{t.name}에 제시할 이적료</span>
                  <b><Money v={fee} /></b>
                  <em className={pct > 130 ? 'warn-text' : 'muted'}>선수 가치의 {pct}% · 이적 자금의 {cash > 0 ? Math.round((fee / cash) * 100) : '—'}%</em>
                </div>
                <input className="bid-range" type="range" min={0} max={Math.round(v * 25) / 10} step={0.1} value={fee} onChange={(e) => { setFee(Number(e.target.value)); reset() }} />
                <div className="bid-quick">
                  {[0.8, 0.9, 1, 1.1, 1.25].map((k) => <button type="button" key={k} className={Math.abs(fee - r1(v * k)) < 0.05 ? 'on' : ''} onClick={() => { setFee(r1(v * k)); reset() }}>{Math.round(k * 100)}%</button>)}
                  {clause && <button type="button" className="clause" onClick={() => { setFee(clause); setSwapId(''); reset() }}>🔓 바이아웃 {money(clause)}</button>}
                </div>
                {fee > cash && <p className="small bad-text">이적 자금({eurBrief(cash)})보다 많습니다. 합의해도 서명할 수 없어요.</p>}
                <button type="button" className={`bid-more ${more ? 'on' : ''}`} onClick={() => setMore(!more)}>🔄 우리 선수를 얹어 현금 줄이기 (맞교환) {more ? '▲' : '▼'}</button>
                {more && (
                  <div className="swap-grid">
                    <p className="small muted">{t.name}가 매긴 평가액만큼 현금을 덜 냅니다. 바이아웃은 현금만 됩니다.</p>
                    {swapList.map(({ x, c }) => (
                      <button type="button" key={x.id} className={`swap-card ${swapId === x.id ? 'on' : ''}`} onClick={() => { setSwapId(swapId === x.id ? '' : x.id); reset() }}>
                        <b>{x.name}</b><small>{x.role || x.pos} · {x.age}세 · {starText(abilityStars(x))}</small>
                        <em>{c ? <>평가액 <Money v={c.credit} /></> : '관심 없음'}</em>
                      </button>
                    ))}
                    {swap && <p className="small">현금 {money(fee)} + {swap.player.name} = 제안 총액 <b>{money(r1(fee + swap.credit))}</b> — {swap.note}</p>}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="bid-amount">
                  <span>임대료</span>
                  <b><Money v={loanFee} /></b>
                  <em className="muted">연봉 부담 {Math.round(share * 100)}% = {eur(r1(fullWage * share))}/년 (연봉 여유 {eurBrief(room)})</em>
                </div>
                <input className="bid-range" type="range" min={0} max={Math.max(1, Math.round(v * 3) / 10)} step={0.1} value={loanFee} onChange={(e) => { setLoanFee(Number(e.target.value)); reset() }} />
                <div className="bid-quick">
                  <span className="small muted">연봉 부담</span>
                  {[1, 0.75, 0.5].map((x) => <button type="button" key={x} className={share === x ? 'on' : ''} onClick={() => { setShare(x); reset() }}>{Math.round(x * 100)}%</button>)}
                </div>
                <button type="button" className={`bid-more ${opt ? 'on' : ''}`} onClick={() => { setOpt(!opt); reset() }}>✍️ 완전 영입 옵션 {opt ? '붙임 ✓' : '붙이기'} — 임대료 +20%, 시즌 중 {money(optionFee(v, 'in'))}에 완전 영입 가능</button>
                <p className="small muted">연봉을 적게 부담할수록 임대료를 더 요구합니다. 핵심·주전 선수는 임대해 주지 않습니다.</p>
              </>
            )}
            <button type="button" className="btn wide bid-go" disabled={!open || reply?.verdict === 'accept'} onClick={offer}>
              📨 {t.name}에 제안 보내기 · <Money v={mode === 'loan' ? loanFee : fee} />{talkCut > 0 && <small> (단장 양보 −{Math.round(talkCut * 100)}%)</small>}
            </button>
          </fieldset>
        )}

        {reply && step === 'club' && (
          <div className={`deal-reply ${reply.verdict}`}>
            <strong><Crest team={t} size={16} /> {t.name} 답변{reply.tries ? <span className="muted small"> · 협상 {reply.tries}/{PATIENCE}회</span> : null}</strong>
            <p>{reply.reason}</p>
            {agreed && (
              <button className="btn wide" onClick={() => setStep('terms')}>
                {reply.verdict === 'counter' ? <>↪ <Money v={reply.ask} />에 받아들이고 </> : '🤝 합의 — '}{reply.mode === 'loan' ? '임대 조건 확인으로' : '선수와 개인 조건으로'} →
              </button>
            )}
          </div>
        )}
        {step === 'club' && open && <DirectorTalk t={t} facts={facts} ask={ask} onReply={setReply} onCut={(c) => setTalkCut((x) => Math.min(0.08, x + c))} />}

        {step === 'terms' && reply && (
          <div className="bid-step">
            <p className="bid-agreed">🤝 {t.name}와 {reply.mode === 'loan' ? '임대료' : '이적료'} <b><Money v={cashFee} /></b>{reply.swapId ? ` + ${byName(reply.swapId)}` : ''}에 합의했습니다. <button className="linkish" onClick={() => setStep('club')}>← 다시 협상</button></p>
            {reply.mode === 'loan' ? (
              <>
                <dl className="bid-terms">
                  <div><dt>임대료</dt><dd><Money v={cashFee} /></dd></div>
                  <div><dt>연봉 부담</dt><dd>{Math.round(share * 100)}% · {eur(r1(fullWage * share))}/년</dd></div>
                  <div><dt>기간</dt><dd>{fmtDate(endOf(save.seasonNo || 1))}까지 (이번 시즌 끝)</dd></div>
                  {reply.option && <div><dt>완전 영입 옵션</dt><dd><Money v={reply.option} /></dd></div>}
                </dl>
                <button className="btn wide sign-btn" onClick={signLoan}>✒️ 임대 계약서에 서명</button>
              </>
            ) : (
              <>
                <p className="small muted">{p.name} 쪽 요구: 연봉 <b><Money v={wage} unit="/년" /></b>. 그대로 받거나, 선수와 직접 이야기해 연봉·기간을 조정할 수 있습니다.</p>
                <DealSummary fee={cashFee} cash={cash} wage={wage} room={room} years={years} setYears={setYears} age={p.age} />
                <div className="row bid-final">
                  <button className="btn ghost talk-start" onClick={() => setNego(true)}>🗣️ 선수와 연봉 협상</button>
                  <button className="btn sign-btn" onClick={() => signBuy(years)}>✒️ 요구 조건 그대로 서명</button>
                </div>
              </>
            )}
          </div>
        )}
        {nego && (
          <TalkRoom player={p} team={t} status={{}} topic="contract" totalRounds={totalRounds}
            deal={{ kind: 'sign', ask: wage, current: null, maxYears: p.age >= 31 ? 2 : 5 }}
            reason={`${myTeam.name}로 이적하는 개인 조건을 이야기하러 왔음 (구단 간 이적료는 합의됨)`}
            situation="이적 협상 중 — 두 구단이 이적료에 합의했고, 이제 연봉·계약 기간을 정하면 이적이 확정된다"
            onClose={() => setNego(false)}
            onFinish={(r) => {
              setNego(false)
              if (!r.deal) return
              const x = signBuy(r.deal.years, r.deal.wage)
              if (x?.ok && r.deal.raise) addPromise(p.id, { kind: 'raise', cond: 6.9, minApps: 10, target: r1(r.deal.wage * 1.25), made: save.round, text: `이번 시즌 활약(평균 평점 6.9·10경기 이상)하면 다음 시즌 €${r1(r.deal.wage * 1.25)}M으로 인상` })
            }} />
        )}
        {done && !done.ok && <p className="notice bad">{done.reason}</p>}
        {step === 'sign' && done?.ok && <p className="notice ok">{done.loan ? `🔁 임대 완료! 연봉 부담 ${eur(done.wage)}/년 · 시즌이 끝나면 ${ro(t.name)} 돌아갑니다` : `✍️ 영입 완료! 연봉 ${eur(done.wage)}/년`}</p>}
      </div>
      {ceremony && (
        <SigningCeremony player={p} from={t} to={myTeam} kind={ceremony.kind} terms={ceremony.terms} until={ceremony.until}
          onClose={() => { setCeremony(null); onClose() }} onSquad={() => { setCeremony(null); onClose(); navigate('/squad') }} />
      )}
    </div>
  )
}

/**
 * 상대 구단 단장과 대화 (AI): 수락·역제안·거절은 게임이 정하고, 단장은 그 결정을 자기 말로 전한다.
 * 설득력 있는 근거(후보 선수·계약 만료 임박·필요한 포지션 선수를 거래에 포함)를 대면 다음 제안 때 원하는 금액을 조금(최대 8%) 낮춰 준다.
 */
function DirectorTalk({ t, facts, ask, onReply, onCut }) {
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState([]) // { role: 'manager'|'club', text, mood?, cut? }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [walked, setWalked] = useState(false)
  const [fail, setFail] = useState(null) // 대답을 못 받았을 때 안내
  const turns = lines.filter((l) => l.role === 'manager').length
  const MAX = 8
  async function send(attach = false) {
    const message = input.trim()
    if (!message || busy || walked || turns >= MAX) return
    setBusy(true); setInput(''); setFail(null)
    const before = lines
    setLines([...before, { role: 'manager', text: message }])
    const r = attach ? ask() : null // 조건을 함께 내밀면 협상 1회로 센다
    if (r) onReply(r)
    const res = await sayToClub({ message, history: before.map(({ role, text }) => ({ role, text })), club: facts(r), fallback: r?.reason })
    if (res.failed) { setLines(before); setInput(message); setFail(talkFailText(res.reason)); setBusy(false); return } // 말은 돌려놓고, 대화 횟수는 안 쓴다
    setFail(null)
    if (res.concession > 0) onCut(res.concession / 100)
    if (res.walk) setWalked(true)
    setLines((ls) => [...ls, { role: 'club', text: res.reply, mood: res.mood, cut: res.concession, ai: res.ai }])
    setBusy(false)
  }
  if (!open) return <button className="btn wide ghost talk-start" onClick={() => setOpen(true)}>🗣️ {t.name} 단장과 직접 협상</button>
  return (
    <div className="director">
      <div className="dr-head"><Crest team={t} size={18} /> <b>{t.name} 단장</b><span className="muted small"> · {turns}/{MAX}</span></div>
      <div className="dr-log">
        {!lines.length && <p className="small muted">근거를 들어 설득해 보세요. 예: "이 선수는 계약이 1년 남았고 후보잖아요", "미드필더가 부족하시죠? 우리 선수를 얹을게요". 설득력 있으면 다음 제안 때 금액을 낮춰 줍니다.</p>}
        {lines.map((l, i) => (
          <p key={i} className={`dr-line ${l.role}`}>
            {l.role === 'club' && <em>{l.mood}</em>}{l.text}
            {l.cut > 0 && <span className="dr-cut">양보 −{l.cut}%</span>}
          </p>
        ))}
        {busy && <p className="dr-line club muted">…</p>}
        {walked && <p className="small bad-text">단장이 대화를 접었습니다.</p>}
        {fail && <p className="talk-fail small">📶 {fail}. 보낸 말은 입력칸에 돌려놨습니다 — 다시 보내세요 (대화 횟수는 쓰지 않았습니다).</p>}
      </div>
      <div className="dr-input">
        <input value={input} maxLength={250} placeholder="단장에게 할 말" disabled={walked || turns >= MAX} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send(false)} />
      </div>
      <div className="dr-send">
        <button className="btn small ghost" disabled={busy || walked || !input.trim() || turns >= MAX} onClick={() => send(false)}>💬 말로만 설득 <small>횟수 안 씀</small></button>
        <button className="btn small" disabled={busy || walked || !input.trim() || turns >= MAX} onClick={() => send(true)}>📨 말 + 위 조건으로 정식 제안 <small>협상 1회 ({PATIENCE}회 중)</small></button>
      </div>
    </div>
  )
}

/** 화면 위 '보는 법' 안내 (접었다 폈다) */
export function Guide({ items, title = '❓ 보는 법' }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`guide ${open ? 'open' : ''}`}>
      <button className="guide-head" onClick={() => setOpen(!open)}>{title} <span>{open ? '접기 ▲' : '펼치기 ▼'}</span></button>
      {open && <dl>{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    </div>
  )
}
