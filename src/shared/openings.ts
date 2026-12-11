// A compact opening book. Every line is played from the start position in SAN
// order, so the analysis board can name a position and suggest book moves.
import { Chess } from 'chess.js'
import { MASTER_GAMES } from './masters'

export type OpeningLine = { moves: string[]; name: string; idea: string }

export const OPENINGS: OpeningLine[] = [
  { moves: ['e4'], name: "King's Pawn Opening", idea: 'Claims the centre and frees the bishop and queen.' },
  { moves: ['e4', 'e5'], name: 'Open Game', idea: 'Both sides stake a claim in the centre.' },
  { moves: ['e4', 'e5', 'Nf3'], name: "King's Knight Opening", idea: 'Develops and attacks e5.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6'], name: 'Open Game: Knight Attack', idea: 'Defends e5 and develops.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], name: 'Ruy López', idea: 'Pressures the knight defending e5.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], name: 'Italian Game', idea: 'Aims the bishop at the weak f7 square.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], name: 'Scotch Game', idea: 'Opens the centre immediately.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nf6'], name: 'Petrov Defence', idea: 'Counters e4 instead of defending e5.' },
  { moves: ['e4', 'c5'], name: 'Sicilian Defence', idea: 'Trades a wing pawn for central influence.' },
  { moves: ['e4', 'c5', 'Nf3', 'd6', 'd4'], name: 'Open Sicilian', idea: 'White opens the centre with a lead in development.' },
  { moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4'], name: 'Open Sicilian: Main Line', idea: 'The knight recaptures and controls the centre.' },
  { moves: ['e4', 'c5', 'Nc3'], name: 'Closed Sicilian', idea: 'Builds slowly behind the pawn chain.' },
  { moves: ['e4', 'e6'], name: 'French Defence', idea: 'Challenges e4 with a solid pawn chain.' },
  { moves: ['e4', 'c6'], name: 'Caro-Kann Defence', idea: 'Prepares d5 without shutting in the bishop.' },
  { moves: ['e4', 'd5'], name: 'Scandinavian Defence', idea: 'Immediately challenges the centre pawn.' },
  { moves: ['e4', 'd6'], name: 'Pirc Defence', idea: 'Allows White space, then strikes at it.' },
  { moves: ['d4'], name: "Queen's Pawn Opening", idea: 'A solid central claim supported by c3 or c4.' },
  { moves: ['d4', 'd5'], name: 'Closed Game', idea: 'Symmetrical central pawns.' },
  { moves: ['d4', 'd5', 'c4'], name: "Queen's Gambit", idea: 'Offers a wing pawn to dominate the centre.' },
  { moves: ['d4', 'd5', 'c4', 'e6'], name: "Queen's Gambit Declined", idea: 'Keeps the centre closed and solid.' },
  { moves: ['d4', 'd5', 'c4', 'dxc4'], name: "Queen's Gambit Accepted", idea: 'Takes the pawn and gives up the centre.' },
  { moves: ['d4', 'd5', 'c4', 'c6'], name: 'Slav Defence', idea: 'Holds d5 with the c-pawn.' },
  { moves: ['d4', 'Nf6'], name: 'Indian Defence', idea: 'Controls e4 from a distance.' },
  { moves: ['d4', 'Nf6', 'c4', 'e6'], name: 'Nimzo-Indian Complex', idea: 'Builds a flexible central setup.' },
  { moves: ['d4', 'Nf6', 'c4', 'g6'], name: "King's Indian Defence", idea: 'Concedes space, then attacks the centre.' },
  { moves: ['d4', 'f5'], name: 'Dutch Defence', idea: 'Grabs kingside space early.' },
  { moves: ['c4'], name: 'English Opening', idea: 'Flank pressure on the dark squares.' },
  { moves: ['Nf3'], name: 'Réti Opening', idea: 'Develops first, decides on pawn structure later.' },
  { moves: ['g3'], name: "King's Fianchetto Opening", idea: 'Puts the bishop on the long diagonal.' },
  { moves: ['b3'], name: 'Nimzo-Larsen Attack', idea: 'A flexible queenside fianchetto.' },
  { moves: ['f4'], name: "Bird's Opening", idea: 'A reversed Dutch with an early kingside push.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], name: 'Ruy López: Morphy Defence', idea: 'Questions the bishop at once.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], name: 'Giuoco Piano', idea: 'A calm Italian with both bishops out.' },
  { moves: ['e4', 'c5', 'Nf3', 'Nc6'], name: 'Sicilian: Old Sicilian', idea: 'Harmonious development against d4.' },
  { moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'], name: 'Najdorf Sicilian', idea: 'Controls b5 and prepares e5.' },
  { moves: ['e4', 'e6', 'd4', 'd5'], name: 'French Defence: Main Line', idea: 'Strikes at the centre pawn chain.' },
  { moves: ['e4', 'c6', 'd4', 'd5'], name: 'Caro-Kann: Main Line', idea: 'Builds the d5 pawn chain cleanly.' },
  { moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], name: 'Nimzo-Indian Defence', idea: 'Pins the knight and fights for e4.' },
  { moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6'], name: 'Queen\'s Gambit Declined: Classical', idea: 'Solid central play behind the d5 pawn.' },
  { moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6'], name: 'Slav Defence: Main Line', idea: 'Develops while holding the centre.' },
  { moves: ['e4', 'g6', 'd4', 'Bg7'], name: 'Modern Defence', idea: 'Attacks the centre from a distance.' },
  { moves: ['c4', 'e5'], name: 'English: Reversed Sicilian', idea: 'Turns the Sicilian around with an extra tempo.' },
]

/** Exact book line for a move list, falling back to the longest known prefix. */
export function openingFor(moves: string[]): OpeningLine | null {
  let best: OpeningLine | null = null
  for (const line of OPENINGS) {
    if (line.moves.length > moves.length) continue
    if (line.moves.every((move, index) => moves[index] === move))
      if (!best || line.moves.length > best.moves.length) best = line
  }
  return best
}

/** Book moves that continue the current position. */
export function bookMoves(moves: string[]) {
  const seen = new Map<string, OpeningLine>()
  for (const line of OPENINGS) {
    if (line.moves.length <= moves.length) continue
    if (!line.moves.slice(0, moves.length).every((move, index) => moves[index] === move))
      continue
    const next = line.moves[moves.length]
    if (!seen.has(next)) seen.set(next, line)
  }
  return Array.from(seen, ([move, line]) => ({ move, name: line.name }))
}

export type ExplorerNode = {
  move: string
  name: string | null
  games: number
  whiteWins: number
  draws: number
  blackWins: number
  total: number
  fen: string
}

function prefixOf(line: readonly string[], moves: readonly string[]) {
  return moves.every((move, index) => line[index] === move)
}

/** Position after a SAN prefix, or null if any move is illegal here. */
export function fenAfterMoves(moves: readonly string[]): string | null {
  const chess = new Chess()
  for (const san of moves) {
    try {
      chess.move(san)
    } catch {
      return null
    }
  }
  return chess.fen()
}

/**
 * One explorer step: every move the book or the master games continue with,
 * plus the result split of the known games that reached this position.
 * Win rates come from the master-game results at or beyond this prefix;
 * excerpts (result '*') count as games but not as wins or draws.
 */
export function explorerNode(moves: readonly string[]): {
  fen: string | null
  name: string | null
  idea: string | null
  games: number
  whiteWins: number
  draws: number
  blackWins: number
  total: number
  next: ExplorerNode[]
} {
  const fen = fenAfterMoves(moves)
  const opening = openingFor([...moves])
  const here = MASTER_GAMES.filter((game) => prefixOf(game.moves, moves))
  const tally = (games: typeof here) => {
    let whiteWins = 0
    let draws = 0
    let blackWins = 0
    for (const game of games) {
      if (game.result === '1-0') whiteWins++
      else if (game.result === '½-½') draws++
      else if (game.result === '0-1') blackWins++
    }
    return { whiteWins, draws, blackWins, games: games.length }
  }
  const nextMoves = new Map<string, string | null>()
  for (const line of OPENINGS) {
    if (line.moves.length <= moves.length) continue
    if (!prefixOf(line.moves, moves)) continue
    const move = line.moves[moves.length]
    if (!nextMoves.has(move)) nextMoves.set(move, line.name)
  }
  for (const game of MASTER_GAMES) {
    if (game.moves.length <= moves.length) continue
    if (!prefixOf(game.moves, moves)) continue
    const move = game.moves[moves.length]
    if (!nextMoves.has(move)) nextMoves.set(move, null)
  }
  const next: ExplorerNode[] = [...nextMoves.entries()]
    .map(([move, name]) => {
      const childMoves = [...moves, move]
      const childFen = fenAfterMoves(childMoves)
      const child = MASTER_GAMES.filter((game) => prefixOf(game.moves, childMoves))
      const stats = tally(child)
      const childOpening = openingFor(childMoves)
      return {
        move,
        name: childFen && childMoves.length === (childOpening?.moves.length ?? -1) && childOpening && childOpening.moves.length === moves.length + 1
          ? childOpening.name
          : (name ?? (childOpening && childOpening.moves.length === moves.length + 1 ? childOpening.name : null)),
        ...stats,
        total: stats.whiteWins + stats.draws + stats.blackWins,
        fen: childFen ?? '',
      }
    })
    .sort((a, b) => b.games - a.games || a.move.localeCompare(b.move))
  return {
    fen,
    name: opening?.name ?? null,
    idea: opening?.idea ?? null,
    ...tally(here),
    total: here.filter((game) => game.result !== '*').length,
    next,
  }
}

/** Win/draw/loss percentages for a tally, rounded so they sum to 100. */
export function resultPercents(tally: { whiteWins: number; draws: number; blackWins: number }) {
  const total = tally.whiteWins + tally.draws + tally.blackWins
  if (!total) return { white: 0, draws: 0, black: 0 }
  const pct = (n: number) => Math.round((n / total) * 100)
  const white = pct(tally.whiteWins)
  const draws = pct(tally.draws)
  const black = 100 - white - draws
  return { white, draws, black: Math.max(0, black) }
}
