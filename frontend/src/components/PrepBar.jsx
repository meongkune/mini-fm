// 경기 준비 흐름 바: 어느 탭에 있든 "다음 경기까지 무엇이 남았는지"를 한 줄로 보여 주고, 눌러서 바로 그 탭으로 간다
// 홈 → 스쿼드·전술(선발 문제) → 메시지(답할 것) → 이적 시장(열렸을 때) → 경기
import { Link, useLocation } from 'react-router-dom'
import { useGame } from '../store.jsx'
import { buildSlots, fitOf } from '../engine/formation.js'
import { unavailable } from '../game/season.js'
import { needsAnswer } from '../pages/Inbox.jsx'
import { Crest } from './Badges.jsx'
import { roleScore } from '../game/attributes.js'
import { roleOf } from '../engine/formation.js'

/** 지금 선발의 문제: 출전 불가·빈 자리·지친 선수·어색한 자리 (스쿼드·전술·홈이 같은 기준을 쓴다) */
export function lineupIssues(team, save, status) {
  const slots = buildSlots(save.formation)
  const byId = Object.fromEntries(team.players.map((p) => [p.id, p]))
  const lineup = slots.map((_, i) => save.lineup?.[i] ?? null)
  const out = [], tired = [], misfit = []
  let empty = 0
  lineup.forEach((id, i) => {
    const p = byId[id]
    if (!p) { empty++; return }
    const st = status[p.id] || {}
    if (unavailable(st)) out.push({ p, i, why: unavailable(st) })
    else if ((st.cond ?? 100) < 70) tired.push({ p, i, cond: Math.round(st.cond ?? 100) })
    const fit = fitOf(p, slots[i].role)
    if (fit < 0.82) misfit.push({ p, i, role: slots[i].role, fit })
  })
  tired.sort((a, b) => a.cond - b.cond)
  return { out, tired, misfit, empty, total: out.length + tired.length + misfit.length + empty }
}

export default function PrepBar() {
  const { myTeam, save, status, nextFixture, transferWindow, seasonOver, totalRounds } = useGame()
  const { pathname } = useLocation()
  if (!myTeam || !save || pathname === '/match' || pathname.startsWith('/save') || pathname === '/privacy') return null
  if (seasonOver) {
    return (
      <div className="prep-bar" style={{ '--c': myTeam.color }}>
        <span className="pb-next">🏁 시즌 종료</span>
        <Link className="pb-go" to="/">시즌 마감 ▶</Link>
      </div>
    )
  }
  const iss = lineupIssues(myTeam, save, status)
  const answer = (save.inbox || []).filter(needsAnswer).length
  const opp = nextFixture && (nextFixture.isHome ? nextFixture.awayTeam : nextFixture.homeTeam)
  const chips = [
    iss.out.length > 0 && ['bad', `🚑 출전 불가 ${iss.out.length}`, '/tactics', `선발에 ${iss.out.map((x) => x.p.name).join(', ')} — 뛸 수 없습니다`],
    iss.empty > 0 && ['bad', `⬜ 빈 자리 ${iss.empty}`, '/tactics', '선발 11명이 다 차지 않았습니다'],
    iss.tired.length > 0 && ['warn', `🔋 지친 선발 ${iss.tired.length}`, '/tactics', iss.tired.map((x) => `${x.p.name} ${x.cond}%`).join(', ')],
    iss.misfit.length > 0 && ['warn', `🧩 어색한 자리 ${iss.misfit.length}`, '/tactics', iss.misfit.map((x) => `${x.p.name} → ${x.role}`).join(', ')],
    answer > 0 && ['warn', `✉️ 답할 메시지 ${answer}`, '/inbox', '선수 면담 요청·이적 제안에 답하지 않았습니다'],
    transferWindow?.open && ['info', `🔄 ${transferWindow.label}`, '/transfer', '지금 선수를 사고팔 수 있습니다'],
  ].filter(Boolean)
  const ready = !iss.out.length && !iss.empty
  return (
    <div className="prep-bar" style={{ '--c': myTeam.color }}>
      {opp && (
        <span className="pb-next" title={`다음 경기: ${opp.name} (${nextFixture.isHome ? '홈' : '원정'})`}>
          <small>{nextFixture.cup ? (nextFixture.comp?.short || '컵') : `${save.round + 1}/${totalRounds}R`}</small>
          <Crest team={opp} size={18} />
          <b>{opp.short || opp.name}</b>
          <small>{nextFixture.isHome ? '홈' : '원정'}</small>
        </span>
      )}
      <span className="pb-chips">
        {chips.length ? chips.map(([tone, text, to, title]) => <Link key={text} to={to} className={`pb-chip ${tone}`} title={title}>{text}</Link>)
          : <span className="pb-chip ok">✅ 경기 준비 완료</span>}
      </span>
      <Link className={`pb-go ${ready ? '' : 'hold'}`} to="/match" title={ready ? '경기 화면으로' : '선발에 뛸 수 없는 선수가 있거나 자리가 비었습니다'}>경기 ▶</Link>
    </div>
  )
}


/** 선발 문제 목록: 얼굴·이름·수치를 크게, 줄마다 '교체'(바로 바꾸기)와 '상세' */
export function IssueList({ team, save, status, update, onDetail }) {
  const iss = lineupIssues(team, save, status)
  const rows = [
    ...iss.out.map((x) => ({ ...x, tone: 'bad', icon: x.why.icon, metric: x.why.label, sub: x.why.text })),
    ...iss.tired.map((x) => ({ ...x, tone: 'warn', icon: '🔋', metric: `${x.cond}%`, sub: `컨디션 낮음 · 경기력 약 −${Math.round((100 - x.cond) * 0.2)}%` })),
    ...iss.misfit.filter((m) => !iss.out.some((o) => o.i === m.i) && !iss.tired.some((t) => t.i === m.i)).map((x) => ({ ...x, tone: 'warn', icon: '🧩', metric: `${Math.round(x.fit * 100)}%`, sub: `${x.role} 자리는 어색함 · 능력 ${Math.round(x.fit * 100)}%만 발휘` })),
  ]
  if (!rows.length && !iss.empty) return null
  const subFor = (i) => {
    const role = buildSlots(save.formation)[i].role
    const inXI = new Set(save.lineup || [])
    let best = null
    for (const p of team.players) {
      if (inXI.has(p.id) || unavailable(status[p.id])) continue
      const cond = status[p.id]?.cond ?? 100
      const fit = fitOf(p, role)
      if (cond < 75 || fit < 0.9) continue
      const sc = roleScore(p, role) * fit * (0.72 + 0.28 * cond / 100) // 그 자리에서 실제로 내는 능력 (전술 경기장 숫자와 같은 기준)
      if (!best || sc > best.sc) best = { p, sc, cond: Math.round(cond) }
    }
    return best
  }
  const swap = (i, p) => { const next = buildSlots(save.formation).map((_, j) => save.lineup?.[j] ?? null); next[i] = p.id; update({ lineup: next }) }
  const fixAll = () => {
    const next = buildSlots(save.formation).map((_, j) => save.lineup?.[j] ?? null)
    const used = new Set(next)
    for (const r of rows) {
      const role = buildSlots(save.formation)[r.i].role
      let best = null
      for (const p of team.players) {
        if (used.has(p.id) || unavailable(status[p.id])) continue
        const cond = status[p.id]?.cond ?? 100
        const fit = fitOf(p, role)
        if (cond < 75 || fit < 0.9) continue
        const sc = roleScore(p, role) * fit * (0.72 + 0.28 * cond / 100) // 그 자리에서 실제로 내는 능력 (전술 경기장 숫자와 같은 기준)
        if (!best || sc > best.sc) best = { p, sc }
      }
      if (best) { used.delete(next[r.i]); next[r.i] = best.p.id; used.add(best.p.id) }
    }
    update({ lineup: next })
  }
  return (
    <div className="issue-box">
      <div className="ib-head">
        <b>⚠️ 선발 점검 {rows.length + (iss.empty ? 1 : 0)}건</b>
        {rows.length > 1 && <button className="btn small" onClick={fixAll}>한 번에 교체</button>}
      </div>
      {iss.empty > 0 && <div className="ib-row bad"><span className="ib-ico">⬜</span><span className="ib-who"><strong>빈 자리 {iss.empty}곳</strong><small>'자동 선발'이나 경기장 자리를 눌러 채우세요</small></span></div>}
      {rows.map((r) => {
        const s = subFor(r.i)
        return (
          <div key={`${r.p.id}-${r.tone}`} className={`ib-row ${r.tone}`}>
            <span className="ib-ico">{r.icon}</span>
            <span className="ib-who"><strong>{r.p.name}</strong><small>{r.sub}</small></span>
            <b className="ib-metric">{r.metric}</b>
            <span className="ib-act">
              {s ? <button className="btn small" title={`${s.p.name} (${roleOf(s.p)} · 컨디션 ${s.cond}%)로 바꾸기`} onClick={() => swap(r.i, s.p)}>↔ {s.p.name.split(' ').at(-1)} <small>{roleOf(s.p)} · 🔋{s.cond}%</small></button> : <small className="muted">교체 후보 없음</small>}
              {onDetail && <button className="btn small ghost" onClick={() => onDetail(r.p)}>상세</button>}
            </span>
          </div>
        )
      })}
    </div>
  )
}
