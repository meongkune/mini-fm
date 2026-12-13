// 게임 달력: 데이터 시즌(2025-26 = 2025년 여름 시작)부터 몇 번째 시즌·몇 라운드인지로 실제 날짜를 정한다.
// 유럽식(가을~봄) 리그는 8월 중순 개막 ~ 5월 하순 최종전, 계약은 6월 30일에 끝난다.
// 한 해에 끝나는 리그(브라질 등)는 4월 개막 ~ 12월 초 최종전, 계약은 12월 31일에 끝난다.
const pad = (n) => String(n).padStart(2, '0')

export function calendarOf(season) {
  const base = parseInt(season, 10) || 2025
  return { base, split: String(season || '').includes('-') || !String(season || '').trim() }
}

/** n번째 시즌(1부터)의 r라운드 경기 날짜 */
export function roundDate(season, seasonNo = 1, round = 1, total = 38) {
  const { base, split } = calendarOf(season)
  const y = base + (seasonNo || 1) - 1
  const start = split ? Date.UTC(y, 7, 16) : Date.UTC(y, 3, 13)
  const end = split ? Date.UTC(y + 1, 4, 24) : Date.UTC(y, 11, 7)
  const k = Math.min(1, Math.max(0, ((round || 1) - 1) / Math.max(1, (total || 38) - 1)))
  // 경기일은 주말(토요일)로 맞춘다
  const d = new Date(start + (end - start) * k)
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7))
  return d
}

/** until번째 시즌이 끝나는 계약 만료일 */
export function contractEnd(season, until) {
  const { base, split } = calendarOf(season)
  return split ? new Date(Date.UTC(base + until, 5, 30)) : new Date(Date.UTC(base + until - 1, 11, 31))
}

export const fmtDate = (d) => (d ? `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}` : '')
export const fmtShort = (d) => (d ? `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일` : '')
