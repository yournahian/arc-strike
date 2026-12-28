import { ConnectKitButton } from 'connectkit'
import { Wallet } from 'lucide-react'
import { useProfile, usernameFor } from '@/lib/profile'
import { Avatar } from './Avatar'

/** Wallet profile: the connected address is the username, and stats are saved per wallet. */
export function ProfileCard({ address }: { address?: string }) {
  const stats = useProfile(address)

  if (!address || !stats) {
    return (
      <div className="glass mt-8 max-w-md rounded-2xl p-4">
        <p className="text-sm font-semibold">Create your profile</p>
        <p className="mt-1 text-sm text-[var(--muted)]">Connect a wallet and your address becomes your username. Your stats are saved to it.</p>
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button type="button" onClick={show} className="btn-ghost mt-3 flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm">
              <Wallet size={16} /> Connect wallet
            </button>
          )}
        </ConnectKitButton.Custom>
      </div>
    )
  }

  const tiles: [string, string][] = [
    ['Matches', String(stats.botMatches + stats.onlineMatches)],
    ['Kills', String(stats.kills)],
    ['Best score', String(stats.bestScore)],
    ['Online wins', String(stats.onlineWins)],
  ]

  return (
    <div className="glass mt-8 max-w-md rounded-2xl p-4">
      <div className="flex items-center gap-3">
        <Avatar address={address} size={52} />
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Your profile</p>
          <p className="mono truncate text-lg tabular-nums" title={address}>{usernameFor(address)}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-4 gap-2">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-white/5 px-2 py-2 text-center">
            <p className="display text-xl font-semibold tabular-nums">{value}</p>
            <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--subtle)]">{label}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
