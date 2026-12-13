// 구단 화면의 '트로피 진열장' 카드: 이 감독 생활에서 든 트로피(3D) + 이번 시즌 도전 중인 대회와 지금 상태
import { Suspense, lazy } from 'react'
import { useGame } from '../store.jsx'
import { compOf, cupStatus } from '../game/cup.js'
import { wonThisSeason } from '../game/career.js'

const TrophyRoom = lazy(() => import('./TrophyRoom.jsx'))
// 대회 종류 → 모델·선반(0 아래 · 2 위)·아이콘
const KIND = {
  league: { model: 'trophy_league', shelf: 1, icon: '🏆' },
  lc: { model: 'trophy_cup', shelf: 0, icon: '🏅' },
  ucl: { model: 'trophy_euro', shelf: 2, icon: '🏆' },
  uel: { model: 'trophy_euro', shelf: 2, icon: '🥈' },
  uecl: { model: 'trophy_euro', shelf: 2, icon: '🥉' },
}

export default function HonoursCard() {
  const { myTeam, save, data, standings, myKey, seasonOver, seasonText } = useGame()
  if (!myTeam || !data) return null
  const leagueName = data.leagueInfo?.name || '리그'
  // 지난 시즌들 (옛 저장에는 won이 없어 리그 우승만 챔피언 기록으로 되살린다)
  const past = (save.history || []).flatMap((h) => (h.won || (h.champion === save.teamId ? [{ id: 'league', name: '리그 우승' }] : [])).map((w) => ({ ...w, label: h.label })))
  // 이번 시즌: 대회는 결승에서 이긴 순간, 리그는 마지막 라운드가 끝난 뒤
  const nowWon = wonThisSeason({ ...save, cupLeague: save.cupLeague || data.leagueId }, seasonOver ? standings : null).map((w) => ({ ...w, label: '이번 시즌' }))
  const won = [...past, ...nowWon].map((w) => ({ ...w, name: w.id === 'league' ? `${leagueName} 우승` : w.name }))
  const nowIds = new Set(nowWon.map((w) => w.id))
  // 이번 시즌 도전 중
  const pos = standings.findIndex((x) => x.id === save.teamId) + 1
  const lead = standings[0]
  const me = standings[pos - 1]
  const leagueText = seasonOver ? `${pos}위로 마침` : pos === 1 ? `1위 (2위와 ${(me?.pts ?? 0) - (standings[1]?.pts ?? 0)}점 차)` : `${pos}위 · 1위와 ${(lead?.pts ?? 0) - (me?.pts ?? 0)}점 차`
  const chase = [{ id: 'league', name: leagueName, text: leagueText, out: seasonOver && pos !== 1 }]
  for (const c of save.cups || []) {
    const st = cupStatus(c, myKey)
    if (!st?.in) continue
    const k = compOf(c)
    chase.push({ id: k.id, name: k.name, text: st.text, out: !!st.out })
  }
  const items = [
    ...won.map((w) => ({ model: KIND[w.id]?.model || 'trophy_cup', shelf: KIND[w.id]?.shelf ?? 0 })),
    ...chase.filter((c) => !c.out && !nowIds.has(c.id)).map((c) => ({ model: KIND[c.id]?.model || 'trophy_cup', shelf: KIND[c.id]?.shelf ?? 0, ghost: true })),
  ].sort((a, b) => (a.ghost ? 1 : 0) - (b.ghost ? 1 : 0))
  return (
    <div className="card hon-card">
      <div className="std-head">
        <h3>트로피 진열장 <span className="small muted">든 트로피 {won.length}개</span></h3>
        <span className="small muted">{seasonText}</span>
      </div>
      <Suspense fallback={<div className="hon-3d"><p className="std-loading-msg">전시실 불러오는 중…</p></div>}>
        <TrophyRoom items={items} color={myTeam.color} />
      </Suspense>
      {won.length > 0
        ? <ul className="hon-list">{won.map((w, i) => <li key={i}><span>{KIND[w.id]?.icon || '🏆'}</span><b>{w.name}</b><em>{w.label}</em></li>)}</ul>
        : <p className="small muted">아직 든 트로피가 없습니다. 리그를 1위로 마치거나 대회 결승에서 이기면 진열장에 놓입니다.</p>}
      <div className="hon-chase">
        <span className="small muted">이번 시즌 도전 — 흐릿한 컵이 아직 남은 대회입니다</span>
        <ul>{chase.map((c) => <li key={c.id} className={c.out ? 'out' : nowIds.has(c.id) ? 'won' : ''}><b>{c.name}</b><em>{nowIds.has(c.id) ? '🏆 우승!' : c.text}</em></li>)}</ul>
      </div>
    </div>
  )
}
