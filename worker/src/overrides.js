// 관리자 손질 층: 원본 데이터(저장소 JSON)는 그대로 두고, 관리자가 바꾼 칸만 D1 overrides 표에 한 줄씩 둔다.
// 게임은 원본을 읽은 직후 이 값을 위에 덮는다(새 게임부터). 재수입해도 손질은 남고, base(고칠 당시 원본)로 원본이 바뀌었는지 알 수 있다.
// - 읽기(누구나):  GET /overrides                → { items: [...], at }
// - 관리자:        GET /overrides/check           → 키가 맞는지
//                  PUT /overrides  { items: [{ league, season, kind, target, field, value, base }] }
//                  DELETE /overrides { league, season, kind, target, field? }   (field 없으면 그 대상의 손질 전부)
//                  GET /overrides/log?limit=200    → 변경 기록
// 관리자 키는 Cloudflare 비밀값(ADMIN_KEY)에만 둔다: npx wrangler secret put ADMIN_KEY
// kind: 'player'(선수) · 'team'(구단 이름·색). 나중에 'transfer'(이적)·'add'(선수 추가) 같은 종류를 같은 표에 얹는다.
//
// 보안 (무료 요금제 안에서):
// - 키 비교는 길이·글자 모두 일정 시간 비교, 키가 20자 미만이면 쓰기 자체를 막는다
// - 틀린 키 5번이면 그 IP를 15분 잠그고, 다시 틀릴 때마다 두 배(최대 24시간) — admin_guard 표
// - 모든 쓰기는 overrides_log에 남는다(IP는 해시 앞 12자만)
// - 본문 크기·항목 수·값 길이·이름 형식 제한, 공개 읽기는 15초 메모리 캐시(D1 무료 읽기 한도 보호)
const KINDS = ['player', 'team']
const ID = /^[\w.-]{1,64}$/ // 리그·시즌·대상 id·항목 이름
const MAX_ITEMS = 500
const MAX_VALUE = 2000
const MAX_BODY = 256 * 1024
const MIN_KEY = 20
const LOCK_AFTER = 5
const LOCK_MS = 15 * 60 * 1000
const READ_TTL = 15 * 1000

let readCache = null // { at, body } — 같은 isolate 안에서만, 쓰면 비운다

const valid = (it) => it && ID.test(it.league) && ID.test(it.season) && KINDS.includes(it.kind) && ID.test(it.target) && ID.test(it.field)
const ipOf = (req) => req.headers.get('CF-Connecting-IP') || 'local'
async function ipHash(ip) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mini-fm:${ip}`))
  return [...new Uint8Array(d)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('')
}
function sameKey(a, b) {
  // 길이가 달라도 같은 시간이 걸리도록 긴 쪽 길이만큼 돈다
  const n = Math.max(a.length, b.length)
  let d = a.length ^ b.length
  for (let i = 0; i < n; i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return d === 0
}

/** 관리자 확인: 통과면 null, 아니면 [body, status] */
async function guard(req, env) {
  const want = env.ADMIN_KEY || ''
  if (!want) return [{ error: 'no key', message: '서버에 관리자 키(ADMIN_KEY)가 아직 설정되지 않았습니다' }, 503]
  if (want.length < MIN_KEY) return [{ error: 'weak key', message: `서버의 관리자 키가 ${MIN_KEY}자보다 짧아 쓰기를 막았습니다. 더 긴 키로 다시 설정하세요` }, 503]
  const ip = await ipHash(ipOf(req))
  const now = Date.now()
  const g = await env.DB.prepare('SELECT fails, until FROM admin_guard WHERE ip = ?').bind(ip).first()
  if (g?.until > now) return [{ error: 'locked', message: `키를 여러 번 틀려 잠겼습니다. ${Math.ceil((g.until - now) / 60000)}분 뒤에 다시 시도하세요`, retryAfter: g.until }, 429]
  if (sameKey(req.headers.get('X-Admin-Key') || '', want)) {
    if (g) await env.DB.prepare('DELETE FROM admin_guard WHERE ip = ?').bind(ip).run()
    return null
  }
  const fails = (g?.fails || 0) + 1
  const until = fails >= LOCK_AFTER ? now + Math.min(24 * 3600 * 1000, LOCK_MS * 2 ** (fails - LOCK_AFTER)) : 0
  await env.DB.prepare('INSERT INTO admin_guard (ip, fails, until) VALUES (?, ?, ?) ON CONFLICT(ip) DO UPDATE SET fails = excluded.fails, until = excluded.until').bind(ip, fails, until).run()
  const left = LOCK_AFTER - fails
  return [{ error: 'bad key', message: left > 0 ? `관리자 키가 맞지 않습니다 (${left}번 더 틀리면 잠깁니다)` : '관리자 키가 맞지 않아 잠겼습니다' }, 401]
}

/** 처리했으면 [body, status], 이 경로가 아니면 null */
export async function handleOverrides(req, env, url) {
  if (!url.pathname.startsWith('/overrides')) return null
  if (!env.DB) return [{ error: 'no db', message: '저장소(D1)가 연결되지 않았습니다' }, 503]
  const db = env.DB

  if (req.method === 'GET' && url.pathname === '/overrides') {
    const now = Date.now()
    if (readCache && now - readCache.at < READ_TTL) return [readCache.body, 200]
    const { results } = await db.prepare('SELECT league, season, kind, target, field, value, base, updated_at FROM overrides').all()
    const items = results.map((r) => ({ ...r, value: JSON.parse(r.value), base: r.base == null ? null : JSON.parse(r.base) }))
    const body = { items, at: Math.max(0, ...items.map((r) => r.updated_at)) }
    readCache = { at: now, body }
    return [body, 200]
  }
  const denied = await guard(req, env)
  if (denied) return denied
  if (req.method === 'GET' && url.pathname === '/overrides/check') return [{ ok: true }, 200]
  if (req.method === 'GET' && url.pathname === '/overrides/log') {
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200))
    const { results } = await db.prepare('SELECT * FROM overrides_log ORDER BY id DESC LIMIT ?').bind(limit).all()
    return [{ items: results }, 200]
  }
  if (!['PUT', 'DELETE'].includes(req.method) || url.pathname !== '/overrides') return [{ error: 'not found' }, 404]
  if (Number(req.headers.get('Content-Length') || 0) > MAX_BODY) return [{ error: 'too large' }, 413]
  let body
  try {
    const text = await req.text()
    if (text.length > MAX_BODY) return [{ error: 'too large' }, 413]
    body = JSON.parse(text)
  } catch { return [{ error: 'bad json' }, 400] }
  const now = Date.now()
  const who = await ipHash(ipOf(req))
  const log = (action, it, oldV, newV) => db.prepare('INSERT INTO overrides_log (at, who, action, league, season, kind, target, field, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(now, who, action, it.league, it.season, it.kind, it.target, it.field ?? null, oldV ?? null, newV ?? null)

  if (req.method === 'PUT') {
    const items = Array.isArray(body?.items) ? body.items : []
    if (!items.length || items.length > MAX_ITEMS) return [{ error: `items 1~${MAX_ITEMS}개` }, 400]
    const stmts = []
    for (const it of items) {
      if (!valid(it) || it.value === undefined) return [{ error: 'bad item', item: it }, 400]
      if (it.kind === 'team' && /^(color|alt)$/.test(it.field) && !/^#[0-9a-fA-F]{6}$/.test(String(it.value))) return [{ error: 'bad color', message: '색은 #RRGGBB 형식' }, 400]
      const value = JSON.stringify(it.value)
      const base = it.base === undefined ? null : JSON.stringify(it.base)
      if (value.length > MAX_VALUE || (base && base.length > MAX_VALUE)) return [{ error: 'value too long' }, 400]
      const old = await db.prepare('SELECT value FROM overrides WHERE league = ? AND season = ? AND kind = ? AND target = ? AND field = ?').bind(it.league, it.season, it.kind, it.target, it.field).first()
      // base는 처음 고칠 때의 원본을 남긴다(같은 칸을 다시 고쳐도 덮지 않음) — 재수입 뒤 '원본이 바뀌었는지' 비교용.
      //   단 body.rebase가 true면(관리자가 '새 원본 따르기·내 값 유지'를 고름) base도 새로 적는다
      stmts.push(db.prepare(`INSERT INTO overrides (league, season, kind, target, field, value, base, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(league, season, kind, target, field) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at${body.rebase ? ', base = excluded.base' : ''}`)
        .bind(it.league, it.season, it.kind, it.target, it.field, value, base, now))
      stmts.push(log('set', it, old?.value ?? base, value))
    }
    await db.batch(stmts)
    readCache = null
    return [{ ok: true, saved: items.length, at: now }, 200]
  }
  // DELETE
  if (!valid({ ...body, field: body?.field ?? 'all' })) return [{ error: 'bad target' }, 400]
  const where = body.field ? 'league = ? AND season = ? AND kind = ? AND target = ? AND field = ?' : 'league = ? AND season = ? AND kind = ? AND target = ?'
  const args = [body.league, body.season, body.kind, body.target, ...(body.field ? [body.field] : [])]
  const { results: olds } = await db.prepare(`SELECT field, value FROM overrides WHERE ${where}`).bind(...args).all()
  if (!olds.length) return [{ ok: true, deleted: 0 }, 200]
  await db.batch([db.prepare(`DELETE FROM overrides WHERE ${where}`).bind(...args), ...olds.map((o) => log('reset', { ...body, field: o.field }, o.value, null))])
  readCache = null
  return [{ ok: true, deleted: olds.length }, 200]
}
