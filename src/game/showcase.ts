import * as THREE from 'three'
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { disposeCharacterAssets } from './characters'
import type { ArmoryWeaponId } from './weaponShowcase'
import type { EmoteId } from './soldierModel'
import { Effects } from './effects'
import { buildArmory, buildHangar, buildMovement, buildOperator, buildSound, buildThreat, type ShowMode, type ShowScene } from './showcaseScenes'
import { buildPalette, buildPose, buildSheet } from './modelScenes'
import { buildSky } from './textures'

const BUILDERS: Record<ShowMode, () => ShowScene> = {
  armory: buildArmory,
  operator: buildOperator,
  movement: buildMovement,
  threat: buildThreat,
  sound: buildSound,
  hangar: buildHangar,
  sheet: buildSheet,
  palette: buildPalette,
  pose: buildPose,
}

/** A small self-contained viewer that renders the presentation shots for weapons, operators and enemies. */
export class Showcase {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(32, 1, 0.05, 80)
  private composer: EffectComposer
  private bokeh: BokehPass
  private after: AfterimagePass
  private fx: Effects
  private sky: THREE.Mesh
  private studioEnv: THREE.Texture
  private skyEnv: THREE.Texture
  private pmrem: THREE.PMREMGenerator
  private current: ShowScene | null = null
  private raf = 0
  private last = performance.now()
  private clock = 0
  private dragYaw = 0
  private smoothYaw = 0
  private dragging = false
  private ro: ResizeObserver
  private disposed = false
  private canvas: HTMLCanvasElement

  constructor(private host: HTMLElement, mode: ShowMode) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.canvas = this.renderer.domElement
    this.canvas.style.width = '100%'
    this.canvas.style.height = '100%'
    this.canvas.style.touchAction = 'none'
    this.canvas.style.cursor = 'grab'
    host.appendChild(this.canvas)

    this.pmrem = new THREE.PMREMGenerator(this.renderer)
    this.studioEnv = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    const envScene = new THREE.Scene()
    envScene.add(buildSky(new THREE.Vector3(-0.5, 0.35, 0.7)))
    this.skyEnv = this.pmrem.fromScene(envScene, 0.03, 0.1, 1000).texture

    this.sky = buildSky(new THREE.Vector3(-0.5, 0.35, 0.7))
    this.scene.add(this.sky)
    this.scene.add(this.camera)
    this.fx = new Effects(this.scene)

    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 2.6, aperture: 0.0001, maxblur: 0.006 })
    this.after = new AfterimagePass(0.8)
    this.composer.addPass(this.bokeh)
    this.composer.addPass(this.after)
    this.composer.addPass(new OutputPass())

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    this.bindDrag()
    this.setMode(mode)
    this.raf = requestAnimationFrame(this.loop)
  }

  private bindDrag() {
    let x = 0
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true
      x = e.clientX
      this.canvas.setPointerCapture(e.pointerId)
      this.canvas.style.cursor = 'grabbing'
    })
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return
      this.dragYaw += (e.clientX - x) * 0.01
      x = e.clientX
    })
    const end = () => {
      this.dragging = false
      this.canvas.style.cursor = 'grab'
    }
    this.canvas.addEventListener('pointerup', end)
    this.canvas.addEventListener('pointercancel', end)
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth)
    const h = Math.max(1, this.host.clientHeight)
    this.renderer.setSize(w, h, false)
    this.composer.setSize(w, h)
    this.camera.aspect = w / h
    this.applyViewShift(w, h)
    this.camera.updateProjectionMatrix()
  }

  private applyViewShift(w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight)) {
    const shift = this.current?.viewShift ?? 0
    if (shift) this.camera.setViewOffset(w, h, -w * shift, 0, w, h)
    else this.camera.clearViewOffset()
  }

  setMode(mode: ShowMode) {
    if (this.current) {
      this.scene.remove(this.current.group)
      this.current.dispose()
    }
    const s = BUILDERS[mode]()
    this.current = s
    this.scene.add(s.group)
    this.clock = 0
    this.dragYaw = 0
    this.smoothYaw = 0
    this.scene.background = new THREE.Color(s.background)
    this.scene.environment = s.env === 'studio' ? this.studioEnv : s.env === 'sky' ? this.skyEnv : null
    this.scene.environmentIntensity = s.env === 'studio' ? 0.85 : 0.9
    this.scene.fog = s.fog ? new THREE.FogExp2(s.fog.color, s.fog.density) : null
    this.sky.visible = s.env === 'sky'
    this.renderer.toneMappingExposure = s.exposure
    this.camera.fov = s.camera.fov
    this.camera.position.set(...s.camera.pos)
    this.camera.lookAt(...s.camera.target)
    this.applyViewShift()
    this.camera.updateProjectionMatrix()
    this.bokeh.enabled = !!s.bokeh
    if (s.bokeh) {
      const u = this.bokeh.uniforms as Record<string, { value: number }>
      u.focus.value = s.bokeh.focus
      u.aperture.value = s.bokeh.aperture
      u.maxblur.value = s.bokeh.maxblur
    }
    this.after.enabled = s.afterimage !== undefined
    if (s.afterimage !== undefined) this.after.uniforms.damp.value = s.afterimage
  }

  private loop = (now: number) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    this.clock += dt
    const s = this.current
    if (s) {
      s.update(this.clock, dt, this.fx)
      this.smoothYaw += (this.dragYaw - this.smoothYaw) * Math.min(1, dt * 12)
      if (s.subject) s.subject.rotation.y = (s.baseYaw ?? 0) + this.smoothYaw + (this.dragging ? 0 : Math.sin(this.clock * 0.35) * (s.sway ?? 0))
    }
    this.fx.update(dt)
    this.sky.position.copy(this.camera.position)
    if (this.bokeh.enabled || this.after.enabled) {
      this.composer.render(dt)
    } else {
      this.renderer.render(this.scene, this.camera)
    }
  }

  setCharacter(modelPath: string, fallbackTint?: string | null) {
    this.current?.setCharacter?.(modelPath, fallbackTint)
  }

  setWeapon(weaponId: ArmoryWeaponId) {
    this.current?.setWeapon?.(weaponId)
  }

  playEmote(emoteId: EmoteId | null) {
    this.current?.playEmote?.(emoteId)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    if (this.current) this.current.dispose()
    this.fx.dispose()
    disposeCharacterAssets()
    this.studioEnv.dispose()
    this.skyEnv.dispose()
    this.pmrem.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    this.canvas.remove()
  }
}
