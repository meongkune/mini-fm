import { fmtDate } from './game/calendar.js'
import { Component, useEffect, useRef, useState } from 'react'
import PrepBar from './components/PrepBar.jsx'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useGame } from './store.jsx'
import Home from './pages/Home.jsx'
import Squad from './pages/Squad.jsx'
import Tactics from './pages/Tactics.jsx'
import Match from './pages/Match.jsx'
import League from './pages/League.jsx'
import DeployInfo from './pages/DeployInfo.jsx'
import Admin from './pages/Admin.jsx'
import AdminData from './pages/AdminData.jsx'
import Inbox from './pages/Inbox.jsx'
import Transfer from './pages/Transfer.jsx'
import Club from './pages/Club.jsx'
import LiveDemo from './pages/LiveDemo.jsx'
import SaveTransfer from './pages/SaveTransfer.jsx'
import Privacy from './pages/Privacy.jsx'
import Social from './pages/Social.jsx'
import { SaveLink } from './components/SaveBits.jsx'
import TitleScreen, { markSeen, titleSeen } from './components/TitleScreen.jsx'
import { Crest } from './components/Badges.jsx'
import { setViewMode, useViewMode } from './components/DeviceFrame.jsx'
import { eur } from './game/finance.js'

// 화면(메뉴)마다 고유 색 이름 — styles.css의 --sec-* 와 짝
const SEC = { '': 'home', home: 'home', inbox: 'inbox', social: 'social', squad: 'squad', tactics: 'tactics', match: 'match', league: 'league', cup: 'league', transfer: 'transfer', 'free-agents': 'transfer', club: 'club' }
export const secOf = (path) => SEC[(path || '/').split('/')[1] || ''] || 'home'
const secStyle = (to) => ({ '--sec': `var(--sec-${secOf(to)})` })

// 메뉴 묶음: 비슷한 화면은 한 메뉴로 묶고, 들어가면 위에 하위 탭(SubNav)으로 나눈다. 주소는 그대로.
// [키, 대표 경로, PC 라벨, 모바일 라벨, 아이콘, 속한 경로들, 하위 탭]
const GROUPS = [
  ['home', '/', '홈', '홈', '🏠', ['/']],
  ['news', '/inbox', '소식', '소식', '📬', ['/inbox', '/social'], [['/inbox', '📬 메시지함'], ['/social', '📱 SNS·언론']]],
  ['team', '/squad', '선수단', '선수단', '👥', ['/squad', '/tactics'], [['/squad', '👥 스쿼드'], ['/tactics', '📋 전술']]],
  ['match', '/match', '경기', '경기', '⚽', ['/match']],
  ['comp', '/league', '리그·대회', '대회', '🏆', ['/league', '/cup']],
  ['transfer', '/transfer', '이적 시장', '이적', '💰', ['/transfer', '/free-agents']],
  ['club', '/club', '구단 운영', '구단', '🏛️', ['/club']],
]
const groupOf = (pathname) => GROUPS.find((g) => g[5].some((p) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(p + '/'))))
// 모바일 아래 탭: 소식은 위쪽 아이콘(메시지·SNS)에 있으므로 뺀다
const NAV = GROUPS.filter((g) => g[0] !== 'news')

/** 묶인 메뉴 안의 하위 탭 (예: 메시지함 | SNS·언론) */
function SubNav() {
  const { pathname } = useLocation()
  const g = groupOf(pathname)
  if (!g?.[6]) return null
  return (
    <nav className="subnav" aria-label={`${g[2]} 하위 메뉴`}>
      {g[6].map(([to, label]) => <NavLink key={to} to={to} style={secStyle(to)}>{label}</NavLink>)}
    </nav>
  )
}

// 페이지에서 오류가 나도 앱 전체가 빈 화면이 되지 않도록 메시지와 복구 버튼을 보여준다
class PageErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="card error">
        <p>화면을 그리는 중 오류가 발생했습니다: {String(this.state.error.message || this.state.error)}</p>
        <button className="btn" onClick={() => location.reload()}>새로고침</button>
      </div>
    )
  }
}

export default function App() {
  const { mode } = useViewMode()
  const { pathname } = useLocation()
  const [, redraw] = useState(0)
  // 데이터 관리 대시보드는 게임 화면(메뉴·상태줄)과 따로 도는 전체 화면 (예전 커밋 방식 화면은 /admin/legacy, 게임 틀 안)
  if (pathname.startsWith('/admin') && !pathname.startsWith('/admin/legacy')) return <PageErrorBoundary resetKey={pathname}><AdminData /></PageErrorBoundary>
  // 페이지를 처음 열면 시작 화면부터 (다른 주소로 바로 들어오면 건너뜀)
  if (pathname !== '/') markSeen() // 다른 화면을 한 번 봤으면 시작 화면은 다시 안 띄운다
  if (pathname === '/' && !titleSeen()) return <TitleScreen onClose={() => redraw((x) => x + 1)} />
  return mode === 'desktop' ? <DesktopApp /> : <MobileApp />
}

/** 페이지 영역 (PC·모바일 공통) */
function Pages() {
  const { data, error } = useGame()
  const { pathname } = useLocation()
  const isAdmin = pathname.startsWith('/admin')
  return (
    <>
      {/* 데이터 관리 화면은 게임 데이터 로딩과 상관없이 연다 */}
      {isAdmin && <PageErrorBoundary resetKey={pathname}><Admin /></PageErrorBoundary>}
      {!isAdmin && error && <div className="card error">API 연결 실패: {error}</div>}
      {!isAdmin && !data && !error && <div className="card muted">데이터를 불러오는 중…</div>}
      {!isAdmin && data && (
        <PageErrorBoundary resetKey={pathname}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/squad" element={<Squad />} />
          <Route path="/tactics" element={<Tactics />} />
          <Route path="/match" element={<Match />} />
          <Route path="/league" element={<League />} />
          <Route path="/deploy" element={<DeployInfo />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/social" element={<Social />} />
          <Route path="/transfer" element={<Transfer />} />
          <Route path="/club" element={<Club />} />
          <Route path="/live-demo" element={<LiveDemo />} />
          <Route path="/save" element={<SaveTransfer />} />
          <Route path="/account" element={<SaveTransfer />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<div className="card">페이지를 찾을 수 없습니다.</div>} />
        </Routes>
        </PageErrorBoundary>
      )}
    </>
  )
}

/** PC: FM식 — 왼쪽 메뉴 + 위쪽 상태줄(라운드·현금·다음 경기) + 넓은 본문 */
function DesktopApp() {
  const { myTeam, unread, seasonText, save, nextFixture, totalRounds, seasonOver, today } = useGame()
  const { pathname } = useLocation()
  const mainRef = useRef(null)
  useEffect(() => { mainRef.current?.scrollTo(0, 0) }, [pathname])
  const opp = nextFixture && (nextFixture.isHome ? nextFixture.awayTeam : nextFixture.homeTeam)
  return (
    <div className="desk" data-sec={secOf(pathname)} style={{ '--c': myTeam?.color || '#64748b' }}>
      <aside className="side">
        <Link to="/" className="side-brand"><span className="logo">⚽</span><strong>Mini FM</strong></Link>
        {myTeam && (
          <div className="side-club">
            <Crest team={myTeam} size={38} />
            <div><strong>{myTeam.name}</strong><small>{seasonText}</small></div>
          </div>
        )}
        <nav className="side-nav" aria-label="주요 메뉴">
          {GROUPS.map(([k, to, label, , icon]) => (
            <Link key={k} to={to} className={groupOf(pathname)?.[0] === k ? 'active' : ''} aria-current={groupOf(pathname)?.[0] === k ? 'page' : undefined} style={secStyle(to)}>
              <span className="ico" aria-hidden="true">{icon}</span>{label}
              {k === 'news' && unread > 0 && <b className="side-badge">{unread > 99 ? '99+' : unread}</b>}
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <SaveLink />
          <button className="linkish small" onClick={() => setViewMode('phone')}>📱 모바일 보기</button>
        </div>
      </aside>
      <div className="desk-body">
        <header className="desk-top">
          {myTeam ? (
            <>
              <span className="dt-round">{seasonOver ? '시즌 종료' : `${save.round + 1} / ${totalRounds} 라운드`}{today && !seasonOver && <small className="dt-date" title="게임 속 다음 경기 날짜">📅 {fmtDate(today)}</small>}</span>
              {save.finance && <Link to="/club" className="dt-chip" title="구단이 지금 가진 현금 (이적료를 낼 수 있는 돈)"><small>구단 현금</small> {eur(save.finance.cash)}</Link>}
              <Link to="/club" className="dt-chip" title="팬 민심 (0~100) — 성적·티켓 가격에 따라 변합니다"><small>팬 민심</small> {Math.round(save.fans ?? 60)}/100</Link>
              <span className="grow" />
              {opp && !seasonOver && <span className="dt-next"><Crest team={opp} size={20} /> 다음: {nextFixture.cup ? `${nextFixture.comp?.icon || '🏆'} ` : ''}{opp.name} ({nextFixture.isHome ? '홈' : '원정'})</span>}
              <Link className="btn dt-go" to={seasonOver ? '/' : '/match'}>{seasonOver ? '시즌 마감 ▶' : '경기 진행 ▶'}</Link>
            </>
          ) : <span className="dt-round">맡을 팀을 고르세요</span>}
        </header>
        <PrepBar />
        <main className="desk-main" ref={mainRef}>{myTeam && <SubNav />}<Pages /></main>
      </div>
    </div>
  )
}

/** 폰·좁은 화면 (그리고 PC '모바일 보기') */
function MobileApp() {
  const { data, error, myTeam, unread, seasonText } = useGame()
  const { pathname } = useLocation()
  // 중괄호 필수: scrollTo의 반환값(최신 브라우저는 Promise)을 cleanup으로 반환하면 다음 이동 때 React가 터진다
  // PC 휴대폰 프레임에서는 .app이 스크롤 영역이므로 둘 다 맨 위로
  const appRef = useRef(null)
  useEffect(() => { window.scrollTo(0, 0); appRef.current?.scrollTo(0, 0) }, [pathname])
  return (
    <div className="app" ref={appRef} data-sec={secOf(pathname)}>
      <header className="topbar">
        <div className="brand">
          <span className="logo">⚽</span>
          <div>
            <strong>Mini FM</strong>
            <small>{myTeam ? `${myTeam.name} 감독 · ${seasonText}` : seasonText || '미니 축구 감독 시뮬레이션'}</small>
          </div>
        </div>
        <div className="top-actions">
        <SaveLink compact />
        {myTeam && <Link to="/social" className="bell" aria-label="SNS·언론 반응"><span>📱</span><small>SNS</small></Link>}
        {myTeam && (
          <Link to="/inbox" className="bell" aria-label={`메시지함${unread ? ` (새 소식 ${unread}개)` : ''}`}>
            <span>📬</span><small>메시지</small>{unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}
          </Link>
        )}
        </div>
      </header>
      <PrepBar />

      <main>{myTeam && <SubNav />}<Pages /></main>


      <nav className="tabbar" aria-label="주요 메뉴">
        {NAV.map(([k, to, , label, icon]) => (
          <Link key={k} to={to} className={groupOf(pathname)?.[0] === k ? 'active' : ''} aria-current={groupOf(pathname)?.[0] === k ? 'page' : undefined} style={secStyle(to)}>
            <span className="ico" aria-hidden="true">{icon}</span>
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  )
}
