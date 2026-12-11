// Move classification and accuracy for game review.
//
// Every number here comes from stored server evaluations. The client only
// formats what this module produced, so two views of one game always agree.

export type Classification =
  | 'Brilliant'
  | 'Great'
  | 'Best'
  | 'Good'
  | 'Book'
  | 'Inaccuracy'
  | 'Mistake'
  | 'Blunder'
  | 'Miss'

export const CLASSIFICATIONS: Classification[] = [
  'Brilliant',
  'Great',
  'Best',
  'Good',
  'Book',
  'Inaccuracy',
  'Mistake',
  'Blunder',
  'Miss',
]

export type ReviewMove = {
  ply: number
  san: string
  color: 'w' | 'b'
  /** The move in UCI, e.g. e2e4 or e7e8q. */
  uci: string
  /** Evaluation before the move, White's point of view, in centipawns. */
  cpBefore: number
  /** Evaluation after the move, White's point of view, in centipawns. */
  cpAfter: number
  /** Win probability the mover gave up, in percentage points, unrounded. */
  loss: number
  /** Centipawns the mover gave up, measured from the mover's side. */
  cpLoss: number
  classification: Classification
  /** The engine's choice in the position before the move. */
  best: string | null
  bestSan: string | null
  book: boolean
}

export type SideCounts = Record<Classification, number>
export type KeyMoment = {
  ply: number
  san: string
  color: 'w' | 'b'
  classification: Classification
  loss: number
  bestSan: string | null
}
export type GameReview = {
  version: 2
  gameId: string
  engine: string
  depth: number
  white: string
  black: string
  result: string | null
  moves: ReviewMove[]
  /** Accuracy per side, rounded for display. */
  accuracy: { w: number; b: number }
  counts: { w: SideCounts; b: SideCounts }
  keyMoments: KeyMoment[]
  createdAt: number
}

/** Expected score (0-100) for a White-perspective centipawn evaluation. */
export function winPercent(cp: number) {
  const bounded = Math.max(-1000, Math.min(1000, cp))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * bounded)) - 1)
}
export function emptyCounts(): SideCounts {
  return Object.fromEntries(
    CLASSIFICATIONS.map((name) => [name, 0]),
  ) as SideCounts
}

export type ClassifyInput = {
  /** The played move was the engine's first choice. */
  best: boolean
  /** Win probability given up, in percentage points. */
  loss: number
  /** The move follows the opening book, so it is not graded. */
  book: boolean
  /** Expected score for the mover before and after the move. */
  before: number
  after: number
  /** The move left a piece en prise on purpose and still wins. */
  sacrifice: boolean
  /** A winning position was thrown away in one move. */
  missedWin: boolean
}

/** Chess.com-style bands, in expected-score points given up. */
export function classifyMove(input: ClassifyInput): Classification {
  if (input.book) return 'Book'
  if (input.best) {
    if (input.sacrifice && input.loss <= 1 && input.after >= 75)
      return 'Brilliant'
    if (input.after - input.before >= 25 && input.after >= 75) return 'Great'
    return 'Best'
  }
  if (input.missedWin && input.loss >= 15) return 'Miss'
  if (input.loss <= 5) return 'Good'
  if (input.loss <= 10) return 'Inaccuracy'
  if (input.loss <= 20) return 'Mistake'
  return 'Blunder'
}

/**
 * Accuracy for one side, from the unrounded losses of its graded moves. Book
 * moves never reach this function.
 */
export function accuracyFromLosses(losses: number[]) {
  if (!losses.length) return 100
  const average = losses.reduce((sum, loss) => sum + loss, 0) / losses.length
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * average)))
}

export type RawMove = {
  ply: number
  san: string
  color: 'w' | 'b'
  uci: string
  cpBefore: number
  cpAfter: number
  best: string | null
  bestSan: string | null
  book: boolean
  sacrifice: boolean
}

/** Join engine evaluations and played moves into one stored report. */
export function buildReview({
  gameId,
  moves,
  depth,
  engine,
  now,
  white = 'White',
  black = 'Black',
  result = null,
}: {
  gameId: string
  moves: RawMove[]
  depth: number
  engine: string
  now: number
  white?: string
  black?: string
  result?: string | null
}): GameReview {
  const losses: Record<'w' | 'b', number[]> = { w: [], b: [] }
  const counts = { w: emptyCounts(), b: emptyCounts() }
  const reviewed: ReviewMove[] = []
  for (const move of moves) {
    const white = move.color === 'w'
    const before = white
      ? winPercent(move.cpBefore)
      : 100 - winPercent(move.cpBefore)
    const after = white
      ? winPercent(move.cpAfter)
      : 100 - winPercent(move.cpAfter)
    const loss = Math.max(0, before - after)
    const movedBefore = white ? move.cpBefore : -move.cpBefore
    const movedAfter = white ? move.cpAfter : -move.cpAfter
    const cpLoss = Math.max(0, movedBefore - movedAfter)
    const best = !!move.best && move.best === move.uci
    const classification = classifyMove({
      best,
      loss,
      book: move.book,
      before,
      after,
      sacrifice: move.sacrifice,
      missedWin: before >= 85 && after < 65,
    })
    // Book moves are not graded and do not count against accuracy.
    if (!move.book) losses[move.color].push(loss)
    counts[move.color][classification] += 1
    reviewed.push({ ...move, loss, cpLoss, classification, best: move.best })
  }
  const accuracy = {
    w: Math.round(accuracyFromLosses(losses.w)),
    b: Math.round(accuracyFromLosses(losses.b)),
  }
  const keyMoments = reviewed
    .filter((move) =>
      ['Blunder', 'Mistake', 'Miss', 'Brilliant', 'Great'].includes(
        move.classification,
      ),
    )
    .sort((a, b) => b.loss - a.loss || a.ply - b.ply)
    .slice(0, 6)
    .map((move) => ({
      ply: move.ply,
      san: move.san,
      color: move.color,
      classification: move.classification,
      loss: move.loss,
      bestSan: move.bestSan,
    }))
  return {
    version: 2,
    gameId,
    engine,
    depth,
    white,
    black,
    result,
    moves: reviewed,
    accuracy,
    counts,
    keyMoments,
    createdAt: now,
  }
}
