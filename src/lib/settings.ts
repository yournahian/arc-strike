import { useSyncExternalStore } from 'react'

export type CrosshairColor = '#39ff88' | '#38bdf8' | '#f59e0b' | '#ffffff'

export interface Settings {
  /** CS2-style multiplier on hip-fire look speed (1.0 = standard m_yaw 0.022°). */
  mouse: number
  /** CS2 zoom_sensitivity_ratio applied while aiming down sights. */
  zoom: number
  /** Field of view in degrees (75-110, default 90). */
  fov: number
  /** Music volume from 0 (off) to 1. */
  music: number
  /** Crosshair color preset. */
  crosshairColor: CrosshairColor
}

/** Radians of turn per pixel of mouse travel at a mouse sensitivity of 1.0 (matches CS2 m_yaw 0.022°). */
export const RADIANS_PER_PIXEL = 0.0022

const KEY = 'arc-strike-settings'
const DEFAULTS: Settings = { mouse: 1, zoom: 1, fov: 90, music: 0.5, crosshairColor: '#39ff88' }
const VALID_COLORS = new Set<string>(['#39ff88', '#38bdf8', '#f59e0b', '#ffffff'])

function load(): Settings {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return DEFAULTS
    const p = JSON.parse(raw) as Partial<Settings>
    const clamp = (v: unknown, lo: number, hi: number, d: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d
    const color =
      typeof p.crosshairColor === 'string' && VALID_COLORS.has(p.crosshairColor)
        ? (p.crosshairColor as CrosshairColor)
        : DEFAULTS.crosshairColor
    return {
      mouse: clamp(p.mouse, 0.1, 4, 1),
      zoom: clamp(p.zoom, 0.2, 2, 1),
      fov: clamp(p.fov, 75, 110, 90),
      music: clamp(p.music, 0, 1, 0.5),
      crosshairColor: color,
    }
  } catch {
    return DEFAULTS
  }
}

let current = load()
const listeners = new Set<() => void>()

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // storage can be unavailable in embedded previews; the in-memory value still applies
  }
  listeners.forEach((l) => l())
}

export function resetSettings() {
  updateSettings(DEFAULTS)
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
  )
}
