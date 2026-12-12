// 팀 지시: 질문 하나에 쉬운 말 선택지 서너 개 — 고른 답이 경기에서 어떻게 보이는지 바로 아래에 적는다
//   ① 공을 가졌을 때 ② 공이 없을 때 ③ 세트피스. 숫자 슬라이더는 '세밀하게'를 펼쳐야 나온다 (안 건드려도 된다)
// 전술 화면과 경기 중 전술 변경에서 같이 쓴다. 서로 어긋나는 조합은 고르는 즉시 경고한다
import { AFTER_LOSS_OPTS, AFTER_WIN_OPTS, BLOCK_OPTS, DRIBBLE_OPTS, FULLBACK_OPTS, GOALKICK_OPTS, LONGSHOT_OPTS, MIDFIELD_OPTS, STRIKER_OPTS, WINGER_OPTS, PHILS, PRESS_OPTS, QUICK_SETUPS, TAC_CLEAR, nearOpt, shapeOf, tacOf, tacSummary, tacWarnings } from '../engine/tactics.js'
import { autoTaker } from '../engine/match.js'

const Slider = ({ label, value, onChange, left, right, hint }) => (
  <label className="tp-slider">
    <span className="tp-row"><b>{label}</b><em>{hint}</em></span>
    <input type="range" min={0} max={100} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    <span className="tp-ends"><small>{left}</small><small>{right}</small></span>
  </label>
)
const Seg = ({ label, value, options, onChange, help }) => (
  <div className="tp-seg">
    <b>{label}</b>
    <div className="seg small">{options.map(([k, l]) => <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>
    {help?.[value] && <small className="tp-help">{help[value]}</small>}
  </div>
)
/** 질문 하나: 선택지 버튼 + 지금 고른 답이 경기에서 어떻게 보이는지 한 줄. options: [값, 이름, 설명] */
const Ask = ({ q, value, options, onChange, note }) => {
  const cur = options.find((o) => o[0] === value)
  return (
    <div className="tp-ask">
      <b>{q}</b>
      <div className="seg small">{options.map(([k, l]) => <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>
      {cur && <p className="tp-say small">→ {cur[2]}.{note ? <> {note}</> : null}</p>}
    </div>
  )
}
const word = (v, words) => words[Math.min(words.length - 1, Math.floor(v / (101 / words.length)))]
const set = (v) => v !== undefined && v !== null

export const CORNER_OPTS = [['mixed', '섞어서'], ['near', '니어 포스트'], ['far', '파 포스트'], ['short', '짧게']]
export const CORNER_DEF_OPTS = [['zonal', '지역 방어'], ['man', '대인 방어'], ['mixed', '혼합']]

/** 배치에서 계산된 값 한 줄 (고르는 값이 아니라 보여 주기만 한다) */
const Readout = ({ label, value, words }) => (
  <div className="tp-read">
    <b>{label}</b>
    <span className="tp-read-bar"><i style={{ left: `${value}%` }} /></span>
    <em>{word(value, words)}</em>
  </div>
)

/** value: 저장된 전술(예전 값도 가능, formation 포함), onChange(patch), players: 키커로 고를 선수(선발 11명) */
export default function TacticsPanel({ value, onChange, compact = false, players = null }) {
  const t = tacOf(value)
  const shape = shapeOf(value)
  const warns = tacWarnings(value)
  const phil = PHILS.find((p) => p[0] === t.phil)
  const tuned = set(value.mentality) && typeof value.mentality === 'number' || set(value.tempo) && typeof value.tempo === 'number' || set(value.passing)
  // 지금 값이 어느 빠른 설정과 같은가 (표시용)
  const quick = QUICK_SETUPS.find(([, , p]) => p.phil === t.phil && (p.focus || 'mixed') === t.focus && p.pressing === t.press && !!p.trap === t.trap && (p.tackling || 'normal') === t.tackling && (p.mentality ?? phil[3].mentality) === t.mentality)?.[0]
  const block = nearOpt(BLOCK_OPTS, shape.line)[0]
  const press = nearOpt(PRESS_OPTS, t.press)[0]
  const extras = [t.afterWin !== 'auto', t.dribbling !== 'normal', t.fullbacks !== 'normal', t.wingers !== 'normal', t.striker !== 'normal', t.midfield !== 'normal', t.longShots !== 'normal', t.goalKick !== 'auto'].filter(Boolean).length
  return (
    <div className={`tp ${compact ? 'compact' : ''}`}>
      <div className="tp-now">
        <b>지금 우리 팀은</b>
        <p>{tacSummary(value)}</p>
        <span className="muted small">잘 모르겠으면 그대로 두세요 — 기본값만으로도 무난하게 뜁니다. 아래 버튼을 누르면 이 문장이 바로 바뀝니다.</span>
      </div>
      {!compact && <div className="tp-presets">
        <span className="muted small">한 번에 고르기 <em>· 유명한 스타일로 전부 맞춥니다</em></span>
        <div className="chips-scroll">
          {QUICK_SETUPS.map(([k, label, p]) => <button key={k} className={`chip ${quick === k ? 'on' : ''}`} onClick={() => onChange({ ...p, block: null, afterLoss: null, afterWin: null, dribbling: null, fullbacks: null, wingers: null, striker: null, midfield: null, longShots: null, goalKick: null })}>{label}</button>)}
        </div>
      </div>}
      {warns.length > 0 && (
        <ul className="tp-warn">
          {warns.map((w) => <li key={w}>⚠️ {w}</li>)}
        </ul>
      )}
      <div className="tp-cols">
        <section>
          <h4>⚽ 공을 가졌을 때</h4>
          <Ask q="어떻게 풀어 나가나" value={t.phil} onChange={(k) => onChange({ ...TAC_CLEAR, phil: k })} options={PHILS} />
          <Ask q="어느 쪽으로 공격하나" value={t.focus} onChange={(v) => onChange({ focus: v })} options={[['mixed', '골고루', '빈 곳을 찾아 좌우·중앙을 다 씁니다'], ['wings', '측면', '윙어·풀백 쪽으로 공을 보내 크로스와 컷백을 노립니다. 중앙이 강한 상대에게 좋습니다'], ['center', '중앙', '가운데로 짧게 주고받으며 파고듭니다. 상대 중앙이 촘촘하면 막힙니다']]} />
          <details className="tp-fine" open={extras > 0 || !!tuned}>
            <summary>더 자세히 정하기 <span className="muted small">{extras + (tuned ? 1 : 0) > 0 ? `직접 고른 것 ${extras + (tuned ? 1 : 0)}개` : '안 건드려도 됩니다 · 지금은 선수들이 알아서'}</span></summary>
            <Ask q="공을 뺏은 직후" value={t.afterWin} onChange={(v) => onChange({ afterWin: v })} options={AFTER_WIN_OPTS} />
            <Ask q="수비가 앞을 막으면 (1대1)" value={t.dribbling} onChange={(v) => onChange({ dribbling: v })} options={DRIBBLE_OPTS} />
            <Ask q="풀백의 공격 가담" value={t.fullbacks} onChange={(v) => onChange({ fullbacks: v })} options={FULLBACK_OPTS} />
            <Ask q="윙어는 어디에 서나" value={t.wingers} onChange={(v) => onChange({ wingers: v })} options={WINGER_OPTS} />
            <Ask q="스트라이커는 어떻게 받나" value={t.striker} onChange={(v) => onChange({ striker: v })} options={STRIKER_OPTS} />
            <Ask q="중앙 미드필더의 공격 가담" value={t.midfield} onChange={(v) => onChange({ midfield: v })} options={MIDFIELD_OPTS} />
            <Ask q="먼 거리 슛" value={t.longShots} onChange={(v) => onChange({ longShots: v })} options={LONGSHOT_OPTS} />
            <Ask q="골킥" value={t.goalKick} onChange={(v) => onChange({ goalKick: v })} options={GOALKICK_OPTS} />
            <p className="tp-tip small muted">아래 세 가지는 "어떻게 풀어 나가나"에서 이미 정해집니다. 숫자로 더 세밀하게 바꾸고 싶을 때만 쓰세요.</p>
            <Slider label="공격 가담" value={t.mentality} onChange={(v) => onChange({ mentality: v })} left="잠그기" right="전원 공격" hint={word(t.mentality, ['잠그기', '수비적', '균형', '공격적', '전원 공격'])} />
            <Slider label="템포" value={t.tempo} onChange={(v) => onChange({ tempo: v })} left="느리게" right="빠르게" hint={word(t.tempo, ['아주 느림', '느림', '보통', '빠름', '아주 빠름'])} />
            <Slider label="패스 길이" value={t.passing} onChange={(v) => onChange({ passing: v })} left="짧게" right="길게(직선적)" hint={word(t.passing, ['아주 짧게', '짧게', '섞어서', '길게', '롱볼'])} />
            {(tuned || extras > 0) && <button type="button" className="linkish small" onClick={() => onChange({ mentality: null, tempo: null, passing: null, afterWin: null, dribbling: null, fullbacks: null, wingers: null, striker: null, midfield: null, longShots: null, goalKick: null })}>↺ 모두 기본값으로 (선수들이 알아서)</button>}
          </details>
        </section>
        <section>
          <h4>🛡️ 공이 없을 때</h4>
          <Ask q="어디서부터 막나" value={block} onChange={(v) => onChange({ block: v })} options={BLOCK_OPTS} note={set(value.block) ? <button type="button" className="linkish small" onClick={() => onChange({ block: null })}>↺ 알아서</button> : <span className="muted">(직접 고르지 않아 공격 방식과 압박에 맞춰진 높이입니다)</span>} />
          <Ask q="얼마나 달려드나" value={press} onChange={(v) => onChange({ pressing: v })} options={PRESS_OPTS} />
          <details className="tp-fine" open={t.trap || t.afterLoss !== 'auto' || t.tackling !== 'normal'}>
            <summary>더 자세히 정하기 <span className="muted small">{t.trap || t.afterLoss !== 'auto' || t.tackling !== 'normal' ? '직접 고른 것이 있습니다' : '안 건드려도 됩니다'}</span></summary>
          <Ask q="공을 뺏긴 직후" value={t.afterLoss} onChange={(v) => onChange({ afterLoss: v })} options={AFTER_LOSS_OPTS} />
          <Ask q="태클" value={t.tackling} onChange={(v) => onChange({ tackling: v })} options={[['soft', '조심', '발을 덜 뻗습니다. 파울·카드가 줄지만 공을 덜 뺏습니다'], ['normal', '보통', '상황에 맞게 들어갑니다'], ['hard', '거칠게', '과감하게 들어갑니다. 더 뺏지만 파울·카드·프리킥을 내줍니다']]} />
            <Ask q="오프사이드 트랩" value={t.trap ? 'on' : 'off'} onChange={(v) => onChange({ trap: v === 'on' })} options={[['off', '안 씀', '수비수가 뛰어드는 공격수를 따라갑니다'], ['on', '씀', '수비 라인이 한꺼번에 올라가 공격수를 오프사이드에 빠뜨립니다. 높은 곳에서 막을 때 통하고, 타이밍이 어긋나면 1대1을 내줍니다']]} />
            <Slider label="압박 세기 (세밀하게)" value={t.press} onChange={(v) => onChange({ pressing: v })} left="기다리기" right="몰아붙이기" hint={word(t.press, ['거의 안 함', '약하게', '보통', '강하게', '극단적'])} />
            <Readout label="수비 높이" value={shape.line} words={['아주 깊이', '깊이', '중간', '높이', '아주 높이']} />
            <Readout label="공격 폭" value={shape.width} words={['아주 좁게', '좁게', '보통', '넓게', '아주 넓게']} />
            <p className="tp-tip small muted">{shape.dragged ? '자리 조정(드래그)한 배치가 더해진 값입니다.' : '선수 자리를 직접 옮기면 이 값에 더해집니다.'} 전술 화면의 <b>📐 자리 조정</b>에서 수비수·윙어 자리를 옮길 수 있습니다.</p>
          </details>
        </section>
        <SetPieces value={value} onChange={onChange} players={players} />
      </div>
    </div>
  )
}

/** 세트피스: 골의 약 4분의 1이 여기서 나온다 — 약팀이 강팀을 잡는 통로 */
function SetPieces({ value, onChange, players }) {
  const field = (players || []).filter((p) => p && p.pos !== 'GK')
  const auto = { sp: autoTaker(field, 'sp'), pen: autoTaker(field, 'pen') }
  const Taker = ({ label, k, kind }) => (
    <label className="tp-select">
      <b>{label}</b>
      <select value={value[k] && field.some((p) => p.id === value[k]) ? value[k] : ''} onChange={(e) => onChange({ [k]: e.target.value || null })}>
        <option value="">자동{auto[kind] ? ` (${auto[kind].name})` : ''}</option>
        {field.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.pos}</option>)}
      </select>
    </label>
  )
  return (
    <section>
      <h4>🚩 세트피스</h4>
      <Seg label="코너킥 루틴" value={value.corner || 'mixed'} onChange={(v) => onChange({ corner: v })} options={CORNER_OPTS} />
      <Seg label="코너킥 수비" value={value.cornerDef || 'zonal'} onChange={(v) => onChange({ cornerDef: v })} options={CORNER_DEF_OPTS} />
      {field.length > 0 && <Taker label="코너·프리킥 키커" k="spTaker" kind="sp" />}
      {field.length > 0 && <Taker label="페널티킥 키커" k="penTaker" kind="pen" />}
      <p className="tp-tip small muted">니어 포스트는 지역 방어에, 파 포스트는 대인 방어에 강합니다. 짧게 주면 헤더 대신 박스 앞 슈팅. 대인 방어는 공중볼이 강한 수비수가 있을 때 좋습니다.</p>
    </section>
  )
}
