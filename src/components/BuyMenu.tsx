import { Check, LogOut, Shield } from 'lucide-react'
import { MATCH, WEAPONS, WEAPON_ORDER, type Snapshot, type WeaponId } from '@/game/types'

interface Props {
  snap: Snapshot
  onBuy: (item: WeaponId | 'armor') => void
  onReady: () => void
  onLeave: () => void
}

function Row({
  title, blurb, price, owned, affordable, hotkey, onClick,
}: {
  title: string
  blurb: string
  price: number
  owned: boolean
  affordable: boolean
  hotkey?: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={owned || !affordable}
      onClick={onClick}
      className="btn-ghost flex min-h-[56px] w-full items-center justify-between gap-4 rounded-2xl px-4 py-3 text-left"
    >
      <span className="flex items-center gap-3">
        {hotkey !== undefined && (
          <span className="mono flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 text-xs text-[var(--subtle)]">{hotkey}</span>
        )}
        <span>
          <span className="display block text-base font-semibold text-[var(--ink)]">{title}</span>
          <span className="block text-xs text-[var(--subtle)]">{blurb}</span>
        </span>
      </span>
      {owned ? (
        <span className="flex items-center gap-1 text-sm text-[var(--success)]"><Check size={16} /> Owned</span>
      ) : (
        <span className="mono text-sm tabular-nums text-[var(--ink-2)]">{price === 0 ? 'Free' : `$${price}`}</span>
      )}
    </button>
  )
}

export function BuyMenu({ snap, onBuy, onReady, onLeave }: Props) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0d1b2f]/70 p-4 backdrop-blur-sm">
      <div className="glass w-full max-w-lg rounded-3xl p-6 shadow-2xl">
        <div className="mb-1 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">
            Round {snap.round} of {snap.totalRounds}
          </p>
          <p className="text-xs text-[var(--subtle)]">{snap.botsTotal} hostiles inbound</p>
        </div>
        <div className="mb-5 flex items-end justify-between">
          <h2 className="display text-3xl font-semibold">Buy phase</h2>
          <p className="display text-3xl font-semibold tabular-nums text-[var(--accent)]">${snap.money}</p>
        </div>
        <div className="space-y-2">
          {WEAPON_ORDER.map((id) => {
            const w = WEAPONS[id]
            return (
              <Row
                key={id}
                title={w.name}
                blurb={`${w.blurb} · ${w.damage} dmg · ${w.mag} rounds`}
                price={w.price}
                owned={snap.owned.includes(id)}
                affordable={snap.money >= w.price}
                hotkey={w.slot}
                onClick={() => onBuy(id)}
              />
            )
          })}
          <Row
            title="Kevlar vest"
            blurb="Absorbs half of incoming damage"
            price={MATCH.armorPrice}
            owned={snap.armor >= 100}
            affordable={snap.money >= MATCH.armorPrice}
            onClick={() => onBuy('armor')}
          />
        </div>
        <button
          type="button"
          onClick={onReady}
          className="btn-primary mt-5 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl text-base"
        >
          <Shield size={18} /> Ready  <span className="mono text-xs opacity-60">Enter</span>
        </button>
        <button type="button" onClick={onLeave} className="btn-ghost mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl text-sm">
          <LogOut size={16} /> Return to lobby
        </button>
      </div>
    </div>
  )
}
