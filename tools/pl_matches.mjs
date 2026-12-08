// FotMob 경기별 팀 통계(tools/real/pl_matches_raw.txt)를 읽어
//  1) tools/real/pl_matches.json 으로 저장하고
//  2) 점유율 구간별·전력 차별 평균을 찍는다.
// 실행: node tools/pl_matches.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'real')
const KEYS = ['poss', 'xg', 'xgOpen', 'xgSet', 'shots', 'onTarget', 'blockedShots', 'shotsIn', 'shotsOut', 'boxTouches',
  'bigChances', 'passes', 'accPass', 'accOwnHalf', 'accOppHalf', 'accLong', 'accCross', 'corners', 'offsides', 'fouls',
  'tackles', 'intercept', 'blocks', 'clearances', 'saves', 'duelsWon', 'aerialWon', 'dribbles', 'distanceKm', 'sprints']
const num = s => parseFloat(String(s).replace(/\(.*\)/, ''))

const matches = []
for (const line of fs.readFileSync(path.join(dir, 'pl_matches_raw.txt'), 'utf8').split(/\r?\n/)) {
  if (!line.includes('||')) continue
  const [head, body] = line.split(' || ')
  const [grp, title] = head.split('|')
  const m = title.match(/^(.+) 대 (.+) (\d+) - (\d+)$/)
  const [gh, ga] = grp.split('-').map(Number)
  const vals = body.split(';').map(v => v.split('/'))
  const side = i => Object.fromEntries(KEYS.map((k, j) => [k, num(vals[j][i])]))
  matches.push({
    home: { team: m[1], group: gh, goals: +m[3], ...side(0) },
    away: { team: m[2], group: ga, goals: +m[4], ...side(1) },
  })
}
fs.writeFileSync(path.join(dir, 'pl_matches.json'), JSON.stringify({
  source: 'FotMob Premier League 2025/26, 경기별 팀 통계',
  groups: {
    1: ['Arsenal', 'Man City', 'Man United', 'Aston Villa'],
    2: ['Liverpool', 'Bournemouth', 'Sunderland'],
    3: ['Brighton', 'Brentford', 'Chelsea', 'Fulham'],
    4: ['Newcastle', 'Everton', 'Leeds', 'Crystal Palace', 'Nottm Forest', 'Tottenham'],
    5: ['West Ham', 'Burnley', 'Wolves'],
  },
  matches,
}, null, 1))

const rows = matches.flatMap(m => [{ ...m.home, opp: m.away, home: 1 }, { ...m.away, opp: m.home, home: 0 }])
const avg = (a, f) => a.length ? a.reduce((s, r) => s + f(r), 0) / a.length : 0
const f1 = x => x.toFixed(1).padStart(6)
const COLS = [
  ['골', r => r.goals], ['xG', r => r.xg], ['슛', r => r.shots], ['유효', r => r.onTarget], ['막힌슛', r => r.blockedShots],
  ['박스터치', r => r.boxTouches], ['패스', r => r.passes], ['정확%', r => 100 * r.accPass / r.passes],
  ['상대진영', r => r.accOppHalf], ['자기진영', r => r.accOwnHalf], ['코너', r => r.corners], ['반칙', r => r.fouls],
  ['태클', r => r.tackles], ['가로챔', r => r.intercept], ['걷어냄', r => r.clearances], ['차단', r => r.blocks],
]
const table = (title, buckets) => {
  console.log('\n' + title)
  console.log(''.padEnd(16) + ' n   ' + COLS.map(c => c[0].padStart(6)).join(''))
  for (const [name, list] of buckets)
    console.log(name.padEnd(16) + String(list.length).padStart(3) + '  ' + COLS.map(c => f1(avg(list, c[1]))).join(''))
}
console.log(`경기 ${matches.length} · 팀-경기 ${rows.length}`)
table('[1] 전체 평균(팀 하나, 한 경기)', [['전체', rows], ['홈', rows.filter(r => r.home)], ['원정', rows.filter(r => !r.home)]])
table('[2] 점유율 구간별', [
  ['40% 미만', rows.filter(r => r.poss < 40)], ['40~49%', rows.filter(r => r.poss >= 40 && r.poss < 50)],
  ['50~59%', rows.filter(r => r.poss >= 50 && r.poss < 60)], ['60% 이상', rows.filter(r => r.poss >= 60)],
])
const gap = r => r.opp.group - r.group // +면 내가 더 강한 그룹
table('[3] 전력 차별(내 그룹이 상대보다 몇 단계 위인가)', [
  ['+3~4 (훨씬 강함)', rows.filter(r => gap(r) >= 3)], ['+1~2', rows.filter(r => gap(r) >= 1 && gap(r) <= 2)],
  ['같은 그룹', rows.filter(r => gap(r) === 0)], ['-1~2', rows.filter(r => gap(r) <= -1 && gap(r) >= -2)],
  ['-3~4 (훨씬 약함)', rows.filter(r => gap(r) <= -3)],
])
console.log('\n[4] 전력 차별 점유율·승점')
for (const [name, f] of [['+3~4', r => gap(r) >= 3], ['+1~2', r => gap(r) >= 1 && gap(r) <= 2], ['같은 그룹', r => gap(r) === 0]]) {
  const l = rows.filter(f)
  const pts = avg(l, r => r.goals > r.opp.goals ? 3 : r.goals === r.opp.goals ? 1 : 0)
  console.log(name.padEnd(10), '점유율', f1(avg(l, r => r.poss)), ' 슛 비중', f1(100 * avg(l, r => r.shots / (r.shots + r.opp.shots))),
    ' xG 비중', f1(100 * avg(l, r => r.xg / (r.xg + r.opp.xg))), ' 경기당 승점', pts.toFixed(2))
}
console.log('\n[5] 공격 한 번의 길이를 가늠하는 비')
console.log('슛 하나당 상대 진영 정확한 패스', (avg(rows, r => r.accOppHalf) / avg(rows, r => r.shots)).toFixed(1))
console.log('슛 하나당 상대 박스 안 터치   ', (avg(rows, r => r.boxTouches) / avg(rows, r => r.shots)).toFixed(2))
console.log('정확한 패스 중 상대 진영 비중  ', (100 * avg(rows, r => r.accOppHalf) / avg(rows, r => r.accPass)).toFixed(0) + '%')
console.log('슛 중 박스 안 비중            ', (100 * avg(rows, r => r.shotsIn) / avg(rows, r => r.shots)).toFixed(0) + '%')
console.log('슛 중 수비에 막힌 비중         ', (100 * avg(rows, r => r.blockedShots) / avg(rows, r => r.shots)).toFixed(0) + '%')
console.log('xG 중 세트피스 비중           ', (100 * avg(rows, r => r.xgSet) / avg(rows, r => r.xg)).toFixed(0) + '%')
const cor = (fx, fy) => { const mx = avg(rows, fx), my = avg(rows, fy); return avg(rows, r => (fx(r) - mx) * (fy(r) - my)) / Math.sqrt(avg(rows, r => (fx(r) - mx) ** 2) * avg(rows, r => (fy(r) - my) ** 2)) }
console.log('\n[6] 점유율과의 상관')
for (const [n, f] of [['슛', r => r.shots], ['xG', r => r.xg], ['박스 터치', r => r.boxTouches], ['상대 진영 패스', r => r.accOppHalf], ['걷어내기', r => r.clearances], ['태클', r => r.tackles], ['골', r => r.goals]])
  console.log(n.padEnd(10), cor(r => r.poss, f).toFixed(2))
