import { eurBrief as eur, fxState } from '../game/finance.js'
// 연봉 협상 카드: 반올림하지 않고 소수 첫째 자리까지 (€18.9M을 €19M으로 보이면 대사 속 금액과 달라 보였다)
const dEur = (v) => (fxState().mode === 'krw' ? eur(v) : `€${Math.round(v * 10) / 10}M`)
// FM식 면담실: 왼쪽(또는 위) 선수 프로필 · 관계 기록, 가운데 대화 기록, 아래 답변 선택지와 직접 입력
import MoneyInput from './MoneyInput.jsx'
import { abilityStars, starText } from './Stars.jsx'
import { useEffect, useRef, useState } from 'react'
import { Kit, Flag } from './Badges.jsx'
import { fetchProfile } from '../game/wiki.js'
import { MAX_TURNS, OUTCOME_LABEL, contextOf, dealFloor, parseOffer, rankOf, sayToPlayer, startTrust, talkFailText } from '../game/aiTalk.js'
import { TOPICS, relOf } from '../game/relations.js'
import { personality, personalityText } from '../game/speech.js'
import { moraleLabel } from '../game/season.js'
import { playerOvr, useGame } from '../store.jsx'

const Bar = ({ value, tone }) => <span className={`tr-bar ${tone}`}><i style={{ width: `${Math.max(2, value)}%` }} /></span>
const toneOf = (v) => (v >= 60 ? 'hi' : v >= 35 ? 'mid' : 'lo')

export default function TalkRoom({ player, team, status, reason, situation, topic = 'general', wage = null, totalRounds = 38, deal = null, onFinish, onClose }) {
  const st = status || {}
  const T = TOPICS[topic] || TOPICS.general
  const game = useGame()
  // 선수가 알고 있을 이번 시즌 상황 (면담을 여는 순간 기준으로 한 번)
  const [context] = useState(() => { try { return contextOf(player, team, { save: game?.save, standings: game?.standings, totalRounds, leagueId: game?.data?.leagueId }) } catch { return '' } })
  const rel = relOf(st)
  const trust0 = startTrust(st)
  const [trust, setTrust] = useState(trust0)
  const [lines, setLines] = useState([]) // { role, text, mood?, delta? }
  const [busy, setBusy] = useState(true)
  const [input, setInput] = useState('')
  const [outcome, setOutcome] = useState(null)
  const [ai, setAi] = useState(true)
  const [photo, setPhoto] = useState(null)
  const logRef = useRef(null)
  const turns = lines.filter((l) => l.role === 'manager').length
  // 연봉 협상: 내가 내미는 조건 · 선수 역제안
  const [offer, setOffer] = useState(deal ? { wage: Math.round(deal.ask * 0.9 * 10) / 10, years: Math.min(3, deal.maxYears), raise: false } : null)
  const [counter, setCounter] = useState(null)
  const [fail, setFail] = useState(null) // 대답을 못 받은 말 { message, intent, withOffer, reason, count }
  const [dealOpen, setDealOpen] = useState(true) // 조건 입력칸 펼침 — 제안을 보내면 접어서 대화가 보이게
  const maxTurns = deal ? MAX_TURNS + 4 : MAX_TURNS
  const rank = rankOf(player, team)
  const [face, mLabel] = moraleLabel(st.morale)

  useEffect(() => { fetchProfile(player).then((p) => p?.photo && setPhoto(p.photo)).catch(() => {}) }, [player.id])
  const opened = useRef(false) // 첫인사는 한 번만 (개발 모드에서 효과가 두 번 돌면 서버에 두 번 묻고 첫인사가 두 줄 나왔다)
  useEffect(() => { if (opened.current) return; opened.current = true; talk('(면담이 시작됐다. 네가 먼저 하고 싶은 말을 꺼내라)', null, true) }, [])
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }) }, [lines.length, busy])

  async function talk(message, intent, opening = false, withOffer = null, simple = false) {
    if (outcome) return
    setBusy(true)
    const before = lines
    const withMine = opening ? before : [...before, { role: 'manager', text: message }]
    setLines(withMine)
    let r = await sayToPlayer({ player, team, status: st, message, intent, history: before.filter((l) => l.role !== 'system').map(({ role, text }) => ({ role, text })), trust, reason, situation, context, topic, wage, deal, offer: withOffer, simple })
    if (r.failed) {
      // 대답을 못 받음: 내 말은 지우고 입력칸에 돌려놓는다 — 발언 횟수·신뢰는 그대로
      setLines(before)
      setInput(message.startsWith('제안: ') ? '' : message)
      setFail((f) => ({ message, intent, withOffer, reason: r.reason, count: (f?.message === message ? f.count : 0) + 1 }))
      setBusy(false)
      return
    }
    if (!opening) setFail(null) // 늦게 도착한 첫인사가 실패 안내를 지우지 않게
    // 계약 수락은 게임이 다시 확인: 하한 밑이면 '수락'을 역제안으로 바꾼다 (말로 연봉을 후려치는 것 방지)
    //   예전엔 이 안내를 선수 대사 끝에 붙여서 "긍정적으로 검토하겠다 …다만 12.7M 밑으론 안 된다"처럼 앞뒤가 안 맞았다 → 안내 줄로 따로
    let note = null
    if (deal && r.outcome === 'sign') {
      const floor = dealFloor(player, deal, withOffer, trust)
      if (!withOffer || withOffer.wage < floor) {
        r = { ...r, outcome: 'counter', counterWage: floor, counterYears: withOffer?.years ?? 3, end: false }
        note = !withOffer
          ? `계약 조건(연봉·기간)이 없어 서명으로 이어지지 않았습니다. 금액을 말하거나 아래 칸에서 제안하세요. 이 선수가 받아들이는 최소 연봉은 €${floor}M입니다.`
          : `제안한 €${withOffer.wage}M은 이 선수가 받아들이는 최소 연봉 €${floor}M보다 낮아 서명으로 이어지지 않았습니다.${withOffer.raise ? '' : ' 활약 시 인상 약속을 걸면 최소 연봉이 낮아질 수 있습니다(신뢰 50 이상).'}`
      }
    }
    if (deal && r.outcome === 'counter') {
      const floor = dealFloor(player, deal, withOffer, trust)
      const cw = Math.round(Math.min(deal.ask * 1.25, Math.max(floor, r.counterWage || deal.ask)) * 10) / 10
      setCounter({ wage: cw, years: Math.min(deal.maxYears, r.counterYears || withOffer?.years || 3), raise: !!withOffer?.raise })
      // 선수가 말한 금액이 최소 연봉보다 낮으면 카드(서명 조건)와 대사가 엇갈린다 → 왜 다른지 한 줄로 밝힌다
      if (!note && r.counterWage && Math.abs(r.counterWage - cw) >= 0.1) note = `선수가 말한 €${r.counterWage}M은 이 선수가 받아들이는 최소 연봉보다 낮아, 실제 서명 조건(역제안)은 €${cw}M · ${Math.min(deal.maxYears, r.counterYears || withOffer?.years || 3)}년입니다.`
    }
    setAi(r.ai)
    const delta = opening ? 0 : r.trustDelta
    const nextTrust = Math.max(0, Math.min(100, trust + delta))
    setTrust(nextTrust)
    // 따옴표 벗기기: '"…네." (별 감흥 없음)'처럼 뒤에 괄호 설명이 붙어도 가운데 따옴표가 남지 않게
    const said = String(r.reply).trim().replace(/^["“”']+/, '').replace(/["“”']+(\s*\([^)]*\))?\s*$/, '$1')
    const next = [...withMine, { role: 'player', text: said, mood: r.mood, delta: opening ? null : delta }, ...(note ? [{ role: 'system', text: `📋 ${note}` }] : [])]
    setLines(next)
    const mTurns = next.filter((l) => l.role === 'manager').length
    if (deal && r.outcome === 'sign') { setOutcome({ outcome: 'sign', deal: withOffer, trustStart: trust0, trustEnd: nextTrust, lines: next, ai: r.ai, topic, totalRounds }); setBusy(false); return }
    if (deal && r.outcome === 'counter' && mTurns < maxTurns) { setBusy(false); return } // 역제안: 협상 계속
    if (!opening && (r.outcome !== 'none' || r.end || mTurns >= maxTurns)) {
      setOutcome({ outcome: r.outcome === 'none' ? (nextTrust >= trust0 + 8 ? 'resolved' : nextTrust <= trust0 - 8 ? 'rejected' : 'none') : r.outcome, trustStart: trust0, trustEnd: nextTrust, lines: next, ai: r.ai, topic, totalRounds })
    }
    setBusy(false)
  }

  // 연봉 협상 중 채팅에 금액·기간·인상 약속이 있으면 그 조건을 계약 제안으로 읽어 제안 칸에도 반영한다
  const send = () => {
    const t = input.trim()
    if (!t || busy) return
    setInput('')
    const parsed = deal ? parseOffer(t, offer || {}, deal.maxYears) : null
    if (parsed) { setOffer(parsed); setCounter(null) }
    talk(t, parsed ? 'offer' : null, false, parsed)
  }
  const propose = () => { if (busy || !offer) return; setCounter(null); setDealOpen(false); talk(`제안: 연봉 €${offer.wage}M/년, ${offer.years}년 계약${offer.raise ? '. 이번 시즌 활약하면(평균 평점 6.9 이상) 다음 시즌에 연봉을 25% 올려 주겠다고 약속하겠다' : ''}.`, 'offer', false, offer) }
  // 선수 역제안을 그대로 받아들이면 바로 합의
  const acceptCounter = () => setOutcome({ outcome: 'sign', deal: counter, trustStart: trust0, trustEnd: trust, lines: [...lines, { role: 'manager', text: `좋다. €${counter.wage}M · ${counter.years}년으로 하자.` }], ai, topic, totalRounds })
  const quit = () => setOutcome({ outcome: turns ? 'none' : 'none', trustStart: trust0, trustEnd: trust, lines, ai, topic, totalRounds })
  const res = outcome && OUTCOME_LABEL[outcome.outcome]

  return (
    <div className="tr-wrap" role="dialog" aria-label={`${player.name} 면담`}>
      <div className="tr-panel">
        <header className="tr-head">
          <span className="tr-topic">{T.icon} {T.label} 면담</span>
          <span className="muted small">남은 발언 {Math.max(0, maxTurns - turns)}{import.meta.env.DEV && <em className="dev-only"> · {ai ? 'AI' : '규칙'}</em>}</span>
          {!turns && !outcome && <button className="tr-x" onClick={onClose} aria-label="닫기">✕</button>}
        </header>

        <div className="tr-body">
          <aside className="tr-profile">
            <div className="tr-id">
              {photo ? <img className="tr-photo" src={photo} alt="" /> : <span className="tr-kit"><Kit color={team.color} number={player.number} size={54} /></span>}
              <div>
                <strong>{player.name}</strong>
                <span className="muted small"><Flag nation={player.nation} size={12} /> {player.age}세 · {player.role || player.pos} · 능력 {starText(abilityStars(player))}</span>
                <span className="muted small">{rank.text}</span>
              </div>
            </div>
            <dl className="tr-stats">
              <dt>사기</dt><dd><Bar value={st.morale ?? 60} tone={toneOf(st.morale ?? 60)} /> {face} {mLabel}</dd>
              <dt>감독 신뢰</dt><dd><Bar value={trust} tone={toneOf(trust)} /> {trust}{trust !== trust0 && <em className={trust > trust0 ? 'up' : 'down'}> {trust > trust0 ? '+' : ''}{trust - trust0}</em>}</dd>
              <dt>요구</dt><dd>{T.demand}</dd>
              <dt>약속</dt><dd>지킴 {rel.kept} · <span className={rel.broken ? 'bad-text' : ''}>어김 {rel.broken}</span>{rel.promises.length > 0 && <small className="muted"> · 진행 중: {rel.promises.map((p) => p.text).join(', ')}</small>}</dd>
              <dt>성격</dt><dd className="tr-pers">{personalityText(personality(player)).map((x) => <span key={x}>{x}</span>)}</dd>
            </dl>
            {reason && <p className="tr-reason small">{reason}</p>}
          </aside>

          <section className="tr-chat">
            <div className="tr-log" ref={logRef}>
              {lines.map((l, i) => (
                <div key={i} className={`tr-msg ${l.role}`}>
                  <span className="tr-who">{l.role === 'manager' ? '감독' : l.role === 'system' ? '안내' : player.name.split(' ').at(-1)}{l.mood && <em> · {l.mood}</em>}</span>
                  <p>{l.text}</p>
                  {l.delta !== null && l.delta !== undefined && l.delta !== 0 && <span className={`tr-delta ${l.delta > 0 ? 'up' : 'down'}`}>신뢰 {l.delta > 0 ? '+' : ''}{l.delta}</span>}
                </div>
              ))}
              {fail && !busy && (
                <div className="tr-fail">
                  <p>📶 {talkFailText(fail.reason)}. 보낸 말은 입력칸에 돌려놨습니다 — <b>발언 횟수·신뢰는 그대로</b>입니다.</p>
                  <span>
                    <button className="btn small" onClick={() => { setInput(''); talk(fail.message, fail.intent, false, fail.withOffer) }}>↻ 다시 보내기</button>
                    {fail.count >= 2 && <button className="btn small ghost" onClick={() => { setInput(''); talk(fail.message, fail.intent, false, fail.withOffer, true) }}>짧게 대답 듣기</button>}
                  </span>
                </div>
              )}
              {busy && <div className="tr-msg player typing"><span className="tr-who">{player.name.split(' ').at(-1)}</span><p><i /><i /><i /></p></div>}
            </div>

            {!outcome ? (
              <div className="tr-answers">
                {deal && offer && (
                  <div className={`deal-panel ${dealOpen ? '' : 'folded'}`}>
                    {/* 계약 조건을 숫자 카드로: 선수 희망 · 내 제안 · 선수 역제안 */}
                    <button type="button" className="dp-toggle" onClick={() => setDealOpen(!dealOpen)}>
                      <span>📝 계약 조건</span>
                      <small>희망 <b>{dEur(deal.ask)}</b> · 내 제안 <b>{dEur(offer.wage)} · {offer.years}년</b>{counter ? <> · 역제안 <b className="dp-cnt">{dEur(counter.wage)} · {counter.years}년</b></> : null}</small>
                      <em>{dealOpen ? '접기 ▲' : '조건 바꾸기 ▼'}</em>
                    </button>
                    {dealOpen && <>
                    <div className="dp-terms">
                      <div className="dp-term ask"><span>선수 희망</span><b>{dEur(deal.ask)}</b><small>/년 · 최대 {deal.maxYears}년</small>{deal.current ? <em>지금 {dEur(deal.current)}</em> : null}</div>
                      <div className={`dp-term mine ${offer.wage >= deal.ask ? 'ok' : offer.wage >= deal.ask * 0.85 ? 'mid' : 'low'}`}><span>내 제안</span><b>{dEur(offer.wage)}</b><small>/년 · {offer.years}년</small><em>희망의 {Math.round((offer.wage / deal.ask) * 100)}%</em></div>
                      {counter && <div className="dp-term counter"><span>선수 역제안</span><b>{dEur(counter.wage)}</b><small>/년 · {counter.years}년</small><em>이 조건이면 서명</em></div>}
                    </div>
                    <div className="dp-row">
                      <label>연봉 <MoneyInput value={offer.wage} min={0.1} onChange={(w) => setOffer({ ...offer, wage: w })} /> /년</label>
                    </div>
                    <div className="dp-row dp-years">
                      <span>기간</span>
                      <div className="seg small">{Array.from({ length: deal.maxYears }, (_, i) => i + 1).map((y) => <button key={y} type="button" className={offer.years === y ? 'on' : ''} onClick={() => setOffer({ ...offer, years: y })}>{y}년</button>)}</div>
                    </div>
                    <label className="dp-check"><input type="checkbox" checked={offer.raise} onChange={(e) => setOffer({ ...offer, raise: e.target.checked })} /> 활약하면 다음 시즌 25% 인상 약속 <small className="muted">(신뢰 50 이상이면 최소 연봉이 낮아짐)</small></label>
                    </>}
                    <div className="dp-row">
                      <button className="btn small" disabled={busy} onClick={propose}>📝 이 조건 제안</button>
                      {counter && <button className="btn small ghost" disabled={busy} onClick={acceptCounter}>🤝 역제안 수락</button>}
                    </div>
                  </div>
                )}
                {!deal && <ul>
                  {T.options.map(([intent, text, tone]) => (
                    <li key={intent}><button disabled={busy} onClick={() => talk(text, intent)}><span className="tr-tone">{tone}</span>{text}</button></li>
                  ))}
                </ul>}
                <div className="tr-input">
                  <input value={input} maxLength={150} disabled={busy} placeholder="직접 말하기 (구체적일수록 선수가 진지하게 받아들입니다)" onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
                  <button className="btn small" disabled={busy || !input.trim()} onClick={send}>말하기</button>
                </div>
                <button className="tr-end" disabled={busy || !lines.length} onClick={quit}>면담 끝내기</button>
              </div>
            ) : (
              <div className="tr-result">
                <strong>{res[0]} {res[1]}</strong>
                <span>감독 신뢰 {outcome.trustStart} → {outcome.trustEnd}</span>
                {outcome.outcome.startsWith('promise_') && <span className="small warn-text">⚠️ 약속은 자동으로 확인됩니다. 지키지 않으면 신뢰와 사기가 크게 떨어집니다.</span>}
                {outcome.outcome === 'promise_contract' && <span className="small">👉 선수 상세 → 계약에서 5라운드 안에 재계약(연봉 인상)을 제안하세요.</span>}
                {outcome.deal && <span className="small good-text">✍️ 연봉 €{outcome.deal.wage}M/년 · {outcome.deal.years}년{outcome.deal.raise ? ' · 활약 시 다음 시즌 25% 인상 약속 (시즌 끝에 자동 확인)' : ''}</span>}
                <button className="btn wide" onClick={() => onFinish(outcome)}>확인</button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
