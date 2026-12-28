import { useEffect, useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Construction, Crosshair, Loader2, Trophy, Wallet } from 'lucide-react'
import { TokenUSDC } from '@web3icons/react'
import { formatUsdc, parseUsdc } from '@/onchain-money'
import { parseChainError } from '@/hooks/useArena'
import { ARENA_ADDRESS, PRIZE_POOL_LIVE } from '@/contracts/arena'
import { buildAddressExplorerUrl } from '@/onchain-facts'
import { ARC_CHAIN_ID } from '@/contracts/arena'
import type { useArena } from '@/hooks/useArena'

type Arena = ReturnType<typeof useArena>

interface Props {
  arena: Arena
  busy: boolean
  error: string | null
  onRanked: () => void
  onClaim: () => void
}

const ZERO = '0x0000000000000000000000000000000000000000'
const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

const STEP_LABEL: Record<Arena['entryStep'], string> = {
  idle: '', switching: 'Switching to Arc Testnet', approving: 'Approve USDC in your wallet', entering: 'Confirm your entry', registering: 'Registering match',
}

function useCountdown(season?: bigint, length?: bigint) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])
  if (season === undefined || length === undefined) return null
  const left = Math.max(0, Number((season + 1n) * length) - now)
  const m = Math.floor(left / 60)
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m ${String(left % 60).padStart(2, '0')}s`
}

/** Lets anyone add USDC to the current season's prize. Sponsors are refunded if nobody scores. */
function SponsorForm({ arena }: { arena: Arena }) {
  const [amount, setAmount] = useState('5')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const add = async () => {
    setMsg(null)
    setBusy(true)
    try {
      await arena.sponsorSeason(parseUsdc(amount))
      setMsg('Added to the prize. Thank you.')
    } catch (err) {
      setMsg(parseChainError(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3 rounded-2xl border border-white/10 bg-white/5 p-3">
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Sponsor this season</p>
      <p className="mt-0.5 text-xs text-[var(--muted)]">Add USDC to the prize. You get it back if nobody scores.</p>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <input
          aria-label="Sponsor amount in USDC"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
          className="mono min-h-[44px] w-24 rounded-xl border border-white/15 bg-white/5 px-3 text-sm tabular-nums text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
        />
        <button type="submit" disabled={busy || !amount} className="btn-ghost flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl text-sm">
          {busy && <Loader2 size={15} className="animate-spin" />} Add to prize
        </button>
      </form>
      {msg && <p className="mt-2 text-xs text-[var(--muted)]">{msg}</p>}
    </div>
  )
}

/** USDC season prize pool. While it is under development this shows a coming-soon notice. */
export function PrizePoolPanel({ arena, busy, error, onRanked, onClaim }: Props) {
  const left = useCountdown(arena.season, arena.seasonLength)
  const fee = arena.entryFee
  const live = arena.enabled && PRIZE_POOL_LIVE
  const lacksFunds = fee !== undefined && arena.balance !== undefined && arena.balance < fee
  const unclaimed = !!arena.prevPot && arena.prevPot > 0n && !arena.prevClaimed && !!arena.prevBest && arena.prevBest[0] !== ZERO

  return (
    <section className="rounded-3xl border border-white/10 bg-[#16191f]/75 p-5 backdrop-blur-xl" aria-label="USDC prize pool">
      <div className="spectral -mx-5 -mt-5 mb-4 h-[3px] rounded-t-3xl" />
      {live ? (
        <>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Season prize pool</p>
              <p className="display mt-1 flex items-center gap-2 text-4xl font-semibold tabular-nums">
                <TokenUSDC variant="branded" size={30} />
                {arena.totalPrize !== undefined ? formatUsdc(arena.totalPrize) : arena.pot !== undefined ? formatUsdc(arena.pot) : '--'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">Ends in</p>
              <p className="mono mt-1 text-sm tabular-nums">{left ?? '--'}</p>
            </div>
          </div>
          <div className="mt-4 space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
            <div className="flex justify-between">
              <span className="flex items-center gap-2 text-[var(--muted)]"><Trophy size={15} /> Leading score</span>
              <span className="mono tabular-nums">
                {arena.best && arena.best[0] !== ZERO ? `${arena.best[1]} by ${short(arena.best[0])}` : 'No score yet'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Entry fee</span>
              <span className="mono tabular-nums">{fee !== undefined ? `${formatUsdc(fee)} USDC` : '--'}</span>
            </div>
            {arena.feeBps !== undefined && (
              <div className="flex justify-between">
                <span className="text-[var(--muted)]">Organizer fee</span>
                <span className="mono tabular-nums">{(Number(arena.feeBps) / 100).toFixed(1)}% of the prize</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Your USDC</span>
              <span className="mono tabular-nums">{arena.address ? (arena.balance !== undefined ? formatUsdc(arena.balance) : '--') : 'Connect wallet'}</span>
            </div>
          </div>
          {arena.address ? (
            <button type="button" onClick={onRanked} disabled={busy || fee === undefined || lacksFunds} className="btn-primary mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl">
              {busy ? <><Loader2 size={18} className="animate-spin" /> {STEP_LABEL[arena.entryStep] || 'Working'}</> : <><Crosshair size={18} /> Enter match{fee !== undefined ? ` for ${formatUsdc(fee)} USDC` : ''}</>}
            </button>
          ) : (
            <ConnectKitButton.Custom>
              {({ show }) => (
                <button type="button" onClick={show} className="btn-primary mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl">
                  <Wallet size={18} /> Connect wallet to compete
                </button>
              )}
            </ConnectKitButton.Custom>
          )}
          {arena.address && <SponsorForm arena={arena} />}
          {lacksFunds && <p className="mt-2 text-sm text-[var(--danger)]">Not enough USDC. Use Get test USDC in the sidebar.</p>}
          {unclaimed && arena.prevSeason !== undefined && arena.prevPot !== undefined && arena.prevBest && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-sm">
              <span className="text-[var(--muted)]">
                Season {arena.prevSeason.toString()} prize: <span className="mono text-[var(--ink)]">{formatUsdc(arena.prevPot)} USDC</span> to {short(arena.prevBest[0])}
              </span>
              <button type="button" onClick={onClaim} disabled={busy} className="btn-ghost min-h-[40px] shrink-0 rounded-xl px-3">Settle</button>
            </div>
          )}
          {ARENA_ADDRESS && (
            <a className="mt-3 inline-block text-xs text-[var(--subtle)] underline-offset-2 hover:underline" href={buildAddressExplorerUrl(ARC_CHAIN_ID, ARENA_ADDRESS)} target="_blank" rel="noopener noreferrer">
              View contract
            </a>
          )}
        </>
      ) : (
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="display flex items-center gap-2 text-xl font-semibold">
              <TokenUSDC variant="branded" size={24} /> USDC prize pool
            </p>
            <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-[var(--accent)]">
              <Construction size={13} /> Under development
            </span>
          </div>
          <p className="mt-3 text-sm text-[var(--muted)]">
            Season prize pools are coming soon. You will enter with USDC, and the top score of the season will take the whole pot. Until then, play free practice or fight real players online.
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    </section>
  )
}
