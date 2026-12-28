import { useState } from 'react'
import { useAccount } from 'wagmi'
import { Coins, Loader2 } from 'lucide-react'
import type { Address, Hex } from 'viem'
import { parseChainError } from '@/hooks/useArena'
import { useWagers } from '@/hooks/useWagers'
import type { PvpWagerSnapshot } from '@/game/types'
import type { WagerInfo } from '@/game/mpShared'
import { formatUsdc } from '@/onchain-money'

const ZERO = '0x0000000000000000000000000000000000000000'

/** Shown to a player who joined a staked room by code and must deposit before playing. */
export function WagerDepositDialog({ wager, onDeposit, onCancel, busy, error }: { wager: WagerInfo; onDeposit: () => void; onCancel: () => void; busy: boolean; error: string | null }) {
  const stake = BigInt(wager.stake)
  const pot = stake * BigInt(wager.maxPlayers)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1b2f]/80 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Join staked room">
      <div className="glass w-full max-w-sm rounded-3xl p-6 shadow-2xl">
        <h2 className="display flex items-center gap-2 text-2xl font-semibold">
          <Coins size={20} className="text-[var(--accent)]" /> Staked room
        </h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Stake <strong className="text-[var(--ink)]">{formatUsdc(stake)} USDC</strong> to play. {wager.maxPlayers} players, pot {formatUsdc(pot)} USDC. The top scorer takes the pot minus the platform fee, and a tie refunds everyone.
        </p>
        <p className="mt-2 text-xs text-[var(--subtle)]">{wager.funded} of {wager.maxPlayers} stakes are in. Scores are reported by players' browsers, so stake only what you can afford to lose.</p>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="btn-ghost min-h-[48px] flex-1 rounded-2xl text-sm">
            Cancel
          </button>
          <button type="button" onClick={onDeposit} disabled={busy} className="btn-primary flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl text-sm">
            {busy && <Loader2 size={16} className="animate-spin" />} Deposit and join
          </button>
        </div>
      </div>
    </div>
  )
}

/** After a staked match: collect the winnings, or the refund if it was a draw. */
export function WagerResultPanel({ wager, winnerIsMe }: { wager: PvpWagerSnapshot; winnerIsMe: boolean }) {
  const wagers = useWagers()
  const { address } = useAccount()
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const result = wager.result
  const working = wagers.step === 'settling' || wagers.step === 'refunding' || wagers.step === 'switching'
  const isWinner = !!result && !!address && result.winner.toLowerCase() === address.toLowerCase()

  const collect = async () => {
    if (!result) return
    setError(null)
    try {
      try {
        await wagers.settle(wager.roomId as Hex, result.winner as Address, result.signature as Hex)
      } catch (err) {
        // someone else may have submitted it already; a draw still needs the refund below
        if (!result.draw) throw err
      }
      if (result.draw) await wagers.claimRefund(wager.roomId as Hex)
      setDone(result.draw ? 'Your stake was refunded.' : 'Winnings sent to your wallet.')
    } catch (err) {
      setError(parseChainError(err))
    }
  }

  return (
    <div className="pointer-events-auto mt-4 rounded-2xl bg-white/5 p-4 text-left">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--subtle)]">Staked match</p>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Pot {formatUsdc(BigInt(wager.stake) * BigInt(wager.maxPlayers))} USDC.
        {!result && ' Waiting for the signed result...'}
        {result?.draw && ' It was a draw: everyone can take their stake back.'}
        {result && !result.draw && (isWinner || winnerIsMe ? ' You won the pot.' : ` ${result.winner.slice(0, 6)}...${result.winner.slice(-4)} won the pot.`)}
      </p>
      {done && <p className="mt-2 text-sm text-[var(--ok)]">{done}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
      {result && !done && (result.draw || isWinner) && result.winner !== undefined && (
        <button type="button" disabled={working} onClick={() => void collect()} className="btn-primary mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm">
          {working && <Loader2 size={16} className="animate-spin" />}
          {result.draw ? 'Refund my stake' : 'Claim winnings'}
        </button>
      )}
      {result && !result.draw && !isWinner && result.winner !== ZERO && <p className="mt-2 text-xs text-[var(--subtle)]">The winner collects the pot onchain.</p>}
    </div>
  )
}
