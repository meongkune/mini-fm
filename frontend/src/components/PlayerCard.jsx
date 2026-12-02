import { playerOvr } from '../store.jsx'
import { Flag, Kit } from './Badges.jsx'
import { fitTone, roleOf } from '../engine/formation.js'
import { unavailable } from '../game/season.js'
import { keyAttrs20 } from '../game/attributes.js'
import Stars, { abilityStars, potentialStarsOf } from './Stars.jsx'
import Avatar from './Avatar.jsx'

// OVR 기준 선수 등급 — 카드 색을 정한다
export function tierOf(ovr) {
  if (ovr >= 88) return 'elite'
  if (ovr >= 82) return 'gold'
  if (ovr >= 76) return 'silver'
  return 'bronze'
}

// 카드에는 성(마지막 단어)만 크게 — 전체 이름은 툴팁
const lastName = (name) => name.split(' ').at(-1)

/** FC 스타일 세로형 선수 카드. size: 'sm'(스쿼드 그리드) | 'lg'(홈 가로 스크롤) */
/** status를 주면 카드 아래에 컨디션 막대와 부상·징계·사기 표시 */
/** slot을 주면 본 포지션과 다른 자리에서 뛸 때 'ST→LB'처럼 표시 (색 = 적합도) */
export default function PlayerCard({ player, selected = false, onClick, size = 'sm', status = null, color = null, slot = null, contractLeft = null, onInfo = null }) {
  const ovr = playerOvr(player)
  const tier = tierOf(ovr)
  const out = status ? unavailable(status) : null
  const keys = { list: keyAttrs20(player), est: !Array.isArray(player.rad) && !Array.isArray(player.gk) } // 포지션별 핵심 능력치 3개 (1~20)
  const cur = abilityStars(player)
  const pot = potentialStarsOf(player)
  const cond = Math.round(status?.cond ?? 100)
  const morale = status?.morale ?? 60
  const tired = !!status && !out && cond < 70
  // 카드 위 상태 꼬리표: 먼저 봐야 할 것부터 (이적 요청 > 계약 만료 > 불만)
  const tags = status ? [
    status.wantsOut && ['bad', '✈️ 이적 요청', '이적을 요청했습니다 — 면담하거나 판매를 검토하세요'],
    contractLeft !== null && contractLeft <= 1 && ['warn', '⏳ 계약 만료', '이번 시즌 끝나면 계약이 끝납니다 — 재계약하지 않으면 떠납니다'],
    !out && morale < 40 && ['bad', morale < 25 ? '😠 불만 큼' : '🙁 불만', `사기 ${Math.round(morale)} — 면담으로 달래거나 출전 기회를 주세요`],
  ].filter(Boolean) : []
  return (
    <button
      type="button"
      className={`pcard tier-${tier} ${size} ${selected ? 'on' : ''} ${out ? `out ${out.kind}` : ''} ${selected && tired ? 'tired' : ''}`}
      onClick={onClick}
      aria-pressed={onClick ? selected : undefined}
      title={`${player.name} · ${player.pos} · 현재 능력 ★${cur} · 잠재력 ★${pot} · ${player.age}세${out ? ` · ${out.label}: ${out.text}` : ''}`}
    >
      <span className="pc-top">
        <span className="pc-pos">{roleOf(player)}{slot && slot.role !== roleOf(player) && <i className={`pc-slot ${fitTone(slot.fit)}`} title={`${slot.role} 자리 · 능력 ${Math.round(slot.fit * 100)}% 발휘`}>→{slot.role}</i>}</span>
        <span className="pc-flag-img"><Flag nation={player.nation} size={size === 'lg' ? 18 : 14} /></span>
      </span>
      <span className="pc-avatar"><Avatar player={player} color={color || '#475569'} size={size === 'lg' ? 66 : 50} /></span>
      <span className="pc-name">{lastName(player.name)}</span>
      <span className="pc-stars"><Stars value={cur} /></span>
      <span className="pc-stats" title={keys.est ? '추정 능력치 (1~20)' : '핵심 능력치 (1~20)'}>
        {keys.list.map(([k, v]) => <span key={k}><b>{v}</b><em>{k}</em></span>)}
      </span>
      {selected && <span className="pc-check" aria-hidden="true">✓</span>}
      {status && !out && cond < 80 && <span className={`pc-condtag ${cond < 70 ? 'lo' : 'mid'}`} title={`컨디션 ${cond}% — 경기력이 약 ${Math.round((100 - cond) * 0.2)}% 떨어집니다`}>🔋{cond}%</span>}
      {tags.length > 0 && <span className="pc-tags">{tags.slice(0, 2).map(([t, l, why]) => <em key={l} className={t} title={why}>{l}</em>)}</span>}
      {onInfo && <span className="pc-info" role="button" tabIndex={0} title="선수 상세·면담·계약" onClick={(e) => { e.stopPropagation(); onInfo() }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onInfo() } }}>ⓘ</span>}
      {out && (
        <span className={`pc-out ${out.kind}`}>
          <b>{out.icon} {out.label}</b>
          {out.why !== out.label && <small>{out.why}</small>}
          <em>{out.games}경기</em>
        </span>
      )}
      {status && (
        <span className="pc-state">
          <span className="pc-cond"><i style={{ width: `${Math.round(status.cond ?? 100)}%` }} className={(status.cond ?? 100) >= 80 ? 'hi' : (status.cond ?? 100) >= 60 ? 'mid' : 'lo'} /></span>
        </span>
      )}
    </button>
  )
}
