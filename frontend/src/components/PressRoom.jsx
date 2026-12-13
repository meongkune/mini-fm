// 기자회견장: 스폰서 월·카메라 플래시·마이크 데스크 위에서 기자 질문에 답하고, 옆에서 SNS 반응이 실시간으로 올라온다
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Crest } from './Badges.jsx'
import SocialPost from './SocialPost.jsx'
import { OUTLETS, aiOption, classifyAnswer, followUpQuestion, fxChips, mediaLabel, pressPlayerFacts } from '../game/press.js'
import { sayToPress } from '../game/aiTalk.js'

// 색은 styles.css 의미 색 토큰: 나쁨=빨강, 주의=주황, 정보=파랑, 좋음=초록
const TRUTH = { false: ['사실과 다른 말', 'var(--bad)'], unverifiable: ['확인 안 된 주장', 'var(--warn)'] }
const TONE = { calm: ['차분', 'var(--info-fg)'], soft: ['온화', 'var(--good)'], bold: ['강경', 'var(--warn)'], harsh: ['도발·비판', 'var(--bad)'] }
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** 한 글자씩 찍히는 질문 (누르면 바로 다 보임) */
function useTyping(text, speed = 22) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (reduced()) { setN(text.length); return }
    setN(0)
    const t = setInterval(() => setN((v) => { if (v >= text.length) { clearInterval(t); return v } return v + 1 }), speed)
    return () => clearInterval(t)
  }, [text])
  return [text.slice(0, n), n >= text.length, () => setN(text.length)]
}

function sumFx(list) {
  const out = { players: {}, trust: {} }
  for (const fx of list) {
    for (const k of ['team', 'fans', 'board', 'media', 'fine']) if (fx[k]) out[k] = Math.round(((out[k] || 0) + fx[k]) * 100) / 100
    for (const k of ['players', 'trust']) for (const [id, d] of Object.entries(fx[k] || {})) out[k][id] = (out[k][id] || 0) + d
    if (fx.boost) out.boost = (out.boost || 0) + fx.boost
    if (fx.oppBoost) out.oppBoost = (out.oppBoost || 0) + fx.oppBoost
    if (fx.pledge) out.pledges = [...(out.pledges || []), fx.pledge]
  }
  return out
}

/**
 * ctx: { kind: 'pre'|'post', key, team, opp, headline }
 * onAnswer(q, opt) → { fx, posts }   onClose(answered)
 */
export default function PressRoom({ ctx, questions: initial, onAnswer, onClose, save = {}, media = 50 }) {
  const navigate = useNavigate()
  const [questions, setQuestions] = useState(initial) // 직접 답변에 기자가 재질문하면 현재 질문 바로 뒤에 끼워 넣는다
  const [idx, setIdx] = useState(0)
  const [busy, setBusy] = useState(false) // 기자들이 내 답을 듣고 해석하는 중
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, []) // 개발 모드는 붙였다 떼었다 다시 붙이므로 붙을 때마다 되살린다
  const [answers, setAnswers] = useState([]) // { q, opt, fx, posts }
  const [feed, setFeed] = useState([])
  const [flash, setFlash] = useState(0)
  const [mine, setMine] = useState('') // 직접 답변 입력
  const [writing, setWriting] = useState(false)
  const q = questions[idx]
  const cur = answers[idx]
  const done = idx >= questions.length
  const [typed, typedAll, skipTyping] = useTyping(q ? q.text : '')
  const names = useMemo(() => Object.fromEntries(ctx.team.players.map((p) => [p.id, p.name])), [ctx.team])
  const [mIcon, mText] = mediaLabel(media)

  // 들어올 때 카메라 플래시
  useEffect(() => { setFlash((f) => f + 1) }, [])
  // 반응이 시간차로 하나씩 올라온다
  const pushPosts = (posts) => {
    if (reduced()) { setFeed((f) => [...posts.map((p) => ({ ...p, fresh: true })), ...f]); return }
    posts.forEach((p, i) => setTimeout(() => setFeed((f) => [{ ...p, fresh: true }, ...f.map((x) => ({ ...x, fresh: false }))]), 350 + i * 520))
  }
  // 직접 답변: 기자단이 문장의 뜻·세기·사실 여부를 읽는다 (대화 서버). 연결이 안 되면 단어 규칙으로 해석
  const answerMine = async () => {
    const text = mine.trim()
    if (!text || cur || busy) return
    const rule = classifyAnswer(q, text)
    setBusy(true)
    const earlier = answers.filter(Boolean).map((a) => ({ q: a.q.text, a: a.opt.line }))
    const ai = await sayToPress({ q, text, ctx, playerFacts: pressPlayerFacts(q, ctx.team, save), earlier })
    if (!alive.current) return
    setBusy(false)
    answer(ai.failed ? { ...rule.opt, why: rule.why } : aiOption(q, text, ai, rule))
    // 재질문: 원래 질문에만 한 번 (재질문의 재질문은 없음)
    if (!ai.failed && ai.followUp && !q.followUp) setQuestions((list) => [...list.slice(0, idx + 1), followUpQuestion(q, ai.followUp), ...list.slice(idx + 1)])
    setMine(''); setWriting(false)
  }
  const answer = (opt) => {
    if (cur) return
    const r = onAnswer(q, opt)
    setAnswers((a) => { const n = [...a]; n[idx] = { q, opt, fx: r.fx, posts: r.posts }; return n })
    setFlash((f) => f + 1)
    pushPosts(r.posts)
  }
  const finish = (go) => {
    onClose(answers.filter(Boolean).map((a) => ({ q: a.q.text, a: a.opt.line })))
    if (go) navigate('/social')
  }
  // Esc로 닫기
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape' && e.target.tagName !== 'TEXTAREA') finish(false) }
    addEventListener('keydown', h)
    return () => removeEventListener('keydown', h)
  })

  const total = sumFx(answers.filter(Boolean).map((a) => a.fx))
  const wall = Array.from({ length: 52 }, (_, i) => i)
  return (
    <div className="press" role="dialog" aria-modal="true" aria-label={ctx.kind === 'pre' ? '경기 전 기자회견' : '경기 후 기자회견'} style={{ '--c': ctx.team.color || '#64748b' }}>
      {/* 배경: Blender로 렌더한 기자회견장. 뒤 보드 자리에 구단 색과 엠블럼·이름을 얹는다 */}
      <div className="press-bg" aria-hidden="true"><div className="press-clip"><div className="press-shot">
        <div className="press-wall">
          {wall.map((i) => (i % 3 === 1
            ? <span key={i} className="pw-crest"><Crest team={ctx.team} size={24} /></span>
            : <span key={i} className={`pw-word ${i % 3 === 2 ? 'alt' : ''}`}>{i % 3 === 0 ? (ctx.team.short || ctx.team.name).toUpperCase().slice(0, 8) : 'MINI FM'}</span>))}
        </div>
      </div></div></div>
      <div className="press-stage">
        <div className="press-light" aria-hidden="true" />
        <div key={flash} className="press-flashes" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ '--x': `${8 + ((i * 37 + flash * 23) % 84)}%`, '--y': `${10 + ((i * 53 + flash * 11) % 60)}%`, '--d': `${i * 0.13}s` }} />)}
        </div>

        <header className="press-top">
          <span className="press-live"><i />LIVE</span>
          <strong>{ctx.kind === 'pre' ? '경기 전 기자회견' : '경기 후 기자회견'}</strong>
          <span className="press-vs">{ctx.headline}</span>
          <span className="grow" />
          <span className="press-media" title="언론 관계: 낮을수록 질문이 날카로워집니다">{mIcon} 언론 {mText}</span>
          <button className="press-x" onClick={() => finish(false)} aria-label="기자회견 끝내기">✕</button>
        </header>

        <div className="press-main">
          {!done ? (
            <section className="press-qa" key={idx}>
              <div className="press-progress">{questions.map((_, i) => <i key={i} className={i < idx ? 'done' : i === idx ? 'now' : ''} />)}</div>
              <div className="press-q" onClick={skipTyping}>
                <div className="rq-av" style={{ background: q.reporter.color }}>{q.reporter.name.slice(0, 1)}</div>
                <div>
                  <div className="rq-who"><b>{q.reporter.name} 기자</b> <span>{q.reporter.outlet}</span> <em>{q.topic}</em></div>
                  <p className="rq-text">{typed}{!typedAll && <span className="caret" />}</p>
                  {q.why && (
                    <p className="rq-why">📌 {q.why}{q.link && <> · <button type="button" className="linkish" onClick={(e) => { e.stopPropagation(); finish(false); navigate(q.link[0]) }}>{q.link[1]} →</button></>}</p>
                  )}
                </div>
              </div>
              {!cur && typedAll && (
                <div className="press-opts">
                  {q.options.map((o, i) => (
                    <button key={o.key} className="press-opt" style={{ '--t': TONE[o.tone][1], '--i': i }} onClick={() => answer(o)}>
                      <span className="po-tone">{TONE[o.tone][0]}</span>
                      <b>{o.label}</b>
                      <span className="po-line">"{o.line}"</span>
                      {o.impact?.length > 0 && <span className="po-impact">영향: {o.impact.join(' · ')}</span>}
                    </button>
                  ))}
                  {!writing ? (
                    <button className="press-opt press-own" style={{ '--t': 'var(--text)', '--i': q.options.length }} onClick={() => setWriting(true)}>
                      <span className="po-tone">직접</span>
                      <b>✍️ 내 말로 답하기</b>
                      <span className="po-line">쓴 문장의 뜻·말투·사실 여부를 기자들이 읽고, 애매하거나 사실과 다르면 다시 캐묻습니다</span>
                    </button>
                  ) : (
                    <div className="press-write">
                      <textarea autoFocus maxLength={200} rows={3} value={mine} disabled={busy} placeholder="예: 오늘 판정은 납득하기 어렵습니다. 그래도 선수들은 끝까지 싸웠어요." onChange={(e) => setMine(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); answerMine() } if (e.key === 'Escape') { e.stopPropagation(); setWriting(false) } }} />
                      <div className="pw-row">
                        <span className="muted small">{busy ? '기자들이 받아 적는 중…' : `${mine.length}/200 · Enter로 답변`}</span>
                        <button className="btn ghost small" disabled={busy} onClick={() => setWriting(false)}>취소</button>
                        <button className="btn small" disabled={!mine.trim() || busy} onClick={answerMine}>{busy ? '…' : '답변'}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {cur && (
                <div className="press-a">
                  <div className="pa-bubble">
                    <span className="pa-who"><Crest team={ctx.team} size={16} /> {ctx.team.short || ctx.team.name} 감독</span>
                    {cur.opt.custom && (
                      <span className="pa-read">
                        기자들의 해석: <b>{cur.opt.as}</b>{cur.opt.rude ? ' + 막말 논란' : ''}
                        {TRUTH[cur.opt.truth] && <em className="pa-truth" style={{ '--t': TRUTH[cur.opt.truth][1] }}>{TRUTH[cur.opt.truth][0]}</em>}
                        {cur.opt.intensity >= 3 && <em className="pa-truth" style={{ '--t': 'var(--bad)' }}>격한 어조</em>}
                        {cur.opt.why && <small> — {cur.opt.why}</small>}
                      </span>
                    )}
                    "{cur.opt.line}"
                  </div>
                  <div className="pa-fx">
                    {fxChips(cur.fx, names).map(([t, good], i) => <span key={i} className={`fxc ${good === true ? 'up' : good === false ? 'down' : ''}`} style={{ '--i': i }}>{t}</span>)}
                    {!fxChips(cur.fx, names).length && <span className="fxc">큰 반향 없음</span>}
                  </div>
                  <button className="btn wide" onClick={() => setIdx((i) => i + 1)}>{questions[idx + 1]?.followUp ? `${questions[idx + 1].reporter.name} 기자의 재질문 ▶` : idx + 1 < questions.length ? '다음 질문 ▶' : '회견 마치기 ▶'}</button>
                </div>
              )}
            </section>
          ) : (
            <section className="press-qa press-end">
              <h3>🎙️ 회견 종료</h3>
              <p className="muted small">한 말은 메시지함에 기록되고, 반응은 SNS에 계속 남습니다.</p>
              <div className="pa-fx big">
                {fxChips(total, names).map(([t, good], i) => <span key={i} className={`fxc ${good === true ? 'up' : good === false ? 'down' : ''}`} style={{ '--i': i }}>{t}</span>)}
                {!fxChips(total, names).length && <span className="fxc">조용히 지나갔습니다</span>}
              </div>
              {total.pledges?.length > 0 && <p className="small">🤝 공약: {total.pledges.map((p) => `"${p.say || p.text}"`).join(', ')} — {ctx.kind === 'pre' ? '이번' : '다음'} 경기 결과로 판정됩니다 (지키면 민심↑, 못 지키면 민심↓)</p>}
              {ctx.kind === 'pre' && <p className="small muted">기세 보정은 이번 경기에만 적용됩니다.</p>}
              <div className="row">
                <button className="btn ghost" onClick={() => finish(true)}>📱 SNS 반응 보기</button>
                <button className="btn" onClick={() => finish(false)}>{ctx.kind === 'pre' ? '경기장으로 ▶' : '닫기'}</button>
              </div>
            </section>
          )}

          {/* 기자석 + 마이크 데스크 */}
          <div className="press-desk" aria-hidden="true">
            <div className="mics">{OUTLETS.slice(0, 4).map((o) => <span key={o.id} className="mic" style={{ '--m': o.color }}><i /></span>)}</div>
            <div className="plate"><Crest team={ctx.team} size={18} /> {ctx.team.name} · 감독</div>
          </div>
        </div>

        <aside className="press-feed" aria-live="polite">
          <div className="pf-head"><span className="pf-dot" />실시간 반응 <small>{feed.length ? `${feed.length}개` : '답하면 올라옵니다'}</small></div>
          <div className="pf-list">
            {feed.map((p) => <SocialPost key={p.id} post={p} team={ctx.team} ago="방금" fresh={p.fresh} />)}
          </div>
        </aside>
      </div>
    </div>
  )
}
