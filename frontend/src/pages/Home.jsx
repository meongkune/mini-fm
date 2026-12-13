import { useState } from 'react'
import { Link } from 'react-router-dom'
import PlayerCard from '../components/PlayerCard.jsx'
import PlayerSheet from '../components/PlayerSheet.jsx'
import { Crest } from '../components/Badges.jsx'
import { SaveNote, newGameConfirm } from '../components/SaveBits.jsx'
import RecentMatches from '../components/RecentMatches.jsx'
import { ICON, catOf, needsAnswer, preview } from './Inbox.jsx'
import { moraleLabel, unavailable } from '../game/season.js'
import { eur } from '../game/finance.js'
import { fanLabel } from '../game/owner.js'
import { ink, lineupOvr, playerOvr, short, teamOvr, useGame } from '../store.jsx'
import { boardTarget, wonThisSeason } from '../game/career.js'
import { SLOTS } from '../game/cup.js'
import { potentialOf } from '../game/trade.js'

// ── 시작 추천 4종: 리그 안 전력 순위·대항전 출전권·유망주로 나눈다 (승강제가 없어서 '생존'은 없다) ──
const CHALLENGES = [
  ['title', '🏆 우승 도전', '리그 최강 전력. 우승과 챔피언스리그 성적이 목표입니다. 기대가 큰 만큼 이사회 압박도 큽니다.'],
  ['europe', '🌍 유럽 도전', '대항전 진출권을 다투는 팀. 한두 자리 보강과 전술로 한 단계 위를 노립니다.'],
  ['rebuild', '🌱 재건', '젊은 유망주가 많은 팀. 출전 시간을 주며 키우고, 몇 시즌 뒤를 봅니다.'],
  ['underdog', '🐶 언더독', '리그 하위 전력. 큰 팀을 잡고 기대 이상의 순위를 만드는 재미가 있습니다.'],
]
/** teams(전력 순 정렬) → { 팀 ID: 추천 종류 } · 유망주 수 */
function challengeOf(teams, leagueId) {
  const [ucl, uel] = SLOTS[leagueId] || [4, 3]
  const euroEnd = ucl + uel + 1 // 대항전 경쟁권 (출전권 + 1)
  const prospects = (t) => t.players.filter((p) => p.age <= 23 && potentialOf(p) >= playerOvr(p) + 5).length
  const out = {}
  teams.forEach((t, i) => {
    if (i < 2) out[t.id] = 'title'
    else if (i < euroEnd) out[t.id] = 'europe'
    else if (i >= teams.length - 4) out[t.id] = 'underdog'
  })
  // 재건: 대항전권 밖 중위권 중 유망주가 가장 많은 3팀
  teams.filter((t) => !out[t.id]).sort((a, b) => prospects(b) - prospects(a)).slice(0, 3).forEach((t) => { out[t.id] = 'rebuild' })
  return { kind: out, prospects }
}

// 전력 순위에 따른 한 줄 소개 (팀 수와 관계없이 4등분)
function strengthLabel(rank, total) {
  const q = rank / total
  if (q < 0.25) return '우승 후보'
  if (q < 0.5) return '상위권 전력'
  if (q < 0.75) return '중위권 전력'
  return '언더독 · 도전 모드'
}

export default function Home() {
  const { data, myTeam, save, standings, nextFixture, teamsById, totalRounds, seasonOver, chooseTeam, chooseSeason, quitTeam, status, unread, seasonText, review, startNextSeason, venueOf } = useGame()
  const [busy, setBusy] = useState(null)
  const [detail, setDetail] = useState(null)
  const [pick, setPick] = useState('all') // 시작 추천 종류

  if (!myTeam) {
    const teams = [...data.teams].sort((a, b) => teamOvr(b) - teamOvr(a))
    const top = teamOvr(teams[0])
    const floor = teamOvr(teams.at(-1)) - 4 // 막대 기준점: 최약팀보다 조금 아래
    const ch = challengeOf(teams, data.leagueId)
    const shown = pick === 'all' ? teams : teams.filter((t) => ch.kind[t.id] === pick)
    const chInfo = CHALLENGES.find((c) => c[0] === pick)
    const stars = (t) => [...t.players].sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 2).map((p) => p.name.split(' ').at(-1))
    return (
      <section>
        {save.sacked && (
          <div className="card sacked">
            <strong>{save.sacked.bankrupt ? '💸 구단 파산' : '🏛️ 경질 통보'}</strong>
            <p>{save.sacked.bankrupt ? `${teamsById[save.sacked.team]?.name}이(가) 빚을 감당하지 못하고 파산했습니다 (현금 ${Math.round(save.sacked.cash)}M). 다른 구단을 인수해 다시 시작하세요.` : `${teamsById[save.sacked.team]?.name} 보드가 두 시즌 연속 목표 미달을 이유로 감독직 해임을 결정했습니다. 새로운 팀에서 다시 시작하세요.`}</p>
            {save.sacked.history?.length > 0 && <p className="small muted">커리어: {save.sacked.history.map((h) => `${h.label} ${h.pos}위`).join(' · ')}</p>}
          </div>
        )}
        <div className="hero">
          <span className="eyebrow">{data.league}</span>
          <h1>맡을 팀을 고르세요</h1>
          <p>{teams.length}개 구단이 홈·원정 두 번씩 맞붙는 {(teams.length - (teams.length % 2 ? 0 : 1)) * 2}라운드 시즌입니다.</p>
        </div>
        <SaveNote />

        <div className="season-picker">
          {data.index.leagues.filter((l) => !l.marketOnly).map((l) => (
            <div key={l.id} className="sp-league">
              <span className="sp-name">{l.name}<small>{l.country}</small></span>
              <div className="sp-chips">
                {l.seasons.map((s) => {
                  const on = data.leagueId === l.id && data.seasonId === s.id
                  return (
                    <button key={s.id} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => !on && chooseSeason(l.id, s.id)}>
                      {s.id}<small>{s.teams}팀</small>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="challenge-picker" role="group" aria-label="시작 추천">
          <span className="cp-title">어떻게 시작할까요?</span>
          <div className="cp-chips">
            <button className={`chip ${pick === 'all' ? 'on' : ''}`} aria-pressed={pick === 'all'} onClick={() => setPick('all')}>전체 {teams.length}팀</button>
            {CHALLENGES.map(([k, label]) => (
              <button key={k} className={`chip ${pick === k ? 'on' : ''}`} aria-pressed={pick === k} onClick={() => setPick(k)}>{label}</button>
            ))}
          </div>
          {chInfo && <p className="cp-desc small">{chInfo[2]}</p>}
        </div>
        <div className="team-grid">
          {shown.map((t) => {
            const rank = teams.indexOf(t)
            const goal = boardTarget(teams, t.id, data.leagueId).label
            const tag = CHALLENGES.find((c) => c[0] === ch.kind[t.id])?.[1]
            return (
              <button key={t.id} className="team-card" style={{ '--c': t.color, '--ink': ink(t.color) }} disabled={!!busy}
                aria-label={`${t.name} 맡기 · 전력 ${teamOvr(t)} · ${tag || strengthLabel(rank, teams.length)} · 이사회 목표 ${goal}`}
                onClick={async () => { setBusy(t.id); await chooseTeam(t.id); setBusy(null) }}>
                <span className="tc-top">
                  <span className="tc-crest"><Crest team={t} size={30} /></span>
                  <span className="tc-ovr">{teamOvr(t)}</span>
                </span>
                <strong>{t.name}</strong>
                <span className="tc-bar"><span style={{ width: `${((teamOvr(t) - floor) / (top - floor)) * 100}%` }} /></span>
                <span className="tc-label">{busy === t.id ? '계약 중…' : tag || strengthLabel(rank, teams.length)}</span>
                {pick !== 'all' && (
                  <span className="tc-more">
                    <span>🎯 {goal}</span>
                    <span>⭐ {stars(t).join(' · ')}{ch.kind[t.id] === 'rebuild' ? ` · 유망주 ${ch.prospects(t)}명` : ''}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>
    )
  }

  const rank = standings.findIndex((s) => s.id === myTeam.id) + 1
  const me = standings[rank - 1]
  const isHome = nextFixture?.isHome
  const opp = nextFixture && (isHome ? nextFixture.awayTeam : nextFixture.homeTeam)
  const played = save.results.length > 0

  return (
    <section className="home-dash">
      <div className="team-hero" style={{ '--c': myTeam.color, '--ink': ink(myTeam.color) }}>
        <span className="th-crest"><Crest team={myTeam} size={54} /></span>
        <div className="th-text">
          <span className="th-label">내 팀 · {seasonText}{save.seasonNo > 1 ? ` · ${save.seasonNo}번째 시즌` : ''}</span>
          <h1>{myTeam.name}</h1>
          <span className="th-line">
            <b className="num">{played ? `${rank}위` : '-'}</b><small>순위</small>
            <b className="num">{me.w}-{me.d}-{me.l}</b><small>승-무-패</small>
            <b className="num">{me.pts}</b><small>승점</small>
          </span>
        </div>
        {!seasonOver && opp && (
          <Link className="th-next" to="/match" aria-label={`다음 경기 ${opp.name} (${isHome ? '홈' : '원정'}) — 경기장으로`}>
            <span className="th-next-head">{nextFixture.cup ? `${nextFixture.comp?.icon || '🏆'} ${nextFixture.label}` : `다음 경기 · ${save.round + 1}R`} · {isHome ? '홈' : '원정'}</span>
            <span className="th-vs"><Crest team={isHome ? myTeam : opp} size={36} /><em>VS</em><Crest team={isHome ? opp : myTeam} size={36} /></span>
            <span className="th-next-go">{short(opp)} 전 · 경기장으로 ▶</span>
          </Link>
        )}
        <div className="th-ovr" title={`최고 전력 ${teamOvr(myTeam)}`}><strong>{lineupOvr(myTeam, save.formation, save.lineup)}</strong><span>라인업</span></div>
      </div>
      <div className="dash-col">
        <InboxPanel inbox={save.inbox || []} unread={unread} />
      </div>
      <div className="dash-col">
      {!played && (save.seasonNo || 1) === 1 && <StartGuide board={save.board} />}


      <RecentMatches save={save} teamId={myTeam.id} teamsById={teamsById} />

      <TeamStatus team={myTeam} status={status} lineup={save.lineup} inbox={save.inbox || []} unread={unread} onPick={setDetail} streak={save.streak} />
      {played && save.board?.label && <BoardCard board={save.board} rank={rank || null} />}

      <div className="card next-match">
        {seasonOver ? (
          <SeasonEnd review={review} rank={rank} history={save.history || []} onNext={startNextSeason} team={myTeam} save={save} onPick={setDetail} won={wonThisSeason({ ...save, cupLeague: save.cupLeague || data.leagueId }, standings).map((w) => (w.id === 'league' ? { ...w, name: `${data.leagueInfo?.name || '리그'} 우승` } : w))} />
        ) : (
          <>
            <div className="row between">
              <span className="eyebrow">{nextFixture.cup ? <b className="cup-badge">{nextFixture.comp?.icon || '🏆'} {nextFixture.label}</b> : `다음 경기 · ${save.round + 1}/${totalRounds} 라운드`}</span>
              {venueOf(nextFixture.home) && <span className="small muted venue-mini">🏟️ {venueOf(nextFixture.home).name}{venueOf(nextFixture.home).cap ? ` · 수용 ${venueOf(nextFixture.home).cap.toLocaleString()}명` : ''}</span>}
              <span className="pill">{isHome ? '홈' : '원정'}</span>
            </div>
            <div className="versus">
              <div><Crest team={isHome ? myTeam : opp} size={46} /><strong>{short(isHome ? myTeam : opp)}</strong></div>
              <em>VS</em>
              <div><Crest team={isHome ? opp : myTeam} size={46} /><strong>{short(isHome ? opp : myTeam)}</strong></div>
            </div>
            <p className="muted small center">전력 비교: 상대 <b>{teamOvr(opp)}</b> · 내 라인업 <b className={lineupOvr(myTeam, save.formation, save.lineup) < teamOvr(opp) ? 'bad-text' : 'good-text'}>{lineupOvr(myTeam, save.formation, save.lineup)}</b></p>
            <Link className="btn wide" to="/match">경기장으로 ▶</Link>
            <div className="row" style={{ marginTop: 8 }}>
              <Link className="btn ghost small" to="/squad">스쿼드</Link>
              <Link className="btn ghost small" to="/tactics">전술</Link>
            </div>
          </>
        )}
      </div>

      <div className="section-head" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>팀 기록</h3>
        <Link className="link" to="/squad">선수단 기록표 →</Link>
      </div>
      <TeamLeaders team={myTeam} save={save} status={status} onPick={setDetail} />

      {detail && <PlayerSheet player={detail} onClose={() => setDetail(null)} />}

      <div className="row end">
        <button className="btn ghost small" onClick={() => { if (confirm(newGameConfirm(myTeam.name))) quitTeam() }}>
          새 게임 (팀 다시 고르기)
        </button>
      </div>
      </div>
      <div className="dash-col">
        <MiniTable standings={standings} teamsById={teamsById} myId={myTeam.id} />
        {save.finance && <OwnerCard finance={save.finance} fans={save.fans ?? 60} />}
      </div>
    </section>
  )
}

// 처음 시작 안내: 첫 경기 전에만, 닫으면 이 브라우저에서는 다시 안 뜬다 (편의 설정이라 브라우저에만 저장)
const GUIDE_KEY = 'mini-fm-guide-closed'
function StartGuide({ board }) {
  const [closed, setClosed] = useState(() => { try { return localStorage.getItem(GUIDE_KEY) === '1' } catch { return false } })
  if (closed) return null
  const close = () => { setClosed(true); try { localStorage.setItem(GUIDE_KEY, '1') } catch { /* 저장 못 해도 이번 화면에선 닫힘 */ } }
  return (
    <div className="card start-guide">
      <div className="sg-head"><strong>👋 감독 첫날</strong><button className="btn ghost small" onClick={close}>닫기</button></div>
      {board?.label && <p className="small">이사회 목표: <b>{board.label}</b> — 시즌 중간·끝에 평가합니다. 못 채우면 이사회 신뢰가 떨어져 다음 시즌 이적 자금과 매출 전망이 줄어듭니다.</p>}
      <ol className="sg-steps">
        <li><Link to="/squad">스쿼드</Link>에서 선발 11명을 확인하세요. 선수를 누르면 능력치·플레이 스타일·계약이 보입니다.</li>
        <li><Link to="/tactics">전술</Link>에서 전형과 팀 지시를 정합니다. 처음이면 추천 스타일 하나를 고르면 됩니다.</li>
        <li>(선택) <Link to="/transfer">이적 시장</Link>이 열려 있으면 선수를 사고팔 수 있습니다. 쓸 수 있는 돈(이적 자금·연봉 여유)이 맨 위에 보입니다.</li>
        <li>화면 맨 위 줄의 <b>경기 ▶</b>로 경기장에 갑니다. 그 줄에 선발 문제(지친 선수·어색한 자리)나 답할 메시지가 있으면 먼저 알려 줍니다. 경기 중에도 교체·지시를 내릴 수 있습니다.</li>
        <li><Link to="/inbox">메시지함</Link>에 선수 면담 요청이 오면 답해 주세요. 답하지 않고 경기를 치르면 그 선수 사기가 떨어집니다.</li>
      </ol>
    </div>
  )
}

// 팀 상태 요약: 선발 평균 컨디션, 팀 사기, 부상·징계·불만 — 숫자를 누르면 누가 왜 그런지 펼쳐진다
function TeamStatus({ team, status, lineup, inbox, unread, onPick, streak }) {
  const [open, setOpen] = useState(null) // 'out' | 'upset'
  const ids = team.players.map((p) => p.id)
  const out = team.players.filter((p) => unavailable(status[p.id])).map((p) => ({ p, u: unavailable(status[p.id]) }))
  // 불만: 사기 40 미만 — 이유를 상태에서 찾아 보여준다
  const upset = team.players.filter((p) => (status[p.id]?.morale ?? 60) < 40).map((p) => {
    const st = status[p.id] || {}
    const why = [
      st.wantsOut && '이적 요청 중',
      st.benched >= 3 && `${st.benched}경기 연속 결장`,
      st.sulk > 0 && '감독에게 서운함',
      (st.promises || []).some((x) => x.broken) && '약속을 어김',
      st.contractAsked && '재계약 요구',
      st.wageAsked && '연봉 인상 요구',
      st.fr?.length >= 3 && st.form < 6.3 && '최근 부진',
    ].filter(Boolean)
    return { p, st, why: why.length ? why : ['사기 저하'] }
  }).sort((a, b) => (a.st.morale ?? 60) - (b.st.morale ?? 60))
  const cond = Math.round(lineup.reduce((s, id) => s + (status[id]?.cond ?? 100), 0) / (lineup.length || 1))
  const morale = Math.round(ids.reduce((s, id) => s + (status[id]?.morale ?? 60), 0) / (ids.length || 1))
  const tired = lineup.map((id) => team.players.find((p) => p.id === id)).filter(Boolean).map((p) => ({ p, c: Math.round(status[p.id]?.cond ?? 100) })).filter((x) => x.c < 75).sort((a, b) => a.c - b.c)
  const moraleWhy = [
    streak?.kind === 'l' && streak.n >= 3 && `리그 ${streak.n}연패 (경기마다 사기가 더 떨어짐)`,
    streak?.kind === 'w' && streak.n >= 3 && `리그 ${streak.n}연승 (경기마다 사기가 더 오름)`,
    upset.length > 0 && `불만 선수 ${upset.length}명`,
  ].filter(Boolean)
  const latest = inbox[0]
  const Tile = ({ k, label, value, tone }) => (
    <button className={`ts-tile ${open === k ? 'on' : ''} ${value ? 'has' : ''}`} disabled={!value} onClick={() => setOpen(open === k ? null : k)}>
      <span>{label}</span><strong className={tone}>{value}</strong>{value > 0 && <small>{open === k ? '접기 ▲' : '누가? ▼'}</small>}
    </button>
  )
  return (
    <div className="card team-status">
      <div className="ts-grid">
        <button className={`ts-tile has ${open === 'cond' ? 'on' : ''}`} onClick={() => setOpen(open === 'cond' ? null : 'cond')}>
          <span>선발 컨디션</span><strong className={cond >= 80 ? 'good' : cond >= 65 ? 'ok' : 'bad'}>{cond}%</strong><small>{open === 'cond' ? '접기 ▲' : '왜? ▼'}</small>
        </button>
        <button className={`ts-tile has ${open === 'morale' ? 'on' : ''}`} onClick={() => setOpen(open === 'morale' ? null : 'morale')}>
          <span>팀 사기</span><strong className={morale >= 60 ? 'good' : morale >= 45 ? 'ok' : 'bad'}>{morale}</strong>
          {streak?.n >= 2 && streak.kind ? <small className={streak.kind === 'w' ? 'good-text' : 'bad-text'}>{streak.kind === 'w' ? `🔥 ${streak.n}연승` : `📉 ${streak.n}연패`}</small> : <small>{open === 'morale' ? '접기 ▲' : '왜? ▼'}</small>}
        </button>
        <Tile k="out" label="부상·징계" value={out.length} tone={out.length ? 'bad' : 'good'} />
        <Tile k="upset" label="불만" value={upset.length} tone={upset.length ? 'bad' : 'good'} />
      </div>
      {open === 'cond' && (
        <div className="ts-explain">
          <p><b>무엇에 영향?</b> 컨디션이 낮을수록 경기력이 떨어지고(100%보다 70%면 약 6% 약함) 부상 위험이 커집니다. 경기를 뛰면 줄고 쉬면 회복됩니다.</p>
          {tired.length > 0 ? (
            <>
              <p><b>지친 선발</b> (75% 미만)</p>
              <ul className="ts-list">
                {tired.map(({ p, c }) => (
                  <li key={p.id}><button onClick={() => onPick(p)}>
                    <span className="ts-ico">🔋</span>
                    <span className="ts-who"><strong>{p.name}</strong><small>{p.role || p.pos}</small></span>
                    <b className="ts-games">{c}%</b>
                  </button></li>
                ))}
              </ul>
            </>
          ) : <p className="good-text">지친 선발이 없습니다.</p>}
          <p><b>바꾸려면</b> <Link className="link" to="/tactics">전술</Link>에서 지친 선수를 벤치로 빼거나 '자동 배치'를 누르세요 (자동 배치는 컨디션을 반영합니다).</p>
        </div>
      )}
      {open === 'morale' && (
        <div className="ts-explain">
          <p><b>무엇에 영향?</b> 사기가 높을수록 경기력이 좋아집니다(가장 낮을 때와 높을 때 약 16% 차이). 40 아래로 떨어진 선수는 '불만'으로 잡힙니다.</p>
          <p><b>지금 왜?</b> {moraleWhy.join(' · ') || '특별한 이유 없음'}</p>
          <p><b>올리려면</b> 이기기(3연승부터 경기마다 추가로 오름) · <Link className="link" to="/squad">스쿼드</Link>에서 선수를 눌러 면담 · 경기 중 하프타임 한마디 · 경기 전·후 기자회견에서 선수 감싸기 · <Link className="link" to="/club">구단 운영</Link>의 '승리 수당'.</p>
        </div>
      )}
      {open === 'out' && (
        <ul className="ts-list">
          {out.map(({ p, u }) => (
            <li key={p.id}><button onClick={() => onPick(p)}>
              <span className={`ts-ico ${u.kind}`}>{u.icon}</span>
              <span className="ts-who"><strong>{p.name}</strong><small>{p.role || p.pos} · {u.label}: {u.why}</small></span>
              <b className="ts-games">{u.games}경기</b>
            </button></li>
          ))}
        </ul>
      )}
      {open === 'upset' && (
        <ul className="ts-list">
          {upset.map(({ p, st, why }) => (
            <li key={p.id}><button onClick={() => onPick(p)}>
              <span className="ts-ico">{moraleLabel(st.morale)[0]}</span>
              <span className="ts-who"><strong>{p.name}</strong><small>{why.join(' · ')}</small></span>
              <b className="ts-games">사기 {Math.round(st.morale ?? 60)}</b>
            </button></li>
          ))}
        </ul>
      )}
      {latest && (
        <Link to="/inbox" className="ts-inbox">
          <span>📬 {unread > 0 ? `새 소식 ${unread}개` : '메시지함'}</span>
          <em>{ICON[latest.type] || '📩'} {latest.title}</em>
        </Link>
      )}
    </div>
  )
}

function BoardCard({ board, rank }) {
  const ok = rank !== null && rank <= board.pos
  return (
    <div className="card board">
      <div className="row between">
        <span className="eyebrow">🏛️ 보드 목표</span>
        <span className={`pill ${rank === null ? '' : ok ? 'ok' : 'bad'}`}>{rank === null ? '시즌 전' : ok ? `현재 ${rank}위 · 순항` : `현재 ${rank}위 · 목표 미달`}</span>
      </div>
      <strong className="board-goal">{board.label}</strong>
      <div className="conf"><span>보드 신뢰도</span><div className="conf-bar"><i style={{ width: `${board.confidence}%` }} className={board.confidence >= 60 ? 'hi' : board.confidence >= 35 ? 'mid' : 'lo'} /></div><b>{board.confidence}</b></div>
      {board.fails > 0 && <p className="small bad-text">지난 시즌 목표 미달 — 이번에도 못 채우면 신뢰가 더 떨어지고, 다음 시즌 이적 자금이 줄어듭니다.</p>}
      <details className="board-why">
        <summary>이사회 신뢰는 무엇에 영향을 주고, 어떻게 바뀌나요?</summary>
        <p><b>영향</b> 시즌 반환점 중간 평가에서 순항이면 남은 이적 자금 +10%, 목표와 멀면 −25%. 다음 시즌 이사회가 주는 이적 자금은 신뢰에 따라 0.75~1.25배. 시즌 목표를 채우면 매출 전망이 오르고(+4%), 못 채우면 내려갑니다(−2%).</p>
        <p><b>오르는 때</b> 시즌 중간 평가 순항 +5 · 시즌 목표 달성 +15 · 팬 민심 85 이상이면 경기마다 +1 · 기자회견 답변.</p>
        <p><b>떨어지는 때</b> 시즌 중간 평가 미달 −15 · 시즌 목표 미달 −20 · 팬 민심 20 미만이면 경기마다 −2 · 기자회견 답변.</p>
        <p className="muted">경질은 없습니다. 구단주 겸 감독이라 게임 오버는 <Link className="link" to="/club">구단 현금</Link>이 바닥나 파산할 때뿐입니다.</p>
      </details>
    </div>
  )
}

function SeasonEnd({ review, rank, history, onNext, team, save, onPick, won = [] }) {
  if (!review) return null
  // 다음 시즌 시작을 누르기 전에 할 수 있는 일: 계약이 끝나는 선수(누르면 떠남)·은퇴할 수 있는 선수
  const no = save.seasonNo || 1
  const leaving = team.players.filter((p) => (save.contracts?.[p.id]?.until ?? 99) < no + 1)
  const retiring = team.players.filter((p) => !p.youth && p.age + 1 >= 35).sort((a, b) => b.age - a.age)
  return (
    <div className="season-end">
      {won.length > 0 && (
        // 우승 시상식: Blender로 렌더한 시상대 그림(public/scenes/ceremony.webp) 위에 구단 색 빛과 든 트로피
        <div className="se-ceremony" style={{ '--c': team.color || '#64748b' }}>
          <div className="se-cer-text">
            <strong>🏆 우승!</strong>
            <span>{won.map((w) => w.name).join(' · ')}</span>
            <small>{team.name} · 구단 화면 트로피 진열장에 놓였습니다</small>
          </div>
        </div>
      )}
      <h2>🏁 시즌 종료 · 최종 {rank}위{rank === 1 ? ' 🏆' : ''}</h2>
      <div className={`verdict ${review.success ? 'ok' : 'bad'}`}>
        <strong>{review.success ? '보드 목표 달성' : '보드 목표 미달'}</strong>
        <span>{review.target.label}</span>
        {!review.success && <em>이사회 신뢰 −20 · 다음 시즌 이적 자금과 매출 전망이 줄어듭니다.</em>}
      </div>
      {(leaving.length > 0 || retiring.length > 0) && (
        <div className="se-todo">
          <b>📋 다음 시즌 시작 전에</b>
          {leaving.length > 0 && (
            <div className="se-row bad">
              <span>📄 계약 만료 {leaving.length}명 — <b>지금 재계약하지 않으면 시즌 시작과 함께 떠납니다</b></span>
              <span className="se-chips">{leaving.map((p) => <button key={p.id} className="chip" onClick={() => onPick(p)}>{p.name} <small>{p.age}세 · 재계약 ›</small></button>)}</span>
            </div>
          )}
          {retiring.length > 0 && (
            <div className="se-row warn">
              <span>👴 은퇴할 수 있는 선수 {retiring.length}명 — 다음 시즌 35세 이상 (37세 이상은 반드시 은퇴, 35~36세는 확률)</span>
              <span className="se-chips">{retiring.map((p) => <button key={p.id} className="chip" onClick={() => onPick(p)}>{p.name} <small>{p.age + 1}세{p.age + 1 >= 37 ? ' · 은퇴 확정' : ''}</small></button>)}</span>
            </div>
          )}
        </div>
      )}
      <p className="small muted">다음 시즌에는 모든 선수가 한 살 많아지고, 출전 시간과 잠재력에 따라 성장하거나 하락합니다. 35세 이상은 은퇴할 수 있고 유스 선수 2명이 올라옵니다.</p>
      <div className="row">
        <Link className="btn ghost" to="/league">최종 순위</Link>
        <button className="btn" onClick={() => { if (confirm(review.sacked ? '시즌을 마감합니다. 경질되어 팀을 다시 골라야 합니다.' : '다음 시즌을 시작할까요?')) onNext() }}>{review.sacked ? '시즌 마감' : '다음 시즌 시작 ▶'}</button>
      </div>
      {history.length > 0 && (
        <ul className="history">
          {history.map((h) => <li key={h.seasonNo}><span>{h.label}</span><b>{h.pos}위</b><em className={h.success ? 'ok' : 'bad'}>{h.success ? '목표 달성' : '미달'}</em>{h.topScorer && <small>득점 1위 {h.topScorer.name} {h.topScorer.g}골</small>}</li>)}
        </ul>
      )}
    </div>
  )
}

function OwnerCard({ finance, fans }) {
  const [face, label] = fanLabel(fans)
  return (
    <Link to="/club" className="card owner-card">
      <div><span>현금</span><strong className={finance.cash < 0 ? 'bad-text' : ''}>{eur(finance.cash)}</strong></div>
      <div><span>팬 민심</span><strong>{face} {Math.round(fans)}</strong><small>{label}</small></div>
      <div><span>지난 경기</span><strong className={(finance.last?.net ?? 0) >= 0 ? 'good-text' : 'bad-text'}>{finance.last ? `${finance.last.net >= 0 ? '+' : ''}${eur(finance.last.net)}` : '-'}</strong></div>
      <em>🏛️ 구단 운영 →</em>
    </Link>
  )
}

// PC 대시보드: 최근 소식 (편지함 미리보기)
function InboxPanel({ inbox, unread }) {
  const todo = inbox.filter(needsAnswer)
  const rest = inbox.filter((m) => !needsAnswer(m)).slice(0, 10)
  const Row = ({ m }) => (
    <li className={`cat-${catOf(m.type)}`}>
      <Link to="/inbox" className={`${m.read ? '' : 'unread'} ${needsAnswer(m) ? 'todo' : ''}`}>
        <span className="di-ico">{ICON[m.type] || '📩'}</span>
        <span className="di-text"><strong>{m.title}</strong><small>{m.round + 1}R · {preview(m, 34)}</small></span>
        {needsAnswer(m) ? <em className="m2-badge">답 필요</em> : !m.read && <i className="m2-dot" />}
      </Link>
    </li>
  )
  return (
    <div className="card dash-panel desk-only">
      <h3>📬 메시지함 <Link className="link small" to="/inbox">{unread ? `새 소식 ${unread}` : '전체'} →</Link></h3>
      {inbox.length === 0 ? <p className="small muted">아직 소식이 없습니다.</p> : (
        <>
          {todo.length > 0 && <p className="di-sub">⚡ 답이 필요한 메시지 {todo.length}</p>}
          <ul className="dash-inbox2">{todo.slice(0, 4).map((m) => <Row key={m.id} m={m} />)}</ul>
          {todo.length > 0 && <p className="di-sub muted">최근 소식</p>}
          <ul className="dash-inbox2">{rest.map((m) => <Row key={m.id} m={m} />)}</ul>
        </>
      )}
    </div>
  )
}

// PC 대시보드: 리그 순위 (상위권 + 내 팀 주변)
function MiniTable({ standings, teamsById, myId }) {
  const me = standings.findIndex((s) => s.id === myId)
  const idx = new Set([...standings.keys()].filter((i) => i < 5 || Math.abs(i - me) <= 2))
  return (
    <div className="card dash-panel desk-only">
      <h3>🏆 리그 순위 <Link className="link small" to="/league">전체 →</Link></h3>
      <table className="mini-table">
        <tbody>
          {standings.map((s, i) => idx.has(i) && (
            <tr key={s.id} className={s.id === myId ? 'me' : ''}>
              <td>{i + 1}</td>
              <td><span className="tn"><Crest team={teamsById[s.id]} size={16} />{short(teamsById[s.id])}</span></td>
              <td className="n">{s.p}</td>
              <td className="n">{s.gf - s.ga > 0 ? '+' : ''}{s.gf - s.ga}</td>
              <td className="n"><b>{s.pts}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 팀 기록: 득점·도움·평점·MOM·최근 폼 1위와 부진한 선수 — 누르면 선수 상세 */
function TeamLeaders({ team, save, status, onPick }) {
  const rows = team.players.map((p) => {
    const ps = save.pstats?.[p.id] || {}
    const st = status[p.id] || {}
    return { p, g: ps.g || 0, a: ps.a || 0, mom: ps.mom || 0, apps: ps.apps || 0, avg: ps.apps >= 3 ? ps.rsum / ps.apps : null, form: (st.fr || []).length >= 3 ? st.form : null }
  })
  const top = (k, min = 1) => [...rows].filter((r) => r[k] !== null && r[k] >= min).sort((a, b) => b[k] - a[k])[0]
  const low = [...rows].filter((r) => r.form !== null).sort((a, b) => a.form - b.form)[0]
  const items = [
    ['⚽', '최다 득점', top('g'), (r) => `${r.g}골`],
    ['🅰️', '최다 도움', top('a'), (r) => `${r.a}도움`],
    ['⭐', '평균 평점 (3경기+)', top('avg', 0), (r) => r.avg.toFixed(2)],
    ['🏅', '최다 MOM', top('mom'), (r) => `${r.mom}회`],
    ['🔥', '최근 폼 최고', top('form', 0), (r) => r.form.toFixed(1)],
    ['🧊', '최근 폼 부진', low && low.form < 6.6 ? low : null, (r) => r.form.toFixed(1)],
  ]
  if (!rows.some((r) => r.apps)) return <p className="small muted" style={{ marginBottom: 16 }}>시즌이 시작되면 득점·도움·평점 순위가 여기에 나옵니다.</p>
  return (
    <div className="leaders">
      {items.map(([icon, label, r, val]) => (
        <button key={label} className="card leader" disabled={!r} onClick={() => r && onPick(r.p)}>
          <span className="ld-icon">{icon}</span>
          <span className="ld-who"><span>{label}</span><strong>{r ? r.p.name : '—'}</strong></span>
          <span className="ld-val">{r ? val(r) : ''}</span>
        </button>
      ))}
    </div>
  )
}
