import type { WeaponId } from '@/game/types'

/** ERC-1155 id of the season pass for season N is PASS_BASE + N; cosmetics use ids below this. */
export const PASS_BASE = 1_000_000
/** The product season the pass belongs to (not the hourly prize-pool season). */
export const PASS_SEASON = 1

export type ItemSlot = 'weapon' | 'outfit' | 'pass'

export interface CatalogItem {
  /** ERC-1155 token id. */
  id: number
  name: string
  slot: ItemSlot
  /** Price in USDC as a decimal string. Empty for items that come with the season pass. */
  price: string
  /** 0 means unlimited. */
  maxSupply: number
  /** Main colour the item applies. */
  tint: string
  /** Accent / glow colour. */
  accent: string
  /** Which weapon a weapon skin applies to. */
  weapon?: WeaponId | 'all'
  /** Unlocked for free while the owner holds the season pass. */
  passOnly?: boolean
  blurb: string
}

export const CATALOG: CatalogItem[] = [
  { id: 1, name: 'Arctic White', slot: 'weapon', price: '1.50', maxSupply: 0, tint: '#dfe8f2', accent: '#acc6e9', weapon: 'all', blurb: 'Frosted white finish on every weapon.' },
  { id: 2, name: 'Neon Edge', slot: 'weapon', price: '2.50', maxSupply: 0, tint: '#1a2b24', accent: '#39ff88', weapon: 'all', blurb: 'Matte black with glowing green edges.' },
  { id: 3, name: 'Gold Standard', slot: 'weapon', price: '5.00', maxSupply: 500, tint: '#d9b24c', accent: '#fff0b0', weapon: 'ar47', blurb: 'Limited run of 500. Solid gold AR-47.' },
  { id: 4, name: 'Crimson Longarc', slot: 'weapon', price: '2.00', maxSupply: 0, tint: '#8b1a24', accent: '#ff5c6c', weapon: 'longarc', blurb: 'Blood red sniper rifle.' },
  { id: 10, name: 'Desert Operator', slot: 'outfit', price: '3.00', maxSupply: 0, tint: '#c8a46e', accent: '#e6cf9f', blurb: 'Sand fatigues for the lobby operator.' },
  { id: 11, name: 'Midnight Operator', slot: 'outfit', price: '3.00', maxSupply: 0, tint: '#47556f', accent: '#8fb4ff', blurb: 'Dark navy night-ops fatigues.' },
  { id: 12, name: 'Arc Spectral', slot: 'outfit', price: '', maxSupply: 0, tint: '#8fb4ff', accent: '#ffffff', passOnly: true, blurb: 'Season 1 exclusive. Free with the pass.' },
  { id: PASS_BASE + PASS_SEASON, name: 'Season 1 Pass', slot: 'pass', price: '4.99', maxSupply: 0, tint: '#8fb4ff', accent: '#39ff88', blurb: 'Unlocks the Arc Spectral outfit and a Pass badge on your profile.' },
]

export const itemById = (id: number) => CATALOG.find((i) => i.id === id)
export const PASS_ITEM_ID = PASS_BASE + PASS_SEASON
