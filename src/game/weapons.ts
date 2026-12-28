import * as THREE from 'three'
import type { WeaponId } from './types'
import { buildDetailedRifle } from './weaponModels'

export interface ViewModel {
  group: THREE.Group
  muzzle: THREE.Object3D
  /** Where spent brass leaves the weapon. */
  ejection: THREE.Object3D
  /** Vertical offset that lines the sight up with the eye when aiming down sights. */
  adsY: number
  dispose: () => void
}

const BODY = '#18222f'
const ACCENT = '#acc6e9'

export interface SkinLook {
  tint: string
  accent: string
}

/** Tints the weapon (not the arms) with a purchased skin, or restores the stock finish when `skin` is null. */
export function applySkin(vm: ViewModel, skin: SkinLook | null) {
  const tint = skin ? new THREE.Color(skin.tint) : null
  vm.group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.userData.noSkin) return
    if (!mesh.userData.skinBase) {
      const own = mesh.material.clone() as THREE.MeshStandardMaterial
      mesh.material = own
      mesh.userData.skinBase = { color: own.color.clone(), emissive: own.emissive?.clone(), intensity: own.emissiveIntensity }
    }
    const base = mesh.userData.skinBase as { color: THREE.Color; emissive?: THREE.Color; intensity: number }
    const mat = mesh.material as THREE.MeshStandardMaterial
    if (!mat.color) return
    if (tint && skin) {
      mat.color.copy(base.color).lerp(tint, 0.78)
      if (mat.emissive) {
        mat.emissive.set(skin.accent)
        mat.emissiveIntensity = 0.16
      }
    } else {
      mat.color.copy(base.color)
      if (mat.emissive && base.emissive) {
        mat.emissive.copy(base.emissive)
        mat.emissiveIntensity = base.intensity
      }
    }
  })
}

/** Builds a first-person weapon plus forearms from primitives. Barrel points down -Z. */
export function buildViewModel(id: WeaponId): ViewModel {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const body = new THREE.MeshStandardMaterial({ color: BODY, metalness: 0.85, roughness: 0.32, envMapIntensity: 1.4 })
  const steel = new THREE.MeshStandardMaterial({ color: '#2c3a4d', metalness: 0.95, roughness: 0.22, envMapIntensity: 1.6 })
  const accent = new THREE.MeshStandardMaterial({ color: ACCENT, metalness: 0.4, roughness: 0.4, emissive: '#3a5a86', emissiveIntensity: 0.55 })
  const sleeve = new THREE.MeshStandardMaterial({ color: '#122d45', roughness: 0.85 })
  const glove = new THREE.MeshStandardMaterial({ color: '#0b1522', roughness: 0.7 })
  sleeve.userData.noSkin = true
  glove.userData.noSkin = true
  owned.push(body, steel, accent, sleeve, glove)

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d)
    owned.push(geo)
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    mesh.rotation.x = rx
    g.add(mesh)
    return mesh
  }
  const cyl = (r: number, len: number, m: THREE.Material, x: number, y: number, z: number) => {
    const geo = new THREE.CylinderGeometry(r, r, len, 16)
    owned.push(geo)
    const mesh = new THREE.Mesh(geo, m)
    mesh.rotation.x = Math.PI / 2
    mesh.position.set(x, y, z)
    g.add(mesh)
    return mesh
  }

  let muzzleZ = -0.5
  let muzzleObj: THREE.Object3D | null = null
  let ejectObj: THREE.Object3D | null = null
  let adsY = 0.08
  switch (id) {
    case 'p9':
      box(0.05, 0.07, 0.26, steel, 0, 0.02, -0.16)
      box(0.052, 0.012, 0.2, accent, 0, 0.058, -0.16)
      box(0.04, 0.12, 0.06, body, 0, -0.06, -0.03, 0.22)
      cyl(0.012, 0.05, body, 0, 0.02, -0.3)
      muzzleZ = -0.34
      break
    case 'mpz':
      box(0.06, 0.09, 0.34, body, 0, 0, -0.2)
      box(0.062, 0.014, 0.3, accent, 0, 0.05, -0.2)
      box(0.04, 0.15, 0.05, steel, 0, -0.11, -0.2, 0.08)
      box(0.04, 0.1, 0.06, body, 0, -0.07, -0.05, 0.22)
      box(0.05, 0.07, 0.18, body, 0, -0.01, 0.04)
      cyl(0.014, 0.12, steel, 0, 0.012, -0.43)
      // open reflex frame with an empty window
      box(0.05, 0.01, 0.08, body, 0, 0.05, -0.2)
      box(0.006, 0.04, 0.07, body, -0.022, 0.075, -0.2)
      box(0.006, 0.04, 0.07, body, 0.022, 0.075, -0.2)
      box(0.05, 0.008, 0.07, body, 0, 0.099, -0.2)
      adsY = 0.075
      muzzleZ = -0.5
      break
    case 'ar47': {
      const rifle = buildDetailedRifle({ suppressor: true, holo: true })
      g.add(rifle.group)
      owned.push({ dispose: rifle.dispose })
      muzzleObj = rifle.muzzle
      ejectObj = rifle.ejection
      adsY = 0.085
      break
    }
    case 'longarc':
      box(0.06, 0.1, 0.54, body, 0, 0, -0.2)
      cyl(0.018, 0.9, steel, 0, 0.012, -0.9)
      box(0.052, 0.1, 0.3, steel, 0, -0.012, 0.18)
      cyl(0.036, 0.3, accent, 0, 0.092, -0.22)
      cyl(0.045, 0.06, body, 0, 0.092, -0.38)
      cyl(0.045, 0.06, body, 0, 0.092, -0.06)
      box(0.04, 0.08, 0.05, steel, 0, -0.1, -0.12, 0.18)
      muzzleZ = -1.38
      break
  }

  // Forearms
  const rArm = box(0.075, 0.075, 0.5, sleeve, 0.07, -0.12, 0.28, 0.35)
  rArm.rotation.y = -0.18
  box(0.07, 0.07, 0.1, glove, 0.04, -0.1, 0.02, 0.2)
  const lArm = box(0.075, 0.075, 0.5, sleeve, -0.12, -0.16, -0.14, 0.12)
  lArm.rotation.y = 0.5
  box(0.07, 0.07, 0.1, glove, -0.04, -0.06, -0.3, 0.1)

  g.traverse((o) => {
    o.frustumCulled = false
    if (o instanceof THREE.Mesh) o.castShadow = false
  })

  let muzzle = muzzleObj
  if (!muzzle) {
    muzzle = new THREE.Object3D()
    muzzle.position.set(0, 0.015, muzzleZ)
    g.add(muzzle)
  }
  let ejection = ejectObj
  if (!ejection) {
    ejection = new THREE.Object3D()
    ejection.position.set(0.04, 0.025, -0.12)
    g.add(ejection)
  }

  return { group: g, muzzle, ejection, adsY, dispose: () => owned.forEach((o) => o.dispose()) }
}
