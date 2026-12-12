// 관리자: 선수 데이터 손질 (원본은 그대로, 바꾼 칸만 Cloudflare에 저장 → 새 게임부터 반영)
// 리그 → 팀 → 선수 목록 → 선수 한 명. 원본과 다른 칸은 표시하고, 칸별·선수별로 원래 값으로 되돌린다.
// 키: 읽기는 누구나, 쓰기는 worker 비밀값 ADMIN_KEY와 맞을 때만. 이 브라우저(localStorage)에만 둔다.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadIndex, loadSeasonBase } from '../api.js'
import { Crest } from '../components/Badges.jsx'
import { ROLE_LABEL, ROLE_POS } from '../engine/formation.js'
import {
  applyOverrides, BASE_FIELDS, DETAIL, DETAIL_GK, fetchOverrides, fieldValues, GK_LABELS, indexOverrides, isIntField,
  OVERRIDE_API, PROFILE_FIELDS, RAD_LABELS,
} from '../game/overrides.js'
import { playerOvr } from '../store.jsx'

const KEY = 'mini-fm-admin-key'
const POS_KO = { GK: '골키퍼', DF: '수비수', MF: '미드필더', FW: '공격수' }
const ls = {
  get: (k) => { try { return localStorage.getItem(k) || '' } catch { return '' } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { /* 무시 */ } },
}
const same = (a, b) => String(a ?? '') === String(b ?? '')

async function call(method, path, key, body) {
  const res = await fetch(`${OVERRIDE_API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.message || j.error || `서버 오류 (${res.status})`)
  return j
}

export default function AdminData() {
  const [sp, setSp] = useSearchParams()
  const [index, setIndex] = useState(null)
  const [base, setBase] = useState(null) // 원본 시즌 데이터 (손질 전)
  const [server, setServer] = useState({ state: 'loading', items: [], error: null })
  const [key, setKey] = useState(() => ls.get(KEY))
  const [keyState, setKeyState] = useState(key ? 'checking' : 'none') // none·checking·ok·bad·offline
  const [keyMsg, setKeyMsg] = useState('')
  const [keyInput, setKeyInput] = useState('')
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState(null) // 저장 결과 (편집 칸이 새로 그려져도 남도록 여기서 들고 있음)

  const league = sp.get('league')
  const teamId = sp.get('team')
  const playerId = sp.get('player')
  const go = (patch) => setSp(Object.fromEntries(Object.entries({ league, team: teamId, player: playerId, ...patch }).filter(([, v]) => v)))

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
    .catch((e) => setServer({ state: 'offline', items: [], error: e.message }))
  useEffect(() => { refresh() }, [])

  const checkKey = async (k) => {
    if (!k) { setKeyState('none'); return }
    setKeyState('checking')
    try {
      await call('GET', '/overrides/check', k)
      setKeyState('ok'); setKeyMsg('')
    } catch (e) {
      setKeyState(/fetch|network|timeout|abort/i.test(e.message) ? 'offline' : 'bad'); setKeyMsg(e.message)
    }
  }
  useEffect(() => { if (key) checkKey(key) }, [])

  const byPlayer = useMemo(() => (lsKey ? indexOverrides(server.items)[lsKey] || {} : {}), [server.items, lsKey])
  const itemsOf = (pid) => server.items.filter((it) => it.kind === 'player' && `${it.league}/${it.season}` === lsKey && it.target === pid)
  const edited = useMemo(() => (base ? applyOverrides(base.teams, byPlayer) : null), [base, byPlayer])
  const team = edited?.find((t) => t.id === teamId)
  const baseTeam = base?.teams.find((t) => t.id === teamId)
  const player = team?.players.find((p) => p.id === playerId)
  const basePlayer = baseTeam?.players.find((p) => p.id === playerId)
  const totalHere = Object.keys(byPlayer).length

  return (
    <div className="admin-data">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0 }}>선수 데이터 관리</h2>
          <Link className="small muted" to="/admin/legacy">예전 관리 화면(저장소 직접 커밋) →</Link>
        </div>
        <p className="small muted" style={{ margin: '6px 0 10px' }}>
          수입한 원본 데이터는 그대로 두고 <b>바꾼 칸만</b> 서버(Cloudflare)에 저장합니다. 저장하면 <b>그다음 새 게임부터</b> 반영되고, 진행 중인 게임은 시작할 때의 값을 그대로 씁니다.
          데이터를 다시 수입해도 손질한 값은 남습니다.
        </p>
        <div className="ad-status">
          <StatusBox
            label="서버"
            tone={server.state === 'ok' ? 'ok' : server.state === 'loading' ? '' : 'bad'}
            value={server.state === 'ok' ? `연결됨 · 손질 ${server.items.length}칸` : server.state === 'loading' ? '확인 중…' : '연결 안 됨'}
            note={server.state === 'offline' ? `${server.error} — 게임은 원본 데이터로 정상 동작합니다. 손질 보기·저장만 안 됩니다.` : OVERRIDE_API}
            action={server.state === 'offline' && <button className="btn small ghost" onClick={refresh}>다시 연결</button>}
          />
          <StatusBox
            label="관리자 키"
            tone={keyState === 'ok' ? 'ok' : keyState === 'bad' ? 'bad' : ''}
            value={{ none: '입력 안 함 — 읽기 전용', checking: '확인 중…', ok: '확인됨 — 저장할 수 있음', bad: '틀림 — 저장할 수 없음', offline: '서버에 닿지 않아 확인 못 함' }[keyState]}
            note={keyState === 'ok' ? '이 브라우저에만 저장되어 있습니다.' : keyMsg || '키는 Cloudflare 비밀값 ADMIN_KEY와 같아야 합니다. 이 브라우저에만 저장됩니다.'}
            action={keyState === 'ok' || keyState === 'bad'
              ? <button className="btn small ghost" onClick={() => { ls.set(KEY, ''); setKey(''); setKeyState('none'); setKeyMsg('') }}>키 지우기</button>
              : (
                <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); const k = keyInput.trim(); ls.set(KEY, k); setKey(k); setKeyInput(''); checkKey(k) }}>
                  <input type="password" placeholder="관리자 키" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} aria-label="관리자 키" />
                  <button className="btn small ghost" disabled={!keyInput.trim()}>확인</button>
                </form>
              )}
          />
        </div>
      </div>

      <div className="tabs-line ad-leagues">
        {index?.leagues.map((l) => (
          <button key={l.id} className={`btn small ${l.id === lg?.id ? '' : 'ghost'}`} onClick={() => go({ league: l.id, team: null, player: null })}>
            {l.name}
          </button>
        ))}
        {lsKey && <span className="small muted">{season.id} · 이 리그 손질 선수 {totalHere}명</span>}
      </div>

      {!edited && <div className="card muted">원본 데이터를 불러오는 중…</div>}
      {edited && (
        <div className="ad-cols">
          <div className="card ad-list">
            <div className="small muted">팀 ({edited.length})</div>
            {edited.map((t) => {
              const n = t.players.filter((p) => byPlayer[p.id]).length
              return (
                <button key={t.id} className={`ad-item ${t.id === teamId ? 'on' : ''}`} onClick={() => go({ team: t.id, player: null })}>
                  <Crest team={t} size={20} /> <span className="grow">{t.name}</span>
                  {n > 0 && <span className="ad-dot" title={`손질한 선수 ${n}명`}>{n}</span>}
                </button>
              )
            })}
          </div>

          <div className="card ad-list">
            {!team && <div className="muted small">왼쪽에서 팀을 고르세요.</div>}
            {team && (
              <>
                <div className="small muted">{team.name} 선수 ({team.players.length})</div>
                <input placeholder="이름 찾기" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', margin: '4px 0' }} />
                {team.players.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).map((p) => (
                  <button key={p.id} className={`ad-item ${p.id === playerId ? 'on' : ''}`} onClick={() => go({ player: p.id })}>
                    <span className="ad-pos">{p.pos}</span>
                    <span className="grow">{p.name}</span>
                    <span className="small muted">{p.age}세 · {playerOvr(p)}</span>
                    {byPlayer[p.id] && <span className="ad-dot" title={`손질 ${Object.keys(byPlayer[p.id]).length}칸`}>{Object.keys(byPlayer[p.id]).length}</span>}
                  </button>
                ))}
              </>
            )}
          </div>

          <div className="card ad-editor">
            {!player && <div className="muted small">가운데에서 선수를 고르면 프로필과 능력치를 모두 보고 고칠 수 있습니다.</div>}
            {player && basePlayer && (
              <PlayerEditor
                key={`${lsKey}/${player.id}/${server.items.length}/${itemsOf(player.id).map((i) => i.updated_at).join()}`}
                lg={lg} season={season} team={team} player={player} basePlayer={basePlayer}
                saved={byPlayer[player.id] || {}} savedItems={itemsOf(player.id)}
                canWrite={keyState === 'ok' && server.state === 'ok'} adminKey={key} onSaved={refresh} msg={msg?.pid === player.id ? msg : null} setMsg={(m) => setMsg(m && { ...m, pid: player.id })}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function StatusBox({ label, value, note, tone, action }) {
  return (
    <div className={`ad-box ${tone}`}>
      <div className="small muted">{label}</div>
      <div className="ad-box-v">{value}</div>
      {note && <div className="small muted ad-note">{note}</div>}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  )
}

function PlayerEditor({ lg, season, team, player, basePlayer, saved, savedItems, canWrite, adminKey, onSaved, msg, setMsg }) {
  const orig = useMemo(() => fieldValues(basePlayer), [basePlayer])
  const now = useMemo(() => fieldValues(player), [player])
  const [draft, setDraft] = useState(now)
  const [busy, setBusy] = useState(false)
  const gk = 'gk.0' in orig

  const norm = (f, v) => (v === '' || v == null ? '' : isIntField(f) ? Number(v) : String(v))
  const fields = Object.keys(draft)
  // 저장할 것: 원본과 다르면 손질 저장, 원본과 같은데 서버에 손질이 있으면 지움
  const changes = fields.filter((f) => !same(norm(f, draft[f]), norm(f, now[f])))
  const diffFromOrig = (f) => !same(norm(f, draft[f]), norm(f, orig[f]))
  const baseMoved = savedItems.filter((it) => it.base != null && !same(it.base, orig[it.field])) // 재수입으로 원본이 바뀐 칸

  const set = (f, v) => setDraft((d) => ({ ...d, [f]: v }))
  const bad = changes.filter((f) => {
    const v = draft[f]
    if (v === '') return f !== 'pace' && !(f in saved) && orig[f] !== '' // 빈칸은 속도('자동')나 원래 빈 항목만
    if (isIntField(f)) {
      const n = Number(v)
      if (!Number.isFinite(n)) return true
      if (/^(rad|gk|det)\.|^(att|def|sta|pace)$/.test(f)) return n < 1 || n > 99
      if (f === 'age') return n < 15 || n > 45
      if (f === 'number') return n < 1 || n > 99
    }
    return false
  })

  async function save() {
    setBusy(true); setMsg(null)
    try {
      const put = changes.filter((f) => diffFromOrig(f) && draft[f] !== '')
        .map((f) => ({ league: lg.id, season: season.id, kind: 'player', target: player.id, field: f, value: norm(f, draft[f]), base: orig[f] === '' ? null : orig[f] }))
      const del = changes.filter((f) => !diffFromOrig(f) || draft[f] === '').filter((f) => f in saved)
      if (put.length) await call('PUT', '/overrides', adminKey, { items: put })
      for (const f of del) await call('DELETE', '/overrides', adminKey, { league: lg.id, season: season.id, kind: 'player', target: player.id, field: f })
      setMsg({ ok: true, text: `저장했습니다 (${put.length}칸 바꿈${del.length ? ` · ${del.length}칸 원래 값으로` : ''}). 다음 새 게임부터 반영됩니다.` })
      onSaved()
    } catch (e) {
      setMsg({ ok: false, text: `저장 실패: ${e.message}` })
    } finally { setBusy(false) }
  }

  // 컴포넌트가 아니라 함수로 그린다 (입력 중 다시 그려도 칸이 새로 생기지 않아 커서가 유지됨)
  const row = ({ f, label, kind }) => {
    const changed = diffFromOrig(f)
    const pending = !same(norm(f, draft[f]), norm(f, now[f]))
    const moved = baseMoved.find((it) => it.field === f)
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
      <div key={f} className={`ad-row ${changed ? 'changed' : ''} ${pending ? 'pending' : ''} ${bad.includes(f) ? 'bad' : ''}`}>
        <span className="ad-label">{label}</span>
        <span className="ad-input">{input}</span>
        <span className="ad-orig small muted" title="수입한 원본 값">원본 {orig[f] === '' ? (f === 'pace' ? '없음(자동)' : '없음') : orig[f]}</span>
        <span className="ad-act">
          {changed && <button className="btn small ghost" onClick={() => set(f, orig[f])} title="원본 값으로 (저장해야 반영)">원래 값으로</button>}
          {moved && <span className="small warn-text" title="데이터를 다시 수입하면서 원본이 바뀌었습니다">원본 바뀜 {String(moved.base)}→{orig[f]}</span>}
        </span>
      </div>
    )
  }

  const editedCount = fields.filter(diffFromOrig).length
  return (
    <div>
      <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Crest team={team} size={28} />
        <div className="grow">
          <div style={{ fontWeight: 700, fontSize: 18 }}>{player.name}</div>
          <div className="small muted">{team.name} · {player.pos} · {player.age}세 · 종합 {playerOvr(player)} · id {player.id}</div>
        </div>
        <span className={`ad-badge ${editedCount ? 'on' : ''}`}>{editedCount ? `원본과 다른 칸 ${editedCount}` : '원본 그대로'}</span>
      </div>

      <Section title="프로필">{PROFILE_FIELDS.map(([f, l, k]) => row({ f, label: l, kind: k }))}</Section>
      <Section title="기본 능력치" note="속도는 원본 데이터에 없어 비워 두면 '자동'(엔진이 다른 능력치로 정함). 값을 넣으면 저장만 되고, 엔진이 읽는 것은 엔진 작업에서 맞춥니다.">
        {BASE_FIELDS.map(([f, l]) => row({ f, label: l }))}
      </Section>
      <Section title={gk ? '골키퍼 능력치' : '레이더 능력치'} note="화면에 보이는 최종값(30~99)으로 고칩니다.">
        {(gk ? GK_LABELS : RAD_LABELS).map((l, i) => row({ f: `${gk ? 'gk' : 'rad'}.${i}`, label: l }))}
      </Section>
      <Section title="세부 능력치" note="실제 경기 기록으로 계산한 값. 고친 칸은 '추정'이 아닌 확정값이 됩니다.">
        {(gk ? DETAIL_GK : DETAIL).map((l, i) => row({ f: `det.${i}`, label: l }))}
      </Section>

      <div className="ad-footer">
        <div className="small">
          {changes.length ? <b>저장 안 한 변경 {changes.length}칸</b> : <span className="muted">저장 안 한 변경 없음</span>}
          {bad.length > 0 && <span className="warn-text"> · 범위를 벗어난 칸 {bad.length}개 (능력치 1~99, 나이 15~45)</span>}
          {!canWrite && <span className="muted"> · 저장하려면 서버 연결과 관리자 키 확인이 필요합니다</span>}
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn small ghost" disabled={!editedCount} onClick={() => setDraft(orig)} title="이 선수의 모든 칸을 원본 값으로 (저장해야 반영)">선수 전체 원래 값으로</button>
          <button className="btn small ghost" disabled={!changes.length} onClick={() => setDraft(now)}>되돌리기</button>
          <button className="btn small" disabled={!canWrite || !changes.length || bad.length > 0 || busy} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
        </div>
        {msg && <div className={`small ${msg.ok ? '' : 'warn-text'}`} style={{ width: '100%' }}>{msg.text}</div>}
      </div>
    </div>
  )
}

function Section({ title, note, children }) {
  return (
    <div className="ad-section">
      <div className="ad-sec-title">{title}</div>
      {note && <div className="small muted" style={{ marginBottom: 4 }}>{note}</div>}
      {children}
    </div>
  )
}
