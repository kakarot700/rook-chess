import { Chess, type Color, type Square } from 'chess.js'
import { LIBRARY_PUZZLES } from './puzzles/index'

// A curated tactics set. Every line is verified by tests/puzzles.test.ts:
// positions must be legal, the solver must move first, and every listed move
// must be legal. Ratings roughly order the positions by difficulty.
export type Puzzle = {
  id: string
  title: string
  fen: string
  // UCI: solver move, forced reply, solver move, ...
  moves: string[]
  rating: number
  themes: string[]
}

/** What the client may see: no solution, only the position and its labels. */
export type PuzzleView = {
  id: string
  title: string
  fen: string
  rating: number
  themes: string[]
  orientation: Color
}

export type PuzzleStats = {
  rating: number
  solved: number
  attempted: number
  streak: number
  bestStreak: number
}

export const PUZZLE_START_RATING = 1200

export const PUZZLES: Puzzle[] = [
  ...LIBRARY_PUZZLES,
]

/**
 * A fresh order of position ids for a rush run. The server keeps the queue, so
 * the client never needs the lines to drive the run.
 */
export function rushQueue(played: string[] = []): string[] {
  const skip = new Set(played)
  const ids = PUZZLES.filter((puzzle) => !skip.has(puzzle.id)).map(
    (puzzle) => puzzle.id,
  )
  for (let index = ids.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[ids[index], ids[swap]] = [ids[swap], ids[index]]
  }
  return ids
}

const NAMES = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
} as const

export function puzzleById(id: string) {
  return PUZZLES.find((puzzle) => puzzle.id === id) ?? null
}

export function solverColor(puzzle: Pick<Puzzle, 'fen'>): Color {
  return new Chess(puzzle.fen).turn()
}

/** The client payload: the position and its labels, never the solution. */
export function puzzleView(puzzle: Puzzle): PuzzleView {
  return {
    id: puzzle.id,
    title: puzzle.title,
    fen: puzzle.fen,
    rating: puzzle.rating,
    themes: puzzle.themes,
    orientation: solverColor(puzzle),
  }
}

export const PUZZLE_THEMES: string[] = Array.from(
  new Set(PUZZLES.flatMap((puzzle) => puzzle.themes)),
).sort()

export type PuzzleDifficulty = 'easy' | 'medium' | 'hard'
export const PUZZLE_DIFFICULTIES: {
  id: PuzzleDifficulty
  label: string
  min: number
  max: number
}[] = [
  { id: 'easy', label: 'Easy (under 1000)', min: 0, max: 999 },
  { id: 'medium', label: 'Medium (1000 to 1499)', min: 1000, max: 1499 },
  { id: 'hard', label: 'Hard (1500 and up)', min: 1500, max: 4000 },
]

export function difficultyOf(rating: number): PuzzleDifficulty {
  return rating < 1000 ? 'easy' : rating < 1500 ? 'medium' : 'hard'
}

export function difficultyById(id: string | null | undefined) {
  return PUZZLE_DIFFICULTIES.find((entry) => entry.id === id) ?? null
}

export function themeById(theme: string | null | undefined) {
  return theme && PUZZLE_THEMES.includes(theme) ? theme : null
}

export function matchesFilter(
  puzzle: Puzzle,
  filter: { theme?: string | null; difficulty?: string | null },
) {
  if (filter.theme && !puzzle.themes.includes(filter.theme)) return false
  const band = difficultyById(filter.difficulty)
  if (band && (puzzle.rating < band.min || puzzle.rating > band.max))
    return false
  return true
}

// The daily puzzle is the same for everyone for a whole UTC day.
export function dailyPuzzle(now = Date.now()): Puzzle {
  const date = new Date(now)
  const days = Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) /
      86400000,
  )
  return PUZZLES[((days % PUZZLES.length) + PUZZLES.length) % PUZZLES.length]
}

export function initialPuzzleStats(): PuzzleStats {
  return {
    rating: PUZZLE_START_RATING,
    solved: 0,
    attempted: 0,
    streak: 0,
    bestStreak: 0,
  }
}

// Elo against the puzzle's own rating keeps the trainer approachable: solving
// an easier puzzle moves the rating less than beating a hard one.
export function rateAttempt(
  stats: PuzzleStats,
  puzzleRating: number,
  solved: boolean,
): { stats: PuzzleStats; delta: number } {
  const expected = 1 / (1 + Math.pow(10, (puzzleRating - stats.rating) / 400))
  const next = stats.rating + 32 * ((solved ? 1 : 0) - expected)
  const rating = Math.round(Math.max(400, Math.min(3000, next)))
  const streak = solved ? stats.streak + 1 : 0
  return {
    stats: {
      rating,
      solved: stats.solved + (solved ? 1 : 0),
      attempted: stats.attempted + 1,
      streak,
      bestStreak: Math.max(stats.bestStreak, streak),
    },
    delta: rating - stats.rating,
  }
}

/**
 * Pick a puzzle near the player's rating. Solved puzzles never come back in
 * normal mode, unattempted ones are preferred, and the theme and difficulty
 * filters narrow the bank. Returns null when the filter has nothing left.
 */
export function nextPuzzle(
  stats: Pick<PuzzleStats, 'rating' | 'solved' | 'attempted'>,
  exclude: string | null,
  attempted: string[] = [],
  solved: string[] = [],
  filter: { theme?: string | null; difficulty?: string | null } = {},
): Puzzle | null {
  const near = (a: Puzzle, b: Puzzle) =>
    Math.abs(a.rating - stats.rating) - Math.abs(b.rating - stats.rating)
  const tried = new Set(attempted)
  const done = new Set(solved)
  const pool = PUZZLES.filter(
    (puzzle) => !done.has(puzzle.id) && matchesFilter(puzzle, filter),
  )
  const fresh = pool.filter(
    (puzzle) => puzzle.id !== exclude && !tried.has(puzzle.id),
  )
  const retry = pool.filter((puzzle) => puzzle.id !== exclude && tried.has(puzzle.id))
  const candidates = (fresh.length ? fresh : retry).sort(near)
  if (!candidates.length) return null
  const shortlist = candidates.slice(0, 3)
  return shortlist[(stats.solved + stats.attempted) % shortlist.length]
}

/** The move a hint should point at, as a board square and piece name. */
export function hintFor(puzzle: Puzzle, ply: number) {
  const uci = puzzle.moves[ply]
  if (!uci) return null
  const board = new Chess(puzzle.fen)
  const played = puzzle.moves.slice(0, ply)
  for (const move of played) {
    board.move({
      from: move.slice(0, 2) as Square,
      to: move.slice(2, 4) as Square,
      promotion: move[4],
    })
  }
  const piece = board.get(uci.slice(0, 2) as Square)
  return piece
    ? { square: uci.slice(0, 2), piece: NAMES[piece.type], color: piece.color }
    : null
}

/** Full solution in SAN for display after a miss. */
export function solutionSan(puzzle: Puzzle) {
  const board = new Chess(puzzle.fen)
  return puzzle.moves.map((uci) => {
    const move = board.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci[4],
    })
    return move.san
  })
}

export type PuzzleMoveCheck = {
  correct: boolean
  /** Why the move was accepted or refused; only a real miss is recorded. */
  reason: 'correct' | 'solved' | 'wrong' | 'illegal' | 'ply'
  /** Position after the solver move and the forced reply. */
  fen: string
  /** Ply the client should send next. */
  ply: number
  solved: boolean
  reply: { from: string; to: string; promotion?: string; san: string } | null
  message: string
}

/**
 * Check one solver move against the stored line on the server. The client only
 * learns the reply, never the rest of the solution.
 */
export function checkPuzzleMove(
  puzzle: Puzzle,
  ply: number,
  from: string,
  to: string,
  promotion?: string,
): PuzzleMoveCheck {
  const start = new Chess(puzzle.fen)
  const reset = { fen: puzzle.fen, ply: 0 }
  if (!Number.isInteger(ply) || ply < 0 || ply >= puzzle.moves.length || ply % 2 === 1)
    return {
      correct: false,
      reason: 'ply',
      ...reset,
      solved: false,
      reply: null,
      message: 'That move does not fit this puzzle.',
    }
  for (let index = 0; index < ply; index++) {
    const uci = puzzle.moves[index]
    start.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci[4],
    })
  }
  let played
  try {
    played = start.move({ from, to, promotion })
  } catch {
    return {
      correct: false,
      reason: 'illegal',
      ...reset,
      solved: false,
      reply: null,
      message: 'That move is not legal in this position.',
    }
  }
  const uci = `${played.from}${played.to}${played.promotion ?? ''}`
  if (uci !== puzzle.moves[ply])
    return {
      correct: false,
      reason: 'wrong',
      ...reset,
      solved: false,
      reply: null,
      message: 'Not the move. The board is back at the start.',
    }
  const next = ply + 1
  if (next >= puzzle.moves.length)
    return {
      correct: true,
      reason: 'solved',
      fen: start.fen(),
      ply: next,
      solved: true,
      reply: null,
      message: 'Solved. Nicely found.',
    }
  const answer = puzzle.moves[next]
  const reply = start.move({
    from: answer.slice(0, 2) as Square,
    to: answer.slice(2, 4) as Square,
    promotion: answer[4],
  })
  return {
    correct: true,
    reason: 'correct',
    fen: start.fen(),
    ply: next + 1,
    solved: next + 1 >= puzzle.moves.length,
    reply: {
      from: reply.from,
      to: reply.to,
      promotion: reply.promotion,
      san: reply.san,
    },
    message: 'Correct. Keep going.',
  }
}
