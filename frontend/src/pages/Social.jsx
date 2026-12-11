// SNS·언론: 기자회견 발언·경기 결과·구단 소식에 대한 팬·기자·선수·상대 팬 반응 타임라인
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useGame } from '../store.jsx'
import { Crest } from '../components/Badges.jsx'
import SocialPost, { agoOf } from '../components/SocialPost.jsx'
import NeedTeam from './NeedTeam.jsx'
import { fanLabel } from '../game/owner.js'
import { mediaLabel, postsFromInbox, trending } from '../game/press.js'
import { mediaK } from '../game/finance.js'

const TABS = [['all', '전체'], ['fan', '팬'], ['press', '언론'], ['inside', '선수·구단']]

export default function Social() {
  const { myTeam, save } = useGame()
  const [tab, setTab] = useState('all')
  const posts = useMemo(() => {
    if (!myTeam) return []
    const derived = postsFromInbox(save.inbox, myTeam)
    return [...(save.social || []), ...derived].sort((a, b) => b.r - a.r)
  }, [save.social, save.inbox, myTeam])
  if (!myTeam) return <NeedTeam />
  const shown = posts.filter((p) => tab === 'all' || (tab === 'fan' ? p.k === 'fan' || p.k === 'rival' : tab === 'press' ? p.k === 'press' || p.k === 'pundit' : p.k === 'player' || p.k === 'club'))
  const fans = save.fans ?? 60
  const [fIcon, fText] = fanLabel(fans)
  const [mIcon, mText] = mediaLabel(save.media ?? 50)
  const recent = (save.social || []).filter((p) => p.k === 'fan').slice(0, 20)
  const pos = recent.filter((p) => p.mood > 0).length
  const buzz = recent.length ? Math.round((pos / recent.length) * 100) : null
  const tags = trending(save, myTeam)
  return (
    <section className="social">
      <div className="card social-head" style={{ '--c': myTeam.color }}>
        <div className="sh-title"><Crest team={myTeam} size={34} /><div><h2>SNS · 언론</h2><p className="muted small">기자회견 발언, 경기 결과, 이적·계약 소식에 대한 반응입니다.</p></div></div>
        <div className="sh-meters">
          <div><small>팬 민심</small><b>{fIcon} {Math.round(fans)}</b><span>{fText}</span><i className="meter"><i style={{ width: `${fans}%` }} /></i></div>
          <div><small>최근 팬 반응</small><b>{buzz == null ? '—' : `${buzz}%`}</b><span>{buzz == null ? '아직 없음' : '긍정'}</span><i className="meter"><i style={{ width: `${buzz ?? 0}%`, background: 'var(--win)' }} /></i></div>
          <div><small>언론 관계</small><b>{mIcon} {Math.round(save.media ?? 50)}</b><span>{mText}</span><i className="meter"><i style={{ width: `${save.media ?? 50}%`, background: 'var(--info)' }} /></i></div>
        </div>
        <p className="small muted sh-why">언론 관계는 기자회견 답변으로 오르내립니다(차분·존중하면 +, 도발·판정 탓·막말은 −). 경기 후 기자회견을 건너뛰면 다음 경기 때 '불참' 기사가 나서 −4(민심 −1). 스폰서 수입에 반영되고(지금 ×{mediaK(save.media).toFixed(2)}, 0.95~1.05배), 30 아래면 기자들이 더 날카로운 질문을 합니다. 팬 민심은 경기 결과·티켓 가격·기자회견에 따라 바뀌고 홈 응원과 스폰서·상품 매출에 영향을 줍니다 — <Link className="link" to="/club">구단 운영</Link>에서 확인.</p>
        {tags.length > 0 && (
          <div className="trend"><span className="muted small">🔥 지금 뜨는</span>{tags.map(([t, why]) => <span key={t} className="trend-tag">{t}<small>{why}</small></span>)}</div>
        )}
      </div>
      <div className="seg small">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {shown.length === 0 ? (
        <div className="card muted small">아직 반응이 없습니다. 경기를 치르거나 <Link className="link" to="/match">경기 화면</Link>에서 기자회견을 열어 보세요.</div>
      ) : (
        <div className="card feed-card">{shown.slice(0, 60).map((p, i) => <SocialPost key={`${p.id}-${i}`} post={p} team={myTeam} ago={agoOf(p.r, save.round)} />)}</div>
      )}
    </section>
  )
}
