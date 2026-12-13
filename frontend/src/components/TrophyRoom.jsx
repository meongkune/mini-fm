// 구단 전시실 3D: Blender로 만든 진열장·트로피·유니폼(public/models/club.glb)을 그린다.
// items: [{ model: 'trophy_league'|'trophy_cup'|'trophy_euro', shelf: 0(아래)|1|2(위), ghost }] — ghost는 아직 못 든(도전 중인) 대회
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { loadClubParts } from './stadiumModels.js'

const SHELF_Y = [0.18, 0.79, 1.35]
const PER_SHELF = 7
const lum = (hex) => { const c = new THREE.Color(hex); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b }

export default function TrophyRoom({ items, color = '#7c5cff' }) {
  const box = useRef(null)
  const [parts, setParts] = useState(null) // null 불러오는 중 · false 실패
  useEffect(() => { let on = true; loadClubParts().then((p) => on && setParts(p)); return () => { on = false } }, [])
  const key = items.map((x) => `${x.model}${x.shelf}${x.ghost ? 'g' : ''}`).join(',')

  useEffect(() => {
    const el = box.current
    if (!el || !parts) return
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = env.texture
    scene.environmentIntensity = 0.45
    const team = new THREE.Color(color)
    const wallC = new THREE.Color('#14121d').lerp(team, 0.16)
    scene.background = wallC.clone().multiplyScalar(0.55)
    const disposables = [env.texture, pmrem]
    const std = (o) => { const m = new THREE.MeshStandardMaterial(o); disposables.push(m); return m }
    const MAT = {
      gold: std({ color: '#f0bf55', metalness: 1, roughness: 0.2 }),
      silver: std({ color: '#dfe3ea', metalness: 1, roughness: 0.16 }),
      base: std({ color: '#17141f', roughness: 0.45 }),
      wood: std({ color: '#20150f', roughness: 0.9 }),
      glass: std({ color: '#cfe6ff', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }),
      light: new THREE.MeshBasicMaterial({ color: '#fff0cc' }),
      metal: std({ color: '#a3a8b0', metalness: 1, roughness: 0.35 }),
      shirt: std({ color, roughness: 0.82 }),
      trim: std({ color: lum(color) > 0.6 ? '#1b1b24' : '#f4f4f6', roughness: 0.7 }),
      ghost: std({ color: '#aab0c8', roughness: 0.5, transparent: true, opacity: 0.3, depthWrite: false }),
    }
    disposables.push(MAT.light)
    const add = (part, pos, scale = 1, override = null) => {
      const g = new THREE.Group()
      for (const [name, geo] of Object.entries(part)) {
        if (name === '__box') continue
        const m = new THREE.Mesh(geo, override || MAT[name] || MAT.metal)
        m.castShadow = !override && name !== 'glass'
        m.receiveShadow = !override
        g.add(m)
      }
      g.position.set(...pos)
      g.scale.setScalar(scale)
      scene.add(g)
      return g
    }
    // 방: 벽·바닥
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), std({ color: wallC, roughness: 0.9 }))
    wall.position.set(0, 2.5, -0.26)
    wall.receiveShadow = true
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), std({ color: '#15110e', roughness: 0.8 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.z = 2.7
    floor.receiveShadow = true
    scene.add(wall, floor)
    disposables.push(wall.geometry, floor.geometry)
    // 진열장 + 트로피 (선반마다 가운데 맞춰 한 줄)
    add(parts.cabinet, [0, 0, 0])
    const rows = [[], [], []]
    for (const it of items) if (rows[it.shelf].length < PER_SHELF) rows[it.shelf].push(it)
    rows.forEach((row, s) => row.forEach((it, i) => {
      const x = (i - (row.length - 1) / 2) * 0.34
      add(parts[it.model], [x, SHELF_Y[s] + (s ? 0.011 : 0.001), 0.02], s === 2 ? 0.6 : 0.68, it.ghost ? MAT.ghost : null)
    }))
    // 유니폼: 오른쪽 벽 액자 안
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 0.06), MAT.wood)
    frame.position.set(2.25, 1.05, -0.2)
    const mount = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.16, 0.065), std({ color: '#0f0e16', roughness: 0.9 }))
    mount.position.copy(frame.position)
    scene.add(frame, mount)
    disposables.push(frame.geometry, mount.geometry)
    add(parts.shirt, [2.25, 0.62, -0.08], 1)
    // 빛: 진열장 속 따뜻한 빛 + 앞에서 비추는 키라이트 + 유니폼 조명
    scene.add(new THREE.HemisphereLight('#cfd8ff', '#1a1410', 0.5))
    const keyL = new THREE.SpotLight('#fff2dc', 26, 14, 0.7, 0.6, 1.4)
    keyL.position.set(-1.5, 3.6, 4.2)
    keyL.target.position.set(0.6, 0.9, 0)
    keyL.castShadow = true
    keyL.shadow.mapSize.set(1024, 1024)
    keyL.shadow.bias = -0.0015
    scene.add(keyL, keyL.target)
    for (const y of [0.7, 1.26, 1.78]) { const p = new THREE.PointLight('#ffd9a0', 0.4, 2.4, 1.6); p.position.set(0, y, 0.5); scene.add(p) }
    const shirtL = new THREE.SpotLight('#ffffff', 14, 6, 0.5, 0.7, 1.4)
    shirtL.position.set(2.25, 2.9, 1.6)
    shirtL.target.position.set(2.25, 1.0, -0.1)
    scene.add(shirtL, shirtL.target)

    const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 40)
    const C = new THREE.Vector3(0.72, 0.98, 0) // 진열장(폭 2.6)과 액자(가운데 2.25)가 함께 들어오는 중심
    let dist = 6
    const fit = () => {
      const w = el.clientWidth || 600
      const h = el.clientHeight || 280
      renderer.setSize(w, h)
      camera.aspect = w / h
      const t = Math.tan(THREE.MathUtils.degToRad(15))
      dist = Math.max(2.15 / 2 / t, 4.5 / 2 / (t * camera.aspect)) * 1.04
      camera.updateProjectionMatrix()
    }
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let seen = true
    const draw = (ms) => {
      const a = still ? 0.12 : Math.sin(ms / 4200) * 0.2
      camera.position.set(C.x + Math.sin(a) * dist, C.y + 0.28, Math.cos(a) * dist)
      camera.lookAt(C)
      renderer.render(scene, camera)
      raf = !still && seen ? requestAnimationFrame(draw) : 0
    }
    fit()
    const ro = new ResizeObserver(() => { fit(); if (!raf) draw(performance.now()) })
    ro.observe(el)
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !raf) raf = requestAnimationFrame(draw) })
    io.observe(el)
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      for (const d of disposables) d.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [parts, key, color])

  if (parts === false) return null // 못 불러오면 3D 없이 아래 글 목록만
  return <div className="hon-3d" ref={box} aria-hidden="true">{parts === null && <p className="std-loading-msg">전시실 불러오는 중…</p>}</div>
}
