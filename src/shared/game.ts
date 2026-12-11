import { Chess, type Color, type Square } from 'chess.js'
import { categoryFor, validControl, type Pool } from './rating'
import {
  applyVariantMove,
  isRuleVariant,
  positionAt,
  startFenFor,
  variantPgn,
  variantResult,
} from './variants'

export const CONTROLS = [
  { minutes: 3, increment: 2 },
  { minutes: 5, increment: 0 },
  { minutes: 10, increment: 0 },
  { minutes: 15, increment: 10 },
] as const
export const DAILY_CONTROLS = [1, 3, 7] as const
export type Variant =
  | 'standard'
  | 'koth'
  | 'threecheck'
  | 'chess960'
  | 'antichess'
  | 'atomic'
  | 'horde'
  | 'crazyhouse'
  | 'racingkings'
export const VARIANTS: { id: Variant; name: string; note: string }[] = [
  { id: 'standard', name: 'Standard', note: 'Classic chess rules' },
  {
    id: 'chess960',
    name: 'Chess960',
    note: 'Random back rank; 960 castling',
  },
  { id: 'koth', name: 'King of the Hill', note: 'March your king to the centre' },
  {
    id: 'threecheck',
    name: 'Three-check',
    note: 'Give check three times to win',
  },
  {
    id: 'antichess',
    name: 'Antichess',
    note: 'Captures forced; lose all pieces to win',
  },
  { id: 'atomic', name: 'Atomic', note: 'Every capture explodes nearby pieces' },
  { id: 'horde', name: 'Horde', note: 'A pawn horde against a full army' },
  {
    id: 'crazyhouse',
    name: 'Crazyhouse',
    note: 'Captured pieces return as pocket drops',
  },
  {
    id: 'racingkings',
    name: 'Racing Kings',
    note: 'Race your king to the eighth rank',
  },
]
export const START_FEN = new Chess().fen()
export function variantLabel(variant: Variant) {
  return VARIANTS.find((entry) => entry.id === variant)?.name ?? 'Standard'
}
export type Player = { id: string; name: string; sub: string | null }
export type Game = {
  id: string
  code: string
  revision: number
  public: boolean
  status: 'waiting' | 'playing' | 'finished' | 'cancelled'
  white: Player | null
  black: Player | null
  pgn: string
  fen: string
  // The position the game started from. Chess960 randomises it, Horde uses an
  // asymmetric army and Crazyhouse starts with pocket notation, so the start
  // cannot be assumed to be the standard one.
  startFen: string
  moves: string[]
  // Milliseconds spent on each half-move, in order. Older stored games and
  // daily games have no list; fair play treats a missing list as unknown.
  times?: number[]
  minutes: number
  increment: number
  // Daily (correspondence) games count time in days per move and never tick
  // in real time; the clock fields hold the remaining bank in milliseconds.
  days: number | null
  variant: Variant
  checks: { w: number; b: number }
  rated: boolean
  pool: Pool
  whiteRating: number | null
  blackRating: number | null
  whiteRatingAfter: number | null
  blackRatingAfter: number | null
  whiteMs: number
  blackMs: number
  tickAt: number
  createdAt: number
  // When the second player sat down and the clocks started. Older stored
  // games have no value, and Watch falls back to the creation time.
  startedAt: number | null
  result: '1-0' | '0-1' | '½-½' | null
  reason: string | null
  drawOffer: Color | null
  takebackOffer: Color | null
  rematchOffer: Color | null
  rematchGameId: string | null
  // Tournament games keep their identity so results can be aggregated later.
  tournamentId: string | null
  tournamentRound: number | null
  // A bot game holds the ladder bot's id. The bot seat is a normal player row
  // (`bot:<id>`), so every other game rule applies unchanged.
  botId: string | null
  // A calibration game is a rated bot game that counts toward the 10-game
  // rating placement. Defaults to false for games stored before it existed.
  calibration: boolean
}
export type PublicGame = Omit<Game, 'white' | 'black'> & {
  white: { name: string } | null
  black: { name: string } | null
  seat: Color | null
  serverNow: number
  // Present when this is a game against the site bots.
  bot?: {
    id: string
    name: string
    rating: number
    avatar: string
    style: string
    uciElo: number
  } | null
}
export class GameError extends Error {}
export function chessFor(game: Pick<Game, 'pgn' | 'fen'>) {
  const chess = new Chess()
  if (game.pgn) chess.loadPgn(game.pgn)
  else if (game.fen) chess.load(game.fen)
  return chess
}
export function seatFor(game: Game, id: string): Color | null {
  return game.white?.id === id ? 'w' : game.black?.id === id ? 'b' : null
}
export function remaining(
  game: Pick<Game, 'status' | 'fen' | 'whiteMs' | 'blackMs' | 'tickAt'>,
  color: Color,
  now: number,
) {
  const ticking = game.status === 'playing' && game.fen.split(' ')[1] === color
  return Math.max(
    0,
    (color === 'w' ? game.whiteMs : game.blackMs) -
      (ticking ? Math.max(0, now - game.tickAt) : 0),
  )
}
export function finish(
  game: Game,
  result: Game['result'],
  reason: string,
  now: number,
): Game {
  return {
    ...game,
    whiteMs: remaining(game, 'w', now),
    blackMs: remaining(game, 'b', now),
    status: 'finished',
    result,
    reason,
    drawOffer: null,
    takebackOffer: null,
    tickAt: now,
  }
}
export function settleClock(game: Game, now: number): Game {
  if (game.status !== 'playing') return game
  const turn = game.fen.split(' ')[1] as Color
  if (remaining(game, turn, now) > 0) return game
  // Variant positions may have no king (Horde) or lose kings (Atomic), so the
  // material test below only applies to chess.js positions.
  if (isRuleVariant(game.variant))
    return finish(game, turn === 'w' ? '0-1' : '1-0', 'Time out', now)
  // A bare king cannot win on time. Other low-material positions are handled
  // by chess.js's insufficient-material detection after every legal move.
  const other = turn === 'w' ? 'b' : 'w'
  const hasMaterial = new Chess(game.fen)
    .board()
    .flat()
    .some((p) => p?.color === other && p.type !== 'k')
  return finish(
    game,
    hasMaterial ? (turn === 'w' ? '0-1' : '1-0') : '½-½',
    hasMaterial ? 'Time out' : 'Insufficient material',
    now,
  )
}
/** King of the Hill: a king on one of the four central squares wins. */
function centralKing(chess: Chess, color: 'w' | 'b') {
  return chess
    .board()
    .flat()
    .some(
      (piece) =>
        piece?.type === 'k' &&
        piece.color === color &&
        ['d4', 'e4', 'd5', 'e5'].includes(piece.square),
    )
}
/** Replays a game to rebuild the checks delivered by each side. */
export function countChecks(moves: string[]) {
  const chess = new Chess()
  const checks = { w: 0, b: 0 }
  for (let index = 0; index < moves.length; index++) {
    chess.move(moves[index])
    const mover = index % 2 === 0 ? 'w' : 'b'
    if (chess.inCheck()) checks[mover] += 1
  }
  return checks
}
function clockedMove(
  game: Game,
  seat: Color,
  now: number,
): Pick<
  Game,
  'whiteMs' | 'blackMs' | 'tickAt' | 'drawOffer' | 'takebackOffer' | 'times'
> {
  return {
    tickAt: now,
    drawOffer: null,
    takebackOffer: null,
    times:
      game.days || !game.tickAt
        ? game.times
        : [...(game.times ?? []), Math.max(0, now - game.tickAt)],
    // Daily games reset the mover's clock to the full per-move allowance; a
    // live game adds its increment instead.
    whiteMs: game.days
      ? seat === 'w'
        ? game.days * 86400000
        : remaining(game, 'w', now)
      : remaining(game, 'w', now) + (seat === 'w' ? game.increment * 1000 : 0),
    blackMs: game.days
      ? seat === 'b'
        ? game.days * 86400000
        : remaining(game, 'b', now)
      : remaining(game, 'b', now) + (seat === 'b' ? game.increment * 1000 : 0),
  }
}
function moveRuleVariantGame(
  game: Game,
  actor: string,
  from: string,
  to: string,
  promotion: string | undefined,
  now: number,
  drop?: string,
): Game {
  const variant = game.variant
  if (game.status !== 'playing')
    throw new GameError('This game is not in play.')
  const seat = seatFor(game, actor)
  const turn = (game.fen.split(' ')[1] || 'w') as Color
  if (!seat || seat !== turn) throw new GameError('Wait for your turn.')
  const dropping = !!drop
  if (
    (!dropping && !/^[a-h][1-8]$/.test(from)) ||
    !/^[a-h][1-8]$/.test(to) ||
    (promotion && !/^[qrbn]$/.test(promotion)) ||
    (drop !== undefined &&
      !/^(?:pawn|knight|bishop|rook|queen|[pnbrq])$/.test(drop))
  )
    throw new GameError('Invalid move.')
  const applied = applyVariantMove(
    variant,
    game.fen,
    from,
    to,
    promotion,
    drop,
  )
  if (!applied) throw new GameError('That move is not legal.')
  const moves = [...game.moves, applied.san]
  const next: Game = {
    ...game,
    fen: applied.fen,
    moves,
    pgn: variantPgn(variant, game.startFen, moves, variantLabel(variant)),
    ...clockedMove(game, seat, now),
  }
  const outcome = variantResult(variant, applied.position)
  return outcome
    ? finish(next, outcome.result, outcome.reason, now)
    : next
}
export function moveGame(
  game: Game,
  actor: string,
  from: string,
  to: string,
  promotion: string | undefined,
  now: number,
  drop?: string,
): Game {
  const settled = settleClock(game, now)
  if (settled !== game) return settled
  if (game.status !== 'playing')
    throw new GameError('This game is not in play.')
  if (isRuleVariant(game.variant))
    return moveRuleVariantGame(game, actor, from, to, promotion, now, drop)
  const chess = chessFor(game)
  const seat = seatFor(game, actor)
  if (!seat || seat !== chess.turn()) throw new GameError('Wait for your turn.')
  if (
    !/^[a-h][1-8]$/.test(from) ||
    !/^[a-h][1-8]$/.test(to) ||
    (promotion && !/^[qrbn]$/.test(promotion))
  )
    throw new GameError('Invalid move.')
  try {
    chess.move({ from: from as Square, to: to as Square, promotion })
  } catch {
    throw new GameError('That move is not legal.')
  }
  const checks = { ...(game.checks ?? { w: 0, b: 0 }) }
  if (chess.inCheck()) checks[seat] += 1
  const variant = game.variant ?? 'standard'
  let next: Game = {
    ...game,
    variant,
    days: game.days ?? null,
    checks,
    pgn: chess.pgn(),
    fen: chess.fen(),
    moves: chess.history(),
    ...clockedMove(game, seat, now),
  }
  if (chess.isCheckmate())
    next = finish(next, seat === 'w' ? '1-0' : '0-1', 'Checkmate', now)
  else if (variant === 'koth' && centralKing(chess, seat))
    next = finish(next, seat === 'w' ? '1-0' : '0-1', 'King of the Hill', now)
  else if (variant === 'threecheck' && checks[seat] >= 3)
    next = finish(next, seat === 'w' ? '1-0' : '0-1', 'Three checks', now)
  else if (chess.isDraw())
    next = finish(
      next,
      '½-½',
      chess.isStalemate()
        ? 'Stalemate'
        : chess.isThreefoldRepetition()
          ? 'Threefold repetition'
          : chess.isInsufficientMaterial()
            ? 'Insufficient material'
            : 'Fifty-move rule',
      now,
    )
  return next
}
// Take back every ply back to the requesting player's turn, always removing at
// least one move. Clocks are not rewound; they keep running from the new
// position, which matches how takebacks behave on chess sites.
function undoRuleVariantMoves(game: Game, actor: string, now: number): Game {
  const seat = seatFor(game, actor)
  if (!seat) throw new GameError('Only the players can take back moves.')
  if (game.status !== 'playing')
    throw new GameError('This game is not in play.')
  if (!game.moves.length)
    throw new GameError('There are no moves to take back.')
  let plies = game.moves.length - 1
  let snapshot = positionAt(game.variant, game.startFen, game.moves, plies)
  while (snapshot && snapshot.turn !== seat && plies > 0) {
    plies -= 1
    snapshot = positionAt(game.variant, game.startFen, game.moves, plies)
  }
  if (!snapshot) throw new GameError('There are no moves to take back.')
  const moves = game.moves.slice(0, plies)
  return {
    ...game,
    fen: snapshot.fen,
    moves,
    pgn: variantPgn(game.variant, game.startFen, moves, variantLabel(game.variant)),
    tickAt: now,
    drawOffer: null,
    takebackOffer: null,
  }
}
export function undoMoves(game: Game, actor: string, now: number): Game {
  if (isRuleVariant(game.variant)) return undoRuleVariantMoves(game, actor, now)
  const seat = seatFor(game, actor)
  if (!seat) throw new GameError('Only the players can take back moves.')
  if (game.status !== 'playing')
    throw new GameError('This game is not in play.')
  const chess = chessFor(game)
  if (!chess.history().length)
    throw new GameError('There are no moves to take back.')
  chess.undo()
  while (chess.history().length && chess.turn() !== seat) chess.undo()
  return {
    ...game,
    pgn: chess.pgn(),
    fen: chess.fen(),
    moves: chess.history(),
    checks: countChecks(chess.history()),
    tickAt: now,
    drawOffer: null,
    takebackOffer: null,
  }
}
export function newGame(
  player: Player,
  options: {
    minutes: number
    increment: number
    public: boolean
    color: Color
    rated?: boolean
    days?: number | null
    variant?: Variant
    tournamentId?: string | null
    tournamentRound?: number | null
    botId?: string | null
    calibration?: boolean
  },
  now: number,
): Game {
  const days =
    typeof options.days === 'number' &&
    (DAILY_CONTROLS as readonly number[]).includes(options.days)
      ? options.days
      : null
  if (!days && !validControl(options.minutes, options.increment))
    throw new GameError('Choose a valid time control.')
  const minutes = days ? 0 : options.minutes
  const increment = days ? 0 : options.increment
  const variant = options.variant ?? 'standard'
  const startFen = startFenFor(variant)
  return {
    id: crypto.randomUUID(),
    code: Array.from(
      crypto.getRandomValues(new Uint8Array(8)),
      (n) => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 29],
    ).join(''),
    revision: 0,
    public: options.public,
    status: 'waiting',
    white: options.color === 'w' ? player : null,
    black: options.color === 'b' ? player : null,
    pgn: '',
    fen: startFen,
    startFen,
    moves: [],
    minutes,
    increment,
    days,
    variant: options.variant ?? 'standard',
    checks: { w: 0, b: 0 },
    rated: !!options.rated,
    pool: days ? 'daily' : categoryFor(minutes, increment),
    whiteRating: null,
    blackRating: null,
    whiteRatingAfter: null,
    blackRatingAfter: null,
    whiteMs: days ? days * 86400000 : minutes * 60000,
    blackMs: days ? days * 86400000 : minutes * 60000,
    tickAt: now,
    createdAt: now,
    startedAt: null,
    result: null,
    reason: null,
    drawOffer: null,
    takebackOffer: null,
    rematchOffer: null,
    rematchGameId: null,
    tournamentId: options.tournamentId ?? null,
    tournamentRound: options.tournamentRound ?? null,
    botId: options.botId ?? null,
    calibration: options.calibration ?? false,
  }
}
export function joinGame(game: Game, player: Player, now: number): Game {
  if (seatFor(game, player.id)) return game
  if (game.status !== 'waiting')
    throw new GameError('This game already has two players.')
  return {
    ...game,
    white: game.white ?? player,
    black: game.black ?? player,
    status: 'playing',
    tickAt: now,
    startedAt: game.startedAt ?? now,
  }
}
export function publicGame(game: Game, id: string, now: number): PublicGame {
  return {
    ...game,
    white: game.white && { name: game.white.name },
    black: game.black && { name: game.black.name },
    seat: seatFor(game, id),
    serverNow: now,
  }
}

// Authenticated seats follow their Freebuff subject across devices. A guest
// cookie alone never grants access to a seat belonging to a signed-in account.
export function actorFor(game: Game, player: Player) {
  for (const member of [game.white, game.black]) {
    if (
      member &&
      (member.sub ? member.sub === player.sub : member.id === player.id)
    )
      return member.id
  }
  return ''
}
