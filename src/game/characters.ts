import * as THREE from 'three'
import { buildDetailedRifle, disposeWeaponAssets } from './weaponModels'

export type Faction = 'ct' | 'hostile'

export interface CharacterRig {
  root: THREE.Group
  body: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  armR: THREE.Group
  armL: THREE.Group
  /** Joint pivots below the hips and shoulders: knee bends with +x rotation, elbow bends with -x. */
  kneeL: THREE.Group
  kneeR: THREE.Group
  elbowL: THREE.Group
  elbowR: THREE.Group
  /** Pivots at the hips so the upper body can hunch or lean while the legs stay planted. */
  torso: THREE.Group
  head: THREE.Group
  /** The upper-body group that arms, head and rifle hang from. */
  upper: THREE.Group
  rifle: THREE.Group
  muzzle: THREE.Object3D
  dispose: () => void
}

type MatKey = 'camo' | 'gray' | 'boot' | 'carrier' | 'pouch' | 'strap' | 'helmet' | 'black' | 'skin' | 'glove' | 'plate' | 'rig' | 'hood' | 'eye' | 'lens' | 'metal' | 'neon'

let mats: Record<MatKey, THREE.Material> | null = null
const geos = new Map<string, THREE.BufferGeometry>()
const textures: THREE.Texture[] = []

function camoTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  // olive drab with hard-edged polygon patches, no noise
  ctx.fillStyle = '#66703f'
  ctx.fillRect(0, 0, 128, 128)
  const palette = ['#4f5a32', '#7d8450', '#3f4828', '#5b6536']
  let seed = 7
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = palette[i % palette.length]
    const cx = rnd() * 128
    const cy = rnd() * 128
    const r = 9 + rnd() * 18
    ctx.beginPath()
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + rnd() * 0.9
      const rr = r * (0.6 + rnd() * 0.6)
      const px = cx + Math.cos(a) * rr
      const py = cy + Math.sin(a) * rr
      if (k === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1.5, 1.5)
  t.magFilter = THREE.NearestFilter
  t.colorSpace = THREE.SRGBColorSpace
  textures.push(t)
  return t
}

function getMats(): Record<MatKey, THREE.Material> {
  if (mats) return mats
  const std = (color: string, roughness = 0.9, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true })
  mats = {
    camo: new THREE.MeshStandardMaterial({ map: camoTexture(), roughness: 1, metalness: 0, flatShading: true }),
    gray: std('#383c43', 0.9),
    boot: std('#14161a', 0.6, 0.1),
    carrier: std('#2f3338', 1),
    pouch: std('#272b30', 1),
    strap: std('#1d211b', 0.95),
    helmet: std('#2c3036', 0.95),
    black: std('#0f1013', 0.7, 0.2),
    skin: std('#c99a78', 0.7, 0),
    glove: std('#101215', 0.7, 0.1),
    plate: std('#22262b', 0.9),
    rig: std('#23272c', 0.9),
    hood: std('#2c3036', 0.95),
    eye: new THREE.MeshBasicMaterial({ color: '#cfe8ff', toneMapped: false }),
    lens: new THREE.MeshStandardMaterial({ color: '#1a0e06', emissive: '#ff8a3d', emissiveIntensity: 1.8, roughness: 0.2, metalness: 0.4 }),
    metal: std('#4a525e', 0.35, 0.85),
    neon: new THREE.MeshStandardMaterial({ color: '#39ff88', emissive: '#39ff88', emissiveIntensity: 0.4, roughness: 1, metalness: 0, flatShading: true }),
  }
  return mats
}

export function disposeCharacterAssets() {
  geos.forEach((g) => g.dispose())
  geos.clear()
  textures.forEach((t) => t.dispose())
  textures.length = 0
  if (mats) Object.values(mats).forEach((m) => m.dispose())
  mats = null
  disposeWeaponAssets()
}

function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geos.get(key)
  if (!g) {
    g = make()
    geos.set(key, g)
  }
  return g
}

/** Builds a soldier facing +Z with feet at the origin. */
export function buildCharacter(faction: Faction, detail = true): CharacterRig {
  const m = getMats()
  const ct = faction === 'ct'
  const root = new THREE.Group()
  const body = new THREE.Group()
  const legL = new THREE.Group()
  const legR = new THREE.Group()
  const armR = new THREE.Group()
  const armL = new THREE.Group()
  root.add(body)
  // upper body hangs from a hip-height pivot; children keep their feet-origin coordinates
  const torso = new THREE.Group()
  torso.position.y = 0.76
  const upper = new THREE.Group()
  upper.position.y = -0.76
  torso.add(upper)
  body.add(torso)

  const box = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo(`b${w}${h}${d}`, () => new THREE.BoxGeometry(w, h, d)), mat)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rx, 0, rz)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  const sphere = (parent: THREE.Object3D, r: number, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    const mesh = new THREE.Mesh(geo(`s${r}`, () => new THREE.SphereGeometry(r, 22, 16)), mat)
    mesh.position.set(x, y, z)
    mesh.scale.set(sx, sy, sz)
    mesh.castShadow = true
    parent.add(mesh)
    return mesh
  }

  const cloth = ct ? m.camo : m.gray

  // Legs: thigh and shin on a knee pivot, then boots and knee pads for the operator
  const knees: THREE.Group[] = []
  for (const [leg, x] of [[legL, -0.12], [legR, 0.12]] as const) {
    leg.position.set(x, 0.76, 0)
    box(leg, 0.18, 0.38, 0.2, cloth, 0, -0.19, 0)
    const knee = new THREE.Group()
    knee.position.set(0, -0.38, 0)
    leg.add(knee)
    knees.push(knee)
    box(knee, 0.17, 0.38, 0.19, cloth, 0, -0.19, 0)
    box(knee, 0.2, 0.2, 0.3, m.boot, 0, -0.3, 0.03)
    box(knee, 0.2, 0.07, 0.34, m.boot, 0, -0.36, 0.04)
    box(knee, 0.19, 0.05, 0.2, m.strap, 0, 0, 0) // joint band
    if (ct) {
      box(knee, 0.2, 0.15, 0.09, m.plate, 0, 0.02, 0.11)
      box(knee, 0.14, 0.09, 0.02, m.strap, 0, 0.02, 0.16)
    }
    body.add(leg)
  }

  // Torso and rig
  box(upper, 0.46, 0.62, 0.26, cloth, 0, 1.08, 0)
  box(upper, 0.48, 0.2, 0.27, cloth, 0, 0.72, 0)
  box(upper, 0.5, 0.08, 0.3, m.strap, 0, 0.8, 0) // belt
  if (ct) {
    box(upper, 0.46, 0.5, 0.1, m.carrier, 0, 1.12, 0.17)
    box(upper, 0.44, 0.5, 0.09, m.carrier, 0, 1.12, -0.17)
    box(upper, 0.5, 0.14, 0.3, m.carrier, 0, 0.9, 0)
    for (const px of [-0.14, 0, 0.14]) {
      box(upper, 0.11, 0.15, 0.07, m.pouch, px, 0.98, 0.25)
      box(upper, 0.11, 0.035, 0.075, m.strap, px, 1.06, 0.25)
    }
    box(upper, 0.12, 0.1, 0.07, m.pouch, -0.18, 1.2, 0.24)
    box(upper, 0.12, 0.1, 0.07, m.pouch, 0.18, 1.2, 0.24)
    box(upper, 0.08, 0.08, 0.05, m.plate, 0, 1.22, 0.23)
    for (const sx of [-0.15, 0.15]) box(upper, 0.09, 0.1, 0.3, m.carrier, sx, 1.38, 0) // shoulder straps
    // radio with antenna and coiled wire
    box(upper, 0.07, 0.13, 0.05, m.black, -0.2, 1.3, 0.24)
    const ant = new THREE.Mesh(geo('ant', () => new THREE.CylinderGeometry(0.006, 0.004, 0.22, 6)), m.black)
    ant.position.set(-0.2, 1.46, 0.24)
    upper.add(ant)
    const coil = new THREE.Mesh(
      geo('coil', () => {
        const pts: THREE.Vector3[] = []
        for (let i = 0; i <= 60; i++) {
          const t = i / 60
          const a = t * Math.PI * 2 * 7
          pts.push(new THREE.Vector3(-0.2 + t * 0.1 + Math.cos(a) * 0.012, 1.3 - t * 0.2 + Math.sin(a) * 0.012, 0.25))
        }
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 0.0035, 5)
      }),
      m.black,
    )
    upper.add(coil)
  } else {
    box(upper, 0.44, 0.3, 0.1, m.rig, 0, 1.12, 0.17)
    for (const px of [-0.15, -0.05, 0.05, 0.15]) box(upper, 0.08, 0.13, 0.06, m.pouch, px, 1.04, 0.24)
    for (const sx of [-0.14, 0.14]) box(upper, 0.06, 0.12, 0.28, m.strap, sx, 1.38, 0)
    box(upper, 0.1, 0.1, 0.06, m.lens, 0.2, 1.2, 0.23) // warning strobe on the rig
  }

  // Head
  const head = new THREE.Group()
  head.position.set(0, 1.62, 0)
  upper.add(head)
  box(upper, 0.13, 0.12, 0.13, ct ? m.black : m.hood, 0, 1.47, 0)
  if (ct) {
    sphere(head, 0.2, m.black, 0, 0, 0, 0.92, 1, 0.98) // balaclava
    box(head, 0.2, 0.05, 0.05, m.skin, 0, 0.02, 0.185) // eye slit
    box(head, 0.035, 0.022, 0.012, m.eye, -0.05, 0.022, 0.212)
    box(head, 0.035, 0.022, 0.012, m.eye, 0.05, 0.022, 0.212)
    const shell = new THREE.Mesh(geo('helm', () => new THREE.SphereGeometry(0.235, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)), m.helmet)
    shell.position.set(0, 0.04, -0.005)
    shell.castShadow = true
    head.add(shell)
    box(head, 0.5, 0.025, 0.05, m.helmet, 0, 0.065, 0.0)
    box(head, 0.06, 0.1, 0.06, m.black, 0, 0.14, 0.19) // NVG mount
    for (const nx of [-0.05, 0.05]) {
      const tube = new THREE.Mesh(geo('nvg', () => new THREE.CylinderGeometry(0.032, 0.032, 0.09, 14)), m.black)
      tube.rotation.x = -0.4
      tube.position.set(nx, 0.24, 0.17)
      head.add(tube)
    }
    for (const sx of [-0.235, 0.235]) box(head, 0.02, 0.05, 0.12, m.metal, sx, 0.0, 0.0) // side rails
    for (const sx of [-0.225, 0.225]) box(head, 0.045, 0.1, 0.1, m.neon, sx, -0.04, -0.01) // headset ear cups
    box(head, 0.012, 0.012, 0.15, m.strap, -0.2, -0.085, 0.1)
    box(head, 0.03, 0.03, 0.03, m.neon, -0.2, -0.085, 0.185) // mic tip
  } else {
    sphere(head, 0.225, m.hood, 0, 0.01, -0.01, 0.95, 1.02, 1)
    const cowl = new THREE.Mesh(geo('cowl', () => new THREE.ConeGeometry(0.24, 0.22, 16, 1, true)), m.hood)
    cowl.position.set(0, -0.2, 0)
    cowl.rotation.x = Math.PI
    head.add(cowl)
    box(head, 0.3, 0.08, 0.06, m.black, 0, 0.03, 0.19) // goggles
    box(head, 0.12, 0.06, 0.03, m.lens, -0.075, 0.03, 0.225)
    box(head, 0.12, 0.06, 0.03, m.lens, 0.075, 0.03, 0.225)
  }

  // Arms: upper arm on a shoulder pivot, forearm and glove on an elbow pivot
  const elbows: THREE.Group[] = []
  for (const [arm, x, gy, rot] of [
    [armR, 0.33, -0.25, [-1.2, 0, 0]],
    [armL, -0.33, -0.27, [-1.25, 0, -0.42]],
  ] as const) {
    arm.position.set(x, 1.34, 0)
    box(arm, 0.14, 0.29, 0.15, cloth, 0, -0.115, 0.05)
    const elbow = new THREE.Group()
    elbow.position.set(0, -0.26, 0)
    arm.add(elbow)
    elbows.push(elbow)
    box(elbow, 0.13, 0.25, 0.14, cloth, 0, -0.12, 0.05)
    box(elbow, 0.12, 0.12, 0.13, m.glove, 0, gy, 0.08)
    box(elbow, 0.145, 0.045, 0.155, m.strap, 0, 0.0, 0.05) // joint band
    if (ct) {
      box(elbow, 0.12, 0.03, 0.06, m.plate, 0, gy + 0.07, 0.15) // knuckle guard
      box(arm, 0.025, 0.08, 0.08, m.neon, Math.sign(x) * 0.082, -0.05, 0.05) // shoulder patch
    }
    arm.rotation.set(rot[0], rot[1], rot[2])
    upper.add(arm)
  }

  const rifle = buildDetailedRifle({ suppressor: ct, holo: false, detail })
  rifle.group.scale.setScalar(0.78)
  rifle.group.rotation.set(1.2, Math.PI, 0)
  rifle.group.position.set(-0.1, -0.42, 0.26)
  armR.add(rifle.group)

  root.traverse((o) => {
    o.frustumCulled = false
  })

  return { root, body, legL, legR, armR, armL, kneeL: knees[0], kneeR: knees[1], elbowL: elbows[1], elbowR: elbows[0], torso, head, upper, rifle: rifle.group, muzzle: rifle.muzzle, dispose: () => rifle.dispose() }
}

/**
 * Two-bone reach: points the arm at `target` (in the rig's upper-body space) bending the elbow toward `pole`.
 */
export function reachArm(rig: CharacterRig, side: 'L' | 'R', target: THREE.Vector3, pole: THREE.Vector3) {
  const arm = side === 'R' ? rig.armR : rig.armL
  const elbow = side === 'R' ? rig.elbowR : rig.elbowL
  const U = 0.26
  const F = 0.25
  const shoulder = arm.position
  const toTarget = target.clone().sub(shoulder)
  const dn = toTarget.clone().normalize()
  const dist = THREE.MathUtils.clamp(toTarget.length(), Math.abs(U - F) + 0.01, U + F - 0.005)
  const cosA = THREE.MathUtils.clamp((U * U + dist * dist - F * F) / (2 * U * dist), -1, 1)
  const a = Math.acos(cosA)
  const perp = pole.clone().addScaledVector(dn, -pole.dot(dn)).normalize()
  const upperDir = dn.clone().multiplyScalar(Math.cos(a)).addScaledVector(perp, Math.sin(a)).normalize()
  const elbowPos = shoulder.clone().addScaledVector(upperDir, U)
  const foreDir = target.clone().sub(elbowPos).normalize()
  const down = new THREE.Vector3(0, -1, 0)
  const qa = new THREE.Quaternion().setFromUnitVectors(down, upperDir)
  const qf = new THREE.Quaternion().setFromUnitVectors(down, foreDir)
  arm.quaternion.copy(qa)
  elbow.quaternion.copy(qa.clone().invert().multiply(qf))
}

/** Poses the rifle diagonally across the chest with both hands on it and the elbows bent down and out. */
export function holdRifleAcrossChest(rig: CharacterRig) {
  const dir = new THREE.Vector3(-0.8, 0.5, 0.25).normalize()
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir)
  const upNow = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
  const wantUp = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize()
  const roll = Math.atan2(new THREE.Vector3().crossVectors(upNow, wantUp).dot(dir), upNow.dot(wantUp))
  q.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, roll))
  const centre = new THREE.Vector3(0.02, 1.08, 0.36)
  rig.rifle.removeFromParent()
  rig.upper.add(rig.rifle)
  rig.rifle.scale.setScalar(0.78)
  rig.rifle.quaternion.copy(q)
  rig.rifle.position.copy(centre)
  const handAt = (local: THREE.Vector3) => local.multiplyScalar(0.78).applyQuaternion(q).add(centre)
  reachArm(rig, 'R', handAt(new THREE.Vector3(0, -0.12, -0.04)), new THREE.Vector3(0.6, -1, -0.5))
  reachArm(rig, 'L', handAt(new THREE.Vector3(0, -0.03, -0.46)), new THREE.Vector3(-0.6, -1, -0.5))
}
