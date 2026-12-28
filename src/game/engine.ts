import * as THREE from 'three'
import { preloadSoldier } from './soldierModel'
import { Bot, createSquad, disposeBotAssets, type BotContext, type Squad } from './bots'
import { raycastWorld } from './collision'
import { Effects } from './effects'
import { NavGrid } from './nav'
import { PvpController, type PvpBridge } from './pvp'
import type { NetClient, WelcomeMsg } from '@/net/client'
import { GameAudio } from './audio'
import { RADIANS_PER_PIXEL, type Settings } from '@/lib/settings'
import { PlayerController } from './player'
import { createRig, type Quality, type RenderRig } from './renderSetup'
import { applySkin, buildViewModel, type SkinLook, type ViewModel } from './weapons'
import { buildWorld, type World } from './world'
import {
  MATCH, WEAPONS, WEAPON_ORDER,
  type KillEvent, type MatchReport, type Phase, type RoundReport, type Snapshot, type WeaponId,
} from './types'

const WAVE_SIZE: Record<WeaponId, number> = { p9: 0.5, mpz: 0.6, ar47: 0.7, longarc: 1.2 }

interface AmmoState {
  mag: number
  reserve: number
}

export interface EngineEvents {
  onMatchEnd: (report: MatchReport) => void
  /** The online match ended because the connection dropped. */
  onPvpClosed?: (reason: string) => void
}

/** The whole shooter: renderer, world, bots, weapons, rounds and economy. */
export class ArcStrikeEngine {
  private rig: RenderRig
  private world: World
  private fx: Effects
  private audio = new GameAudio()
  private player: PlayerController
  private viewModels = new Map<WeaponId, ViewModel>()
  private skin: (SkinLook & { weapon?: WeaponId | 'all' }) | null = null
  private bots: Bot[] = []
  private nav: NavGrid
  private pvp: PvpController | null = null
  private squad: Squad = createSquad()
  private raf = 0
  private last = performance.now()
  private matchStart = 0
  private disposed = false
  private canvas: HTMLCanvasElement

  private phase: Phase = 'idle'
  private locked = false
  /** Fallback when the browser refuses pointer lock (for example inside an embedded preview). */
  private soft = false
  private sens: Settings = { mouse: 1, zoom: 1, music: 0.5 }
  private lockPulse = 0
  private softPaused = false
  private aimX = 0
  private aimY = 0
  private lockTimer = 0
  private round = 0
  private roundClock = 0
  private endTimer = 0
  private roundKills: KillEvent[] = []
  private reports: RoundReport[] = []
  private report: MatchReport | null = null

  private hp = 100
  private armor = 0
  private money: number = MATCH.startMoney
  private owned: WeaponId[] = ['p9']
  private weapon: WeaponId = 'p9'
  private ammo: Record<WeaponId, AmmoState> = {
    p9: { mag: 12, reserve: 48 }, mpz: { mag: 30, reserve: 120 }, ar47: { mag: 30, reserve: 90 }, longarc: { mag: 5, reserve: 20 },
  }
  private fireCd = 0
  private reloadT = 0
  private reloadTotal = 1
  private triggerDown = false
  private triggerPulled = false
  private scoped = false
  private bloom = 0
  private drawT = 0
  private vmKick = 0
  private lastWheel = 0
  private suspended = false
  private adsT = 0
  private smokeT = 0
  private smokeTick = 0
  private dustT = 0
  private runDustT = 0
  private hazeT = 0

  private kills = 0
  private headshots = 0
  private roundsWon = 0
  private hitMarker = 0
  private headMarker = false
  private damageFlash = 0
  private damageDir = 0
  private hurtPulse = 0
  private feed: { id: number; text: string; hs: boolean; ttl: number }[] = []
  private feedId = 0
  private banner = ''
  private bannerT = 0
  private fps = 60
  private frames = 0
  private fpsClock = 0

  private tmpV = new THREE.Vector3()
  private tmpN = new THREE.Vector3()
  private tmpDir = new THREE.Vector3()
  private ro: ResizeObserver
  private listeners: [EventTarget, string, EventListener][] = []

  constructor(private container: HTMLElement, quality: Quality, private events: EngineEvents) {
    preloadSoldier()
    this.rig = createRig(container, quality)
    this.canvas = this.rig.renderer.domElement
    this.world = buildWorld(this.rig.scene)
    this.fx = new Effects(this.rig.scene)
    this.nav = new NavGrid(this.world.colliders)
    this.player = new PlayerController(this.rig.camera)
    this.player.reset(this.world.playerSpawn)
    this.ro = new ResizeObserver(() => this.rig.resize())
    this.ro.observe(container)
    this.bind()
    this.equip('p9')
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.loop)
  }

  private on(target: EventTarget, type: string, fn: (e: never) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, fn as EventListener, options)
    this.listeners.push([target, type, fn as EventListener])
  }

  private bind() {
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      this.player.keys.add(e.code)
      if (e.code === 'KeyR') this.startReload()
      if (e.code === 'Enter' && this.phase === 'buy') this.ready()
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code)
      if (idx >= 0 && this.phase !== 'idle') {
        const id = WEAPON_ORDER[idx]
        if (this.owned.includes(id)) this.equip(id)
      }
      if (e.code === 'Space' && this.isLocked()) e.preventDefault()
      if (e.code === 'Escape' && this.soft && !this.locked) this.pause()
    })
    this.on(window, 'keyup', (e: KeyboardEvent) => this.player.keys.delete(e.code))
    this.on(document, 'mousemove', (e: MouseEvent) => {
      if (this.locked) {
        this.player.look(e.movementX, e.movementY, this.lookSens())
      } else if (this.soft && !this.softPaused) {
        // Pointer lock is blocked, so use the raw movement deltas like a locked mouse
        // and keep turning when the hidden cursor is pushed against a screen edge.
        this.player.look(e.movementX, e.movementY, this.lookSens())
        const r = this.canvas.getBoundingClientRect()
        this.aimX = ((e.clientX - r.left) / r.width) * 2 - 1
        this.aimY = ((e.clientY - r.top) / r.height) * 2 - 1
      }
    })
    this.on(this.canvas, 'mousedown', (e: MouseEvent) => {
      if (!this.isLocked()) return
      if (e.button === 0) {
        this.triggerDown = true
        this.triggerPulled = true
      }
      if (e.button === 2 && this.phase === 'live') this.scoped = !this.scoped
    })
    this.on(window, 'mouseup', (e: MouseEvent) => {
      if (e.button === 0) this.triggerDown = false
    })
    this.on(
      this.canvas,
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault()
        if (!this.isLocked() || (this.phase !== 'live' && this.phase !== 'roundEnd')) return
        const now = performance.now()
        if (now - this.lastWheel < 110 || e.deltaY === 0) return
        this.lastWheel = now
        this.cycleWeapon(e.deltaY > 0 ? 1 : -1)
      },
      { passive: false },
    )
    this.on(this.canvas, 'contextmenu', (e: Event) => e.preventDefault())
    this.on(document, 'pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas
      if (this.locked) {
        this.lockPulse += 1
        this.soft = false
        window.clearTimeout(this.lockTimer)
      } else {
        this.triggerDown = false
        this.player.keys.clear()
      }
    })
    this.on(document, 'pointerlockerror', () => {
      console.warn('Pointer lock was refused by the browser (embedded previews usually block it). Using virtual lock.')
      this.enterSoftMode()
    })
  }

  // ---------- public API ----------

  requestLock() {
    this.audio.resume()
    this.softPaused = false
    window.clearTimeout(this.lockTimer)
    if (this.soft) {
      this.canvas.style.cursor = 'none'
      this.lockPulse += 1
      return
    }
    // Some embedded previews never grant pointer lock; fall back to cursor aiming instead of freezing.
    this.lockTimer = window.setTimeout(() => {
      if (!this.locked) this.enterSoftMode()
    }, 700)
    try {
      Promise.resolve(this.canvas.requestPointerLock()).catch(() => this.enterSoftMode())
    } catch {
      this.enterSoftMode()
    }
  }

  private isLocked() {
    return this.locked || (this.soft && !this.softPaused)
  }

  private enterSoftMode() {
    if (this.locked) return
    this.soft = true
    this.softPaused = false
    this.lockPulse += 1
    this.canvas.style.cursor = 'none'
  }

  setSensitivity(s: Settings) {
    this.sens = s
    this.audio.setMusicVolume(s.music)
  }

  /** Builds toward clutch moments: fewer enemies left, low health, or the last seconds of a match. */
  private musicIntensity(): number {
    if (this.phase === 'idle' || this.phase === 'matchEnd') return 0.15
    if (this.phase === 'buy') return 0.25
    if (this.phase === 'roundEnd') return 0.3
    if (this.pvp) {
      if (this.hp <= 0) return 0.3
      return this.pvp.secondsLeft < 30 || this.hp < 35 ? 1 : 0.72
    }
    const left = this.bots.filter((b) => b.alive).length
    if (this.bots.length > 1 && left <= 1) return 1
    if (this.hp < 35) return 0.95
    return 0.62 + 0.18 * (1 - left / Math.max(1, this.bots.length))
  }

  /** Radians per pixel: hip-fire uses the mouse setting, aiming scales with zoom and the zoom setting. */
  private lookSens() {
    const base = RADIANS_PER_PIXEL * this.sens.mouse
    return this.scoped ? base * (this.rig.camera.fov / 78) * this.sens.zoom : base
  }

  pause() {
    if (this.soft) {
      this.softPaused = true
      this.canvas.style.cursor = 'default'
    }
    this.triggerDown = false
    this.player.keys.clear()
  }

  startMatch() {
    this.audio.resume()
    this.kills = 0
    this.headshots = 0
    this.roundsWon = 0
    this.reports = []
    this.report = null
    this.round = 0
    this.money = MATCH.startMoney
    this.armor = 0
    this.owned = ['p9']
    this.matchStart = performance.now()
    this.equip('p9')
    this.beginRound()
  }

  /** Join an online free-for-all deathmatch that the caller has already connected to. */
  startPvp(net: NetClient, welcome: WelcomeMsg, name: string) {
    this.audio.resume()
    this.leavePvp()
    this.bots.forEach((b) => b.dispose(this.rig.scene))
    this.bots = []
    const bridge: PvpBridge = {
      setHp: (hp) => {
        this.hp = hp
      },
      position: () => this.player.pos,
      damaged: (from) => this.pvpDamaged(from),
      died: (killer) => {
        this.scoped = false
        this.triggerDown = false
        this.setBanner(`Eliminated by ${killer}`, 3)
      },
      respawn: (spawn) => this.pvpRespawn(spawn),
      feed: (text, hs) => this.pushFeed(text, hs),
      matchEnded: () => {
        this.triggerDown = false
        this.scoped = false
        if (document.pointerLockElement === this.canvas) document.exitPointerLock()
      },
      matchStarted: () => this.setBanner('New match. First to 15.', 2.5),
    }
    this.pvp = new PvpController(net, welcome, name, this.rig.scene, this.fx, this.audio, bridge)
    net.onClose = (reason) => {
      this.leavePvp()
      this.events.onPvpClosed?.(reason)
    }
    this.owned = [...WEAPON_ORDER]
    this.refillAmmo(3)
    this.kills = 0
    this.armor = 0
    this.equip('ar47')
    this.pvpRespawn(welcome.spawn)
    this.phase = 'live'
    this.setBanner(this.pvp.global ? 'Global match. First to 15.' : `Room ${welcome.code}. First to 15.`, 3)
    this.requestLock()
  }

  /** Abandons whatever match is running (bots or online) and returns to the idle arena. */
  leaveMatch() {
    if (this.pvp) {
      this.leavePvp()
      return
    }
    this.bots.forEach((b) => b.dispose(this.rig.scene))
    this.bots = []
    this.phase = 'idle'
    this.hp = 100
    this.scoped = false
    this.triggerDown = false
    this.reloadT = 0
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
  }

  leavePvp() {
    if (!this.pvp) return
    this.pvp.dispose()
    this.pvp = null
    this.phase = 'idle'
    this.hp = 100
    this.scoped = false
    this.triggerDown = false
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
  }

  ready() {
    if (this.phase !== 'buy') return
    this.phase = 'live'
    this.roundClock = 0
    this.audio.roundStart()
    this.setBanner('Eliminate all hostiles', 2.4)
    this.requestLock()
  }

  buy(item: WeaponId | 'armor'): boolean {
    if (this.phase !== 'buy') return false
    if (item === 'armor') {
      if (this.armor >= 100 || this.money < MATCH.armorPrice) return false
      this.money -= MATCH.armorPrice
      this.armor = 100
      this.audio.buy()
      return true
    }
    const def = WEAPONS[item]
    if (this.owned.includes(item) || this.money < def.price) return false
    this.money -= def.price
    this.owned.push(item)
    this.ammo[item] = { mag: def.mag, reserve: def.reserve }
    this.equip(item)
    this.audio.buy()
    return true
  }

  snapshot(): Snapshot {
    const def = WEAPONS[this.weapon]
    return {
      phase: this.phase,
      paused: (this.phase === 'live' || this.phase === 'roundEnd') && !this.isLocked() && !this.pvp?.ended,
      softAim: this.soft && !this.locked,
      lockPulse: this.lockPulse,
      pvp: this.pvp ? this.pvp.snapshot() : null,
      round: Math.min(this.round + 1, MATCH.rounds),
      totalRounds: MATCH.rounds,
      timer: Math.max(0, MATCH.roundSeconds - this.roundClock),
      hp: Math.max(0, Math.round(this.hp)),
      armor: Math.round(this.armor),
      money: this.money,
      weapon: this.weapon,
      owned: [...this.owned],
      ammo: this.ammo[this.weapon].mag,
      reserve: this.ammo[this.weapon].reserve,
      reloading: this.reloadT > 0,
      botsAlive: this.bots.filter((b) => b.alive).length,
      botsTotal: this.bots.length,
      kills: this.kills,
      headshots: this.headshots,
      roundsWon: this.roundsWon,
      scoped: this.scoped && def.scoped,
      ads: this.scoped,
      optic: def.optic,
      hitMarker: this.hitMarker,
      headMarker: this.headMarker,
      damageFlash: this.damageFlash,
      damageDir: this.damageDir,
      hurtPulse: this.hurtPulse,
      feed: this.feed.map(({ id, text, hs }) => ({ id, text, hs })),
      banner: this.bannerT > 0 ? this.banner : '',
      fps: this.fps,
      report: this.report,
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn)
    window.clearTimeout(this.lockTimer)
    this.pvp?.dispose()
    this.audio.stopMusic()
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
    this.bots.forEach((b) => b.dispose(this.rig.scene))
    disposeBotAssets()
    this.viewModels.forEach((v) => v.dispose())
    this.fx.dispose()
    this.world.dispose()
    this.rig.dispose()
  }

  // ---------- rounds ----------

  private setBanner(text: string, secs: number) {
    this.banner = text
    this.bannerT = secs
  }

  private beginRound() {
    this.bots.forEach((b) => b.dispose(this.rig.scene))
    const n = MATCH.botsPerRound[this.round]
    const spawns = [...this.world.botSpawns].sort(() => Math.random() - 0.5)
    this.bots = Array.from({ length: n }, (_, i) => new Bot(this.rig.scene, spawns[i % spawns.length], this.round, i))
    this.squad = createSquad()
    this.player.reset(this.world.playerSpawn)
    this.hp = 100
    this.roundKills = []
    this.roundClock = 0
    this.scoped = false
    this.triggerDown = false
    for (const id of this.owned) {
      const def = WEAPONS[id]
      this.ammo[id] = { mag: def.mag, reserve: def.reserve }
    }
    this.reloadT = 0
    this.phase = 'buy'
    this.setBanner(`Round ${this.round + 1} of ${MATCH.rounds}`, 3)
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
  }

  private endRound(won: boolean) {
    if (this.phase !== 'live') return
    this.phase = 'roundEnd'
    this.endTimer = 3.4
    this.scoped = false
    const bonus = won ? MATCH.winBonus : MATCH.lossBonus
    this.money += bonus
    if (won) this.roundsWon += 1
    else if (this.hp <= 0) {
      this.owned = ['p9']
      this.armor = 0
      this.equip('p9')
    }
    this.reports.push({ won, durMs: Math.round(this.roundClock * 1000), bots: this.bots.length, kills: this.roundKills })
    this.setBanner(won ? `Round won  +$${bonus}` : `Round lost  +$${bonus}`, 3.2)
  }

  private endMatch() {
    this.phase = 'matchEnd'
    this.report = { rounds: this.reports, durationMs: Math.round(performance.now() - this.matchStart) }
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
    this.events.onMatchEnd(this.report)
  }

  // ---------- weapons ----------

  /** Applies the weapon skin the player owns and has equipped (or null for the stock finish). */
  setWeaponSkin(skin: (SkinLook & { weapon?: WeaponId | 'all' }) | null) {
    this.skin = skin
    this.viewModels.forEach((vm, id) => applySkin(vm, this.skinFor(id)))
  }

  private skinFor(id: WeaponId): SkinLook | null {
    const s = this.skin
    return s && (!s.weapon || s.weapon === 'all' || s.weapon === id) ? s : null
  }

  private equip(id: WeaponId) {
    const prev = this.viewModels.get(this.weapon)
    if (prev) this.rig.camera.remove(prev.group)
    this.fx.flash.removeFromParent()
    this.weapon = id
    let vm = this.viewModels.get(id)
    if (!vm) {
      vm = buildViewModel(id)
      this.viewModels.set(id, vm)
      applySkin(vm, this.skinFor(id))
    }
    vm.muzzle.add(this.fx.flash)
    this.rig.camera.add(vm.group)
    this.reloadT = 0
    this.drawT = 1
    this.scoped = false
  }

  /** Mouse wheel: step through owned weapons in slot order, wrapping around. */
  private cycleWeapon(dir: 1 | -1) {
    const owned = WEAPON_ORDER.filter((id) => this.owned.includes(id))
    if (owned.length < 2) return
    const i = owned.indexOf(this.weapon)
    this.equip(owned[(i + dir + owned.length) % owned.length])
  }

  private startReload() {
    const def = WEAPONS[this.weapon]
    const a = this.ammo[this.weapon]
    if (this.reloadT > 0 || a.mag >= def.mag || a.reserve <= 0 || this.phase !== 'live') return
    this.reloadT = def.reloadSec
    this.reloadTotal = def.reloadSec
    this.scoped = false
    this.audio.reload()
  }

  private tryFire() {
    const def = WEAPONS[this.weapon]
    const a = this.ammo[this.weapon]
    if (this.fireCd > 0 || this.reloadT > 0 || this.drawT > 0.5) return
    if (a.mag <= 0) {
      this.audio.empty()
      this.triggerPulled = false
      this.startReload()
      return
    }
    a.mag -= 1
    this.fireCd = 60 / def.rpm
    this.audio.shot(this.weapon)
    this.fx.muzzleFlash(this.weapon === 'longarc' ? 1.5 : 1, !this.scoped)
    const adsK = this.scoped ? (def.scoped ? 0.2 : 0.55) : 1
    this.player.kick(def.recoil * (0.8 + Math.random() * 0.5) * (this.scoped ? 0.75 : 1))
    this.vmKick = 1
    this.smokeT = 0.7
    this.bloom = Math.min(0.05, this.bloom + def.spread * 0.8 + 0.004)

    const cam = this.rig.camera
    cam.updateMatrixWorld()
    const origin = this.player.eye()
    const dir = cam.getWorldDirection(this.tmpDir).clone()
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0)
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1)
    const scoped = this.scoped && def.scoped
    let spread = def.spread * adsK + this.bloom * adsK
    spread += this.player.onGround ? (this.player.speed / 5.4) * def.moveSpread : def.moveSpread * 1.6
    if (def.scoped && !scoped) spread += 0.06
    const ang = Math.random() * Math.PI * 2
    const mag = Math.sqrt(Math.random()) * spread
    dir.addScaledVector(right, Math.cos(ang) * mag).addScaledVector(up, Math.sin(ang) * mag).normalize()

    const worldT = raycastWorld(this.world.colliders, origin, dir, 140, this.tmpN)
    let bestT = worldT
    let bestBot: Bot | null = null
    let headHit = false
    for (const b of this.bots) {
      const h = b.hitTest(origin, dir, bestT)
      if (h && h.t < bestT) {
        bestT = h.t
        bestBot = b
        headHit = h.head
      }
    }
    let remoteHit: { id: string; head: boolean } | null = null
    if (this.pvp) {
      const h = this.pvp.remotes.hitTest(origin, dir, bestT)
      if (h && h.t < bestT) {
        bestT = h.t
        bestBot = null
        headHit = h.head
        remoteHit = { id: h.id, head: h.head }
      }
    }
    const hit = origin.clone().addScaledVector(dir, bestT)
    const muzzle = new THREE.Vector3()
    this.viewModels.get(this.weapon)?.muzzle.getWorldPosition(muzzle)
    this.fx.tracer(scoped ? origin.clone().addScaledVector(dir, 1) : muzzle, hit)
    const vm = this.viewModels.get(this.weapon)
    if (vm && !scoped) {
      const ep = new THREE.Vector3()
      vm.ejection.getWorldPosition(ep)
      const shellVel = right.clone().multiplyScalar(2.2 + Math.random() * 1.3).addScaledVector(up, 1.5 + Math.random()).addScaledVector(dir, -0.5)
      shellVel.x += this.player.vel.x
      shellVel.z += this.player.vel.z
      this.fx.ejectShell(ep, shellVel)
      if (!this.scoped) {
        this.fx.gunSmoke(muzzle.clone().addScaledVector(dir, 0.5), dir)
        this.fx.soundWave(muzzle.clone().addScaledVector(dir, 1.2), dir, WAVE_SIZE[this.weapon] * 0.6)
      }
    }

    this.pvp?.sendShot(this.weapon, scoped ? origin : muzzle, hit)
    if (remoteHit) {
      this.bodyHit(hit, dir, remoteHit.head)
      this.hitMarker = 0.22
      this.headMarker = remoteHit.head
      this.audio.hit(remoteHit.head)
      this.pvp?.sendHit(remoteHit.id, remoteHit.head, this.weapon)
    } else if (bestBot) {
      const dmg = def.damage * (headHit ? def.headMul : 1)
      this.bodyHit(hit, dir, headHit)
      this.hitMarker = 0.22
      this.headMarker = headHit
      this.audio.hit(headHit)
      if (bestBot.damage(dmg, dir)) this.onKill(bestBot, headHit)
    } else {
      this.fx.impact(hit, this.tmpN)
      if (bestT < 139) this.fx.decal(hit, this.tmpN.clone())
    }
    for (const b of this.bots) {
      if (b.alive && b.pos.distanceTo(this.player.pos) < 48) b.hear(this.player.pos)
    }
    if (a.mag === 0 && a.reserve > 0) setTimeout(() => this.startReload(), 160)
  }

  private onKill(bot: Bot, hs: boolean) {
    this.kills += 1
    if (hs) this.headshots += 1
    this.money += MATCH.killReward
    this.roundKills.push({ t: Math.round(this.roundClock * 1000), hs })
    const idx = this.bots.indexOf(bot) + 1
    this.feed.push({ id: this.feedId++, text: `You eliminated Hostile ${idx}`, hs, ttl: 4 })
    if (this.feed.length > 4) this.feed.shift()
  }

  // ---------- frame ----------

  /** Stop simulating and drawing while something else covers the screen. */
  suspend(on: boolean) {
    this.suspended = on
    this.last = performance.now()
  }

  private loop = (now: number) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    if (this.suspended) {
      this.last = now
      return
    }
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    this.frames += 1
    this.fpsClock += dt
    if (this.fpsClock >= 0.5) {
      this.fps = Math.round(this.frames / this.fpsClock)
      this.frames = 0
      this.fpsClock = 0
    }
    this.step(dt, now / 1000)
    this.rig.render(now / 1000)
  }

  private step(dt: number, time: number) {
    const cam = this.rig.camera
    if (this.phase === 'idle' || this.phase === 'matchEnd') {
      const a = time * 0.12
      cam.position.set(Math.sin(a) * 24, 8.5 + Math.sin(a * 1.7) * 1.2, Math.cos(a) * 24)
      cam.lookAt(0, 2.2, -2)
      this.rig.setFov(62)
      this.viewModels.get(this.weapon)?.group.position.set(0, -5, 0)
      this.emitAmbient(dt)
      this.rig.setBlur(0, 0)
      this.fx.update(dt)
      return
    }

    const active = (this.phase === 'live' || this.phase === 'roundEnd') && this.isLocked()
    if (active && this.soft && !this.locked) this.softLook(dt)
    this.audio.setMusicIntensity(this.musicIntensity())
    const alive = this.hp > 0
    const frame = this.player.update(dt, this.world.colliders, active && alive && this.phase !== 'buy')
    if (frame.step && active) this.audio.step()
    if (active) this.footDust(dt, frame.skid, frame.landed)

    if (this.bannerT > 0) this.bannerT -= dt
    this.hitMarker = Math.max(0, this.hitMarker - dt)
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8)
    this.rig.setDamage(this.damageFlash * (this.hp < 35 ? 1 : 0.6))
    this.feed.forEach((f) => (f.ttl -= dt))
    this.feed = this.feed.filter((f) => f.ttl > 0)

    const def = WEAPONS[this.weapon]
    const speedKick = Math.min(1, this.player.speed / 5.4) * 2.6
    const targetFov = this.scoped ? def.adsFov : 78 + speedKick
    this.rig.setFov(cam.fov + (targetFov - cam.fov) * Math.min(1, dt * 14))
    const moving = this.scoped ? 0 : Math.min(1, this.player.speed / 5.4)
    this.rig.setBlur(moving * 0.014, this.vmKick)
    this.emitAmbient(dt)

    if (active) {
      this.fireCd = Math.max(0, this.fireCd - dt)
      this.bloom = Math.max(0, this.bloom - dt * 0.05)
      if (this.reloadT > 0) {
        this.reloadT -= dt
        if (this.reloadT <= 0) {
          const a = this.ammo[this.weapon]
          const take = Math.min(def.mag - a.mag, a.reserve)
          a.mag += take
          a.reserve -= take
        }
      }
      if (alive && this.phase === 'live' && !this.pvp?.ended && (this.triggerPulled || (this.triggerDown && def.auto))) {
        this.tryFire()
        this.triggerPulled = false
      }
      if (this.pvp) {
        this.stepPvp(dt)
      } else if (this.phase === 'live') {
        this.roundClock += dt
        this.updateBots(dt)
        const aliveBots = this.bots.filter((b) => b.alive).length
        if (aliveBots === 0) this.endRound(true)
        else if (this.hp <= 0 || this.roundClock >= MATCH.roundSeconds) this.endRound(false)
      } else if (this.phase === 'roundEnd') {
        this.updateBots(dt)
        this.endTimer -= dt
        if (this.endTimer <= 0) {
          this.round += 1
          if (this.round >= MATCH.rounds) this.endMatch()
          else this.beginRound()
        }
      }
    }
    this.fx.viewer = cam.position
    this.fx.update(dt)
    this.animateViewModel(dt)
  }

  /** Turn rate follows the cursor's offset from the screen center. */
  private softLook(dt: number) {
    const dz = (v: number) => (Math.abs(v) < 0.9 ? 0 : (v - Math.sign(v) * 0.9) / 0.1)
    this.player.look(dz(this.aimX) * 1100 * dt, dz(this.aimY) * 500 * dt, this.lookSens())
  }

  private updateBots(dt: number) {
    const ctx: BotContext = {
      playerFeet: this.player.pos,
      playerEye: this.player.eye(this.tmpV),
      playerSpeed: this.player.speed,
      playerAlive: this.hp > 0 && this.phase === 'live',
      colliders: this.world.colliders,
      waypoints: this.world.waypoints,
      nav: this.nav,
      squad: this.squad,
      bots: this.bots,
      time: this.roundClock,
      onShot: (bot, hit, dmg, from, to) => {
        this.fx.tracer(from, to, '#ffb070')
        this.audio.botShot(bot.pos.distanceTo(this.player.pos))
        this.fx.botFlash(from)
        this.fx.soundWave(from, to.clone().sub(from).normalize(), 0.6)
        if (hit) this.hurt(dmg, bot)
      },
    }
    for (const b of this.bots) {
      b.update(dt, ctx)
      if (!b.alive && b.consumeLanded()) this.fx.dust(b.pos.clone().setY(0.05), 8, 1.2)
    }
    if (this.phase === 'live' && this.roundClock > 14) {
      for (const b of this.bots) if (b.alive && (b.state === 'patrol' || b.state === 'hold') && Math.random() < dt * 0.15) b.hear(this.player.pos)
    }
  }

  private hurt(dmg: number, from: Bot) {
    if (this.hp <= 0) return
    const absorbed = this.armor > 0 ? dmg * 0.5 : 0
    this.armor = Math.max(0, this.armor - absorbed)
    this.hp -= dmg - absorbed
    this.takeHit(from.pos, Math.max(0, this.hp), dmg)
  }

  /** First-person hit feedback: direction arc, camera jolt away from the shooter, impact sound. */
  private takeHit(from: THREE.Vector3 | null, hpAfter: number, dmg: number) {
    this.damageFlash = 1
    this.hurtPulse += 1
    this.audio.hurt(hpAfter)
    if (!from) return
    const dx = from.x - this.player.pos.x
    const dz = from.z - this.player.pos.z
    const fx = -Math.sin(this.player.yaw)
    const fz = -Math.cos(this.player.yaw)
    const a = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz)
    this.damageDir = a
    // jolt away from where the shot came from: a front hit kicks the view up, a hit from the right pushes it left
    const k = Math.min(1, 0.45 + dmg / 40)
    this.player.shake(Math.sin(a) * 0.022 * k, Math.cos(a) * 0.016 * k, Math.sin(a) * 0.03 * k)
  }

  /** Cyan spark burst and flash at the entry point, voxel blood spraying out along the shot. */
  private bodyHit(hit: THREE.Vector3, dir: THREE.Vector3, head: boolean) {
    this.fx.impact(hit, dir.clone().negate(), ['#8B0000', '#A30000'])
    this.fx.blood(hit, dir, head)
  }

  private refillAmmo(reserveMul = 1) {
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id]
      this.ammo[id] = { mag: def.mag, reserve: def.reserve * reserveMul }
    }
  }

  private pushFeed(text: string, hs: boolean) {
    this.feed.push({ id: this.feedId++, text, hs, ttl: 4 })
    if (this.feed.length > 4) this.feed.shift()
  }

  private stepPvp(dt: number) {
    if (!this.pvp) return
    const cam = this.rig.camera
    this.pvp.remotes.listener.copy(cam.position)
    const alive = this.hp > 0
    this.pvp.update(
      dt,
      alive
        ? {
            x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z, yaw: this.player.yaw, pitch: this.player.pitch,
            w: this.weapon, mv: this.player.speed, ads: this.scoped,
          }
        : null,
    )
    if (!alive) {
      cam.position.y = this.player.pos.y + 0.45
      cam.rotation.z = 0.5
    }
  }

  private pvpDamaged(from: THREE.Vector3 | null) {
    this.takeHit(from, this.hp, 25)
  }

  private pvpRespawn(spawn: [number, number]) {
    this.player.reset(new THREE.Vector3(spawn[0], 0, spawn[1]), Math.atan2(spawn[0], spawn[1]))
    this.hp = 100
    this.refillAmmo(3)
    this.reloadT = 0
    this.scoped = false
  }

  private footDust(dt: number, skid: boolean, landed: number) {
    this.dustT -= dt
    this.runDustT -= dt
    const feet = this.tmpV.copy(this.player.pos)
    feet.y += 0.03
    if (skid && this.dustT <= 0) {
      this.fx.dust(feet.clone(), 6, 1.1)
      this.dustT = 0.1
    }
    if (landed) this.fx.dust(feet.clone(), 9, Math.min(1.6, landed / 5))
    if (this.player.onGround && this.player.speed > 3.5 && this.runDustT <= 0) {
      this.fx.dust(feet.clone(), 1, 0.45)
      this.runDustT = 0.17
    }
  }

  /** Slow haze drifting from the hot zones, and barrel smoke curling after a shot. */
  private emitAmbient(dt: number) {
    this.hazeT -= dt
    if (this.hazeT <= 0) {
      this.hazeT = 0.9
      for (const src of this.world.hazeSources) {
        const p = src.clone()
        p.x += (Math.random() - 0.5) * 3
        p.z += (Math.random() - 0.5) * 3
        this.fx.puff(p, new THREE.Vector3(0.25, 0.25, 0.1), 1.6, 5.2, 6, '#8f939c', 0.16)
      }
    }
    if (this.smokeT > 0) {
      this.smokeT -= dt
      this.smokeTick -= dt
      const vm = this.viewModels.get(this.weapon)
      if (vm && this.smokeTick <= 0 && !this.scoped) {
        this.smokeTick = 0.16
        const m = new THREE.Vector3()
        vm.muzzle.getWorldPosition(m)
        const fwd = this.rig.camera.getWorldDirection(this.tmpDir).clone()
        this.fx.gunSmoke(m.addScaledVector(fwd, 0.5), fwd)
      }
    }
  }

  private animateViewModel(dt: number) {
    const vm = this.viewModels.get(this.weapon)
    if (!vm) return
    const def = WEAPONS[this.weapon]
    vm.group.visible = !(this.scoped && def.scoped)
    this.adsT += ((this.scoped && !def.scoped ? 1 : 0) - this.adsT) * Math.min(1, dt * 12)
    const ads = this.adsT
    this.player.rollScale = 1 - ads
    this.vmKick = Math.max(0, this.vmKick - dt * 7)
    this.drawT = Math.max(0, this.drawT - dt * 4)
    const moving = this.player.onGround ? Math.min(1, this.player.speed / 5.4) * (1 - ads) : 0
    const bob = this.player.bobPhase
    const reload = this.reloadT > 0 ? Math.sin((1 - this.reloadT / this.reloadTotal) * Math.PI) : 0
    const baseZ = def.scoped ? -0.3 : -0.4
    const k = this.vmKick * this.vmKick
    vm.group.position.set(
      0.2 * (1 - ads) + (Math.cos(bob) * 0.008 * moving - this.player.lean * 0.012) * (1 - ads),
      -0.21 * (1 - ads) - vm.adsY * ads + Math.abs(Math.sin(bob)) * 0.012 * moving - this.drawT * 0.35 - reload * 0.18,
      baseZ + k * 0.13 * (1 - ads * 0.5),
    )
    vm.group.rotation.set(
      k * 0.2 * (1 - ads * 0.6) + reload * 0.7,
      -0.04 * (1 - ads) + reload * 0.2,
      reload * -0.25 + k * 0.035 * (1 - ads),
    )
  }
}
