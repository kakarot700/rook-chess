// The bot ladder. Every bot has a strength level, a time budget, an opening
// repertoire and a small human-mistake policy; the worker plays its moves
// through the normal game path so clocks and results stay authoritative.
import { Chess, type Move } from 'chess.js'
import { analyseFen, parseFen, evaluate, rootScores } from './engine'
import { bookMoves } from './openings'

export type BotTier =
  | 'beginner'
  | 'novice'
  | 'intermediate'
  | 'advanced'
  | 'master'

export const BOT_TIERS: { id: BotTier; label: string; note: string }[] = [
  { id: 'beginner', label: 'Beginner', note: 'Loose play and clear mistakes.' },
  { id: 'novice', label: 'Novice', note: 'Sees short tactics, still slips.' },
  { id: 'intermediate', label: 'Intermediate', note: 'Counts a short line.' },
  { id: 'advanced', label: 'Advanced', note: 'Punishes loose pieces.' },
  { id: 'master', label: 'Master', note: 'Deep search, no free pieces.' },
]

export type Bot = {
  id: string
  name: string
  rating: number
  tier: BotTier
  /** The strength target the engine aims for. */
  uciElo: number
  /** Short style label. */
  style: string
  blurb: string
  /** Avatar colour used on the ladder, the board seat and the bot profile. */
  avatar: string
  /** The rating band shown on the ladder. */
  ratingRange: [number, number]
  /** Full-width plies searched per move by the site engine. */
  depth: number
  /** Stockfish depth cap for this level. null means no cap (time only). */
  engineDepth: number | null
  /** Wall-clock budget for one move, in milliseconds. */
  moveTimeMs: number
  /** Node cap for one move. */
  nodes: number
  /** Chance of a deliberate human-like weak move. Zero from 1400 up. */
  mistakeChance: number
  /** How much evaluation a deliberate mistake may give up, in centipawns. */
  mistakeWindow: number
  /** Softmax temperature used to pick among good moves. */
  temperature: number
  /** Opening moves this bot likes, in SAN. */
  repertoire: string[]
}

const LEVELS: {
  id: string
  name: string
  rating: number
  tier: BotTier
  style: string
  blurb: string
  avatar: string
  repertoire: string[]
}[] = [
  {
    id: 'pip',
    name: 'Pip',
    rating: 500,
    tier: 'beginner',
    style: 'Scatter',
    blurb: 'Moves quickly and rarely looks at your threats.',
    avatar: 'rose',
    repertoire: ['e4', 'd4', 'Nf3'],
  },
  {
    id: 'nova',
    name: 'Nova',
    rating: 800,
    tier: 'beginner',
    style: 'Material',
    blurb: 'Grabs any piece that is left undefended.',
    avatar: 'amber',
    repertoire: ['e4', 'c4', 'Nf3'],
  },
  {
    id: 'milo',
    name: 'Milo',
    rating: 1000,
    tier: 'novice',
    style: 'Trades',
    blurb: 'Sees one move back. Happy to swap pieces.',
    avatar: 'violet',
    repertoire: ['d4', 'e4', 'Nf3'],
  },
  {
    id: 'sage',
    name: 'Sage',
    rating: 1200,
    tier: 'intermediate',
    style: 'Positional',
    blurb: 'Builds a slow centre and keeps pieces active.',
    avatar: 'teal',
    repertoire: ['d4', 'c4', 'g3'],
  },
  {
    id: 'vera',
    name: 'Vera',
    rating: 1500,
    tier: 'intermediate',
    style: 'Solid',
    blurb: 'Patient defence. Waits for a loose piece.',
    avatar: 'slate',
    repertoire: ['e4', 'd4', 'c4', 'Nf3'],
  },
  {
    id: 'kestrel',
    name: 'Kestrel',
    rating: 1800,
    tier: 'advanced',
    style: 'Attacking',
    blurb: 'Pushes at your king and looks for the open file.',
    avatar: 'orange',
    repertoire: ['e4', 'd4', 'b3'],
  },
  {
    id: 'talon',
    name: 'Talon',
    rating: 2000,
    tier: 'advanced',
    style: 'Tactical',
    blurb: 'Watches the recapture and the fork.',
    avatar: 'blue',
    repertoire: ['e4', 'd4', 'Nf3', 'c4'],
  },
  {
    id: 'zephyr',
    name: 'Zephyr',
    rating: 2200,
    tier: 'master',
    style: 'Precise',
    blurb: 'Quiet moves that keep every piece working.',
    avatar: 'green',
    repertoire: ['d4', 'c4', 'e4', 'Nf3'],
  },
  {
    id: 'titan',
    name: 'Titan',
    rating: 2400,
    tier: 'master',
    style: 'Punishing',
    blurb: 'Deep search on the ladder. No free pieces.',
    avatar: 'red',
    repertoire: ['e4', 'd4', 'c4', 'Nf3'],
  },
]

type Tuning = {
  depth: number
  engineDepth: number | null
  moveTimeMs: number
  nodes: number
  mistakeChance: number
  mistakeWindow: number
  temperature: number
}

/** One row per level: deeper search and more time as the rating climbs. */
export function tuneLevel(uciElo: number): Tuning {
  if (uciElo <= 500)
    return { depth: 1, engineDepth: 1, moveTimeMs: 60, nodes: 4000, mistakeChance: 0.45, mistakeWindow: 350, temperature: 90 }
  if (uciElo <= 800)
    return { depth: 2, engineDepth: 2, moveTimeMs: 80, nodes: 8000, mistakeChance: 0.34, mistakeWindow: 260, temperature: 60 }
  if (uciElo <= 1000)
    return { depth: 2, engineDepth: 3, moveTimeMs: 100, nodes: 16000, mistakeChance: 0.24, mistakeWindow: 180, temperature: 40 }
  if (uciElo <= 1200)
    return { depth: 2, engineDepth: 5, moveTimeMs: 130, nodes: 24000, mistakeChance: 0.12, mistakeWindow: 120, temperature: 25 }
  if (uciElo <= 1400)
    return { depth: 3, engineDepth: 5, moveTimeMs: 150, nodes: 32000, mistakeChance: 0.04, mistakeWindow: 70, temperature: 16 }
  if (uciElo <= 1500)
    return { depth: 3, engineDepth: 6, moveTimeMs: 180, nodes: 40000, mistakeChance: 0, mistakeWindow: 0, temperature: 12 }
  if (uciElo <= 1800)
    return { depth: 3, engineDepth: 8, moveTimeMs: 240, nodes: 64000, mistakeChance: 0, mistakeWindow: 0, temperature: 6 }
  if (uciElo <= 2000)
    return { depth: 3, engineDepth: 10, moveTimeMs: 300, nodes: 90000, mistakeChance: 0, mistakeWindow: 0, temperature: 3 }
  if (uciElo <= 2200)
    return { depth: 4, engineDepth: 12, moveTimeMs: 400, nodes: 140000, mistakeChance: 0, mistakeWindow: 0, temperature: 1.5 }
  return { depth: 4, engineDepth: null, moveTimeMs: 500, nodes: 200000, mistakeChance: 0, mistakeWindow: 0, temperature: 0 }
}

export const BOTS: Bot[] = LEVELS.map((level) => {
  const tuning = tuneLevel(level.rating)
  return {
    ...level,
    uciElo: level.rating,
    ratingRange: [Math.max(400, level.rating - 50), level.rating + 50],
    ...tuning,
  }
})

export function botById(id: string) {
  return BOTS.find((bot) => bot.id === id)
}

/** The player record used for the bot seat inside a normal game. */
export function botPlayer(bot: Bot) {
  return { id: `bot:${bot.id}`, name: bot.name, sub: null }
}

/** Side-to-move evaluation in centipawns, used for bot draw decisions. */
export function evaluateFen(fen: string, _bot: Bot) {
  const position = parseFen(fen)
  if (!position) return 0
  const white = evaluate(position)
  return position.turn === 8 ? white : -white
}

/** Small deterministic PRNG so tests and replays pick the same moves. */
function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x9e3779b9) >>> 0
    let z = state
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
    return ((z ^ (z >>> 15)) >>> 0) / 4294967296
  }
}

export type BotMove = { from: string; to: string; promotion?: string }

function toBotMove(move: Move): BotMove {
  return move.promotion
    ? { from: move.from, to: move.to, promotion: move.promotion }
    : { from: move.from, to: move.to }
}

/**
 * The opening move this bot would like, or null once it is out of the book.
 * Every bot has several first moves and follows the shared book at random, so
 * two games never open the same way.
 */
export function openingChoice(
  history: string[],
  bot: Bot,
  random: () => number = Math.random,
): string | null {
  if (history.length >= 10) return null
  const options = bookMoves(history)
  if (!options.length) return null
  if (!history.length) {
    const mine = options.filter((entry) => bot.repertoire.includes(entry.move))
    const pool = mine.length ? mine : options
    return pool[Math.floor(random() * pool.length)].move
  }
  return options[Math.floor(random() * options.length)].move
}

/**
 * Picks one legal move for the bot. The seed keeps the choice stable for the
 * same game and ply, so a retried request never changes history.
 */
export function chooseBotMove(
  fen: string,
  bot: Bot,
  seed = 1,
  history: string[] = [],
): BotMove | null {
  const chess = new Chess(fen)
  const legal = chess.moves({ verbose: true })
  if (!legal.length) return null
  const random = seeded(seed)

  // The opening repertoire comes first: it is legal book theory, not a search.
  const book = openingChoice(history, bot, random)
  if (book) {
    try {
      const move = new Chess(fen).move(book)
      return toBotMove(move)
    } catch {
      /* Fall through to the search if the book move does not fit. */
    }
  }

  const scored = rootScores(fen, {
    depth: bot.depth,
    timeMs: bot.moveTimeMs,
    nodes: bot.nodes,
  })
  if (!scored.length) return toBotMove(legal[0])
  const best = scored[0]

  // Human feel: a deliberate but reasonable weak move, picked from the good
  // alternatives only. It never picks a random legal move or a queen hang.
  if (bot.mistakeChance > 0 && scored.length > 2 && random() < bot.mistakeChance) {
    const window = scored.filter(
      (entry) =>
        entry.cp >= best.cp - bot.mistakeWindow && entry.cp < best.cp && entry.cp > -900,
    )
    if (window.length) {
      const pick = window[Math.floor(random() * window.length)]
      return moveFor(chess, pick.uci) ?? toBotMove(legal[0])
    }
  }

  // Softmax over the best few moves, so the same bot does not repeat itself.
  const pool = scored.slice(0, bot.temperature > 0 ? 4 : 1)
  if (pool.length > 1 && bot.temperature > 0) {
    const weights = pool.map((entry) =>
      Math.exp((entry.cp - best.cp) / bot.temperature),
    )
    const total = weights.reduce((sum, value) => sum + value, 0)
    let roll = random() * total
    for (let index = 0; index < pool.length; index++) {
      roll -= weights[index]
      if (roll <= 0) {
        const chosen = moveFor(chess, pool[index].uci)
        if (chosen) return chosen
        break
      }
    }
  }
  return moveFor(chess, best.uci) ?? toBotMove(legal[0])
}

function moveFor(chess: Chess, uci: string): BotMove | null {
  try {
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    })
    return toBotMove(move)
  } catch {
    return null
  }
}

/** The static evaluation of one position, for tests and bot draw decisions. */
export function positionScore(fen: string, depth = 2) {
  return analyseFen(fen, { depth }).cp
}
