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
  OVERRIDE_API, PROFILE_FIELDS, RAD_LABELS,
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
  const edited = useMemo(() => (base ? applyOverrides(base.teams, byPlayer) : null), [base, byPlayer])
  const leagueItems = useMemo(() => server.items.filter((it) => `${it.league}/${it.season}` === lsKey), [server.items, lsKey])
  const canWrite = keyState === 'ok' && server.state === 'ok'

  // 원본 바뀜 · 사라진 선수 (이 리그)
  const origOf = useMemo(() => {
    const m = {}
    for (const t of base?.teams || []) for (const p of t.players) m[p.id] = { p, t }
    return m
  }, [base])
  const moved = useMemo(() => leagueItems.filter((it) => {
    const o = origOf[it.target]
    if (!o || it.base == null) return false
    return !same(it.base, fieldValues(o.p)[it.field])
  }), [leagueItems, origOf])
  const allKnown = useMemo(() => new Set((index?.leagues || []).flatMap((l) => l.seasons.map((s) => `${l.id}/${s.id}`))), [index])
  const orphans = useMemo(() => server.items.filter((it) => (`${it.league}/${it.season}` === lsKey ? base && !origOf[it.target] : !allKnown.has(`${it.league}/${it.season}`))), [server.items, origOf, lsKey, allKnown, base])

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
          <b>서버(Cloudflare worker)에 닿지 않습니다.</b> {server.error}. 게임은 원본 데이터로 정상 동작하고, 여기서는 손질 보기·저장만 안 됩니다.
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
            {[['team', '팀 비교'], ['moved', `원본 바뀜${moved.length ? ` ${moved.length}` : ''}`], ['orphans', `사라진 선수${orphans.length ? ` ${orphans.length}` : ''}`], ['log', '변경 기록'], ['backup', '백업']].map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => go({ tab: k, player: k === 'team' ? playerId : null })}>{l}</button>
            ))}
            <span className="adm-tabs-note">이 리그 손질 {Object.keys(byPlayer).length}명 · {leagueItems.length}칸 — 저장하면 <b>다음 새 게임부터</b> 반영, 진행 중인 게임은 그대로</span>
          </div>

          {!edited && <div className="adm-empty">원본 데이터를 불러오는 중…</div>}
          {edited && tab === 'team' && (
            teamId
              ? <TeamTable team={edited.find((t) => t.id === teamId)} baseTeam={base.teams.find((t) => t.id === teamId)} byPlayer={byPlayer} selected={playerId} onPick={(id) => go({ player: id })} />
              : <div className="adm-empty">왼쪽에서 팀을 고르면 그 팀 선수들의 능력치를 한 표로 비교합니다.</div>
          )}
          {edited && tab === 'moved' && <MovedTab items={moved} origOf={origOf} canWrite={canWrite} adminKey={key} onDone={refresh} />}
          {edited && tab === 'orphans' && <OrphansTab items={orphans} canWrite={canWrite} adminKey={key} onDone={refresh} />}
          {tab === 'log' && <LogTab adminKey={key} canRead={keyState === 'ok'} origOf={origOf} />}
          {tab === 'backup' && <BackupTab items={server.items} canWrite={canWrite} adminKey={key} onDone={refresh} />}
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

function TeamTable({ team, baseTeam, byPlayer, selected, onPick }) {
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
        <div><h2>{team.name}</h2><small>선수 {team.players.length}명 · 손질한 선수 {team.players.filter((p) => byPlayer[p.id]).length}명 · 행을 누르면 오른쪽에서 고칩니다 · 열 이름을 누르면 정렬</small></div>
      </div>
      <div className="adm-toolbar">
        <div className="adm-seg">{[['field', '필드 선수'], ['GK', '골키퍼']].map(([k, l]) => <button key={k} className={who === k ? 'on' : ''} onClick={() => setWho(k)}>{l}</button>)}</div>
        {who === 'field' && <div className="adm-seg">{[['all', '전체'], ['DF', 'DF'], ['MF', 'MF'], ['FW', 'FW']].map(([k, l]) => <button key={k} className={pos === k ? 'on' : ''} onClick={() => setPos(k)}>{l}</button>)}</div>}
        <div className="adm-seg" title="표에 보일 척도">{[['both', '99 + 1~20'], ['99', '99 척도'], ['20', '게임 표시 1~20']].map(([k, l]) => <button key={k} className={scale === k ? 'on' : ''} onClick={() => setScale(k)}>{l}</button>)}</div>
        <div className="adm-seg" title="보일 능력치 묶음">{Object.entries(GROUP_NAME).map(([g, l]) => <button key={g} className={groups[g] ? 'on' : ''} onClick={() => setGroups((s) => ({ ...s, [g]: !s[g] }))}>{l}</button>)}</div>
      </div>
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
