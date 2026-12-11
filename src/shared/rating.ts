// Glicko (Glicko-1) ratings and Chess.com-style time-control categories.
export type Pool = 'bullet' | 'blitz' | 'rapid' | 'daily'
export type RatingState = {
  rating: number
  deviation: number
  games: number
}
export const DEFAULT_RATING = 1500
export const DEFAULT_DEVIATION = 350
export const MIN_DEVIATION = 45
export const MAX_DEVIATION = 350
export const MIN_RATING = 100
export const MAX_RATING = 3500

const Q = Math.LN10 / 400

/** Live pool from estimated total time: base plus 40 increments. */
export function categoryFor(minutes: number, increment: number): Pool {
  const seconds = minutes * 60 + 40 * increment
  if (seconds < 180) return 'bullet'
  if (seconds < 600) return 'blitz'
  return 'rapid'
}
export function validControl(minutes: number, increment: number) {
  return (
    Number.isInteger(minutes) &&
    Number.isInteger(increment) &&
    minutes >= 1 &&
    minutes <= 60 &&
    increment >= 0 &&
    increment <= 60
  )
}
export function poolLabel(pool: Pool) {
  return pool === 'bullet'
    ? 'Bullet'
    : pool === 'blitz'
      ? 'Blitz'
      : pool === 'rapid'
        ? 'Rapid'
        : 'Daily'
}
export const POOLS: Pool[] = ['bullet', 'blitz', 'rapid', 'daily']
function gFactor(deviation: number) {
  const rd = Math.min(MAX_DEVIATION, Math.max(MIN_DEVIATION, deviation))
  return 1 / Math.sqrt(1 + (3 * Q * Q * rd * rd) / (Math.PI * Math.PI))
}
function expected(a: RatingState, b: RatingState) {
  return 1 / (1 + 10 ** (-gFactor(b.deviation) * (a.rating - b.rating) / 400))
}
export function expectedScore(a: RatingState, b: RatingState) {
  return expected(a, b)
}
/** One rated game between two players; returns both updated states. */
export function glicko(
  a: RatingState,
  b: RatingState,
  scoreA: 0 | 0.5 | 1,
): { a: RatingState; b: RatingState } {
  return {
    a: update(a, b, scoreA),
    b: update(b, a, 1 - scoreA),
  }
}
function update(player: RatingState, opponent: RatingState, score: number): RatingState {
  const g = gFactor(opponent.deviation)
  const e = 1 / (1 + 10 ** ((-g * (player.rating - opponent.rating)) / 400))
  const d2 = 1 / (Q * Q * g * g * Math.max(0.0001, e * (1 - e)))
  const rd2 = Math.max(MIN_DEVIATION, player.deviation) ** 2
  const rating =
    player.rating + (Q / (1 / rd2 + 1 / d2)) * g * (score - e)
  const deviation = Math.sqrt(1 / (1 / rd2 + 1 / d2))
  return {
    rating: Math.round(Math.min(MAX_RATING, Math.max(MIN_RATING, rating))),
    deviation: Math.round(
      Math.min(MAX_DEVIATION, Math.max(MIN_DEVIATION, deviation)),
    ),
    games: player.games + 1,
  }
}
