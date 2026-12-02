// 금액 표시: 큰 글씨 한 줄 + (둘 다 보기일 때) 아래 작은 원화 — '€241M (3,489억)'처럼 괄호로 붙여 읽기 어려운 것을 피한다
import { fxState, wonText } from '../game/finance.js'

const euroText = (a) => `€${a >= 10 ? Math.round(a) : a.toFixed(1)}M`

export default function Money({ v, unit = '', className = '' }) {
  const { mode } = fxState()
  const sign = v < 0 ? '−' : ''
  const a = Math.abs(v || 0)
  if (mode === 'krw') return <span className={`mny ${className}`}><b>{sign}{wonText(a)}원{unit}</b></span>
  return (
    <span className={`mny ${className}`}>
      <b>{sign}{euroText(a)}{unit}</b>
      {mode === 'both' && <small>{sign}{wonText(a)}원</small>}
    </span>
  )
}
