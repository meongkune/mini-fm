// 이적·임대·재계약 서명 연출: 밤 단장실 책상(Blender 렌더) 위에 계약서가 올라오고,
// 만년필(Blender 렌더, 투명)이 서명 선을 따라 움직이며 사인 → 구단 도장이 찍히고 → '공식 발표'.
// 가볍게: 그림 2장 + CSS 애니메이션만 (3D 엔진 없음). 아무 데나 누르면 바로 끝 장면으로. 움직임 줄이기 설정이면 애니메이션 없이 끝 장면.
import { useEffect, useMemo, useState } from 'react'
import { Crest } from './Badges.jsx'
import Avatar from './Avatar.jsx'

const BASE = import.meta.env.BASE_URL || '/'
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

/** 이름으로 정해지는 흘림 서명 선 (같은 선수는 늘 같은 서명). 260×70 칸 안의 SVG 경로 */
export function signaturePath(name) {
  let h = hash(name)
  const rnd = () => { h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h % 1000) / 1000 }
  const letters = Math.min(7, Math.max(4, String(name).replace(/\s/g, '').length))
  let x = 12
  let y = 44
  let d = `M ${x} ${y}`
  // 첫 글자: 크게 위로 솟는 고리
  d += ` C ${x + 4} ${y - 40}, ${x + 30} ${y - 38}, ${x + 18} ${y - 2}`
  x += 18
  y -= 2
  for (let i = 0; i < letters; i++) {
    // 글자마다 모양을 섞는다: 높은 고리(l·h) / 낮은 물결(n·m) / 아래로 빠지는 꼬리(g·y) / 작은 눈(e)
    const kind = (h = Math.imul(h ^ (i + 7), 2654435761) >>> 0) % 4
    const w = 12 + rnd() * 16
    const sl = 5 + rnd() * 5 // 오른쪽으로 기우는 정도
    if (kind === 0) d += ` C ${(x + sl).toFixed(1)} ${(y - 30 - rnd() * 8).toFixed(1)}, ${(x + w * 0.9 + sl).toFixed(1)} ${(y - 34).toFixed(1)}, ${(x + w * 0.45).toFixed(1)} ${(y + 1).toFixed(1)}`
    else if (kind === 1) d += ` C ${(x + w * 0.2).toFixed(1)} ${(y - 12).toFixed(1)}, ${(x + w * 0.5).toFixed(1)} ${(y - 12).toFixed(1)}, ${(x + w * 0.55).toFixed(1)} ${y.toFixed(1)}`
    else if (kind === 2) d += ` C ${(x + w * 0.3).toFixed(1)} ${(y - 10).toFixed(1)}, ${(x + w * 0.7).toFixed(1)} ${(y + 22).toFixed(1)}, ${(x + w * 0.2).toFixed(1)} ${(y + 16).toFixed(1)} S ${(x + w * 0.4).toFixed(1)} ${(y - 4).toFixed(1)}, ${(x + w * 0.6).toFixed(1)} ${(y - 2).toFixed(1)}`
    else d += ` C ${(x + w * 0.6).toFixed(1)} ${(y - 2).toFixed(1)}, ${(x + w * 0.5).toFixed(1)} ${(y - 12).toFixed(1)}, ${(x + w * 0.3).toFixed(1)} ${(y - 6).toFixed(1)} S ${(x + w * 0.4).toFixed(1)} ${(y + 3).toFixed(1)}, ${(x + w * 0.6).toFixed(1)} ${y.toFixed(1)}`
    d += ` S ${(x + w * 0.9).toFixed(1)} ${(y + 3).toFixed(1)}, ${(x + w).toFixed(1)} ${(y - 1).toFixed(1)}`
    x += w
    y += (rnd() - 0.55) * 2.5 // 끝으로 갈수록 살짝 올라감
    if (x > 205) break
  }
  // 끝: 아래로 길게 긋는 밑줄 장식
  d += ` C ${x + 14} ${y - 10}, ${x + 10} ${y + 16}, ${x - 40} ${y + 14} S ${Math.max(30, x - 150)} ${y + 18}, ${Math.max(20, x - 170)} ${y + 10}`
  return d
}

/**
 * kind: 'buy' | 'loan' | 'free' | 'renew'
 * terms: [[이름, 값(노드)]] — 계약서에 적힐 조건
 */
export default function SigningCeremony({ player, from, to, kind = 'buy', terms = [], onClose, onSquad }) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [phase, setPhase] = useState(reduce ? 3 : 0) // 0 종이 올라옴 · 1 서명 · 2 도장 · 3 발표
  const path = useMemo(() => signaturePath(player?.name || ''), [player?.name])
  useEffect(() => {
    if (reduce) return
    const t = [setTimeout(() => setPhase(1), 650), setTimeout(() => setPhase(2), 2350), setTimeout(() => setPhase(3), 3000)]
    return () => t.forEach(clearTimeout)
  }, [reduce])
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  if (!player || !to) return null
  const title = kind === 'loan' ? '임대 계약서' : kind === 'renew' ? '재계약서' : '이적 계약서'
  const head = kind === 'loan' ? '임대 합류' : kind === 'renew' ? '재계약 완료' : kind === 'free' ? 'FA 영입 완료' : '이적 완료'
  return (
    <div className={`sign-wrap ph${phase}`} style={{ '--club': to.color || '#e5e7eb', '--desk': `url(${BASE}scenes/sign-desk.webp)` }} onClick={() => phase < 3 && setPhase(3)} role="dialog" aria-label={`${player.name} ${title}`}>
      <div className="sign-stage">
        <div className="sign-paper">
          <div className="sp-head">
            <Crest team={to} size={30} />
            <div><small>{to.name}</small><b>{title}</b></div>
            <span className="sp-no">No. {String(hash(player.id || player.name) % 90000 + 10000)}</span>
          </div>
          <div className="sp-who">
            <Avatar player={player} color={to.color} size={44} number={false} />
            <div><b>{player.name}</b><small>{player.role || player.pos} · {player.age}세</small></div>
            {from && kind !== 'renew' && (
              <span className="sp-move"><Crest team={from} size={20} /><i>→</i><Crest team={to} size={20} /></span>
            )}
          </div>
          <dl className="sp-terms">
            {terms.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <div className="sp-sign">
            <div className="sp-line">
              <div className="sig-box">
                <svg width="260" height="70" viewBox="0 0 260 70" aria-hidden="true">
                  <path d={path} pathLength="1" className="sig-ink" />
                </svg>
                <img className="sig-pen" src={`${BASE}scenes/sign-pen.webp`} alt="" style={{ offsetPath: `path('${path}')` }} />
              </div>
              <small>선수 서명</small>
            </div>
            <div className="sp-seal" aria-hidden="true">
              <Crest team={to} size={34} />
              <span>OFFICIAL</span>
            </div>
          </div>
          <i className="sp-sheen" aria-hidden="true" />
        </div>
        <div className="sign-news">
          <span className="sn-tag">📣 공식 발표</span>
          <h2>{player.name} <span>{head}</span></h2>
          <p>{kind === 'renew' ? `${to.name}와 계약을 연장했습니다.` : kind === 'loan' ? `${from?.name || ''}에서 시즌 끝까지 임대로 합류합니다.` : `${from?.name ? `${from.name}에서 ` : ''}${to.name}에 합류합니다.`}</p>
          <div className="row">
            {onSquad && <button className="btn ghost" onClick={(e) => { e.stopPropagation(); onSquad() }}>👥 스쿼드에서 보기</button>}
            <button className="btn" onClick={(e) => { e.stopPropagation(); onClose?.() }}>확인</button>
          </div>
        </div>
      </div>
      {phase < 3 && <span className="sign-skip">눌러서 건너뛰기</span>}
    </div>
  )
}
