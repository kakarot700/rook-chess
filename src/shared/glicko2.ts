// Glicko-2 rating maths (Glickman's "Example calculation of Glicko-2").
// Pure functions, no I/O. One rating has three numbers: the rating itself,
// the rating deviation (RD, how sure we are), and volatility (how much the
// rating tends to move). The old Glicko-1 numbers in rating.ts stay readable
// through toGlicko2() so stored rows keep working.
export type Glicko2State = {
  rating: number
  deviation: number
  volatility: number
  games: number
}

export const G2_DEFAULT_RATING = 1500
export const G2_DEFAULT_DEVIATION = 350
export const G2_DEFAULT_VOLATILITY = 0.06
export const G2_MIN_DEVIATION = 30
export const G2_MAX_DEVIATION = 350
export const G2_MIN_RATING = 100
export const G2_MAX_RATING = 3500
/** Above this RD the rating is provisional: "still finding your level". */
export const PROVISIONAL_RD = 110
/** Below this RD the player counts as settled for leaderboards. */
export const SETTLED_RD = 110
/** A settled player (RD this low or lower) moves slowly. Its RD must stay
 * inside the Glicko-2 range or their RD would jump on the next game. */
export const SLOW_RD = 80
/** System constant tau: how much volatility may grow in one period. */
export const G2_TAU = 0.5
const SCALE = 173.7178
const EPSILON = 0.000001

export function defaultGlicko2(rating = G2_DEFAULT_RATING): Glicko2State {
  return {
    rating,
    deviation: G2_DEFAULT_DEVIATION,
    volatility: G2_DEFAULT_VOLATILITY,
    games: 0,
  }
}

/** Read an old Glicko-1 row (rating/deviation/games) as a Glicko-2 state. */
export function toGlicko2(
  old: { rating: number; deviation: number; games: number; volatility?: number },
): Glicko2State {
  const volatility =
    typeof old.volatility === 'number' && Number.isFinite(old.volatility) && old.volatility > 0
      ? Math.min(0.3, Math.max(0.01, old.volatility))
      : G2_DEFAULT_VOLATILITY
  return {
    rating: clampRating(old.rating),
    deviation: clampDeviation(old.deviation),
    volatility,
    games: Math.max(0, Math.floor(old.games) || 0),
  }
}

export function clampRating(value: number): number {
  if (!Number.isFinite(value)) return G2_DEFAULT_RATING
  return Math.min(G2_MAX_RATING, Math.max(G2_MIN_RATING, Math.round(value)))
}
export function clampDeviation(value: number): number {
  if (!Number.isFinite(value)) return G2_DEFAULT_DEVIATION
  return Math.min(G2_MAX_DEVIATION, Math.max(G2_MIN_DEVIATION, Math.round(value)))
}
function clampVolatility(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return G2_DEFAULT_VOLATILITY
  return Math.min(0.3, Math.max(0.01, value))
}

function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI))
}
// Both ratings are already on the scaled (mu) axis here.
function expectedScore(mu: number, opponentMu: number, opponentPhi: number): number {
  return 1 / (1 + Math.exp(-g(opponentPhi) * (mu - opponentMu)))
}

/** Expected score of `a` against `b` on the Glicko-2 scale. */
export function expectedGlicko2(a: Glicko2State, b: Glicko2State): number {
  return expectedScore(
    (a.rating - 1500) / SCALE,
    (b.rating - 1500) / SCALE,
    b.deviation / SCALE,
  )
}

function f(x: number, delta: number, phi: number, v: number, a: number): number {
  const ex = Math.exp(x)
  const num =
    ex * (delta * delta - phi * phi - v - ex) /
    (2 * Math.pow(phi * phi + v + ex, 2))
  return num - (x - a) / (G2_TAU * G2_TAU)
}

/** Illinois algorithm: solve for the new volatility sigma'. */
export function updatedVolatility(
  sigma: number,
  phi: number,
  v: number,
  delta: number,
): number {
  const a = Math.log(sigma * sigma)
  const eps = EPSILON
  let A = a
  let B: number
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v)
  } else {
    let k = 1
    while (f(a - k * G2_TAU, delta, phi, v, a) < 0) k += 1
    B = a - k * G2_TAU
  }
  let fA = f(A, delta, phi, v, a)
  let fB = f(B, delta, phi, v, a)
  while (Math.abs(B - A) > eps) {
    const C = A + ((A - B) * fA) / (fB - fA)
    const fC = f(C, delta, phi, v, a)
    if (fC * fB <= 0) {
      A = B
      fA = fB
    } else {
      fA = fA / 2
    }
    B = C
    fB = fC
    if (Math.abs(B - A) <= eps) break
  }
  return Math.exp(A / 2)
}

export type Glicko2Opponent = { rating: number; deviation: number; score: 0 | 0.5 | 1 }

/**
 * One rating-period update against a list of opponents (one game is a list
 * of one). With no games the RD rises toward the maximum, as the paper says.
 */
export function updateGlicko2(
  player: Glicko2State,
  opponents: Glicko2Opponent[],
): Glicko2State {
  const rating = clampRating(player.rating)
  const deviation = clampDeviation(player.deviation)
  const volatility = clampVolatility(player.volatility)
  const games = Math.max(0, Math.floor(player.games) || 0) + opponents.length
  const mu = (rating - 1500) / SCALE
  const phi = deviation / SCALE
  if (!opponents.length) {
    const phiStar = Math.sqrt(phi * phi + volatility * volatility)
    return {
      rating,
      deviation: clampDeviation(phiStar * SCALE),
      volatility,
      games,
    }
  }
  let vInverse = 0
  let deltaSum = 0
  for (const opponent of opponents) {
    const muJ = (clampRating(opponent.rating) - 1500) / SCALE
    const phiJ = clampDeviation(opponent.deviation) / SCALE
    const gj = g(phiJ)
    const ej = expectedScore(mu, muJ, phiJ)
    vInverse += gj * gj * ej * (1 - ej)
    deltaSum += gj * (opponent.score - ej)
  }
  const v = 1 / vInverse
  const delta = v * deltaSum
  const sigmaPrime = updatedVolatility(volatility, phi, v, delta)
  const phiStar = Math.sqrt(phi * phi + sigmaPrime * sigmaPrime)
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v)
  const muPrime = mu + phiPrime * phiPrime * deltaSum
  return {
    rating: clampRating(1500 + muPrime * SCALE),
    deviation: clampDeviation(phiPrime * SCALE),
    volatility: clampVolatility(sigmaPrime),
    games,
  }
}

/** One game between two players; returns both updated states. */
export function glicko2(
  a: Glicko2State,
  b: Glicko2State,
  scoreA: 0 | 0.5 | 1,
): { a: Glicko2State; b: Glicko2State } {
  return {
    a: updateGlicko2(a, [{ rating: b.rating, deviation: b.deviation, score: scoreA }]),
    b: updateGlicko2(b, [{ rating: a.rating, deviation: a.deviation, score: (1 - scoreA) as 0 | 0.5 | 1 }]),
  }
}

/** Provisional while the deviation is above 110 ("still finding your level"). */
export function isProvisional(state: { deviation: number }): boolean {
  return state.deviation > PROVISIONAL_RD
}
/** Settled for the leaderboard: deviation at or below 110. */
export function isSettled(state: { deviation: number }): boolean {
  return state.deviation <= SETTLED_RD
}
/** The visible band for a provisional rating: rating ± 2×RD, rounded. */
export function provisionalBand(state: { rating: number; deviation: number }): {
  low: number
  high: number
} {
  const rd = clampDeviation(state.deviation)
  return {
    low: Math.max(G2_MIN_RATING, Math.round(state.rating - 2 * rd)),
    high: Math.min(G2_MAX_RATING, Math.round(state.rating + 2 * rd)),
  }
}
