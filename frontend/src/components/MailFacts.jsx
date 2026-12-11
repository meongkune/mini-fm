// 메시지 종류별 '한눈에 보기' 카드: 본문을 다 읽지 않아도 핵심(판정·숫자·지금 상태·할 수 있는 일)을 바로.
// 본문은 문자열로 저장돼 있어서(예전 세이브 포함) 화면에서 문구를 읽어 뽑는다. 못 뽑으면 아무것도 그리지 않는다.
import Rating from './Rating.jsx'
import { MONEY, inline } from './RichText.jsx'

/** 'label €X' 다음의 금액 문자열 */
function moneyAfter(text, ...labels) {
  for (const label of labels) {
    const key = label.endsWith('(') ? label : `${label} `
    // 같은 낱말이 여러 번 나오면('연봉 50% 부담(…)', '연봉 €3M') 금액이 바로 붙은 곳을 찾는다
    for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + 1)) {
      const re = new RegExp(MONEY.source, 'y')
      re.lastIndex = i + key.length
      const m = re.exec(text)
      if (m) return m[0]
    }
  }
  return null
}
const num = (re, s) => { const m = s.match(re); return m ? m[1] : null }
const money = (s, k) => (s ? inline(s, k) : null)

// 괄호 속 수치 영향: '(신뢰 -25, 사기 -18)', '(민심 +8)', '(전원 사기 -8)'
const EFF_GROUP = /\s*\(([^()€]*?[+−-]\d+[^()€]*?)\)/g
const EFF_ITEM = /((?:전원 |주전 선수 )?[가-힣]+(?: [가-힣]+)?) ?([+−-]\d+)(?![\d.]*%)/g
function effectsOf(body) {
  const list = []
  const rest = body.replace(EFF_GROUP, (all, inner) => {
    const items = [...inner.matchAll(EFF_ITEM)]
    if (!items.length) return all
    for (const [, label, v] of items) list.push([label, parseInt(v.replace('−', '-'), 10)])
    return ''
  })
  return { list, rest }
}

/** 메시지 → 요약 카드 내용 */
function factsOf(m, { st, mine, save }) {
  const b = m.body || ''
  const t = m.title || ''
  const f = { tiles: [] }
  const tile = (k, v, tone, sub) => v != null && v !== '' && f.tiles.push({ k, v, tone, sub })
  switch (m.type) {
    case 'injury': {
      f.verdict = ['bad', '부상']
      tile('부상', t.split(' · ')[1] || '부상')
      tile('결장 예상', num(/약 (\d+)경기/, b) && `약 ${num(/약 (\d+)경기/, b)}경기`, 'bad')
      tile('다친 시간', num(/(\d+)분에/, b) && `${num(/(\d+)분에/, b)}분`)
      if (mine) f.live = st.inj > 0 ? ['bad', `부상 중 — 남은 결장 ${st.inj}경기`] : ['good', '회복해서 뛸 수 있음']
      if (mine && st.inj > 0 && save.lineup?.includes(m.playerId)) f.hint = '아직 선발 명단에 있습니다. 경기 전에 다른 선수로 바꾸지 않으면 그 자리가 빈 채로 뜁니다.'
      f.full = true
      break
    }
    case 'susp': {
      f.verdict = ['bad', '출전 정지']
      tile('사유', num(/^(퇴장|경고 \d+회 누적)/, b))
      tile('정지', num(/다음 (\d+)경기/, b) && `${num(/다음 (\d+)경기/, b)}경기`, 'bad')
      if (mine) f.live = st.susp > 0 ? ['bad', `남은 정지 ${st.susp}경기 — 그동안 선발에 넣을 수 없음`] : ['good', '정지가 끝나 다시 뛸 수 있음']
      if (mine && st.susp > 0 && save.lineup?.includes(m.playerId)) f.hint = '아직 선발 명단에 있습니다. 경기 전에 다른 선수로 바꾸세요.'
      f.full = true
      break
    }
    case 'mom': {
      f.verdict = ['good', '경기 최우수 선수']
      const r = num(/평점 (\d{1,2}\.\d{1,2})/, b)
      if (r) tile('평점', <Rating value={parseFloat(r)} />)
      const mo = b.match(/사기 (\d+) → (\d+)/)
      if (mo) tile('사기', `${mo[1]} → ${mo[2]}`, 'good', `+${mo[2] - mo[1]}`)
      tile('시즌 MOM', num(/MOM (\d+)회/, b) && `${num(/MOM (\d+)회/, b)}회`)
      tile('몸값', num(/몸값 (\+\d+%)/, b), 'good')
      f.full = true
      break
    }
    case 'offer': {
      const o = m.offer
      f.verdict = /합의/.test(t) ? ['good', '합의'] : /결렬/.test(t) ? ['bad', '협상 결렬'] : /수정 제안/.test(t) ? ['info', '수정 제안'] : ['info', '영입 제안']
      tile('구단', num(/^\S+ (.+?)(?:\s\(.+\))?의 (?:영입|수정) 제안/, t) || num(/^\S+ (.+?): /, t))
      tile('제시 금액', money(moneyAfter(b, '에게') || moneyAfter(b, '금액') || num(/(€[\d.,]+[MK]?)에 합의/, t), 'of'), 'money')
      if (o?.ask && o?.fee) {
        const gap = Math.round((o.fee / o.ask) * 100)
        tile('희망 가격 대비', `${gap}%`, gap >= 100 ? 'good' : gap >= 85 ? '' : 'bad', gap >= 100 ? '희망 이상' : `희망보다 ${100 - gap}% 낮음`)
      }
      tile('선수 가치', money(moneyAfter(b, '선수 가치'), 'ov'))
      if (!m.resolved && m.actions) f.hint = '수락하면 바로 팔려 현금과 이적 자금에 들어갑니다. 역제안·금액 요구는 두 번까지, 너무 높으면 구단이 발을 뺍니다.'
      f.full = true
      break
    }
    case 'board': {
      const ok = /순조/.test(b)
      f.verdict = ok ? ['good', '순조로움'] : ['bad', '경고']
      tile('평가 때 순위', num(/현재 (\d+)위/, b) && `${num(/현재 (\d+)위/, b)}위`, ok ? 'good' : 'bad')
      tile('목표', num(/목표\(([^)]+)\)/, b))
      if (save.board) f.live = [save.board.confidence >= 60 ? 'good' : save.board.confidence >= 35 ? '' : 'bad', `이사회 신뢰 ${save.board.confidence}/100`]
      if (/이적 자금/.test(b)) f.hint = ok ? '남은 이적 자금이 늘었습니다. 이적 시장이 열려 있으면 바로 쓸 수 있습니다.' : '남은 이적 자금이 줄었습니다. 후반기 성적이 다음 시즌 예산(신뢰에 따라 0.75~1.25배)을 정합니다.'
      f.full = true
      break
    }
    case 'season': {
      const s = b.match(/지난 시즌 (\d+)위 \((.+?) (달성|실패)/)
      if (s) {
        f.verdict = s[3] === '달성' ? ['good', '지난 시즌 목표 달성'] : ['bad', '지난 시즌 목표 실패']
        tile('지난 시즌', `${s[1]}위`)
        tile('목표', s[2])
        f.rest = b.replace(/^지난 시즌 [^)]+\)\.?\s*/, '')
      }
      break
    }
    case 'cup': {
      const sc = t.match(/(승리|패배|무승부) · (\d+):(\d+)/)
      if (sc) {
        f.verdict = [sc[1] === '승리' ? 'good' : sc[1] === '패배' ? 'bad' : '', sc[1]]
        tile('스코어', `${sc[2]} : ${sc[3]}`, sc[1] === '승리' ? 'good' : sc[1] === '패배' ? 'bad' : '')
      }
      break
    }
    case 'promise': {
      f.verdict = /지켰/.test(t) ? ['good', '약속 지킴'] : /어겼/.test(t) ? ['bad', '약속 어김'] : /달성/.test(t) ? ['info', '조건 달성 — 이제 감독 차례'] : /미달/.test(t) ? ['', '조건 미달'] : null
      f.quote = num(/"(.+?)" 약속/, b)
      const avg = num(/평균 평점 ([\d.]+)/, b)
      if (avg) tile('평균 평점', <Rating value={parseFloat(avg)} />)
      tile('출전', num(/·(\d+)경기로/, b) && `${num(/·(\d+)경기로/, b)}경기`)
      tile('약속한 연봉', num(/연봉 (€[\d.]+M) 이상/, b) && `${num(/연봉 (€[\d.]+M) 이상/, b)} 이상`, 'money')
      tile('기한', num(/(\d+)라운드 안에/, b) && `${num(/(\d+)라운드 안에/, b)}라운드 안`, 'bad')
      if (/달성/.test(t)) f.hint = '선수 화면에서 약속한 연봉 이상으로 재계약해야 약속을 지킨 것이 됩니다.'
      break
    }
    case 'request':
    case 'talk':
      if (/이적 요청/.test(t)) {
        f.verdict = ['bad', '이적 요청']
        if (mine) f.live = st.wantsOut ? ['bad', '여전히 팀을 떠나고 싶어 함'] : ['good', '마음을 돌림']
        if (mine && st.wantsOut && m.resolved) f.hint = '면담으로 설득하거나, 이적 시장에서 판매 목록에 올릴 수 있습니다.'
      }
      break
    case 'sulk':
      f.verdict = ['bad', '태업 · 경기력 저하']
      tile('기간', num(/(\d+)경기 동안/, b) && `${num(/(\d+)경기 동안/, b)}경기`, 'bad')
      if (mine) f.live = st.sulk > 0 ? ['bad', `남은 태업 ${st.sulk}경기`] : ['good', '태업이 끝남']
      if (mine && st.sulk > 0) f.hint = '태업 중에는 경기력이 떨어집니다. 대화 면담으로 풀거나, 그동안 벤치에 두는 방법이 있습니다.'
      break
    case 'contract':
      if (/재계약/.test(t)) { f.verdict = ['good', '재계약']; tile('기간', num(/(\d+)년 연장/, b) && `${num(/(\d+)년 연장/, b)}년 연장`); tile('연봉', money(moneyAfter(b, '연봉'), 'cw'), 'money'); f.full = true }
      else if (/방출/.test(t)) { f.verdict = ['bad', '방출']; tile('위약금', money(moneyAfter(b, '위약금'), 'cp'), 'money'); f.full = true }
      break
    case 'trade':
      if (/^✍️|^🔁|강제 매각|셀온/.test(t)) {
        f.verdict = /보냄|매각|셀온/.test(t) ? ['info', /셀온/.test(t) ? '셀온 수입' : /보냄/.test(t) ? '임대 보냄' : '매각'] : ['good', /임대/.test(t) ? '임대 영입' : /완전/.test(t) ? '완전 영입' : /FA/.test(t) ? 'FA 영입' : '영입']
        tile('상대 구단', num(/^(.+?)에서 /, b) || num(/^(.+?)에 €/, b) || num(/ (\S+?)에 €[\d.]+M?을 받고/, b))
        tile('이적료', money(moneyAfter(b, '이적료'), 'tf'), 'money')
        tile('임대료', money(moneyAfter(b, '임대료'), 'tl'), 'money')
        tile('계약금', money(moneyAfter(b, '계약금'), 'ts'), 'money')
        tile('받은 금액', /셀온/.test(t) ? money(num(/약속한 \d+%인 (€[\d.,]+[MK]?)/, b), 'so') : /매각/.test(t) ? money(num(/에 (€[\d.,]+[MK]?(?: \([^)]*\))?)을 받고/, b), 'sf') : null, 'money')
        tile('연봉', money(moneyAfter(b, '연봉', '부담('), 'tw'), 'money', num(/연봉 (\d+%) 부담/, b) && `우리가 ${num(/연봉 (\d+%) 부담/, b)} 부담`)
        tile('계약', num(/(\d+)년 계약/, b) && `${num(/(\d+)년 계약/, b)}년`)
        f.full = f.tiles.length >= 2
      }
      break
    case 'finance':
      if (/재정 위기/.test(t)) {
        f.verdict = ['bad', '파산 위기']
        tile('현금', money(moneyAfter(b, '현금이'), 'fc'), 'bad')
        tile('회복 기한', num(/(\d+)라운드 안에/, b) && `${num(/(\d+)라운드 안에/, b)}라운드`, 'bad')
        f.hint = '선수 매각 · 주급 삭감 · 스폰서 계약으로 현금을 늘리세요.'
        f.full = true
      } else if (/시즌 결산/.test(t)) {
        tile('상금', money(moneyAfter(b, '상금'), 'p'), 'money')
        tile('사채 상환', money(moneyAfter(b, '사채 상환'), 'r'))
        const pl = moneyAfter(b, '시즌 손익')
        tile('시즌 손익', money(pl, 'pl'), pl && /^[−-]/.test(pl) ? 'bad' : 'good')
        tile('FFP', num(/FFP ([^.]+)\./, b))
        tile('결산 후 현금', money(moneyAfter(b, '현재 현금'), 'c'), 'money')
        f.full = true
      } else if (/이사회 예산/.test(t)) {
        tile('이적 자금', money(moneyAfter(b, '이적 자금'), 'tf'), 'money')
        tile('임금 예산', money(moneyAfter(b, '임금 예산'), 'wb'), 'money')
        tile('예상 매출', money(moneyAfter(b, '예상 매출'), 'rv'))
        f.hint = '구단 운영 화면에서 이적 자금과 임금 예산을 서로 옮길 수 있습니다.'
      } else if (/상금/.test(t)) {
        f.verdict = ['good', '대회 상금']
        tile('받은 상금', money(num(/상금 (€[\d.,]+[MK]?)/, t), 'pz'), 'money')
        const half = num(/상금 €([\d.,]+)M/, t)
        if (half && /절반/.test(b)) tile('이적 자금으로', `€${Math.round(parseFloat(half.replace(/,/g, '')) * 5) / 10}M`, 'good', '이사회가 돌려줌')
        if (save.finance) f.live = ['', `지금 구단 현금 €${Math.round(save.finance.cash)}M`]
        f.hint = '나머지 절반은 구단 현금으로 들어가 운영비·주급에 쓰입니다. 대회에서 더 올라갈수록 단계 진출 상금이 붙습니다.'
      } else if (/FFP 위반/.test(t)) {
        f.verdict = ['bad', 'FFP 징계']
        tile('벌금', money(moneyAfter(b, '벌금'), 'fn'), 'bad')
        tile('영입', /영입 금지/.test(b) ? '이번 시즌 금지' : null, 'bad')
        tile('승점', num(/승점 (\d+)점 감점/, b) && `−${num(/승점 (\d+)점 감점/, b)}`, 'bad')
      }
      break
    case 'owner':
      if (/도발이 통했다/.test(t)) f.verdict = ['good', '도발 성공']
      else if (/도발 역풍/.test(t)) f.verdict = ['bad', '도발 역풍']
      else if (/시위/.test(t)) { f.verdict = ['bad', '팬 시위']; tile('팬 민심', num(/민심 (\d+)/, b), 'bad') }
      else if (/벌금/.test(t)) { f.verdict = ['bad', '벌금']; tile('벌금', money(num(/벌금 (€[\d.,]+[MK]?)/, b), 'of'), 'bad') }
      break
    case 'press':
      if (/기자회견$/.test(t) && /^Q\. /.test(b)) {
        f.qa = b.split(/\n\n/).map((x) => { const [q, ...a] = x.split('\n'); return [q.replace(/^Q\. /, ''), a.join(' ').replace(/^A\. /, '').replace(/^"|"$/g, '')] })
        break
      }
      if (/불참/.test(t)) { f.verdict = ['bad', '회견 불참']; f.live = [(save.media ?? 50) >= 50 ? 'good' : (save.media ?? 50) >= 30 ? '' : 'bad', `언론 관계 ${Math.round(save.media ?? 50)}/100`]; f.hint = '경기가 끝난 화면에서 경기 후 기자회견을 하면 피할 수 있습니다.' }
      else if (/공약 달성/.test(t)) f.verdict = ['good', '공약 지킴']
      else if (/공약 실패/.test(t)) f.verdict = ['bad', '공약 실패']
      else if (/폭로/.test(t)) f.verdict = ['bad', '언론 폭로']
      else if (/이적설/.test(t)) f.verdict = ['bad', '이적설 확산']
      f.quote = num(/기자회견에서 "(.+?)"라고/, b)
      if (f.quote) f.quoteBy = '감독 발언'
      break
    case 'streak':
      f.verdict = /연승/.test(t) ? ['good', num(/(\d+연승)/, t)] : /연패/.test(t) ? ['bad', num(/(\d+연패)/, t)] : null
      f.live = [(save.fans ?? 60) >= 60 ? 'good' : (save.fans ?? 60) >= 35 ? '' : 'bad', `팬 민심 ${Math.round(save.fans ?? 60)}/100`]
      break
    default:
  }
  const eff = effectsOf(f.rest ?? b)
  f.effects = eff.list
  f.rest = eff.rest
  return f
}

/** 메시지 맨 위 요약 카드 + 아래 본문(요약이 다 담으면 작게) */
export default function MailFacts({ m, st = {}, mine = false, save, Body }) {
  const f = factsOf(m, { st, mine, save })
  const has = f.verdict || f.tiles.length || f.quote || f.live || f.effects.length || f.qa
  if (f.qa) {
    return (
      <ol className="mf-qa">
        {f.qa.map(([q, a], i) => (
          <li key={i}>
            <p className="mf-qq"><b>Q</b>{q}</p>
            <p className="mf-qa-a"><b>A</b>{a}</p>
          </li>
        ))}
      </ol>
    )
  }
  return (
    <>
      {has && (
        <div className="mf">
          {(f.verdict || f.live) && (
            <div className="mf-top">
              {f.verdict && <span className={`mf-v ${f.verdict[0]}`}>{f.verdict[1]}</span>}
              {f.live && <span className={`mf-live ${f.live[0]}`} title="지금 상태 (메시지가 온 뒤 바뀌었을 수 있음)">지금 · {f.live[1]}</span>}
            </div>
          )}
          {f.quote && <blockquote className="mf-q">{f.quoteBy && <small>{f.quoteBy}</small>}“{f.quote}”</blockquote>}
          {f.tiles.length > 0 && (
            <div className="mf-tiles">
              {f.tiles.map((x) => (
                <div key={x.k} className={`mf-t ${x.tone || ''}`}>
                  <small>{x.k}</small>
                  <b>{x.v}</b>
                  {x.sub && <em>{x.sub}</em>}
                </div>
              ))}
            </div>
          )}
          {f.effects.length > 0 && (
            <div className="mf-eff">
              <small>영향</small>
              {f.effects.map(([k, v], i) => <span key={i} className={v > 0 ? 'up' : v < 0 ? 'down' : ''}>{k} <b>{v > 0 ? `+${v}` : `−${Math.abs(v)}`}</b></span>)}
            </div>
          )}
          {f.hint && <p className="mf-hint">👉 {f.hint}</p>}
        </div>
      )}
      <Body text={f.rest} dim={!!f.full && f.tiles.length > 0} />
    </>
  )
}
