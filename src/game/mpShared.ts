import type { WeaponId } from './types'

/** Rules and wire protocol shared by the browser client and the multiplayer server. */
export const MP = {
  maxPlayers: 8,
  killLimit: 15,
  matchSeconds: 300,
  respawnMs: 3000,
  intermissionMs: 9000,
  stateHz: 20,
  maxHitRange: 160,
} as const

/** Free spots on the arena floor (x, z) used for spawning. */
export const SPAWNS: [number, number][] = [
  [0, 27], [-21, -21], [21, -21], [0, -25], [-10, -20], [10, -20], [-28, -4], [28, -4], [0, -8], [-5, -18],
]

export interface PlayerState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  w: WeaponId
  /** Horizontal speed, used to animate legs. */
  mv: number
  ads: boolean
}

export interface ScoreRow {
  id: string
  name: string
  kills: number
  deaths: number
}

type Vec3 = [number, number, number]

/** A wallet's proof that it controls an address: a signature over wagerAuthMessage(address, ts). */
export interface WagerAuth {
  address: string
  ts: number
  signature: string
}

export const WAGER_AUTH_WINDOW_MS = 5 * 60 * 1000

export function wagerAuthMessage(address: string, ts: number): string {
  return `Arc Strike wager sign-in\nAddress: ${address.toLowerCase()}\nTime: ${ts}`
}

/** Wager details the server shares with everyone in a staked room. */
export interface WagerInfo {
  /** Onchain room id (bytes32) from ArcStrikeWagers. */
  roomId: string
  /** Stake per player in raw USDC (6 decimals). */
  stake: string
  maxPlayers: number
  /** Players whose deposit the server has confirmed. */
  funded: number
  started: boolean
  /** True for the receiving player once their deposit is confirmed. */
  you: boolean
}

export type ClientMsg =
  | { t: 'global'; name: string }
  | { t: 'create'; name: string; wager?: { auth: WagerAuth; salt: string; stake: string; maxPlayers: number } }
  | { t: 'join'; name: string; code: string; auth?: WagerAuth }
  | { t: 'funded' }
  | { t: 'state'; s: PlayerState }
  | { t: 'shot'; w: WeaponId; from: Vec3; to: Vec3 }
  | { t: 'hit'; target: string; head: boolean; w: WeaponId }

export type ServerMsg =
  | {
      t: 'welcome'
      id: string
      code: string
      global: boolean
      players: { id: string; name: string; s: PlayerState | null; alive: boolean }[]
      scores: ScoreRow[]
      endsAt: number
      spawn: [number, number]
      wager?: WagerInfo
    }
  | { t: 'joined'; id: string; name: string }
  | { t: 'left'; id: string }
  | { t: 'state'; id: string; s: PlayerState }
  | { t: 'shot'; id: string; w: WeaponId; from: Vec3; to: Vec3 }
  | { t: 'hp'; hp: number; from: string }
  | { t: 'kill'; killer: string; victim: string; head: boolean; w: WeaponId }
  | { t: 'respawn'; id: string; spawn: [number, number] }
  | { t: 'scores'; scores: ScoreRow[]; endsAt: number }
  | { t: 'matchEnd'; scores: ScoreRow[]; winner: string; nextAt: number }
  | { t: 'matchStart'; scores: ScoreRow[]; endsAt: number }
  | { t: 'wagerStatus'; funded: number; maxPlayers: number; started: boolean; endsAt: number }
  | { t: 'wagerResult'; roomId: string; winner: string; draw: boolean; signature: string }
  | { t: 'error'; message: string; needAuth?: boolean }

export function cleanName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) : ''
  return s || `Operator-${Math.floor(1000 + Math.random() * 9000)}`
}
