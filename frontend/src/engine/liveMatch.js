// 내 경기를 실시간 시뮬레이션(engine/live.js)으로 계산한다: 경기 엔진의 한 분(step) 안에서 시뮬레이션을 한 분어치 돌리고,
// 거기서 일어난 일(슛·골·반칙·코너킥·태클·패스)을 경기 기록·문자 중계·선수 기록에 옮긴다.
//   화면은 이때 남긴 프레임(tick.track)을 그대로 그린다 — 보이는 것이 곧 결과다.
//   화면 없이 돌려도(건너뛰기) 같은 계산이라 결과가 같다. 프레임은 match.rec === false면 남기지 않는다.
import { H, W } from './positions.js'
import { LIVE, createLive, resolvePen, secondHalf, stepLive, syncLive } from './live.js'
import { buildSlots } from './formation.js'
import { shapeOf, tacOf } from './tactics.js'
import { detailOf } from '../game/attributes.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const DEAD = { kickoff: '킥오프', goalkick: '골킥', corner: '코너킥', fk: '프리킥', fkx: '프리킥', throw: '스로인', pen: '페널티킥' }

const DM = new WeakMap()
/** 세부 능력치(결정력·패스·태클 …)를 이름 → 값으로 */
function detailMap(p) {
  let m = DM.get(p)
  if (!m) { const d = detailOf(p); m = Object.fromEntries(d.labels.map((l, i) => [l, d.values[i]])); DM.set(p, m) }
  return m
}
/** 지금 뛰는 선수들에 포메이션 자리 좌표(sx·sy)와 세부 능력치를 붙인다 */
export function liveLineups(match, ctx) {
  return match.sides.map((sd, i) => {
    const all = buildSlots(sd.tactics.formation)
    const used = new Set()
    return sd.onPitch.map((id, k) => {
      const j = all.findIndex((s, x) => !used.has(x) && s.role === sd.slots[k])
      if (j >= 0) used.add(j)
      const p = ctx.teams[i].players.find((x) => x.id === id)
      return p && { ...p, sx: all[j]?.x, sy: all[j]?.y, slot: sd.slots[k], D: p.D || detailMap(p), hurt: (sd.injured || []).includes(id) } // hurt: 다쳤는데 교체되지 못하고 남은 선수
    }).filter(Boolean)
  })
}

export function playLive(env) {
  const { match, ctx, rng, minute, withEvents, names } = env
  const S = match.stats
  let lineups = liveLineups(match, ctx)
  // T = 엔진이 읽는 전술 값(공격 가담·템포·패스 길이·압박·수비 라인·공격 방향·태클·오프사이드 트랩). 수비 라인은 드래그 배치까지 더한 값
  const tactics = match.sides.map((s) => { const t = tacOf(s.tactics); return { ...s.tactics, phil: t.phil, press: t.press, T: { ...t, line: shapeOf(s.tactics, s.tactics.formation).line } } })
  // 체력이 떨어지면 능력이 조금 내려간다 · 홈 이점 · 감독의 한마디
  const mult = (p, side) => (p.hurt ? 0.8 : 1) * (0.9 + (0.1 * (match.sides[side].energy[p.id] ?? 100)) / 100) * (side === 0 ? 1.03 : 1) * (1 + (match.talk?.[side] ?? 0) * 0.6)
  let L = match.live
  if (!L) L = match.live = createLive({ lineups, tactics, rng })
  L.rng = rng
  L.events = []
  syncLive(L, lineups, tactics, mult)
  if (minute === 46 && !match.plus && L.half === 1) secondHalf(L)
  const rec = match.rec !== false && withEvents
  const obj = (id) => lineups.flat().find((p) => p.id === id)
  const nm = (id) => { const p = obj(id); return p ? p.name.split(' ').at(-1) : '' }
  const startTrack = () => { const t = env.tick(); t.live = true; t.t = L.poss; if (rec) t.track = { ids: L.players.map((p) => p.id), f: [], cues: [] } }
  const snap = () => {
    if (!rec) return
    const tr = env.tick().track
    const b = L.ball
    const row = [Math.round(b.x * 10), Math.round(b.y * 10), Math.round(b.z * 10), b.owner ? tr.ids.indexOf(b.owner) : -1]
    for (const id of tr.ids) { const p = L.byId[id]; row.push(p ? Math.round(p.x * 10) : 0, p ? Math.round(p.y * 10) : 0) }
    tr.f.push(row)
  }
  const cue = (text) => { if (rec) { const tr = env.tick().track; tr.cues.push([tr.f.length, text]) } }
  const cut = (t = { k: 'build' }) => { env.scene(t); startTrack() }
  let cutIn = 0
  const s0 = L.stats.map((s) => ({ ...s }))
  startTrack()
  cue(L.dead ? `${names[L.dead.side]} · ${DEAD[L.dead.type] || ''}` : `${names[L.poss]} · ${L.ball.owner ? '공격 전개' : '공을 다툽니다'}`)

  const handle = (e) => {
    if (e.type === 'restart') {
      cue(`${names[e.side]} · ${DEAD[e.kind] || ''}`)
      if (e.kind === 'corner') S[e.side].corners++
      if (L.dead && (e.kind === 'corner' || e.kind === 'fkx')) { const tk = env.takerOf(e.side, 'sp'); if (tk && L.byId[tk.id]) L.dead.taker = tk.id }
    } else if (e.type === 'tackle') { if (match.ps[e.p]) match.ps[e.p].tk++; cue(`${names[e.side]} · ${nm(e.p)} 태클`) }
    else if (e.type === 'intercept') cue(`${names[e.side]} · ${nm(e.p)} 차단`)
    else if (e.type === 'offside') { S[e.side].offsides++; cue(`${names[e.side]} · 오프사이드`) }
    else if (e.type === 'cross') cue(`${names[e.side]} · 크로스`)
    else if (e.type === 'clear') cue(`${names[e.side]} · 걷어냅니다`)
    else if (e.type === 'half') cue('후반 시작')
    else if (e.type === 'takeon') cue(e.ok ? `${names[e.side]} · ${nm(e.p)} 1대1 돌파!` : `${names[1 - e.side]} · ${nm(e.vs)} 1대1을 막아냅니다`)
    else if (e.type === 'onetwo') cue(`${names[e.side]} · 원투 패스`)
    else if (e.type === 'thirdman') cue(`${names[e.side]} · ${nm(e.p)} 침투`)
    else if (e.type === 'overlap') cue(`${names[e.side]} · ${nm(e.p)} 오버래핑`)
    else if (e.type === 'escape') cue(`${names[e.side]} · 압박을 벗겨 냅니다`)
    else if (e.type === 'counterpress') cue(`${names[e.side]} · 역압박!`)
    else if (e.type === 'heavy') cue(`${names[e.side]} · ${nm(e.p)} 첫 터치가 깁니다`)
    else if (e.type === 'shot' && !e.pen) cue(`${names[e.side]} · ${nm(e.p)}${e.head ? ' 헤더!' : e.sp === 'fk' ? ' 직접 프리킥!' : ' 슛!'}`)
    else if (e.type === 'foul') {
      const fouler = obj(e.p)
      if (!fouler) return
      env.setSide(1 - e.side) // 반칙을 당한 팀이 공격 쪽
      const before = match.sides[e.side].onPitch.length
      cue(`${names[e.side]} · ${nm(e.p)} 반칙${e.pen ? ' · 페널티킥!' : ''}`)
      env.foul(fouler, e.pen ? 'pen' : 'mid', false)
      if (match.sides[e.side].onPitch.length !== before) { // 퇴장: 명단을 다시 맞추고 장면을 새로 연다
        lineups = liveLineups(match, ctx)
        syncLive(L, lineups, tactics, mult)
        cut()
      }
    } else if (e.type === 'result') {
      const shooter = obj(e.p)
      if (!shooter) return
      if (cutIn > 0) { cutIn = 0; cut() }
      env.setSide(e.side)
      const assister = e.assist ? obj(e.assist) || null : null
      const how = e.sp === 'corner' ? 'corner' : e.sp === 'fk' ? 'fk' : e.d > 22 ? 'long' : 'open'
      const res = env.resolve({ shooter, assister, pOn: 0.5, pGoal: clamp(e.xg / 0.5, 0.01, 0.95), how, force: e.res === 'block' ? 'miss' : e.res })
      const team = names[e.side]
      const pick = env.hash(`lv-${match.seed}-${minute}-${match.plus}-${e.p}-${match.timeline.length}`)
      if (res === 'goal') {
        env.goalEvent(e.head ? `⚽ 골!! ${shooter.name}(${team})의 헤더가 골망을 흔듭니다!` : how === 'fk' ? `⚽ 프리킥 골!! ${shooter.name}(${team})의 킥이 그대로 꽂힙니다!` : how === 'long' ? `⚽ 골!! ${shooter.name}(${team})의 먼 거리 슈팅이 그대로 들어갑니다!` : `⚽ 골!! ${shooter.name}(${team})가 마무리합니다!`, shooter, assister)
        cue(`${team} · 골!`)
      } else if (e.res === 'save') { if (pick < 0.6) env.say({ type: 'save', text: `🧤 ${shooter.name}(${team})의 ${e.head ? '헤더' : '슈팅'}, 골키퍼가 막아냅니다!` }); cue(`${team} · 선방에 막힙니다`) }
      else if (e.res === 'block') { if (pick < 0.3) env.say({ type: 'miss', text: `${shooter.name}(${team})의 슈팅이 수비에 막힙니다.` }); cue(`${team} · 수비가 막아냅니다`) }
      else { if (pick < 0.4) env.say({ type: 'miss', text: `${shooter.name}(${team})의 ${e.head ? '헤더가' : '슈팅이'} 골대를 벗어납니다.` }); cue(`${team} · 빗나갑니다`) }
      cutIn = 4 // 결과가 보이게 0.4초 더 그린 뒤 장면을 끊는다 (결과·자막은 장면 끝에서 드러난다). 시뮬레이션 진행 자체는 건드리지 않는다
    }
  }

  // 페널티킥: 직접 조작한 답(match.penAnswers)이 있으면 그 결과, 없으면 주사위 (지켜보는 중이면 penPending으로 알린다)
  const doPen = () => {
    const d = L.dead
    env.setSide(d.side)
    const taker = obj(d.taker)
    if (!taker) { L.dead = null; return }
    const key = `${minute}-${match.plus || 0}-${d.side}`
    const answer = match.manualPen ? match.penAnswers?.[key] ?? null : null
    const gk = L.players.find((p) => p.side !== d.side && p.gk)
    const p = clamp(0.76 + ((L.byId[d.taker]?.finish ?? 72) - 75) / 250 - ((gk?.pkSave ?? gk?.keep ?? 72) - 75) / 300, 0.6, 0.9)
    S[d.side].pens++
    match.stop += 0.5
    env.say({ type: 'pen', text: `⚠️ 페널티킥! 키커는 ${taker.name}(${names[d.side]}).` })
    cut({ k: 'miss', sp: 'pen', p: taker.id, kt: taker.id, ...(match.manualPen ? { penKey: key } : {}) })
    cue(`${names[d.side]} · 페널티킥`)
    if (match.manualPen && !answer && match.myIdx != null && !match.penPending) match.penPending = { key, atk: d.side, mine: d.side === match.myIdx, takerId: taker.id, takerName: taker.name, pen: Math.round(L.byId[d.taker]?.finish ?? 72), gk: Math.round(gk?.keep ?? 72), p }
    const from = { x: L.ball.x, y: L.ball.y }
    const res = resolvePen(L, answer)
    env.resolve({ shooter: taker, assister: null, pOn: 0.93, pGoal: clamp(p / 0.93, 0, 0.97), how: 'pen', force: res })
    if (rec) { // 킥이 날아가는 모습
      const tr = env.tick().track
      const gx = d.side === 0 ? W : 0
      const last = tr.f.at(-1)
      const base = last ? [...last] : null
      for (let i = 1; i <= 6 && base; i++) { const row = [...base]; row[0] = Math.round((from.x + ((gx + (res === 'miss' ? (d.side === 0 ? 3 : -3) : 0) - from.x) * i) / 6) * 10); row[1] = Math.round((from.y + (((res === 'miss' ? H / 2 + 6 : H / 2 + 1.5) - from.y) * i) / 6) * 10); row[2] = res === 'miss' ? i * 5 : 6; row[3] = -1; tr.f.push(row) }
    }
    if (res === 'goal') { S[d.side].penGoals++; env.goalEvent(`⚽ 골!! ${taker.name}(${names[d.side]})가 페널티킥을 성공시킵니다!`, taker, null); cue(`${names[d.side]} · 페널티킥 골!`) }
    else if (res === 'save') { env.say({ type: 'save', text: `🧤 막았습니다! ${names[1 - d.side]} 골키퍼가 ${taker.name}의 페널티킥을 쳐냅니다!` }); cue('페널티킥 · 선방!') }
    else { env.say({ type: 'miss', text: `😱 ${taker.name}(${names[d.side]})의 페널티킥이 골대를 벗어납니다!` }); cue('페널티킥 · 실축') }
    cut()
  }

  const end = L.clock + LIVE.playSeconds / 90
  let seen = L.events.length
  let guard = 0
  while (L.clock < end && guard++ < 1500) {
    if (L.dead && L.dead.type === 'pen') {
      const d = L.dead
      if (!d.set) { d.set = true; const tk = env.takerOf(d.side, 'pen'); if (tk && L.byId[tk.id]) d.taker = tk.id }
      if (d.wait > 1.8) { if (cutIn > 0) { cutIn = 0; cut() } doPen(); seen = L.events.length; continue }
    }
    stepLive(L)
    snap()
    if (cutIn > 0 && --cutIn === 0) cut()
    for (; seen < L.events.length; seen++) handle(L.events[seen])
  }
  // 이 분의 패스·점유율
  const dp = [0, 1].map((i) => L.stats[i].possT - s0[i].possT)
  for (const i of [0, 1]) {
    S[i].passes += L.stats[i].passes - s0[i].passes
    S[i].passesOk += L.stats[i].passOk - s0[i].passOk
    S[i].poss += dp[0] + dp[1] > 0 ? dp[i] / (dp[0] + dp[1]) : i === L.poss ? 1 : 0
  }
  // 저장·복사할 수 있게 순수 데이터만 남긴다
  L.events = []
  delete L.rng; delete L.byId; delete L.lineups; delete L.tactics
}
