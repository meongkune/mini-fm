// 홈구장 3D 보기 (three.js) — 손가락으로 돌리고(드래그) 확대(핀치·휠), 스탠드를 누르면 정보.
// 게임 숫자와 이어진 것만 그린다: 스탠드 층·지붕(구단 구성), 관중석 채움(예상 관중률), 깃발(팬 민심 높음)·시위 현수막(민심 낮음).
// 보이는 방식: 영화식 색 보정(ACES) + 하늘에서 오는 간접광 + 해 그림자 + 콘크리트·금속 재질, 밤엔 조명 번짐(블룸).
// 이 파일은 구단 화면에서 필요할 때만 불러온다(three.js가 크다).
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SIDES } from '../game/stadium.js'
import { boardTexture, buildSurroundings, concreteTexture, facadeTexture, lampTexture, pitchTexture } from './stadiumEnv.js'
import { loadParts, partsNow } from './stadiumModels.js'

const SEAT_K = 2.4 // Blender 부품(실제 m)을 이 구장 크기에 맞추는 배율

const PITCH_L = 105
const PITCH_W = 68
const ROWS = 7 // 한 층의 줄 수
const ROW_D = 1.6 // 줄 깊이
const ROW_H = 0.95 // 줄 높이
const STAND_LEN = { long: 112, end: 76 }
const GAP = { long: 7, end: 8 } // 터치라인·골라인에서 첫 줄까지

// 같은 구단은 늘 같은 자리에 같은 관중 (새로고침해도 그대로)
const hash = (n) => { let t = (n + 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

/** 글자 판 (전광판·현수막) */
function textTexture(lines, { w = 512, h = 128, bg = '#0b0b14', fg = '#fff', size = 46 } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  g.fillStyle = fg
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  lines.forEach((l, i) => { g.font = `800 ${i ? size * 0.62 : size}px system-ui, sans-serif`; g.fillText(l, w / 2, (h / (lines.length + 1)) * (i + 1)) })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** 스탠드 하나의 층 좌표 (스탠드 기준: x = 길이 방향, z = 바깥쪽, y = 위) */
function tierRows(t) {
  const v0 = t * ROWS * ROW_D * 0.72 // 위층은 아래층 위로 조금 겹쳐 나온다
  const y0 = t * (ROWS * ROW_H + 3.2)
  return Array.from({ length: ROWS }, (_, r) => ({ v: v0 + r * ROW_D, y: y0 + r * ROW_H + 0.6, base: t ? y0 + r * ROW_H - 1.2 : 0 }))
}

const shadowy = (o, cast = true, receive = true) => { o.castShadow = cast; o.receiveShadow = receive; return o }

export default function Stadium3D({ ghost = null, model, rate = 0.8, color = '#7c5cff', color2 = '#ffffff', name = '', cap = 0, fans = 60, night = false, selected = null, onPick }) {
  const box = useRef(null)
  const api = useRef(null)
  const view = useRef(null) // 다시 그려도(공사·미리보기) 보던 시점 유지
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const [parts, setParts] = useState(partsNow) // null = 불러오는 중, false = 실패(상자 모양으로)
  useEffect(() => { if (parts === null) loadParts().then(setParts) }, [])

  useEffect(() => {
    const el = box.current
    if (!el || parts === null) return undefined
    const P = parts || null
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    } catch {
      el.innerHTML = '<p class="small muted" style="padding:16px">이 기기에서는 3D 보기를 쓸 수 없습니다.</p>'
      return undefined
    }
    const small = (el.clientWidth || 600) < 560
    renderer.setPixelRatio(Math.min(small ? 1.75 : 2, window.devicePixelRatio || 1))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = night ? 1.15 : 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)

    const disposables = []
    const track = (x) => { disposables.push(x); return x }
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(38, 1, 1, 3200)
    // 화면 비율에 맞춰 경기장 전체가 꽉 차게 (가로로 긴 PC·세로로 긴 폰 모두)
    const DIR = new THREE.Vector3(-0.62, 0.22, 0.72).normalize()
    const TARGET = new THREE.Vector3(0, 9, 0)
    const fitDist = (aspect) => {
      const v = THREE.MathUtils.degToRad(camera.fov)
      const h = 2 * Math.atan(Math.tan(v / 2) * aspect)
      return (aspect < 1.5 ? 70 : 60) / Math.sin(Math.min(v, h) / 2)
    }
    let touched = !!view.current
    if (view.current) camera.position.copy(view.current.pos)

    // ── 배경·환경광 ──
    let seed = 7
    for (const c of String(name)) seed = (seed * 31 + c.charCodeAt(0)) >>> 0
    const { envScene } = buildSurroundings(scene, { night, seed, track, parts: P })
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envRT = pmrem.fromScene(envScene, 0.04)
    scene.environment = envRT.texture
    scene.environmentIntensity = night ? 0.25 : 0.75
    pmrem.dispose()

    scene.add(new THREE.HemisphereLight(night ? '#4a5a90' : '#eaf4ff', night ? '#0c0e14' : '#55603f', night ? 0.35 : 0.55))
    const sun = new THREE.DirectionalLight(night ? '#9fb2ff' : '#fff1da', night ? 0.25 : 3.1)
    sun.position.set(-150, 95, 120)
    if (!night) {
      sun.castShadow = true
      sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048)
      Object.assign(sun.shadow.camera, { left: -135, right: 135, top: 135, bottom: -135, near: 10, far: 420 })
      sun.shadow.bias = -0.0004
      sun.shadow.normalBias = 0.6
    }
    scene.add(sun)

    // ── 잔디·골대·광고판·벤치 ──
    const apron = shadowy(new THREE.Mesh(track(new THREE.PlaneGeometry(PITCH_L + 2 * GAP.end + 4, PITCH_W + 2 * GAP.long + 4)), track(new THREE.MeshStandardMaterial({ color: '#2c6a2b', roughness: 1 }))), false, true)
    apron.rotation.x = -Math.PI / 2
    apron.position.y = 0.01
    scene.add(apron)
    const pitch = shadowy(new THREE.Mesh(track(new THREE.PlaneGeometry(PITCH_L, PITCH_W)), track(new THREE.MeshStandardMaterial({ map: track(pitchTexture(track)), roughness: 0.95 }))), false, true)
    pitch.rotation.x = -Math.PI / 2
    pitch.position.y = 0.03
    scene.add(pitch)
    const goalMat = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }))
    const netMat = track(new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.25, side: THREE.DoubleSide, roughness: 1 }))
    for (const s of [-1, 1]) {
      const g = new THREE.Group()
      const post = track(new THREE.CylinderGeometry(0.12, 0.12, 2.44, 8))
      for (const z of [-3.66, 3.66]) { const m = new THREE.Mesh(post, goalMat); m.position.set(0, 1.22, z); g.add(shadowy(m, true, false)) }
      const bar = shadowy(new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.12, 7.32, 8)), goalMat), true, false)
      bar.rotation.x = Math.PI / 2
      bar.position.y = 2.44
      const net = new THREE.Mesh(track(new THREE.BoxGeometry(2, 2.44, 7.32)), netMat)
      net.position.set(s * 1, 1.22, 0)
      g.add(bar, net)
      g.position.x = s * PITCH_L / 2
      scene.add(g)
    }
    const boardTex = boardTexture(track, String(name || 'HOME').toUpperCase(), color, color2)
    const boardMat = track(new THREE.MeshStandardMaterial({ map: boardTex, emissive: '#ffffff', emissiveMap: boardTex, emissiveIntensity: night ? 1.4 : 0.55, roughness: 0.6 }))
    const boardBack = track(new THREE.MeshStandardMaterial({ color: '#16171c', roughness: 0.8 }))
    const boards = [
      [PITCH_L * 0.92, 0, PITCH_W / 2 + 3.4, Math.PI], [PITCH_L * 0.92, 0, -(PITCH_W / 2 + 3.4), 0],
      [PITCH_W * 0.8, PITCH_L / 2 + 4, 0, -Math.PI / 2], [PITCH_W * 0.8, -(PITCH_L / 2 + 4), 0, Math.PI / 2],
    ]
    for (const [len, x, z, ry] of boards) {
      const g = new THREE.Group()
      const back = shadowy(new THREE.Mesh(track(new THREE.BoxGeometry(len, 0.95, 0.25)), boardBack), true, true)
      back.position.y = 0.48
      const face = new THREE.Mesh(track(new THREE.PlaneGeometry(len, 0.85)), boardMat)
      face.position.set(0, 0.5, 0.14)
      g.add(back, face)
      g.position.set(x, 0, z)
      g.rotation.y = ry
      scene.add(g)
    }
    // 양 팀 벤치 (남쪽 터치라인)
    const dugMat = track(new THREE.MeshStandardMaterial({ color: '#1c1f26', roughness: 0.7 }))
    const glassMat = track(new THREE.MeshPhysicalMaterial({ color: '#cfe3f5', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0, side: THREE.DoubleSide }))
    for (const x of [-11, 11]) {
      const d = shadowy(new THREE.Mesh(track(new THREE.BoxGeometry(9, 0.7, 1.8)), dugMat))
      d.position.set(x, 0.35, PITCH_W / 2 + 2.2)
      const roof = new THREE.Mesh(track(new THREE.CylinderGeometry(1.2, 1.2, 9, 12, 1, true, 0, Math.PI)), glassMat)
      roof.rotation.z = Math.PI / 2
      roof.position.set(x, 0.7, PITCH_W / 2 + 2.2)
      scene.add(d, roof)
    }

    // ── 스탠드 ──
    const cBase = new THREE.Color(color)
    const cAlt = new THREE.Color(color2)
    const seatColor = cBase.clone().lerp(new THREE.Color('#9aa0a8'), 0.18) // 빈 자리는 구단 색 플라스틱 의자
    const shirts = [cBase, cBase, cBase, cAlt, new THREE.Color('#2a2d34'), new THREE.Color('#3b3f48'), new THREE.Color('#d8d3ca'), new THREE.Color('#1f2a3a')]
    const unit = track(new THREE.BoxGeometry(1, 1, 1))
    const instancedStand = []
    const seatsAll = [] // { side, m: Matrix4, c: Color }
    const fansAll = [] // 모델이 있을 때: 앉은 관중 { side, m, c(셔츠), k(피부), h(머리) }
    const SKIN = ['#f1c9a5', '#e0ac85', '#c68863', '#8d5a3b', '#5c3a24'].map((c) => new THREE.Color(c))
    const HAIR = ['#1d1a18', '#3b2a1f', '#6b4a2e', '#b08a5a', '#2a2d34', '#4a4f57'].map((c) => new THREE.Color(c))
    const pickables = []
    const standMats = {}
    const concreteTex = concreteTexture(track, [8, 1])
    const facadeMats = {
      long: track(new THREE.MeshStandardMaterial({ map: facadeTexture(track, { accent: color, night }), roughness: 0.8 })),
      end: track(new THREE.MeshStandardMaterial({ map: facadeTexture(track, { accent: color, night }), roughness: 0.8 })),
    }
    facadeMats.long.map.repeat.set(STAND_LEN.long / 26, 1)
    facadeMats.end.map.repeat.set(STAND_LEN.end / 26, 1)
    if (night) for (const m of Object.values(facadeMats)) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = m.map; m.emissiveIntensity = 0.25 }
    const roofMat = track(new THREE.MeshStandardMaterial({ color: '#eef0f2', roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }))
    const steelMat = track(new THREE.MeshStandardMaterial({ color: '#9aa3ae', roughness: 0.35, metalness: 0.75 }))
    const accentMat = track(new THREE.MeshStandardMaterial({ color: cBase, roughness: 0.5, emissive: night ? cBase : '#000000', emissiveIntensity: night ? 0.35 : 0 }))
    const roofLightMat = track(new THREE.MeshBasicMaterial({ color: '#fff4dc' }))
    const flagGroups = []
    const scaffoldMat = track(new THREE.MeshStandardMaterial({ color: '#f59e0b', transparent: true, opacity: 0.5, roughness: 0.8 }))
    const ghostMat = track(new THREE.MeshStandardMaterial({ color: '#60a5fa', transparent: true, opacity: 0.42, emissive: '#1d4ed8', emissiveIntensity: 0.6, depthWrite: false }))
    const craneMat = track(new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5, metalness: 0.3 }))
    // Blender 공사 부품 (site.glb): 격자 기둥 마디를 높이만큼 쌓고 머리·받침을 얹는다. 지브는 +Z
    const SITE = P?.site || null
    const siteMats = SITE ? {
      crane: craneMat,
      steel: track(new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: 0.5, metalness: 0.6 })),
      plank: track(new THREE.MeshStandardMaterial({ color: '#8a6a43', roughness: 0.9 })),
      net: track(new THREE.MeshStandardMaterial({ color: '#f97316', transparent: true, opacity: 0.32, roughness: 0.9, side: THREE.DoubleSide, depthWrite: false })),
      weight: track(new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.8 })),
      concrete: track(new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.95 })),
      glass: track(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.1, metalness: 0.5, emissive: night ? '#ffd9a0' : '#000000', emissiveIntensity: night ? 0.6 : 0 })),
      cable: track(new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.6 })),
    } : null
    const sitePiece = (name, pos, scale = null) => {
      const g = new THREE.Group()
      for (const [m, geo] of Object.entries(SITE[name])) {
        if (m === '__box') continue
        const mesh = new THREE.Mesh(geo, siteMats[m] || siteMats.steel)
        if (m !== 'net') shadowy(mesh)
        g.add(mesh)
      }
      g.position.set(...pos)
      if (scale) g.scale.set(...scale)
      return g
    }
    const makeCrane = (h) => {
      const c = new THREE.Group()
      if (SITE) {
        const n = Math.max(4, Math.round(h / 4))
        c.add(sitePiece('base', [0, 0, 0]))
        for (let i = 0; i < n; i++) c.add(sitePiece('mast', [0, 1.1 + i * 4, 0]))
        const top = sitePiece('top', [0, 1.1 + n * 4, 0])
        top.rotation.y = Math.PI // 지브가 스탠드(−Z) 쪽으로
        c.add(top)
        return c
      }
      const mast = shadowy(new THREE.Mesh(unit, craneMat))
      mast.scale.set(1.4, h, 1.4)
      mast.position.y = h / 2
      const jib = shadowy(new THREE.Mesh(unit, craneMat))
      jib.scale.set(1, 1, 34)
      jib.position.set(0, h, -10)
      const cab = shadowy(new THREE.Mesh(unit, craneMat))
      cab.scale.set(2.4, 2, 2.4)
      cab.position.set(0, h - 1.6, 0)
      c.add(mast, jib, cab)
      return c
    }

    const SP = P?.stand || null // Blender 스탠드 모듈 (한 칸 폭 8)
    const bays = [] // { mod, side, m }
    for (const [side, , kind] of SIDES) {
      const st = model.stands[side] || { tiers: 1, roof: false }
      const L = STAND_LEN[kind]
      const grp = new THREE.Group()
      grp.userData.side = side
      const off = (kind === 'long' ? PITCH_W : PITCH_L) / 2 + GAP[kind]
      if (side === 'S') grp.position.z = off
      if (side === 'N') { grp.position.z = -off; grp.rotation.y = Math.PI }
      if (side === 'E') { grp.position.x = off; grp.rotation.y = Math.PI / 2 }
      if (side === 'W') { grp.position.x = -off; grp.rotation.y = -Math.PI / 2 }
      grp.updateMatrixWorld(true)
      const nb = Math.max(1, Math.round(L / 8))
      const addBays = (mod) => {
        if (!SP?.[mod]) return false
        for (let i = 0; i < nb; i++) {
          const m = new THREE.Matrix4().compose(new THREE.Vector3(-L / 2 + (i + 0.5) * (L / nb), 0, 0), new THREE.Quaternion(), new THREE.Vector3(L / nb / 8, 1, 1))
          m.premultiply(grp.matrixWorld)
          bays.push({ mod: typeof mod === 'function' ? mod(i) : mod, side, m })
        }
        return true
      }
      const mat = track(new THREE.MeshStandardMaterial({ color: '#d4d4d0', map: concreteTex, roughness: 0.92 }))
      standMats[side] = mat
      // 한 층씩: 계단 + 앞 난간(구단 색) + 뒤 외벽
      let topY = 0
      let depth = 0
      for (let t = 0; t < st.tiers; t++) {
        const rows = tierRows(t)
        const geo = track(new THREE.BoxGeometry(L, 1, ROW_D))
        const modTier = SP ? (t === 0 ? 'tier0' : `tier${t}`) : null
        if (SP && SP[modTier]) {
          // 출입구 있는 칸을 한 칸 건너 하나씩
          for (let i = 0; i < nb; i++) {
            const m = new THREE.Matrix4().compose(new THREE.Vector3(-L / 2 + (i + 0.5) * (L / nb), 0, 0), new THREE.Quaternion(), new THREE.Vector3(L / nb / 8, 1, 1))
            m.premultiply(grp.matrixWorld)
            bays.push({ mod: t === 0 && i % 3 === 1 && SP.tier0_vom ? 'tier0_vom' : modTier, side, m })
          }
        }
        for (const r of rows) {
          const h = r.y - r.base
          if (!(SP && SP[modTier])) {
            const step = shadowy(new THREE.Mesh(geo, mat))
            step.scale.y = h
            step.position.set(0, r.base + h / 2, r.v)
            step.userData.side = side
            grp.add(step)
            pickables.push(step)
          }
          // 좌석: 길이 방향으로 1.5마다 (가운데 계단 통로 두 줄은 비운다)
          const n = Math.floor(L / 1.5)
          for (let i = 0; i < n; i++) {
            if (i % 18 === 9) continue
            const u = -L / 2 + (i + 0.5) * (L / n)
            const k = hash(seed + seatsAll.length * 7.13)
            const full = k < rate
            const m = new THREE.Matrix4()
            const shirt = shirts[Math.floor(hash(seed + seatsAll.length * 3.7) * shirts.length)]
            if (P) {
              // Blender 의자 + (찼으면) 앉은 사람
              m.compose(new THREE.Vector3(u, r.y, r.v + 0.2), new THREE.Quaternion(), new THREE.Vector3(SEAT_K, SEAT_K, SEAT_K))
              m.premultiply(grp.matrixWorld)
              seatsAll.push({ side, m, c: seatColor })
              if (full) {
                const n2 = seatsAll.length
                fansAll.push({ side, m, c: shirt, k: SKIN[Math.floor(hash(seed + n2 * 5.1) * SKIN.length)], h: HAIR[Math.floor(hash(seed + n2 * 9.3) * HAIR.length)] })
              }
              continue
            }
            if (full) m.compose(new THREE.Vector3(u, r.y + 0.72, r.v + 0.1), new THREE.Quaternion(), new THREE.Vector3(0.9, 1.35, 0.62))
            else m.compose(new THREE.Vector3(u, r.y + 0.32, r.v + 0.3), new THREE.Quaternion(), new THREE.Vector3(1.15, 0.6, 0.75))
            m.premultiply(grp.matrixWorld)
            seatsAll.push({ side, m, c: full ? shirt : seatColor })
          }
        }
        // 앞 난간: 아래층은 낮은 벽, 위층은 구단 색 띠
        const r0 = rows[0]
        const last = rows.at(-1)
        topY = last.y + 1.4
        depth = last.v + ROW_D
        if (SP && SP[modTier]) continue
        const fasc = shadowy(new THREE.Mesh(unit, t ? accentMat : mat))
        fasc.scale.set(L, t ? 1.5 : 1.1, 0.35)
        fasc.position.set(0, t ? r0.base + 0.1 : 0.55, r0.v - ROW_D / 2 - 0.18)
        grp.add(fasc)
        // 뒤 외벽 (바깥 면만 외벽 무늬)
        const wall = shadowy(new THREE.Mesh(unit, [mat, mat, mat, mat, facadeMats[kind], mat]))
        wall.scale.set(L, topY + 0.6, 1.2)
        wall.position.set(0, (topY + 0.6) / 2 - 0.6, depth + 0.6)
        wall.userData.side = side
        grp.add(wall)
        pickables.push(wall)
      }
      // Blender 외벽: 맨 위층 높이에 맞는 한 벌만 (아래층 벽을 덮는다)
      if (st.tiers) addBays(`wall${st.tiers}`)
      if (st.tiers === 0) {
        // 아직 스탠드가 없는 빈 땅: 잔디 둔덕 + 임시 펜스
        const bank = shadowy(new THREE.Mesh(unit, track(new THREE.MeshStandardMaterial({ color: '#56693f', roughness: 1 }))))
        bank.scale.set(L, 1.2, 10)
        bank.position.set(0, 0.6, 5)
        bank.userData.side = side
        grp.add(bank)
        pickables.push(bank)
        const fence = new THREE.Mesh(unit, steelMat)
        fence.scale.set(L, 1.6, 0.08)
        fence.position.set(0, 2, 0)
        grp.add(fence)
      }
      for (const s of st.tiers ? [-1, 1] : []) {
        const w = shadowy(new THREE.Mesh(unit, mat))
        w.scale.set(1, topY + 0.6, depth + 1.2)
        w.position.set(s * (L / 2 + 0.5), (topY + 0.6) / 2 - 0.6, (depth + 1.2) / 2)
        grp.add(w)
      }
      // 지붕: 금속판 + 앞 끝 구단 색 테 + 위로 올라온 트러스 + 뒤 기둥
      const blenderRoof = st.roof && st.tiers && addBays(`roof${st.tiers}`)
      if (st.roof) {
        const ry = topY + 5
        const span = depth + 6
        if (blenderRoof) { /* 지붕판·테두리·트러스·기둥은 Blender 모듈이 그린다 */ } else {
        const roof = shadowy(new THREE.Mesh(unit, roofMat))
        roof.scale.set(L + 2, 0.4, span)
        roof.position.set(0, ry, span / 2 - 4)
        roof.rotation.x = -0.06
        grp.add(roof)
        const edge = shadowy(new THREE.Mesh(unit, accentMat))
        edge.scale.set(L + 2.2, 1.1, 0.5)
        edge.position.set(0, ry - 0.25 + Math.sin(0.06) * (span / 2), -4)
        grp.add(edge)
        }
        if (night) {
          const strip = new THREE.Mesh(unit, roofLightMat)
          strip.scale.set(L, 0.12, 0.3)
          strip.position.set(0, ry - 0.95 + Math.sin(0.06) * (span / 2), -3.6)
          grp.add(strip)
        }
        const beamGeo = track(new THREE.CylinderGeometry(0.35, 0.45, ry, 10))
        for (let x = -L / 2 + 4; !blenderRoof && x <= L / 2 - 3; x += 18) {
          const b = shadowy(new THREE.Mesh(beamGeo, steelMat))
          b.position.set(x, ry / 2, depth + 1.6)
          grp.add(b)
          // 트러스: 지붕 위로 비스듬히
          const tr = shadowy(new THREE.Mesh(unit, steelMat))
          tr.scale.set(0.45, 0.45, span * 0.95)
          tr.position.set(x, ry + 2.2, span / 2 - 4)
          tr.rotation.x = 0.12
          grp.add(tr)
          const post = shadowy(new THREE.Mesh(unit, steelMat))
          post.scale.set(0.4, 4.6, 0.4)
          post.position.set(x, ry + 2, depth + 1.6)
          grp.add(post)
        }
        // 지붕 위 깃발: 팬 민심이 높을수록 많이
        if (fans >= 60) {
          const flagGeo = track(new THREE.PlaneGeometry(2.6, 1.6))
          const fA = track(new THREE.MeshStandardMaterial({ color: cBase, side: THREE.DoubleSide, roughness: 0.9 }))
          const fB = track(new THREE.MeshStandardMaterial({ color: cAlt, side: THREE.DoubleSide, roughness: 0.9 }))
          const every = fans >= 85 ? 8 : fans >= 70 ? 14 : 24
          for (let x = -L / 2 + 5, i = 0; x <= L / 2 - 5; x += every, i++) {
            const fg = new THREE.Group()
            const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.06, 3, 4)), steelMat)
            pole.position.y = 1.5
            const fl = new THREE.Mesh(flagGeo, i % 2 ? fA : fB)
            fl.position.set(1.3, 2.2, 0)
            fg.add(pole, fl)
            fg.position.set(x, ry + 4.4, depth + 1.6)
            grp.add(fg)
            flagGroups.push(fl)
          }
        }
      }
      // 팬 시위: 민심이 아주 낮으면 골대 뒤 스탠드 앞에 현수막
      if (fans < 20 && kind === 'end') {
        const ban = new THREE.Mesh(track(new THREE.PlaneGeometry(30, 3.4)), track(new THREE.MeshBasicMaterial({ map: track(textTexture(['구단주 퇴진!'], { w: 768, h: 96, bg: '#f4f4f4', fg: '#c1121f', size: 64 })), side: THREE.DoubleSide })))
        ban.position.set(0, 2.2, -0.2)
        ban.rotation.y = Math.PI
        grp.add(ban)
      }
      // 공사 미리보기: 완공되면 생길 모습을 파란 유령으로
      if (ghost && ghost.side === side) {
        if (ghost.kind === 'tier') {
          const rows = tierRows(st.tiers)
          const last = rows.at(-1)
          const h = last.y + 1.4
          const gh = new THREE.Mesh(unit, ghostMat)
          gh.scale.set(L, h - (st.tiers ? rows[0].base : 0), last.v + ROW_D - rows[0].v + 1.2)
          gh.position.set(0, (h + (st.tiers ? rows[0].base : 0)) / 2, (last.v + ROW_D + rows[0].v + 1.2) / 2)
          grp.add(gh)
        }
        if (ghost.kind === 'roof') {
          const gr = new THREE.Mesh(unit, ghostMat)
          gr.scale.set(L + 2, 0.6, depth + 6)
          gr.position.set(0, topY + 5, (depth + 6) / 2 - 4)
          grp.add(gr)
        }
      }
      // 공사 중: 새 층 자리에 비계(주황 반투명) + 크레인
      for (const w of (model.works || []).filter((x) => x.side === side)) {
        if (w.kind === 'tier') {
          const rows = tierRows(st.tiers)
          const last = rows.at(-1)
          const h = last.y + 1.4
          if (SITE) {
            // 새 층 뒤쪽 바깥면에 비계 칸(폭 8 · 높이 4)을 쌓고, 공사 부피는 옅은 그물색으로
            const nx = Math.max(1, Math.round(L / 8))
            const ny = Math.max(1, Math.ceil(h / 4))
            const zb = last.v + ROW_D + 0.7
            for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) grp.add(sitePiece('scaf', [(i - (nx - 1) / 2) * (L / nx), j * 4, zb], [L / nx / 8, 1, 1]))
            const vol = new THREE.Mesh(unit, siteMats.net)
            vol.scale.set(L, h, last.v + ROW_D)
            vol.position.set(0, h / 2, (last.v + ROW_D) / 2)
            grp.add(vol)
          } else {
            const sc = new THREE.Mesh(unit, scaffoldMat)
            sc.scale.set(L, h, last.v + ROW_D)
            sc.position.set(0, h / 2, (last.v + ROW_D) / 2)
            grp.add(sc)
          }
        }
        const crane = makeCrane(Math.max(30, topY + 22))
        crane.position.set(L / 2 - 10, 0, Math.max(depth, 6) + 8)
        grp.add(crane)
      }
      grp.userData.top = topY
      scene.add(grp)
    }
    // Blender 스탠드 모듈: (모듈, 재질)마다 InstancedMesh 하나
    const concreteIMs = []
    if (SP && bays.length) {
      const glassMat = night ? track(new THREE.MeshBasicMaterial({ color: '#ffd9a0' })) : track(new THREE.MeshStandardMaterial({ color: '#4d6274', roughness: 0.1, metalness: 0.5 }))
      const MAT = {
        concrete: track(new THREE.MeshStandardMaterial({ color: '#ffffff', map: concreteTex, roughness: 0.92 })),
        accent: accentMat,
        glass: glassMat,
        void: track(new THREE.MeshStandardMaterial({ color: '#141519', roughness: 1 })),
        steel: track(new THREE.MeshStandardMaterial({ color: '#9aa3ae', roughness: 0.35, metalness: 0.75, side: THREE.DoubleSide })),
        trim: track(new THREE.MeshStandardMaterial({ color: '#efeee9', roughness: 0.7 })),
        roof: roofMat,
      }
      const byMod = {}
      for (const b of bays) (byMod[b.mod] ||= []).push(b)
      const base = new THREE.Color('#d4d4d0')
      for (const [mod, list] of Object.entries(byMod)) {
        for (const [mname, geo] of Object.entries(SP[mod] || {})) {
          if (mname === '__box') continue
          const im = new THREE.InstancedMesh(geo, MAT[mname] || MAT.concrete, list.length)
          list.forEach((b, i) => { im.setMatrixAt(i, b.m); if (mname === 'concrete') im.setColorAt(i, base) })
          im.instanceMatrix.needsUpdate = true
          im.userData.sides = list.map((b) => b.side)
          im.castShadow = true
          im.receiveShadow = true
          scene.add(im)
          instancedStand.push(im)
          if (mname === 'concrete') concreteIMs.push(im)
          if (mname !== 'steel') pickables.push(im)
        }
      }
    }
    // 관중석: 한 번에 그린다 (수천 개)
    const instanced = []
    const many = (geo, list, mat, colorOf) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
      im.count = list.length
      list.forEach((s, i) => { im.setMatrixAt(i, s.m); if (colorOf) im.setColorAt(i, colorOf(s)) })
      im.instanceMatrix.needsUpdate = true
      if (im.instanceColor) im.instanceColor.needsUpdate = true
      im.userData.sides = list.map((s) => s.side)
      im.receiveShadow = true
      scene.add(im)
      instanced.push(im)
      return im
    }
    const seatMesh = many(P ? P.seat.seat : unit, seatsAll, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: P ? 0.45 : 0.75 })), (s) => s.c)
    pickables.push(seatMesh)
    if (P) {
      const cloth = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }))
      pickables.push(many(P.fan.shirt, fansAll, cloth, (s) => s.c))
      many(P.fan.skin, fansAll, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })), (s) => s.k)
      many(P.fan.hair, fansAll, cloth, (s) => s.h)
    }

    if ((model.works || []).some((w) => !w.side)) {
      const c = makeCrane(40)
      c.position.set(-(PITCH_L / 2 + 30), 0, PITCH_W / 2 + 26)
      c.rotation.y = Math.PI / 4
      scene.add(c)
    }
    if (ghost?.kind === 'lights') {
      for (const [sx, sz] of model.lights >= 2 ? [[1, -1], [-1, 1]] : [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const t = new THREE.Mesh(track(new THREE.CylinderGeometry(0.8, 1.3, 46, 8)), ghostMat)
        t.position.set(sx * (PITCH_L / 2 + 22), 23, sz * (PITCH_W / 2 + 22))
        scene.add(t)
      }
    }
    if (ghost?.kind === 'screen') {
      const wTop = (model.stands.W?.tiers || 1) * (ROWS * ROW_H + 3.2) + 8
      const g = new THREE.Mesh(unit, ghostMat)
      g.scale.set(0.8, 6.5, 22)
      g.position.set(-(PITCH_L / 2 + GAP.end) - 4, wTop, 0)
      scene.add(g)
    }
    // ── 조명탑 (모서리): 가늘어지는 철탑 + 램프 격자 머리 ──
    const lights = []
    const lampTex = lampTexture(track)
    const lampMat = track(new THREE.MeshStandardMaterial({ map: lampTex, emissive: '#fff6dc', emissiveMap: lampTex, emissiveIntensity: night ? 6 : 0.15, roughness: 0.4 }))
    const lampBulb = track(new THREE.MeshStandardMaterial({ color: '#f4f1e6', emissive: '#fff6dc', emissiveIntensity: night ? 7 : 0.25, roughness: 0.3 }))
    const towerSpots = model.lights >= 4 ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, -1], [1, 1]]
    for (const [sx, sz] of towerSpots) {
      const x = sx * (PITCH_L / 2 + 22)
      const z = sz * (PITCH_W / 2 + 22)
      if (P) {
        // Blender 철골 조명탑: 램프 판이 경기장 가운데를 보게 돌린다
        const ft = new THREE.Group()
        ft.add(shadowy(new THREE.Mesh(P.floodlight.steel, steelMat)), new THREE.Mesh(P.floodlight.lamp, lampBulb))
        ft.position.set(x, 0, z)
        ft.lookAt(0, 0, 0)
        scene.add(ft)
      } else {
        const tower = shadowy(new THREE.Mesh(track(new THREE.CylinderGeometry(0.5, 1.3, 46, 6)), steelMat))
        tower.position.set(x, 23, z)
        const head = new THREE.Group()
        const frame = shadowy(new THREE.Mesh(unit, steelMat))
        frame.scale.set(8, 4.4, 0.7)
        const lamp = new THREE.Mesh(track(new THREE.PlaneGeometry(7.4, 3.8)), lampMat)
        lamp.position.z = 0.36
        head.add(frame, lamp)
        head.position.set(x, 47, z)
        head.lookAt(0, 0, 0)
        scene.add(tower, head)
      }
      if (night) {
        const sp = new THREE.SpotLight('#fff4d6', 2600, 360, 0.62, 0.55, 1.5)
        sp.position.set(x, 47, z)
        sp.target.position.set(-x * 0.25, 0, -z * 0.25)
        scene.add(sp, sp.target)
        lights.push(sp)
      }
    }
    if (night) {
      // 경기장 안이 환하게 (조명탑 여러 개가 겹친 느낌)
      const fill = new THREE.PointLight('#fff2d8', 5200, 260, 1.6)
      fill.position.set(0, 60, 0)
      scene.add(fill)
      lights.push(fill)
    }
    // ── 전광판 (서쪽 골대 뒤 위) ──
    if (model.screen) {
      const wTop = (model.stands.W?.tiers || 1) * (ROWS * ROW_H + 3.2) + 8
      const scr = new THREE.Mesh(track(new THREE.PlaneGeometry(22, 6.5)), track(new THREE.MeshBasicMaterial({ map: track(textTexture([name || '홈구장', cap ? `수용 ${cap.toLocaleString()}명` : ''], { size: 40 })) })))
      scr.position.set(-(PITCH_L / 2 + GAP.end) - 4, wTop, 0)
      scr.rotation.y = Math.PI / 2
      const frame = shadowy(new THREE.Mesh(unit, track(new THREE.MeshStandardMaterial({ color: '#15161b', roughness: 0.6 }))))
      frame.scale.set(0.8, 7.3, 22.8)
      frame.position.set(-(PITCH_L / 2 + GAP.end) - 4.45, wTop, 0)
      scene.add(scr, frame)
    }

    // ── 화면 그리기: 밤엔 블룸으로 조명이 번진다 ──
    let composer = null
    let bloom = null
    if (night) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
      composer = new EffectComposer(renderer, rt)
      composer.addPass(new RenderPass(scene, camera))
      bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.88)
      composer.addPass(bloom)
      composer.addPass(new OutputPass())
    }

    // ── 조작 ──
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.copy(TARGET)
    controls.enableDamping = true
    controls.minDistance = 45
    controls.maxDistance = 420
    controls.maxPolarAngle = Math.PI * 0.46
    controls.autoRotate = false
    controls.autoRotateSpeed = 0.5
    controls.enablePan = false
    let intro = view.current ? null : { t0: performance.now(), from: null, to: null }
    controls.addEventListener('start', () => { controls.autoRotate = false; touched = true; intro = null })

    // 누르면(끌지 않고) 그 스탠드 선택
    const ray = new THREE.Raycaster()
    let down = null
    const onDown = (e) => { down = [e.clientX, e.clientY] }
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return
      const r = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
      const hit = ray.intersectObjects(pickables, false)[0]
      let side = hit ? (hit.object.userData.sides ? hit.object.userData.sides[hit.instanceId] : hit.object.userData.side) : null
      if (!hit) {
        // 폰에선 스탠드가 작다: 스탠드 둘레 땅을 눌러도 가장 가까운 스탠드로 (잔디 위는 선택 해제)
        const p = new THREE.Vector3()
        if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) {
          const ax = Math.abs(p.x) / (PITCH_L / 2)
          const az = Math.abs(p.z) / (PITCH_W / 2)
          const inPitch = ax <= 1.02 && az <= 1.02
          const near = Math.abs(p.x) < PITCH_L / 2 + 48 && Math.abs(p.z) < PITCH_W / 2 + 48
          if (!inPitch && near) side = az > ax ? (p.z > 0 ? 'S' : 'N') : (p.x > 0 ? 'E' : 'W')
        }
      }
      onPickRef.current?.(side || null)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    const fitPos = (aspect) => DIR.clone().multiplyScalar(fitDist(aspect)).add(TARGET)
    const size = () => {
      const w = el.clientWidth || 300
      const h = el.clientHeight || 260
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      composer?.setSize(w, h)
      composer?.setPixelRatio(renderer.getPixelRatio())
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      // 아직 손대지 않았으면 화면 비율에 맞춰 다시 맞춘다
      if (intro) { intro.to = fitPos(w / h); intro.from = intro.from || intro.to.clone().sub(TARGET).multiplyScalar(2.1).add(new THREE.Vector3(0, 90, 0)).add(TARGET) }
      else if (!touched) camera.position.copy(fitPos(w / h))
      controls.maxDistance = Math.max(240, fitDist(w / h) * 1.6)
    }
    size()
    if (intro) camera.position.copy(intro.from)
    const ro = new ResizeObserver(size)
    ro.observe(el)

    let raf = 0
    const clock = new THREE.Clock()
    const ease = (x) => 1 - (1 - x) ** 3
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const t = clock.getElapsedTime()
      // 처음 열 때: 하늘에서 경기장으로 내려오며 다가간다
      if (intro) {
        const k = Math.min(1, (performance.now() - intro.t0) / 2200)
        camera.position.lerpVectors(intro.from, intro.to, ease(k))
        if (k >= 1) { intro = null; controls.autoRotate = true }
      }
      flagGroups.forEach((f, i) => { f.rotation.y = Math.sin(t * 3 + i) * 0.35 })
      controls.update()
      if (composer) composer.render()
      else renderer.render(scene, camera)
    }
    loop()

    api.current = {
      highlight(side) {
        for (const [k, m] of Object.entries(standMats)) m.color.set(k === side ? '#c9b8ff' : '#d4d4d0')
        const on = new THREE.Color('#c9b8ff')
        const off = new THREE.Color('#d4d4d0')
        for (const im of concreteIMs) { im.userData.sides.forEach((sd, i) => im.setColorAt(i, sd === side ? on : off)); im.instanceColor.needsUpdate = true }
      },
    }

    return () => {
      view.current = { pos: camera.position.clone() }
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      instanced.forEach((im) => im.dispose())
      instancedStand.forEach((im) => im.dispose())
      disposables.forEach((d) => d.dispose?.())
      lights.forEach((l) => l.dispose?.())
      envRT.dispose()
      bloom?.dispose()
      composer?.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      api.current = null
    }
  }, [parts, JSON.stringify(model), Math.round(rate * 100), color, color2, name, cap, Math.round(fans / 5), night, ghost?.key])

  useEffect(() => { api.current?.highlight(selected) })

  return <div ref={box} className="std3d-canvas">{parts === null && <p className="std-loading-msg">경기장 모형 불러오는 중…</p>}</div>
}
