-- Mini FM 기록 옮기기 (Cloudflare D1)
-- 적용: npx wrangler d1 execute mini-fm-db --remote --file=schema.sql   (여러 번 실행해도 안전)
-- 계정·개인정보는 없다. 게임을 다른 기기로 옮기려고 잠깐(24시간) 맡겨 두는 곳이고, 한 번 가져가면 바로 지운다.
CREATE TABLE IF NOT EXISTS transfers (
  code TEXT PRIMARY KEY,      -- 'abc-def-ghk'
  data TEXT NOT NULL,         -- gzip 압축한 게임 JSON의 base64
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS transfers_expires ON transfers(expires_at);

-- 관리자 손질 층: 원본 데이터(저장소 JSON)는 그대로, 관리자가 바꾼 칸만 한 줄씩 (worker/src/overrides.js)
-- kind: 'player'(지금) · 나중에 'team'·'transfer'·'add' 등을 같은 표에 얹는다
-- value/base는 JSON 문자열. base = 처음 고칠 때의 원본 값 (재수입 뒤 원본이 바뀌었는지 비교)
CREATE TABLE IF NOT EXISTS overrides (
  league TEXT NOT NULL,
  season TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  base TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (league, season, kind, target, field)
);

-- 관리자 키 틀림 잠금 (IP는 해시 앞 12자만)
CREATE TABLE IF NOT EXISTS admin_guard (
  ip TEXT PRIMARY KEY,
  fails INTEGER NOT NULL,
  until INTEGER NOT NULL
);

-- 손질 변경 기록: 누가(IP 해시)·언제·무엇을·이전 값·새 값
CREATE TABLE IF NOT EXISTS overrides_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  who TEXT,
  action TEXT NOT NULL,       -- set · reset
  league TEXT, season TEXT, kind TEXT, target TEXT, field TEXT,
  old_value TEXT, new_value TEXT
);
CREATE INDEX IF NOT EXISTS overrides_log_at ON overrides_log(at);
