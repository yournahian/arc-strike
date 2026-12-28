import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { buildDetailedRifle } from './weaponModels'
import { loadArmoryWeaponMesh } from './weaponShowcase'

/**
 * A realistic rigged infantry soldier (CC0 model, public/models/soldier.glb) posed procedurally:
 * breathing idle with the rifle across the chest, a combat stance, or a T-pose.
 */
export type SoldierPose = 'ready' | 'stance' | 'tpose'
export type EmoteId = 'hiphop' | 'boom' | 'shake' | 'ymca' | 'victory' | 'wave'

interface RawEmoteData {
  duration: number
  tracks: { name: string; times: number[]; values: number[] }[]
}

let emotesPromise: Promise<Record<EmoteId, THREE.AnimationClip>> | null = null

function loadEmotes(): Promise<Record<EmoteId, THREE.AnimationClip>> {
  if (!emotesPromise) {
    emotesPromise = fetch('/models/emotes.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<Record<EmoteId, RawEmoteData>>
      })
      .then((raw) => {
        const clips = {} as Record<EmoteId, THREE.AnimationClip>
        for (const [id, data] of Object.entries(raw) as [EmoteId, RawEmoteData][]) {
          const tracks = data.tracks.map(
            (t) => new THREE.QuaternionKeyframeTrack(t.name.replace(/:/g, ''), t.times, t.values),
          )
          clips[id] = new THREE.AnimationClip(`emote_${id}`, data.duration, tracks)
        }
        return clips
      })
      .catch((err) => {
        emotesPromise = null
        throw err
      })
  }
  return emotesPromise
}

const gltfPromises = new Map<string, Promise<GLTF>>()
const loadedGltfs = new Map<string, GLTF>()
const DEFAULT_MODEL_PATH = '/models/sam-sealey.glb'
let hostileMat: THREE.Material | null = null
let outfitTint: string | null = null
const friendlySoldiers = new Set<Soldier>()

/** Applies a purchased outfit colour to every friendly soldier, including ones built later. Null restores the stock camo. */
export function setOutfitTint(tint: string | null) {
  outfitTint = tint
  friendlySoldiers.forEach((s) => s.setOutfit(tint))
}

export interface SoldierOptions {
  faction?: 'ct' | 'hostile'
  /** Rifle detail: false keeps in-match bots cheap. */
  detail?: boolean
}

function loadGltf(modelPath = DEFAULT_MODEL_PATH): Promise<GLTF> {
  let promise = gltfPromises.get(modelPath)
  if (!promise) {
    const draco = new DRACOLoader()
    draco.setDecoderPath('/draco/')
    const loader = new GLTFLoader()
    loader.setDRACOLoader(draco)
    promise = loader
      .loadAsync(modelPath)
      .then((g) => {
        loadedGltfs.set(modelPath, g)
        return g
      })
      .catch((err) => {
        gltfPromises.delete(modelPath)
        throw err
      })
    gltfPromises.set(modelPath, promise)
  }
  return promise
}

const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())

/** Rotates `bone` so the direction toward `child` points at `target` (world space). */
function aimBone(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
  bone.updateWorldMatrix(true, true)
  const bp = wp(bone)
  const cur = wp(child).sub(bp).normalize()
  const des = target.clone().sub(bp).normalize()
  const dq = new THREE.Quaternion().setFromUnitVectors(cur, des)
  const worldQ = bone.getWorldQuaternion(new THREE.Quaternion())
  const parentQ = (bone.parent as THREE.Object3D).getWorldQuaternion(new THREE.Quaternion())
  bone.quaternion.copy(parentQ.invert().multiply(dq.multiply(worldQ)))
  bone.updateWorldMatrix(false, true)
}

/** Two-bone reach: bends the middle joint toward `pole` while the end bone lands on `target`. */
function twoBone(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) {
  upper.updateWorldMatrix(true, true)
  const a = wp(upper)
  const U = a.distanceTo(wp(lower))
  const F = wp(lower).distanceTo(wp(end))
  const toT = target.clone().sub(a)
  const dn = toT.clone().normalize()
  const dist = THREE.MathUtils.clamp(toT.length(), Math.abs(U - F) + 0.01, U + F - 0.005)
  const ang = Math.acos(THREE.MathUtils.clamp((U * U + dist * dist - F * F) / (2 * U * dist), -1, 1))
  const perp = pole.clone().addScaledVector(dn, -pole.dot(dn)).normalize()
  const mid = a.clone().addScaledVector(dn.clone().multiplyScalar(Math.cos(ang)).addScaledVector(perp, Math.sin(ang)), U)
  aimBone(upper, lower, mid)
  aimBone(lower, end, target)
}

function rotateWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  const dq = new THREE.Quaternion().setFromAxisAngle(axis, angle)
  const worldQ = bone.getWorldQuaternion(new THREE.Quaternion())
  const parentQ = (bone.parent as THREE.Object3D).getWorldQuaternion(new THREE.Quaternion())
  bone.quaternion.copy(parentQ.invert().multiply(dq.multiply(worldQ)))
  bone.updateWorldMatrix(false, true)
}

export class Soldier {
  /** Feet at y = 0, facing +Z. Add this to a scene and call update() every frame. */
  readonly root = new THREE.Group()
  private holder = new THREE.Group()
  private bones = new Map<string, THREE.Object3D>()
  private bind = new Map<string, { q: THREE.Quaternion; p: THREE.Vector3 }>()
  private rest = new Map<string, THREE.Vector3>() // root-space rest positions
  private footQ = new Map<string, THREE.Quaternion>() // root-relative rest orientations
  private rifle: ReturnType<typeof buildDetailedRifle> | null = null
  private handWeapon: THREE.Group | null = null
  private weaponPivot: THREE.Group | null = null
  private mixamoPalmR: THREE.Object3D | null = null
  private mixamoPalmL: THREE.Object3D | null = null
  private palmLocal = new Map<string, THREE.Vector3>()
  private gripLocal = new THREE.Vector3()
  private guardLocal = new THREE.Vector3()
  private rifleScale = 0.92
  private side = 1 // +1 when the character's left hand is on +x
  pose: SoldierPose = 'ready'

  private mixer: THREE.AnimationMixer | null = null
  private walkAction: THREE.AnimationAction | null = null
  private runAction: THREE.AnimationAction | null = null
  private idleAction: THREE.AnimationAction | null = null
  private emoteAction: THREE.AnimationAction | null = null
  private activeEmoteId: EmoteId | null = null
  private emoteRemaining = 0
  private clips: THREE.AnimationClip[]
  private mixamoHandR: THREE.Object3D | null = null
  private mixamoHandL: THREE.Object3D | null = null
  private toeLocks: { bone: THREE.Object3D; q: THREE.Quaternion }[] = []
  private faceLocks: { bone: THREE.Object3D; q: THREE.Quaternion }[] = []
  private hasProceduralRig = false
  private lastT = 0

  private findBone(re: RegExp, exclude?: RegExp): THREE.Object3D | undefined {
    for (const [name, bone] of this.bones.entries()) {
      if (re.test(name) && !(exclude && exclude.test(name))) return bone
    }
    return undefined
  }

  constructor(gltf: GLTF, private opts: SoldierOptions = {}) {
    this.clips = gltf.animations
    const model = clone(gltf.scene)
    this.holder.add(model)
    this.root.add(this.holder)
    model.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        if (opts.faction === 'hostile' && !Array.isArray(mesh.material) && !/mixamo/i.test(mesh.name)) {
          // Only tint legacy procedural meshes; keep real 4K PBR operator textures intact so all 5 characters stay recognizable
          const mat = mesh.material as THREE.MeshStandardMaterial
          if (!mat.map) {
            if (!hostileMat) {
              const m = mat.clone()
              if (m.color) m.color.set('#b08c6c')
              hostileMat = m
            }
            mesh.material = hostileMat
          }
        }
      }
      if (o.name) this.bones.set(o.name, o)
    })
    // face +Z: the "headfront" marker sits in front of the head (supports both stock and mixamorig: prefixes)
    this.root.updateMatrixWorld(true)
    const head = this.bones.get('Head') ?? this.bones.get('mixamorigHead') ?? this.bones.get('mixamorig:Head')
    const front = this.bones.get('headfront')
    if (head && front && wp(front).sub(wp(head)).z < 0) this.holder.rotation.y = Math.PI
    // normalise to 1.8 m with the feet on the floor
    this.root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const h = Math.max(0.1, box.max.y - box.min.y)
    this.holder.scale.setScalar(1.8 / h)
    this.root.updateMatrixWorld(true)
    box.setFromObject(model)
    this.holder.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
    this.root.updateMatrixWorld(true)

    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion())
    this.bones.forEach((b, name) => {
      this.bind.set(name, { q: b.quaternion.clone(), p: b.position.clone() })
      this.rest.set(name, this.root.worldToLocal(wp(b)))
      this.footQ.set(name, rootQ.clone().invert().multiply(b.getWorldQuaternion(new THREE.Quaternion())))
    })
    const lhBone = this.findBone(/left[-_: ]?hand$/i, /index|middle|ring|pinky|thumb|end/i)
    const lh = lhBone?.name ? this.rest.get(lhBone.name) : this.rest.get('LeftHand')
    this.side = lh && lh.x < 0 ? -1 : 1
    // remember which way each palm faces in the bind pose (toward the body) so hands can be rolled onto the rifle
    for (const side of ['Left', 'Right'] as const) {
      const hand = this.bones.get(`${side}Hand`)
      const fore = this.bones.get(`${side}ForeArm`)
      if (!hand || !fore) continue
      const along = wp(hand).sub(wp(fore)).normalize()
      const inward = new THREE.Vector3(side === 'Left' ? -this.side : this.side, 0, 0).applyQuaternion(rootQ)
      inward.addScaledVector(along, -inward.dot(along)).normalize()
      this.palmLocal.set(side, inward.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert()))
    }

    const spine = this.bones.get('Spine02')
    const shoulderL = this.rest.get('LeftArm')
    const shoulderR = this.rest.get('RightArm')
    this.hasProceduralRig = Boolean(spine && shoulderL && shoulderR)
    if (spine && shoulderL && shoulderR) {
      const rifle = buildDetailedRifle({ suppressor: opts.faction !== 'hostile', holo: false, detail: opts.detail ?? true })
      this.rifle = rifle
      const sc = this.rifleScale
      const sd = this.side
      // close ready: stock tucked against the right chest, muzzle forward and a little across and down
      const butt = shoulderR.clone().add(new THREE.Vector3(sd * 0.06, -0.16, 0.05))
      const dir = new THREE.Vector3(sd * 0.22, -0.12, 1).normalize()
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir)
      const upNow = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
      const wantUp = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize()
      const roll = Math.atan2(new THREE.Vector3().crossVectors(upNow, wantUp).dot(dir), upNow.dot(wantUp))
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, roll))
      this.gripLocal.set(0, -0.12, -0.04)
      this.guardLocal.set(0, -0.07, -0.3)
      // the rifle's butt sits 0.24 behind its middle, so back the middle off from the chest point
      const centre = butt.clone().sub(new THREE.Vector3(0, 0, 0.24 * sc).applyQuaternion(q))
      // rifle hangs off the chest bone, so it breathes with the body
      const desired = new THREE.Matrix4().compose(centre, q, new THREE.Vector3().setScalar(sc))
      this.root.updateMatrixWorld(true)
      const desiredWorld = this.root.matrixWorld.clone().multiply(desired)
      spine.updateWorldMatrix(true, false)
      rifle.group.matrixAutoUpdate = false
      rifle.group.matrix.copy(spine.matrixWorld.clone().invert().multiply(desiredWorld))
      spine.add(rifle.group)
    }
    if (!this.hasProceduralRig) {
      // Lock boot toe bones to bind-pose quaternion so combat boots never curl upward
      for (const re of [/left[-_: ]?toebase$/i, /right[-_: ]?toebase$/i, /left[-_: ]?toe[-_: ]?end$/i, /right[-_: ]?toe[-_: ]?end$/i]) {
        const tb = this.findBone(re)
        if (tb) this.toeLocks.push({ bone: tb, q: tb.quaternion.clone() })
      }
      // Lock neck & head bones to bind-pose quaternion so mocap neck twist never squishes/shears the jaw or cheeks
      for (const re of [/neck\d*$/i, /head$/i]) {
        const fb = this.findBone(re, /front|top|end/i)
        if (fb) this.faceLocks.push({ bone: fb, q: fb.quaternion.clone() })
      }

      // Cache animated Mixamo hand/palm bones so the rifle locks cleanly between both mocap hands
      this.mixamoHandR = this.findBone(/right[-_: ]?hand$/i, /index|middle|ring|pinky|thumb|end/i) ?? null
      this.mixamoHandL = this.findBone(/left[-_: ]?hand$/i, /index|middle|ring|pinky|thumb|end/i) ?? null
      this.mixamoPalmR = this.findBone(/right[-_: ]?hand[-_: ]?middle1$/i) ?? null
      this.mixamoPalmL = this.findBone(/left[-_: ]?hand[-_: ]?middle1$/i) ?? null

      // Play the custom CS2 rifle-hold lobby idle mocap clip (filtering root drift, toe curl, and neck/head twist)
      if (this.clips.length > 0) {
        this.mixer = new THREE.AnimationMixer(this.holder.children[0])
        this.mixer.timeScale = 0.75
        const rawClip = this.clips.find((c) => /idle|stand|breath|motion|anim/i.test(c.name)) ?? this.clips[0]
        if (rawClip) {
          const cleanTracks = rawClip.tracks.filter(
            (tr) =>
              !/hips\.position/i.test(tr.name) &&
              !/toebase/i.test(tr.name) &&
              !/(neck|head)\.(quaternion|position|scale)/i.test(tr.name),
          )
          const clip = cleanTracks.length > 0 ? new THREE.AnimationClip(rawClip.name, rawClip.duration, cleanTracks) : rawClip
          this.idleAction = this.mixer.clipAction(clip)
          this.idleAction.play()
          this.mixer.update(0)
        }
      }

      // Attach our real 3D textured AR-47 inside a pivot driven directly by both animated hands
      if (this.mixamoHandR && this.mixamoHandL) {
        void loadArmoryWeaponMesh('ar47')
          .then((gun) => {
            if (!this.root.parent && !this.holder.parent) return
            // Exact AR-47 grip (rear palm) and handguard/foregrip (front palm) anchor points in gun local space
            const gripLocal = new THREE.Vector3(0.4, 0.33, 0)
            const foreLocal = new THREE.Vector3(-0.18, 0.4, 0)
            const delta = foreLocal.clone().sub(gripLocal)
            // Tilt gun around Z so the grip->foregrip line lies strictly along -X (aligning BOTH hands cleanly!)
            const tiltZ = Math.atan2(delta.y, -delta.x)
            const carryScale = 0.62

            gun.scale.setScalar(carryScale)
            gun.rotation.set(0, 0, tiltZ)
            const rotatedGrip = gripLocal
              .clone()
              .multiplyScalar(carryScale)
              .applyAxisAngle(new THREE.Vector3(0, 0, 1), tiltZ)
            gun.position.copy(rotatedGrip).negate()

            const pivot = new THREE.Group()
            pivot.add(gun)
            pivot.visible = this.pose !== 'tpose'
            this.root.add(pivot)
            this.weaponPivot = pivot
            this.handWeapon = gun
            this.applyMixamoPostFrame()
          })
          .catch((err) => console.error('[ArcStrike] Failed to attach lobby rifle:', err))
      }
      this.applyMixamoPostFrame()
    }
    if (opts.faction !== 'hostile') {
      friendlySoldiers.add(this)
      if (outfitTint) this.setOutfit(outfitTint)
    }
  }

  /** Multiplies the camo by `tint`, or restores it when null. */
  setOutfit(tint: string | null) {
    this.holder.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      if (!mesh.userData.outfitBase) {
        const own = mesh.material.clone() as THREE.MeshStandardMaterial
        mesh.material = own
        mesh.userData.outfitBase = own.color.clone()
      }
      const mat = mesh.material as THREE.MeshStandardMaterial
      if (tint) mat.color.set(tint)
      else mat.color.copy(mesh.userData.outfitBase as THREE.Color)
    })
  }

  get muzzle(): THREE.Object3D | null {
    return this.rifle?.muzzle ?? null
  }

  setPose(pose: SoldierPose) {
    this.pose = pose
    if (this.rifle) this.rifle.group.visible = pose !== 'tpose'
    if (this.weaponPivot) this.weaponPivot.visible = pose !== 'tpose' && !this.activeEmoteId
  }

  /** Plays a real mocap dance/emote clip on this Mixamo operator, hiding the rifle until finished. */
  playEmote(emoteId: EmoteId | null) {
    if (this.hasProceduralRig || !this.mixer || !this.idleAction) return
    if (!emoteId) {
      this.stopEmote()
      return
    }
    const targetId = emoteId
    void loadEmotes()
      .then((clips) => {
        const clip = clips[targetId]
        if (!clip || !this.mixer || !this.idleAction) return
        const prev = this.emoteAction ?? this.idleAction
        const next = this.mixer.clipAction(clip)
        next.reset()
        next.setLoop(THREE.LoopRepeat, Infinity)
        next.setEffectiveWeight(1)
        next.setEffectiveTimeScale(1)
        next.play()
        if (prev !== next) prev.crossFadeTo(next, 0.25, false)
        this.emoteAction = next
        this.activeEmoteId = targetId
        this.emoteRemaining = Math.max(6, Math.min(12, clip.duration))
        this.mixer.timeScale = 1.0
        if (this.weaponPivot) this.weaponPivot.visible = false
      })
      .catch((err) => console.error('[ArcStrike] Failed to play emote:', err))
  }

  private stopEmote() {
    if (!this.activeEmoteId || !this.mixer || !this.idleAction) return
    const prev = this.emoteAction
    this.activeEmoteId = null
    this.emoteRemaining = 0
    this.idleAction.reset().setEffectiveWeight(1).play()
    if (prev && prev !== this.idleAction) prev.crossFadeTo(this.idleAction, 0.3, false)
    this.emoteAction = null
    this.mixer.timeScale = 0.75
    if (this.weaponPivot) this.weaponPivot.visible = this.pose !== 'tpose'
  }

  private b(name: string): THREE.Object3D | undefined {
    return this.bones.get(name)
  }

  /** Root-space direction to a world-space vector. */
  private dirToWorld(v: THREE.Vector3) {
    return v.clone().applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()))
  }

  private rootPoint(x: number, y: number, z: number) {
    return this.root.localToWorld(new THREE.Vector3(x, y, z))
  }

  private applyMixamoPostFrame() {
    // 1. Keep boots flat on the ground (prevents toe curling on Bobbilee and all Mixamo rigs)
    for (const lock of this.toeLocks) {
      lock.bone.quaternion.copy(lock.q)
      lock.bone.updateWorldMatrix(false, true)
    }

    // 1b. Keep neck & head straight in bind pose during rifle idle so mocap twist never squishes the face or jaw
    if (!this.activeEmoteId) {
      for (const lock of this.faceLocks) {
        lock.bone.quaternion.copy(lock.q)
        lock.bone.updateWorldMatrix(false, true)
      }
    }

    // 2. Align AR-47 directly between the animated right palm (pistol grip) and left palm (handguard)
    if (!this.weaponPivot || !this.weaponPivot.visible || !this.mixamoHandR || !this.mixamoHandL) return
    this.root.updateMatrixWorld(true)

    const palmPos = (hand: THREE.Object3D, mid: THREE.Object3D | null) => {
      const h = this.root.worldToLocal(wp(hand))
      if (!mid) return h
      const m = this.root.worldToLocal(wp(mid))
      return h.lerp(m, 0.55)
    }

    const pR = palmPos(this.mixamoHandR, this.mixamoPalmR)
    const pL = palmPos(this.mixamoHandL, this.mixamoPalmL)
    // In this mocap stance, left hand is the rear grip hand and right hand is the forward support hand
    const barrelDir = pR.clone().sub(pL)
    if (barrelDir.lengthSq() < 0.0004) return
    barrelDir.normalize()

    // Gun local axes: -X = barrel/suppressor (pointing forward), +X = stock (tucked back), +Y = optic/up
    const xAxis = barrelDir.clone().negate()
    const upHint = new THREE.Vector3(0, 1, 0)
    const zAxis = new THREE.Vector3().crossVectors(xAxis, upHint)
    if (zAxis.lengthSq() < 0.0001) zAxis.set(0, 0, -1)
    else zAxis.normalize()
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize()

    const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
    this.weaponPivot.position.copy(pL)
    this.weaponPivot.quaternion.setFromRotationMatrix(basis)
    this.weaponPivot.updateMatrixWorld(true)
  }

  update(t: number) {
    const dt = this.lastT > 0 ? Math.min(0.1, Math.max(0, t - this.lastT)) : 0
    this.lastT = t
    if (!this.hasProceduralRig) {
      if (this.activeEmoteId && this.emoteRemaining > 0) {
        this.emoteRemaining -= dt
        if (this.emoteRemaining <= 0) this.stopEmote()
      }
      if (this.mixer && (this.idleAction || this.emoteAction)) {
        this.mixer.update(dt)
      } else {
        const b = Math.sin(t * 1.7)
        this.holder.scale.y = this.holder.scale.x * (1 + 0.008 * b)
      }
      this.applyMixamoPostFrame()
      return
    }
    this.root.updateMatrixWorld(true)
    this.bones.forEach((bone, name) => {
      const bind = this.bind.get(name)
      if (!bind) return
      bone.quaternion.copy(bind.q)
      bone.position.copy(bind.p)
    })
    this.root.updateMatrixWorld(true)
    const s = this.side
    const right = this.dirToWorld(new THREE.Vector3(1, 0, 0))
    const up = this.dirToWorld(new THREE.Vector3(0, 1, 0))
    const g = (n: string) => this.b(n)

    if (this.pose === 'tpose') {
      for (const [side, dir] of [['Left', s], ['Right', -s]] as const) {
        const arm = g(`${side}Arm`)
        const fore = g(`${side}ForeArm`)
        const hand = g(`${side}Hand`)
        if (!arm || !fore || !hand) continue
        const reach = this.dirToWorld(new THREE.Vector3(dir, 0, 0))
        aimBone(arm, fore, wp(arm).add(reach))
        aimBone(fore, hand, wp(fore).add(reach))
      }
      return
    }

    const breath = Math.sin(t * 1.7)
    const spine1 = g('Spine01')
    const spine2 = g('Spine02')
    if (spine1) rotateWorld(spine1, right, 0.012 * breath)
    if (spine2) rotateWorld(spine2, right, 0.016 * breath)
    const head = g('Head')
    if (head) {
      rotateWorld(head, up, Math.sin(t * 0.45) * 0.26)
      rotateWorld(head, right, Math.sin(t * 0.9) * 0.03)
    }

    if (this.pose === 'stance') this.stance(1)

    this.holdRifle()
  }

  /** Drops the hips and plants the feet apart; `amount` blends from standing (0) to the full stance (1). */
  private stance(amount: number) {
    const s = this.side
    const right = this.dirToWorld(new THREE.Vector3(1, 0, 0))
    const g = (n: string) => this.b(n)
    const hips = g('Hips')
    const hipsRest = this.rest.get('Hips')
    if (hips && hipsRest && hips.parent) {
      const target = this.rootPoint(hipsRest.x, hipsRest.y - 0.1 * amount, hipsRest.z + 0.02 * amount)
      hips.position.copy(hips.parent.worldToLocal(target))
      hips.updateWorldMatrix(false, true)
    }
    const spine = g('Spine')
    if (spine) rotateWorld(spine, right, 0.09 * amount)
    for (const [side, dz] of [['Left', 0.3], ['Right', -0.14]] as const) {
      const upper = g(`${side}UpLeg`)
      const lower = g(`${side}Leg`)
      const foot = g(`${side}Foot`)
      const toe = g(`${side}ToeBase`)
      const footRest = this.rest.get(`${side}Foot`)
      if (!upper || !lower || !foot || !footRest) continue
      const out = (side === 'Left' ? s : -s) * 0.05 * amount
      const target = this.rootPoint(footRest.x + out, footRest.y, footRest.z + dz * amount)
      const pole = this.dirToWorld(new THREE.Vector3((side === 'Left' ? s : -s) * 0.25, 0, 1))
      twoBone(upper, lower, foot, target, pole)
      const rq = this.footQ.get(`${side}Foot`)
      if (rq && foot.parent) {
        const wq = this.root.getWorldQuaternion(new THREE.Quaternion()).multiply(rq)
        foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq))
        foot.updateWorldMatrix(false, true)
      }
      if (toe) toe.updateWorldMatrix(true, true)
    }
  }

  /** Both hands on the rifle: grip hand low and back, support hand out on the handguard. */
  private holdRifle() {
    const s = this.side
    const g = (n: string) => this.b(n)
    this.root.updateMatrixWorld(true)
    const rifle = this.rifle
    if (!rifle) return
    rifle.group.updateWorldMatrix(true, false)
    const m = rifle.group.matrixWorld
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m)
    const grip = at(this.gripLocal.x, this.gripLocal.y, this.gripLocal.z)
    const guard = at(this.guardLocal.x, this.guardLocal.y, this.guardLocal.z)
    const pairs: [string, THREE.Vector3, number][] = [
      ['Right', grip, -s],
      ['Left', guard, s],
    ]
    for (const [side, target, k] of pairs) {
      const arm = g(`${side}Arm`)
      const fore = g(`${side}ForeArm`)
      const hand = g(`${side}Hand`)
      if (!arm || !fore || !hand) continue
      // the target is where the palm should be; the wrist sits a hand-length behind it
      target.addScaledVector(target.clone().sub(wp(fore)).normalize(), -0.07)
      twoBone(arm, fore, hand, target, this.dirToWorld(new THREE.Vector3(k * 0.4, -1, -0.3)))
      // grip hand wraps the pistol grip from the side; support hand cups the magwell from below
      const xAxis = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize()
      const yAxis = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize()
      const palm = side === 'Right' ? xAxis.clone().negate() : yAxis.clone().add(xAxis.clone().multiplyScalar(0.25)).normalize()
      this.rollHand(side, hand, fore, palm)
    }
  }

  private resetBones() {
    this.bones.forEach((bone, name) => {
      const bind = this.bind.get(name)
      if (!bind) return
      bone.quaternion.copy(bind.q)
      bone.position.copy(bind.p)
    })
  }

  /**
   * Drives the soldier as an in-match bot: the walk and run clips while moving, the ready stance while still,
   * with the rifle always held, the torso hunched by `alert` and the head turned by `headYaw`.
   */
  animateBot(dt: number, s: { moving: boolean; speed: number; alert: number; headYaw: number }) {
    if (!this.hasProceduralRig) {
      // Keep Mixamo operators in their CS2 rifle-hold stance at all times (never reset to T-pose when stopping!)
      if (this.mixer && this.idleAction) {
        this.mixer.timeScale = s.moving ? 1.15 : 0.75
        this.mixer.update(dt)
      }
      this.applyMixamoPostFrame()
      return
    }
    this.root.updateMatrixWorld(true)
    if (s.moving && this.clips.length > 0) {
      if (!this.mixer) {
        this.mixer = new THREE.AnimationMixer(this.holder.children[0])
        const walk = this.clips.find((c) => c.name === 'walk')
        const run = this.clips.find((c) => c.name === 'run')
        if (walk) this.walkAction = this.mixer.clipAction(walk).play()
        if (run) this.runAction = this.mixer.clipAction(run).play()
      }
      const running = s.speed > 3.4
      const blend = running ? 1 : 0
      if (this.walkAction) this.walkAction.setEffectiveWeight(1 - blend)
      if (this.runAction) this.runAction.setEffectiveWeight(blend)
      if (this.walkAction) this.walkAction.setEffectiveTimeScale(THREE.MathUtils.clamp(s.speed / 1.6, 0.6, 2.2))
      if (this.runAction) this.runAction.setEffectiveTimeScale(THREE.MathUtils.clamp(s.speed / 4.2, 0.7, 1.6))
      this.resetBones()
      this.mixer.update(dt)
    } else {
      this.resetBones()
    }
    this.root.updateMatrixWorld(true)
    const right = this.dirToWorld(new THREE.Vector3(1, 0, 0))
    const up = this.dirToWorld(new THREE.Vector3(0, 1, 0))
    const spine = this.b('Spine')
    const spine2 = this.b('Spine02')
    if (spine) rotateWorld(spine, right, 0.16 * s.alert)
    if (spine2) rotateWorld(spine2, right, 0.05 * s.alert)
    const head = this.b('Head')
    if (head && Math.abs(s.headYaw) > 0.001) rotateWorld(head, up, s.headYaw)
    if (!s.moving && s.alert > 0.02) this.stance(s.alert)
    this.holdRifle()
  }

  /** Limp pose for a defeated soldier: bind-pose arms and legs, rifle still on the chest. */
  goLimp() {
    this.mixer?.stopAllAction()
    this.resetBones()
    this.root.updateMatrixWorld(true)
  }

  /** Rolls the hand about the forearm axis until its palm faces `desired`. */
  private rollHand(side: string, hand: THREE.Object3D, fore: THREE.Object3D, desired: THREE.Vector3) {
    const palmLocal = this.palmLocal.get(side)
    if (!palmLocal) return
    hand.updateWorldMatrix(true, false)
    const f = wp(hand).sub(wp(fore)).normalize()
    const q = hand.getWorldQuaternion(new THREE.Quaternion())
    const flat = (v: THREE.Vector3) => v.clone().addScaledVector(f, -v.dot(f)).normalize()
    const a = flat(palmLocal.clone().applyQuaternion(q))
    const b = flat(desired)
    const angle = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(f), a.dot(b))
    const next = new THREE.Quaternion().setFromAxisAngle(f, angle).multiply(q)
    const parent = hand.parent
    if (!parent) return
    hand.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(next))
    hand.updateWorldMatrix(false, true)
  }

  dispose() {
    friendlySoldiers.delete(this)
    this.root.removeFromParent()
    this.rifle?.dispose()
    this.weaponPivot?.removeFromParent()
    this.weaponPivot = null
    this.handWeapon = null
  }
}

/** True once the default model file has been downloaded and decoded. */
export function soldierReady(modelPath = DEFAULT_MODEL_PATH): boolean {
  return loadedGltfs.has(modelPath)
}

/** Starts downloading the model in the background. */
export function preloadSoldier(modelPath = DEFAULT_MODEL_PATH) {
  void loadGltf(modelPath).catch(() => undefined)
}

/** Builds a soldier immediately from the already-loaded model, or null if it has not loaded yet. */
export function createSoldierSync(opts: SoldierOptions, modelPath = DEFAULT_MODEL_PATH): Soldier | null {
  const g = loadedGltfs.get(modelPath)
  return g ? new Soldier(g, opts) : null
}

export async function loadSoldier(modelPath = DEFAULT_MODEL_PATH, opts: SoldierOptions = {}): Promise<Soldier> {
  return new Soldier(await loadGltf(modelPath), opts)
}

/**
 * Loads a character model in the background and swaps it into `slot` in place of `fallback` once ready.
 * Call update() every frame; it is a no-op until the model has loaded.
 */
export function attachSoldier(
  slot: THREE.Object3D,
  pose: SoldierPose,
  fallback?: THREE.Object3D,
  onReady?: (s: Soldier) => void,
  modelPath = DEFAULT_MODEL_PATH,
) {
  let soldier: Soldier | null = null
  let pendingEmote: EmoteId | null = null
  let dead = false
  loadSoldier(modelPath)
    .then((s) => {
      if (dead) {
        s.dispose()
        return
      }
      fallback?.removeFromParent()
      s.setPose(pose)
      slot.add(s.root)
      soldier = s
      if (pendingEmote) s.playEmote(pendingEmote)
      onReady?.(s)
    })
    .catch((err) => {
      console.error('[ArcStrike] Failed to load 3D character:', modelPath, err)
    })
  return {
    get active() {
      return soldier !== null
    },
    playEmote(id: EmoteId | null) {
      pendingEmote = id
      soldier?.playEmote(id)
    },
    update(t: number) {
      soldier?.update(t)
    },
    dispose() {
      dead = true
      soldier?.dispose()
    },
  }
}
