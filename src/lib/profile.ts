import { useSyncExternalStore } from 'react'
import { computeScore } from '@/game/scoring'
import type { MatchReport } from '@/game/types'

/** Stats saved in this browser for a wallet. The wallet address is the player's username. */
export interface ProfileStats {
  botMatches: number
  botVictories: number
  kills: number
  headshots: number
  bestScore: number
  onlineMatches: number
  onlineWins: number
  onlineKills: number
}

const EMPTY: ProfileStats = { botMatches: 0, botVictories: 0, kills: 0, headshots: 0, bestScore: 0, onlineMatches: 0, onlineWins: 0, onlineKills: 0 }
const KEY = 'arc-strike-profiles'

/** Shortened wallet address, used as the in-game username everywhere. */
export const usernameFor = (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`

function load(): Record<string, ProfileStats> {
  try {
    const raw = window.localStorage.getItem(KEY)
    return raw ? { ...(JSON.parse(raw) as Record<string, ProfileStats>) } : {}
  } catch {
    return {}
  }
}

let store = load()
const listeners = new Set<() => void>()

function update(address: string, patch: (p: ProfileStats) => ProfileStats) {
  const key = address.toLowerCase()
  store = { ...store, [key]: patch({ ...EMPTY, ...store[key] }) }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    // storage can be unavailable in embedded previews; stats still update for this session
  }
  listeners.forEach((l) => l())
}

export function recordBotMatch(address: string | undefined, report: MatchReport) {
  if (!address) return
  const kills = report.rounds.reduce((n, r) => n + r.kills.length, 0)
  const heads = report.rounds.reduce((n, r) => n + r.kills.filter((k) => k.hs).length, 0)
  const won = report.rounds.filter((r) => r.won).length
  const score = computeScore(report)
  update(address, (p) => ({
    ...p,
    botMatches: p.botMatches + 1,
    botVictories: p.botVictories + (won >= 3 ? 1 : 0),
    kills: p.kills + kills,
    headshots: p.headshots + heads,
    bestScore: Math.max(p.bestScore, score),
  }))
}

export function recordOnlineMatch(address: string | undefined, kills: number, won: boolean) {
  if (!address) return
  update(address, (p) => ({
    ...p,
    onlineMatches: p.onlineMatches + 1,
    onlineWins: p.onlineWins + (won ? 1 : 0),
    onlineKills: p.onlineKills + kills,
    kills: p.kills + kills,
  }))
}

/** Stats for a connected wallet, or null when no wallet is connected. */
export function useProfile(address: string | undefined): ProfileStats | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => (address ? store[address.toLowerCase()] ?? EMPTY : null),
  )
}
