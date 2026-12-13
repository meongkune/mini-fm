// 관리자 대시보드: 선수 데이터 손질 (원본은 그대로, 바꾼 칸만 Cloudflare에 저장 → 새 게임부터 반영)
// 게임 화면과 따로 도는 전체 화면. 팀 비교표(99 척도·게임 표시 1~20 척도) → 선수 편집 패널.
// 탭: 팀 비교 · 원본 바뀜(재수입 확인) · 사라진 선수 · 변경 기록 · 백업
// 키: 읽기는 누구나, 쓰기는 worker 비밀값 ADMIN_KEY와 맞을 때만. 이 브라우저(또는 이 탭)에만 둔다.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadIndex, loadSeasonBase } from '../api.js'
import { Crest } from '../components/Badges.jsx'
import { ROLE_LABEL, ROLE_POS } from '../engine/formation.js'
import { to20 } from '../game/attributes.js'
import {
  applyOverrides, BASE_FIELDS, DETAIL, DETAIL_GK, fetchOverrides, fieldValues, GK_LABELS, indexOverrides, isIntField,
  isHexColor, OVERRIDE_API, PROFILE_FIELDS, RAD_LABELS, TEAM_FIELDS,
} from '../game/overrides.js'
import { playerOvr } from '../store.jsx'
import './admin.css'

const KEY = 'mini-fm-admin-key'
const POS_KO = { GK: '골키퍼', DF: '수비수', MF: '미드필더', FW: '공격수' }
const PROFILE_LABEL = Object.fromEntries(PROFILE_FIELDS.map(([f, l]) => [f, l]))
const BASE_LABEL = Object.fromEntries(BASE_FIELDS.map(([f, l]) => [f, l]))
const tone = (v) => (v === '' || v == null ? 'none' : v >= 85 ? 'elite' : v >= 78 ? 'good' : v >= 70 ? 'ok' : v >= 60 ? 'low' : 'poor')
const same = (a, b) => String(a ?? '') === String(b ?? '')
const fmtTime = (t) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** 항목 이름 (골키퍼는 레이더·세부 이름이 다르다) */
function labelOf(f, gk) {
  if (PROFILE_LABEL[f]) return PROFILE_LABEL[f]
  if (BASE_LABEL[f]) return BASE_LABEL[f]
  const [g, i] = f.split('.')
  if (g === 'rad') return `레이더 · ${RAD_LABELS[i]}`
  if (g === 'gk') return `GK · ${GK_LABELS[i]}`
  if (g === 'det') return `세부 · ${(gk ? DETAIL_GK : DETAIL)[i] ?? f}`
  return f
}

// 키 보관: '브라우저를 닫으면 잊기'를 고르면 sessionStorage(이 탭), 아니면 localStorage(이 브라우저)
const keyStore = {
  get() { try { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '' } catch { return '' } },
  set(v, sessionOnly) {
    try {
      localStorage.removeItem(KEY); sessionStorage.removeItem(KEY)
      if (v) (sessionOnly ? sessionStorage : localStorage).setItem(KEY, v)
    } catch { /* 저장 못 해도 이번 화면에서는 쓴다 */ }
  },
  where() { try { return sessionStorage.getItem(KEY) ? '이 탭에만 (닫으면 잊음)' : localStorage.getItem(KEY) ? '이 브라우저에 저장됨' : '' } catch { return '' } },
}

async function call(method, path, key, body) {
  let res
  try {
    res = await fetch(`${OVERRIDE_API}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    throw Object.assign(new Error('서버에 닿지 않습니다 (인터넷 연결 또는 worker 배포 확인)'), { offline: true })
  }
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(j.message || j.error || `서버 오류 (${res.status})`), { status: res.status })
  return j
}

// 비교표 열: [항목, 짧은 이름, 묶음]
const fieldCols = () => [
  ...[['att', '공격'], ['def', '수비'], ['sta', '체력'], ['pace', '속도']].map(([f, l]) => [f, l, 'base']),
  ...RAD_LABELS.map((l, i) => [`rad.${i}`, l, 'rad']),
  ...DETAIL.map((l, i) => [`det.${i}`, l, 'det']),
]
const gkCols = () => [
  ...[['def', '수비'], ['sta', '체력'], ['pace', '속도']].map(([f, l]) => [f, l, 'base']),
  ...GK_LABELS.map((l, i) => [`gk.${i}`, l, 'rad']),
  ...DETAIL_GK.map((l, i) => [`det.${i}`, l, 'det']),
]
const GROUP_NAME = { base: '기본', rad: '레이더', det: '세부' }

export default function AdminData() {
  const [sp, setSp] = useSearchParams()
  const [index, setIndex] = useState(null)
  const [base, setBase] = useState(null)
  const [server, setServer] = useState({ state: 'loading', items: [], error: null })
  const [key, setKey] = useState(() => keyStore.get())
  const [keyState, setKeyState] = useState(key ? 'checking' : 'none')
  const [keyMsg, setKeyMsg] = useState('')
  const [keyOpen, setKeyOpen] = useState(false)
  const [msg, setMsg] = useState(null)

  const league = sp.get('league')
  const teamId = sp.get('team')
  const playerId = sp.get('player')
  const tab = sp.get('tab') || 'team'
  const go = (patch) => setSp(Object.fromEntries(Object.entries({ league, team: teamId, player: playerId, tab, ...patch }).filter(([k, v]) => v && !(k === 'tab' && v === 'team'))))

  useEffect(() => { document.title = 'Mini FM 데이터 관리' }, [])
  useEffect(() => { loadIndex().then(setIndex) }, [])
  const lg = index?.leagues.find((l) => l.id === league) || index?.leagues[0]
  const season = lg?.seasons[0]
  const lsKey = lg && season ? `${lg.id}/${season.id}` : null
  useEffect(() => {
    if (!season) return
    setBase(null)
    loadSeasonBase(season.file).then(setBase)
  }, [season?.file])

  const refresh = () => fetchOverrides(6000)
    .then((r) => setServer({ state: 'ok', items: r.items, error: null }))
    .catch((e) => setServer((s) => ({ state: 'offline', items: s.items, error: e.message })))
  useEffect(() => { refresh() }, [])

  const checkKey = async (k) => {
    if (!k) { setKeyState('none'); return }
    setKeyState('checking')
    try {
      await call('GET', '/overrides/check', k)
      setKeyState('ok'); setKeyMsg(''); setKeyOpen(false)
    } catch (e) {
      setKeyState(e.offline ? 'offline' : e.status === 429 ? 'locked' : e.status === 503 ? 'server' : 'bad'); setKeyMsg(e.message)
      // 틀린 키는 남겨 두지 않는다 — 화면을 열 때마다 다시 보내 '틀림'이 쌓여 잠기는 일을 막음
      if (e.status === 401) { keyStore.set(''); setKey('') }
    }
  }
  useEffect(() => { if (key) checkKey(key) }, [])

  const byPlayer = useMemo(() => (lsKey ? indexOverrides(server.items)[lsKey] || {} : {}), [server.items, lsKey])
  const byTeam = useMemo(() => (lsKey ? indexOverrides(server.items, 'team')[lsKey] || {} : {}), [server.items, lsKey])
  const edited = useMemo(() => (base ? applyOverrides(base.teams, byPlayer, byTeam) : null), [base, byPlayer, byTeam])
  const leagueItems = useMemo(() => server.items.filter((it) => `${it.league}/${it.season}` === lsKey), [server.items, lsKey])
  const canWrite = keyState === 'ok' && server.state === 'ok'

  // 원본 바뀜 · 사라진 선수 (이 리그)
  const origOf = useMemo(() => {
    const m = {}
    for (const t of base?.teams || []) for (const p of t.players) m[p.id] = { p, t }
    return m
  }, [base])
  const moved = useMemo(() => leagueItems.filter((it) => {
    if (it.kind !== 'player') return false
    const o = origOf[it.target]
    if (!o || it.base == null) return false
    return !same(it.base, fieldValues(o.p)[it.field])
  }), [leagueItems, origOf])
  const allKnown = useMemo(() => new Set((index?.leagues || []).flatMap((l) => l.seasons.map((s) => `${l.id}/${s.id}`))), [index])
  const orphans = useMemo(() => server.items.filter((it) => (`${it.league}/${it.season}` === lsKey
    ? base && (it.kind === 'team' ? !base.teams.some((t) => t.id === it.target) : !origOf[it.target])
    : !allKnown.has(`${it.league}/${it.season}`))), [server.items, origOf, lsKey, allKnown, base])

  const keyLabel = { none: '키 없음 · 읽기 전용', checking: '키 확인 중…', ok: '관리자 키 확인됨', bad: '키 틀림', locked: '잠김', offline: '키 확인 못 함', server: '서버 키 문제' }[keyState]

  return (
    <div className="adm">
      <header className="adm-top">
        <div className="adm-brand"><span>⚽</span><b>Mini FM</b><small>데이터 관리</small></div>
        <nav className="adm-leagues">
          {index?.leagues.map((l) => (
            <button key={l.id} className={l.id === lg?.id ? 'on' : ''} onClick={() => go({ league: l.id, team: null, player: null })}>{l.name}</button>
          ))}
        </nav>
        <div className="adm-chips">
          <span className={`adm-chip ${server.state === 'ok' ? 'ok' : server.state === 'loading' ? '' : 'bad'}`} title={server.error || OVERRIDE_API}>
            <i />{server.state === 'ok' ? `서버 연결 · 손질 ${server.items.length}칸` : server.state === 'loading' ? '서버 확인 중…' : '서버 연결 안 됨'}
          </span>
          <button className={`adm-chip ${keyState === 'ok' ? 'ok' : ['bad', 'locked', 'server'].includes(keyState) ? 'bad' : ''}`} onClick={() => setKeyOpen((o) => !o)}>
            <i />{keyLabel}
          </button>
          <Link className="adm-link" to="/">게임으로</Link>
        </div>
        {keyOpen && (
          <KeyPanel
            state={keyState} msg={keyMsg} where={keyStore.where()}
            onSubmit={(k, sessionOnly) => { keyStore.set(k, sessionOnly); setKey(k); checkKey(k) }}
            onClear={() => { keyStore.set(''); setKey(''); setKeyState('none'); setKeyMsg('') }}
            onClose={() => setKeyOpen(false)}
          />
        )}
      </header>

      {server.state === 'offline' && (
        <div className="adm-banner bad">
          <b>서버(Cloudflare worker)에 닿지 않습니다.</b> 부른 주소: <code>{OVERRIDE_API}</code> · {server.error}. 게임은 원본 데이터로 정상 동작하고, 여기서는 손질 보기·저장만 안 됩니다.
          <button onClick={refresh}>다시 연결</button>
        </div>
      )}
      {server.state === 'ok' && keyState !== 'ok' && keyState !== 'checking' && (
        <div className="adm-banner">
          지금은 <b>읽기 전용</b>입니다. 값을 고치려면 오른쪽 위 <b>{keyLabel}</b>을 눌러 관리자 키를 넣으세요.
          {keyMsg && <span className="adm-warn"> · {keyMsg}</span>}
        </div>
      )}

      <div className="adm-body">
        <aside className="adm-rail">
          <div className="adm-rail-h">{lg?.name} {season?.id} · 팀 {edited?.length ?? '…'}</div>
          {edited?.map((t) => {
            const n = t.players.filter((p) => byPlayer[p.id]).length
            return (
              <button key={t.id} className={`adm-team ${t.id === teamId ? 'on' : ''}`} onClick={() => go({ team: t.id, player: null, tab: 'team' })}>
                <Crest team={t} size={20} /><span>{t.name}</span>{n > 0 && <em title={`손질한 선수 ${n}명`}>{n}</em>}
              </button>
            )
          })}
        </aside>

        <main className="adm-main">
          <div className="adm-tabs">
            {[['team', '팀 비교'], ['moved', `원본 바뀜${moved.length ? ` ${moved.length}` : ''}`], ['orphans', `사라진 선수${orphans.length ? ` ${orphans.length}` : ''}`], ['log', '변경 기록'], ['backup', '백업'], ['ops', 'Cloudflare 운영 안내']].map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => go({ tab: k, player: k === 'team' ? playerId : null })}>{l}</button>
            ))}
            <span className="adm-tabs-note">이 리그 손질 {Object.keys(byPlayer).length}명 · {leagueItems.length}칸 — 저장하면 <b>다음 새 게임부터</b> 반영, 진행 중인 게임은 그대로</span>
          </div>

          {!edited && <div className="adm-empty">원본 데이터를 불러오는 중…</div>}
          {edited && tab === 'team' && (
            teamId
              ? <TeamTable team={edited.find((t) => t.id === teamId)} baseTeam={base.teams.find((t) => t.id === teamId)} byPlayer={byPlayer} teamSaved={byTeam[teamId] || {}} selected={playerId} onPick={(id) => go({ player: id })} lg={lg} season={season} canWrite={canWrite} adminKey={key} onDone={refresh} />
              : <div className="adm-empty">왼쪽에서 팀을 고르면 그 팀 선수들의 능력치를 한 표로 비교합니다.</div>
          )}
          {edited && tab === 'moved' && <MovedTab items={moved} origOf={origOf} canWrite={canWrite} adminKey={key} onDone={refresh} />}
          {edited && tab === 'orphans' && <OrphansTab items={orphans} canWrite={canWrite} adminKey={key} onDone={refresh} />}
          {tab === 'log' && <LogTab adminKey={key} canRead={keyState === 'ok'} origOf={origOf} />}
          {tab === 'backup' && <BackupTab items={server.items} canWrite={canWrite} adminKey={key} onDone={refresh} />}
          {tab === 'ops' && <OpsTab serverState={server.state} keyState={keyState} />}
        </main>

        {tab === 'team' && edited && playerId && (() => {
          const team = edited.find((t) => t.id === teamId)
          const player = team?.players.find((p) => p.id === playerId)
          const basePlayer = base.teams.find((t) => t.id === teamId)?.players.find((p) => p.id === playerId)
          if (!player || !basePlayer) return null
          const savedItems = leagueItems.filter((it) => it.target === playerId)
          return (
            <PlayerEditor
              key={`${lsKey}/${player.id}/${savedItems.map((i) => `${i.field}${i.updated_at}`).join()}`}
              lg={lg} season={season} team={team} player={player} basePlayer={basePlayer}
              saved={byPlayer[player.id] || {}} savedItems={savedItems}
              canWrite={canWrite} adminKey={key} onSaved={refresh}
              msg={msg?.pid === player.id ? msg : null} setMsg={(m) => setMsg(m && { ...m, pid: player.id })}
              onClose={() => go({ player: null })}
            />
          )
        })()}
      </div>
    </div>
  )
}

function KeyPanel({ state, msg, where, onSubmit, onClear, onClose }) {
  const [v, setV] = useState('')
  const [sessionOnly, setSessionOnly] = useState(false)
  return (
    <div className="adm-keypanel" role="dialog" aria-label="관리자 키">
      <div className="adm-kp-h"><b>관리자 키</b><button onClick={onClose} aria-label="닫기">✕</button></div>
      <p>쓰기(저장·되돌리기)는 Cloudflare 비밀값 <code>ADMIN_KEY</code>와 같은 키가 있을 때만 됩니다. 읽기는 키 없이도 됩니다.</p>
      {state === 'ok' ? (
        <>
          <p className="adm-ok">확인됨 — {where}</p>
          <button className="adm-btn ghost" onClick={onClear}>이 브라우저에서 키 지우기</button>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim(), sessionOnly); setV('') }}>
          <input type="password" autoComplete="off" placeholder="관리자 키" value={v} onChange={(e) => setV(e.target.value)} aria-label="관리자 키 입력" autoFocus />
          <label className="adm-check"><input type="checkbox" checked={sessionOnly} onChange={(e) => setSessionOnly(e.target.checked)} /> 브라우저를 닫으면 잊기 (공용 PC)</label>
          <button className="adm-btn" disabled={!v.trim()}>확인</button>
          {msg && <p className="adm-warn">{msg}</p>}
          <p className="adm-muted">틀린 키 5번이면 그 IP는 15분(반복되면 두 배씩, 최대 24시간) 잠깁니다.</p>
        </form>
      )}
    </div>
  )
}

/** 1~20 환산 안내 + 색 범례 */
function ScaleLegend() {
  return (
    <div className="adm-legend">
      <span><b>게임 표시(1~20)</b> = (값 − 40) ÷ 3 반올림 · 예) 70→10 · 78→13 · 85→15 · 97→19 · 99→20</span>
      <span className="adm-tones">
        {[['elite', '85+ (15~20)'], ['good', '78~84 (13~15)'], ['ok', '70~77 (10~12)'], ['low', '60~69 (7~10)'], ['poor', '~59 (1~6)']].map(([t, l]) => <i key={t} className={`t-${t}`}>{l}</i>)}
        <i className="t-edit">원본과 다름</i>
        <i className="t-best">팀 내 최고</i>
      </span>
    </div>
  )
}

function TeamTable({ team, baseTeam, byPlayer, teamSaved, selected, onPick, lg, season, canWrite, adminKey, onDone }) {
  const [teamEdit, setTeamEdit] = useState(false)
  const [teamMsg, setTeamMsg] = useState(null) // 저장하면 편집 칸이 새로 그려지므로 결과 문구는 여기서 들고 있음
  const [bulk, setBulk] = useState(false)
  const [scale, setScale] = useState('both') // 99 · 20 · both
  const [who, setWho] = useState('field') // field · GK
  const [pos, setPos] = useState('all')
  const [groups, setGroups] = useState({ base: true, rad: true, det: true })
  const [sort, setSort] = useState({ k: 'pos', dir: 1 })
  if (!team) return null
  const cols = (who === 'GK' ? gkCols() : fieldCols()).filter(([, , g]) => groups[g])
  const baseById = Object.fromEntries(baseTeam.players.map((p) => [p.id, p]))
  const rows = team.players
    .filter((p) => (who === 'GK' ? p.pos === 'GK' : p.pos !== 'GK' && (pos === 'all' || p.pos === pos)))
    .map((p) => ({ p, v: fieldValues(p), o: fieldValues(baseById[p.id] || p), ovr: playerOvr(p), ov: byPlayer[p.id] || {} }))
  const POS_ORDER = { GK: 0, DF: 1, MF: 2, FW: 3 }
  const val = (r, k) => (k === 'pos' ? POS_ORDER[r.p.pos] * 1000 - r.ovr : k === 'name' ? r.p.name : k === 'age' ? r.p.age : k === 'ovr' ? r.ovr : Number(r.v[k]) || 0)
  rows.sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k)
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort.dir
  })
  const best = Object.fromEntries(cols.map(([f]) => [f, Math.max(...rows.map((r) => Number(r.v[f]) || 0))]))
  const avg = (f) => { const xs = rows.map((r) => Number(r.v[f])).filter((x) => x > 0); return xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : '' }
  const sortBy = (k) => setSort((s) => ({ k, dir: s.k === k ? -s.dir : k === 'name' || k === 'pos' ? 1 : -1 }))
  const arrow = (k) => (sort.k === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : '')
  const cell = (v, f) => {
    if (v === '' || v == null) return <span className="adm-auto">{f === 'pace' ? '자동' : '—'}</span>
    const n = Number(v)
    return scale === '99' ? <b>{n}</b> : scale === '20' ? <b>{to20(n)}</b> : <><b>{n}</b><small>{to20(n)}</small></>
  }
  const groupSpans = cols.reduce((acc, [, , g]) => { const last = acc[acc.length - 1]; if (last?.g === g) last.n++; else acc.push({ g, n: 1 }); return acc }, [])

  return (
    <div className="adm-team-view">
      <div className="adm-team-h">
        <Crest team={team} size={34} />
        <div className="grow"><h2>{team.name}{Object.keys(teamSaved).length > 0 && <em className="adm-ed" title="구단 정보 손질">{Object.keys(teamSaved).length}</em>}</h2><small>선수 {team.players.length}명 · 손질한 선수 {team.players.filter((p) => byPlayer[p.id]).length}명 · 행을 누르면 오른쪽에서 고칩니다 · 열 이름을 누르면 정렬</small></div>
        <button className={`adm-btn ${teamEdit ? '' : 'ghost'}`} onClick={() => setTeamEdit((v) => !v)}>구단 정보 고치기</button>
        <button className={`adm-btn ${bulk ? '' : 'ghost'}`} onClick={() => setBulk((v) => !v)}>여러 선수 한꺼번에</button>
      </div>
      {teamEdit && <TeamInfoEditor key={JSON.stringify(teamSaved)} msg={teamMsg} setMsg={setTeamMsg} team={team} baseTeam={baseTeam} saved={teamSaved} lg={lg} season={season} canWrite={canWrite} adminKey={adminKey} onDone={onDone} />}
      <div className="adm-toolbar">
        <div className="adm-seg">{[['field', '필드 선수'], ['GK', '골키퍼']].map(([k, l]) => <button key={k} className={who === k ? 'on' : ''} onClick={() => setWho(k)}>{l}</button>)}</div>
        {who === 'field' && <div className="adm-seg">{[['all', '전체'], ['DF', 'DF'], ['MF', 'MF'], ['FW', 'FW']].map(([k, l]) => <button key={k} className={pos === k ? 'on' : ''} onClick={() => setPos(k)}>{l}</button>)}</div>}
        <div className="adm-seg" title="표에 보일 척도">{[['both', '99 + 1~20'], ['99', '99 척도'], ['20', '게임 표시 1~20']].map(([k, l]) => <button key={k} className={scale === k ? 'on' : ''} onClick={() => setScale(k)}>{l}</button>)}</div>
        <div className="adm-seg" title="보일 능력치 묶음">{Object.entries(GROUP_NAME).map(([g, l]) => <button key={g} className={groups[g] ? 'on' : ''} onClick={() => setGroups((s) => ({ ...s, [g]: !s[g] }))}>{l}</button>)}</div>
      </div>
      {bulk && <BulkEditor rows={rows} cols={cols} gk={who === 'GK'} lg={lg} season={season} canWrite={canWrite} adminKey={adminKey} onDone={onDone} />}
      <ScaleLegend />
      <div className="adm-table-wrap">
        <table className={`adm-table scale-${scale}`}>
          <thead>
            <tr className="adm-groups">
              <th colSpan={4} className="sticky-all" />
              {groupSpans.map((s, i) => <th key={i} colSpan={s.n} className={`g-${s.g}`}>{GROUP_NAME[s.g]}</th>)}
            </tr>
            <tr>
              <th className="c-pos" onClick={() => sortBy('pos')}>포지션{arrow('pos')}</th>
              <th className="c-name" onClick={() => sortBy('name')}>선수{arrow('name')}</th>
              <th className="c-age" onClick={() => sortBy('age')}>나이{arrow('age')}</th>
              <th className="c-ovr" onClick={() => sortBy('ovr')}>종합{arrow('ovr')}</th>
              {cols.map(([f, l, g]) => <th key={f} className={`g-${g}`} onClick={() => sortBy(f)} title={labelOf(f, who === 'GK')}>{l}{arrow(f)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.p.id} className={r.p.id === selected ? 'sel' : ''} onClick={() => onPick(r.p.id)}>
                <td className="c-pos"><span className={`adm-pos p-${r.p.pos}`}>{r.p.role || r.p.pos}</span></td>
                <td className="c-name">{r.p.name}{Object.keys(r.ov).length > 0 && <em className="adm-ed" title={`손질 ${Object.keys(r.ov).length}칸`}>{Object.keys(r.ov).length}</em>}</td>
                <td className={`c-age ${'age' in r.ov ? 'edit' : ''}`}>{r.p.age}</td>
                <td className="c-ovr"><b>{r.ovr}</b></td>
                {cols.map(([f]) => {
                  const changed = !same(r.v[f], r.o[f])
                  const n = r.v[f] === '' ? '' : Number(r.v[f])
                  return (
                    <td key={f} className={`t-${tone(n)} ${changed ? 'edit' : ''} ${n !== '' && n === best[f] && rows.length > 1 ? 'best' : ''}`}
                      title={changed ? `원본 ${r.o[f] === '' ? '없음' : r.o[f]} → ${n === '' ? '자동' : n}` : `${labelOf(f, who === 'GK')} ${n === '' ? '자동' : `${n} (게임 표시 ${to20(n)})`}`}>
                      {cell(r.v[f], f)}
                    </td>
                  )
                })}
              </tr>
            ))}
            {rows.length > 1 && (
              <tr className="adm-avg">
                <td className="c-pos" /><td className="c-name">평균</td><td className="c-age" /><td className="c-ovr">{Math.round(rows.reduce((s, r) => s + r.ovr, 0) / rows.length)}</td>
                {cols.map(([f]) => <td key={f}>{avg(f) === '' ? '' : cell(avg(f), f)}</td>)}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <div className="adm-empty">조건에 맞는 선수가 없습니다.</div>}
    </div>
  )
}

function Bar({ v, o }) {
  const pct = (x) => `${Math.max(0, Math.min(100, ((Number(x) - 30) / 69) * 100))}%`
  if (v === '' || v == null || !Number.isFinite(Number(v))) return <span className="adm-bar empty" />
  return (
    <span className="adm-bar">
      <i className={`t-${tone(Number(v))}`} style={{ width: pct(v) }} />
      {o !== '' && o != null && !same(o, v) && <u style={{ left: pct(o) }} title={`원본 ${o}`} />}
    </span>
  )
}

function PlayerEditor({ lg, season, team, player, basePlayer, saved, savedItems, canWrite, adminKey, onSaved, msg, setMsg, onClose }) {
  const orig = useMemo(() => fieldValues(basePlayer), [basePlayer])
  const now = useMemo(() => fieldValues(player), [player])
  const [draft, setDraft] = useState(now)
  const [busy, setBusy] = useState(false)
  const gk = 'gk.0' in orig

  const norm = (f, v) => (v === '' || v == null ? '' : isIntField(f) ? Number(v) : String(v))
  const fields = Object.keys(draft)
  const changes = fields.filter((f) => !same(norm(f, draft[f]), norm(f, now[f])))
  const diffFromOrig = (f) => !same(norm(f, draft[f]), norm(f, orig[f]))
  const movedOf = (f) => savedItems.find((it) => it.field === f && it.base != null && !same(it.base, orig[f]))
  const set = (f, v) => setDraft((d) => ({ ...d, [f]: v }))
  const bad = changes.filter((f) => {
    const v = draft[f]
    if (v === '') return f !== 'pace' && orig[f] !== ''
    if (isIntField(f)) {
      const n = Number(v)
      if (!Number.isInteger(n)) return true
      if (/^(rad|gk|det)\.|^(att|def|sta|pace)$/.test(f)) return n < 1 || n > 99
      if (f === 'age') return n < 15 || n > 45
      if (f === 'number') return n < 1 || n > 99
      if (f === 'height') return n < 140 || n > 220
    }
    if (f === 'name') return !String(v).trim() || String(v).length > 60
    return String(v).length > 60
  })

  async function save() {
    setBusy(true); setMsg(null)
    try {
      const put = changes.filter((f) => diffFromOrig(f) && draft[f] !== '')
        .map((f) => ({ league: lg.id, season: season.id, kind: 'player', target: player.id, field: f, value: norm(f, draft[f]), base: orig[f] === '' ? null : orig[f] }))
      const del = changes.filter((f) => !diffFromOrig(f) || draft[f] === '').filter((f) => f in saved)
      if (put.length) await call('PUT', '/overrides', adminKey, { items: put })
      for (const f of del) await call('DELETE', '/overrides', adminKey, { league: lg.id, season: season.id, kind: 'player', target: player.id, field: f })
      setMsg({ ok: true, text: `저장했습니다 — ${put.length}칸 바꿈${del.length ? ` · ${del.length}칸 원래 값으로` : ''}. 다음 새 게임부터 반영됩니다.` })
      onSaved()
    } catch (e) {
      setMsg({ ok: false, text: `저장 실패: ${e.message}` })
    } finally { setBusy(false) }
  }

  // 함수로 그린다 (컴포넌트로 만들면 입력할 때마다 칸이 새로 생겨 커서를 잃는다)
  const row = ({ f, label, kind, attr }) => {
    const changed = diffFromOrig(f)
    const pending = !same(norm(f, draft[f]), norm(f, now[f]))
    const mv = movedOf(f)
    const n = Number(draft[f])
    const input = kind === 'pos'
      ? <select value={draft[f]} onChange={(e) => set(f, e.target.value)}>{Object.keys(POS_KO).map((p) => <option key={p} value={p}>{p} {POS_KO[p]}</option>)}</select>
      : kind === 'role'
        ? (
          <select value={draft[f]} onChange={(e) => set(f, e.target.value)}>
            {orig[f] === '' && <option value="">(없음)</option>}
            {Object.keys(ROLE_LABEL).filter((r) => ROLE_POS[r] === (draft.pos || player.pos)).map((r) => <option key={r} value={r}>{r} {ROLE_LABEL[r]}</option>)}
          </select>
        )
        : <input value={draft[f]} onChange={(e) => set(f, e.target.value)} inputMode={isIntField(f) ? 'numeric' : 'text'} placeholder={f === 'pace' ? '자동' : ''} aria-label={label} />
    return (
      <div key={f} className={`adm-row ${changed ? 'changed' : ''} ${bad.includes(f) ? 'bad' : ''} ${attr ? 'attr' : ''}`}>
        <span className="adm-row-l">{label}{pending && <i title="저장 안 함">●</i>}</span>
        <span className="adm-row-in">{input}</span>
        {attr && <span className="adm-row-20" title="게임 화면에 보이는 값 (1~20)">{draft[f] === '' || !Number.isFinite(n) ? '자동' : to20(n)}</span>}
        {attr && <Bar v={draft[f]} o={orig[f]} />}
        <span className="adm-row-o" title="수입한 원본 값">{orig[f] === '' ? (f === 'pace' ? '원본 없음' : '원본 —') : `원본 ${orig[f]}`}</span>
        <span className="adm-row-a">
          {changed && <button onClick={() => set(f, orig[f])} title="원본 값으로 (저장해야 반영)">↺ 원래 값</button>}
          {mv && <em title="데이터를 다시 수입하면서 원본이 바뀌었습니다 — '원본 바뀜' 탭에서 정리">원본 {String(mv.base)}→{orig[f]}</em>}
        </span>
      </div>
    )
  }

  const editedCount = fields.filter(diffFromOrig).length
  return (
    <aside className="adm-editor" aria-label={`${player.name} 편집`}>
      <div className="adm-ed-h">
        <Crest team={team} size={30} />
        <div className="adm-ed-t">
          <b>{player.name}</b>
          <small>{team.name} · {player.role || player.pos} · {player.age}세 · 종합 {playerOvr(player)}</small>
        </div>
        <span className={`adm-badge ${editedCount ? 'on' : ''}`}>{editedCount ? `원본과 다른 칸 ${editedCount}` : '원본 그대로'}</span>
        <button className="adm-x" onClick={onClose} aria-label="편집 닫기">✕</button>
      </div>
      <div className="adm-ed-body">
        <Section title="프로필">{PROFILE_FIELDS.map(([f, l, k]) => row({ f, label: l, kind: k }))}</Section>
        <Section title="기본 능력치" note="속도는 원본 데이터에 없어 비워 두면 '자동'입니다. 값을 넣으면 저장되고, 경기 엔진이 읽는 부분은 엔진 작업에서 맞춥니다.">
          {BASE_FIELDS.map(([f, l]) => row({ f, label: l, attr: true }))}
        </Section>
        <Section title={gk ? '골키퍼 능력치' : '레이더 능력치'} note="화면에 보이는 최종값(30~99)으로 고칩니다. 가운데 숫자는 게임에 보이는 1~20, 막대의 흰 눈금은 원본 위치.">
          {(gk ? GK_LABELS : RAD_LABELS).map((l, i) => row({ f: `${gk ? 'gk' : 'rad'}.${i}`, label: l, attr: true }))}
        </Section>
        <Section title="세부 능력치" note="실제 경기 기록으로 계산한 값. 고친 칸은 '추정'이 아닌 확정값이 되고, 고치지 않은 칸은 다른 칸을 바꿔도 그대로 유지됩니다.">
          {(gk ? DETAIL_GK : DETAIL).map((l, i) => row({ f: `det.${i}`, label: l, attr: true }))}
        </Section>
      </div>
      <div className="adm-ed-foot">
        <div className="adm-ed-state">
          {changes.length ? <b>저장 안 한 변경 {changes.length}칸</b> : <span className="adm-muted">저장 안 한 변경 없음</span>}
          {bad.length > 0 && <span className="adm-warn">범위를 벗어난 칸 {bad.length}개 (능력치 1~99 · 나이 15~45 · 키 140~220)</span>}
          {!canWrite && <span className="adm-muted">저장하려면 서버 연결과 관리자 키가 필요합니다</span>}
          {msg && <span className={msg.ok ? 'adm-ok' : 'adm-warn'}>{msg.text}</span>}
        </div>
        <div className="adm-ed-btns">
          <button className="adm-btn ghost" disabled={!editedCount} onClick={() => setDraft(orig)} title="이 선수의 모든 칸을 원본 값으로 (저장해야 반영)">선수 전체 원래 값으로</button>
          <button className="adm-btn ghost" disabled={!changes.length} onClick={() => setDraft(now)}>입력 취소</button>
          <button className="adm-btn" disabled={!canWrite || !changes.length || bad.length > 0 || busy} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
        </div>
      </div>
    </aside>
  )
}

function Section({ title, note, children }) {
  return (
    <section className="adm-sec">
      <h4>{title}</h4>
      {note && <p>{note}</p>}
      {children}
    </section>
  )
}

/** 재수입으로 원본이 바뀐 칸: 내 값 유지(기준을 새 원본으로) / 새 원본 따르기(손질 지움) */
function MovedTab({ items, origOf, canWrite, adminKey, onDone }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const act = async (it, keep) => {
    setBusy(true); setErr('')
    try {
      const cur = fieldValues(origOf[it.target].p)[it.field]
      if (keep) await call('PUT', '/overrides', adminKey, { rebase: true, items: [{ league: it.league, season: it.season, kind: it.kind, target: it.target, field: it.field, value: it.value, base: cur === '' ? null : cur }] })
      else await call('DELETE', '/overrides', adminKey, { league: it.league, season: it.season, kind: it.kind, target: it.target, field: it.field })
      onDone()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="adm-panel">
      <h3>원본 바뀜 <small>데이터를 다시 수입하면서, 내가 고친 칸의 원본 값이 바뀐 곳</small></h3>
      <p className="adm-muted">내 값은 그대로 게임에 들어가고 있습니다. <b>내 값 유지</b>는 기준을 새 원본으로 바꿔 이 목록에서 빼고, <b>새 원본 따르기</b>는 내 손질을 지웁니다.</p>
      {err && <p className="adm-warn">{err}</p>}
      {!items.length && <div className="adm-empty">이 리그에는 원본이 바뀐 칸이 없습니다.</div>}
      {items.length > 0 && (
        <table className="adm-list">
          <thead><tr><th>선수</th><th>항목</th><th>원본 (그때 → 지금)</th><th>내 값</th><th /></tr></thead>
          <tbody>
            {items.map((it) => {
              const { p, t } = origOf[it.target]
              const cur = fieldValues(p)[it.field]
              return (
                <tr key={`${it.target}/${it.field}`}>
                  <td><Crest team={t} size={16} /> {p.name}</td>
                  <td>{labelOf(it.field, p.pos === 'GK')}</td>
                  <td>{String(it.base)} → <b>{cur === '' ? '없음' : cur}</b></td>
                  <td><b>{String(it.value)}</b></td>
                  <td className="adm-list-a">
                    <button className="adm-btn ghost" disabled={!canWrite || busy} onClick={() => act(it, true)}>내 값 유지</button>
                    <button className="adm-btn ghost" disabled={!canWrite || busy} onClick={() => act(it, false)}>새 원본 따르기</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** 원본에 없는 선수(이적·은퇴로 새 데이터에서 빠짐)나 목록에 없는 리그의 손질 */
function OrphansTab({ items, canWrite, adminKey, onDone }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const groups = Object.values(items.reduce((m, it) => { const k = `${it.league}/${it.season}/${it.target}`; (m[k] ??= { ...it, fields: [] }).fields.push(it); return m }, {}))
  const [armed, setArmed] = useState(null) // 한 번 누르면 확인 상태, 한 번 더 누르면 지움
  const drop = async (g) => {
    const k = `${g.league}/${g.season}/${g.target}`
    if (armed !== k) { setArmed(k); return }
    setArmed(null); setBusy(true); setErr('')
    try { await call('DELETE', '/overrides', adminKey, { league: g.league, season: g.season, kind: g.kind, target: g.target }); onDone() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="adm-panel">
      <h3>사라진 선수 <small>손질은 남아 있는데 지금 원본 데이터에 없는 선수</small></h3>
      <p className="adm-muted">게임에는 영향이 없습니다(덮을 선수가 없어 무시됨). 선수 id가 바뀐 경우라면 새 선수에 다시 고치고 여기서 지우세요.</p>
      {err && <p className="adm-warn">{err}</p>}
      {!groups.length && <div className="adm-empty">사라진 선수의 손질이 없습니다.</div>}
      {groups.length > 0 && (
        <table className="adm-list">
          <thead><tr><th>리그 / 시즌</th><th>선수 id</th><th>손질한 칸</th><th /></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={`${g.league}/${g.season}/${g.target}`}>
                <td>{g.league} / {g.season}</td>
                <td><code>{g.target}</code></td>
                <td>{g.fields.map((f) => `${labelOf(f.field)} ${String(f.value)}`).join(' · ')}</td>
                <td className="adm-list-a">
                  {armed === `${g.league}/${g.season}/${g.target}` && <button className="adm-btn ghost" onClick={() => setArmed(null)}>취소</button>}
                  <button className={`adm-btn ${armed === `${g.league}/${g.season}/${g.target}` ? 'danger' : 'ghost'}`} disabled={!canWrite || busy} onClick={() => drop(g)}>
                    {armed === `${g.league}/${g.season}/${g.target}` ? `${g.fields.length}칸 정말 지우기 (기록엔 남음)` : '손질 지우기'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function LogTab({ adminKey, canRead, origOf }) {
  const [log, setLog] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!canRead) return
    call('GET', '/overrides/log?limit=300', adminKey).then((r) => setLog(r.items)).catch((e) => setErr(e.message))
  }, [canRead, adminKey])
  const show = (v) => { if (v == null) return '—'; try { return String(JSON.parse(v)) } catch { return String(v) } }
  return (
    <div className="adm-panel">
      <h3>변경 기록 <small>최근 300건 · 누가(접속 IP 해시 앞 12자) · 언제 · 무엇을</small></h3>
      {!canRead && <div className="adm-empty">변경 기록은 관리자 키가 확인된 뒤에 볼 수 있습니다.</div>}
      {err && <p className="adm-warn">{err}</p>}
      {canRead && log && !log.length && <div className="adm-empty">아직 기록이 없습니다.</div>}
      {log?.length > 0 && (
        <table className="adm-list">
          <thead><tr><th>시각</th><th>누가</th><th>동작</th><th>선수</th><th>항목</th><th>이전 → 새 값</th></tr></thead>
          <tbody>
            {log.map((r) => {
              const o = origOf[r.target]
              return (
                <tr key={r.id}>
                  <td>{fmtTime(r.at)}</td>
                  <td><code>{r.who}</code></td>
                  <td>{r.action === 'set' ? '고침' : '원래 값으로'}</td>
                  <td>{o ? o.p.name : <code>{r.target}</code>}</td>
                  <td>{r.field ? labelOf(r.field, o?.p.pos === 'GK') : '전체'}</td>
                  <td>{show(r.old_value)} → <b>{r.action === 'reset' ? '원본' : show(r.new_value)}</b></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** 손질 전부를 파일로 받거나, 받아 둔 파일로 되살린다 */
function BackupTab({ items, canWrite, adminKey, onDone }) {
  const [msg, setMsg] = useState(null)
  const download = () => {
    const blob = new Blob([JSON.stringify({ kind: 'mini-fm-overrides', exportedAt: new Date().toISOString(), items }, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `mini-fm-overrides-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const [pending, setPending] = useState(null) // 고른 백업 파일 { name, list, exportedAt }
  const pick = async (file) => {
    setMsg(null); setPending(null)
    try {
      const j = JSON.parse(await file.text())
      const list = (j.items || []).map(({ league, season, kind, target, field, value, base }) => ({ league, season, kind, target, field, value, base }))
      if (j.kind !== 'mini-fm-overrides' || !list.length) throw new Error('Mini FM 손질 백업 파일이 아닙니다')
      setPending({ name: file.name, list, exportedAt: j.exportedAt })
    } catch (e) { setMsg({ ok: false, text: `파일을 읽지 못했습니다: ${e.message}` }) }
  }
  const restore = async () => {
    const list = pending.list
    setMsg(null)
    try {
      for (let i = 0; i < list.length; i += 400) await call('PUT', '/overrides', adminKey, { items: list.slice(i, i + 400) })
      setMsg({ ok: true, text: `${list.length}칸을 되살렸습니다.` })
      setPending(null)
      onDone()
    } catch (e) { setMsg({ ok: false, text: `되살리기 실패: ${e.message}` }) }
  }
  return (
    <div className="adm-panel">
      <h3>백업 <small>손질 전부를 파일로 받아 두고, 필요하면 되살립니다</small></h3>
      <div className="adm-backup">
        <div>
          <b>파일로 받기</b>
          <p className="adm-muted">지금 서버의 손질 {items.length}칸 (모든 리그). 키 없이도 받을 수 있습니다.</p>
          <button className="adm-btn" onClick={download} disabled={!items.length}>JSON 받기</button>
        </div>
        <div>
          <b>파일에서 되살리기</b>
          <p className="adm-muted">백업에 있는 칸만 덮어씁니다. 백업 뒤에 새로 고친 칸은 지우지 않습니다.</p>
          <input type="file" accept="application/json,.json" disabled={!canWrite} onChange={(e) => e.target.files[0] && pick(e.target.files[0])} aria-label="백업 파일 고르기" />
          {pending && (
            <div className="adm-confirm">
              <b>{pending.name}</b> · {pending.list.length}칸{pending.exportedAt ? ` · ${fmtTime(pending.exportedAt)} 백업` : ''}
              <p className="adm-muted">같은 칸은 백업 값으로 덮어쓰고, 백업에 없는 칸은 그대로 둡니다. 변경 기록에 남습니다.</p>
              <button className="adm-btn ghost" onClick={() => setPending(null)}>취소</button> <button className="adm-btn" onClick={restore}>{pending.list.length}칸 되살리기</button>
            </div>
          )}
          {!canWrite && <p className="adm-muted">관리자 키가 필요합니다.</p>}
        </div>
      </div>
      {msg && <p className={msg.ok ? 'adm-ok' : 'adm-warn'}>{msg.text}</p>}
    </div>
  )
}

/** 구단 이름·짧은 이름·색 (원본 데이터는 그대로, 손질 층 kind 'team') */
function TeamInfoEditor({ team, baseTeam, saved, lg, season, canWrite, adminKey, onDone, msg, setMsg }) {
  const orig = Object.fromEntries(TEAM_FIELDS.map(([f]) => [f, baseTeam[f] ?? '']))
  const now = Object.fromEntries(TEAM_FIELDS.map(([f]) => [f, team[f] ?? '']))
  const [draft, setDraft] = useState(now)
  const [busy, setBusy] = useState(false)
  const changes = TEAM_FIELDS.map(([f]) => f).filter((f) => !same(draft[f], now[f]))
  const bad = changes.filter((f) => (f === 'color' || f === 'alt' ? !isHexColor(draft[f]) : !String(draft[f]).trim() || String(draft[f]).length > 40))
  const save = async () => {
    setBusy(true); setMsg(null)
    try {
      const put = changes.filter((f) => !same(draft[f], orig[f])).map((f) => ({ league: lg.id, season: season.id, kind: 'team', target: team.id, field: f, value: draft[f], base: orig[f] }))
      const del = changes.filter((f) => same(draft[f], orig[f]) && f in saved)
      if (put.length) await call('PUT', '/overrides', adminKey, { items: put })
      for (const f of del) await call('DELETE', '/overrides', adminKey, { league: lg.id, season: season.id, kind: 'team', target: team.id, field: f })
      setMsg({ ok: true, text: '저장했습니다. 다음 새 게임부터 구단 이름·색이 바뀝니다.' })
      onDone()
    } catch (e) { setMsg({ ok: false, text: `저장 실패: ${e.message}` }) } finally { setBusy(false) }
  }
  return (
    <div className="adm-box2">
      <div className="adm-box2-h"><b>구단 정보</b><span className="adm-muted">엠블럼은 원본 그대로 · 대표 색은 게임 화면 테마와 표의 색에 쓰입니다</span></div>
      <div className="adm-teamform">
        {TEAM_FIELDS.map(([f, l, k]) => {
          const changed = !same(draft[f], orig[f])
          return (
            <label key={f} className={`adm-tf ${changed ? 'changed' : ''} ${bad.includes(f) ? 'bad' : ''}`}>
              <span>{l}</span>
              <span className="adm-tf-in">
                {k === 'color' && <input type="color" value={isHexColor(draft[f]) ? draft[f] : '#000000'} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value.toUpperCase() }))} aria-label={`${l} 고르기`} />}
                <input value={draft[f]} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))} aria-label={l} />
              </span>
              <small>원본 {k === 'color' ? <i className="adm-swatch" style={{ background: orig[f] }} /> : null}{orig[f]}{changed && <button type="button" onClick={() => setDraft((d) => ({ ...d, [f]: orig[f] }))}>↺ 원래 값</button>}</small>
            </label>
          )
        })}
        <div className="adm-teamprev" style={{ background: isHexColor(draft.color) ? draft.color : '#333', color: isHexColor(draft.alt) ? draft.alt : '#fff' }}>
          <Crest team={team} size={26} /> <b>{draft.name}</b> <small>{draft.short}</small>
        </div>
      </div>
      <div className="adm-ed-btns" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className={msg ? (msg.ok ? 'adm-ok' : 'adm-warn') : 'adm-muted'}>{msg?.text || (bad.length ? '색은 #RRGGBB, 이름은 1~40자' : changes.length ? `저장 안 한 변경 ${changes.length}칸` : '미리보기: 오른쪽 띠')}</span>
        <span>
          <button className="adm-btn ghost" disabled={!changes.length} onClick={() => setDraft(now)}>입력 취소</button>{' '}
          <button className="adm-btn" disabled={!canWrite || !changes.length || bad.length > 0 || busy} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
        </span>
      </div>
    </div>
  )
}

/** 여러 선수 한꺼번에: 지금 표에 보이는 선수들의 한 항목을 =, +, − 로 */
function BulkEditor({ rows, cols, gk, lg, season, canWrite, adminKey, onDone }) {
  const [field, setField] = useState(cols[0]?.[0] || 'pace')
  const [op, setOp] = useState('add')
  const [amount, setAmount] = useState('')
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const n = Number(amount)
  const valid = amount !== '' && Number.isInteger(n) && (op === 'set' ? n >= 1 && n <= 99 : n >= 1 && n <= 50)
  const plan = valid ? rows.map((r) => {
    const cur = r.v[field]
    if (op !== 'set' && (cur === '' || cur == null)) return null // '자동' 칸은 더하고 뺄 기준이 없다
    const next = Math.max(1, Math.min(99, op === 'set' ? n : Number(cur) + (op === 'add' ? n : -n)))
    return same(next, cur) ? null : { r, cur, next }
  }).filter(Boolean) : []
  const skipped = valid && op !== 'set' ? rows.filter((r) => r.v[field] === '' || r.v[field] == null).length : 0
  const apply = async () => {
    if (!armed) { setArmed(true); return }
    setArmed(false); setBusy(true); setMsg(null)
    try {
      const put = plan.filter((x) => !same(x.next, x.r.o[field])).map((x) => ({ league: lg.id, season: season.id, kind: 'player', target: x.r.p.id, field, value: x.next, base: x.r.o[field] === '' ? null : x.r.o[field] }))
      const back = plan.filter((x) => same(x.next, x.r.o[field]) && field in x.r.ov)
      for (let i = 0; i < put.length; i += 400) await call('PUT', '/overrides', adminKey, { items: put.slice(i, i + 400) })
      for (const x of back) await call('DELETE', '/overrides', adminKey, { league: lg.id, season: season.id, kind: 'player', target: x.r.p.id, field })
      setMsg({ ok: true, text: `${plan.length}명을 고쳤습니다. 다음 새 게임부터 반영됩니다.` })
      setAmount('')
      onDone()
    } catch (e) { setMsg({ ok: false, text: `실패: ${e.message}` }) } finally { setBusy(false) }
  }
  const label = labelOf(field, gk)
  return (
    <div className="adm-box2">
      <div className="adm-box2-h"><b>여러 선수 한꺼번에</b><span className="adm-muted">지금 표에 보이는 선수 {rows.length}명이 대상 (위의 필드/GK·포지션 거르기로 좁힐 수 있음)</span></div>
      <div className="adm-bulk">
        <select value={field} onChange={(e) => { setField(e.target.value); setArmed(false) }} aria-label="고칠 항목">
          {cols.map(([f]) => <option key={f} value={f}>{labelOf(f, gk)}</option>)}
        </select>
        <div className="adm-seg">{[['set', '= 값으로'], ['add', '+ 올리기'], ['sub', '− 내리기']].map(([k, l]) => <button key={k} className={op === k ? 'on' : ''} onClick={() => { setOp(k); setArmed(false) }}>{l}</button>)}</div>
        <input value={amount} onChange={(e) => { setAmount(e.target.value); setArmed(false) }} inputMode="numeric" placeholder={op === 'set' ? '1~99' : '1~50'} aria-label="값" style={{ width: 80 }} />
        <button className={`adm-btn ${armed ? 'danger' : ''}`} disabled={!canWrite || !plan.length || busy} onClick={apply}>
          {busy ? '적용 중…' : armed ? `${plan.length}명 정말 적용` : `${plan.length}명에게 적용`}
        </button>
        {armed && <button className="adm-btn ghost" onClick={() => setArmed(false)}>취소</button>}
      </div>
      <div className="adm-bulk-prev">
        {!valid && <span className="adm-muted">{op === 'set' ? '1~99 사이 값을 넣으면' : '1~50 사이 값을 넣으면'} 바뀔 선수를 미리 보여 줍니다. 결과는 1~99로 자릅니다.</span>}
        {valid && !plan.length && <span className="adm-muted">바뀌는 선수가 없습니다.</span>}
        {plan.slice(0, 40).map((x) => (
          <span key={x.r.p.id} className="adm-chip2">{x.r.p.name} <b>{x.cur === '' ? '자동' : `${x.cur}(${to20(Number(x.cur))})`} → {x.next}({to20(x.next)})</b></span>
        ))}
        {plan.length > 40 && <span className="adm-muted">외 {plan.length - 40}명</span>}
        {skipped > 0 && <span className="adm-muted">'자동'인 {skipped}명은 올리기·내리기에서 빠집니다 ({label})</span>}
        {!canWrite && <span className="adm-muted">적용하려면 관리자 키가 필요합니다.</span>}
      </div>
      {msg && <p className={msg.ok ? 'adm-ok' : 'adm-warn'}>{msg.text}</p>}
    </div>
  )
}

/** Cloudflare 운영 안내: 지금 상태 + 혼자서 대시보드를 보는 법 */
function OpsTab({ serverState, keyState }) {
  const [h, setH] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    fetch(`${OVERRIDE_API}/health`, { cache: 'no-store', signal: AbortSignal.timeout(6000) }).then((r) => r.json()).then(setH).catch((e) => setErr(e.message))
  }, [])
  const yes = (v, ok, no) => <span className={v ? 'adm-ok' : 'adm-warn'}>{v ? ok : no}</span>
  const D = 'https://dash.cloudflare.com/?to=/:account'
  return (
    <div className="adm-panel adm-ops">
      <h3>Cloudflare 운영 안내 <small>이 화면과 게임 뒤에서 도는 서버를 혼자서 보고 고치는 법</small></h3>

      <div className="adm-ops-grid">
        <div className="adm-box2">
          <div className="adm-box2-h"><b>지금 상태</b><span className="adm-muted">{OVERRIDE_API}/health</span></div>
          {err && <p className="adm-warn">서버에 닿지 않습니다: {err}</p>}
          {!h && !err && <p className="adm-muted">확인 중…</p>}
          {h && (
            <ul className="adm-status-list">
              <li>서버(worker) 응답 {yes(h.ok, '정상', '이상')}</li>
              <li>AI 면담 키(GEMINI_API_KEY) {yes(h.key, '설정됨', '없음 — 면담이 규칙 기반으로만 동작')}</li>
              <li>데이터베이스(D1) 연결 {yes(h.transfer, '연결됨', '없음')}</li>
              <li>관리자 키(ADMIN_KEY) {yes(h.admin, '설정됨', '없음 — 아래 "관리자 키 만들기·바꾸기"')}</li>
              <li>이 브라우저의 관리자 키 {yes(keyState === 'ok', '확인됨', '없음 또는 틀림')}</li>
              <li>손질 데이터 읽기 {yes(serverState === 'ok', '정상', '안 됨')}</li>
              {h.colo && <li className="adm-muted">이번 요청을 처리한 서버 위치: {h.colo}</li>}
            </ul>
          )}
        </div>
        <div className="adm-box2">
          <div className="adm-box2-h"><b>구성</b></div>
          <ul className="adm-status-list">
            <li><b>게임 화면</b> — GitHub Pages. main에 올리면 GitHub Actions가 검사 후 자동 배포</li>
            <li><b>서버</b> — Cloudflare Worker <code>mini-fm-talk</code>: AI 면담 · 기록 옮기기 · 이 관리 화면의 저장</li>
            <li><b>데이터베이스</b> — Cloudflare D1 <code>mini-fm-db</code>: <code>overrides</code>(손질) · <code>overrides_log</code>(변경 기록) · <code>admin_guard</code>(키 잠금) · <code>transfers</code>(기록 옮기기)</li>
            <li><b>원본 데이터</b> — 저장소 <code>frontend/public/data</code>. 수입 작업이 갱신, 손질은 그 위에 덮임</li>
          </ul>
        </div>
      </div>

      <Guide title="1. 대시보드 들어가기">
        <li><a href="https://dash.cloudflare.com" target="_blank" rel="noreferrer">dash.cloudflare.com</a>에 Cloudflare 계정으로 로그인합니다. 결제 정보 없이 무료 요금제로 쓰고 있습니다.</li>
        <li>왼쪽 메뉴 이름은 Cloudflare가 가끔 바꿉니다. 못 찾겠으면 위쪽 검색창에 <code>mini-fm-talk</code> 또는 <code>mini-fm-db</code>를 치면 됩니다.</li>
      </Guide>
      <Guide title="2. 서버(worker) 보기" link={[`${D}/workers/services/view/mini-fm-talk/production`, 'mini-fm-talk 열기']}>
        <li><b>Workers &amp; Pages → mini-fm-talk</b></li>
        <li><b>Metrics(지표)</b>: 하루 요청 수·오류 수. 무료는 하루 요청 10만 건까지(넘으면 그날은 오류, 다음 날 자동 복구).</li>
        <li><b>Logs(로그)</b>: 실시간·최근 3일 로그. 저장이 안 될 때 오류 원인을 여기서 봅니다.</li>
        <li><b>Settings → Variables and Secrets</b>: <code>ADMIN_KEY</code>·<code>GEMINI_API_KEY</code>가 있는지. 값은 가려져 다시 볼 수 없고, 바꾸기만 됩니다.</li>
        <li><b>Deployments(배포)</b>: 배포 기록. 새 배포 뒤 문제가 생기면 예전 버전 옆 <b>Rollback</b>으로 되돌립니다.</li>
      </Guide>
      <Guide title="3. 데이터베이스(D1) 보기" link={[`${D}/workers/d1`, 'D1 열기']}>
        <li><b>Storage &amp; Databases → D1 → mini-fm-db</b> → <b>Tables</b>에서 표 내용을 그대로 볼 수 있습니다.</li>
        <li><b>Console</b>에서 직접 조회할 때 (읽기만 하는 문장부터 쓰세요):</li>
        <pre>{`SELECT * FROM overrides ORDER BY updated_at DESC LIMIT 50;     -- 최근 손질
SELECT * FROM overrides_log ORDER BY id DESC LIMIT 50;           -- 변경 기록
SELECT kind, COUNT(*) FROM overrides GROUP BY kind;              -- 종류별 개수`}</pre>
        <li><b>Time Travel</b>: 최근 7일 안의 시점으로 데이터베이스 전체를 되돌릴 수 있습니다(무료). 실수로 많이 지웠을 때.</li>
        <li>무료 한도: 저장 5GB, 하루 읽기 500만 줄·쓰기 10만 줄. 지금 규모에선 한참 남습니다.</li>
      </Guide>
      <Guide title="4. 자주 하는 일">
        <li><b>관리자 키 만들기·바꾸기</b> (잊어버렸을 때도 이걸로 새 키): 저장소 폴더(예: <code>C:\aws-docker</code>)의 PowerShell에서
          <pre>powershell -ExecutionPolicy Bypass -File worker\set-admin-key.ps1</pre>
          새 키가 클립보드에 복사됩니다 → 비밀번호 관리자에 저장 → 이 화면 오른쪽 위 키 칸에 붙여넣기. 예전 키는 바로 못 씁니다.
          (대시보드에서 하려면: mini-fm-talk → Settings → Variables and Secrets → ADMIN_KEY 편집, 20자 이상)
        </li>
        <li><b>키를 여러 번 틀려 잠겼을 때</b>: 15분(반복되면 더 길게) 기다리거나, D1 Console에서 <code>DELETE FROM admin_guard;</code></li>
        <li><b>손질 백업</b>: 이 화면 [백업] 탭 → JSON 받기. 데이터베이스 전체는 <code>npx wrangler d1 export mini-fm-db --remote --output backup.sql</code></li>
        <li><b>서버 코드를 고친 뒤 배포</b>: <code>cd worker</code> → <code>npx wrangler deploy</code> (처음이면 <code>npx wrangler login</code>으로 브라우저 로그인)</li>
        <li><b>표 구조가 바뀌었을 때</b>: <code>npx wrangler d1 execute mini-fm-db --remote --file=schema.sql</code> (여러 번 실행해도 안전)</li>
        <li><b>게임 화면 배포 확인</b>: <a href="https://github.com/meongkune/mini-fm/actions" target="_blank" rel="noreferrer">GitHub → Actions</a>의 "Deploy to GitHub Pages"가 초록이면 반영 완료</li>
      </Guide>
      <Guide title="5. 문제가 생겼을 때">
        <li><b>위 "지금 상태"가 서버에 닿지 않음</b> → 대시보드 Metrics에 오류가 있는지, 하루 한도를 넘었는지 확인. 게임은 원본 데이터로 계속 돌아갑니다.</li>
        <li><b>저장 실패 "관리자 키가 맞지 않습니다"</b> → 키 다시 붙여넣기, 그래도 안 되면 키 바꾸기 스크립트.</li>
        <li><b>저장 실패 "서버 오류"</b> → 대시보드 Logs에서 같은 시각의 오류 확인.</li>
        <li><b>새 배포 뒤 이상함</b> → Deployments에서 Rollback.</li>
        <li><b>손질이 게임에 안 보임</b> → 새 게임을 시작해야 반영됩니다(진행 중인 게임은 시작할 때 값 고정).</li>
      </Guide>
      <Guide title="6. 나중에 도메인을 살 때">
        <li>Cloudflare에서 도메인을 사거나 연결하면, 게임은 그 도메인으로, 서버는 <code>api.도메인</code>으로 붙일 수 있습니다.</li>
        <li>코드에서 바꿀 곳은 두 군데: <code>worker/src/index.js</code>의 허용 주소(ALLOWED)와 게임이 부르는 서버 주소(<code>game/aiTalk.js</code>의 TALK_API). 손질 데이터는 그대로 따라갑니다.</li>
      </Guide>
      <p className="adm-muted">같은 내용이 저장소 <code>docs/CLOUDFLARE_GUIDE.md</code>에도 있습니다.</p>
    </div>
  )
}

function Guide({ title, link, children }) {
  return (
    <details className="adm-guide" open>
      <summary><b>{title}</b>{link && <a href={link[0]} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{link[1]} ↗</a>}</summary>
      <ul>{children}</ul>
    </details>
  )
}
