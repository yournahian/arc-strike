export type WeaponId = 'p9' | 'mpz' | 'ar47' | 'longarc'

export interface WeaponDef {
  id: WeaponId
  name: string
  slot: number
  price: number
  damage: number
  headMul: number
  rpm: number
  mag: number
  reserve: number
  reloadSec: number
  spread: number
  moveSpread: number
  recoil: number
  auto: boolean
  scoped: boolean
  optic: 'none' | 'holo' | 'sniper'
  /** Field of view while aiming down sights. */
  adsFov: number
  blurb: string
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  p9: {
    id: 'p9', name: 'P9 Arc', slot: 1, price: 0, damage: 26, headMul: 3.2, rpm: 380,
    mag: 12, reserve: 48, reloadSec: 1.5, spread: 0.004, moveSpread: 0.03, recoil: 0.012,
    auto: false, scoped: false, optic: 'none', adsFov: 68, blurb: 'Reliable sidearm',
  },
  mpz: {
    id: 'mpz', name: 'MPZ-9', slot: 2, price: 1200, damage: 20, headMul: 3, rpm: 780,
    mag: 30, reserve: 120, reloadSec: 1.9, spread: 0.009, moveSpread: 0.035, recoil: 0.008,
    auto: true, scoped: false, optic: 'holo', adsFov: 60, blurb: 'Fast and forgiving',
  },
  ar47: {
    id: 'ar47', name: 'AR-47', slot: 3, price: 2700, damage: 33, headMul: 4, rpm: 600,
    mag: 30, reserve: 90, reloadSec: 2.3, spread: 0.007, moveSpread: 0.045, recoil: 0.014,
    auto: true, scoped: false, optic: 'holo', adsFov: 56, blurb: 'One-tap heads',
  },
  longarc: {
    id: 'longarc', name: 'Longarc', slot: 4, price: 4750, damage: 118, headMul: 2, rpm: 42,
    mag: 5, reserve: 20, reloadSec: 3.1, spread: 0.0005, moveSpread: 0.12, recoil: 0.05,
    auto: false, scoped: true, optic: 'sniper', adsFov: 22, blurb: 'Scoped one-shot',
  },
}

export const WEAPON_ORDER: WeaponId[] = ['p9', 'mpz', 'ar47', 'longarc']

export const MATCH = {
  rounds: 5,
  botsPerRound: [2, 3, 3, 4, 4],
  roundSeconds: 80,
  buySeconds: 12,
  startMoney: 2000,
  killReward: 400,
  winBonus: 2500,
  lossBonus: 1000,
  armorPrice: 650,
  winRounds: 3,
} as const

export interface KillEvent {
  /** milliseconds since round start */
  t: number
  hs: boolean
}

export interface RoundReport {
  won: boolean
  durMs: number
  bots: number
  kills: KillEvent[]
}

export interface MatchReport {
  rounds: RoundReport[]
  durationMs: number
}

import type { ScoreRow } from './mpShared'

export interface PvpWagerSnapshot {
  roomId: string
  /** Stake per player in raw USDC (6 decimals). */
  stake: string
  maxPlayers: number
  funded: number
  started: boolean
  /** The signed result once the match is over; anyone can submit it to the escrow. */
  result: { winner: string; draw: boolean; signature: string } | null
}

export interface PvpSnapshot {
  wager: PvpWagerSnapshot | null
  code: string
  global: boolean
  myId: string
  myName: string
  scores: ScoreRow[]
  secondsLeft: number
  killLimit: number
  ended: boolean
  winnerName: string
  winnerIsMe: boolean
  nextIn: number
  dead: boolean
  killedBy: string
  respawnIn: number
}

export type Phase = 'idle' | 'buy' | 'live' | 'roundEnd' | 'matchEnd'

export interface Snapshot {
  phase: Phase
  paused: boolean
  softAim: boolean
  /** Increments every time the cursor locks into the game view. */
  lockPulse: number
  round: number
  totalRounds: number
  timer: number
  hp: number
  armor: number
  money: number
  weapon: WeaponId
  owned: WeaponId[]
  ammo: number
  reserve: number
  reloading: boolean
  botsAlive: number
  botsTotal: number
  kills: number
  headshots: number
  roundsWon: number
  scoped: boolean
  ads: boolean
  optic: 'none' | 'holo' | 'sniper'
  hitMarker: number
  headMarker: boolean
  damageFlash: number
  damageDir: number
  /** Counts every hit on the local player so the interface can replay its feedback. */
  hurtPulse: number
  feed: { id: number; text: string; hs: boolean }[]
  banner: string
  fps: number
  report: MatchReport | null
  pvp: PvpSnapshot | null
}
