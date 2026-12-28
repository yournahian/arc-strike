import { useState } from 'react'
import { Heart, LogOut, Shield, SlidersHorizontal } from 'lucide-react'
import { WEAPONS, WEAPON_ORDER, type Snapshot } from '@/game/types'
import { DamageFX } from './DamageFX'
import { LockPulse } from './LockPulse'
import { OpticOverlay } from './OpticOverlay'
import { PvpHud } from './PvpHud'
import { SettingsPanel } from './SettingsPanel'

function fmt(sec: number) {
  const s = Math.ceil(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function Bar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-1.5 w-32 overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full transition-[width] duration-150" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  )
}

export function Hud({ snap, onResume, onLeave }: { snap: Snapshot; onResume: () => void; onLeave: () => void }) {
  const def = WEAPONS[snap.weapon]
  const [showSettings, setShowSettings] = useState(false)
  const low = snap.ammo <= Math.ceil(def.mag * 0.25)
  const live = snap.phase === 'live' || snap.phase === 'roundEnd'

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none">
      <LockPulse pulse={snap.lockPulse} />

      {live && snap.ads && snap.optic !== 'none' && <OpticOverlay optic={snap.optic} />}

      {live && !(snap.ads && snap.optic !== 'none') && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div key={snap.hurtPulse} className={`relative h-8 w-8 ${snap.hurtPulse > 0 ? 'crosshair-jolt' : ''}`}>
            <span className="absolute left-1/2 top-0 h-2.5 w-0.5 -translate-x-1/2 bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.8)]" />
            <span className="absolute bottom-0 left-1/2 h-2.5 w-0.5 -translate-x-1/2 bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.8)]" />
            <span className="absolute left-0 top-1/2 h-0.5 w-2.5 -translate-y-1/2 bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.8)]" />
            <span className="absolute right-0 top-1/2 h-0.5 w-2.5 -translate-y-1/2 bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.8)]" />
          </div>
        </div>
      )}

      {snap.hitMarker > 0 && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ opacity: Math.min(1, snap.hitMarker * 6) }}>
          <svg width="30" height="30" viewBox="0 0 30 30" stroke={snap.headMarker ? '#ffd35c' : '#ffffff'} strokeWidth="2.4" strokeLinecap="round">
            <path d="M6 6l6 6M24 6l-6 6M6 24l6-6M24 24l-6-6" />
          </svg>
        </div>
      )}

      <DamageFX flash={snap.damageFlash} dir={snap.damageDir} pulse={snap.hurtPulse} hp={snap.hp} />

      {live && (
        <>
          {!snap.pvp && (
          <div className="absolute left-1/2 top-4 -translate-x-1/2">
            <div className="glass flex items-center gap-5 rounded-2xl px-5 py-2.5">
              <div className="text-center">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Round</p>
                <p className="display text-lg font-semibold tabular-nums">{snap.round}/{snap.totalRounds}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Time</p>
                <p className={`display text-2xl font-semibold tabular-nums ${snap.timer < 15 ? 'text-[var(--danger)]' : ''}`}>{fmt(snap.timer)}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Hostiles</p>
                <div className="mt-1.5 flex gap-1.5">
                  {Array.from({ length: snap.botsTotal }, (_, i) => (
                    <span key={i} className={`h-2.5 w-2.5 rounded-full ${i < snap.botsAlive ? 'bg-[#ff9a4d]' : 'bg-white/15'}`} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          )}

          <div className="absolute right-4 top-4 flex flex-col items-end gap-1.5">
            <div className="glass rounded-xl px-3 py-1.5 text-right">
              <p className="mono text-xs tabular-nums text-[var(--subtle)]">{snap.fps} fps</p>
            </div>
            {snap.feed.map((f) => (
              <div key={f.id} className="glass rounded-xl px-3 py-1.5 text-sm">
                {f.text}
                {f.hs && <span className="ml-2 font-semibold text-[#ffd35c]">headshot</span>}
              </div>
            ))}
          </div>

          {!snap.pvp && (
            <p className="absolute left-4 top-4 rounded-full bg-black/35 px-3 py-1 text-[11px] text-[var(--muted)] backdrop-blur">
              <span className="mono text-[var(--ink-2)]">Esc</span> menu and return to lobby
            </p>
          )}

          <div className="absolute bottom-5 left-5 flex items-end gap-4">
            <div className="glass rounded-2xl px-4 py-3">
              <div className="flex items-center gap-2">
                <Heart size={18} className="text-[var(--danger)]" />
                <span className="display w-12 text-3xl font-semibold tabular-nums">{snap.hp}</span>
                <div className="space-y-2">
                  <Bar value={snap.hp} color={snap.hp < 35 ? '#e86d7a' : '#8dd89f'} />
                  <Bar value={snap.armor} color="#acc6e9" />
                </div>
                <Shield size={16} className="text-[var(--accent)]" />
              </div>
            </div>
            {!snap.pvp && (
              <div className="glass rounded-2xl px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Cash</p>
                <p className="display text-xl font-semibold tabular-nums text-[var(--accent)]">${snap.money}</p>
              </div>
            )}
          </div>

          <div className="absolute bottom-16 right-5 flex flex-col items-end gap-2">
            <div className="flex gap-1.5">
              {WEAPON_ORDER.map((id) => {
                const w = WEAPONS[id]
                const owned = snap.owned.includes(id)
                return (
                  <div
                    key={id}
                    className={`mono flex h-9 min-w-[64px] items-center justify-center rounded-lg border px-2 text-xs ${
                      id === snap.weapon ? 'border-[var(--accent)] bg-white/15 text-[var(--ink)]' : owned ? 'border-white/15 bg-white/5 text-[var(--muted)]' : 'border-transparent text-white/20'
                    }`}
                  >
                    {w.slot} {w.name}
                  </div>
                )
              })}
            </div>
            <div className="glass rounded-2xl px-5 py-3 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">{def.name}</p>
              <p className="display text-4xl font-semibold tabular-nums">
                <span className={low ? 'text-[var(--danger)]' : ''}>{snap.reloading ? '--' : snap.ammo}</span>
                <span className="text-xl text-[var(--subtle)]"> / {snap.reserve}</span>
              </p>
              {snap.reloading && <p className="text-xs text-[var(--accent)]">Reloading</p>}
              {!snap.reloading && snap.ammo === 0 && snap.reserve > 0 && <p className="text-xs text-[var(--accent)]">Press R</p>}
            </div>
          </div>
        </>
      )}

      {live && snap.softAim && !snap.paused && (
        <p className="absolute bottom-3 left-1/2 max-w-[min(90vw,640px)] -translate-x-1/2 rounded-2xl bg-black/50 px-4 py-2 text-center text-xs text-[var(--muted)]">
          Preview limit: virtual mouse lock. Push the mouse to a screen edge to keep turning. Esc pauses.
        </p>
      )}

      {snap.pvp && <PvpHud snap={snap.pvp} onLeave={onLeave} />}

      {snap.banner && (
        <div className="absolute left-1/2 top-[22%] -translate-x-1/2 text-center">
          <p className="display text-4xl font-semibold tracking-tight drop-shadow-[0_2px_18px_rgba(13,27,47,0.8)] md:text-5xl">{snap.banner}</p>
          <div className="spectral mx-auto mt-3 h-[3px] w-40 rounded-full" />
        </div>
      )}

      {snap.paused && (
        <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-[#0d1b2f]/60 p-4 backdrop-blur-sm">
          {showSettings ? (
            <SettingsPanel onClose={() => setShowSettings(false)} />
          ) : (
            <>
              <button type="button" onClick={onResume} className="glass rounded-3xl px-10 py-8 text-center transition-transform hover:scale-[1.02]">
                <p className="display text-3xl font-semibold">Paused</p>
                <p className="mt-1 text-sm text-[var(--muted)]">Click to resume. The round clock is stopped.</p>
              </button>
              <button type="button" onClick={() => setShowSettings(true)} className="btn-ghost flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm">
                <SlidersHorizontal size={16} /> Sensitivity
              </button>
              <button type="button" onClick={onLeave} className="btn-ghost flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm">
                <LogOut size={16} /> {snap.pvp ? 'Leave match' : 'Return to lobby'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
