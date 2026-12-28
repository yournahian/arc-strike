import * as THREE from 'three'
import type { CharacterRig } from './characters'

interface Spring {
  x: number
  v: number
  target: number
  k: number
  c: number
}

const spring = (x: number, target: number, v: number, k = 38, c = 3.2): Spring => ({ x, v, target, k, c })

function step(s: Spring, dt: number) {
  s.v += (-s.k * (s.x - s.target) - s.c * s.v) * dt
  s.x += s.v * dt
}

/**
 * A light physics takeover for a defeated soldier: the animation stops, knees buckle inward,
 * the arms go limp and flail, and the torso topples under gravity in the direction of the shot,
 * bouncing once on the pavement before it comes to rest.
 */
export class Ragdoll {
  private theta = 0
  private omega: number
  private side: 1 | -1
  private roll: number
  private bounced = false
  private landed = false
  private landedEvent = false
  private legL: Spring[]
  private legR: Spring[]
  private armL: Spring[]
  private armR: Spring[]
  private head: Spring[]
  private slump: Spring

  /**
   * @param hitDir direction the bullet travelled, or null when unknown
   * @param facingYaw world yaw the rig faces (model forward is +Z)
   */
  constructor(private rig: CharacterRig, hitDir: THREE.Vector3 | null, facingYaw: number) {
    const fx = Math.sin(facingYaw)
    const fz = Math.cos(facingYaw)
    let dot = -0.4
    let lateral = 0
    if (hitDir) {
      const l = Math.hypot(hitDir.x, hitDir.z) || 1
      const hx = hitDir.x / l
      const hz = hitDir.z / l
      dot = hx * fx + hz * fz
      lateral = fx * hz - fz * hx
    }
    // shot from the front knocks him backward (negative pitch); from behind, forward
    this.side = dot <= 0 ? -1 : 1
    this.omega = this.side * (1.1 + Math.abs(dot) * 2.6)
    this.roll = Math.max(-0.45, Math.min(0.45, lateral * 0.5))
    const r = (a: number) => (Math.random() - 0.5) * a
    this.legL = [spring(rig.legL.rotation.x, -this.side * (0.3 + Math.random() * 0.6), r(3)), spring(rig.legL.rotation.z, 0.38 + Math.random() * 0.15, 0)]
    this.legR = [spring(rig.legR.rotation.x, -this.side * (0.3 + Math.random() * 0.6), r(3)), spring(rig.legR.rotation.z, -0.38 - Math.random() * 0.15, 0)]
    this.armL = [spring(rig.armL.rotation.x, 0.25, 6 + r(8), 22, 2.2), spring(rig.armL.rotation.z, -0.75, -5 + r(6), 22, 2.2)]
    this.armR = [spring(rig.armR.rotation.x, 0.3, 8 + r(8), 22, 2.2), spring(rig.armR.rotation.z, 0.75, 5 + r(6), 22, 2.2)]
    this.head = [spring(rig.head.rotation.x, -this.side * 0.35, r(4), 30, 3), spring(rig.head.rotation.z, r(0.8), r(3), 30, 3)]
    this.slump = spring(rig.torso.rotation.x, this.side * 0.3, 0, 30, 4)
    rig.armR.rotation.y = 0
  }

  /** True once, on the frame the body first hits the ground. */
  consumeLanded(): boolean {
    const l = this.landedEvent
    this.landedEvent = false
    return l
  }

  update(dt: number) {
    const h = Math.min(dt, 0.033)
    const limit = Math.PI / 2 - 0.1
    const mag = Math.abs(this.theta)
    // inverted-pendulum toppling about the feet
    this.omega += this.side * 11 * Math.sin(mag + 0.12) * h
    this.theta += this.omega * h
    if (Math.abs(this.theta) >= limit) {
      this.theta = this.side * limit
      if (!this.landed) {
        this.landed = true
        this.landedEvent = true
      }
      if (!this.bounced && Math.abs(this.omega) > 1) {
        this.bounced = true
        this.omega = -this.omega * 0.22
      } else this.omega = 0
    }
    const t = Math.abs(this.theta) / limit
    this.rig.body.rotation.x = this.theta
    this.rig.body.rotation.z = this.roll * t
    this.rig.body.position.y = 0.13 * t
    for (const s of [...this.legL, ...this.legR, ...this.armL, ...this.armR, ...this.head, this.slump]) step(s, h)
    this.rig.legL.rotation.x = this.legL[0].x
    this.rig.legL.rotation.z = this.legL[1].x
    this.rig.legR.rotation.x = this.legR[0].x
    this.rig.legR.rotation.z = this.legR[1].x
    this.rig.armL.rotation.x = this.armL[0].x
    this.rig.armL.rotation.z = this.armL[1].x
    this.rig.armR.rotation.x = this.armR[0].x
    this.rig.armR.rotation.z = this.armR[1].x
    this.rig.head.rotation.x = this.head[0].x
    this.rig.head.rotation.z = this.head[1].x
    this.rig.torso.rotation.x = this.slump.x
  }
}
