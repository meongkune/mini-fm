// 관리자 손질 층: 원본 데이터(저장소 JSON)는 그대로 두고, 관리자가 바꾼 칸만 D1 overrides 표에 한 줄씩 둔다.
// 게임은 원본을 읽은 직후 이 값을 위에 덮는다(새 게임부터). 재수입해도 손질은 남고, base(고칠 당시 원본)로 원본이 바뀌었는지 알 수 있다.
// - 읽기(누구나):  GET /overrides                → { items: [...], at }
// - 쓰기(관리자):  PUT /overrides  { items: [{ league, season, kind, target, field, value, base }] }
//                  DELETE /overrides { league, season, kind, target, field? }   (field 없으면 그 대상의 손질 전부)
//                  GET /overrides/check            → 키가 맞는지
// 관리자 키는 Cloudflare 비밀값(ADMIN_KEY)에만 둔다: npx wrangler secret put ADMIN_KEY
// kind: 지금은 'player'만. 나중에 'team'(구단 정보)·'transfer'(이적)·'add'(선수 추가) 같은 종류를 같은 표에 얹는다.
const KINDS = ['player']
const ID = /^[\w.-]{1,64}$/ // 리그·시즌·대상 id·항목 이름
const MAX_ITEMS = 500
const MAX_VALUE = 2000

const keyOk = (req, env) => {
  const k = req.headers.get('X-Admin-Key') || ''
  const want = env.ADMIN_KEY || ''
  if (!want || k.length !== want.length) return false
  let d = 0
  for (let i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ want.charCodeAt(i)
  return d === 0
}
const valid = (it) => it && ID.test(it.league) && ID.test(it.season) && KINDS.includes(it.kind) && ID.test(it.target) && ID.test(it.field)

/** 처리했으면 [body, status], 이 경로가 아니면 null */
export async function handleOverrides(req, env, url) {
  if (!url.pathname.startsWith('/overrides')) return null
  if (!env.DB) return [{ error: 'no db', message: '저장소(D1)가 연결되지 않았습니다' }, 503]
  const db = env.DB

  if (req.method === 'GET' && url.pathname === '/overrides') {
    const { results } = await db.prepare('SELECT league, season, kind, target, field, value, base, updated_at FROM overrides').all()
    const items = results.map((r) => ({ ...r, value: JSON.parse(r.value), base: r.base == null ? null : JSON.parse(r.base) }))
    return [{ items, at: Math.max(0, ...items.map((r) => r.updated_at)) }, 200]
  }
  if (req.method === 'GET' && url.pathname === '/overrides/check') {
    return keyOk(req, env) ? [{ ok: true }, 200] : [{ error: 'bad key', message: env.ADMIN_KEY ? '관리자 키가 맞지 않습니다' : '서버에 관리자 키(ADMIN_KEY)가 아직 설정되지 않았습니다' }, 401]
  }
  if (!['PUT', 'DELETE'].includes(req.method) || url.pathname !== '/overrides') return [{ error: 'not found' }, 404]
  if (!keyOk(req, env)) return [{ error: 'bad key', message: '관리자 키가 맞지 않습니다' }, 401]
  let body
  try { body = await req.json() } catch { return [{ error: 'bad json' }, 400] }

  if (req.method === 'PUT') {
    const items = Array.isArray(body?.items) ? body.items : []
    if (!items.length || items.length > MAX_ITEMS) return [{ error: `items 1~${MAX_ITEMS}개` }, 400]
    const now = Date.now()
    const stmts = []
    for (const it of items) {
      if (!valid(it) || it.value === undefined) return [{ error: 'bad item', item: it }, 400]
      const value = JSON.stringify(it.value)
      const base = it.base === undefined ? null : JSON.stringify(it.base)
      if (value.length > MAX_VALUE || (base && base.length > MAX_VALUE)) return [{ error: 'value too long' }, 400]
      // base는 처음 고칠 때의 원본을 남긴다(같은 칸을 다시 고쳐도 덮지 않음) — 재수입 뒤 '원본이 바뀌었는지' 비교용
      stmts.push(db.prepare(`INSERT INTO overrides (league, season, kind, target, field, value, base, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(league, season, kind, target, field) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
        .bind(it.league, it.season, it.kind, it.target, it.field, value, base, now))
    }
    await db.batch(stmts)
    return [{ ok: true, saved: stmts.length, at: now }, 200]
  }
  // DELETE
  if (!valid({ ...body, field: body?.field ?? 'all' })) return [{ error: 'bad target' }, 400]
  const r = body.field
    ? await db.prepare('DELETE FROM overrides WHERE league = ? AND season = ? AND kind = ? AND target = ? AND field = ?').bind(body.league, body.season, body.kind, body.target, body.field).run()
    : await db.prepare('DELETE FROM overrides WHERE league = ? AND season = ? AND kind = ? AND target = ?').bind(body.league, body.season, body.kind, body.target).run()
  return [{ ok: true, deleted: r.meta?.changes ?? 0 }, 200]
}
