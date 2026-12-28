import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Coins, Globe, KeyRound, Loader2, Plus, Users, Wallet } from 'lucide-react'
import { usernameFor } from '@/lib/profile'
import { Avatar } from './Avatar'

export type OnlineKind = 'global' | 'create' | 'join'

interface Props {
  busy: boolean
  error: string | null
  /** Wallet-based username, or null when no wallet is connected. */
  address?: string
  onPlay: (kind: OnlineKind, code?: string) => void
  /** Staked rooms need the escrow contract; false until it is deployed. */
  wagersLive: boolean
  onCreateWager: (stakeUsdc: string, maxPlayers: number) => void
}

/** Online play: open matchmaking or a private room with a four-letter code. */
export function MultiplayerCard({ busy, error, address, onPlay, wagersLive, onCreateWager }: Props) {
  const [code, setCode] = useState('')
  const [stake, setStake] = useState('1')
  const [seats, setSeats] = useState(2)
  const play = (kind: OnlineKind) => onPlay(kind, code)

  return (
    <section className="glass rounded-3xl p-6 shadow-2xl" aria-labelledby="online-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="online-title" className="display flex items-center gap-2 text-2xl font-semibold">
            <Users size={20} className="text-[var(--accent)]" /> Play online
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Free-for-all deathmatch for up to 8 players. First to 15 eliminations wins.</p>
        </div>
      </div>

      {address ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2">
          <Avatar address={address} size={32} />
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Playing as</p>
            <p className="mono truncate text-sm tabular-nums">{usernameFor(address)}</p>
          </div>
        </div>
      ) : (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button type="button" onClick={show} className="btn-primary mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm">
              <Wallet size={16} /> Connect wallet to play online
            </button>
          )}
        </ConnectKitButton.Custom>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={busy || !address} onClick={() => play('global')} className="btn-ghost flex min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Globe size={16} />} Global match
        </button>
        <button type="button" disabled={busy || !address} onClick={() => play('create')} className="btn-ghost flex min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm">
          <Plus size={16} /> Create room
        </button>
      </div>

      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.length === 4) play('join')
        }}
      >
        <div className="relative flex-1">
          <KeyRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--subtle)]" />
          <input
            aria-label="Room code"
            value={code}
            maxLength={4}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            placeholder="ROOM CODE"
            autoComplete="off"
            className="mono min-h-[48px] w-full rounded-xl border border-white/15 bg-white/5 pl-9 pr-3 text-sm uppercase tracking-[0.2em] text-[var(--ink)] placeholder:tracking-normal placeholder:text-[var(--subtle)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        <button type="submit" disabled={busy || !address || code.length !== 4} className="btn-ghost min-h-[48px] rounded-2xl px-5 text-sm">
          Join
        </button>
      </form>

      <div className="mt-4 border-t border-white/10 pt-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Coins size={16} className="text-[var(--accent)]" /> Staked room
          {!wagersLive && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Opens soon</span>}
        </h3>
        <p className="mt-1 text-xs text-[var(--muted)]">Everyone stakes USDC into escrow. The top scorer takes the pot minus the platform fee, and a tie refunds all.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {['1', '5', '10'].map((v) => (
            <button key={v} type="button" onClick={() => setStake(v)} aria-pressed={stake === v} className={`min-h-[40px] rounded-xl px-4 text-sm ${stake === v ? 'bg-[var(--accent)] font-semibold text-[#0d1b2f]' : 'btn-ghost'}`}>
              ${v}
            </button>
          ))}
          <span className="mx-1 text-[var(--subtle)]">·</span>
          {[2, 4].map((n) => (
            <button key={n} type="button" onClick={() => setSeats(n)} aria-pressed={seats === n} className={`min-h-[40px] rounded-xl px-4 text-sm ${seats === n ? 'bg-[var(--accent)] font-semibold text-[#0d1b2f]' : 'btn-ghost'}`}>
              {n} players
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={busy || !address || !wagersLive}
          onClick={() => onCreateWager(stake, seats)}
          className="btn-ghost mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Coins size={16} />} Create staked room, pot ${Number(stake) * seats}
        </button>
        <p className="mt-2 text-[11px] text-[var(--subtle)]">Friends join with the room code and deposit their stake. Scores come from players' browsers, so keep stakes small.</p>
      </div>

      {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    </section>
  )
}
