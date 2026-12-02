// Transfermarkt 데이터셋(Kaggle "Football Data from Transfermarkt", davidcariboo/player-scores)으로
// 게임 선수에 시장가치·키·주발·생년월일·계약 만료를 붙인다 — 빅5
//   입력(저장소에 올리지 않음): data_in/transfermarkt/{players,player_valuations,appearances}.csv
//   출력: frontend/public/data/market/{리그}.json  { players: { 게임선수ID: { tm, mv, h, foot, dob, ct } } }
//     tm: Transfermarkt 선수 번호 (시즌이 바뀌어도 같은 선수를 잇는 기준 번호)
//     mv: 시장가치 €M (VALUE_DATE 이전 가장 가까운 평가) · ct: 계약 만료 연도
//   선수 ID는 바꾸지 않는다(사진·세이브·다른 데이터가 ID에 묶여 있음) — 대신 tm 번호로 다음 시즌 명단과 잇는다
// 실행: node tools/tm_market.mjs [--season 2025-26] [--report]
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IN = path.join(ROOT, 'data_in', 'transfermarkt')
const DATA = path.join(ROOT, 'frontend', 'public', 'data')
const OUT = path.join(DATA, 'market')
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const SEASON = arg('--season', '2025-26')
const START = Number(SEASON.slice(0, 4)) // 2025
const VALUE_DATE = `${START}-08-31` // 시즌 시작 무렵 시세
const REPORT = process.argv.includes('--report')
const LEAGUES = { 'premier-league': 'GB1', 'la-liga': 'ES1', bundesliga: 'L1', 'serie-a': 'IT1', 'ligue-1': 'FR1' }
const COMPS = new Set(Object.values(LEAGUES))

// ---------- CSV (따옴표 안 쉼표 처리, 한 줄씩) ----------
function splitCsv(line) {
  const out = []
  let cell = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true
    else if (c === ',') { out.push(cell); cell = '' }
    else cell += c
  }
  out.push(cell)
  return out
}
async function eachRow(file, fn) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(IN, file), 'utf8'), crlfDelay: Infinity })
  let head = null
  for await (const line of rl) {
    if (!line) continue
    const cells = splitCsv(line)
    if (!head) { head = cells; continue }
    const r = {}
    head.forEach((h, i) => { r[h] = cells[i] })
    fn(r)
  }
}

const norm = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd')
  .toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()

// ---------- Transfermarkt 읽기 ----------
const tmPlayers = new Map()
await eachRow('players.csv', (r) => tmPlayers.set(r.player_id, r))
const pools = new Map() // `${comp}/${club}` → Set(player_id)  그 시즌 그 구단 선수(출전 기록 + 시즌 무렵 시세 평가 구단)
const addPool = (comp, club, pid) => { const k = `${comp}/${club}`; if (!pools.has(k)) pools.set(k, new Set()); pools.get(k).add(pid) }
await eachRow('appearances.csv', (r) => {
  if (COMPS.has(r.competition_id) && r.date >= `${START}-07-15` && r.date <= `${START + 1}-06-30`) addPool(r.competition_id, r.player_club_id, r.player_id)
})
const val = new Map() // player_id → { date, mv }
await eachRow('player_valuations.csv', (r) => {
  if (r.date <= VALUE_DATE) { const o = val.get(r.player_id); if (!o || r.date > o.date) val.set(r.player_id, { date: r.date, mv: Number(r.market_value_in_eur) }) }
  if (COMPS.has(r.player_club_domestic_competition_id) && r.date >= `${START}-05-01` && r.date <= `${START + 1}-02-28`) addPool(r.player_club_domestic_competition_id, r.current_club_id, r.player_id)
})

const ageAt = (dob) => { // 시즌 시작(8월 15일) 나이
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob || '')
  if (!m) return null
  return START - Number(m[1]) - ((Number(m[2]) * 100 + Number(m[3])) > 815 ? 1 : 0)
}

// ---------- 게임 선수와 짝 맞추기 ----------
const index = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'))
fs.mkdirSync(OUT, { recursive: true })
const summary = {}
for (const [lid, comp] of Object.entries(LEAGUES)) {
  const L = index.leagues.find((l) => l.id === lid)
  const file = (L.seasons.find((s) => s.id === SEASON) || L.seasons[0]).file
  const season = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'))
  const clubKeys = [...pools.keys()].filter((k) => k.startsWith(`${comp}/`))
  const leaguePool = [...new Set(clubKeys.flatMap((k) => [...pools.get(k)]))].map((id) => tmPlayers.get(id)).filter(Boolean)
  const out = {}
  const misses = []
  for (const t of season.teams) {
    // 구단 짝: 우리 선수 이름이 가장 많이 겹치는 Transfermarkt 구단
    const ours = new Set(t.players.map((p) => norm(p.name)))
    let best = null, bestN = 0
    for (const k of clubKeys) {
      const n = [...pools.get(k)].filter((id) => ours.has(norm(tmPlayers.get(id)?.name))).length
      if (n > bestN) { best = k; bestN = n }
    }
    const pool = best ? [...pools.get(best)].map((id) => tmPlayers.get(id)).filter(Boolean) : []
    const taken = new Set()
    const tryMatch = (p, strict) => {
      const n = norm(p.name)
      const parts = n.split(' ')
      const last = parts.at(-1)
      const ageOk = (q) => { const a = ageAt(q.date_of_birth); return a == null || Math.abs(a - p.age) <= 1 }
      const free = (list) => list.filter((q) => !taken.has(q.player_id))
      const one = (list) => { const c = free(list); return c.length === 1 ? c[0] : null }
      const words = new Set(parts.filter((w) => w.length >= 3))
      return one(pool.filter((q) => norm(q.name) === n))
        || one(pool.filter((q) => norm(q.name).split(' ').at(-1) === last && ageOk(q)))
        || one(pool.filter((q) => (norm(q.name).split(' ').includes(last) || norm(q.name).includes(n)) && ageOk(q)))
        || one(leaguePool.filter((q) => norm(q.name) === n && ageOk(q))) // 시즌 중 이적
        || (strict ? null : one(pool.filter((q) => norm(q.name).split(' ').some((w) => words.has(w)) && ageOk(q))))
    }
    // 1차: 확실한 짝부터 → 2차: 이름 한 단어 겹침 (이미 짝이 된 선수는 빼고 다시)
    const pending = []
    for (const p of t.players) {
      const q = tryMatch(p, true)
      if (q) { taken.add(q.player_id); out[p.id] = q } else pending.push(p)
    }
    for (const p of pending) {
      const q = tryMatch(p, false)
      if (q) { taken.add(q.player_id); out[p.id] = q } else misses.push(`${p.name}(${t.id},${p.age})`)
    }
  }
  const players = {}
  for (const [id, q] of Object.entries(out)) {
    const v = val.get(q.player_id)
    const ct = /^(\d{4})/.exec(q.contract_expiration_date || '')?.[1]
    players[id] = {
      tm: Number(q.player_id),
      ...(v && v.mv > 0 ? { mv: Math.round(v.mv / 1e4) / 100 } : {}), // €M, 소수 둘째 자리 (€10K 단위)
      ...(Number(q.height_in_cm) > 140 ? { h: Number(q.height_in_cm) } : {}),
      ...(q.foot ? { foot: q.foot } : {}),
      ...(q.date_of_birth ? { dob: q.date_of_birth.slice(0, 10) } : {}),
      ...(ct ? { ct: Number(ct) } : {}),
    }
  }
  const total = season.teams.reduce((a, t) => a + t.players.length, 0)
  const cnt = (k) => Object.values(players).filter((x) => x[k] != null).length
  summary[lid] = { total, matched: Object.keys(players).length, mv: cnt('mv'), h: cnt('h'), foot: cnt('foot'), ct: cnt('ct') }
  fs.writeFileSync(path.join(OUT, `${lid}.json`), JSON.stringify({
    source: 'Transfermarkt (Kaggle "Football Data from Transfermarkt" 데이터셋)',
    updatedAt: new Date().toISOString().slice(0, 10), season: SEASON, valueDate: VALUE_DATE, players,
  }) + '\n')
  console.log(`✔ ${lid}: ${summary[lid].matched}/${total} 짝 · 시장가치 ${summary[lid].mv} · 키 ${summary[lid].h} · 주발 ${summary[lid].foot} · 계약 ${summary[lid].ct}`)
  if (REPORT) console.log(`   못 맞춘 선수 ${misses.length}: ${misses.slice(0, 15).join(', ')}`)
}
