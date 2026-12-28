import * as THREE from 'three'
import { buildCharacter, holdRifleAcrossChest } from './characters'
import { attachSoldier, type EmoteId } from './soldierModel'
import type { Effects } from './effects'
import { buildTextures } from './textures'
import { buildDetailedRifle } from './weaponModels'
import { loadArmoryWeaponMesh, type ArmoryWeaponId } from './weaponShowcase'

export type ShowMode = 'armory' | 'operator' | 'movement' | 'threat' | 'sound' | 'hangar' | 'sheet' | 'palette' | 'pose'

export interface ShowScene {
  group: THREE.Group
  /** Rotated by the viewer's drag and the turntable. */
  subject: THREE.Object3D | null
  camera: { pos: [number, number, number]; target: [number, number, number]; fov: number }
  env: 'studio' | 'sky' | 'none'
  background: string
  fog?: { color: string; density: number }
  exposure: number
  /** Fraction of the screen width the picture is shifted right, to leave room for UI on the left. */
  viewShift?: number
  /** Resting yaw of the subject and how far the idle turntable sways it. */
  baseYaw?: number
  sway?: number
  bokeh?: { focus: number; aperture: number; maxblur: number }
  afterimage?: number
  setCharacter?: (modelPath: string, fallbackTint?: string | null) => void
  setWeapon?: (weaponId: ArmoryWeaponId) => void
  playEmote?: (emoteId: EmoteId | null) => void
  update: (t: number, dt: number, fx: Effects) => void
  dispose: () => void
}

const noop = () => undefined

function track<T extends { dispose: () => void }>(list: { dispose: () => void }[], o: T): T {
  list.push(o)
  return o
}

function spot(color: string, intensity: number, pos: [number, number, number], target: THREE.Object3D, angle = 0.4, shadow = true) {
  const l = new THREE.SpotLight(color, intensity, 0, angle, 0.55, 1.4)
  l.position.set(...pos)
  l.target = target
  l.castShadow = shadow
  l.shadow.mapSize.set(2048, 2048)
  l.shadow.bias = -0.0002
  return l
}

/** Prompt 3: rifle presentation on a dark gunsmith bench with out-of-focus tools. */
export function buildArmory(): ShowScene {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const tex = buildTextures()
  owned.push(tex.metal.map, tex.metal.bump)
  const benchMat = track(owned, new THREE.MeshStandardMaterial({ map: tex.metal.map, bumpMap: tex.metal.bump, color: '#6b7380', roughness: 0.55, metalness: 0.7 }))
  const dark = track(owned, new THREE.MeshStandardMaterial({ color: '#15181d', roughness: 0.6, metalness: 0.5 }))
  const steel = track(owned, new THREE.MeshStandardMaterial({ color: '#8b95a3', roughness: 0.3, metalness: 0.95 }))
  const orange = track(owned, new THREE.MeshStandardMaterial({ color: '#c8581e', roughness: 0.5, metalness: 0.2 }))

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    track(owned, geo)
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.set(rx, ry, rz)
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
    return m
  }
  add(new THREE.BoxGeometry(9, 0.12, 3.4), benchMat, 0, -0.06, -0.4)
  add(new THREE.BoxGeometry(12, 5, 0.2), dark, 0, 2.4, -2.4)
  // out-of-focus tools
  add(new THREE.BoxGeometry(0.5, 0.42, 0.42), dark, -2.2, 0.21, -1.3)
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 14), steel, -2.2, 0.67, -1.3)
  add(new THREE.BoxGeometry(0.9, 0.04, 0.12), steel, 1.9, 0.02, -0.9, 0, 0.6, 0)
  add(new THREE.BoxGeometry(0.7, 0.5, 0.5), orange, 2.5, 0.25, -1.5)
  add(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 16), steel, 1.3, 0.15, -1.7)
  for (let i = 0; i < 9; i++) add(new THREE.BoxGeometry(0.05, 0.6 + (i % 3) * 0.2, 0.05), steel, -3.2 + i * 0.5, 1.9, -2.25)
  add(new THREE.BoxGeometry(1.4, 0.04, 0.3), dark, 0.6, 2.7, -2.2)
  // V-block cradles
  for (const x of [-0.45, 0.35]) {
    add(new THREE.BoxGeometry(0.12, 0.22, 0.26), dark, x, 0.11, 0)
    add(new THREE.BoxGeometry(0.14, 0.02, 0.08), orange, x, 0.23, 0)
  }

  const subject = new THREE.Group()
  const rifle = buildDetailedRifle({ suppressor: true, holo: false })
  rifle.group.scale.setScalar(1.15)
  rifle.group.rotation.set(0.05, 0, -0.04)
  rifle.group.position.set(0.1, 0.36, 0)
  subject.add(rifle.group)
  g.add(subject)

  let activeMeshyWeapon: THREE.Group | null = null
  let weaponReq = 0
  const setWeapon = (weaponId: ArmoryWeaponId) => {
    const req = ++weaponReq
    loadArmoryWeaponMesh(weaponId)
      .then((mesh) => {
        if (req !== weaponReq) return
        rifle.group.visible = false
        if (activeMeshyWeapon) {
          subject.remove(activeMeshyWeapon)
          activeMeshyWeapon = null
        }
        activeMeshyWeapon = mesh
        subject.add(mesh)
      })
      .catch((err) => {
        console.error('[ArcStrike] Failed to load 3D weapon:', weaponId, err)
        if (req !== weaponReq) return
        rifle.group.visible = true
      })
  }
  setWeapon('ar47')

  // Realistic balanced gunsmith studio lighting (preserves real dark metal, polymer & carbon-fiber textures with zero white blowout)
  g.add(new THREE.AmbientLight('#c7d2e0', 0.38))
  g.add(new THREE.HemisphereLight('#dce6f2', '#2b3038', 0.5))
  g.add(spot('#fff4e0', 55, [2.2, 3.0, 2.6], subject, 0.55, false))
  g.add(spot('#9bc0ff', 38, [-2.8, 2.2, -1.8], subject, 0.6, false))
  g.add(spot('#ffe8c8', 24, [-1.4, 1.3, 2.8], subject, 0.6, false))

  return {
    group: g, subject, camera: { pos: [0.05, 0.72, 2.35], target: [0.05, 0.38, 0], fov: 32 }, env: 'studio', background: '#141922', exposure: 0.78,
    sway: 0.1,
    setWeapon,
    update: noop,
    dispose: () => {
      weaponReq++
      owned.forEach((o) => o.dispose())
      rifle.dispose()
    },
  }
}

/** Prompt 4: full-body operator concept sheet under strong side lighting. */
export function buildOperator(): ShowScene {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const floorMat = track(owned, new THREE.MeshStandardMaterial({ color: '#0d1420', roughness: 0.35, metalness: 0.6 }))
  const floor = new THREE.Mesh(track(owned, new THREE.CircleGeometry(3.4, 64)), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  g.add(floor)
  const ring = new THREE.Mesh(
    track(owned, new THREE.RingGeometry(1.05, 1.08, 96)),
    track(owned, new THREE.MeshBasicMaterial({ color: '#acc6e9', transparent: true, opacity: 0.6, toneMapped: false })),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.005
  g.add(ring)

  const subject = new THREE.Group()
  g.add(subject)
  let attach = attachSoldier(subject, 'ready', undefined, (sol) => sol.root.scale.setScalar(1.06))

  const setCharacter = (modelPath: string) => {
    attach.dispose()
    attach = attachSoldier(subject, 'ready', undefined, (sol) => sol.root.scale.setScalar(1.06), modelPath)
  }

  g.add(new THREE.AmbientLight('#26324a', 0.5))
  const key = new THREE.DirectionalLight('#fff3de', 4.6)
  key.position.set(4, 3, 0.6)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -3
  key.shadow.camera.right = 3
  key.shadow.camera.top = 3
  key.shadow.camera.bottom = -1
  key.shadow.bias = -0.0003
  g.add(key)
  const rim = new THREE.DirectionalLight('#7aa2ff', 1.4)
  rim.position.set(-3, 2.5, -3)
  g.add(rim)

  return {
    group: g, subject, camera: { pos: [0, 1.15, 4.6], target: [0, 1.0, 0], fov: 32 }, env: 'studio', background: '#080d16', exposure: 0.95, sway: 0,
    setCharacter,
    update: (t) => {
      if (attach.active) attach.update(t)
    },
    dispose: () => {
      attach.dispose()
      owned.forEach((o) => o.dispose())
    },
  }
}

/** Prompt 1: waist-down counter-strafe on sunlit pavement with yellow lane markings. */
export function buildMovement(): ShowScene {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const tex = buildTextures()
  tex.concrete.map.repeat.set(10, 5)
  tex.concrete.bump.repeat.set(10, 5)
  owned.push(tex.concrete.map, tex.concrete.bump)
  const road = new THREE.Mesh(
    track(owned, new THREE.PlaneGeometry(40, 20)),
    track(owned, new THREE.MeshStandardMaterial({ map: tex.concrete.map, bumpMap: tex.concrete.bump, bumpScale: 2.2, roughness: 0.95 })),
  )
  road.rotation.x = -Math.PI / 2
  road.receiveShadow = true
  g.add(road)
  const paint = track(owned, new THREE.MeshStandardMaterial({ color: '#e9b83a', roughness: 0.6 }))
  const strip = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(track(owned, new THREE.BoxGeometry(w, 0.01, d)), paint)
    m.position.set(x, 0.006, z)
    m.receiveShadow = true
    g.add(m)
  }
  strip(0, -0.9, 40, 0.16)
  strip(0, 1.4, 40, 0.16)
  for (let x = -18; x < 18; x += 2.2) strip(x, 0.25, 1.2, 0.12)

  const subject = new THREE.Group()
  const op = buildCharacter('ct')
  op.root.rotation.y = 0.3 // three-quarter to camera, strafing sideways along +X
  subject.add(op.root)
  g.add(subject)

  g.add(new THREE.AmbientLight('#8fb0e0', 0.5))
  const sun = new THREE.DirectionalLight('#fff0cf', 6.5)
  sun.position.set(-3, 3.2, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -4
  sun.shadow.camera.right = 4
  sun.shadow.camera.top = 3
  sun.shadow.camera.bottom = -3
  sun.shadow.bias = -0.0002
  g.add(sun)

  const T = 3.4
  let lastDust = 0
  return {
    group: g, subject: null, camera: { pos: [0.1, 0.72, 3.0], target: [0.1, 0.62, 0], fov: 36 }, env: 'sky', background: '#9db8d8',
    fog: { color: '#d9c9ac', density: 0.015 }, exposure: 1.1,
    update: (time, _dt, fx) => {
      const t = time % T
      const run = 2.4
      const stopAt = 0.9
      const brake = 0.1
      const x0 = 0.1 - (run * stopAt + (run * brake) / 2)
      let x: number
      if (t < stopAt) x = x0 + run * t
      else if (t < stopAt + brake) {
        const u = t - stopAt
        x = x0 + run * stopAt + run * (u - (u * u) / (2 * brake))
      } else x = x0 + run * stopAt + (run * brake) / 2
      subject.position.x = x
      const moving = t < stopAt + brake
      const amp = t < stopAt ? 0.5 : moving ? 0.5 * (1 - (t - stopAt) / brake) : 0
      const swing = Math.sin(time * 11) * amp
      const settle = Math.max(0, t - (stopAt + brake))
      const shift = 1 - Math.exp(-settle * 6)
      // lead boot plants and braces while the trailing leg shifts weight sideways
      op.legL.rotation.z = moving ? 0.14 + swing : 0.14 - 0.18 * shift
      op.legR.rotation.z = moving ? 0.14 - swing : 0.14 + 0.16 * shift
      op.legL.rotation.x = moving ? Math.abs(swing) * 0.3 : -0.05 * shift
      op.legR.rotation.x = moving ? -Math.abs(swing) * 0.3 : 0.18 * shift
      op.body.rotation.z = moving ? -0.1 : -0.1 + 0.18 * shift
      if (t > stopAt && t < stopAt + 0.28 && time - lastDust > 0.035) {
        lastDust = time
        fx.dust(new THREE.Vector3(subject.position.x + 0.12, 0.03, 0.12), 3, 1.7)
      }
      if (t < stopAt && time - lastDust > 0.2) {
        lastDust = time
        fx.dust(new THREE.Vector3(subject.position.x - 0.2, 0.03, 0.1), 1, 0.7)
      }
    },
    dispose: () => {
      owned.forEach((o) => o.dispose())
      op.dispose()
    },
  }
}

/** Prompt 5: hostile leaning out from a pillar, lit by his own muzzle flash in an orange-lit warehouse. */
export function buildThreat(): ShowScene {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const concrete = track(owned, new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.9, metalness: 0.05 }))
  const floor = new THREE.Mesh(track(owned, new THREE.PlaneGeometry(40, 30)), track(owned, new THREE.MeshStandardMaterial({ color: '#16191f', roughness: 0.7, metalness: 0.3 })))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  g.add(floor)
  const pillar = new THREE.Mesh(track(owned, new THREE.BoxGeometry(1.1, 6, 1.1)), concrete)
  pillar.position.set(-0.75, 3, 0)
  pillar.castShadow = true
  pillar.receiveShadow = true
  g.add(pillar)
  for (const x of [-7, 6]) {
    const p = new THREE.Mesh(pillar.geometry, concrete)
    p.position.set(x, 3, -4)
    g.add(p)
  }
  const wall = new THREE.Mesh(track(owned, new THREE.BoxGeometry(30, 8, 0.3)), concrete)
  wall.position.set(0, 4, -8)
  g.add(wall)

  const subject = new THREE.Group()
  const foe = buildCharacter('hostile')
  foe.root.position.set(0.15, 0, 0.2)
  foe.root.rotation.y = -0.4
  foe.body.rotation.z = -0.22
  foe.armR.rotation.x = -1.3
  subject.add(foe.root)
  g.add(subject)

  g.add(new THREE.AmbientLight('#4a5c7a', 0.85))
  const lampMat = track(owned, new THREE.MeshBasicMaterial({ color: '#ff8a3d', toneMapped: false }))
  const lights: THREE.PointLight[] = []
  for (const [x, y, z] of [[-5, 4.5, -5], [5, 4.5, -5], [0.5, 5, -6.5]] as const) {
    const l = new THREE.PointLight('#ff9a4d', 120, 26, 2)
    l.position.set(x, y, z)
    g.add(l)
    lights.push(l)
    const bulb = new THREE.Mesh(track(owned, new THREE.SphereGeometry(0.22, 12, 10)), lampMat)
    bulb.position.set(x, y, z)
    g.add(bulb)
  }
  const flash = new THREE.Vector3()
  let nextFlash = 0
  let smokeT = 0
  return {
    group: g, subject, camera: { pos: [0.1, 1.45, 3.4], target: [0.2, 1.25, 0], fov: 34 }, env: 'studio', background: '#161a24',
    fog: { color: '#2a1b12', density: 0.028 }, exposure: 1.15, sway: 0,
    update: (t, dt, fx) => {
      lights.forEach((l, i) => (l.intensity = 80 + Math.sin(t * 2.2 + i * 2) * 25))
      if (t > nextFlash) {
        nextFlash = t + 0.16
        foe.muzzle.getWorldPosition(flash)
        fx.botFlash(flash)
        fx.gunSmoke(flash, new THREE.Vector3(0.2, 0.1, 0.5))
      }
      smokeT -= dt
      if (smokeT <= 0) {
        smokeT = 0.35
        fx.puff(new THREE.Vector3((Math.random() - 0.5) * 6, 0.3 + Math.random(), 1 + Math.random() * 2), new THREE.Vector3(0.2, 0.1, -0.05), 1.2, 4, 5, '#7b6a5c', 0.22)
      }
    },
    dispose: () => {
      owned.forEach((o) => o.dispose())
      foe.dispose()
    },
  }
}

/** Gunshot acoustics: a muzzle flash and crystalline sound rings racing down a blocky concrete corridor. */
export function buildSound(): ShowScene {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const tex = buildTextures()
  owned.push(tex.concrete.map, tex.concrete.bump)
  const wallMat = track(owned, new THREE.MeshStandardMaterial({ map: tex.concrete.map, bumpMap: tex.concrete.bump, color: '#9aa4b2', roughness: 0.9 }))
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(track(owned, new THREE.BoxGeometry(w, h, d)), wallMat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
  }
  box(24, 0.3, 6, 0, -0.15, 0) // floor
  box(24, 0.3, 6, 0, 4.15, 0) // ceiling
  box(24, 4.4, 0.3, 0, 2, -2.9) // back wall
  for (const x of [-4, 1.5, 7]) {
    box(0.7, 4.3, 0.7, x, 2, -2.4) // blocky pillars
    box(0.7, 4.3, 0.7, x, 2, 2.4)
  }
  box(0.4, 1.4, 5.2, 10.5, 0.7, 0) // end-of-corridor block

  const subject = new THREE.Group()
  const rifle = buildDetailedRifle({ suppressor: false, holo: false })
  rifle.group.scale.setScalar(1.2)
  rifle.group.rotation.set(0, -Math.PI / 2, 0)
  rifle.group.position.set(-1.6, 1.3, 0)
  subject.add(rifle.group)
  g.add(subject)

  g.add(new THREE.AmbientLight('#5b6f8f', 1.15))
  const key = new THREE.PointLight('#dceaff', 75, 22, 2)
  key.position.set(-1, 3.6, 2)
  g.add(key)
  const rim = new THREE.PointLight('#ff9a4d', 45, 18, 2)
  rim.position.set(6, 2, -1.5)
  g.add(rim)

  const muzzle = new THREE.Vector3()
  const along = new THREE.Vector3(1, 0, 0)
  let next = 0.4
  return {
    group: g, subject: null, camera: { pos: [1.8, 1.55, 6.2], target: [2.6, 1.4, 0], fov: 38 }, env: 'studio', background: '#141a24',
    fog: { color: '#141a24', density: 0.015 }, exposure: 1.15, sway: 0,
    update: (t, _dt, fx) => {
      rifle.group.position.x = -1.6 - Math.max(0, 1 - (t % 1.1) * 8) * 0.06 // recoil shove
      if (t > next) {
        next = t + 1.1
        rifle.muzzle.getWorldPosition(muzzle)
        fx.botFlash(muzzle)
        fx.soundWave(muzzle, along, 2.2)
        fx.gunSmoke(muzzle, along)
        fx.burst(muzzle, along, '#ffe2b0', 12, 5)
      }
    },
    dispose: () => {
      owned.forEach((o) => o.dispose())
      rifle.dispose()
    },
  }
}

/**
 * Lobby: a sun-drenched sandy training hangar. Sunlight breaks through skylights as visible beams
 * and a CT operator stands in a breathing idle, rifle held across his chest.
 */
export function buildHangar(): ShowScene {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const tex = buildTextures()
  for (const set of [tex.plaster, tex.sand, tex.concrete, tex.wood, tex.metal]) owned.push(set.map, set.bump)

  // each surface gets its own texture repeat
  const tiled = (set: { map: THREE.Texture; bump: THREE.Texture }, rx: number, ry: number, color: string, rough = 0.9) => {
    const map = set.map.clone()
    const bump = set.bump.clone()
    for (const t of [map, bump]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(rx, ry)
      t.needsUpdate = true
      owned.push(t)
    }
    return track(owned, new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 0.6, color, roughness: rough }))
  }
  const sandMat = tiled(tex.sand, 9, 9, '#ead7a6')
  const wallMat = tiled(tex.plaster, 7, 2.4, '#e6cf9d')
  const roofMat = track(owned, new THREE.MeshStandardMaterial({ color: '#6f6857', roughness: 0.8, metalness: 0.2 }))
  const beamMat = track(owned, new THREE.MeshStandardMaterial({ color: '#3d4148', roughness: 0.55, metalness: 0.7 }))
  const woodMat = tiled(tex.wood, 1, 1, '#c79a63', 0.85)
  const bagMat = track(owned, new THREE.MeshStandardMaterial({ color: '#c9b283', roughness: 1 }))
  const olive = track(owned, new THREE.MeshStandardMaterial({ color: '#4d5c3f', roughness: 0.6, metalness: 0.5 }))
  const orange = track(owned, new THREE.MeshStandardMaterial({ color: '#e8793a', roughness: 0.7 }))
  const paint = track(owned, new THREE.MeshStandardMaterial({ color: '#e9b83a', roughness: 0.6 }))

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    track(owned, geo)
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.y = ry
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
    return m
  }
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, ry)

  // floor and walls
  const floor = mesh(new THREE.PlaneGeometry(44, 44), sandMat, 0, 0, -2)
  floor.rotation.x = -Math.PI / 2
  floor.castShadow = false
  mesh(new THREE.PlaneGeometry(34, 12), wallMat, 0, 6, -12).castShadow = false
  const left = mesh(new THREE.PlaneGeometry(26, 12), wallMat, -14, 6, -1, Math.PI / 2)
  const right = mesh(new THREE.PlaneGeometry(26, 12), wallMat, 14, 6, -1, -Math.PI / 2)
  left.castShadow = right.castShadow = false

  // roof with six skylights; slabs leave rectangular openings so the sun makes real light patches
  const ROOF_Y = 10
  const slab = (x0: number, x1: number, z0: number, z1: number) => box(x1 - x0, 0.5, z1 - z0, roofMat, (x0 + x1) / 2, ROOF_Y, (z0 + z1) / 2)
  const Z0 = -12.5
  const Z1 = 11
  for (const [a, b] of [[-14.5, -8.5], [-6.5, -2.5], [-0.5, 3.5], [5.5, 14.5]]) slab(a, b, Z0, Z1)
  for (const [a, b] of [[-8.5, -6.5], [-2.5, -0.5], [3.5, 5.5]]) {
    slab(a, b, Z0, -11)
    slab(a, b, -7, -5)
    slab(a, b, -1, Z1)
  }
  for (const z of [-10, -4, 2, 8]) box(29, 0.35, 0.35, beamMat, 0, ROOF_Y - 0.55, z)
  for (const z of [-10, -4, 2, 8]) for (const x of [-13.6, 13.6]) box(0.7, ROOF_Y, 0.7, beamMat, x, ROOF_Y / 2, z)

  // training props
  box(1.8, 1.4, 1.8, woodMat, 7.4, 0.7, -5.2)
  box(1.4, 1.1, 1.4, woodMat, 8.9, 0.55, -4.2, 0.4)
  box(1.2, 0.9, 1.2, woodMat, 7.9, 1.85, -5.0, 0.2)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) box(1.1, 0.34, 0.5, bagMat, -7 + i * 1.12, 0.17 + j * 0.34, -6.2, j * 0.05)
  for (const [x, z] of [[9.6, -1.6], [10.8, -2.2], [-9.5, -3.4]]) mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 10), olive, x, 0.55, z)
  for (const [x, z] of [[3.5, -9], [6, -9.6], [-3.2, -9.4]]) {
    box(0.6, 1.0, 0.16, orange, x, 1.2, z)
    mesh(new THREE.SphereGeometry(0.2, 8, 6), orange, x, 1.95, z)
    box(0.12, 0.7, 0.12, beamMat, x, 0.35, z)
  }
  // painted floor markings + tactical podium ring around the operator
  for (const [x, z, w, d] of [[0, -2.1, 5.2, 0.1], [0, 2.1, 5.2, 0.1], [-2.6, 0, 0.1, 4.3], [2.6, 0, 0.1, 4.3]]) {
    const m = new THREE.Mesh(track(owned, new THREE.BoxGeometry(w, 0.02, d)), paint)
    m.position.set(x, 0.015, z)
    m.receiveShadow = true
    g.add(m)
  }
  const podiumRingMat = track(
    owned,
    new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.45, toneMapped: false }),
  )
  const podiumRing = new THREE.Mesh(track(owned, new THREE.RingGeometry(0.95, 1.01, 64)), podiumRingMat)
  podiumRing.rotation.x = -Math.PI / 2
  podiumRing.position.y = 0.022
  g.add(podiumRing)

  // sunlight: direction travels from upper left-front down toward the back right
  const dir = new THREE.Vector3(0.45, -0.82, -0.35).normalize()
  const sun = new THREE.DirectionalLight('#ffe0ae', 3.6)
  sun.position.copy(dir).multiplyScalar(-38).add(new THREE.Vector3(0, 0, -2))
  sun.target.position.set(0, 0, -2)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 90 })
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.03
  g.add(sun, sun.target, new THREE.HemisphereLight('#ffeccb', '#9a7f52', 0.8))
  const rim = new THREE.SpotLight('#bcd8ff', 28, 0, 0.5, 0.7, 1.4)
  rim.position.set(3, 4.5, -4)
  rim.target.position.set(0, 1.2, 0)
  g.add(rim, rim.target)

  // volumetric light shafts: oblique prisms swept from each skylight along the sun direction
  const gradient = document.createElement('canvas')
  gradient.width = 4
  gradient.height = 128
  const gctx = gradient.getContext('2d')
  if (!gctx) throw new Error('2d canvas unavailable')
  const gg = gctx.createLinearGradient(0, 0, 0, 128)
  gg.addColorStop(0, '#ffffff')
  gg.addColorStop(0.55, '#8a8a8a')
  gg.addColorStop(1, '#262626')
  gctx.fillStyle = gg
  gctx.fillRect(0, 0, 4, 128)
  const alpha = track(owned, new THREE.CanvasTexture(gradient))
  const shaftMat = track(owned, new THREE.MeshBasicMaterial({
    color: '#fff0c8', transparent: true, opacity: 0.2, alphaMap: alpha, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
  }))
  const H = ROOF_Y - 0.25
  const shear = new THREE.Matrix4().set(1, dir.x / dir.y, 0, 0, 0, 1, 0, 0, 0, dir.z / dir.y, 1, 0, 0, 0, 0, 1)
  const windows: [number, number][] = [[-7.5, -9], [-1.5, -9], [4.5, -9], [-7.5, -3], [-1.5, -3], [4.5, -3]]
  for (const [cx, cz] of windows) {
    for (const k of [1, 0.55]) {
      const geo = new THREE.BoxGeometry(2 * k, H, 4 * k)
      geo.translate(0, -H / 2, 0)
      geo.applyMatrix4(shear)
      track(owned, geo)
      const m = new THREE.Mesh(geo, shaftMat)
      m.position.set(cx, ROOF_Y - 0.25, cz)
      m.renderOrder = 2
      g.add(m)
    }
  }

  // drifting dust motes inside the shafts
  const N = 220
  const motes = new Float32Array(N * 3)
  const seed = new Float32Array(N * 4)
  for (let i = 0; i < N; i++) {
    const [cx, cz] = windows[i % windows.length]
    seed.set([cx + (Math.random() - 0.5) * 1.8, cz + (Math.random() - 0.5) * 3.6, Math.random(), Math.random() * 6.28], i * 4)
  }
  const moteGeo = track(owned, new THREE.BufferGeometry())
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motes, 3))
  const moteMat = track(owned, new THREE.PointsMaterial({ size: 0.055, color: '#fff3d0', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
  const points = new THREE.Points(moteGeo, moteMat)
  points.frustumCulled = false
  g.add(points)

  // the operator: real 3D character on the glowing tactical podium (no blocky fallback flash)
  const slot = new THREE.Group()
  g.add(slot)
  let attach = attachSoldier(slot, 'ready')

  const setCharacter = (modelPath: string) => {
    attach.dispose()
    attach = attachSoldier(slot, 'ready', undefined, undefined, modelPath)
  }

  const playEmote = (emoteId: EmoteId | null) => {
    attach.playEmote(emoteId)
  }

  return {
    group: g, subject: slot, camera: { pos: [0, 1.38, 4.95], target: [0, 1.02, 0], fov: 31 }, env: 'studio', background: '#161b24',
    fog: { color: '#1b2230', density: 0.022 }, exposure: 0.92, viewShift: 0, baseYaw: 0, sway: 0,
    setCharacter,
    playEmote,
    update: (t, dt) => {
      podiumRingMat.opacity = 0.38 + Math.sin(t * 2.2) * 0.12
      if (attach.active) attach.update(t)
      shaftMat.opacity = 0.2 + Math.sin(t * 0.7) * 0.025
      for (let i = 0; i < N; i++) {
        const o = i * 4
        seed[o + 2] = (seed[o + 2] + dt * (0.015 + (i % 5) * 0.004)) % 1
        const f = seed[o + 2]
        const y = (ROOF_Y - 0.4) * (1 - f)
        const below = y - H // negative: distance under the skylight
        motes[i * 3] = seed[o] + (dir.x / dir.y) * below + Math.sin(t * 0.4 + seed[o + 3]) * 0.12
        motes[i * 3 + 1] = y
        motes[i * 3 + 2] = seed[o + 1] + (dir.z / dir.y) * below + Math.cos(t * 0.35 + seed[o + 3]) * 0.12
      }
      moteGeo.attributes.position.needsUpdate = true
    },
    dispose: () => {
      attach.dispose()
      owned.forEach((o) => o.dispose())
    },
  }
}
