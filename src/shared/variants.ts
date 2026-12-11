// Variant rules on top of chessops. Six variants (Chess960, Antichess, Atomic,
// Horde, Crazyhouse and Racing Kings) use chessops for legality and terminal
// states; standard chess, King of the Hill and Three-check keep their existing
// chess.js implementation so shipped behaviour is untouched.
import { Chess, type Position } from 'chessops/chess'
import {
  Antichess,
  Atomic,
  Crazyhouse,
  Horde,
  RacingKings,
} from 'chessops/variant'
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen'
import { Board } from 'chessops/board'
import { SquareSet } from 'chessops/squareSet'
import { makeSanAndPlay, parseSan } from 'chessops/san'
import { makeSquare, opposite, parseSquare } from 'chessops/util'
import type { Move, Role, Square } from 'chessops/types'
import type { Variant } from './game'

export const RULE_VARIANTS: Variant[] = [
  'chess960',
  'antichess',
  'atomic',
  'horde',
  'crazyhouse',
  'racingkings',
]

/** Variants whose moves are validated by chessops rather than chess.js. */
export function isRuleVariant(variant: Variant | undefined): boolean {
  return !!variant && RULE_VARIANTS.includes(variant)
}

export function supportsReview(variant: Variant | undefined): boolean {
  return !isRuleVariant(variant)
}

function create(variant: Variant, fen: string): Position | null {
  const parsed = parseFen(fen)
  if (parsed.isErr) return null
  const setup = parsed.value
  const result =
    variant === 'antichess'
      ? Antichess.fromSetup(setup)
      : variant === 'atomic'
        ? Atomic.fromSetup(setup)
        : variant === 'horde'
          ? Horde.fromSetup(setup)
          : variant === 'crazyhouse'
            ? Crazyhouse.fromSetup(setup)
            : variant === 'racingkings'
              ? RacingKings.fromSetup(setup)
              : Chess.fromSetup(setup)
  return result.isOk ? result.value : null
}

export const HORDE_FEN = makeFen(Horde.default().toSetup())
export const CRAZYHOUSE_FEN = makeFen(Crazyhouse.default().toSetup())
export const RACING_KINGS_FEN = makeFen(RacingKings.default().toSetup())

function randomIndex(limit: number, random: () => number) {
  return Math.min(limit - 1, Math.max(0, Math.floor(random() * limit)))
}

/**
 * A real Chess960 back rank: bishops on opposite colours, the king between the
 * rooks, and the remaining pieces in random order. Castling rights are the rook
 * squares, which chessops parses as 960 castling rights.
 */
export function chess960StartFen(random: () => number = Math.random): string {
  const pieces: (Role | null)[] = Array(8).fill(null)
  const light = [1, 3, 5, 7]
  const dark = [0, 2, 4, 6]
  pieces[light[randomIndex(light.length, random)]] = 'bishop'
  pieces[dark[randomIndex(dark.length, random)]] = 'bishop'
  const open = () => pieces.map((piece, file) => (piece ? -1 : file)).filter((file) => file >= 0)
  pieces[open()[randomIndex(open().length, random)]] = 'queen'
  for (let i = 0; i < 2; i++) {
    const slots = open()
    pieces[slots[randomIndex(slots.length, random)]] = 'knight'
  }
  const rest = open()
  pieces[rest[0]] = 'rook'
  pieces[rest[1]] = 'king'
  pieces[rest[2]] = 'rook'
  const board = Board.empty()
  let castlingRights = SquareSet.empty()
  for (let file = 0; file < 8; file++) {
    const role = pieces[file]!
    board.set(file, { role, color: 'white' })
    board.set(56 + file, { role, color: 'black' })
    board.set(8 + file, { role: 'pawn', color: 'white' })
    board.set(48 + file, { role: 'pawn', color: 'black' })
    if (role === 'rook') {
      castlingRights = castlingRights.with(file).with(56 + file)
    }
  }
  return makeFen({
    board,
    pockets: undefined,
    turn: 'white',
    castlingRights,
    epSquare: undefined,
    remainingChecks: undefined,
    halfmoves: 0,
    fullmoves: 1,
  })
}

export function startFenFor(variant: Variant, random?: () => number): string {
  if (variant === 'chess960') return chess960StartFen(random)
  if (variant === 'horde') return HORDE_FEN
  if (variant === 'crazyhouse') return CRAZYHOUSE_FEN
  if (variant === 'racingkings') return RACING_KINGS_FEN
  return INITIAL_FEN
}

export function positionFromFen(variant: Variant, fen: string): Position | null {
  return create(variant, fen)
}

export function pawnCount(fen: string, color: 'w' | 'b'): number {
  const placement = fen.split(' ')[0]
  return placement.match(color === 'w' ? /P/g : /p/g)?.length ?? 0
}

export function materialCount(fen: string, color: 'w' | 'b'): number {
  const placement = fen.split(' ')[0]
  const pawns = color === 'w' ? /P/g : /p/g
  const pieces = color === 'w' ? /[A-Z]/g : /[a-z]/g
  return (placement.match(pieces)?.length ?? 0) - (placement.match(pawns)?.length ?? 0)
}

export function legalDests(
  variant: Variant,
  fen: string,
  square: string,
): string[] {
  const position = create(variant, fen)
  const from = parseSquare(square)
  if (!position || from === undefined) return []
  return Array.from(position.dests(from), (to) => makeSquare(to))
}

/** Legal empty squares for a Crazyhouse pocket drop. */
export function legalDropDests(
  variant: Variant,
  fen: string,
  role: Role,
): string[] {
  const position = create(variant, fen)
  if (!position?.pockets) return []
  return Array.from(position.dropDests(), (to) => makeSquare(to)).filter(
    (square) => {
      const target = parseSquare(square)
      return target !== undefined && position.isLegal({ role, to: target })
    },
  )
}

export type PocketCounts = Record<Role, number>

/** Pocket material for one side in a Crazyhouse FEN. */
export function pocketCounts(
  fen: string,
  color: 'w' | 'b',
): PocketCounts {
  const side = create('crazyhouse', fen)?.pockets?.[
    color === 'w' ? 'white' : 'black'
  ]
  return {
    pawn: side?.pawn ?? 0,
    knight: side?.knight ?? 0,
    bishop: side?.bishop ?? 0,
    rook: side?.rook ?? 0,
    queen: side?.queen ?? 0,
    king: side?.king ?? 0,
  }
}

/** The square of a side's king in a variant FEN, when it still exists. */
export function kingSquare(
  variant: Variant,
  fen: string,
  color: 'w' | 'b',
): string | null {
  const square = create(variant, fen)?.board.kingOf(
    color === 'w' ? 'white' : 'black',
  )
  return square === undefined ? null : makeSquare(square)
}

export function isCheck(variant: Variant, fen: string): boolean {
  return create(variant, fen)?.isCheck() ?? false
}

export type AppliedMove = {
  fen: string
  san: string
  position: Position
}

/** Validate and apply a move. Returns null when the move is illegal. */
export function applyVariantMove(
  variant: Variant,
  fen: string,
  from: string,
  to: string,
  promotion?: string,
  drop?: string,
): AppliedMove | null {
  const position = create(variant, fen)
  const toSquare = parseSquare(to)
  const fromSquare = drop ? undefined : parseSquare(from)
  if (!position || toSquare === undefined) return null
  const move: Move = drop
    ? { role: drop as Role, to: toSquare }
    : {
        from: fromSquare!,
        to: toSquare,
        promotion: promotion as Role | undefined,
      }
  if (!position.isLegal(move)) return null
  const san = makeSanAndPlay(position, move)
  return { fen: makeFen(position.toSetup()), san, position }
}

export type VariantResult = {
  result: '1-0' | '0-1' | '½-½'
  reason: string
}

/**
 * Terminal state for a chessops variant, with the reason a player expects to
 * read. Antichess treats a captured king as an immediate loss (chessops keeps
 * playing when other pieces remain, because the king is not royal there).
 */
export function variantResult(
  variant: Variant,
  position: Position,
): VariantResult | null {
  if (variant === 'antichess') {
    const whiteKing = position.board.pieces('white', 'king').nonEmpty()
    const blackKing = position.board.pieces('black', 'king').nonEmpty()
    if (!whiteKing || !blackKing)
      return { result: whiteKing ? '1-0' : '0-1', reason: 'King captured' }
  }
  if (variant === 'racingkings') {
    const outcome = position.outcome()
    if (!outcome) return null
    if (outcome.winner)
      return {
        result: outcome.winner === 'white' ? '1-0' : '0-1',
        reason: 'King reached the 8th rank',
      }
    const bothInGoal =
      position.board.king.intersect(SquareSet.fromRank(7)).size() === 2
    return {
      result: '½-½',
      reason: bothInGoal ? 'Both kings reached the 8th rank' : 'Draw',
    }
  }
  const outcome = position.outcome()
  if (!outcome) return null
  if (!outcome.winner) {
    return {
      result: '½-½',
      reason: position.isStalemate()
        ? 'Stalemate'
        : position.isInsufficientMaterial()
          ? 'Insufficient material'
          : 'Draw',
    }
  }
  const result = outcome.winner === 'white' ? '1-0' : '0-1'
  if (variant === 'atomic') {
    const loser = opposite(outcome.winner)
    const kingAlive = position.board.pieces(loser, 'king').nonEmpty()
    return { result, reason: kingAlive ? 'Checkmate' : 'King exploded' }
  }
  if (variant === 'antichess') {
    const loser = opposite(outcome.winner)
    return {
      result,
      reason: position.board[loser].isEmpty()
        ? 'All pieces captured'
        : 'No legal moves',
    }
  }
  if (variant === 'horde') {
    if (position.board.white.isEmpty())
      return { result, reason: 'Horde captured' }
    if (position.board.black.isEmpty())
      return { result, reason: 'King captured' }
    return { result, reason: 'Checkmate' }
  }
  return {
    result,
    reason: position.isStalemate() ? 'Stalemate' : 'Checkmate',
  }
}

/** Squares emptied by an Atomic capture, useful for showing what exploded. */
export function explodedSquares(
  variant: Variant,
  startFen: string,
  moves: string[],
  index: number,
): string[] {
  if (variant !== 'atomic' || index < 0 || index >= moves.length) return []
  const position = create(variant, startFen)
  if (!position) return []
  for (let ply = 0; ply < index; ply++) {
    const move = parseSan(position, moves[ply])
    if (!move) return []
    position.play(move)
  }
  const move = parseSan(position, moves[index])
  if (!move) return []
  const from = 'from' in move ? makeSquare(move.from) : null
  const to = makeSquare(move.to)
  const before = new Set(Array.from(position.board.occupied, (square) => makeSquare(square)))
  position.play(move)
  const after = new Set(Array.from(position.board.occupied, (square) => makeSquare(square)))
  return Array.from(before).filter(
    (square) => square !== from && square !== to && !after.has(square),
  )
}

export type PositionSnapshot = {
  fen: string
  turn: 'w' | 'b'
  check: boolean
  lastMove: { from: string | null; to: string } | null
}

/** Replay SAN moves from a variant start position, optionally stopping early. */
export function positionAt(
  variant: Variant,
  startFen: string,
  moves: string[],
  plies = moves.length,
): PositionSnapshot | null {
  const position = create(variant, startFen)
  if (!position) return null
  let lastMove: PositionSnapshot['lastMove'] = null
  for (const san of moves.slice(0, Math.max(0, plies))) {
    const move = parseSan(position, san)
    if (!move) return null
    const from = 'from' in move ? makeSquare(move.from as Square) : null
    const to = makeSquare(move.to)
    position.play(move)
    lastMove = { from, to }
  }
  return {
    fen: makeFen(position.toSetup()),
    turn: position.turn === 'white' ? 'w' : 'b',
    check: position.isCheck(),
    lastMove,
  }
}

/** A readable PGN for variant games, with the variant and start FEN headers. */
export function variantPgn(
  _variant: Variant,
  startFen: string,
  moves: string[],
  name: string,
): string {
  const lines = [`[Event "Rook"]`, `[Variant "${name}"]`, `[FEN "${startFen}"]`, `[SetUp "1"]`, '']
  const body: string[] = []
  for (let index = 0; index < moves.length; index += 2) {
    const number = Math.floor(index / 2) + 1
    body.push(`${number}. ${moves[index]}${moves[index + 1] ? ` ${moves[index + 1]}` : ''}`)
  }
  return `${lines.join('\n')}${body.join(' ')}\n`
}
