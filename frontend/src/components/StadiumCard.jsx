// 구단 화면의 '홈구장' 카드: 3D 경기장 + 지금 숫자(수용·예상 관중·관중률) + 스탠드를 누르면 그 스탠드 정보.
import { Suspense, lazy, useState } from 'react'
import { useGame } from '../store.jsx'
import { gateModel } from '../game/finance.js'
import { SIDES, seatsBySide, stadiumModel } from '../game/stadium.js'

const Stadium3D = lazy(() => import('./Stadium3D.jsx'))

export default function StadiumCard() {
  const { myTeam, save, venueOf } = useGame()
  const [night, setNight] = useState(false)
  const [big, setBig] = useState(false)
  const [pick, setPick] = useState(null)
  if (!myTeam) return null
  const v = venueOf(myTeam.id) || { name: '홈구장', cap: 20000 }
  const cap = v.cap || 20000
  const fans = save.fans ?? 60
  const rate = save.finance ? gateModel(save.finance, fans, save).att : v.rate ?? 0.8
  const crowd = Math.round(cap * Math.min(1, rate))
  const model = stadiumModel(save, cap)
  const seats = seatsBySide(model, cap)
  const lastAtt = save.finance?.last?.att
  const side = pick && SIDES.find(([k]) => k === pick)
  const st = side && model.stands[pick]

  return (
    <div className={`card std-card ${big ? 'big' : ''}`}>
      <div className="std-head">
        <h3>🏟️ {v.name}</h3>
        <div className="std-btns">
          <button type="button" className={`chip ${night ? 'on' : ''}`} onClick={() => setNight((x) => !x)}>{night ? '🌙 야간 경기' : '☀️ 낮 경기'}</button>
          <button type="button" className="chip" onClick={() => setBig((x) => !x)}>{big ? '✕ 닫기' : '⛶ 크게'}</button>
        </div>
      </div>
      <div className="std-stats">
        <span><small>수용</small><b>{cap.toLocaleString()}명</b></span>
        <span className={rate >= 0.9 ? 'good' : rate < 0.65 ? 'bad' : ''}><small>다음 홈경기 예상 관중</small><b>{crowd.toLocaleString()}명</b><em>{Math.round(rate * 100)}%</em></span>
        {lastAtt != null && <span><small>지난 홈경기</small><b>{Math.round(lastAtt * 100)}%</b></span>}
      </div>
      <div className="std-view">
        <Suspense fallback={<div className="std3d-canvas std-loading">경기장 불러오는 중…</div>}>
          <Stadium3D model={model} rate={rate} color={myTeam.color} color2={myTeam.alt || '#ffffff'} name={v.name} cap={cap} fans={fans} night={night} selected={pick} onPick={setPick} />
        </Suspense>
        <p className="std-tip">끌어서 돌리기 · 두 손가락(휠)으로 확대 · 스탠드를 누르면 정보</p>
      </div>
      {st ? (
        <div className="std-pick">
          <b>{side[1]}</b>
          <span>{st.tiers}층 · {st.roof ? '지붕 있음' : '지붕 없음'} · 약 {seats[pick].toLocaleString()}석</span>
          <span>다음 홈경기 이 스탠드 약 <b>{Math.round(seats[pick] * Math.min(1, rate)).toLocaleString()}명</b></span>
          <button type="button" className="btn small ghost" onClick={() => setPick(null)}>닫기</button>
        </div>
      ) : (
        <p className="small muted std-why">
          관중석에 찬 사람 수 = 예상 관중률({Math.round(rate * 100)}%). 관중률은 <b>티켓 가격</b>과 <b>팬 민심</b>({Math.round(fans)}), 최근 성적으로 정해지고 아래 '티켓 가격'에서 바꿀 수 있습니다.
          {fans >= 60 ? ' 민심이 높아 지붕에 응원 깃발이 걸렸습니다.' : fans < 20 ? ' 민심이 바닥이라 골대 뒤에 시위 현수막이 걸렸습니다.' : ''}
        </p>
      )}
    </div>
  )
}
