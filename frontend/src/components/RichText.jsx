// 메시지 본문을 읽기 쉽게: 문장마다 줄을 나누고, 핵심 숫자를 눈에 띄게.
//   금액 → 노란 칩(유로 굵게, 원화 작게) · 'A → B' 금액 변화는 한 덩어리 + 차이(▲▼)
//   '사기 63 → 69' 같은 수치 변화 → 색 칩(오르면 초록, 내리면 빨강) · '평점 7.7' → 평점 배지
//   이적 소식 'Name(포지션, 24세): A → B · €15M / …' → 거래 목록 카드
//   "…: 이름, 이름, 이름 …" 같은 긴 목록 → 작은 글씨 한 줄
// 본문은 문자열로 저장돼 있어서(예전 세이브 포함) 화면에서만 다듬는다.
import Rating from './Rating.jsx'

// 금액: '€140M (2,000억)/년', '€1.9M', '−€20K', '4.8억 원', '3,000만 원'
export const MONEY = /([−-]?€[\d.,]+[MK]?)(?:\s*\(([^()]*?(?:억|만)[^()]*?)\))?(\/년|\/주)?|([\d.,]+억(?:\s?[\d,]+만)?\s?원|[\d,]+만\s?원)/g
const HAS_MONEY = new RegExp(MONEY.source)
// 수치 변화: '사기 63 → 69', '신뢰 52→49', '팬 민심 41 → 45'
const STAT = /([가-힣]{1,6}(?: [가-힣]{1,4})?) (\d{1,3}(?:\.\d)?) ?→ ?(\d{1,3}(?:\.\d)?)(?![\d.]*\s?[MK억%])/g
// 평점: '평점 7.7'
const RATE = /평점 (\d{1,2}\.\d{1,2})/g
// 이적 소식 한 건 (game/market.js)
const DEAL = /^(.+?)\(([^,()]+), (\d+)세\): (.+?) → (.+?) · (.+)$/

/** 문장 나누기: 마침표·물음표·느낌표 뒤 공백에서 (숫자 '1.9'나 따옴표 안은 나누지 않는다) */
function sentences(line) {
  const out = []
  let buf = ''
  let quote = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    buf += c
    if (c === '"' || c === '“' || c === '”') quote = !quote
    const next = line[i + 1]
    if (!quote && /[.!?]/.test(c) && (next === ' ' || next === undefined) && !/\d/.test(line[i - 1] || '') && buf.trim().length > 1) {
      out.push(buf.trim())
      buf = ''
    }
  }
  if (buf.trim()) out.push(buf.trim())
  return out
}

/** '€140M' → 140, '€20K' → 0.02, '−€1.5M' → -1.5 */
const euroM = (s) => { const x = parseFloat(s.replace(/[^\d.]/g, '')); if (!Number.isFinite(x)) return null; return (/[−-]/.test(s) ? -1 : 1) * (/K$/.test(s) ? x / 1000 : x) }
const arrows = (s, key) => (s.includes('→') ? <span key={key}>{s.split('→').map((x, i) => (i ? [<span key={i} className="rt-arrow">→</span>, x] : x))}</span> : s)

/** 한 문장에서 금액·수치 변화·평점을 찾아 겹치지 않게 앞에서부터 */
function tokens(text) {
  const all = []
  for (const m of text.matchAll(MONEY)) all.push({ k: 'money', m, i: m.index, end: m.index + m[0].length })
  for (const m of text.matchAll(STAT)) all.push({ k: 'stat', m, i: m.index, end: m.index + m[0].length })
  for (const m of text.matchAll(RATE)) all.push({ k: 'rate', m, i: m.index, end: m.index + m[0].length })
  all.sort((a, b) => a.i - b.i || b.end - a.end)
  const out = []
  for (const t of all) if (!out.length || t.i >= out.at(-1).end) out.push(t)
  return out
}

/** 한 문장 꾸미기 */
export function inline(text, key) {
  const parts = []
  let last = 0
  let n = 0
  let prev = null // 바로 앞 금액 (€M) — 'A → B'면 B 뒤에 차이를 붙인다
  let prevMoney = false
  for (const t of tokens(text)) {
    const between = text.slice(last, t.i)
    const k = `${key}-${n}`
    if (t.k === 'money') {
      const [, eu, won, per, krw] = t.m
      const v = eu ? euroM(eu) : null
      const chip = <span key={`${k}m`} className="rt-m"><b>{eu || krw}{per || ''}</b>{won && <small>{won.replace(/\s*원$/, '')}원</small>}</span>
      if (prevMoney && prev != null && v != null && /^\s*→\s*$/.test(between)) {
        // 'A → B': 앞 금액·화살표·뒤 금액·차이를 한 덩어리(한 줄)로
        const d = Math.round((v - prev) * 10) / 10
        const a = Math.abs(d)
        const from = parts.pop()
        parts.push(
          <span key={`${k}c`} className="rt-chg">
            {from}<span className="rt-arrow">→</span>{chip}
            {d !== 0 && <span className="rt-delta">{d > 0 ? '▲' : '▼'} €{a >= 10 ? Math.round(a) : a}M</span>}
          </span>,
        )
      } else {
        if (between) parts.push(arrows(between, `${k}t`))
        parts.push(chip)
      }
      prev = v
      prevMoney = true
    } else {
      if (between) parts.push(arrows(between, `${k}t`))
      if (t.k === 'stat') {
        const [, label, a, b] = t.m
        const d = Math.round((parseFloat(b) - parseFloat(a)) * 10) / 10
        parts.push(
          <span key={`${k}s`} className={`rt-stat ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`}>
            {label} <b>{a}</b><span className="rt-arrow">→</span><b>{b}</b>{d !== 0 && <em>{d > 0 ? '▲' : '▼'}{Math.abs(d)}</em>}
          </span>,
        )
      } else parts.push(<span key={`${k}r`} className="rt-rate">평점 <Rating value={parseFloat(t.m[1])} /></span>)
      prevMoney = false
    }
    last = t.end
    n++
  }
  // 숫자 칩으로 끝나는 문장의 마침표는 뺀다 (칩 뒤에 '.'만 따로 줄을 차지했다)
  if (last < text.length && !(n > 0 && /^\s*\.?\s*$/.test(text.slice(last)))) parts.push(arrows(text.slice(last), `${key}-end`))
  return parts
}

/** 이적 소식 목록: 한 줄에 한 건 (선수 · 포지션·나이 / 보낸 팀 → 받은 팀 / 이적료) */
function Deals({ list, k }) {
  return (
    <ul key={k} className="rt-deals">
      {list.map(([, name, pos, age, from, to, fee], i) => (
        <li key={i}>
          <div className="rd-who"><b>{name}</b><small>{pos} · {age}세</small></div>
          <div className="rd-move">{from}<span className="rt-arrow">→</span><b>{to}</b></div>
          <div className="rd-fee">{HAS_MONEY.test(fee) ? inline(fee, `${k}-${i}`) : <span className="rd-tag">{fee}</span>}</div>
        </li>
      ))}
    </ul>
  )
}

export default function RichText({ text = '', dim = false }) {
  const lines = String(text).split('\n')
  return (
    <div className={`rich ${dim ? 'dim' : ''}`}>
      {lines.map((line, li) => {
        if (!line.trim()) return <div key={li} className="rt-gap" />
        // 이적 소식: ' / '로 이어진 거래들을 목록 카드로
        const segs = line.split(' / ').map((x) => x.trim())
        const deals = segs.map((x) => x.match(DEAL))
        if (deals.every(Boolean)) return <Deals key={li} list={deals} k={`d${li}`} />
        return sentences(line).map((s, si) => {
          const key = `${li}-${si}`
          // "…: A, B, C, D 외." — 앞부분은 그대로, 목록은 작은 글씨로
          const ci = s.indexOf(': ')
          const tail = ci > 0 ? s.slice(ci + 2) : ''
          if (ci > 0 && (tail.match(/, /g) || []).length >= 3 && !HAS_MONEY.test(tail)) {
            return (
              <p key={key} className="rt-s">
                {inline(s.slice(0, ci), key)}
                <span className="rt-list">{tail.replace(/\.$/, '')}</span>
              </p>
            )
          }
          return <p key={key} className="rt-s">{inline(s, key)}</p>
        })
      })}
    </div>
  )
}
