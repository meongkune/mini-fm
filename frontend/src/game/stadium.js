// 홈구장 구성: 네 면의 스탠드(층 수·지붕) + 조명탑 + 전광판.
// 지금은 실제 수용 인원에 맞춰 모양을 짐작한다. 나중에 '작은 구장에서 시작해 증축' 기능이 들어오면
// save.stadium에 같은 모양으로 저장하고 그걸 그대로 그린다.

/** 네 면: N·S는 터치라인 쪽 긴 스탠드, E·W는 골대 뒤 짧은 스탠드 */
export const SIDES = [
  ['N', '북쪽 메인 스탠드', 'long'],
  ['S', '남쪽 스탠드', 'long'],
  ['E', '동쪽 골대 뒤', 'end'],
  ['W', '서쪽 골대 뒤', 'end'],
]
export const MAX_TIERS = 3
// 한 층의 좌석 수 (모양을 짐작할 때 쓰는 기준)
const PER_TIER = { long: 7000, end: 4200 }

/** 수용 인원 → 스탠드 층·지붕 (긴 쪽부터 한 층씩 올린다) */
export function layoutFromCap(cap = 20000) {
  const stands = Object.fromEntries(SIDES.map(([k]) => [k, { tiers: 1, roof: false }]))
  const total = () => SIDES.reduce((s, [k, , kind]) => s + stands[k].tiers * PER_TIER[kind], 0)
  const order = ['N', 'S', 'E', 'W']
  let guard = 0
  while (total() < cap * 0.97 && guard++ < 12) {
    const k = order.find((x) => stands[x].tiers < MAX_TIERS && stands[x].tiers === Math.min(...order.map((y) => stands[y].tiers)))
    if (!k) break
    stands[k].tiers++
  }
  for (const [k, , kind] of SIDES) stands[k].roof = cap >= 30000 || (kind === 'long' && cap >= 12000)
  return { stands, lights: cap >= 8000 ? 4 : 2, screen: cap >= 25000 }
}

/** 각 스탠드에 실제 수용 인원을 층 비율대로 나눔 */
export function seatsBySide(model, cap) {
  const w = SIDES.map(([k, , kind]) => model.stands[k].tiers * PER_TIER[kind])
  const sum = w.reduce((a, b) => a + b, 0) || 1
  return Object.fromEntries(SIDES.map(([k], i) => [k, Math.round((cap * w[i]) / sum)]))
}

/** 내 구장 모델: 저장된 구성이 있으면 그것, 없으면 수용 인원으로 짐작 */
export const stadiumModel = (save, cap) => save?.stadium || layoutFromCap(cap)
