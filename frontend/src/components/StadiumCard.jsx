// 구단 화면의 '홈구장' 카드: 3D 경기장 + 지금 숫자(좌석·팬 수요·관중·기금) + 구장이 수입에 주는 영향 + 증축·보수.
import { Suspense, lazy, useState } from 'react'
import { useGame } from '../store.jsx'
import { eur, gateModel } from '../game/finance.js'
import { SIDES, condK, crowdOf, fullSeatsOf, opsK, repairCost, seatsBySide, sponsorK, stadiumModel, tvK, upgradesOf, PER_TIER, sideKind } from '../game/stadium.js'

const Stadium3D = lazy(() => import('./Stadium3D.jsx'))
// 구장 등급: 다 지었을 때 좌석 기준
const GRADES = [[15000, '동네 구장'], [25000, '지역 구장'], [40000, '중형 구장'], [55000, '대형 구장'], [Infinity, '명문 구장']]
const pctText = (k) => `${k >= 1 ? '+' : '−'}${Math.round(Math.abs(k - 1) * 100)}%`

export default function StadiumCard() {
  const { myTeam, save, venueOf, buildStadium, repairStadium, totalRounds } = useGame()
  const [night, setNight] = useState(false)
  const [big, setBig] = useState(false)
  const [pick, setPick] = useState(null)
  const [msg, setMsg] = useState(null)
  const [showBuild, setShowBuild] = useState(true)
  const [ghostKey, setGhostKey] = useState(null) // 3D에 완공 모습 미리보기
  if (!myTeam) return null
  const v = venueOf(myTeam.id) || { name: '홈구장', cap: 20000 }
  const sd = save.stadium
  const own = sd && !sd.real // 직접 키우는 구장 (새 게임)
  const fans = save.fans ?? 60
  const f = save.finance
  const g = f ? gateModel(f, fans, save) : { att: v.rate ?? 0.8, revenueK: 1 }
  const cw = own ? crowdOf(sd, g.att) : null
  const cap = own ? cw.seats : v.cap || 20000
  const crowd = own ? cw.crowd : Math.round(cap * Math.min(1, g.att))
  const fill = cap ? crowd / cap : 0
  const model = stadiumModel(save, cap)
  const seats = seatsBySide(model, cap)
  const side = pick && SIDES.find(([k]) => k === pick)
  const st = side && model.stands[pick]
  // 관중 한 명이 홈경기 한 번에 내는 돈 (€M) — 증축하면 얼마나 더 버는지 보여 주려고
  const perHead = own && f && g.att > 0 ? (((f.base || 40) * 0.3) / ((totalRounds || 38) / 2)) * g.revenueK / (sd.ref * g.att) : 0
  const ups = own ? upgradesOf(sd) : []
  const money = (f?.cash || 0) + (sd?.fund || 0)
  const act = (r) => { setMsg(r); setGhostKey(null); setTimeout(() => setMsg(null), 3500) }
  const ghost = ups.find((u) => u.key === ghostKey) || null
  const grade = GRADES.find(([n]) => fullSeatsOf(model.real ? { ...model, real: true, ref: cap } : model) < n) || GRADES.at(-1)
  const pickStand = (k) => { setPick(k); const u = ups.find((x) => x.side === k && x.ok); setGhostKey(u ? u.key : null) }

  // 공사 한 줄: 비용·기간·효과(+벌 수 있는 돈) · 👁 미리보기 · 착공
  const Row = ({ u }) => {
    const afford = money >= u.cost
    const gain = u.kind === 'tier' ? Math.max(0, Math.min(cw.demand, cw.seats + PER_TIER[sideKind(u.side)]) - cw.crowd) : 0
    const on = ghostKey === u.key
    return (
      <li className={`${!u.ok || !afford ? 'off' : ''} ${on ? 'on' : ''}`}>
        <div className="sb-main">
          <b>{u.title}</b>
          <small>{u.what}</small>
          {u.kind === 'tier' && <small className={gain ? 'good-text' : 'muted'}>{gain ? `지금 수요면 홈경기마다 +${gain.toLocaleString()}명 · 시즌 관중 수입 +${eur(gain * perHead * ((totalRounds || 38) / 2))}` : '지금은 좌석이 남아 관중이 늘지 않습니다'}</small>}
        </div>
        <div className="sb-side">
          <b>{eur(u.cost)}</b>
          <small>{u.rounds}라운드</small>
          <span className="sb-btns">
            <button type="button" className={`btn small ghost sb-eye ${on ? 'on' : ''}`} title="3D에서 완공 모습 미리보기" onClick={() => setGhostKey(on ? null : u.key)}>👁</button>
            <button type="button" className="btn small" disabled={!u.ok || !afford} title={!u.ok ? u.why : !afford ? '돈이 모자랍니다' : ''} onClick={() => act(buildStadium(u.key))}>{!u.ok ? '공사 중' : afford ? '착공' : '돈 부족'}</button>
          </span>
        </div>
      </li>
    )
  }

  return (
    <div className={`card std-card ${big ? 'big' : ''}`}>
      <div className="std-head">
        <h3>🏟️ {v.name} <span className={`std-grade g${GRADES.indexOf(grade)}`}>{grade[1]}</span></h3>
        <div className="std-btns">
          <button type="button" className={`chip ${night ? 'on' : ''}`} onClick={() => setNight((x) => !x)}>{night ? '🌙 야간 경기' : '☀️ 낮 경기'}</button>
          <button type="button" className="chip" onClick={() => setBig((x) => !x)}>{big ? '✕ 닫기' : '⛶ 크게'}</button>
        </div>
      </div>
      <div className="std-stats">
        <span><small>좌석</small><b>{cap.toLocaleString()}석</b>{own && fullSeatsOf(sd) > cap && <em>공사 끝나면 {fullSeatsOf(sd).toLocaleString()}석</em>}</span>
        {own && <span className={cw.sellout ? 'bad' : ''}><small>오고 싶은 팬</small><b>{cw.demand.toLocaleString()}명</b><em>{cw.sellout ? `${(cw.demand - cw.seats).toLocaleString()}명이 표를 못 구함` : '좌석이 남음'}</em></span>}
        <span className={fill >= 0.9 ? 'good' : fill < 0.65 ? 'bad' : ''}><small>다음 홈경기 관중</small><b>{crowd.toLocaleString()}명</b><em>{own && cw.sellout ? '매진' : `${Math.round(fill * 100)}% 참`}</em></span>
        {own && <span className="money"><small>구장 기금</small><b>{eur(sd.fund || 0)}</b><em>구장 공사에만 · 모자라면 현금</em></span>}
      </div>
      <div className="std-view">
        <Suspense fallback={<div className="std3d-canvas std-loading">경기장 불러오는 중…</div>}>
          <Stadium3D model={model} rate={fill} color={myTeam.color} color2={myTeam.alt || '#ffffff'} name={v.name} cap={cap} fans={fans} night={night} selected={pick} onPick={pickStand} ghost={ghost} />
        </Suspense>
        <p className="std-tip">{ghost ? `👁 미리보기: ${ghost.title} (파란 부분)` : '끌어서 돌리기 · 두 손가락(휠)으로 확대 · 스탠드를 누르면 정보'}</p>
      </div>
      {st ? (
        <div className="std-pick">
          <b>{side[1]}</b>
          {st.tiers ? <span>{st.tiers}층 · {st.roof ? '지붕 있음' : '지붕 없음'} · 약 {seats[pick].toLocaleString()}석</span> : <span>아직 스탠드가 없는 빈 땅 — 새로 지으면 {PER_TIER[sideKind(pick)].toLocaleString()}석</span>}
          {st.tiers > 0 && <span>다음 홈경기 이 스탠드 약 <b>{Math.round(seats[pick] * Math.min(1, fill)).toLocaleString()}명</b></span>}
          <button type="button" className="btn small ghost" onClick={() => { setPick(null); setGhostKey(null) }}>닫기</button>
          {own && ups.some((u) => u.side === pick) && <ul className="std-pick-ups">{ups.filter((u) => u.side === pick).map((u) => <Row key={u.key} u={u} />)}</ul>}
          {own && !ups.some((u) => u.side === pick) && <small className="muted">이 스탠드는 다 지었습니다 (3층·지붕).</small>}
        </div>
      ) : (
        <p className="small muted std-why">
          {own
            ? <>관중 = 오고 싶은 팬과 좌석 중 적은 쪽. 오고 싶은 팬은 <b>티켓 가격</b>·<b>팬 민심</b>({Math.round(fans)})·성적·지붕·구장 상태로 정해집니다. 표를 못 구한 팬이 많으면 증축할 때입니다.</>
            : <>관중석에 찬 사람 수 = 예상 관중률({Math.round(fill * 100)}%). 티켓 가격·팬 민심({Math.round(fans)})·최근 성적으로 정해지고 아래 '티켓 가격'에서 바꿀 수 있습니다.</>}
          {fans >= 60 ? ' 민심이 높아 지붕에 응원 깃발이 걸렸습니다.' : fans < 20 ? ' 민심이 바닥이라 골대 뒤에 시위 현수막이 걸렸습니다.' : ''}
        </p>
      )}

      {!own && sd?.real && <p className="small muted std-why">이 게임은 실제 구장 그대로 이어 갑니다. 작은 구장에서 시작해 직접 키우는 방식은 새 게임부터 적용됩니다.</p>}

      {own && (
        <>
          <div className="std-fx">
            <small>구장이 수입에 주는 영향</small>
            <span className={cw.k < 0.999 ? 'down' : ''} title="실제 구장 크기만큼 지었을 때와 비교">관중 수입 {cw.k < 0.999 ? `${pctText(cw.k)} (좌석 부족)` : '최대'}</span>
            <span className={tvK(sd) < 1 ? 'down' : ''}>중계권 {tvK(sd) < 1 ? `${pctText(tvK(sd))} (조명 ${sd.lights}기 — 야간 중계 제한)` : '정상'}</span>
            <span className={sponsorK(sd) > 1 ? 'up' : ''}>스폰서 {sponsorK(sd) > 1 ? '+4% (전광판)' : '전광판 없음'}</span>
            <span className={opsK(sd) < 1 ? 'up' : 'down'}>운영비 {pctText(opsK(sd))} (구장 크기)</span>
          </div>

          <div className="std-cond">
            <div><small>구장 상태</small><b className={sd.cond < 60 ? 'bad-text' : sd.cond < 80 ? 'warn-text' : 'good-text'}>{Math.round(sd.cond)}/100</b></div>
            <div className="conf-bar"><i style={{ width: `${sd.cond}%` }} className={sd.cond >= 80 ? 'hi' : sd.cond >= 60 ? 'mid' : 'lo'} /></div>
            <small className="muted">홈경기마다 조금씩 낡습니다. 60 아래로 내려가면 관중이 줄어듭니다{condK(sd.cond) < 1 ? ` (지금 −${Math.round((1 - condK(sd.cond)) * 100)}%)` : ''}.</small>
            {sd.cond < 95 && <button type="button" className="btn small" disabled={(f?.cash || 0) < repairCost(sd)} onClick={() => act(repairStadium())}>🔧 보수 {eur(repairCost(sd))}</button>}
          </div>

          {sd.works?.length > 0 && (
            <div className="std-works">
              <small>공사 중</small>
              {sd.works.map((w) => (
                <div key={w.key} className="std-work">
                  <span>🏗️ {w.title}</span>
                  <div className="conf-bar"><i className="mid" style={{ width: `${((w.total - w.left) / w.total) * 100}%` }} /></div>
                  <em>{w.left}라운드 남음</em>
                </div>
              ))}
            </div>
          )}

          <div className="std-build">
            <button type="button" className="std-build-head" onClick={() => setShowBuild((x) => !x)}>
              <b>🏗️ 증축·시설 공사</b><small>쓸 수 있는 돈 {eur(money)} (기금 {eur(sd.fund || 0)} + 현금 {eur(f?.cash || 0)})</small><i>{showBuild ? '▲' : '▼'}</i>
            </button>
            {showBuild && (
              <ul>
                {ups.map((u) => <Row key={u.key} u={u} />)}
                {!ups.length && <li className="off"><div className="sb-main"><b>더 지을 것이 없습니다</b><small>스탠드 3층·지붕·조명·전광판을 모두 갖췄습니다.</small></div></li>}
              </ul>
            )}
            <p className="small muted" style={{ margin: 0 }}>공사비는 FFP 손익에 넣지 않습니다(시설 투자). 리그 라운드마다 한 칸씩 진행되고, 완공되면 메시지함으로 알려 줍니다.</p>
          </div>
        </>
      )}
      {msg && <p className={`std-msg ${msg.ok ? 'ok' : 'no'}`}>{msg.ok ? '✅' : '⚠️'} {msg.text}</p>}
    </div>
  )
}
