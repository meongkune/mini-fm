import '../press.css'
// SNS 게시물 카드 (기자회견 실시간 반응·SNS 화면 공통)
import { useState } from 'react'
import { compact } from '../game/press.js'

const KIND = { press: ['언론', 'var(--info-fg)'], pundit: ['해설가', 'var(--warn)'], player: ['선수', 'var(--good)'], club: ['구단 공식', 'var(--sec-club)'], fan: ['팬', 'var(--muted)'], rival: ['상대 팬', 'var(--bad)'] }
const hue = (s = '') => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h }

/** 해시태그·멘션 강조 */
function Rich({ text }) {
  const parts = String(text).split(/([#@][0-9A-Za-z가-힣_]+)/g)
  return parts.map((t, i) => (/^[#@]/.test(t) ? <span key={i} className="sp-tag">{t}</span> : t))
}

export default function SocialPost({ post, team, ago, fresh = false }) {
  const [liked, setLiked] = useState(false)
  const [k, color] = KIND[post.k] || KIND.fan
  const avatarBg = post.k === 'press' ? post.color || color : post.k === 'club' ? team?.color || color : `hsl(${hue(post.handle)} 45% 42%)`
  const initial = post.k === 'fan' || post.k === 'rival' ? (post.k === 'rival' ? '😈' : '⚽') : (post.name || '?').replace(/[^\p{L}]/gu, '').slice(0, 1)
  return (
    <article className={`sp sp-${post.k} ${post.mood > 0 ? 'up' : post.mood < 0 ? 'down' : ''} ${fresh ? 'fresh' : ''}`}>
      <div className="sp-av" style={{ background: avatarBg }} aria-hidden="true">{initial}</div>
      <div className="sp-body">
        <header className="sp-head">
          <b className="sp-name">{post.name}</b>
          {post.verified && <span className="sp-check" title="인증된 계정">✓</span>}
          <span className="sp-handle">{post.handle}</span>
          <span className="sp-dot">·</span>
          <span className="sp-time">{ago}</span>
          <span className="sp-kind" style={{ '--k': color }}>{k}</span>
        </header>
        <p className="sp-text"><Rich text={post.text} /></p>
        {post.quote && <blockquote className="sp-quote">🎙️ "{post.quote}"</blockquote>}
        {post.card && (
          <div className={`sp-card ${post.card.gf > post.card.ga ? 'w' : post.card.gf < post.card.ga ? 'l' : 'd'}`}>
            <span>FULL TIME</span>
            <strong>{post.card.gf} <i>–</i> {post.card.ga}</strong>
            <span>vs {post.card.opp}</span>
          </div>
        )}
        <footer className="sp-acts">
          <span>💬 {compact(post.replies)}</span>
          <span>🔁 {compact(post.rts)}</span>
          <button type="button" className={`sp-like ${liked ? 'on' : ''}`} onClick={() => setLiked((v) => !v)} aria-pressed={liked}>
            {liked ? '❤️' : '🤍'} {compact(post.likes + (liked ? 1 : 0))}
          </button>
        </footer>
      </div>
    </article>
  )
}

/** 게시 시점 → '방금', 'N라운드 전' */
export const agoOf = (r, now) => (r >= now ? '방금' : `${now - r}R 전`)
