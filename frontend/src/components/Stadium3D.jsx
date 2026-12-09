// 홈구장 3D 보기 (three.js) — 손가락으로 돌리고(드래그) 확대(핀치·휠), 스탠드를 누르면 정보.
// 게임 숫자와 이어진 것만 그린다: 스탠드 층·지붕(구단 구성), 관중석 채움(예상 관중률), 깃발(팬 민심 높음)·시위 현수막(민심 낮음).
// 이 파일은 구단 화면에서 필요할 때만 불러온다(three.js가 크다).
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { SIDES } from '../game/stadium.js'
import { buildSurroundings, glowSprite } from './stadiumEnv.js'

const PITCH_L = 105
const PITCH_W = 68
const ROWS = 7 // 한 층의 줄 수
const ROW_D = 1.6 // 줄 깊이
const ROW_H = 0.95 // 줄 높이
const STAND_LEN = { long: 112, end: 76 }
const GAP = { long: 7, end: 8 } // 터치라인·골라인에서 첫 줄까지

// 같은 구단은 늘 같은 자리에 같은 관중 (새로고침해도 그대로)
const hash = (n) => { let t = (n + 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

/** 잔디 텍스처: 줄무늬 + 라인 */
function pitchTexture() {
  const c = document.createElement('canvas')
  c.width = 1050
  c.height = 680
  const g = c.getContext('2d')
  for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#2f7d32' : '#358a38'; g.fillRect((i * 1050) / 14, 0, 1050 / 14 + 1, 680) }
  g.strokeStyle = 'rgba(255,255,255,.92)'
  g.lineWidth = 4
  g.strokeRect(10, 10, 1030, 660)
  g.beginPath(); g.moveTo(525, 10); g.lineTo(525, 670); g.stroke()
  g.beginPath(); g.arc(525, 340, 91.5, 0, Math.PI * 2); g.stroke()
  for (const s of [0, 1]) {
    const x = s ? 1040 : 10
    const d = s ? -1 : 1
    g.strokeRect(Math.min(x, x + d * 165), 340 - 201.5, 165, 403)
    g.strokeRect(Math.min(x, x + d * 55), 340 - 91.5, 55, 183)
    g.beginPath(); g.arc(x + d * 110, 340, 91.5, d > 0 ? -0.93 : Math.PI - 0.93, d > 0 ? 0.93 : Math.PI + 0.93); g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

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

export default function Stadium3D({ ghost = null, model, rate = 0.8, color = '#7c5cff', color2 = '#ffffff', name = '', cap = 0, fans = 60, night = false, selected = null, onPick }) {
  const box = useRef(null)
  const api = useRef(null)
  const view = useRef(null) // 다시 그려도(공사·미리보기) 보던 시점 유지
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick

  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' })
    } catch {
      el.innerHTML = '<p class="small muted" style="padding:16px">이 기기에서는 3D 보기를 쓸 수 없습니다.</p>'
      return undefined
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, 1, 1, 2400)
    // 화면 비율에 맞춰 경기장 전체가 꽉 차게 (가로로 긴 PC·세로로 긴 폰 모두)
    const DIR = new THREE.Vector3(-0.6, 0.42, 0.68).normalize()
    const fitDist = (aspect) => {
      const v = THREE.MathUtils.degToRad(camera.fov)
      const h = 2 * Math.atan(Math.tan(v / 2) * aspect)
      return (aspect < 1.5 ? 78 : 70) / Math.sin(Math.min(v, h) / 2)
    }
    let touched = !!view.current
    if (view.current) camera.position.copy(view.current.pos)

    // 빛: 낮엔 해, 밤엔 조명탑
    scene.add(new THREE.HemisphereLight(night ? '#5a6aa8' : '#dbeeff', night ? '#1a1d26' : '#4a5a3a', night ? 1.05 : 1.1))
    const sun = new THREE.DirectionalLight('#fff6e0', night ? 0.15 : 1.6)
    sun.position.set(-80, 140, 60)
    scene.add(sun)

    const disposables = []
    const track = (x) => { disposables.push(x); return x }

    // 하늘·땅·광장·주차장·도로·나무·도시
    let seed0 = 7
    for (const c of String(name)) seed0 = (seed0 * 31 + c.charCodeAt(0)) >>> 0
    const disposeEnv = buildSurroundings(scene, { night, seed: seed0, track })
    const apron = new THREE.Mesh(track(new THREE.PlaneGeometry(PITCH_L + 2 * GAP.end, PITCH_W + 2 * GAP.long)), track(new THREE.MeshLambertMaterial({ color: '#2a6b2d' })))
    apron.rotation.x = -Math.PI / 2
    apron.position.y = 0
    scene.add(apron)
    const pitchTex = track(pitchTexture())
    const pitch = new THREE.Mesh(track(new THREE.PlaneGeometry(PITCH_L, PITCH_W)), track(new THREE.MeshLambertMaterial({ map: pitchTex })))
    pitch.rotation.x = -Math.PI / 2
    pitch.position.y = 0.02
    scene.add(pitch)
    // 골대
    const goalMat = track(new THREE.MeshLambertMaterial({ color: '#ffffff' }))
    for (const s of [-1, 1]) {
      const g = new THREE.Group()
      const post = track(new THREE.CylinderGeometry(0.12, 0.12, 2.44, 8))
      for (const z of [-3.66, 3.66]) { const m = new THREE.Mesh(post, goalMat); m.position.set(0, 1.22, z); g.add(m) }
      const bar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.12, 7.32, 8)), goalMat)
      bar.rotation.x = Math.PI / 2
      bar.position.y = 2.44
      g.add(bar)
      g.position.x = s * PITCH_L / 2
      scene.add(g)
    }

    // ── 스탠드 ──
    const cBase = new THREE.Color(color)
    const cAlt = new THREE.Color(color2)
    const seatEmpty = cBase.clone().lerp(new THREE.Color('#8d939c'), 0.78) // 빈 좌석은 회색빛 (사람이 찬 자리와 구분)
    const shirts = [cBase, cBase, cBase, cAlt, new THREE.Color('#e8e8e8'), new THREE.Color('#222831'), new THREE.Color('#c9a27a')]
    const unit = track(new THREE.BoxGeometry(1, 1, 1))
    const seatsAll = [] // { side, m: Matrix4, c: Color }
    const stepsAll = []
    const pickables = []
    const standMats = {}
    const roofMat = track(new THREE.MeshLambertMaterial({ color: '#d9dde3', transparent: true, opacity: 0.3, side: THREE.DoubleSide }))
    const steelMat = track(new THREE.MeshLambertMaterial({ color: '#8b93a1' }))
    const flagGroups = []
    const scaffoldMat = track(new THREE.MeshLambertMaterial({ color: '#f59e0b', transparent: true, opacity: 0.45 }))
    const ghostMat = track(new THREE.MeshLambertMaterial({ color: '#60a5fa', transparent: true, opacity: 0.42, emissive: '#1d4ed8', emissiveIntensity: 0.35, depthWrite: false }))
    const craneMat = track(new THREE.MeshLambertMaterial({ color: '#facc15' }))
    const makeCrane = (h) => {
      const c = new THREE.Group()
      const mast = new THREE.Mesh(unit, craneMat)
      mast.scale.set(1.4, h, 1.4)
      mast.position.y = h / 2
      const jib = new THREE.Mesh(unit, craneMat)
      jib.scale.set(1, 1, 34)
      jib.position.set(0, h, -10)
      const cab = new THREE.Mesh(unit, craneMat)
      cab.scale.set(2.4, 2, 2.4)
      cab.position.set(0, h - 1.6, 0)
      c.add(mast, jib, cab)
      return c
    }
    let seed = 1
    for (const c of String(name)) seed = (seed * 31 + c.charCodeAt(0)) >>> 0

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
      const mat = track(new THREE.MeshLambertMaterial({ color: '#b9bec7' }))
      standMats[side] = mat
      // 한 층씩: 계단 + 뒤 벽
      let topY = 0
      let depth = 0
      for (let t = 0; t < st.tiers; t++) {
        const rows = tierRows(t)
        const geo = track(new THREE.BoxGeometry(L, 1, ROW_D))
        for (const r of rows) {
          const h = r.y - r.base
          const step = new THREE.Mesh(geo, mat)
          step.scale.y = h
          step.position.set(0, r.base + h / 2, r.v)
          step.userData.side = side
          grp.add(step)
          pickables.push(step)
          // 좌석: 길이 방향으로 1.5마다
          const n = Math.floor(L / 1.5)
          for (let i = 0; i < n; i++) {
            const u = -L / 2 + (i + 0.5) * (L / n)
            const k = hash(seed + seatsAll.length * 7.13)
            const full = k < rate
            const m = new THREE.Matrix4()
            if (full) m.compose(new THREE.Vector3(u, r.y + 0.7, r.v + 0.1), new THREE.Quaternion(), new THREE.Vector3(0.95, 1.35, 0.7))
            else m.compose(new THREE.Vector3(u, r.y + 0.3, r.v + 0.25), new THREE.Quaternion(), new THREE.Vector3(1.1, 0.55, 0.7))
            m.premultiply(grp.matrixWorld)
            seatsAll.push({ side, m, c: full ? shirts[Math.floor(hash(seed + seatsAll.length * 3.7) * shirts.length)] : seatEmpty })
          }
        }
        const last = rows.at(-1)
        topY = last.y + 1.4
        depth = last.v + ROW_D
        // 뒤 벽 (층 높이만큼)
        const wall = new THREE.Mesh(unit, mat)
        wall.scale.set(L, topY, 1.2)
        wall.position.set(0, topY / 2, depth + 0.6)
        wall.userData.side = side
        grp.add(wall)
        pickables.push(wall)
      }
      // 옆 벽 (끝을 막는다)
      if (st.tiers === 0) {
        // 아직 스탠드가 없는 빈 땅: 흙 둔덕
        const bank = new THREE.Mesh(unit, track(new THREE.MeshLambertMaterial({ color: '#5b6b45' })))
        bank.scale.set(L, 1.2, 10)
        bank.position.set(0, 0.6, 5)
        bank.userData.side = side
        grp.add(bank)
        pickables.push(bank)
      }
      for (const s of st.tiers ? [-1, 1] : []) {
        const w = new THREE.Mesh(unit, mat)
        w.scale.set(1, topY, depth + 1.2)
        w.position.set(s * (L / 2 + 0.5), topY / 2, (depth + 1.2) / 2)
        grp.add(w)
      }
      // 지붕: 반투명 판 + 기둥
      if (st.roof) {
        const ry = topY + 5
        const roof = new THREE.Mesh(unit, roofMat)
        roof.scale.set(L + 2, 0.5, depth + 5)
        roof.position.set(0, ry, (depth + 5) / 2 - 3)
        roof.rotation.x = -0.05
        grp.add(roof)
        const beamGeo = track(new THREE.CylinderGeometry(0.35, 0.45, ry, 8))
        for (let x = -L / 2 + 4; x <= L / 2 - 3; x += 18) {
          const b = new THREE.Mesh(beamGeo, steelMat)
          b.position.set(x, ry / 2, depth + 1.6)
          grp.add(b)
        }
        // 지붕 앞 끝 깃발: 팬 민심이 높을수록 많이
        if (fans >= 60) {
          const flagGeo = track(new THREE.PlaneGeometry(2.6, 1.6))
          const every = fans >= 85 ? 8 : fans >= 70 ? 14 : 24
          for (let x = -L / 2 + 5; x <= L / 2 - 5; x += every) {
            const fg = new THREE.Group()
            const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.06, 3, 4)), steelMat)
            pole.position.y = 1.5
            const fl = new THREE.Mesh(flagGeo, track(new THREE.MeshLambertMaterial({ color: (x / every) % 2 ? cBase : cAlt, side: THREE.DoubleSide })))
            fl.position.set(1.3, 2.2, 0)
            fg.add(pole, fl)
            fg.position.set(x, ry + 0.3, depth + 1.6) // 지붕 뒤쪽 끝(경기장 테두리)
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
          gr.scale.set(L + 2, 0.6, depth + 5)
          gr.position.set(0, topY + 5, (depth + 5) / 2 - 3)
          grp.add(gr)
        }
      }
      // 공사 중: 새 층 자리에 비계(주황 반투명) + 크레인
      for (const w of (model.works || []).filter((x) => x.side === side)) {
        if (w.kind === 'tier') {
          const rows = tierRows(st.tiers)
          const last = rows.at(-1)
          const h = last.y + 1.4
          const sc = new THREE.Mesh(unit, scaffoldMat)
          sc.scale.set(L, h, last.v + ROW_D)
          sc.position.set(0, h / 2, (last.v + ROW_D) / 2)
          grp.add(sc)
        }
        const crane = makeCrane(Math.max(30, topY + 22))
        crane.position.set(L / 2 - 10, 0, Math.max(depth, 6) + 8)
        grp.add(crane)
      }
      grp.userData.top = topY
      scene.add(grp)
    }
    // 관중석: 한 번에 그린다 (수천 개)
    const seatMesh = new THREE.InstancedMesh(unit, track(new THREE.MeshLambertMaterial({ color: '#ffffff' })), seatsAll.length)
    seatsAll.forEach((s, i) => { seatMesh.setMatrixAt(i, s.m); seatMesh.setColorAt(i, s.c) })
    seatMesh.instanceMatrix.needsUpdate = true
    if (seatMesh.instanceColor) seatMesh.instanceColor.needsUpdate = true
    seatMesh.userData.sides = seatsAll.map((s) => s.side)
    scene.add(seatMesh)
    pickables.push(seatMesh)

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
    // ── 조명탑 (모서리) ──
    const lights = []
    const glowMat = night ? glowSprite(track) : null
    const towerSpots = model.lights >= 4 ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, -1], [1, 1]]
    const headMat = track(new THREE.MeshStandardMaterial({ color: '#f5f7ff', emissive: night ? '#fff8d0' : '#000000', emissiveIntensity: night ? 2.2 : 0 }))
    for (const [sx, sz] of towerSpots) {
      const x = sx * (PITCH_L / 2 + 22)
      const z = sz * (PITCH_W / 2 + 22)
      const tower = new THREE.Mesh(track(new THREE.CylinderGeometry(0.6, 1.1, 46, 8)), steelMat)
      tower.position.set(x, 23, z)
      const head = new THREE.Mesh(unit, headMat)
      head.scale.set(7, 4, 0.8)
      head.position.set(x, 47, z)
      head.lookAt(0, 0, 0)
      scene.add(tower, head)
      if (night) {
        const glow = new THREE.Sprite(glowMat)
        glow.scale.set(26, 26, 1)
        glow.position.set(x, 47, z)
        scene.add(glow)
        const sp = new THREE.SpotLight('#fff4d6', 900, 320, 0.65, 0.5, 1.4)
        sp.position.set(x, 47, z)
        sp.target.position.set(-x * 0.2, 0, -z * 0.2)
        scene.add(sp, sp.target)
        lights.push(sp)
      }
    }
    // ── 전광판 (서쪽 골대 뒤 위) ──
    if (model.screen) {
      const wTop = (model.stands.W?.tiers || 1) * (ROWS * ROW_H + 3.2) + 8
      const scr = new THREE.Mesh(track(new THREE.PlaneGeometry(22, 6.5)), track(new THREE.MeshBasicMaterial({ map: track(textTexture([name || '홈구장', cap ? `수용 ${cap.toLocaleString()}명` : ''], { size: 40 })) })))
      scr.position.set(-(PITCH_L / 2 + GAP.end) - 4, wTop, 0)
      scr.rotation.y = Math.PI / 2
      scene.add(scr)
    }

    // ── 조작 ──
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, 4, 0)
    controls.enableDamping = true
    controls.minDistance = 45
    controls.maxDistance = 420
    controls.maxPolarAngle = Math.PI * 0.47
    controls.autoRotate = !view.current
    controls.autoRotateSpeed = 0.6
    controls.enablePan = false
    controls.addEventListener('start', () => { controls.autoRotate = false; touched = true })

    // 누르면(끌지 않고) 그 스탠드 선택
    const ray = new THREE.Raycaster()
    let down = null
    const onDown = (e) => { down = [e.clientX, e.clientY] }
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return
      const r = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
      const hit = ray.intersectObjects(pickables, false)[0]
      const side = hit ? (hit.object === seatMesh ? seatMesh.userData.sides[hit.instanceId] : hit.object.userData.side) : null
      onPickRef.current?.(side || null)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    const size = () => {
      const w = el.clientWidth || 300
      const h = el.clientHeight || 260
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      // 아직 손대지 않았으면 화면 비율에 맞춰 다시 맞춘다
      if (!touched) camera.position.copy(DIR.clone().multiplyScalar(fitDist(w / h)).add(new THREE.Vector3(0, 4, 0)))
      controls.maxDistance = Math.max(240, fitDist(w / h) * 1.6)
    }
    size()
    const ro = new ResizeObserver(size)
    ro.observe(el)

    let raf = 0
    const clock = new THREE.Clock()
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const t = clock.getElapsedTime()
      flagGroups.forEach((f, i) => { f.rotation.y = Math.sin(t * 3 + i) * 0.35 })
      controls.update()
      renderer.render(scene, camera)
    }
    loop()

    api.current = {
      highlight(side) { for (const [k, m] of Object.entries(standMats)) m.color.set(k === side ? '#c9b8ff' : '#b9bec7') },
    }

    return () => {
      view.current = { pos: camera.position.clone() }
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      disposeEnv()
      seatMesh.dispose()
      disposables.forEach((d) => d.dispose?.())
      lights.forEach((l) => l.dispose?.())
      renderer.dispose()
      renderer.domElement.remove()
      api.current = null
    }
  }, [JSON.stringify(model), Math.round(rate * 100), color, color2, name, cap, Math.round(fans / 5), night, ghost?.key])

  useEffect(() => { api.current?.highlight(selected) })

  return <div ref={box} className="std3d-canvas" />
}
