import * as THREE from 'three'

export interface RifleModel {
  group: THREE.Group
  muzzle: THREE.Object3D
  ejection: THREE.Object3D
  /** Glass of the holographic sight, if fitted. */
  glass: THREE.Mesh | null
  dispose: () => void
}

export interface RifleOptions {
  suppressor: boolean
  holo: boolean
  /** Set false to skip tiny parts (rail teeth, slots, screws) for crowds of enemies. */
  detail?: boolean
}

function canvasTexture(size: number, paint: (ctx: CanvasRenderingContext2D, s: number) => void, repeat = 1, srgb = true) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  paint(ctx, size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Dark anodized metal covered in fine scratches and edge wear. */
function wornMetal(): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = '#15181d'
    ctx.fillRect(0, 0, s, s)
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * s
      const y = Math.random() * s
      const len = 6 + Math.random() * 60
      const a = Math.random() < 0.7 ? 0 : Math.random() * Math.PI
      ctx.strokeStyle = `rgba(190,200,215,${0.03 + Math.random() * 0.18})`
      ctx.lineWidth = 0.5 + Math.random() * 1.2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
      ctx.stroke()
    }
    for (let i = 0; i < 40; i++) {
      const g = ctx.createRadialGradient(Math.random() * s, Math.random() * s, 0, Math.random() * s, Math.random() * s, 40)
      g.addColorStop(0, 'rgba(255,255,255,0.05)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, s, s)
    }
  })
}

function carbonFiber(): THREE.CanvasTexture {
  return canvasTexture(128, (ctx, s) => {
    const cell = 8
    for (let y = 0; y < s; y += cell) {
      for (let x = 0; x < s; x += cell) {
        const odd = ((x + y) / cell) % 2 === 0
        const g = ctx.createLinearGradient(x, y, x + cell, y + cell)
        g.addColorStop(0, odd ? '#2a2d33' : '#0a0b0d')
        g.addColorStop(1, odd ? '#0a0b0d' : '#2a2d33')
        ctx.fillStyle = g
        ctx.fillRect(x, y, cell, cell)
      }
    }
  }, 5)
}

function polymer(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#17191d'
    ctx.fillRect(0, 0, s, s)
    for (let i = 0; i < 5000; i++) {
      const v = 20 + Math.random() * 28
      ctx.fillStyle = `rgba(${v},${v},${v + 4},${Math.random() * 0.5})`
      ctx.fillRect(Math.random() * s, Math.random() * s, 1.5, 1.5)
    }
  }, 2)
}

interface RifleMats {
  receiver: THREE.MeshPhysicalMaterial
  poly: THREE.MeshStandardMaterial
  carbon: THREE.MeshPhysicalMaterial
  steel: THREE.MeshStandardMaterial
  can: THREE.MeshStandardMaterial
  accent: THREE.MeshStandardMaterial
  glassMat: THREE.MeshPhysicalMaterial
}

let shared: RifleMats | null = null
const sharedOwned: { dispose: () => void }[] = []

/** Materials and textures are built once and shared by every rifle instance. */
function getRifleMats(): RifleMats {
  if (shared) return shared
  const track = <T extends { dispose: () => void }>(o: T): T => {
    sharedOwned.push(o)
    return o
  }
  const metalTex = track(wornMetal())
  const carbonTex = track(carbonFiber())
  const polyTex = track(polymer())
  const receiver = track(new THREE.MeshPhysicalMaterial({
    map: metalTex, bumpMap: metalTex, bumpScale: 0.4, metalness: 0.85, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.28, envMapIntensity: 1.5,
  }))
  const poly = track(new THREE.MeshStandardMaterial({ map: polyTex, bumpMap: polyTex, bumpScale: 0.6, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.7 }))
  const carbon = track(new THREE.MeshPhysicalMaterial({ map: carbonTex, roughness: 0.32, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.6 }))
  const steel = track(new THREE.MeshStandardMaterial({ color: '#2f3844', metalness: 0.95, roughness: 0.26, envMapIntensity: 1.8 }))
  const can = track(new THREE.MeshStandardMaterial({ color: '#101215', metalness: 0.9, roughness: 0.5, envMapIntensity: 1.2 }))
  const accent = track(new THREE.MeshStandardMaterial({ color: '#acc6e9', emissive: '#4a6a96', emissiveIntensity: 0.6, roughness: 0.4 }))
  const glassMat = track(new THREE.MeshPhysicalMaterial({ color: '#0b1a22', transmission: 0, roughness: 0.04, metalness: 0.2, clearcoat: 1, transparent: true, opacity: 0.55, envMapIntensity: 2 }))

  shared = { receiver, poly, carbon, steel, can, accent, glassMat }
  return shared
}

export function disposeWeaponAssets() {
  sharedOwned.forEach((o) => o.dispose())
  sharedOwned.length = 0
  shared = null
}

/** Detailed matte-black rifle with carbon-fiber handguard. Barrel points down -Z. */
export function buildDetailedRifle(opts: RifleOptions): RifleModel {
  const g = new THREE.Group()
  const owned: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(o: T): T => {
    owned.push(o)
    return o
  }

  const { receiver, poly, carbon, steel, can, accent } = getRifleMats()

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const geo = track(new THREE.BoxGeometry(w, h, d))
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    mesh.rotation.x = rx
    mesh.castShadow = true
    mesh.receiveShadow = true
    g.add(mesh)
    return mesh
  }
  const cyl = (r1: number, r2: number, len: number, m: THREE.Material, x: number, y: number, z: number) => {
    const geo = track(new THREE.CylinderGeometry(r1, r2, len, 20))
    const mesh = new THREE.Mesh(geo, m)
    mesh.rotation.x = Math.PI / 2
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    g.add(mesh)
    return mesh
  }

  // Receivers
  box(0.056, 0.07, 0.34, receiver, 0, 0.0, -0.2)
  box(0.05, 0.058, 0.25, receiver, 0, -0.062, -0.17)
  box(0.012, 0.03, 0.07, steel, 0.031, 0.012, -0.22) // ejection port cover
  box(0.058, 0.02, 0.05, receiver, 0, 0.04, -0.02) // rear of upper
  box(0.03, 0.02, 0.05, steel, 0, 0.052, 0.0) // charging handle

  // Top rail with teeth
  box(0.03, 0.012, 0.56, steel, 0, 0.042, -0.3)
  const fine = opts.detail !== false
  if (fine) for (let i = 0; i < 17; i++) box(0.034, 0.006, 0.009, steel, 0, 0.049, -0.04 - i * 0.032)

  // Carbon-fiber handguard with M-LOK slots
  box(0.064, 0.066, 0.31, carbon, 0, -0.002, -0.5)
  if (fine) {
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) box(0.004, 0.012, 0.034, can, s * 0.0325, -0.004, -0.38 - i * 0.045)
    }
  }
  box(0.066, 0.014, 0.012, accent, 0, 0.024, -0.65)

  // Barrel, flash hider, optional suppressor
  cyl(0.0075, 0.0075, 0.14, steel, 0, 0.002, -0.7)
  let muzzleZ = -0.78
  if (opts.suppressor) {
    cyl(0.03, 0.03, 0.26, can, 0, 0.002, -0.86)
    for (let i = 0; i < 4; i++) cyl(0.0325, 0.0325, 0.008, steel, 0, 0.002, -0.76 - i * 0.075)
    cyl(0.018, 0.018, 0.012, steel, 0, 0.002, -0.995)
    muzzleZ = -1.0
  } else {
    cyl(0.013, 0.013, 0.05, steel, 0, 0.002, -0.8)
  }

  // Magazine, grip, trigger group
  box(0.034, 0.15, 0.062, steel, 0, -0.15, -0.2, 0.12)
  box(0.036, 0.04, 0.066, poly, 0, -0.082, -0.188)
  box(0.04, 0.115, 0.048, poly, 0, -0.14, -0.035, 0.34)
  box(0.004, 0.05, 0.1, steel, 0.0, -0.092, -0.1)
  box(0.008, 0.032, 0.008, steel, 0, -0.085, -0.095, 0.2)

  // Stock
  box(0.044, 0.056, 0.2, poly, 0, -0.01, 0.1)
  box(0.048, 0.1, 0.022, poly, 0, -0.012, 0.21)
  box(0.036, 0.022, 0.12, poly, 0, 0.034, 0.1)

  // Hardware details
  if (fine) for (const z of [-0.12, -0.2, -0.28]) cyl(0.0045, 0.0045, 0.006, steel, -0.0305, 0.01, z).rotation.z = Math.PI / 2
  const swivel = track(new THREE.TorusGeometry(0.01, 0.0025, 8, 16))
  const sw = new THREE.Mesh(swivel, steel)
  sw.position.set(-0.03, -0.03, 0.04)
  sw.rotation.y = Math.PI / 2
  g.add(sw)

  // Optional holographic sight
  let glass: THREE.Mesh | null = null
  if (opts.holo) {
    box(0.05, 0.012, 0.09, can, 0, 0.056, -0.24)
    box(0.006, 0.05, 0.07, can, -0.024, 0.085, -0.24)
    box(0.006, 0.05, 0.07, can, 0.024, 0.085, -0.24)
    box(0.054, 0.008, 0.07, can, 0, 0.113, -0.24)
    // open frame: the window stays empty so nothing blocks the view down range
    glass = null
  }

  const muzzle = new THREE.Object3D()
  muzzle.position.set(0, 0.002, muzzleZ)
  const ejection = new THREE.Object3D()
  ejection.position.set(0.04, 0.012, -0.22)
  g.add(muzzle, ejection)
  g.traverse((o) => {
    o.frustumCulled = false
  })

  return { group: g, muzzle, ejection, glass, dispose: () => owned.forEach((o) => o.dispose()) }
}
