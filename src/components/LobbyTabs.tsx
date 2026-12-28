import { useState } from 'react'
import { Check, Eye, Shield, Target, Zap } from 'lucide-react'
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '@/game/types'
import { CHARACTERS, type CharacterDef } from '@/lib/charactersRegistry'
import { ProfileCard } from './ProfileCard'

const PANEL = 'tac-panel rounded-2xl p-4'

const WEAPON_SKINS: Record<WeaponId, { id: string; name: string; rarity: string; swatch: string; accent: string }[]> = {
  pistol: [
    { id: 'stock', name: 'Slate Standard', rarity: 'COMMON', swatch: '#334155', accent: '#94a3b8' },
    { id: 'cobalt', name: 'Cobalt Arc', rarity: 'RARE', swatch: '#1d4ed8', accent: '#38bdf8' },
    { id: 'gold', name: 'Gold Carbon', rarity: 'LEGENDARY', swatch: '#b45309', accent: '#fbbf24' },
  ],
  smg: [
    { id: 'stock', name: 'Gunmetal Ops', rarity: 'COMMON', swatch: '#27272a', accent: '#94a3b8' },
    { id: 'emerald', name: 'Arc Strike', rarity: 'EPIC', swatch: '#047857', accent: '#39ff88' },
    { id: 'crimson', name: 'Redline', rarity: 'LEGENDARY', swatch: '#991b1b', accent: '#fb7185' },
  ],
  rifle: [
    { id: 'stock', name: 'Carbon Matte', rarity: 'COMMON', swatch: '#1e293b', accent: '#94a3b8' },
    { id: 'amber', name: 'Desert Amber', rarity: 'EPIC', swatch: '#92400e', accent: '#f59e0b' },
    { id: 'cyber', name: 'Neon Phantom', rarity: 'LEGENDARY', swatch: '#0f766e', accent: '#2dd4bf' },
  ],
  sniper: [
    { id: 'stock', name: 'Olive Slate', rarity: 'COMMON', swatch: '#3f4f3c', accent: '#a3e635' },
    { id: 'arctic', name: 'Arctic Wolf', rarity: 'EPIC', swatch: '#cbd5e1', accent: '#38bdf8' },
    { id: 'obsidian', name: 'Black Gold', rarity: 'LEGENDARY', swatch: '#18181b', accent: '#fbbf24' },
  ],
}

function WeaponSilhouette({ id, bodyColor, accent }: { id: WeaponId; bodyColor: string; accent: string }) {
  if (id === 'pistol') {
    return (
      <svg viewBox="0 0 180 64" className="h-14 w-full" aria-hidden="true">
        <rect x="44" y="16" width="84" height="15" rx="2" fill={bodyColor} stroke={accent} strokeWidth="1.5" />
        <rect x="128" y="20" width="12" height="7" rx="1" fill={accent} />
        <path d="M52 31 L66 31 L60 56 L46 56 Z" fill={bodyColor} stroke={accent} strokeWidth="1.2" />
        <rect x="66" y="31" width="18" height="6" rx="1" fill="#0f172a" stroke={accent} strokeWidth="1" />
      </svg>
    )
  }
  if (id === 'smg') {
    return (
      <svg viewBox="0 0 180 64" className="h-14 w-full" aria-hidden="true">
        <rect x="18" y="24" width="22" height="14" rx="2" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
        <rect x="40" y="18" width="88" height="18" rx="3" fill={bodyColor} stroke={accent} strokeWidth="1.5" />
        <rect x="128" y="22" width="32" height="8" rx="2" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
        <rect x="64" y="12" width="22" height="6" rx="1" fill={accent} />
        <path d="M84 36 L94 36 L90 58 L80 58 Z" fill={bodyColor} stroke={accent} strokeWidth="1.2" />
        <rect x="112" y="36" width="8" height="16" rx="1" fill="#0f172a" stroke={accent} strokeWidth="1" />
      </svg>
    )
  }
  if (id === 'sniper') {
    return (
      <svg viewBox="0 0 180 64" className="h-14 w-full" aria-hidden="true">
        <rect x="8" y="22" width="36" height="16" rx="2" fill={bodyColor} stroke={accent} strokeWidth="1.3" />
        <rect x="44" y="24" width="70" height="11" rx="2" fill={bodyColor} stroke={accent} strokeWidth="1.5" />
        <rect x="114" y="27" width="58" height="5" rx="1" fill={accent} />
        <rect x="58" y="10" width="46" height="10" rx="3" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
        <path d="M62 35 L72 35 L68 52 L58 52 Z" fill={bodyColor} stroke={accent} strokeWidth="1.2" />
        <rect x="126" y="32" width="4" height="16" rx="1" fill={accent} />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 180 64" className="h-14 w-full" aria-hidden="true">
      <rect x="10" y="22" width="28" height="15" rx="2" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
      <rect x="38" y="20" width="90" height="15" rx="2" fill={bodyColor} stroke={accent} strokeWidth="1.5" />
      <rect x="128" y="24" width="40" height="7" rx="2" fill="#0f172a" stroke={accent} strokeWidth="1.2" />
      <rect x="64" y="13" width="24" height="7" rx="1" fill={accent} />
      <path d="M88 35 L98 35 L104 56 L92 56 Z" fill={bodyColor} stroke={accent} strokeWidth="1.2" />
      <path d="M56 35 L64 35 L58 52 L50 52 Z" fill="#0f172a" stroke={accent} strokeWidth="1" />
    </svg>
  )
}

function Stat({ label, value, max, text, color = '#f59e0b' }: { label: string; value: number; max: number; text: string; color?: string }) {
  return (
    <div className="grid grid-cols-[72px_1fr_44px] items-center gap-2 text-xs">
      <span className="text-[10px] uppercase tracking-wider text-[var(--subtle)]">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-sm bg-white/10">
        <span className="block h-full rounded-sm transition-all" style={{ width: `${Math.min(100, (value / max) * 100)}%`, background: color }} />
      </span>
      <span className="mono text-right text-[11px] tabular-nums text-[var(--ink-2)]">{text}</span>
    </div>
  )
}

/** Weapon roster with interactive skin swatches, silhouette previews & stats. */
export function WeaponsTab({ onGallery }: { onGallery: () => void }) {
  const [selectedSkins, setSelectedSkins] = useState<Partial<Record<WeaponId, string>>>({})

  return (
    <div className="space-y-3">
      {WEAPON_ORDER.map((id) => {
        const w = WEAPONS[id]
        const skins = WEAPON_SKINS[id]
        const activeSkinId = selectedSkins[id] ?? skins[0].id
        const skin = skins.find((s) => s.id === activeSkinId) ?? skins[0]

        return (
          <article key={id} className={PANEL}>
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h3 className="display text-lg font-extrabold uppercase tracking-tight text-white">{w.name}</h3>
                <span className="mono text-[9px] font-bold uppercase tracking-widest" style={{ color: skin.accent }}>
                  {skin.name} • {skin.rarity}
                </span>
              </div>
              <span className="mono rounded bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-300">
                {w.price === 0 ? 'STARTER' : `$${w.price}`}
              </span>
            </div>

            {/* Weapon Skin Preview */}
            <div
              className="tac-clip-sm relative my-2.5 flex items-center justify-center border border-white/10 px-4 py-2"
              style={{
                background: `radial-gradient(circle at 50% 50%, ${skin.accent}24, rgba(9, 13, 20, 0.92) 72%)`,
              }}
            >
              <WeaponSilhouette id={id} bodyColor={skin.swatch} accent={skin.accent} />
            </div>

            {/* Skin Swatches */}
            <div className="mb-3 flex items-center gap-1.5">
              {skins.map((s) => {
                const picked = s.id === skin.id
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSkins((prev) => ({ ...prev, [id]: s.id }))}
                    title={`${s.name} (${s.rarity})`}
                    className={`flex h-6 items-center gap-1.5 rounded-md border px-2 text-[9px] font-bold uppercase tracking-wider transition-all ${
                      picked ? 'border-amber-400 bg-white/10 text-white' : 'border-white/10 bg-white/5 text-white/55 hover:border-white/30'
                    }`}
                  >
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.accent }} />
                    {s.name.split(' ')[0]}
                  </button>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <Stat label="Damage" value={w.damage} max={120} text={String(w.damage)} color={skin.accent} />
              <Stat label="Fire rate" value={w.rpm} max={800} text={`${w.rpm}`} color={skin.accent} />
              <Stat label="Magazine" value={w.mag} max={30} text={String(w.mag)} color={skin.accent} />
              <Stat label="Headshot" value={w.headMul} max={4} text={`${w.headMul}x`} color={skin.accent} />
            </div>
          </article>
        )
      })}
      <button
        type="button"
        onClick={onGallery}
        className="btn-ghost tac-clip-sm flex min-h-[44px] w-full items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest"
      >
        <Eye size={15} className="text-amber-400" /> Inspect Weapons in 3D Armory
      </button>
    </div>
  )
}

/** Interactive 3D Operator / Character selector + wallet profile. */
export function AgentsTab({
  address,
  selectedId,
  onSelect,
}: {
  address?: string
  selectedId: string
  onSelect: (c: CharacterDef) => void
}) {
  return (
    <div className="space-y-3">
      <ProfileCard address={address} />
      <div className="space-y-2.5">
        {CHARACTERS.map((c) => {
          const active = c.id === selectedId
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelect(c)}
              className={`tac-panel w-full rounded-2xl p-4 text-left transition-all ${
                active ? 'bg-amber-500/10 ring-1 ring-amber-400/80' : 'hover:border-white/25'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="mono text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: c.accent }}>
                    {c.codename} • {c.role}
                  </span>
                  <h3 className="display text-lg font-extrabold uppercase tracking-tight text-white">{c.name}</h3>
                </div>
                {active ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                    <Check size={12} /> Equipped
                  </span>
                ) : (
                  <span className="rounded border border-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/60">
                    Select
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-[var(--muted)]">{c.bio}</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                  <span className="flex items-center gap-1 text-[10px] uppercase text-[var(--subtle)]"><Shield size={11} /> Armor</span>
                  <span className="mono font-bold text-white">{c.stats.armor}</span>
                </div>
                <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                  <span className="flex items-center gap-1 text-[10px] uppercase text-[var(--subtle)]"><Zap size={11} /> Speed</span>
                  <span className="mono font-bold text-white">{c.stats.speed}</span>
                </div>
                <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                  <span className="flex items-center gap-1 text-[10px] uppercase text-[var(--subtle)]"><Target size={11} /> Aim</span>
                  <span className="mono font-bold text-white">{c.stats.precision}</span>
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
