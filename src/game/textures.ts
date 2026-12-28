import * as THREE from 'three'

type Painter = (ctx: CanvasRenderingContext2D, size: number) => void

function rand(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function speckle(ctx: CanvasRenderingContext2D, size: number, count: number, seed: number, alpha: number, light = false) {
  const r = rand(seed)
  for (let i = 0; i < count; i++) {
    const v = Math.floor(r() * 255)
    ctx.fillStyle = light ? `rgba(255,255,255,${r() * alpha})` : `rgba(${v},${v},${v},${r() * alpha})`
    const s = 1 + r() * 2.2
    ctx.fillRect(r() * size, r() * size, s, s)
  }
}

function blotches(ctx: CanvasRenderingContext2D, size: number, count: number, seed: number, color: string, maxR: number) {
  const r = rand(seed)
  for (let i = 0; i < count; i++) {
    const x = r() * size
    const y = r() * size
    const rad = 8 + r() * maxR
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, color)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }
}

function make(size: number, paint: Painter, repeat: [number, number], srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  paint(ctx, size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat[0], repeat[1])
  t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

export interface TexSet {
  map: THREE.CanvasTexture
  bump: THREE.CanvasTexture
}

const plaster: Painter = (ctx, s) => {
  ctx.fillStyle = '#d9d2c3'
  ctx.fillRect(0, 0, s, s)
  blotches(ctx, s, 40, 11, 'rgba(120,110,96,0.22)', 90)
  blotches(ctx, s, 24, 12, 'rgba(255,248,235,0.25)', 70)
  speckle(ctx, s, 9000, 13, 0.18)
  ctx.strokeStyle = 'rgba(80,70,60,0.18)'
  ctx.lineWidth = 2
  for (let y = 0; y <= s; y += s / 4) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(s, y)
    ctx.stroke()
  }
}

const sand: Painter = (ctx, s) => {
  ctx.fillStyle = '#b9a57f'
  ctx.fillRect(0, 0, s, s)
  blotches(ctx, s, 80, 21, 'rgba(140,118,84,0.3)', 110)
  blotches(ctx, s, 50, 22, 'rgba(235,218,176,0.3)', 90)
  speckle(ctx, s, 16000, 23, 0.3)
}

const concrete: Painter = (ctx, s) => {
  ctx.fillStyle = '#8c929a'
  ctx.fillRect(0, 0, s, s)
  blotches(ctx, s, 50, 31, 'rgba(40,46,56,0.28)', 100)
  blotches(ctx, s, 30, 32, 'rgba(220,228,240,0.18)', 80)
  speckle(ctx, s, 12000, 33, 0.25)
  ctx.strokeStyle = 'rgba(20,26,36,0.35)'
  ctx.lineWidth = 3
  ctx.strokeRect(0, 0, s, s)
}

const wood: Painter = (ctx, s) => {
  ctx.fillStyle = '#a97b45'
  ctx.fillRect(0, 0, s, s)
  const r = rand(41)
  const planks = 6
  for (let i = 0; i < planks; i++) {
    const y = (i * s) / planks
    ctx.fillStyle = `hsl(${28 + r() * 8}, ${40 + r() * 12}%, ${34 + r() * 14}%)`
    ctx.fillRect(0, y, s, s / planks - 3)
    for (let g = 0; g < 26; g++) {
      ctx.strokeStyle = `rgba(60,36,14,${0.1 + r() * 0.18})`
      ctx.lineWidth = 1 + r() * 1.5
      const gy = y + r() * (s / planks)
      ctx.beginPath()
      ctx.moveTo(0, gy)
      ctx.bezierCurveTo(s * 0.3, gy + r() * 6 - 3, s * 0.6, gy + r() * 6 - 3, s, gy)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(30,18,6,0.7)'
    ctx.fillRect(0, y + s / planks - 3, s, 3)
  }
  ctx.strokeStyle = '#5a3a18'
  ctx.lineWidth = 14
  ctx.strokeRect(7, 7, s - 14, s - 14)
  ctx.beginPath()
  ctx.moveTo(10, 10)
  ctx.lineTo(s - 10, s - 10)
  ctx.moveTo(s - 10, 10)
  ctx.lineTo(10, s - 10)
  ctx.stroke()
  speckle(ctx, s, 3000, 42, 0.2)
}

const metal: Painter = (ctx, s) => {
  ctx.fillStyle = '#4c5a6e'
  ctx.fillRect(0, 0, s, s)
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)'
    ctx.fillRect(0, (i * s) / 14, s, s / 14)
  }
  blotches(ctx, s, 20, 51, 'rgba(120,70,30,0.22)', 60)
  speckle(ctx, s, 6000, 52, 0.22)
}

function set(paint: Painter, size: number, repeat: [number, number], bumpInvert = false): TexSet {
  const map = make(size, paint, repeat)
  const bump = make(size, (ctx, s) => {
    paint(ctx, s)
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, s, s)
    ctx.globalCompositeOperation = bumpInvert ? 'difference' : 'source-over'
  }, repeat, false)
  return { map, bump }
}

export interface MapTextures {
  plaster: TexSet
  sand: TexSet
  concrete: TexSet
  wood: TexSet
  metal: TexSet
}

export function buildTextures(): MapTextures {
  return {
    plaster: set(plaster, 512, [1, 1]),
    sand: set(sand, 512, [26, 26]),
    concrete: set(concrete, 512, [1, 1]),
    wood: set(wood, 512, [1, 1]),
    metal: set(metal, 256, [1, 1]),
  }
}

/** Large gradient dome with a warm sun glow; also used to bake reflections. */
export function buildSky(sunDir: THREE.Vector3): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSun: { value: sunDir.clone().normalize() },
      uTop: { value: new THREE.Color('#0d1b2f') },
      uMid: { value: new THREE.Color('#3f6fae') },
      uHorizon: { value: new THREE.Color('#f3d9b8') },
      uSunColor: { value: new THREE.Color('#fff1d6') },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSun, uTop, uMid, uHorizon, uSunColor;
      void main() {
        float h = clamp(vDir.y, -0.1, 1.0);
        vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.32, h));
        c = mix(c, uTop, smoothstep(0.28, 0.95, h));
        float s = max(dot(normalize(vDir), uSun), 0.0);
        c += uSunColor * (pow(s, 600.0) * 3.0 + pow(s, 14.0) * 0.38);
        float band = smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.05, 0.22, h));
        c += vec3(0.95, 0.62, 0.46) * band * 0.12;
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), mat)
  mesh.frustumCulled = false
  return mesh
}
