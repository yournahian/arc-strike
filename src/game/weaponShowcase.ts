import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'

export type ArmoryWeaponId = 'ar47' | 'mpz9' | 'longarc'

export const ARMORY_WEAPONS: { id: ArmoryWeaponId; label: string; path: string; title: string; text: string }[] = [
  {
    id: 'ar47',
    label: 'AR-47',
    path: '/weapons/ar47.glb',
    title: 'AR-47, field-ready',
    text: 'Matte anodized receiver, carbon-fiber M-LOK handguard, holographic red-dot and suppressor. Drag to inspect 360°.',
  },
  {
    id: 'mpz9',
    label: 'MPZ-9',
    path: '/weapons/mpz9.glb',
    title: 'MPZ-9 Tactical SMG',
    text: 'Compact gunmetal PDW with reflex optic, vertical foregrip and suppressed barrel for fast close-quarters pushes.',
  },
  {
    id: 'longarc',
    label: 'Longarc',
    path: '/weapons/longarc.glb',
    title: 'Longarc Precision Sniper',
    text: 'Heavy fluted barrel, high-magnification tactical scope, and slate chassis built for long-range one-shot picks.',
  },
]

const cache = new Map<string, Promise<GLTF>>()

function loadWeaponGltf(path: string): Promise<GLTF> {
  let p = cache.get(path)
  if (!p) {
    const draco = new DRACOLoader()
    draco.setDecoderPath('/draco/')
    const loader = new GLTFLoader()
    loader.setDRACOLoader(draco)
    p = loader.loadAsync(path).catch((err) => {
      cache.delete(path)
      throw err
    })
    cache.set(path, p)
  }
  return p
}

export function preloadArmoryWeapons() {
  for (const w of ARMORY_WEAPONS) {
    void loadWeaponGltf(w.path).catch(() => undefined)
  }
}

export async function loadArmoryWeaponMesh(id: ArmoryWeaponId): Promise<THREE.Group> {
  const def = ARMORY_WEAPONS.find((w) => w.id === id) ?? ARMORY_WEAPONS[0]
  const gltf = await loadWeaponGltf(def.path)
  const clone = gltf.scene.clone(true)
  clone.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      const nextMats = mats.map((mat) => {
        const std = mat as THREE.MeshStandardMaterial
        if (!std.isMeshStandardMaterial) return mat
        const copy = std.clone()
        // Keep the real Meshy PBR texture & color faithful (no overbright scalar blowout)
        copy.envMapIntensity = 0.85
        copy.needsUpdate = true
        return copy
      })
      m.material = Array.isArray(m.material) ? nextMats : nextMats[0]
    }
  })
  // Normalize longest horizontal axis to ~1.45m so every rifle/SMG sits cleanly on the gunsmith cradles
  const box = new THREE.Box3().setFromObject(clone)
  const size = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(0.01, size.x, size.y, size.z)
  const targetLen = id === 'mpz9' ? 1.12 : id === 'longarc' ? 1.62 : 1.42
  clone.scale.setScalar(targetLen / maxDim)
  clone.updateMatrixWorld(true)
  const scaled = new THREE.Box3().setFromObject(clone)
  const center = scaled.getCenter(new THREE.Vector3())
  const yOffset = id === 'mpz9' ? 0.02 : id === 'ar47' ? 0.12 : 0.15
  clone.position.set(-center.x, -scaled.min.y + yOffset, -center.z)
  const wrap = new THREE.Group()
  wrap.add(clone)
  return wrap
}
