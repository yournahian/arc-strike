import * as THREE from 'three'
import { aabbFromCenter, type AABB } from './collision'
import { buildTextures, type TexSet } from './textures'

export const ARENA_HALF = 32

export interface World {
  group: THREE.Group
  colliders: AABB[]
  playerSpawn: THREE.Vector3
  botSpawns: THREE.Vector3[]
  waypoints: THREE.Vector3[]
  /** Points where ambient smoke and haze drift from. */
  hazeSources: THREE.Vector3[]
  dispose: () => void
}

/** Box geometry with world-scale UVs so textures never stretch. */
function boxGeo(w: number, h: number, d: number, tile = 4): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv as THREE.BufferAttribute
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile)
    }
  }
  uv.needsUpdate = true
  return g
}

export function buildWorld(scene: THREE.Scene): World {
  const tex = buildTextures()
  const group = new THREE.Group()
  const colliders: AABB[] = []
  const disposables: { dispose: () => void }[] = []

  const mat = (t: TexSet, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const m = new THREE.MeshStandardMaterial({
      map: t.map, bumpMap: t.bump, bumpScale: 1.2, roughness: 0.9, metalness: 0, envMapIntensity: 0.6, ...opts,
    })
    disposables.push(m)
    return m
  }
  const plaster = mat(tex.plaster)
  const concrete = mat(tex.concrete, { roughness: 0.82 })
  const wood = mat(tex.wood, { roughness: 0.7 })
  const metal = mat(tex.metal, { roughness: 0.38, metalness: 0.75, envMapIntensity: 1.2 })
  for (const t of [tex.plaster, tex.sand, tex.concrete, tex.wood, tex.metal]) disposables.push(t.map, t.bump)

  const add = (cx: number, cz: number, w: number, d: number, h: number, m: THREE.Material, y0 = 0, collide = true, tile = 4) => {
    const geo = boxGeo(w, h, d, tile)
    disposables.push(geo)
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(cx, y0 + h / 2, cz)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    if (collide) colliders.push(aabbFromCenter(cx, cz, w, d, h, y0))
    return mesh
  }

  // Ground
  const groundMat = mat(tex.sand, { bumpScale: 2.4, roughness: 1 })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  group.add(ground)
  disposables.push(ground.geometry)
  const pave = new THREE.Mesh(boxGeo(20, 0.04, 66, 4), concrete)
  pave.position.set(0, 0.02, 0)
  pave.receiveShadow = true
  group.add(pave)
  disposables.push(pave.geometry)

  // Painted tactical lane markings on the pavement
  const paint = new THREE.MeshStandardMaterial({ color: '#e9b83a', roughness: 0.55, emissive: '#6b4a08', emissiveIntensity: 0.25 })
  disposables.push(paint)
  const stripe = (cx: number, cz: number, w: number, d: number, rotY = 0) => {
    const geo = new THREE.BoxGeometry(w, 0.02, d)
    disposables.push(geo)
    const m = new THREE.Mesh(geo, paint)
    m.position.set(cx, 0.05, cz)
    m.rotation.y = rotY
    m.receiveShadow = true
    group.add(m)
  }
  for (const x of [-9.6, 9.6]) stripe(x, 0, 0.22, 64)
  for (let z = -28; z <= 28; z += 3.2) stripe(0, z, 0.2, 1.6)
  for (const z of [-19, 19]) stripe(0, z, 19.2, 0.3)
  for (const z of [-24, 24]) {
    stripe(-1.1, z, 0.28, 2.6, 0.7)
    stripe(1.1, z, 0.28, 2.6, -0.7)
  }

  // Orange warning lamps at the hot zones
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ff8a3d', toneMapped: false })
  const poleMat = new THREE.MeshStandardMaterial({ color: '#23272c', roughness: 0.5, metalness: 0.7 })
  disposables.push(lampMat, poleMat)
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.07, 3.4, 10)
  const lampGeo = new THREE.SphereGeometry(0.2, 16, 12)
  disposables.push(poleGeo, lampGeo)
  const lampSpots: [number, number][] = [[-16, -17], [16, -17], [-5, -5], [5, -5], [-24, 8], [24, 8]]
  for (const [lx, lz] of lampSpots) {
    const pole = new THREE.Mesh(poleGeo, poleMat)
    pole.position.set(lx, 1.7, lz)
    pole.castShadow = true
    const lamp = new THREE.Mesh(lampGeo, lampMat)
    lamp.position.set(lx, 3.5, lz)
    group.add(pole, lamp)
    colliders.push(aabbFromCenter(lx, lz, 0.2, 0.2, 3.4))
  }
  for (const lx of [-21, 21]) {
    const light = new THREE.PointLight('#ff8a3d', 28, 20, 2)
    light.position.set(lx, 3.2, -19)
    group.add(light)
  }

  // Perimeter
  const H = ARENA_HALF
  add(0, -H - 1, H * 2 + 4, 2, 9, plaster)
  add(0, H + 1, H * 2 + 4, 2, 9, plaster)
  add(-H - 1, 0, 2, H * 2, 9, plaster)
  add(H + 1, 0, 2, H * 2, 9, plaster)
  // trim band along the top of the perimeter
  add(0, -H - 0.2, H * 2 + 4, 0.6, 0.5, concrete, 8.5, false)
  add(0, H + 0.2, H * 2 + 4, 0.6, 0.5, concrete, 8.5, false)

  // Mid building
  add(0, -2, 12, 5, 5.5, plaster)
  add(0, -2, 13, 6, 0.5, concrete, 5.5, false)
  add(-3.2, 0.55, 1.2, 0.15, 3.2, metal, 0, false)
  add(3.2, 0.55, 1.2, 0.15, 3.2, metal, 0, false)

  // Lane walls
  add(-13, -9, 10, 1.2, 4.5, plaster)
  add(13, -9, 10, 1.2, 4.5, plaster)
  add(-22, 6, 1.2, 14, 4.5, plaster)
  add(22, 6, 1.2, 14, 4.5, plaster)
  add(-22, 6, 1.6, 14.4, 0.4, concrete, 4.5, false)
  add(22, 6, 1.6, 14.4, 0.4, concrete, 4.5, false)

  // Sites
  for (const sx of [-1, 1]) {
    add(sx * 21, -21, 10, 10, 0.3, concrete, 0, false)
    add(sx * 23, -22.5, 2.4, 2.4, 2.4, wood)
    add(sx * 23, -22.5, 1.5, 1.5, 1.5, wood, 2.4)
    add(sx * 19, -19, 2.4, 2.4, 1.6, wood)
    add(sx * 17, -24.5, 1.4, 6, 4.2, plaster)
  }
  add(14, -25, 1.2, 8, 5, plaster)

  // Mid-field cover
  add(-6, 10, 2.2, 2.2, 2.2, wood)
  add(6, 10, 2.2, 2.2, 2.2, wood)
  add(0, 14, 3.2, 1.6, 1.3, wood)
  add(-12, 16, 2.2, 2.2, 2.2, wood)
  add(-12, 16, 1.5, 1.5, 1.5, wood, 2.2)
  add(12, 16, 2.2, 2.2, 2.2, wood)
  add(-15, 0, 2.6, 2.6, 1.4, wood)
  add(15, 2, 2.6, 2.6, 1.4, wood)
  add(-10, -16, 3, 1.4, 1.2, concrete)
  add(10, -16, 3, 1.4, 1.2, concrete)

  // Pillars
  for (const [px, pz] of [[-8, 4], [8, 4], [-8, 22], [8, 22], [-26, -6], [26, -6]]) {
    const geo = new THREE.CylinderGeometry(0.75, 0.85, 6, 20)
    disposables.push(geo)
    const p = new THREE.Mesh(geo, concrete)
    p.position.set(px, 3, pz)
    p.castShadow = true
    p.receiveShadow = true
    group.add(p)
    colliders.push(aabbFromCenter(px, pz, 1.5, 1.5, 6))
  }

  // Barrels
  const barrelGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.15, 20)
  disposables.push(barrelGeo)
  for (const [bx, bz] of [[-4, -12], [4, -12], [-3.2, -13], [-25, 12], [25, 12], [24, 14], [-18, 24], [18, 24]]) {
    const b = new THREE.Mesh(barrelGeo, metal)
    b.position.set(bx, 0.575, bz)
    b.castShadow = true
    b.receiveShadow = true
    group.add(b)
    colliders.push(aabbFromCenter(bx, bz, 0.9, 0.9, 1.15))
  }

  // Arc signature arches with a spectral light strip
  const archMat = new THREE.MeshStandardMaterial({ color: '#e8e2d4', roughness: 0.55, metalness: 0.05 })
  const stripMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  disposables.push(archMat, stripMat)
  const stops = ['#ff8a5b', '#f7d46b', '#8dd89f', '#6fb5ff', '#b49cff'].map((c) => new THREE.Color(c))
  const buildArch = (cx: number, cz: number, r: number, rotY = 0) => {
    const g = new THREE.Group()
    const ring = new THREE.TorusGeometry(r, 0.55, 18, 64, Math.PI)
    const strip = new THREE.TorusGeometry(r - 0.62, 0.07, 8, 96, Math.PI)
    const pos = strip.attributes.position
    const cols = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const u = (Math.atan2(pos.getY(i), pos.getX(i)) / Math.PI) * (stops.length - 1)
      const a = Math.min(stops.length - 2, Math.max(0, Math.floor(u)))
      const c = stops[a].clone().lerp(stops[a + 1], Math.min(1, Math.max(0, u - a)))
      cols.set([c.r, c.g, c.b], i * 3)
    }
    strip.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    const pillarGeo = new THREE.BoxGeometry(1.3, 5.5, 1.3)
    disposables.push(ring, strip, pillarGeo)
    const ringMesh = new THREE.Mesh(ring, archMat)
    ringMesh.position.y = 5.5
    ringMesh.castShadow = true
    const stripMesh = new THREE.Mesh(strip, stripMat)
    stripMesh.position.set(0, 5.5, 0.1)
    g.add(ringMesh, stripMesh)
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, archMat)
      p.position.set(s * r, 2.75, 0)
      p.castShadow = true
      p.receiveShadow = true
      g.add(p)
      colliders.push(aabbFromCenter(cx + s * r * Math.cos(rotY), cz - s * r * Math.sin(rotY), 1.3, 1.3, 5.5))
    }
    g.position.set(cx, 0, cz)
    g.rotation.y = rotY
    group.add(g)
  }
  buildArch(0, -14, 5.2)
  buildArch(0, 18, 5.8)
  buildArch(-22, -4, 3.6, Math.PI / 2)

  scene.add(group)

  const playerSpawn = new THREE.Vector3(0, 0, 27)
  const botSpawns = [
    [-21, -21], [21, -21], [0, -25], [-10, -20], [10, -20], [-28, -4], [28, -4], [0, -8], [-5, -18], [6, -26],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z))
  const waypoints = [
    [-18, -14], [18, -14], [0, -10], [-8, 0], [8, 0], [-18, 10], [18, 10], [0, 8], [-4, 18], [4, 18],
    [-26, 20], [26, 20], [-14, -4], [14, -4], [0, 24],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z))

  const hazeSources = [[-21, -21], [21, -21], [0, -8], [0, 14]].map(([x, z]) => new THREE.Vector3(x, 0.8, z))

  return {
    group, colliders, playerSpawn, botSpawns, waypoints, hazeSources,
    dispose: () => {
      scene.remove(group)
      disposables.forEach((d) => d.dispose())
    },
  }
}
