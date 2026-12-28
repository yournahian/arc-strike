import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { buildSky } from './textures'

export type Quality = 'high' | 'balanced'

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDamage: { value: 0 },
    uAspect: { value: 1 },
    uMotion: { value: 0 },
    uGun: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime, uDamage, uAspect, uMotion, uGun;
    varying vec2 vUv;
    // Radial speed blur everywhere, plus a vertical smear on the weapon area for recoil.
    vec3 scene(vec2 uv) {
      vec3 base = texture2D(tDiffuse, uv).rgb;
      if (uMotion < 0.001 && uGun < 0.001) return base;
      vec2 dir = uv - 0.5;
      float mask = smoothstep(0.25, 0.7, uv.x) * (1.0 - smoothstep(0.3, 0.75, uv.y));
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        float t = float(i) / 5.0;
        vec2 p = uv - dir * uMotion * t;
        p.y += mask * uGun * (t - 0.2) * 0.05;
        acc += texture2D(tDiffuse, p).rgb;
      }
      return acc / 6.0;
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0));
      vec2 off = c * r2 * 0.012;
      vec3 col;
      col.r = scene(vUv + off).r;
      col.g = scene(vUv).g;
      col.b = scene(vUv - off).b;
      // gentle cool shadows / warm highlights grade
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.94, 0.98, 1.08), 1.0 - smoothstep(0.0, 0.5, l));
      col = mix(col, col * vec3(1.06, 1.0, 0.92), smoothstep(0.5, 1.0, l));
      float vig = smoothstep(0.95, 0.25, sqrt(r2));
      col *= mix(0.55, 1.0, vig);
      col = mix(col, vec3(col.r * 1.2 + 0.18, col.g * 0.5, col.b * 0.5), uDamage * (1.0 - vig) * 0.9);
      col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.028;
      gl_FragColor = vec4(col, 1.0);
    }`,
}

export interface RenderRig {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  sun: THREE.DirectionalLight
  setDamage: (v: number) => void
  setFov: (fov: number) => void
  setBlur: (motion: number, gun: number) => void
  render: (time: number) => void
  resize: () => void
  dispose: () => void
}

export function createRig(container: HTMLElement, quality: Quality): RenderRig {
  const renderer = new THREE.WebGLRenderer({ antialias: quality === 'balanced', powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 1.75 : 1.25))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  container.appendChild(renderer.domElement)
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'

  const scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2('#d7c4a8', 0.0105)

  const camera = new THREE.PerspectiveCamera(78, 1, 0.04, 500)
  camera.rotation.order = 'YXZ'
  scene.add(camera)

  const sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize()
  const sky = buildSky(sunDir)
  scene.add(sky)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.add(buildSky(sunDir))
  const envRT = pmrem.fromScene(envScene, 0.03, 0.1, 1000)
  scene.environment = envRT.texture
  scene.environmentIntensity = 0.85

  const sun = new THREE.DirectionalLight('#ffe0b0', 3.4)
  sun.position.copy(sunDir).multiplyScalar(70)
  sun.castShadow = true
  const sm = quality === 'high' ? 4096 : 2048
  sun.shadow.mapSize.set(sm, sm)
  sun.shadow.camera.left = -46
  sun.shadow.camera.right = 46
  sun.shadow.camera.top = 46
  sun.shadow.camera.bottom = -46
  sun.shadow.camera.near = 5
  sun.shadow.camera.far = 170
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.05
  scene.add(sun)
  scene.add(new THREE.HemisphereLight('#7ba0d6', '#9a8460', 0.85))

  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.65, 0.92)
  if (quality === 'high') composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const finish = new ShaderPass(FinishShader)
  composer.addPass(finish)

  const resize = () => {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setSize(w, h, false)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    finish.uniforms.uAspect.value = w / h
  }
  resize()

  return {
    renderer, scene, camera, sun,
    setDamage: (v) => { finish.uniforms.uDamage.value = v },
    setBlur: (motion, gun) => {
      finish.uniforms.uMotion.value = motion
      finish.uniforms.uGun.value = gun
    },
    setFov: (fov) => {
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
    },
    render: (time) => {
      finish.uniforms.uTime.value = time % 100
      sky.position.copy(camera.position)
      composer.render()
    },
    resize,
    dispose: () => {
      composer.dispose()
      envRT.dispose()
      pmrem.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
