// A personal opening repertoire: lines the player saves, and drills that play
// them back against the server. The player picks a colour; the drill starts
// from the position before that colour's first move in the line, the server
// plays the other side's saved replies, and every move is graded here.
import { Chess } from 'chess.js'

export type RepertoireColour = 'w' | 'b'

export type RepertoireLine = {
  id: string
  name: string
  colour: RepertoireColour
  moves: string[]
  createdAt: number
  updatedAt: number
  drills: number
  bestScore: number
  lastDrillAt: number | null
}

export const MAX_REPERTOIRE_LINES = 20
export const MAX_LINE_MOVES = 40
export const MAX_LINE_NAME = 60

/** A clean move list, or null when the text is not a legal line. */
export function cleanLineMoves(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const moves = value
    .map((move) => (typeof move === 'string' ? move.trim() : ''))
    .filter(Boolean)
  if (!moves.length || moves.length > MAX_LINE_MOVES) return null
  const chess = new Chess()
  for (const san of moves) {
    try {
      chess.move(san)
    } catch {
      return null
    }
  }
  return moves
}

/** Read a saved move list as played by the player and the replies after it. */
export function drillPlan(moves: readonly string[], colour: RepertoireColour) {
  const playerPlies = colour === 'w' ? [0, 2, 4, 6, 8] : [1, 3, 5, 7, 9]
  const firstPly = colour === 'w' ? 0 : 1
  // The player must own at least one move in the line.
  const owned = moves.filter((_m, index) => index % 2 === (colour === 'w' ? 0 : 1))
  if (!owned.length) return null
  return { firstPly, playerPlies }
}

/** The position a drill starts from: before the player's first move. */
export function drillStart(moves: readonly string[], colour: RepertoireColour) {
  const plan = drillPlan(moves, colour)
  if (!plan) return null
  const chess = new Chess()
  for (const san of moves.slice(0, plan.firstPly)) chess.move(san)
  return chess.fen()
}

export type DrillGrade =
  | { ok: true; correct: boolean; solved: boolean; fen: string; replySan: string | null; playedPly: number }
  | { ok: false; error: string }

/**
 * Grade one drill move on the server. `played` is the SAN list played so far
 * in this drill. It holds only the moves played inside the drill: for Black
 * that starts after White's first line move, so the drill's own position is
 * always the line replayed up to the player's turn. A player's move must
 * match the saved line at that ply; the server then answers with the next
 * saved move for the other side, when the line has one.
 */
export function gradeDrillMove(
  moves: readonly string[],
  colour: RepertoireColour,
  played: readonly string[],
  from: string,
  to: string,
  promotion?: string,
): DrillGrade {
  const plan = drillPlan(moves, colour)
  if (!plan)
    return { ok: false, error: 'That line has no moves for this colour.' }
  // `played` counts only drill moves. For Black the drill starts at ply 1,
  // and the board replay below begins from that first ply, so the line index
  // is firstPly + played.length and the board has played.length moves on it.
  const ply = plan.firstPly + played.length
  if (ply >= moves.length)
    return { ok: false, error: 'The line is finished.' }
  const expectedSide: 'w' | 'b' = ply % 2 === 0 ? 'w' : 'b'
  if (expectedSide !== colour)
    return { ok: false, error: 'It is not your move in this drill.' }
  // Replay what was played so far and check the player's move against it.
  // The board starts from the drill start position (the line up to the
  // player's first move), which is firstPly moves into the saved line.
  const chess = new Chess()
  for (const san of moves.slice(0, plan.firstPly)) chess.move(san)
  for (const san of played) {
    try {
      chess.move(san)
    } catch {
      return { ok: false, error: 'Those moves are not legal in that order.' }
    }
  }
  let move: ReturnType<Chess['move']>
  try {
    move = chess.move({ from, to, promotion })
  } catch {
    return { ok: false, error: 'That move is not legal here.' }
  }
  if (move.san !== moves[ply]) {
    return {
      ok: true,
      correct: false,
      solved: false,
      fen: chess.fen(),
      replySan: null,
      playedPly: ply,
    }
  }
  const nextPly = ply + 1
  let replySan: string | null = null
  if (nextPly < moves.length) {
    replySan = moves[nextPly]
    try {
      chess.move(replySan)
    } catch {
      return { ok: false, error: 'The saved reply is not legal after that move.' }
    }
  }
  return {
    ok: true,
    correct: true,
    // Solved when the line runs out: either this was the player's last move,
    // or the server reply shown next is the last move of the line.
    solved: ply >= moves.length - 1 || nextPly >= moves.length - 1,
    fen: chess.fen(),
    replySan,
    playedPly: ply,
  }
}

/** Score a finished or failed drill: 100 for a clean run, less per miss. */
export function drillScore(misses: number, solved: boolean) {
  if (!solved) return Math.max(0, 60 - misses * 10)
  return Math.max(0, 100 - misses * 10)
}
