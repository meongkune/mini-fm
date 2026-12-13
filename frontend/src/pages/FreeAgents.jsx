// FA 시장: 방출·계약 만료 선수 (소속 구단 없음). 연봉·기간을 제시하면 선수가 판단한다
import Stars, { abilityStars, starText } from '../components/Stars.jsx'
import { useEffect, useMemo, useState } from 'react'
import { loadSeasonFile } from '../api.js'
import { Flag } from '../components/Badges.jsx'
import { ROSTER_MAX, eur } from '../game/finance.js'
import { potentialStars } from '../game/trade.js'
import { playerOvr, useGame } from '../store.jsx'
import SigningCeremony from '../components/SigningCeremony.jsx'

const POS = ['전체', 'GK', 'DF', 'MF', 'FW']
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n)

export default function FreeAgents() {
  const { myTeam, save, teams, wageFor, offerFA, faPreview, transferFunds } = useGame()
  const [pos, setPos] = useState('전체')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState(null)

  // 이미 어느 구단에 있는 선수는 제외
  const taken = useMemo(() => new Set(teams.flatMap((t) => t.players.map((p) => p.id))), [teams])
  const pool = useMemo(() => {
    const base = save.released || []
    return base.filter((p) => !taken.has(p.id) && (pos === '전체' || p.pos === pos) && (!q || `${p.name} ${p.nameEn || ''} ${p.lastClub || ''}`.toLowerCase().includes(q.toLowerCase())))
      .sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 80)
  }, [save.released, taken, pos, q])

  if (!myTeam) return null
  return (
    <>
      <div className="row between" style={{ marginBottom: 8 }}>
        <div className="seg small inline">
          <button className="on">방출·계약 만료 {(save.released || []).filter((p) => !taken.has(p.id)).length}</button>
        </div>
        <span className="muted small">로스터 {myTeam.players.length}/{ROSTER_MAX}</span>
      </div>
      <div className="filters">
        <input className="search" placeholder="이름·소속 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <span />
      </div>
      <div className="chips-scroll">
        {POS.map((x) => <button key={x} className={`chip ${pos === x ? 'on' : ''}`} onClick={() => setPos(x)}>{x}</button>)}
      </div>
      <p className="small muted" style={{ margin: '0 0 8px' }}>소속 구단이 없는 선수(방출·계약 만료)는 이적료 없이 연봉·계약금만으로 데려올 수 있습니다. K리그 등 다른 리그 선수는 '영입' 탭에서 이적료로 데려오세요.</p>
      {(
        <div className="card flush">
          <ul className="mk">
            {pool.map((p) => (
              <li key={p.id}>
                <button className="mk-row" onClick={() => setPick(p)}>
                  <span className="lu-pos">{p.role || p.pos}</span>
                  <span className="mk-name"><strong><Flag nation={p.nation} size={14} /> {p.name}</strong><small>{p.age}세 · {p.lastClub || (p.from ? `전 소속 ${teams.find((t) => t.id === p.from)?.name || p.from}` : 'FA')}{p.posGuess ? ' · 포지션 추정' : ''}</small></span>
                  <span className="mk-pot">{stars(potentialStars(p))}</span>
                  <span className="mk-ovr"><Stars value={abilityStars(p)} compact /></span>
                  <span className="mk-val">{eur(wageFor(p) * 1.1)}/년</span>
                </button>
              </li>
            ))}
            {pool.length === 0 && <li className="muted small" style={{ padding: 12 }}>조건에 맞는 선수가 없습니다.</li>}
          </ul>
        </div>
      )}
      {pick && <OfferSheet player={pick} ask={wageFor(pick) * 1.1} onClose={() => setPick(null)} offerFA={offerFA} preview={faPreview} cash={transferFunds} myTeam={myTeam} seasonNo={save.seasonNo || 1} />}
    </>
  )
}

function OfferSheet({ player, ask, onClose, offerFA, preview, cash, myTeam, seasonNo }) {
  const [cer, setCer] = useState(false) // 서명 연출
  const [pct, setPct] = useState(100)
  const [years, setYears] = useState(player.age >= 32 ? 1 : 3)
  const [res, setRes] = useState(null)
  const wage = Math.round(ask * pct) / 100
  const pv = preview(player, wage)
  const fee = Math.round(wage * 0.5 * 10) / 10
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h3>{player.name} 영입 제안</h3><button className="btn ghost small" onClick={onClose}>닫기</button></div>
        <p className="small muted" style={{ marginTop: 0 }}>{player.nameEn && player.nameEn !== player.name ? `${player.nameEn} · ` : ''}{player.age}세 · {player.role || player.pos} · 능력 {starText(abilityStars(player))} · {player.lastClub || 'FA'}</p>
        <label className="offer-slider"><span>연봉 {eur(wage)}/년 <em className="muted">(요구 수준의 {pct}%)</em></span>
          <input type="range" min={60} max={180} step={5} value={pct} onChange={(e) => { setPct(Number(e.target.value)); setRes(null) }} />
        </label>
        <div className="row">
          <span className="small">계약 기간</span>
          <select value={years} onChange={(e) => { setYears(Number(e.target.value)); setRes(null) }}>
            {[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}년</option>)}
          </select>
          <span className="small muted">계약금 {eur(Math.round(wage * 0.5 * 10) / 10)}</span>
        </div>
        {pv && !res?.ok && (
          <ul className="offer-warn">
            <li className={cash < fee ? 'bad' : ''}>💰 보유 현금 {eur(cash)} · 계약금 {eur(fee)}{cash < fee ? ' — 부족!' : ''}</li>
            <li className={wage > pv.topWage ? 'bad' : ''}>📊 팀 최고 연봉 {eur(pv.topWage)} ({pv.topName.split(' ').at(-1)}){wage > pv.topWage ? ' — 이보다 많이 주면 임금 체계가 무너집니다' : ''}</li>
            {pv.jealous.length > 0 && <li className="bad">😤 이 선수보다 잘하는데 덜 받게 되는 선수 {pv.jealous.length}명이 반발할 수 있습니다</li>}
            {pv.overpay >= 1.6 && <li className="bad">📰 요구액의 {Math.round(pv.overpay * 100)}% — 언론·팬이 과다 지출이라고 비판합니다</li>}
            <li className={pv.newBill > pv.income ? 'bad' : ''}>🧾 주급 총액 {eur(pv.bill)} → {eur(pv.newBill)} / 시즌 수입 {eur(pv.income)}{pv.newBill > pv.income ? ' — 적자 구조' : ''}</li>
          </ul>
        )}
        {res && <p className={`notice ${res.ok ? 'ok' : 'bad'}`}>{res.ok ? '✍️ ' : ''}{res.reason}</p>}
        {res?.ok && res.fallout?.length > 0 && <ul className="offer-warn">{res.fallout.map((f) => <li key={f} className="bad">⚠️ {f}</li>)}</ul>}
        {!res?.ok && <button className="btn wide" onClick={() => { const r = offerFA(player, years, wage); setRes(r); if (r?.ok) setCer(true) }}>제안하기</button>}
        {res?.ok && <button className="btn wide" onClick={onClose}>확인</button>}
      </div>
      {cer && <SigningCeremony player={player} to={myTeam} kind="free" until={seasonNo + years - 1} terms={[['연봉', `${eur(wage)}/년`], ['계약금', eur(fee)]]} onClose={() => setCer(false)} />}
    </div>
  )
}
