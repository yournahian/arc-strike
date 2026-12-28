import * as THREE from 'three'
import type { GameAudio } from './audio'
import { buildCharacter, type CharacterRig } from './characters'
import { Ragdoll } from './ragdoll'
import { raySphere, rayAABB, type AABB } from './collision'
import type { Effects } from './effects'
import type { PlayerState } from './mpShared'
import type { WeaponId } from './types'

interface Remote {
  id: string
  name: string
  root: THREE.Group
  rig: CharacterRig
  tag: THREE.Sprite
  tagTex: THREE.CanvasTexture
  target: PlayerState | null
  pos: THREE.Vector3
  yaw: number
  pitch: number
  speed: number
  alive: boolean
  fall: number
  gone: number
  phase: number
  ragdoll: Ragdoll | null
}

const wrap = (a: number) => {
  let d = a % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

function nameTag(name: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  ctx.fillStyle = 'rgba(13,27,47,0.72)'
  ctx.beginPath()
  ctx.roundRect(4, 8, 248, 48, 24)
  ctx.fill()
  ctx.strokeStyle = 'rgba(172,198,233,0.7)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = '#f9faf3'
  ctx.font = '600 28px "DM Sans", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, 128, 33)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Other human players: interpolated models, name tags, hit boxes and remote gunfire. */
export class RemotePlayers {
  private map = new Map<string, Remote>()
  /** Where the local player's ears are, for distance-scaled gunshots. */
  listener = new THREE.Vector3()

  constructor(
    private scene: THREE.Scene,
    private fx: Effects,
    private audio: GameAudio,
  ) {}

  add(id: string, name: string, state: PlayerState | null, alive = true) {
    if (this.map.has(id)) this.remove(id)
    const rig = buildCharacter('ct', false)
    const root = new THREE.Group()
    root.add(rig.root)
    const tagTex = nameTag(name)
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, transparent: true, fog: false, depthWrite: false }))
    tag.scale.set(1.5, 0.375, 1)
    tag.position.y = 2.15
    root.add(tag)
    root.visible = false
    this.scene.add(root)
    const r: Remote = {
      id, name, root, rig, tag, tagTex, target: state, pos: new THREE.Vector3(), yaw: 0, pitch: 0, speed: 0, alive, fall: alive ? 0 : 1, gone: 0, phase: 0, ragdoll: null,
    }
    if (state) {
      r.pos.set(state.x, state.y, state.z)
      r.yaw = state.yaw
      root.visible = alive
    }
    this.map.set(id, r)
  }

  remove(id: string) {
    const r = this.map.get(id)
    if (!r) return
    this.scene.remove(r.root)
    r.tagTex.dispose()
    r.tag.material.dispose()
    r.rig.dispose()
    this.map.delete(id)
  }

  nameOf(id: string) {
    return this.map.get(id)?.name ?? 'Player'
  }

  positionOf(id: string): THREE.Vector3 | null {
    return this.map.get(id)?.pos ?? null
  }

  setState(id: string, s: PlayerState) {
    const r = this.map.get(id)
    if (!r) return
    if (!r.target) {
      r.pos.set(s.x, s.y, s.z)
      r.yaw = s.yaw
    }
    r.target = s
  }

  /** @param fromDir direction the killing shot travelled, used to throw the body the right way */
  setAlive(id: string, alive: boolean, at?: [number, number], fromDir?: THREE.Vector3) {
    const r = this.map.get(id)
    if (!r) return
    r.alive = alive
    if (alive) {
      r.fall = 0
      r.gone = 0
      if (r.ragdoll) this.resetPose(r)
      if (at) {
        r.pos.set(at[0], 0, at[1])
        if (r.target) r.target = { ...r.target, x: at[0], y: 0, z: at[1] }
      }
      r.root.visible = true
      r.tag.visible = true
    } else {
      r.tag.visible = false
      r.ragdoll = new Ragdoll(r.rig, fromDir ?? null, r.yaw + Math.PI)
    }
  }

  private resetPose(r: Remote) {
    r.ragdoll = null
    const g = r.rig
    g.body.rotation.set(0, 0, 0)
    g.body.position.y = 0
    g.legL.rotation.set(0, 0, 0)
    g.legR.rotation.set(0, 0, 0)
    g.armL.rotation.set(-1.25, 0, -0.42)
    g.armR.rotation.set(-1.2, 0, 0)
    g.head.rotation.set(0, 0, 0)
    g.torso.rotation.set(0, 0, 0)
  }

  shot(id: string, _w: WeaponId, from: [number, number, number], to: [number, number, number]) {
    const r = this.map.get(id)
    if (!r || !r.alive) return
    const f = new THREE.Vector3(...from)
    const t = new THREE.Vector3(...to)
    const dir = t.clone().sub(f).normalize()
    this.fx.botFlash(f)
    this.fx.tracer(f, t, '#ffb070')
    this.fx.soundWave(f, dir, 0.6)
    this.audio.botShot(f.distanceTo(this.listener))
  }

  /** Nearest living remote player along a ray. */
  hitTest(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { id: string; t: number; head: boolean } | null {
    let best: { id: string; t: number; head: boolean } | null = null
    for (const r of this.map.values()) {
      if (!r.alive || !r.root.visible) continue
      const th = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, r.pos.x, r.pos.y + 1.62, r.pos.z, 0.24)
      const box: AABB = {
        minX: r.pos.x - 0.3, maxX: r.pos.x + 0.3, minY: r.pos.y, maxY: r.pos.y + 1.42, minZ: r.pos.z - 0.3, maxZ: r.pos.z + 0.3,
      }
      const tb = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, box, maxT)
      let hit: { t: number; head: boolean } | null = null
      if (th !== null && th <= maxT && (tb === null || th <= tb + 0.25)) hit = { t: th, head: true }
      else if (tb !== null) hit = { t: tb, head: false }
      if (hit && hit.t < (best?.t ?? maxT)) best = { id: r.id, ...hit }
    }
    return best
  }

  update(dt: number) {
    for (const r of this.map.values()) {
      if (r.target && r.alive) {
        const t = r.target
        const k = Math.min(1, dt * 14)
        const dist = Math.hypot(t.x - r.pos.x, t.z - r.pos.z)
        if (dist > 6) r.pos.set(t.x, t.y, t.z)
        else {
          r.pos.x += (t.x - r.pos.x) * k
          r.pos.y += (t.y - r.pos.y) * k
          r.pos.z += (t.z - r.pos.z) * k
        }
        r.yaw += wrap(t.yaw - r.yaw) * k
        r.pitch += (t.pitch - r.pitch) * k
        r.speed += (t.mv - r.speed) * Math.min(1, dt * 8)
        r.root.visible = true
      }
      r.root.position.copy(r.pos)
      // model faces +Z; the camera's forward at yaw is (-sin, -cos)
      r.rig.root.rotation.y = r.yaw + Math.PI
      if (r.alive) {
        r.rig.armR.rotation.x = -1.2 - r.pitch * 0.9
        r.phase += dt * r.speed * 3.2
        const swing = r.speed > 0.5 ? Math.sin(r.phase) * 0.7 : 0
        r.rig.legL.rotation.x = swing
        r.rig.legR.rotation.x = -swing
        r.rig.body.position.y = r.speed > 0.5 ? Math.abs(Math.sin(r.phase)) * 0.03 : 0
      } else {
        r.ragdoll?.update(dt)
        if (r.ragdoll?.consumeLanded()) this.fx.dust(r.pos.clone().setY(0.05), 8, 1.2)
        r.gone += dt
        if (r.gone > 3) r.root.visible = false
      }
    }
  }

  dispose() {
    for (const id of [...this.map.keys()]) this.remove(id)
  }
}
