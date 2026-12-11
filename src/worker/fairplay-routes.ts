// Fair-play routes: compute signals from stored games, store one flag per game
// per player, and let a moderator list, read, dismiss or escalate a flag.
import type { Hono } from 'hono'
import { Chess } from 'chess.js'
import { analyseFen, type EngineResult } from '../shared/engine'
import { buildReview, type RawMove } from '../shared/review'
import { isBookMove, sanForUci } from '../shared/book'
import {
  bandFor,
  shouldFlag,
  scoreGame,
  type FairPlayReport,
  type SignalId,
} from '../shared/fairplay'
import { moderatorGate, audit } from './moderation-routes'
import type { Game } from '../shared/game'

export const FAIRPLAY_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS fairplay_flags (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, player_key TEXT NOT NULL, username TEXT NOT NULL, colour TEXT NOT NULL, rating REAL, band TEXT NOT NULL, score INTEGER NOT NULL, reasons TEXT NOT NULL, signals TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, reviewed_at INTEGER, reviewer TEXT, UNIQUE(game_id, player_key))",
  'CREATE INDEX IF NOT EXISTS fairplay_flags_status ON fairplay_flags(status, created_at)',
  'CREATE INDEX IF NOT EXISTS fairplay_flags_player ON fairplay_flags(player_key, created_at)',
]

type FlagRow = {
  id: string
  game_id: string
  player_key: string
  username: string
  colour: string
  rating: number | null
  band: string
  score: number
  reasons: string
  signals: string
  status: string
  note: string
  created_at: number
  reviewed_at: number | null
  reviewer: string | null
}

type GameRow = {
  id: string
  state: string
  status: string
  created_at: number
}

function keyFor(row: { sub: string | null; id: string | null }) {
  if (!row.id) return null
  if (row.id.startsWith('bot:')) return null
  return row.sub ? `u:${row.sub}` : `g:${row.id}`
}

function loadGame(raw: string): Game {
  return JSON.parse(raw) as Game
}

/** Evaluate one stored game and return the per-player signal report. */
export function measureGame(game: Game) {
  const chess = new Chess(game.startFen)
  const positions = [chess.fen()]
  const played: { san: string; uci: string; color: 'w' | 'b'; fenBefore: string; to: string; piece: string; capture: boolean }[] = []
  const pieceCounts: number[] = []
  for (const san of game.moves) {
    const fenBefore = chess.fen()
    const move = chess.move(san)
    played.push({
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion ?? ''}`,
      color: move.color,
      fenBefore,
      to: move.to,
      piece: move.piece,
      capture: !!move.captured,
    })
    const board = chess.board()
    let pieces = 0
    for (const rank of board) for (const square of rank) if (square) pieces += 1
    pieceCounts.push(pieces)
    positions.push(chess.fen())
  }
  const evaluations: EngineResult[] = positions.map((fen) =>
    analyseFen(fen, { depth: 2, nodes: 20_000, timeMs: 60 }),
  )
  const moves: RawMove[] = played.map((move, index) => {
    const best = evaluations[index].best
    return {
      ply: index + 1,
      san: move.san,
      color: move.color,
      uci: move.uci,
      cpBefore: evaluations[index].cp,
      cpAfter: evaluations[index + 1].cp,
      best,
      bestSan: sanForUci(move.fenBefore, best),
      book: isBookMove(move.fenBefore, move.san),
      sacrifice: false,
    }
  })
  const review = buildReview({
    gameId: game.id,
    moves,
    depth: 2,
    engine: 'Rook fair-play check',
    now: Date.now(),
  })
  const top = { w: { hit: 0, graded: 0 }, b: { hit: 0, graded: 0 } }
  for (const move of review.moves) {
    if (move.book) continue
    top[move.color].graded += 1
    if (move.best && move.best === move.uci) top[move.color].hit += 1
  }
  return {
    accuracy: review.accuracy,
    topShare: {
      w: top.w.graded ? top.w.hit / top.w.graded : null,
      b: top.b.graded ? top.b.hit / top.b.graded : null,
    },
    pieceCounts,
  }
}

type PlayerSide = {
  colour: 'w' | 'b'
  key: string
  username: string
  rating: number | null
}

function sides(game: Game): PlayerSide[] {
  const out: PlayerSide[] = []
  for (const colour of ['w', 'b'] as const) {
    const seat = colour === 'w' ? game.white : game.black
    const key = seat ? keyFor({ sub: seat.sub, id: seat.id }) : null
    if (!seat || !key) continue
    out.push({
      colour,
      key,
      username: seat.name,
      rating: colour === 'w' ? game.whiteRating : game.blackRating,
    })
  }
  return out
}

/** Short wins against higher-rated opponents in the last week. */
async function recentWins(db: D1Database, key: string, now: number) {
  const rows = await db
    .prepare(
      "SELECT state FROM games WHERE status = 'finished' AND created_at > ? AND (white_sub = ? OR black_sub = ? OR white_id = ? OR black_id = ?) ORDER BY created_at DESC LIMIT 40",
    )
    .bind(now - 14 * 86_400_000, key.startsWith('u:') ? key.slice(2) : '', key.startsWith('u:') ? key.slice(2) : '', key.startsWith('g:') ? key.slice(2) : '', key.startsWith('g:') ? key.slice(2) : '')
    .all<{ state: string }>()
  const wins: { opponentRating: number | null; plies: number; endedAt: number }[] = []
  for (const row of rows.results) {
    const game = loadGame(row.state)
    for (const side of sides(game)) {
      if (side.key !== key) continue
      const won = side.colour === 'w' ? game.result === '1-0' : game.result === '0-1'
      if (!won) continue
      wins.push({
        opponentRating: side.colour === 'w' ? game.blackRating : game.whiteRating,
        plies: game.moves.length,
        endedAt: game.tickAt || game.createdAt,
      })
    }
  }
  return wins
}

export type ComputedFlag = {
  gameId: string
  playerKey: string
  username: string
  colour: 'w' | 'b'
  rating: number | null
  report: FairPlayReport
}

/**
 * Compute flags for recent finished standard games that have none yet. Only
 * games with at least 10 moves are measured, and at most `limit` games per
 * call, so a moderator page cannot hang.
 */
export async function refreshFlags(db: D1Database, limit = 12) {
  const rows = await db
    .prepare(
      "SELECT id, state, status, created_at FROM games WHERE status = 'finished' AND created_at > ? AND (white_sub IS NULL OR white_sub NOT LIKE 'bot:%') ORDER BY created_at DESC LIMIT 80",
    )
    .bind(Date.now() - 30 * 86_400_000)
    .all<GameRow>()
  let measured = 0
  const created: ComputedFlag[] = []
  for (const row of rows.results) {
    if (measured >= limit) break
    const game = loadGame(row.state)
    if (game.variant !== 'standard') continue
    if (game.botId) continue
    if (game.moves.length < 10) continue
    const playerSides = sides(game)
    if (!playerSides.length) continue
    const existing = await db
      .prepare('SELECT COUNT(*) AS count FROM fairplay_flags WHERE game_id = ?')
      .bind(game.id)
      .first<{ count: number }>()
    if ((existing?.count ?? 0) > 0) continue
    measured += 1
    const measuredGame = measureGame(game)
    const now = Date.now()
    for (const side of playerSides) {
      const wins = await recentWins(db, side.key, now)
      const report = scoreGame({
        times: game.times ?? null,
        pieceCounts: measuredGame.pieceCounts,
        topMoveShare: measuredGame.topShare[side.colour],
        accuracy: measuredGame.accuracy[side.colour],
        rating: side.rating,
        recentWins: wins,
        now,
      })
      if (!shouldFlag(report)) continue
      const flag = {
        id: crypto.randomUUID(),
        gameId: game.id,
        playerKey: side.key,
        username: side.username,
        colour: side.colour,
        rating: side.rating,
        report,
      }
      await db
        .prepare(
          "INSERT INTO fairplay_flags (id, game_id, player_key, username, colour, rating, band, score, reasons, signals, status, note, created_at, reviewed_at, reviewer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?, NULL, NULL) ON CONFLICT(game_id, player_key) DO NOTHING",
        )
        .bind(
          flag.id,
          game.id,
          side.key,
          side.username,
          side.colour,
          side.rating,
          report.band,
          report.score,
          JSON.stringify(report.signals.map((signal) => signal.reason)),
          JSON.stringify(report.signals),
          now,
        )
        .run()
      created.push(flag)
    }
  }
  return created
}

function flagView(row: FlagRow) {
  return {
    id: row.id,
    gameId: row.game_id,
    username: row.username,
    colour: row.colour,
    rating: row.rating,
    band: row.band,
    score: row.score,
    reasons: JSON.parse(row.reasons) as string[],
    signals: JSON.parse(row.signals) as { id: SignalId; score: number; reason: string }[],
    status: row.status,
    note: row.note,
    at: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewer: row.reviewer,
    label: bandFor(row.score).toUpperCase(),
  }
}

export function registerFairplayRoutes(app: Hono<any>) {
  app.get('/api/moderation/flags', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    try {
      await refreshFlags(c.env.DB)
    } catch {
      // A very old database may lack the table until the next deploy runs the
      // schema; the list below then answers with whatever rows exist.
    }
    const band = c.req.query('band')
    const days = Math.max(1, Math.min(90, Number(c.req.query('days') ?? 30) || 30))
    const since = Date.now() - days * 86_400_000
    const status = c.req.query('status') === 'dismissed' ? 'dismissed' : 'open'
    const rows = await (c.env.DB as D1Database).prepare(
      `SELECT * FROM fairplay_flags WHERE created_at > ? AND status = ?${band ? ' AND band = ?' : ''} ORDER BY CASE band WHEN 'high' THEN 0 WHEN 'watch' THEN 1 ELSE 2 END, created_at DESC LIMIT 100`,
    )
      .bind(...(band ? [since, status, band] : [since, status]))
      .all<FlagRow>()
    return c.json({
      flags: rows.results.map(flagView),
      filters: { band: band ?? null, days },
      note: 'A flag is a signal from stored games, not proof of cheating.',
    })
  })

  app.get('/api/moderation/flags/:id', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const row = await (c.env.DB as D1Database).prepare('SELECT * FROM fairplay_flags WHERE id = ?')
      .bind(c.req.param('id'))
      .first<FlagRow>()
    if (!row) return c.json({ error: 'Flag not found.' }, 404)
    const gameRow = await (c.env.DB as D1Database).prepare('SELECT state FROM games WHERE id = ?')
      .bind(row.game_id)
      .first<{ state: string }>()
    let game = null
    if (gameRow) {
      const stored = loadGame(gameRow.state)
      game = {
        id: stored.id,
        white: stored.white?.name ?? 'White',
        black: stored.black?.name ?? 'Black',
        result: stored.result,
        reason: stored.reason,
        moves: stored.moves,
        times: stored.times ?? null,
        rated: stored.rated,
        minutes: stored.minutes,
        increment: stored.increment,
        whiteRating: stored.whiteRating,
        blackRating: stored.blackRating,
        createdAt: stored.createdAt,
      }
    }
    return c.json({ flag: flagView(row), game })
  })

  app.post('/api/moderation/flags/:id/dismiss', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const row = await (c.env.DB as D1Database).prepare('SELECT * FROM fairplay_flags WHERE id = ?')
      .bind(c.req.param('id'))
      .first<FlagRow>()
    if (!row) return c.json({ error: 'Flag not found.' }, 404)
    const body = await c.req.json<{ note?: string }>().catch(() => ({} as { note?: string }))
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : ''
    if (note.length < 3)
      return c.json({ error: 'Write a short note for the dismissal.' }, 400)
    await (c.env.DB as D1Database).prepare(
      "UPDATE fairplay_flags SET status = 'dismissed', note = ?, reviewed_at = ?, reviewer = ? WHERE id = ?",
    )
      .bind(note, Date.now(), gate.username, row.id)
      .run()
    await audit(c.env.DB, gate.key, gate.username, 'flag-dismissed', row.username, note)
    return c.json({ ok: true, notice: 'Flag dismissed with your note.' })
  })

  app.post('/api/moderation/flags/:id/case', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const row = await (c.env.DB as D1Database).prepare('SELECT * FROM fairplay_flags WHERE id = ?')
      .bind(c.req.param('id'))
      .first<FlagRow>()
    if (!row) return c.json({ error: 'Flag not found.' }, 404)
    const body = await c.req.json<{ note?: string }>().catch(() => ({} as { note?: string }))
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : ''
    const id = crypto.randomUUID()
    await (c.env.DB as D1Database).prepare(
      "INSERT INTO moderation_cases (id, flag_id, target_key, target_username, status, note, created_at, created_by) VALUES (?, ?, ?, ?, 'open', ?, ?, ?)",
    )
      .bind(id, row.id, row.player_key, row.username, note, Date.now(), gate.username)
      .run()
    await audit(
      c.env.DB,
      gate.key,
      gate.username,
      'case-opened',
      row.username,
      note || `Case from flag on game ${row.game_id.slice(0, 8)}`,
    )
    return c.json({ case: { id, target: row.username, note }, notice: 'Case opened.' }, 201)
  })
}
