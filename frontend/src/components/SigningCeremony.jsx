// 이적·임대·재계약 서명 연출: 밤 단장실 책상(Blender 렌더) 위에 계약서가 올라오고,
// 만년필(Blender 렌더, 투명)이 서명 선을 따라 움직이며 사인 → 구단 도장이 찍히고 → '공식 발표'.
// 선수가 사인한 뒤 감독(사용자) 서명: 처음 한 번은 직접 그려서 저장하고, 다음 계약부터는 저장한 서명을 펜이 그대로 따라 쓴다.
// 가볍게: 그림 2장 + CSS 애니메이션만 (3D 엔진 없음). 아무 데나 누르면 바로 끝 장면으로. 움직임 줄이기 설정이면 애니메이션 없이 끝 장면.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '../store.jsx'
import { fmtDate } from '../game/calendar.js'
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

/** 손으로 그린 점들 → 부드러운 SVG 경로 (중점 2차 곡선), 좌표는 정수로 줄여 저장 크기를 작게 */
function strokesToPath(strokes) {
  return strokes.filter((pts) => pts.length > 1).map((pts) => {
    let d = `M${pts[0][0]} ${pts[0][1]}`
    for (let i = 1; i < pts.length - 1; i++) d += ` Q${pts[i][0]} ${pts[i][1]} ${Math.round((pts[i][0] + pts[i + 1][0]) / 2)} ${Math.round((pts[i][1] + pts[i + 1][1]) / 2)}`
    const l = pts[pts.length - 1]
    return `${d} L${l[0]} ${l[1]}`
  }).join(' ')
}

/** 감독 서명 칸: 마우스·손가락으로 그린다 */
function SignPad({ onDone, onCancel }) {
  const [strokes, setStrokes] = useState([])
  const box = useRef(null)
  const drawing = useRef(false)
  const at = (e) => {
    const r = box.current.getBoundingClientRect()
    return [Math.round(((e.clientX - r.left) / r.width) * 260), Math.round(((e.clientY - r.top) / r.height) * 70)]
  }
  const down = (e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); drawing.current = true; setStrokes((s) => [...s, [at(e)]]) }
  const move = (e) => {
    if (!drawing.current) return
    const p = at(e)
    setStrokes((s) => {
      const last = s[s.length - 1]
      const q = last[last.length - 1]
      if (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) < 3) return s
      return [...s.slice(0, -1), [...last, p]]
    })
  }
  const up = () => { drawing.current = false }
  const ink = strokes.reduce((a, pts) => a + pts.length, 0)
  const path = strokesToPath(strokes)
  return (
    <div className="sig-pad-wrap" onClick={(e) => e.stopPropagation()}>
      <svg ref={box} className="sig-pad" width="260" height="70" viewBox="0 0 260 70" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}>
        {!ink && <text x="130" y="40" textAnchor="middle">여기에 서명해 주세요</text>}
        <path d={path} className="sig-ink drawn" />
      </svg>
      <div className="sig-pad-act">
        <button type="button" className="btn small ghost" disabled={!ink} onClick={() => setStrokes([])}>지우기</button>
        {onCancel && <button type="button" className="btn small ghost" onClick={onCancel}>취소</button>}
        <button type="button" className="btn small" disabled={ink < 8} onClick={() => onDone(path)}>✒️ 서명 완료</button>
      </div>
      <small className="sig-pad-note">한 번 남기면 이 브라우저 저장에 같이 보관돼, 다음 계약부터 자동으로 들어갑니다.</small>
    </div>
  )
}

/**
 * kind: 'buy' | 'loan' | 'free' | 'renew'
 * terms: [[이름, 값(노드)]] — 계약서에 적힐 조건
 * until: 계약이 끝나는 시즌 번호 (1 = 데이터 첫 시즌) — 게임 달력으로 만료일을 적는다
 */
export default function SigningCeremony({ player, from, to, kind = 'buy', terms = [], until = null, onClose, onSquad }) {
  const { save, today, endOf, setManagerSign } = useGame()
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [mine, setMine] = useState(save?.managerSign || null) // 저장된 감독 서명
  const [hand, setHand] = useState(false) // 방금 손으로 그림 (다시 그리는 애니메이션 없이 바로 보임)
  const [redo, setRedo] = useState(false) // 서명 바꾸기
  // 0 종이 올라옴 · 1 선수 서명 · 2 감독 서명 · 3 도장 · 4 발표
  const [phase, setPhase] = useState(reduce ? (save?.managerSign ? 4 : 2) : 0)
  const path = useMemo(() => signaturePath(player?.name || ''), [player?.name])
  useEffect(() => {
    if (reduce) return
    const t = [setTimeout(() => setPhase(1), 650), setTimeout(() => setPhase(2), 2250)]
    if (save?.managerSign) t.push(setTimeout(() => setPhase((p) => (p === 2 ? 3 : p)), 3450), setTimeout(() => setPhase((p) => (p === 3 ? 4 : p)), 4100))
    return () => t.forEach(clearTimeout)
  }, [reduce]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  if (!player || !to) return null
  const padOpen = phase === 2 && (!mine || redo)
  const signed = (d) => {
    setManagerSign(d)
    setMine(d)
    setHand(true)
    setRedo(false)
    setPhase(3)
    setTimeout(() => setPhase(4), reduce ? 0 : 650)
  }
  const skip = () => {
    if (phase >= 4 || padOpen) return
    if (!mine) setPhase(2)
    else { setHand(true); setPhase(4) }
  }
  const end = until != null && endOf ? endOf(until) : null
  const endTxt = end ? fmtDate(end) : ''
  const dateRow = end ? [[kind === 'loan' ? '임대 기간' : kind === 'renew' ? '새 만료일' : '계약 기간', kind === 'renew' ? `${endTxt}까지` : `${fmtDate(today)} ~ ${endTxt}`]] : []
  const title = kind === 'loan' ? '임대 계약서' : kind === 'renew' ? '재계약서' : '이적 계약서'
  const head = kind === 'loan' ? '임대 합류' : kind === 'renew' ? '재계약 완료' : kind === 'free' ? 'FA 영입 완료' : '이적 완료'
  const ym = end ? `${end.getUTCFullYear()}년 ${end.getUTCMonth() + 1}월 ${end.getUTCDate()}일` : ''
  const news = kind === 'renew' ? `${to.name}와 ${ym ? `${ym}까지` : ''} 계약을 연장했습니다.`
    : kind === 'loan' ? `${from?.name ? `${from.name}에서 ` : ''}${ym ? `${ym}까지` : '이번 시즌 끝까지'} 임대로 합류합니다.`
    : `${from?.name ? `${from.name}에서 ` : ''}${to.name}에 합류합니다.${ym ? ` 계약은 ${ym}까지.` : ''}`
  return (
    <div className={`sign-wrap ph${phase}${hand ? ' hand' : ''}`} style={{ '--club': to.color || '#e5e7eb', '--desk': `url(${BASE}scenes/sign-desk.webp)` }} onClick={skip} role="dialog" aria-label={`${player.name} ${title}`}>
      <div className="sign-stage">
        <div className="sign-paper">
          <div className="sp-head">
            <Crest team={to} size={30} />
            <div><small>{to.name}</small><b>{title}</b></div>
            <span className="sp-no">No. {String(hash(player.id || player.name) % 90000 + 10000)}{today && <em>서명일 {fmtDate(today)}</em>}</span>
          </div>
          <div className="sp-who">
            <Avatar player={player} color={to.color} size={44} number={false} />
            <div><b>{player.name}</b><small>{player.role || player.pos} · {player.age}세</small></div>
            {from && kind !== 'renew' && (
              <span className="sp-move"><Crest team={from} size={20} /><i>→</i><Crest team={to} size={20} /></span>
            )}
          </div>
          <dl className="sp-terms">
            {[...dateRow, ...terms].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <div className="sp-sign">
            <div className="sp-line">
              <div className="sig-box">
                <svg width="260" height="70" viewBox="0 0 260 70" aria-hidden="true">
                  <path d={path} pathLength="1" className="sig-ink pl" />
                </svg>
                <img className="sig-pen pl" src={`${BASE}scenes/sign-pen.webp`} alt="" style={{ offsetPath: `path('${path}')` }} />
              </div>
              <small>선수 서명 · {player.name}</small>
            </div>
            <div className={`sp-line me${padOpen ? ' pad' : ''}`}>
              {padOpen ? <SignPad onDone={signed} onCancel={redo ? () => { setRedo(false); setPhase(4) } : null} /> : (
                <div className="sig-box">
                  {mine && (
                    <svg width="260" height="70" viewBox="0 0 260 70" aria-hidden="true">
                      <path d={mine} pathLength="1" className="sig-ink me" />
                    </svg>
                  )}
                  {mine && <img className="sig-pen me" src={`${BASE}scenes/sign-pen.webp`} alt="" style={{ offsetPath: `path('${mine}')` }} />}
                </div>
              )}
              <small>감독 서명 · {to.name}</small>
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
          <p>{news}</p>
          <div className="row">
            {onSquad && <button className="btn ghost" onClick={(e) => { e.stopPropagation(); onSquad() }}>👥 스쿼드에서 보기</button>}
            <button className="btn" onClick={(e) => { e.stopPropagation(); onClose?.() }}>확인</button>
          </div>
          <button className="linkish small sn-resign" onClick={(e) => { e.stopPropagation(); setRedo(true); setPhase(2) }}>✍️ 내 서명 다시 하기</button>
        </div>
      </div>
      {phase < 4 && !padOpen && <span className="sign-skip">눌러서 건너뛰기</span>}
      {padOpen && <span className="sign-skip">감독님 서명 차례입니다</span>}
    </div>
  )
}
