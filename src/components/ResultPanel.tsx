import { Check, ExternalLink, Loader2, RotateCcw } from 'lucide-react'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { ARC_CHAIN_ID } from '@/contracts/arena'
import {
  SCORE_PER_HEADSHOT, SCORE_PER_KILL, SCORE_PER_ROUND, SCORE_VICTORY, computeScore,
} from '@/game/scoring'
import { MATCH, type MatchReport } from '@/game/types'
import type { SubmitStep } from '@/hooks/useArena'

interface Props {
  report: MatchReport
  ranked: boolean
  submitStep: SubmitStep
  submitHash: string | null
  error: string | null
  onSubmit: () => void
  onAgain: () => void
  onLobby: () => void
}

export function ResultPanel({ report, ranked, submitStep, submitHash, error, onSubmit, onAgain, onLobby }: Props) {
  const kills = report.rounds.reduce((s, r) => s + r.kills.length, 0)
  const heads = report.rounds.reduce((s, r) => s + r.kills.filter((k) => k.hs).length, 0)
  const won = report.rounds.filter((r) => r.won).length
  const victory = won >= MATCH.winRounds
  const score = computeScore(report)
  const rows: [string, string, number][] = [
    ['Eliminations', `${kills} x ${SCORE_PER_KILL}`, kills * SCORE_PER_KILL],
    ['Headshots', `${heads} x ${SCORE_PER_HEADSHOT}`, heads * SCORE_PER_HEADSHOT],
    ['Rounds won', `${won} x ${SCORE_PER_ROUND}`, won * SCORE_PER_ROUND],
    ['Victory bonus', victory ? 'Earned' : 'Win 3 rounds', victory ? SCORE_VICTORY : 0],
  ]
  const working = submitStep === 'signing' || submitStep === 'submitting'

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#0d1b2f]/80 p-4 backdrop-blur-md">
      <div className="glass w-full max-w-md rounded-3xl p-6 shadow-2xl">
        <div className="spectral -mx-6 -mt-6 mb-5 h-[3px] rounded-t-3xl" />
        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--subtle)]">{won} of {report.rounds.length} rounds won</p>
        <h2 className="display text-5xl font-semibold">{victory ? 'Victory' : 'Defeat'}</h2>

        <div className="mt-5 space-y-2 rounded-2xl bg-white/5 p-4 text-sm">
          {rows.map(([label, detail, pts]) => (
            <div key={label} className="flex items-center justify-between">
              <span className="text-[var(--muted)]">{label} <span className="mono text-xs text-[var(--subtle)]">{detail}</span></span>
              <span className="mono tabular-nums">{pts}</span>
            </div>
          ))}
          <div className="flex items-end justify-between border-t border-white/10 pt-3">
            <span className="text-[var(--muted)]">Match score</span>
            <span className="display text-4xl font-semibold tabular-nums text-[var(--accent)]">{score}</span>
          </div>
        </div>

        {ranked && (
          <div className="mt-4">
            {submitStep === 'done' ? (
              <div className="flex items-center justify-between rounded-2xl border border-[var(--success)]/40 bg-[var(--success)]/10 p-3 text-sm">
                <span className="flex items-center gap-2 text-[var(--success)]"><Check size={16} /> Score recorded for this season</span>
                {submitHash && (
                  <a className="flex items-center gap-1 text-[var(--ink-2)] underline-offset-2 hover:underline" href={buildTxExplorerUrl(ARC_CHAIN_ID, submitHash)} target="_blank" rel="noopener noreferrer">
                    Transaction <ExternalLink size={13} />
                  </a>
                )}
              </div>
            ) : (
              <button type="button" onClick={onSubmit} disabled={working} className="btn-primary flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl">
                {working ? <><Loader2 size={18} className="animate-spin" /> {submitStep === 'signing' ? 'Referee is verifying' : 'Confirm in wallet'}</> : 'Post score onchain'}
              </button>
            )}
            {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
          </div>
        )}

        <div className="mt-3 flex gap-2">
          <button type="button" onClick={onAgain} className="btn-ghost flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl text-sm">
            <RotateCcw size={16} /> Practice again
          </button>
          <button type="button" onClick={onLobby} className="btn-ghost min-h-[48px] flex-1 rounded-2xl text-sm">Back to lobby</button>
        </div>
      </div>
    </div>
  )
}
