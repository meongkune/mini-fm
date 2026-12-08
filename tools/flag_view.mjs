// 경기 화면의 '🚩 이 장면 이상함' 버튼으로 모은 장면(flags/*.json)을 글자 그림으로 읽는다.
//   node tools/flag_view.mjs            → 모은 장면 목록
//   node tools/flag_view.mjs last       → 가장 최근 장면 (또는 번호·파일 이름 일부)
//   node tools/flag_view.mjs last 6 5   → 앞뒤로 6장씩, 5걸음(0.5초) 간격으로
import fs from 'node:fs'
import path from 'node:path'

const dir = path.resolve(import.meta.dirname, '..', 'flags')
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : []
const W = 105, H = 68
const arg = process.argv[2]
if (!arg) {
  if (!files.length) console.log('모은 장면이 없습니다 (개발 서버에서 경기 중 🚩 버튼을 누르면 flags/ 에 쌓입니다)')
  files.forEach((f, i) => { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); console.log(`${i + 1}. ${f}  ${j.at?.slice(5, 16)}  ${j.teams?.join(' 대 ')}  장면 ${j.shown}  ${j.note ? '— ' + j.note : ''}`) })
  process.exit(0)
}
const file = arg === 'last' ? files.at(-1) : files[Number(arg) - 1] || files.find((f) => f.includes(arg))
if (!file) { console.log('그런 장면이 없습니다'); process.exit(1) }
const j = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
const span = Number(process.argv[3] ?? 4)
const stepN = Number(process.argv[4] ?? 5)

const info = {}
j.sides.forEach((s, side) => s.players.forEach((p) => { info[p.id] = { ...p, side } }))
// 앞뒤 장면의 그림을 한 줄로 잇는다 (어느 장면의 몇 번째 그림인지 함께)
const frames = []
const base = Math.max(0, j.shown - 2)
j.ticks.forEach((t, k) => { if (t.track) t.track.f.forEach((f, i) => frames.push({ tick: base + k, i, f, ids: t.track.ids, min: t.m ?? t.minute })) })
const cur = frames.findIndex((x) => x.tick === j.shown && x.i >= Math.min(j.frame ?? 0, (j.ticks[j.shown - base]?.track?.f.length ?? 1) - 1))
const at = cur < 0 ? frames.length - 1 : cur

console.log(`장면 ${file} · ${j.at} · ${j.teams.join(' 대 ')} · 점수 ${JSON.stringify(j.score)} · 배속 ${j.speed} · 내 팀 ${j.teams[j.myIdx] ?? '?'}`)
if (j.note) console.log(`설명: ${j.note}`)
j.sides.forEach((s, side) => console.log(`${side === 0 ? '홈(대문자, →)' : '원정(소문자, ←)'} 전술: ${JSON.stringify(s.tactics?.T || s.tactics)}`))

const letter = (p) => { const s = (p.slot || p.pos || '?'); const c = s === 'GK' ? 'G' : s[0] === 'L' && s !== 'LB' && s !== 'LWB' ? 'W' : s[0] === 'R' && s !== 'RB' && s !== 'RWB' ? 'W' : s === 'ST' ? 'S' : s === 'CB' ? 'C' : s === 'LB' || s === 'RB' || s === 'LWB' || s === 'RWB' ? 'B' : s === 'DM' ? 'D' : s === 'AM' ? 'A' : 'M'; return p.side === 0 ? c : c.toLowerCase() }
const read = (fr) => { const f = fr.f; const ps = fr.ids.map((id, k) => ({ id, ...(info[id] || {}), x: f[4 + k * 2] / 10, y: f[5 + k * 2] / 10 })); return { ball: { x: f[0] / 10, y: f[1] / 10, z: f[2] / 10 }, owner: f[3] >= 0 ? fr.ids[f[3]] : null, ps } }
const draw = (fr, mark) => {
  const s = read(fr)
  const GW = 70, GH = 23
  const g = Array.from({ length: GH }, () => Array(GW).fill('·'))
  for (const p of s.ps) { const cx = Math.min(GW - 1, Math.floor((p.x / W) * GW)), cy = Math.min(GH - 1, Math.floor((p.y / H) * GH)); g[cy][cx] = letter(p) }
  { const cx = Math.min(GW - 1, Math.max(0, Math.floor((s.ball.x / W) * GW))), cy = Math.min(GH - 1, Math.max(0, Math.floor((s.ball.y / H) * GH))); g[cy][cx] = s.ball.z > 1 ? '^' : 'o' }
  const ow = s.owner ? info[s.owner] : null
  console.log(`\n${mark ? '▶ ' : '  '}장면 ${fr.tick} · 그림 ${fr.i} (${(fr.i / 10).toFixed(1)}초) · 공 (${s.ball.x.toFixed(0)}, ${s.ball.y.toFixed(0)})${s.ball.z > 1 ? ' 뜬 공' : ''} · 가진 선수 ${ow ? `${ow.name}(${ow.slot}, ${ow.side === 0 ? '홈' : '원정'})` : '없음'}`)
  console.log('+' + '-'.repeat(GW) + '+')
  for (const row of g) console.log('|' + row.join('') + '|')
  console.log('+' + '-'.repeat(GW) + '+')
  return s
}
for (let k = at - span * stepN; k <= at + span * stepN; k += stepN) if (frames[k]) draw(frames[k], k === at)

// 짚은 순간의 선수별 상태: 자리, 가장 가까운 상대·동료까지 거리, 직전 1초 동안 움직인 거리
const s = read(frames[at])
const prev = frames[at - 10] && frames[at - 10].ids.join() === frames[at].ids.join() ? read(frames[at - 10]) : null
console.log('\n짚은 순간의 선수 (x: 0=홈 골문 105=원정 골문, y: 0~68)')
console.log('편  자리  이름             x     y   상대까지 동료까지 1초 이동  공까지')
for (const p of s.ps) {
  let od = 99, md = 99
  for (const q of s.ps) { if (q.id === p.id) continue; const d = Math.hypot(q.x - p.x, q.y - p.y); if (q.side !== p.side) od = Math.min(od, d); else md = Math.min(md, d) }
  const pv = prev?.ps.find((q) => q.id === p.id)
  const mv = pv ? Math.hypot(p.x - pv.x, p.y - pv.y) : NaN
  console.log(`${p.side === 0 ? '홈 ' : '원정'} ${String(p.slot || p.pos).padEnd(4)} ${String(p.name || p.id).padEnd(14).slice(0, 14)} ${p.x.toFixed(0).padStart(4)} ${p.y.toFixed(0).padStart(5)} ${od.toFixed(1).padStart(8)} ${md.toFixed(1).padStart(8)} ${(isNaN(mv) ? '-' : mv.toFixed(1)).padStart(8)} ${Math.hypot(p.x - s.ball.x, p.y - s.ball.y).toFixed(0).padStart(6)}${p.id === s.owner ? '  ← 공' : ''}`)
}
