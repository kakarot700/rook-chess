// A compact chess engine for server-side game review.
//
// It is a 0x88 board with iterative-deepening alpha-beta, a quiescence search,
// material and piece-square tables, mobility and king safety. Scores are in
// centipawns from White's point of view, so the caller never sees a raw search
// score with an unclear sign.

const WHITE = 8
const PAWN = 1
const KNIGHT = 2
const BISHOP = 3
const ROOK = 4
const QUEEN = 5
const KING = 6

const VALUE = [0, 100, 320, 330, 500, 900, 0]
const MATE = 100_000
const MATE_LIMIT = MATE - 1000

const KNIGHT_STEPS = [33, 31, 18, 14, -33, -31, -18, -14]
const BISHOP_STEPS = [17, 15, -17, -15]
const ROOK_STEPS = [16, 1, -16, -1]
const KING_STEPS = [17, 16, 15, 1, -1, -15, -16, -17]

const KIND_QUIET = 0
const KIND_CAPTURE = 1
const KIND_EP = 2
const KIND_CASTLE = 3
const KIND_DOUBLE = 4
const KIND_PROMO = 5
const KIND_PROMO_CAPTURE = 6

const CASTLE_WK = 1
const CASTLE_WQ = 2
const CASTLE_BK = 4
const CASTLE_BQ = 8

export type EngineOptions = {
  /** Full-width search depth before quiescence. */
  depth?: number
  /** Wall-clock limit for one position, in milliseconds. */
  timeMs?: number
  /** Hard node cap for one position. */
  nodes?: number
}
export type EngineResult = {
  /** Centipawn evaluation from White's point of view. */
  cp: number
  /** Mate distance in plies when the score is a forced mate, else null. */
  mate: number | null
  /** Best move for the side to move, in UCI. */
  best: string | null
  /** Principal variation in UCI, starting with best. */
  pv: string[]
  depth: number
  nodes: number
}

type Position = {
  board: Int8Array
  turn: number
  castling: number
  ep: number
  halfmove: number
  whiteKing: number
  blackKing: number
}

const onBoard = (square: number) => (square & 0x88) === 0
const colourOf = (piece: number) => piece & WHITE
const typeOf = (piece: number) => piece & 7
const squareOf = (file: number, rank: number) => (7 - rank) * 16 + file
const fileOf = (square: number) => square & 7
const rankOf = (square: number) => 7 - (square >> 4)

const encodeMove = (
  from: number,
  to: number,
  kind = KIND_QUIET,
  promo = 0,
) => from | (to << 7) | (kind << 14) | (promo << 17)
export const moveFrom = (move: number) => move & 127
export const moveTo = (move: number) => (move >> 7) & 127
export const moveKind = (move: number) => (move >> 14) & 7
export const movePromo = (move: number) => (move >> 17) & 7

const FILES = 'abcdefgh'
export function uciFromMove(move: number) {
  const from = moveFrom(move)
  const to = moveTo(move)
  const promo = movePromo(move)
  return (
    `${FILES[from & 7]}${rankOf(from) + 1}${FILES[to & 7]}${rankOf(to) + 1}` +
    (promo ? 'nbrq'[promo - KNIGHT] : '')
  )
}

export function parseFen(fen: string): Position | null {
  const parts = fen.trim().split(/\s+/)
  if (parts.length < 4) return null
  const board = new Int8Array(128)
  const rows = parts[0].split('/')
  if (rows.length !== 8) return null
  let whiteKing = -1
  let blackKing = -1
  for (let row = 0; row < 8; row++) {
    let file = 0
    for (const symbol of rows[row]) {
      if (symbol >= '1' && symbol <= '8') {
        file += Number(symbol)
        if (file > 8) return null
        continue
      }
      const lower = symbol.toLowerCase()
      const type =
        lower === 'p'
          ? PAWN
          : lower === 'n'
            ? KNIGHT
            : lower === 'b'
              ? BISHOP
              : lower === 'r'
                ? ROOK
                : lower === 'q'
                  ? QUEEN
                  : lower === 'k'
                    ? KING
                    : 0
      if (!type || file > 7) return null
      const square = row * 16 + file
      const piece = type | (symbol === lower ? 0 : WHITE)
      board[square] = piece
      if (type === KING) {
        if (piece === (KING | WHITE)) whiteKing = square
        else blackKing = square
      }
      file++
    }
    if (file !== 8) return null
  }
  if (whiteKing < 0 || blackKing < 0) return null
  const turn = parts[1] === 'b' ? 0 : WHITE
  let castling = 0
  for (const symbol of parts[2]) {
    if (symbol === 'K') castling |= CASTLE_WK
    else if (symbol === 'Q') castling |= CASTLE_WQ
    else if (symbol === 'k') castling |= CASTLE_BK
    else if (symbol === 'q') castling |= CASTLE_BQ
    else if (symbol !== '-') return null
  }
  let ep = -1
  if (parts[3] !== '-') {
    const file = FILES.indexOf(parts[3][0])
    const rank = Number(parts[3][1]) - 1
    if (file < 0 || rank < 0 || rank > 7) return null
    ep = squareOf(file, rank)
  }
  const halfmove = Number(parts[4] ?? 0) || 0
  return { board, turn, castling, ep, halfmove, whiteKing, blackKing }
}

function isAttacked(
  board: Int8Array,
  square: number,
  by: number,
  whiteKing: number,
  blackKing: number,
) {
  // Pawns: a white pawn on square-15 or square-17 attacks square.
  const pawn = PAWN | by
  if (by === WHITE) {
    // A white pawn advances toward a lower index, so its attackers sit higher.
    if (onBoard(square + 15) && board[square + 15] === pawn) return true
    if (onBoard(square + 17) && board[square + 17] === pawn) return true
  } else {
    if (onBoard(square - 15) && board[square - 15] === pawn) return true
    if (onBoard(square - 17) && board[square - 17] === pawn) return true
  }
  const knight = KNIGHT | by
  for (const step of KNIGHT_STEPS) {
    const to = square + step
    if (onBoard(to) && board[to] === knight) return true
  }
  const king = KING | by
  for (const step of KING_STEPS) {
    const to = square + step
    if (onBoard(to) && board[to] === king) return true
  }
  const bishop = BISHOP | by
  const rook = ROOK | by
  const queen = QUEEN | by
  for (const step of BISHOP_STEPS) {
    const to = square + step
    if (onBoard(to) && board[to] === king) return true
    for (let target = to; onBoard(target); target += step) {
      const piece = board[target]
      if (!piece) continue
      if (piece === bishop || piece === queen) return true
      break
    }
  }
  for (const step of ROOK_STEPS) {
    for (let target = square + step; onBoard(target); target += step) {
      const piece = board[target]
      if (!piece) continue
      if (piece === rook || piece === queen) return true
      break
    }
  }
  void whiteKing
  void blackKing
  return false
}

export function legalMoves(position: Position): number[] {
  const colour = position.turn
  const enemy = colour === WHITE ? 0 : WHITE
  const board = position.board
  const moves: number[] = []
  const push = (from: number, to: number, kind = KIND_QUIET, promo = 0) => {
    const move = encodeMove(from, to, kind, promo)
    const next = applyMove(position, move)
    // A move is legal only when the mover's own king is safe after it.
    const king = colour === WHITE ? next.whiteKing : next.blackKing
    if (!isAttacked(next.board, king, enemy, next.whiteKing, next.blackKing))
      moves.push(move)
  }
  for (let square = 0; square < 128; square++) {
    if (!onBoard(square)) continue
    const piece = board[square]
    if (!piece || colourOf(piece) !== colour) continue
    const type = typeOf(piece)
    if (type === PAWN) {
      const forward = colour === WHITE ? -16 : 16
      const startRank = colour === WHITE ? 1 : 6
      const promoRank = colour === WHITE ? 7 : 0
      const one = square + forward
      if (onBoard(one) && !board[one]) {
        if (rankOf(one) === promoRank) {
          for (const promo of [QUEEN, ROOK, BISHOP, KNIGHT])
            push(square, one, KIND_PROMO, promo)
        } else {
          push(square, one)
          const two = one + forward
          if (rankOf(square) === startRank && !board[two])
            push(square, two, KIND_DOUBLE)
        }
      }
      for (const side of [-1, 1]) {
        const target = square + forward + side
        if (!onBoard(target)) continue
        const victim = board[target]
        if (victim && colourOf(victim) === enemy) {
          if (rankOf(target) === promoRank) {
            for (const promo of [QUEEN, ROOK, BISHOP, KNIGHT])
              push(square, target, KIND_PROMO_CAPTURE, promo)
          } else push(square, target, KIND_CAPTURE)
        } else if (target === position.ep && !victim) {
          push(square, target, KIND_EP)
        }
      }
      continue
    }
    if (type === KNIGHT || type === KING) {
      const steps = type === KNIGHT ? KNIGHT_STEPS : KING_STEPS
      for (const step of steps) {
        const target = square + step
        if (!onBoard(target)) continue
        const victim = board[target]
        if (victim && colourOf(victim) === colour) continue
        push(square, target, victim ? KIND_CAPTURE : KIND_QUIET)
      }
      continue
    }
    const steps =
      type === BISHOP
        ? BISHOP_STEPS
        : type === ROOK
          ? ROOK_STEPS
          : BISHOP_STEPS.concat(ROOK_STEPS)
    for (const step of steps) {
      for (let target = square + step; onBoard(target); target += step) {
        const victim = board[target]
        if (!victim) {
          push(square, target)
          continue
        }
        if (colourOf(victim) === enemy)
          push(square, target, KIND_CAPTURE)
        break
      }
    }
  }
  // Castling: the king and the chosen rook must be on their start squares, the
  // squares between them must be empty and the king may not pass an attack.
  if (colour === WHITE) {
    if (
      position.castling & CASTLE_WK &&
      board[116] === (KING | WHITE) &&
      board[119] === (ROOK | WHITE) &&
      !board[117] &&
      !board[118] &&
      !isAttacked(board, 116, 0, 0, 0) &&
      !isAttacked(board, 117, 0, 0, 0) &&
      !isAttacked(board, 118, 0, 0, 0)
    )
      push(116, 118, KIND_CASTLE)
    if (
      position.castling & CASTLE_WQ &&
      board[116] === (KING | WHITE) &&
      board[112] === (ROOK | WHITE) &&
      !board[115] &&
      !board[114] &&
      !board[113] &&
      !isAttacked(board, 116, 0, 0, 0) &&
      !isAttacked(board, 115, 0, 0, 0) &&
      !isAttacked(board, 114, 0, 0, 0)
    )
      push(116, 114, KIND_CASTLE)
  } else {
    if (
      position.castling & CASTLE_BK &&
      board[4] === KING &&
      board[7] === ROOK &&
      !board[5] &&
      !board[6] &&
      !isAttacked(board, 4, WHITE, 0, 0) &&
      !isAttacked(board, 5, WHITE, 0, 0) &&
      !isAttacked(board, 6, WHITE, 0, 0)
    )
      push(4, 6, KIND_CASTLE)
    if (
      position.castling & CASTLE_BQ &&
      board[4] === KING &&
      board[0] === ROOK &&
      !board[3] &&
      !board[2] &&
      !board[1] &&
      !isAttacked(board, 4, WHITE, 0, 0) &&
      !isAttacked(board, 3, WHITE, 0, 0) &&
      !isAttacked(board, 2, WHITE, 0, 0)
    )
      push(4, 2, KIND_CASTLE)
  }
  return moves
}

/** Play a move and return the next position. The given position is unchanged. */
export function applyMove(position: Position, move: number): Position {
  const board = position.board.slice()
  const from = moveFrom(move)
  const to = moveTo(move)
  const kind = moveKind(move)
  const promo = movePromo(move)
  const piece = board[from]
  const colour = colourOf(piece)
  let ep = -1
  let castling = position.castling
  let halfmove = position.halfmove + 1
  board[from] = 0
  if (kind === KIND_EP) {
    board[to + (colour === WHITE ? 16 : -16)] = 0
    halfmove = 0
  } else if (board[to]) {
    halfmove = 0
  }
  board[to] = kind === KIND_PROMO || kind === KIND_PROMO_CAPTURE
    ? promo | colour
    : piece
  if (kind === KIND_DOUBLE) ep = from + (colour === WHITE ? -16 : 16)
  if (typeOf(piece) === PAWN) halfmove = 0
  if (kind === KIND_CASTLE) {
    if (colour === WHITE) {
      if (to === 118) {
        board[119] = 0
        board[117] = ROOK | WHITE
      } else {
        board[112] = 0
        board[115] = ROOK | WHITE
      }
    } else if (to === 6) {
      board[7] = 0
      board[5] = ROOK
    } else {
      board[0] = 0
      board[3] = ROOK
    }
  }
  if (typeOf(piece) === KING) {
    castling &=
      colour === WHITE
        ? ~(CASTLE_WK | CASTLE_WQ)
        : ~(CASTLE_BK | CASTLE_BQ)
  }
  if (from === 112 || to === 112) castling &= ~CASTLE_WQ
  if (from === 119 || to === 119) castling &= ~CASTLE_WK
  if (from === 0 || to === 0) castling &= ~CASTLE_BQ
  if (from === 7 || to === 7) castling &= ~CASTLE_BK
  const whiteKing =
    piece === (KING | WHITE) ? to : position.whiteKing
  const blackKing = piece === KING ? to : position.blackKing
  return {
    board,
    turn: colour === WHITE ? 0 : WHITE,
    castling,
    ep,
    halfmove,
    whiteKing,
    blackKing,
  }
}

const indexFor = (square: number, white: boolean) => {
  const file = fileOf(square)
  const rank = rankOf(square)
  return white ? (7 - rank) * 8 + file : rank * 8 + file
}

const PAWN_TABLE = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
]
const KNIGHT_TABLE = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
]
const BISHOP_TABLE = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
]
const ROOK_TABLE = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0,
]
const QUEEN_TABLE = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
]
const KING_TABLE = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20,
]
const TABLES = [
  [] as number[],
  PAWN_TABLE,
  KNIGHT_TABLE,
  BISHOP_TABLE,
  ROOK_TABLE,
  QUEEN_TABLE,
  KING_TABLE,
]

/** Count the mobility of one side: slider rays plus knight and king steps. */
function mobilityOf(
  board: Int8Array,
  colour: number,
  from: number,
  to: number,
) {
  let score = 0
  for (let square = from; square < to; square++) {
    if (!onBoard(square)) {
      square += 7
      continue
    }
    const piece = board[square]
    if (!piece || colourOf(piece) !== colour) continue
    const type = typeOf(piece)
    if (type === KNIGHT || type === KING) {
      const steps = type === KNIGHT ? KNIGHT_STEPS : KING_STEPS
      for (const step of steps) {
        const target = square + step
        if (!onBoard(target)) continue
        const there = board[target]
        if (!there || colourOf(there) !== colour) score += type === KNIGHT ? 3 : 1
      }
      continue
    }
    if (type === PAWN) continue
    const steps =
      type === BISHOP
        ? BISHOP_STEPS
        : type === ROOK
          ? ROOK_STEPS
          : BISHOP_STEPS.concat(ROOK_STEPS)
    for (const step of steps) {
      for (let target = square + step; onBoard(target); target += step) {
        const there = board[target]
        if (!there) {
          score += 2
          continue
        }
        if (colourOf(there) !== colour) score += 2
        break
      }
    }
  }
  return score
}

function kingSafety(
  board: Int8Array,
  colour: number,
  king: number,
  enemy: number,
) {
  if (king < 0) return 0
  const file = fileOf(king)
  const forward = colour === WHITE ? -16 : 16
  let shield = 0
  for (const offset of [-1, 0, 1]) {
    const near = file + offset
    if (near < 0 || near > 7) continue
    const one = king + forward + offset
    if (onBoard(one) && board[one] === (PAWN | colour)) shield += 1
    const two = one + forward
    if (onBoard(two) && board[two] === (PAWN | colour)) shield += 1
  }
  const pawn = PAWN | colour
  let openFiles = 0
  for (const offset of [-1, 0, 1]) {
    const near = file + offset
    if (near < 0 || near > 7) continue
    let own = false
    for (let square = near; square < 128; square += 16) {
      if (board[square] === pawn) {
        own = true
        break
      }
    }
    if (!own) openFiles += 1
  }
  let attack = 0
  for (let square = 0; square < 128; square++) {
    if (!onBoard(square)) {
      square += 7
      continue
    }
    const piece = board[square]
    if (!piece || colourOf(piece) !== enemy) continue
    const type = typeOf(piece)
    if (type !== QUEEN && type !== ROOK && type !== BISHOP) continue
    const distance =
      Math.abs(fileOf(square) - file) + Math.abs(rankOf(square) - rankOf(king))
    if (distance <= 3) attack += type === QUEEN ? 14 : type === ROOK ? 10 : 6
  }
  return shield * 12 - openFiles * 16 - attack
}

/** Static evaluation in centipawns from White's point of view. */
export function evaluate(position: Position) {
  let score = 0
  let whiteBishops = 0
  let blackBishops = 0
  for (let square = 0; square < 128; square++) {
    if (!onBoard(square)) {
      square += 7
      continue
    }
    const piece = position.board[square]
    if (!piece) continue
    const white = colourOf(piece) === WHITE
    const type = typeOf(piece)
    if (type === BISHOP) white ? whiteBishops++ : blackBishops++
    const table = TABLES[type]
    const value = VALUE[type] + (table[indexFor(square, white)] ?? 0)
    score += white ? value : -value
  }
  if (whiteBishops >= 2) score += 30
  if (blackBishops >= 2) score -= 30
  score +=
    mobilityOf(position.board, WHITE, 0, 128) -
    mobilityOf(position.board, 0, 0, 128)
  score += kingSafety(position.board, WHITE, position.whiteKing, 0)
  score -= kingSafety(position.board, 0, position.blackKing, WHITE)
  score += position.turn === WHITE ? 10 : -10
  return score
}

type Search = {
  nodes: number
  limit: number
  deadline: number
  stopped: boolean
  killers: number[][]
  pv: number[][]
}

const now = () =>
  typeof performance !== 'undefined' ? performance.now() : Date.now()

/** Most valuable victim, least valuable attacker, then promotions. */
function orderMoves(position: Position, moves: number[], ply: number) {
  const scores = new Map<number, number>()
  for (const move of moves) {
    const to = moveTo(move)
    const victim = position.board[to]
    const kind = moveKind(move)
    let score = 0
    if (victim)
      score =
        1000 +
        VALUE[typeOf(victim)] * 10 -
        VALUE[typeOf(position.board[moveFrom(move)])]
    else if (kind === KIND_EP) score = 1050
    else if (kind === KIND_PROMO || kind === KIND_PROMO_CAPTURE)
      score = 900 + VALUE[movePromo(move)]
    scores.set(move, score)
  }
  void ply
  return moves
    .slice()
    .sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0))
}

function quiescence(
  position: Position,
  alpha: number,
  beta: number,
  state: Search,
  ply: number,
): number {
  state.nodes++
  if (state.nodes >= state.limit || now() > state.deadline) {
    state.stopped = true
    return alpha
  }
  const stand = position.turn === WHITE ? evaluate(position) : -evaluate(position)
  if (stand >= beta) return beta
  if (stand > alpha) alpha = stand
  const moves = legalMoves(position).filter((move) => {
    const kind = moveKind(move)
    return (
      kind === KIND_CAPTURE ||
      kind === KIND_EP ||
      kind === KIND_PROMO ||
      kind === KIND_PROMO_CAPTURE
    )
  })
  for (const move of orderMoves(position, moves, ply)) {
    // Delta pruning: a capture that cannot lift the score is not worth a node.
    const victim = position.board[moveTo(move)]
    if (victim && stand + VALUE[typeOf(victim)] + 200 < alpha) continue
    const next = applyMove(position, move)
    const score = -quiescence(next, -beta, -alpha, state, ply + 1)
    if (state.stopped) return alpha
    if (score >= beta) return beta
    if (score > alpha) alpha = score
  }
  return alpha
}

function negamax(
  position: Position,
  depth: number,
  alpha: number,
  beta: number,
  state: Search,
  ply: number,
): number {
  if (state.nodes >= state.limit || now() > state.deadline) {
    state.stopped = true
    return alpha
  }
  state.pv[ply] = []
  const moves = legalMoves(position)
  if (!moves.length) {
    const inCheck = isAttacked(
      position.board,
      position.turn === WHITE ? position.whiteKing : position.blackKing,
      position.turn === WHITE ? 0 : WHITE,
      0,
      0,
    )
    return inCheck ? -MATE + ply : 0
  }
  if (depth <= 0) return quiescence(position, alpha, beta, state, ply)
  const ordered = orderMoves(position, moves, ply)
  let best = -Infinity
  for (const move of ordered) {
    const next = applyMove(position, move)
    const score = -negamax(next, depth - 1, -beta, -alpha, state, ply + 1)
    if (state.stopped) return alpha
    if (score > best) {
      best = score
      if (score > alpha) {
        alpha = score
        state.pv[ply] = [move, ...(state.pv[ply + 1] ?? [])]
      }
    }
    if (alpha >= beta) {
      if (
        moveKind(move) !== KIND_CAPTURE &&
        moveKind(move) !== KIND_EP &&
        moveKind(move) !== KIND_PROMO
      ) {
        state.killers[ply] = state.killers[ply] ?? []
        state.killers[ply][1] = state.killers[ply][0] ?? -1
        state.killers[ply][0] = move
      }
      break
    }
  }
  return alpha
}

/** Search one position. The result is deterministic for the same limits. */
export function analyseFen(fen: string, options: EngineOptions = {}): EngineResult {
  const position = parseFen(fen)
  if (!position) throw new Error('That FEN is not a valid position.')
  const maxDepth = Math.max(1, Math.min(6, Math.floor(options.depth ?? 3)))
  const nodeLimit = Math.max(1000, Math.floor(options.nodes ?? 60_000))
  const timeMs = Math.max(10, options.timeMs ?? 120)
  const state: Search = {
    nodes: 0,
    limit: nodeLimit,
    deadline: now() + timeMs,
    stopped: false,
    killers: [],
    pv: [],
  }
  const rootMoves = legalMoves(position)
  if (!rootMoves.length) {
    const inCheck = isAttacked(
      position.board,
      position.turn === WHITE ? position.whiteKing : position.blackKing,
      position.turn === WHITE ? 0 : WHITE,
      0,
      0,
    )
    // A side with no moves is mated (a loss for it) or stalemated (a draw).
    const cp = inCheck ? (position.turn === WHITE ? -MATE : MATE) : 0
    return {
      cp,
      mate: inCheck ? 0 : null,
      best: null,
      pv: [],
      depth: 0,
      nodes: 0,
    }
  }
  let bestMove = rootMoves[0]
  let bestScore = 0
  let reachDepth = 0
  let lastPv: number[] = [rootMoves[0]]
  for (let depth = 1; depth <= maxDepth; depth++) {
    let alpha = -Infinity
    let localBest = bestMove
    let localScore = -Infinity
    state.pv = []
    state.pv[0] = []
    for (const move of orderMoves(position, rootMoves, 0)) {
      const next = applyMove(position, move)
      const score = -negamax(next, depth - 1, -Infinity, -alpha, state, 1)
      if (state.stopped) break
      if (score > localScore) {
        localScore = score
        localBest = move
        if (score > alpha) {
          alpha = score
          lastPv = [move, ...(state.pv[1] ?? [])]
        }
      }
    }
    if (state.stopped) break
    bestMove = localBest
    bestScore = localScore
    reachDepth = depth
    if (Math.abs(bestScore) > MATE_LIMIT) break
  }
  const whiteScore = position.turn === WHITE ? bestScore : -bestScore
  const mate =
    Math.abs(whiteScore) > MATE_LIMIT
      ? Math.sign(whiteScore) *
        Math.max(0, Math.ceil((MATE - Math.abs(whiteScore)) / 2))
      : null
  return {
    cp: Math.round(whiteScore),
    mate,
    best: uciFromMove(bestMove),
    pv: lastPv.map(uciFromMove),
    depth: reachDepth,
    nodes: state.nodes,
  }
}

export type RootScore = { uci: string; cp: number }

/**
 * Every legal root move with its score, best first. Bots use this to choose
 * between moves by strength instead of always taking the top line.
 */
export function rootScores(fen: string, options: EngineOptions = {}): RootScore[] {
  const position = parseFen(fen)
  if (!position) throw new Error('That FEN is not a valid position.')
  const depth = Math.max(1, Math.min(6, Math.floor(options.depth ?? 3)))
  const moves = legalMoves(position)
  if (!moves.length) return []
  const state: Search = {
    nodes: 0,
    limit: Math.max(1000, Math.floor(options.nodes ?? 60_000)),
    deadline: now() + Math.max(10, options.timeMs ?? 120),
    stopped: false,
    killers: [],
    pv: [],
  }
  const scores: RootScore[] = []
  for (const move of orderMoves(position, moves, 0)) {
    const next = applyMove(position, move)
    const score = -negamax(next, depth - 1, -Infinity, Infinity, state, 1)
    if (state.stopped) break
    const whiteScore = position.turn === WHITE ? score : -score
    scores.push({ uci: uciFromMove(move), cp: Math.round(whiteScore) })
  }
  return scores.sort((a, b) => b.cp - a.cp)
}

/** Perft counts used by the tests to check move generation. */
export function perft(fen: string, depth: number): number {
  const position = parseFen(fen)
  if (!position) throw new Error('bad fen')
  if (depth === 0) return 1
  let total = 0
  for (const move of legalMoves(position)) {
    if (depth === 1) {
      total++
      continue
    }
    total += perftPosition(applyMove(position, move), depth - 1)
  }
  return total
}
function perftPosition(position: Position, depth: number): number {
  if (depth === 0) return 1
  let total = 0
  for (const move of legalMoves(position)) {
    total += depth === 1 ? 1 : perftPosition(applyMove(position, move), depth - 1)
  }
  return total
}
