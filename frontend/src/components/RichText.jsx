// 메시지 본문을 읽기 쉽게: 문장마다 줄을 나누고, 금액은 굵게(원화는 작게 옆에), '→' 변화는 눈에 띄게,
// "…: 이름, 이름, 이름 …" 같은 긴 목록은 작은 글씨 한 줄로 분리한다.
// 본문은 그대로 문자열로 저장돼 있어서(예전 세이브 포함) 화면에서만 다듬는다.

// 금액: '€140M (2,000억)/년', '€1.9M', '−€20K', '4.8억 원', '3,000만 원'
const MONEY = /([−-]?€[\d.,]+[MK]?)(?:\s*\(([^()]*?(?:억|만)[^()]*?)\))?(\/년|\/주)?|([\d.,]+억(?:\s?[\d,]+만)?\s?원|[\d,]+만\s?원)/g
const HAS_MONEY = new RegExp(MONEY.source)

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

/** 한 문장 안의 금액·화살표를 꾸민다 */
function inline(text, key) {
  const parts = []
  let last = 0
  let n = 0
  let prev = null // 바로 앞 금액 (€M) — 'A → B'면 B 뒤에 차이를 붙인다
  for (const m of text.matchAll(MONEY)) {
    const between = text.slice(last, m.index)
    const [, eu, won, per, krw] = m
    const v = eu ? euroM(eu) : null
    const chg = prev != null && v != null && /^\s*→\s*$/.test(between)
    const chip = (
      <span key={`${key}-m${n}`} className="rt-m">
        <b>{eu || krw}{per || ''}</b>{won && <small>{won.replace(/\s*원$/, '')}원</small>}
      </span>
    )
    if (chg) {
      // 'A → B': 앞 금액·화살표·뒤 금액·차이를 한 덩어리(한 줄)로
      const d = Math.round((v - prev) * 10) / 10
      const a = Math.abs(d)
      const from = parts.pop()
      parts.push(
        <span key={`${key}-c${n}`} className="rt-chg">
          {from}<span className="rt-arrow">→</span>{chip}
          {d !== 0 && <span className="rt-delta">{d > 0 ? '▲' : '▼'} €{a >= 10 ? Math.round(a) : a}M</span>}
        </span>,
      )
    } else {
      if (m.index > last) parts.push(arrows(between, `${key}-t${n}`))
      parts.push(chip)
    }
    prev = v
    last = m.index + m[0].length
    n++
  }
  // 금액으로 끝나는 문장의 마침표는 뺀다 (금액 덩어리 뒤에 '.'만 따로 줄을 차지했다)
  if (last < text.length && !(n > 0 && /^\s*\.?\s*$/.test(text.slice(last)))) parts.push(arrows(text.slice(last), `${key}-t${n}`))
  return parts
}
const arrows = (s, key) => (s.includes('→') ? <span key={key}>{s.split('→').map((x, i) => (i ? [<span key={i} className="rt-arrow">→</span>, x] : x))}</span> : s)

export default function RichText({ text = '' }) {
  const lines = String(text).split('\n')
  return (
    <div className="rich">
      {lines.map((line, li) => {
        if (!line.trim()) return <div key={li} className="rt-gap" />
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
