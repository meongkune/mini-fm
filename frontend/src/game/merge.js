// 시즌 파일(명단)에 여러 데이터를 붙여 게임 선수를 만든다 — 게임(api.js)과 검사 도구(tools/*.mjs)가 같은 함수를 쓴다
//   ratings: SportsAPI 능력치·레이더 · attrs: 실제 기록 세부 능력치 · market: Transfermarkt 시장가치·키·주발·계약
//   wages: TheSportsDB 보도 연봉·키·등번호 · photos/faces: 사진
import { playerOvrOf } from '../engine/engine.js'

/**
 * @param data 시즌 파일 { season, teams }
 * @param src { ratings, photos, wages, faces, attrs, market } — 각 파일 내용(없으면 null)
 * @param faceUrl (id) => 통일 사진 주소 (도구에서는 생략)
 */
export function mergeTeams(data, src = {}, faceUrl = null) {
  const rp = src.ratings?.players || {}
  const ph = src.photos?.players || {}
  const wg = src.wages?.players || {}
  const fc = src.faces?.players || {}
  const ap = src.attrs?.players || {}
  const mk = src.market?.players || {}
  const start = Number(String(src.market?.season || data.season || '').slice(0, 4)) || 2025 // 시즌 시작 연도 (계약 남은 시즌 계산)
  return data.teams.map((t) => {
    // 실제 등번호: 같은 구단 안에서 겹치지 않을 때만 (football-data는 등번호가 없어 관례 번호를 붙여 두었다)
    const real = t.players.map((p) => wg[p.id]?.n).filter(Boolean)
    const dup = new Set(real.filter((n, i) => real.indexOf(n) !== i))
    const taken = new Set(real)
    return {
      ...t,
      players: t.players.map((p) => {
        const w = wg[p.id]
        const m = mk[p.id]
        const number = w?.n && !dup.has(w.n) ? w.n : taken.has(p.number) ? null : p.number
        const q = {
          ...p,
          ...(rp[p.id] ? { ...rp[p.id], rated: true } : {}),
          ...(ph[p.id] ? { img: ph[p.id].img, imgPage: ph[p.id].page } : {}),
          ...(fc[p.id] && faceUrl ? { face: faceUrl(p.id) } : {}),
          ...(ap[p.id] ? { det: ap[p.id].o, detE: ap[p.id].e || 0, ...(ap[p.id].r && !rp[p.id]?.rad ? { rad: ap[p.id].r } : {}) } : {}), // r: SportsAPI 레이더가 없는 선수의 기록 기반 레이더
          ...(w ? { number, ...(w.w ? { realWage: w.w } : {}), ...(w.h ? { height: w.h } : {}) } : {}),
        }
        // 시장 데이터 (Transfermarkt): 몸값은 시장가치에서 출발 — mvOvr·mvAge는 그때의 능력·나이 (성장·노화만큼 몸값이 따라 움직인다)
        if (m) {
          Object.assign(q, { tm: m.tm, ...(m.h ? { height: m.h } : {}), ...(m.foot ? { foot: m.foot } : {}), ...(m.dob ? { dob: m.dob } : {}), ...(m.ct ? { ctLeft: Math.max(1, m.ct - start) } : {}) })
          if (m.mv) Object.assign(q, { mv: m.mv, mvOvr: playerOvrOf(q), mvAge: q.age })
        }
        return q
      }),
    }
  })
}
