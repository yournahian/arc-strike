import * as THREE from 'three'
import { buildCharacter, holdRifleAcrossChest, type CharacterRig } from './characters'
import type { ShowScene } from './showcaseScenes'
import { attachSoldier } from './soldierModel'

type Disposable = { dispose: () => void }

/** Outlines every mesh edge so the blocky topology reads clearly. */
function addEdges(root: THREE.Object3D, color: string, opacity: number, owned: Disposable[]) {
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity })
  owned.push(mat)
  const cache = new Map<string, THREE.EdgesGeometry>()
  const meshes: THREE.Mesh<THREE.BufferGeometry>[] = []
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh<THREE.BufferGeometry>)
  })
  for (const mesh of meshes) {
    let eg = cache.get(mesh.geometry.uuid)
    if (!eg) {
      eg = new THREE.EdgesGeometry(mesh.geometry, 28)
      cache.set(mesh.geometry.uuid, eg)
      owned.push(eg)
    }
    const lines = new THREE.LineSegments(eg, mat)
    lines.scale.setScalar(1.003)
    lines.raycast = () => undefined
    mesh.add(lines)
  }
}

function tPose(rig: CharacterRig) {
  rig.armR.rotation.set(0, 0, Math.PI / 2)
  rig.armL.rotation.set(0, 0, -Math.PI / 2)
  rig.elbowR.rotation.set(0, 0, 0)
  rig.elbowL.rotation.set(0, 0, 0)
  rig.legL.rotation.set(0, 0, -0.05)
  rig.legR.rotation.set(0, 0, 0.05)
  rig.rifle.visible = false
}

function guideLines(owned: Disposable[], xMin: number, xMax: number): THREE.LineSegments {
  const pts: number[] = []
  // feet, knees, hips, shoulders, top of the head
  for (const y of [0, 0.38, 0.76, 1.34, 1.9]) pts.push(xMin, y, -1, xMax, y, -1)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  const mat = new THREE.LineBasicMaterial({ color: '#5b6068', transparent: true, opacity: 0.55 })
  owned.push(geo, mat)
  return new THREE.LineSegments(geo, mat)
}

/** Orthographic-style reference sheet: front, side and back views in a rigid T-pose under flat light. */
export function buildSheet(): ShowScene {
  const g = new THREE.Group()
  const owned: Disposable[] = []
  const attachments: ReturnType<typeof attachSoldier>[] = []
  g.add(new THREE.AmbientLight('#ffffff', 2.4))
  g.add(new THREE.HemisphereLight('#ffffff', '#d5d8de', 0.9))
  const views: [number, number][] = [
    [-2.0, 0], // front
    [0, Math.PI / 2], // side profile
    [2.0, Math.PI], // back
  ]
  const holders: THREE.Group[] = []
  for (const [x, yaw] of views) {
    const holder = new THREE.Group()
    holder.position.x = x
    holder.rotation.y = yaw
    g.add(holder)
    holders.push(holder)
    attachments.push(attachSoldier(holder, 'ready'))
  }
  g.add(guideLines(owned, -3.6, 3.6))
  const setCharacter = (modelPath: string) => {
    attachments.forEach((a) => a.dispose())
    attachments.length = 0
    for (const h of holders) {
      attachments.push(attachSoldier(h, 'ready', undefined, undefined, modelPath))
    }
  }
  return {
    group: g,
    subject: null,
    camera: { pos: [0, 1.0, 22], target: [0, 0.98, 0], fov: 12.5 },
    env: 'none',
    background: '#8d9096',
    exposure: 1.0,
    setCharacter,
    update: (t) => {
      attachments.forEach((a) => {
        if (a.active) a.update(t)
      })
    },
    dispose: () => {
      attachments.forEach((a) => a.dispose())
      owned.forEach((o) => o.dispose())
    },
  }
}

/** Palette guide: one operator in flat, matte color blocking on a neutral backdrop. */
export function buildPalette(): ShowScene {
  const g = new THREE.Group()
  const owned: Disposable[] = []
  g.add(new THREE.AmbientLight('#ffffff', 2.1))
  g.add(new THREE.HemisphereLight('#ffffff', '#c9ccd2', 0.7))
  const sun = new THREE.DirectionalLight('#ffffff', 0.9)
  sun.position.set(2, 4, 5)
  g.add(sun)
  const op = buildCharacter('ct', true)
  holdRifleAcrossChest(op)
  op.legL.rotation.z = -0.1
  op.legR.rotation.z = 0.1
  g.add(op.root)
  op.root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = false
      o.receiveShadow = false
    }
  })
  return {
    group: g,
    subject: op.root,
    camera: { pos: [0, 1.15, 5.4], target: [0, 0.95, 0], fov: 32 },
    env: 'none',
    background: '#8d9096',
    exposure: 1.0,
    baseYaw: -0.35,
    sway: 0,
    update: () => undefined,
    dispose: () => {
      owned.forEach((o) => o.dispose())
      op.dispose()
    },
  }
}

/** Idle stance test: hips dropped, one leg forward with bent knees, rifle held with both hands across the chest. */
export function buildPose(): ShowScene {
  const g = new THREE.Group()
  const owned: Disposable[] = []
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: '#a4a9b1', roughness: 0.95 }))
  owned.push(floor.geometry, floor.material)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  g.add(floor)

  // three-point studio lighting
  g.add(new THREE.HemisphereLight('#dfe6f2', '#50555e', 0.55))
  const key = new THREE.DirectionalLight('#fff4e0', 3.4)
  key.position.set(3.2, 5.2, 4)
  key.target.position.set(0, 0.9, 0)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -3
  key.shadow.camera.right = 3
  key.shadow.camera.top = 3
  key.shadow.camera.bottom = -3
  key.shadow.camera.near = 1
  key.shadow.camera.far = 14
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  g.add(key, key.target)
  const fill = new THREE.DirectionalLight('#b5cdf5', 0.9)
  fill.position.set(-4, 2.2, 3)
  g.add(fill)
  const rim = new THREE.DirectionalLight('#a9c8ff', 2.4)
  rim.position.set(-2, 3.5, -4.5)
  g.add(rim)

  const slot = new THREE.Group()
  g.add(slot)
  let attach = attachSoldier(slot, 'stance')

  const setCharacter = (modelPath: string) => {
    attach.dispose()
    attach = attachSoldier(slot, 'stance', undefined, undefined, modelPath)
  }

  return {
    group: g,
    subject: slot,
    camera: { pos: [2.3, 1.35, 3.7], target: [0, 0.85, 0], fov: 30 },
    env: 'none',
    background: '#1b1e25',
    fog: { color: '#1b1e25', density: 0.03 },
    exposure: 1.0,
    baseYaw: -0.25,
    sway: 0,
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
