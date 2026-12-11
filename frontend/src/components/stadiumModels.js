// Blender로 만든 구장 부품(.glb)을 불러와 '재질 이름 → 합친 지오메트리'로 바꾼다.
// 만든 곳: tools/blender/build_parts.py → public/models/*.glb
// 게임은 이 지오메트리로 InstancedMesh를 만들고, 재질은 이름(seat·shirt·brick…)을 보고 직접 칠한다.
// 못 불러오면(오프라인·옛 브라우저) null → 3D는 예전 상자 모양으로 그린다.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const PART_NAMES = ['seat', 'fan', 'floodlight', 'house', 'tree', 'stand', 'site']
const MODULAR = new Set(['stand', 'site']) // 객체(모듈)마다 따로: stand.tier0, stand.roof2 …
let cache = null
let pending = null

function toParts(root) {
  const groups = {}
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (!o.isMesh) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    const src = o.geometry
    const pieces = src.groups?.length && mats.length > 1 ? src.groups.map((g) => ({ g, m: mats[g.materialIndex] })) : [{ g: null, m: mats[0] }]
    for (const { g, m } of pieces) {
      let geo = src.index ? src.toNonIndexed() : src.clone()
      if (g) {
        const part = new THREE.BufferGeometry()
        for (const k of ['position', 'normal']) {
          const a = geo.getAttribute(k)
          part.setAttribute(k, new THREE.BufferAttribute(a.array.slice(g.start * 3, (g.start + g.count) * 3), 3))
        }
        geo = part
      }
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k)
      geo.applyMatrix4(o.matrixWorld)
      const name = (m?.name || 'default').replace(/\.\d+$/, '')
      ;(groups[name] ||= []).push(geo)
    }
  })
  const out = {}
  for (const [k, list] of Object.entries(groups)) out[k] = mergeGeometries(list, false)
  const all = new THREE.Box3()
  for (const g of Object.values(out)) { g.computeBoundingBox(); all.union(g.boundingBox) }
  out.__box = all
  return out
}

/** 부품을 한 번만 불러온다. 결과: { seat: {seat, steel, __box}, fan: {...}, ... } 또는 실패 시 false */
export function loadParts() {
  if (cache !== null) return Promise.resolve(cache)
  if (pending) return pending
  // 비교용: 주소에 ?boxes3d 를 붙이면 예전(상자) 모양으로 그린다
  if (typeof location !== 'undefined' && /[?&]boxes3d/.test(location.search)) { cache = false; return Promise.resolve(false) }
  const base = `${import.meta.env.BASE_URL || '/'}models/`
  const loader = new GLTFLoader()
  pending = Promise.all(PART_NAMES.map((n) => loader.loadAsync(`${base}${n}.glb`).then((g) => [n, MODULAR.has(n) ? Object.fromEntries(g.scene.children.map((c) => [c.name, toParts(c)])) : toParts(g.scene)])))
    .then((list) => (cache = Object.fromEntries(list)))
    .catch(() => (cache = false))
  return pending
}
export const partsNow = () => cache

// 구단 전시실 부품 (트로피 3종·진열장·유니폼): tools/blender/build_club.py → public/models/club.glb
let clubCache = null
export function loadClubParts() {
  if (clubCache) return clubCache
  clubCache = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL || '/'}models/club.glb`)
    .then((g) => Object.fromEntries(g.scene.children.map((c) => [c.name, toParts(c)])))
    .catch(() => { clubCache = null; return false })
  return clubCache
}
