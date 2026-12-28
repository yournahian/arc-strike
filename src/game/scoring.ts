import { MATCH, type MatchReport } from './types'

export const SCORE_PER_KILL = 100
export const SCORE_PER_HEADSHOT = 50
export const SCORE_PER_ROUND = 250
export const SCORE_VICTORY = 300

/** Shared by the game client and the referee service so both agree on a score. */
export function computeScore(report: MatchReport): number {
  let kills = 0
  let heads = 0
  let won = 0
  for (const r of report.rounds) {
    kills += r.kills.length
    heads += r.kills.filter((k) => k.hs).length
    if (r.won) won += 1
  }
  const victory = won >= MATCH.winRounds ? SCORE_VICTORY : 0
  return kills * SCORE_PER_KILL + heads * SCORE_PER_HEADSHOT + won * SCORE_PER_ROUND + victory
}

export interface ReportCheck {
  ok: boolean
  reason?: string
}

/** Plausibility rules the referee applies before it signs a score. */
export function validateReport(report: MatchReport): ReportCheck {
  if (report.rounds.length < 1 || report.rounds.length > MATCH.rounds) {
    return { ok: false, reason: 'invalid round count' }
  }
  let total = 0
  for (let i = 0; i < report.rounds.length; i++) {
    const r = report.rounds[i]
    const bots = MATCH.botsPerRound[i]
    if (r.bots !== bots) return { ok: false, reason: 'bot count mismatch' }
    if (r.kills.length > bots) return { ok: false, reason: 'too many kills' }
    if (r.won && r.kills.length !== bots) return { ok: false, reason: 'win without clearing bots' }
    if (r.durMs < 0 || r.durMs > (MATCH.roundSeconds + 5) * 1000) return { ok: false, reason: 'bad duration' }
    let prev = 300
    for (const k of r.kills) {
      if (k.t < prev + 150) return { ok: false, reason: 'kills too fast' }
      if (k.t > r.durMs + 50) return { ok: false, reason: 'kill after round end' }
      prev = k.t
    }
    total += r.durMs
  }
  if (report.durationMs + 2000 < total) return { ok: false, reason: 'match shorter than rounds' }
  return { ok: true }
}
