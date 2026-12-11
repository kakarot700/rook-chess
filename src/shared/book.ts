import { Chess } from 'chess.js'
import { OPENINGS } from './openings'

/**
 * Opening book keyed by the position part of the FEN, so a line is recognised
 * after a transposition and from any move order the table contains.
 */
export type BookTable = Map<string, Set<string>>

/** The FEN prefix that names a position: board, side to move, castling, ep. */
export function bookKey(fen: string) {
  const parts = fen.trim().split(/\s+/)
  return parts.slice(0, 4).join(' ')
}

let cached: BookTable | null = null

/** About 40 common lines, expanded into one position-to-move table. */
export function openingBook(): BookTable {
  if (cached) return cached
  const table: BookTable = new Map()
  for (const line of OPENINGS) {
    const chess = new Chess()
    for (const san of line.moves) {
      const key = bookKey(chess.fen())
      const set = table.get(key) ?? new Set<string>()
      set.add(san)
      table.set(key, set)
      try {
        chess.move(san)
      } catch {
        break
      }
    }
  }
  cached = table
  return table
}

/** True when the SAN move continues a known opening line from this FEN. */
export function isBookMove(fen: string, san: string) {
  return openingBook().get(bookKey(fen))?.has(san) ?? false
}

/** The engine's UCI choice written as SAN, or null when it does not fit. */
export function sanForUci(fen: string, uci: string | null) {
  if (!uci) return null
  try {
    const chess = new Chess(fen)
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    })
    return move.san
  } catch {
    return null
  }
}
