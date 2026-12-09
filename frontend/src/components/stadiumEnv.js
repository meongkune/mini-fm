// 홈구장 3D의 배경과 재질 텍스처.
// 방향: '건축 모형'처럼 차분하게 — 장난감 같은 상자 건물·원뿔 나무는 두지 않는다.
//  하늘은 그라데이션 돔, 땅은 지평선까지 안개로 사라지고, 멀리 도시 실루엣 띠 하나만 (밤엔 창문 불빛).
//  재질은 캔버스로 만든 콘크리트·잔디·외벽·광고판 텍스처 (내려받는 파일 없음).
import * as THREE from 'three'

export const rnd = (seed) => { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) | 0; let x = Math.imul(t ^ (t >>> 15), t | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296 } }

export const PAL = {
  day: { top: '#2f6fb8', mid: '#7fb0de', horizon: '#dfe8ee', ground: '#5f7449', plaza: '#b3afa6', skyline: '#9fb0c0', fog: '#d5e0e8' },
  night: { top: '#03050d', mid: '#0b1430', horizon: '#1c2748', ground: '#0d130d', plaza: '#2b2d31', skyline: '#121a30', fog: '#141c34' },
}

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')] }
const tex = (c, track, { repeat, srgb = true } = {}) => {
  const t = track(new THREE.CanvasTexture(c))
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat) }
  t.anisotropy = 8
  return t
}

/** 얼룩진 콘크리트 (회색 노이즈) */
export function concreteTexture(track, repeat = [6, 1]) {
  const [c, g] = canvas(256, 256)
  g.fillStyle = '#c9c7c2'
  g.fillRect(0, 0, 256, 256)
  const R = rnd(11)
  for (let i = 0; i < 2600; i++) { const v = 150 + R() * 80; g.fillStyle = `rgba(${v},${v},${v - 4},${0.08 + R() * 0.1})`; g.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3) }
  for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(90,90,90,.05)'; g.beginPath(); g.ellipse(R() * 256, R() * 256, 20 + R() * 50, 8 + R() * 20, R() * 3, 0, 7); g.fill() }
  return tex(c, track, { repeat })
}

/** 잔디: 깎은 줄무늬 + 결 + 라인 (실제 규격 105×68) */
export function pitchTexture(track) {
  const W = 2100
  const H = 1360
  const [c, g] = canvas(W, H)
  for (let i = 0; i < 18; i++) { g.fillStyle = i % 2 ? '#2f7a2f' : '#3a8c37'; g.fillRect((i * W) / 18, 0, W / 18 + 1, H) }
  const R = rnd(3)
  for (let i = 0; i < 60000; i++) { const l = R() < 0.5; g.fillStyle = l ? 'rgba(160,210,120,.07)' : 'rgba(10,40,10,.08)'; g.fillRect(R() * W, R() * H, 2, 5) }
  // 골문 앞은 조금 닳았다
  for (const x of [40, W - 40]) { const gr = g.createRadialGradient(x, H / 2, 10, x, H / 2, 170); gr.addColorStop(0, 'rgba(120,110,60,.35)'); gr.addColorStop(1, 'rgba(120,110,60,0)'); g.fillStyle = gr; g.fillRect(x - 200, H / 2 - 200, 400, 400) }
  const s = W / 105
  g.strokeStyle = 'rgba(255,255,255,.9)'
  g.lineWidth = 0.12 * s
  const m = 0.5 * s
  g.strokeRect(m, m, W - 2 * m, H - 2 * m)
  g.beginPath(); g.moveTo(W / 2, m); g.lineTo(W / 2, H - m); g.stroke()
  g.beginPath(); g.arc(W / 2, H / 2, 9.15 * s, 0, Math.PI * 2); g.stroke()
  g.fillStyle = '#fff'
  g.beginPath(); g.arc(W / 2, H / 2, 0.3 * s, 0, 7); g.fill()
  for (const side of [0, 1]) {
    const x = side ? W - m : m
    const d = side ? -1 : 1
    g.strokeRect(Math.min(x, x + d * 16.5 * s), H / 2 - 20.15 * s, 16.5 * s, 40.3 * s)
    g.strokeRect(Math.min(x, x + d * 5.5 * s), H / 2 - 9.15 * s, 5.5 * s, 18.3 * s)
    g.beginPath(); g.arc(x + d * 11 * s, H / 2, 0.3 * s, 0, 7); g.fill()
    g.beginPath(); g.arc(x + d * 11 * s, H / 2, 9.15 * s, d > 0 ? -0.93 : Math.PI - 0.93, d > 0 ? 0.93 : Math.PI + 0.93); g.stroke()
  }
  return tex(c, track)
}

/** 땅 잔디 결 (반복) */
function grassTexture(track, base, repeat) {
  const [c, g] = canvas(256, 256)
  g.fillStyle = base
  g.fillRect(0, 0, 256, 256)
  const R = rnd(5)
  for (let i = 0; i < 5000; i++) { g.fillStyle = R() < 0.5 ? 'rgba(255,255,230,.05)' : 'rgba(0,20,0,.07)'; g.fillRect(R() * 256, R() * 256, 2, 2) }
  return tex(c, track, { repeat })
}

/** 광장 바닥: 큰 판석 줄눈 */
function paverTexture(track, base, repeat) {
  const [c, g] = canvas(256, 256)
  g.fillStyle = base
  g.fillRect(0, 0, 256, 256)
  const R = rnd(9)
  for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(0,0,0,${R() * 0.05})`; g.fillRect(R() * 256, R() * 256, 3, 3) }
  g.strokeStyle = 'rgba(0,0,0,.05)'
  g.lineWidth = 2
  for (let k = 0; k <= 256; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.moveTo(0, k); g.lineTo(256, k); g.stroke() }
  return tex(c, track, { repeat })
}

/** 스탠드 뒤 외벽: 세로 핀 + 위쪽 유리띠 (밤엔 유리가 불빛) */
export function facadeTexture(track, { accent = '#7c5cff', night = false } = {}) {
  const [c, g] = canvas(512, 256)
  g.fillStyle = '#d6d6d2'
  g.fillRect(0, 0, 512, 256)
  g.fillStyle = night ? '#ffd9a0' : '#5e7488'
  g.fillRect(0, 26, 512, 46)
  g.fillStyle = accent
  g.fillRect(0, 72, 512, 8)
  for (let x = 0; x < 512; x += 32) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 5, 256); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 5, 0, 2, 256) }
  g.fillStyle = 'rgba(0,0,0,.25)'
  for (let x = 40; x < 512; x += 128) g.fillRect(x, 190, 28, 66) // 출입구
  return tex(c, track, { repeat: [4, 1] })
}

/** 광고판 LED: 구단 색으로 구장 이름이 흐른다 */
export function boardTexture(track, text, color, color2) {
  const [c, g] = canvas(1024, 64)
  g.fillStyle = '#07070c'
  g.fillRect(0, 0, 1024, 64)
  const segs = [[text, color], ['MINI FM', '#ffffff'], [text, color2], ['HOME', color]]
  let x = 10
  g.font = '800 40px system-ui, sans-serif'
  g.textBaseline = 'middle'
  for (let k = 0; x < 1024; k++) { const [s, col] = segs[k % segs.length]; g.fillStyle = col; g.fillText(s, x, 34); x += g.measureText(s).width + 46 }
  return tex(c, track, { repeat: [3, 1] })
}

/** 조명탑 머리: 램프 격자 */
export function lampTexture(track) {
  const [c, g] = canvas(128, 64)
  g.fillStyle = '#20232a'
  g.fillRect(0, 0, 128, 64)
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { g.fillStyle = '#fffbea'; g.beginPath(); g.arc(8 + x * 16, 8 + y * 16, 5.5, 0, 7); g.fill() }
  return tex(c, track)
}

/** 하늘 돔 (월드 높이 기준 그라데이션) */
function skyDome(p, track) {
  const mat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(p.top) }, mid: { value: new THREE.Color(p.mid) }, bottom: { value: new THREE.Color(p.horizon) } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vW; void main(){ float h = clamp(normalize(vW).y, 0.0, 1.0); vec3 c = mix(bottom, mid, smoothstep(0.0, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.9, h)); gl_FragColor = vec4(c, 1.0); }',
  }))
  return new THREE.Mesh(track(new THREE.SphereGeometry(1500, 32, 16)), mat)
}

/** 멀리 둘러싼 도시 실루엣 띠 (안개에 묻혀 '도시 한가운데' 느낌만) */
function skylineRing(p, night, R, track) {
  const W = 4096
  const H = 256
  const [c, g] = canvas(W, H)
  const col = new THREE.Color(p.skyline)
  const rgb = (k) => `rgb(${Math.min(255, Math.round(col.r * 255 * k))},${Math.min(255, Math.round(col.g * 255 * k))},${Math.min(255, Math.round(col.b * 255 * k))})`
  for (let pass = 0; pass < 2; pass++) {
    for (let x = 0; x < W;) {
      const w = 14 + R() * 60
      const h = (pass ? 18 : 40) + R() ** 2.4 * (pass ? 150 : 100)
      g.fillStyle = rgb(pass ? 1 : 1.1)
      g.fillRect(x, H - h, w, h)
      if (night && pass) { g.fillStyle = 'rgba(255,214,150,.85)'; for (let i = 0; i < h / 7; i++) if (R() < 0.35) g.fillRect(x + 2 + R() * (w - 5), H - h + 3 + R() * (h - 6), 2, 2) }
      x += w + (R() < 0.2 ? R() * 40 : 0)
    }
  }
  const t = tex(c, track)
  const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(900, 900, 120, 96, 1, true)), track(new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, fog: true, depthWrite: false })))
  ring.position.y = 52
  return ring
}

/** 박공지붕 (길이 x 1, 폭 z 1, 높이 1 — 용마루가 x 방향) */
function gableGeometry(track) {
  const s = new THREE.Shape()
  s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 1); s.lineTo(-0.5, 0)
  const g = track(new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }))
  g.rotateY(Math.PI / 2)
  g.translate(-0.5, 0, 0)
  return g
}

const BRICK = { day: ['#9a5a45', '#8a4f3c', '#a8664c', '#7d4a3a', '#b9876a', '#c9b49a', '#94604f'], night: ['#3a2a26', '#33241f', '#40302a', '#2d221e', '#463a32'] }
const SLATE = { day: ['#4a4f57', '#56514c', '#3f444b', '#5d4a40'], night: ['#1b1d21', '#201f1e'] }

/**
 * 경기장 둘레 동네: 영국식 연립주택 골목 (집마다 박공지붕·굴뚝, 한 줄은 같은 벽돌색),
 *  뒤뜰 잔디, 도로(아스팔트 틈), 둥근 가로수. 경기장 바로 옆은 비워 광장과 순환 도로로.
 */
function buildNeighbourhood(scene, { night, R, track, p, parts }) {
  const EX = 150 // 경기장 쪽 비우는 범위
  const EZ = 128
  const LIM = 520
  // 동네 바닥: 아스팔트 (블록 사이 틈이 도로가 된다)
  const asphalt = new THREE.Mesh(track(new THREE.PlaneGeometry(LIM * 2 + 80, LIM * 2 + 80)), track(new THREE.MeshStandardMaterial({ color: night ? '#15171b' : '#55585e', roughness: 0.95 })))
  asphalt.rotation.x = -Math.PI / 2
  asphalt.position.y = -0.15
  asphalt.receiveShadow = true
  scene.add(asphalt)

  const bodies = []
  const roofs = []
  const chims = []
  const slabs = []
  const gardens = []
  const windows = []
  const homes = [] // Blender 집: { x, z, face, h, c(벽돌), r(지붕), d(문) }
  const DOORS = ['#1f3a5f', '#7a1f2b', '#20452e', '#1b1b1f', '#e8e2d0', '#4b2a5a'].map((c) => new THREE.Color(c))
  const bricks = (night ? BRICK.night : BRICK.day).map((c) => new THREE.Color(c))
  const slates = (night ? SLATE.night : SLATE.day).map((c) => new THREE.Color(c))
  for (let bz = -LIM; bz < LIM; bz += 37) {
    for (let bx = -LIM - (Math.abs(bz) % 2 ? 0 : 30); bx < LIM; bx += 98) {
      const x0 = bx
      const x1 = bx + 86
      const z0 = bz
      const z1 = bz + 25
      if (x1 > -EX && x0 < EX && z1 > -EZ && z0 < EZ) continue
      if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) > LIM + 40) continue
      slabs.push([(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0 + 3, z1 - z0 + 3])
      gardens.push([(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0 - 2, 6])
      for (const [zc, face] of [[z0 + 4.5, -1], [z1 - 4.5, 1]]) {
        const flats = R() < 0.12
        const col = bricks[Math.floor(R() * bricks.length)]
        const roofC = slates[Math.floor(R() * slates.length)]
        if (flats) {
          // 낮은 아파트 한 동
          const h = 13 + R() * 6
          bodies.push([(x0 + x1) / 2, h / 2, zc, x1 - x0 - 4, h, 10, col.clone().offsetHSL(0, -0.05, 0.08)])
          if (night) for (let k = 0; k < 40; k++) if (R() < 0.45) windows.push(x0 + 3 + R() * (x1 - x0 - 6), 2 + R() * (h - 3), zc + face * 5.1)
          continue
        }
        const hb = 6 + Math.round(R()) * 0.8
        for (let x = x0 + 3; x < x1 - 2; x += 6) {
          const c = col.clone().offsetHSL(0, 0, (R() - 0.5) * 0.06)
          if (parts?.house) { homes.push({ x, z: zc, face, h: hb / 6, c, r: roofC, d: DOORS[Math.floor(R() * DOORS.length)], lit: R() < 0.45 }); continue }
          bodies.push([x, hb / 2, zc, 5.96, hb, 9, c])
          roofs.push([x, hb, zc, 5.96, 3.2, 9.4, roofC])
          if (R() < 0.6) chims.push([x + 2.2, hb + 2.4, zc + (R() - 0.5) * 2, 0.9, 2.2, 1.4, col])
          if (night) for (const wy of [1.8, 4.4]) if (R() < 0.42) windows.push(x + (R() - 0.5) * 3, wy, zc + face * 4.55)
        }
      }
    }
  }
  const inst = (geo, list, mat, cast = true) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    list.forEach(([x, y, z, sx, sy, sz, c], i) => { m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)); im.setMatrixAt(i, m); if (c) im.setColorAt(i, c) })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    im.castShadow = cast
    im.receiveShadow = true
    scene.add(im)
    disposers.push(() => im.dispose())
    return im
  }
  const disposers = []
  const box = track(new THREE.BoxGeometry(1, 1, 1))
  const box0 = track(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0))
  const white = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 }))
  inst(box, bodies, white)
  // Blender 연립주택: 재질별로 한 번에 (앞면이 길 쪽을 보게 돌린다)
  const instM = (geo, list, mat, colorOf, cast = true) => {
    if (!geo || !list.length) return
    const im = new THREE.InstancedMesh(geo, mat, list.length)
    list.forEach((o, i) => { im.setMatrixAt(i, o.m); if (colorOf) im.setColorAt(i, colorOf(o)) })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    im.castShadow = cast
    im.receiveShadow = true
    scene.add(im)
    disposers.push(() => im.dispose())
  }
  if (parts?.house) {
    const up = new THREE.Vector3(0, 1, 0)
    for (const o of homes) o.m = new THREE.Matrix4().compose(new THREE.Vector3(o.x, 0, o.z), new THREE.Quaternion().setFromAxisAngle(up, o.face > 0 ? 0 : Math.PI), new THREE.Vector3(1, o.h, 1))
    const H = parts.house
    instM(H.brick, homes, white, (o) => o.c)
    instM(H.roof, homes, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })), (o) => o.r)
    instM(H.trim, homes, track(new THREE.MeshStandardMaterial({ color: night ? '#5b5a56' : '#eeeae2', roughness: 0.6 })))
    instM(H.door, homes, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 })), (o) => o.d)
    const litC = new THREE.Color('#ffc978')
    const darkC = new THREE.Color(night ? '#11141a' : '#2c3a48')
    const glass = night ? track(new THREE.MeshBasicMaterial({ color: '#ffffff' })) : track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.12, metalness: 0.4 }))
    instM(H.glass, homes, glass, (o) => (night && o.lit ? litC : darkC), false)
  }
  inst(gableGeometry(track), roofs, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, flatShading: true })))
  inst(box0, chims, white)
  inst(box0, slabs.map(([x, z, w, d]) => [x, -0.2, z, w, 0.2, d]), track(new THREE.MeshStandardMaterial({ color: night ? '#2a2c30' : '#a9a69f', roughness: 0.95 })), false)
  inst(box0, gardens.map(([x, z, w, d]) => [x, 0, z, w, 0.05, d]), track(new THREE.MeshStandardMaterial({ color: night ? '#16210f' : '#5f7d42', roughness: 1 })), false)

  // 가로수: 순환 도로 양옆 + 동네 길가
  const trees = []
  for (let t = -1; t <= 1; t += 0.085) {
    for (const [x, z] of [[t * 138, 108], [t * 138, -108], [130, t * 100], [-130, t * 100]]) trees.push([x + (R() - 0.5) * 2, z + (R() - 0.5) * 2])
  }
  for (let i = 0; i < 160; i++) {
    const x = (R() * 2 - 1) * LIM
    const z = (R() * 2 - 1) * LIM
    if (Math.abs(x) < EX && Math.abs(z) < EZ) continue
    trees.push([x, Math.round(z / 37) * 37 - 6])
  }
  const canopy = []
  const trunks = []
  const greens = (night ? ['#14260f', '#1a2d12'] : ['#3f6b2f', '#4d7a35', '#36602a', '#5a8a3c']).map((c) => new THREE.Color(c))
  for (const [x, z] of trees) {
    const s = 2.6 + R() * 1.6
    trunks.push([x, -0.5, z, 0.5, 3.2, 0.5, new THREE.Color('#4a3a2c')])
    canopy.push([x, 3 + s * 0.8, z, s, s * 1.15, s, greens[Math.floor(R() * greens.length)]])
  }
  if (parts?.tree) {
    const up = new THREE.Vector3(0, 1, 0)
    const tl = canopy.map(([x, , z, s, , , c]) => ({ c, m: new THREE.Matrix4().compose(new THREE.Vector3(x, -0.1, z), new THREE.Quaternion().setFromAxisAngle(up, R() * 6.28), new THREE.Vector3(s / 2.3, s / 2.3, s / 2.3)) }))
    instM(parts.tree.trunk, tl, track(new THREE.MeshStandardMaterial({ color: '#4a3a2c', roughness: 1 })))
    instM(parts.tree.leaf, tl, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true })), (o) => o.c)
  } else {
    inst(box0, trunks, white)
    inst(track(new THREE.IcosahedronGeometry(1, 1)), canopy, track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true })))
  }

  if (night) {
    const wg = track(new THREE.BufferGeometry())
    wg.setAttribute('position', new THREE.Float32BufferAttribute(windows, 3))
    scene.add(new THREE.Points(wg, track(new THREE.PointsMaterial({ color: '#ffcf8a', size: 2.2, sizeAttenuation: false, fog: true }))))
    // 가로등
    const lamps = []
    for (let bz = -LIM; bz < LIM; bz += 37) for (let x = -LIM; x < LIM; x += 24) if (!(Math.abs(x) < EX && Math.abs(bz - 6) < EZ)) lamps.push(x, 6, bz - 6)
    for (let t = -1; t <= 1; t += 0.08) for (const [x, z] of [[t * 138, 114], [t * 138, -114], [136, t * 100], [-136, t * 100]]) lamps.push(x, 6, z)
    const lg = track(new THREE.BufferGeometry())
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3))
    scene.add(new THREE.Points(lg, track(new THREE.PointsMaterial({ color: '#ffd27a', size: 3.2, sizeAttenuation: false, fog: true }))))
  }
  track({ dispose: () => disposers.forEach((d) => d()) })
}

/** 배경 깔기. 반환: { envScene } — PBR 반사·간접광용 환경(하늘·땅) */
export function buildSurroundings(scene, { night, seed = 1, track, parts = null }) {
  const p = night ? PAL.night : PAL.day
  const R = rnd(seed)
  scene.fog = new THREE.Fog(p.fog, 300, 950)
  scene.background = new THREE.Color(p.horizon)
  scene.add(skyDome(p, track))
  scene.add(skylineRing(p, night, R, track))

  // 땅 (지평선까지)
  const ground = new THREE.Mesh(track(new THREE.CircleGeometry(1400, 64)), track(new THREE.MeshStandardMaterial({ map: grassTexture(track, p.ground, [120, 120]), roughness: 1 })))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.6
  ground.receiveShadow = true
  scene.add(ground)

  // 경기장 둘레 광장 (모서리가 둥근 판석 바닥)
  const sh = new THREE.Shape()
  const w = 112
  const h = 92
  const r = 30
  sh.moveTo(-w + r, -h); sh.lineTo(w - r, -h); sh.quadraticCurveTo(w, -h, w, -h + r); sh.lineTo(w, h - r); sh.quadraticCurveTo(w, h, w - r, h)
  sh.lineTo(-w + r, h); sh.quadraticCurveTo(-w, h, -w, h - r); sh.lineTo(-w, -h + r); sh.quadraticCurveTo(-w, -h, -w + r, -h)
  const pg = track(new THREE.ExtrudeGeometry(sh, { depth: 0.4, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.6, bevelSegments: 2 }))
  const plaza = new THREE.Mesh(pg, track(new THREE.MeshStandardMaterial({ map: paverTexture(track, p.plaza, [0.08, 0.08]), roughness: 0.9 })))
  plaza.rotation.x = -Math.PI / 2
  plaza.position.y = -0.62
  plaza.receiveShadow = true
  scene.add(plaza)

  buildNeighbourhood(scene, { night, R, track, p, parts })

  if (night) {
    const stars = []
    for (let i = 0; i < 900; i++) {
      const a = R() * Math.PI * 2
      const y = 0.12 + R() * 0.88
      const rr = Math.sqrt(1 - y * y)
      stars.push(Math.cos(a) * rr * 1400, y * 1400, Math.sin(a) * rr * 1400)
    }
    const sg = track(new THREE.BufferGeometry())
    sg.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3))
    scene.add(new THREE.Points(sg, track(new THREE.PointsMaterial({ color: '#ffffff', size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.75 }))))
  }
  const envScene = new THREE.Scene()
  envScene.add(skyDome(p, track))
  const g2 = new THREE.Mesh(track(new THREE.CircleGeometry(1400, 16)), track(new THREE.MeshBasicMaterial({ color: p.ground, side: THREE.DoubleSide })))
  g2.rotation.x = -Math.PI / 2
  g2.position.y = -1
  envScene.add(g2)
  return { envScene }
}
