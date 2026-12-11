// Fair-play signals from stored games. Every function here is pure, so a
// signal can be checked against a game with a known answer.
//
// A flag is a signal, not proof. Nothing here says "engine detected".

export const INSTANT_MS = 1000
/** A position with at least this many pieces is treated as complex. */
export const COMPLEX_PIECES = 20
/** Fewest timed moves before the move-time signal says anything. */
export const MIN_TIMED_MOVES = 8

export type Band = 'low' | 'watch' | 'high'

export type SignalId = 'move-time' | 'engine' | 'accuracy' | 'wins'

export type FairPlaySignal = {
  id: SignalId
  /** Points this signal adds to the total, 0–40. */
  score: number
  /** One plain sentence a moderator can read. */
  reason: string
}

export type RecentWin = {
  opponentRating: number | null
  plies: number
  endedAt: number
}

export type FairPlayInput = {
  /** Milliseconds spent on each half-move, in order. Missing on older games. */
  times: number[] | null
  /** Pieces on the board after each half-move, when known. */
  pieceCounts: number[] | null
  /** Share (0–1) of graded moves that were the engine's first choice. */
  topMoveShare: number | null
  /** Review accuracy (0–100) for the player. */
  accuracy: number | null
  /** The player's rating for this game, when known. */
  rating: number | null
  /** Finished games by this player in the last days, newest first. */
  recentWins?: RecentWin[]
  now?: number
}

export type FairPlayReport = {
  score: number
  band: Band
  signals: FairPlaySignal[]
  /** Short summary line for the flags list. */
  summary: string
}

export function instantStats(times: number[] | null) {
  const timed = (times ?? []).filter((value) => Number.isFinite(value) && value >= 0)
  if (!timed.length) return { timed: 0, instant: 0, share: 0 }
  const instant = timed.filter((value) => value < INSTANT_MS).length
  return { timed: timed.length, instant, share: instant / timed.length }
}

/**
 * Longest run of instant moves played while the position still had many
 * pieces. A book line played fast is not the same as a long think-free middle
 * game, so the run counts only complex positions.
 */
export function longestInstantRun(
  times: number[] | null,
  pieceCounts: number[] | null,
) {
  if (!times?.length) return 0
  let best = 0
  let run = 0
  for (let index = 0; index < times.length; index++) {
    const pieces = pieceCounts?.[index] ?? COMPLEX_PIECES
    const instant = times[index] < INSTANT_MS && pieces >= COMPLEX_PIECES
    if (instant) {
      run += 1
      best = Math.max(best, run)
    } else run = 0
  }
  return best
}

/** Top-move share a player of this rating usually reaches, from the rating table. */
export function expectedTopShare(rating: number) {
  const bounded = Math.max(400, Math.min(2900, rating))
  return 0.35 + ((bounded - 500) / 1900) * 0.43
}

/** Accuracy a player of this rating usually reaches on their own games. */
export function expectedAccuracy(rating: number) {
  const bounded = Math.max(400, Math.min(2900, rating))
  return 58 + ((bounded - 500) / 1900) * 28
}

export function shortWinRun(
  wins: RecentWin[] | undefined,
  rating: number | null,
  now: number,
) {
  if (!wins?.length || rating === null) return 0
  const week = now - 7 * 86_400_000
  let count = 0
  for (const win of wins) {
    if (win.endedAt < week) continue
    if (win.plies > 40) continue
    if (win.opponentRating === null) continue
    if (win.opponentRating - rating < 150) continue
    count += 1
  }
  return count
}

export function bandFor(score: number): Band {
  if (score >= 60) return 'high'
  if (score >= 30) return 'watch'
  return 'low'
}

/**
 * Combine the signals into one 0–100 score and a reason list. The score caps
 * at 100; each signal is capped so no single one can stand alone as proof.
 */
export function scoreGame(input: FairPlayInput): FairPlayReport {
  const now = input.now ?? Date.now()
  const signals: FairPlaySignal[] = []

  const fast = instantStats(input.times)
  if (fast.timed >= MIN_TIMED_MOVES && fast.share >= 0.35) {
    const score = Math.round(Math.min(30, fast.share * 38))
    signals.push({
      id: 'move-time',
      score,
      reason: `${Math.round(fast.share * 100)}% of ${fast.timed} timed moves came in under ${INSTANT_MS / 1000} s.`,
    })
  }
  const run = longestInstantRun(input.times, input.pieceCounts)
  if (run >= 4) {
    signals.push({
      id: 'move-time',
      score: 12,
      reason: `${run} instant moves in a row while the board still had ${COMPLEX_PIECES}+ pieces.`,
    })
  }

  if (input.topMoveShare !== null && input.rating !== null) {
    const expected = expectedTopShare(input.rating)
    const gap = input.topMoveShare - expected
    if (input.topMoveShare >= 0.55 && gap >= 0.1) {
      signals.push({
        id: 'engine',
        score: Math.round(Math.min(32, gap * 120)),
        reason: `Chose the engine's first move on ${Math.round(input.topMoveShare * 100)}% of graded moves; about ${Math.round(expected * 100)}% is usual at ${Math.round(input.rating)}.`,
      })
    }
  }

  if (input.accuracy !== null && input.rating !== null) {
    const expected = expectedAccuracy(input.rating)
    const gap = input.accuracy - expected
    if (gap >= 8) {
      signals.push({
        id: 'accuracy',
        score: Math.round(Math.min(16, gap * 1.2)),
        reason: `Accuracy ${Math.round(input.accuracy)} is ${Math.round(gap)} points above the usual ${Math.round(expected)} at ${Math.round(input.rating)}.`,
      })
    }
  }

  const shortWins = shortWinRun(input.recentWins, input.rating, now)
  if (shortWins >= 2) {
    signals.push({
      id: 'wins',
      score: Math.min(24, shortWins * 8),
      reason: `${shortWins} short wins against higher-rated players in the last 7 days.`,
    })
  }

  const score = Math.min(100, signals.reduce((sum, signal) => sum + signal.score, 0))
  const band = bandFor(score)
  const strongest = [...signals].sort((a, b) => b.score - a.score)[0]
  return {
    score,
    band,
    signals,
    summary: strongest
      ? strongest.reason
      : 'No signal above the reporting line.',
  }
}

export const BAND_LABELS: Record<Band, string> = {
  low: 'Low',
  watch: 'Watch',
  high: 'High',
}

/** A flag is stored only when the band is above low. */
export function shouldFlag(report: FairPlayReport) {
  return report.band !== 'low'
}
