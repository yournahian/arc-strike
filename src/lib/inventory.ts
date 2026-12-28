import { useSyncExternalStore } from 'react'

/** What the player has equipped. 0 means the default look. Saved in this browser per wallet. */
export interface Equipped {
  weaponSkin: number
  outfit: number
}

const NONE: Equipped = { weaponSkin: 0, outfit: 0 }
const KEY = 'arc-strike-equipped'

function load(): Record<string, Equipped> {
  try {
    const raw = window.localStorage.getItem(KEY)
    return raw ? { ...(JSON.parse(raw) as Record<string, Equipped>) } : {}
  } catch {
    return {}
  }
}

let store = load()
const listeners = new Set<() => void>()

export function setEquipped(address: string, patch: Partial<Equipped>) {
  const key = address.toLowerCase()
  store = { ...store, [key]: { ...NONE, ...store[key], ...patch } }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    // storage can be unavailable in embedded previews; the choice still applies for this session
  }
  listeners.forEach((l) => l())
}

export function useEquipped(address: string | undefined): Equipped {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => (address ? store[address.toLowerCase()] ?? NONE : NONE),
  )
}
