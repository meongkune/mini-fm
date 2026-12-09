// 홈구장 3D의 주변 환경: 하늘(그라데이션·별), 지평선까지 이어지는 땅, 광장·주차장·도로, 나무, 낮은 도시 블록(밤엔 창문 불빛).
// 경기장이 허공에 떠 보이지 않게 — 안개 색을 지평선 색에 맞춰 땅 끝이 하늘로 자연스럽게 사라진다.
import * as THREE from 'three'

const rnd = (seed) => { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) | 0; let x = Math.imul(t ^ (t >>> 15), t | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296 } }

const PAL = {
  day: { top: '#3f86d4', horizon: '#cfe3f2', ground: '#71845a', plaza: '#a9a49a', asphalt: '#4a4f57', tree: '#3d6b35', bld: ['#c9c2b6', '#b7aea1', '#d8d4cc', '#a39a8e', '#8f9aa6', '#c4b59f'] },
  night: { top: '#060a1e', horizon: '#2a3566', ground: '#1e2a1b', plaza: '#3b3c42', asphalt: '#22252b', tree: '#1a2e18', bld: ['#3a3f4d', '#323745', '#40465560', '#363b49'].map((c) => c.slice(0, 7)) },
}

/** 하늘 돔: 위는 진하게, 지평선은 밝게 (월드 높이 기준이라 카메라를 기울여도 지평선이 제자리) */
function skyDome(p, track) {
  const mat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color(p.top) }, bottom: { value: new THREE.Color(p.horizon) } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vW; void main(){ float h = clamp(normalize(vW).y, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.55)), 1.0); }',
  }))
  return new THREE.Mesh(track(new THREE.SphereGeometry(1000, 32, 16)), mat)
}

/** 주차장 바닥: 아스팔트 + 흰 주차선 */
function parkingTexture(p, track) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = p.asphalt
  g.fillRect(0, 0, 512, 256)
  g.strokeStyle = 'rgba(255,255,255,.55)'
  g.lineWidth = 3
  for (const y of [8, 136]) for (let x = 8; x < 512; x += 24) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 100); g.stroke() }
  const t = track(new THREE.CanvasTexture(c))
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function buildSurroundings(scene, { night, seed = 1, track }) {
  const p = night ? PAL.night : PAL.day
  const R = rnd(seed)
  scene.fog = new THREE.Fog(p.horizon, 380, 950)
  scene.background = new THREE.Color(p.horizon)
  scene.add(skyDome(p, track))

  // 땅 (지평선까지)
  const ground = new THREE.Mesh(track(new THREE.CircleGeometry(1000, 48)), track(new THREE.MeshLambertMaterial({ color: p.ground })))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.08
  scene.add(ground)

  // 경기장 둘레 광장 (콘코스)
  const plaza = new THREE.Mesh(track(new THREE.PlaneGeometry(196, 158)), track(new THREE.MeshLambertMaterial({ color: p.plaza })))
  plaza.rotation.x = -Math.PI / 2
  plaza.position.y = -0.04
  scene.add(plaza)

  // 주차장 두 곳 + 도로
  const pTex = parkingTexture(p, track)
  for (const [x, z] of [[0, 112], [0, -112]]) {
    const lot = new THREE.Mesh(track(new THREE.PlaneGeometry(130, 40)), track(new THREE.MeshLambertMaterial({ map: pTex })))
    lot.rotation.x = -Math.PI / 2
    lot.position.set(x, -0.02, z)
    scene.add(lot)
  }
  const roadMat = track(new THREE.MeshLambertMaterial({ color: p.asphalt }))
  for (const [w, h, x, z] of [[2000, 14, 0, 146], [2000, 14, 0, -146], [14, 2000, 140, 0], [14, 2000, -140, 0]]) {
    const road = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), roadMat)
    road.rotation.x = -Math.PI / 2
    road.position.set(x, -0.03, z)
    scene.add(road)
  }

  // 나무: 광장 가장자리와 도로변
  const treeGeo = track(new THREE.ConeGeometry(3.2, 9, 7))
  const trees = new THREE.InstancedMesh(treeGeo, track(new THREE.MeshLambertMaterial({ color: p.tree })), 140)
  const m = new THREE.Matrix4()
  for (let i = 0; i < 140; i++) {
    const side = i % 4
    const t = R() * 2 - 1
    const x = side < 2 ? t * 125 : (side === 2 ? 1 : -1) * (106 + R() * 22)
    const z = side < 2 ? (side === 0 ? 1 : -1) * (134 + R() * 5) : t * 125
    const s = 0.8 + R() * 0.6
    m.compose(new THREE.Vector3(x, 4.5 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s))
    trees.setMatrixAt(i, m)
  }
  scene.add(trees)

  // 도시 블록: 도로 바깥쪽에 낮은 건물들 (경기장 쪽은 비운다)
  const n = 220
  const bld = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1, 1, 1)), track(new THREE.MeshLambertMaterial({ color: '#ffffff' })), n)
  const lights = []
  const cols = p.bld.map((c) => new THREE.Color(c))
  for (let i = 0; i < n; i++) {
    let x
    let z
    do { x = (R() * 2 - 1) * 620; z = (R() * 2 - 1) * 620 } while (Math.abs(x) < 160 && Math.abs(z) < 165)
    const far = Math.hypot(x, z)
    const w = 14 + R() * 26
    const d = 14 + R() * 26
    const h = 8 + R() ** 2.2 * (far > 380 ? 70 : 36)
    m.compose(new THREE.Vector3(x, h / 2, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.round(R() * 3) * 0.05), new THREE.Vector3(w, h, d))
    bld.setMatrixAt(i, m)
    bld.setColorAt(i, cols[Math.floor(R() * cols.length)])
    if (night) for (let k = 0; k < Math.min(14, h / 3); k++) lights.push(x + (R() - 0.5) * w * 1.02, 2 + R() * (h - 3), z + (R() - 0.5) * d * 1.02)
  }
  bld.instanceMatrix.needsUpdate = true
  if (bld.instanceColor) bld.instanceColor.needsUpdate = true
  scene.add(bld)

  if (night) {
    // 창문 불빛
    const wg = track(new THREE.BufferGeometry())
    wg.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3))
    scene.add(new THREE.Points(wg, track(new THREE.PointsMaterial({ color: '#ffd58a', size: 2.6, sizeAttenuation: false, fog: true }))))
    // 가로등: 도로를 따라
    const lamps = []
    for (let t = -600; t <= 600; t += 16) for (const [x, z] of [[t, 139], [t, -139], [133, t], [-133, t]]) lamps.push(x, 7, z)
    const lg = track(new THREE.BufferGeometry())
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3))
    scene.add(new THREE.Points(lg, track(new THREE.PointsMaterial({ color: '#ffcf7a', size: 4, sizeAttenuation: false, fog: true }))))
    // 별
    const stars = []
    for (let i = 0; i < 700; i++) {
      const a = R() * Math.PI * 2
      const y = 0.15 + R() * 0.85
      const r = Math.sqrt(1 - y * y)
      stars.push(Math.cos(a) * r * 950, y * 950, Math.sin(a) * r * 950)
    }
    const sg = track(new THREE.BufferGeometry())
    sg.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3))
    scene.add(new THREE.Points(sg, track(new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }))))
  }
  return () => { trees.dispose(); bld.dispose() }
}

/** 조명탑 불빛 번짐 (밤): 빛나는 원판 스프라이트 */
export function glowSprite(track) {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,250,225,1)')
  grad.addColorStop(0.25, 'rgba(255,240,190,.55)')
  grad.addColorStop(1, 'rgba(255,240,190,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const t = track(new THREE.CanvasTexture(c))
  return track(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
}
