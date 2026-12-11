// Ratings Stage E server routes: calibration placement games and Lichess
// login. The server alone computes ratings and validates moves; the client
// never sends a rating. Lichess calls go through an injectable fetch seam so
// tests can mock them (the preview has no network to Lichess).
import type { Hono } from 'hono'
import { BOTS, botPlayer } from '../shared/bot'
import type { Game, Player } from '../shared/game'
import {
  actorFor,
  newGame,
  publicGame,
} from '../shared/game'
import { botById } from '../shared/bot'
import {
  clampRating,
  provisionalBand,
} from '../shared/glicko2'
import { POOLS, validControl, type Pool } from '../shared/rating'

export const RATING_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS calibration_progress (player_key TEXT NOT NULL, pool TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0, control TEXT NOT NULL DEFAULT '5+0', started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (player_key, pool))",
  'CREATE TABLE IF NOT EXISTS linked_accounts (player_key TEXT PRIMARY KEY, provider TEXT NOT NULL, username TEXT NOT NULL, token TEXT NOT NULL, linked_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS lichess_attempts (state TEXT PRIMARY KEY, player_key TEXT NOT NULL, verifier TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS lichess_attempts_player ON lichess_attempts(player_key, created_at)',
]

export const CALIBRATION_TOTAL = 10
export const CALIBRATION_BANDS = [800, 1200, 1500, 1800, 2100] as const
export const CALIBRATION_CONTROLS = ['3+2', '5+0', '10+0'] as const
export const LICHESS_CLIENT_ID = 'rook-chess-app'
export const LICHESS_AUTHORIZE_URL = 'https://lichess.org/oauth'
export const LICHESS_TOKEN_URL = 'https://lichess.org/api/token'
export const LICHESS_ACCOUNT_URL = 'https://lichess.org/api/account'

export type RatingRoutesEnv = Record<string, unknown> & {
  DB: D1Database
  APP_ORIGIN: string
  LICHESS_FETCH?: typeof fetch
  LICHESS_REDIRECT_URI?: string
}

function insertGameRow(db: D1Database, game: Game) {
  return db
    .prepare(
      'INSERT INTO games (id, code, revision, status, public, white_id, black_id, white_sub, black_sub, created_at, state, tournament_id, tournament_round) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      game.id,
      game.code,
      game.revision,
      game.status,
      Number(game.public),
      game.white?.id ?? null,
      game.black?.id ?? null,
      game.white?.sub ?? null,
      game.black?.sub ?? null,
      game.createdAt,
      JSON.stringify(game),
      game.tournamentId ?? null,
      game.tournamentRound ?? null,
    )
    .run()
}

function botView(game: Game) {
  const bot = game.botId ? botById(game.botId) : null
  return bot
    ? {
        id: bot.id,
        name: bot.name,
        rating: bot.rating,
        avatar: bot.avatar,
        style: bot.style,
        uciElo: bot.uciElo,
      }
    : null
}

type CalibrationRow = {
  player_key: string
  pool: Pool
  played: number
  control: string
  started_at: number
  updated_at: number
}
type RatingRowLike = {
  rating: number
  deviation: number
  games: number
}

/** Nearest ladder bot to a rating estimate. Ratings above the top bot still
 * meet the strongest bot, so a high estimate never faces a weak opponent. */
export function pickCalibrationBot(rating: number) {
  return BOTS.reduce((best, bot) =>
    Math.abs(bot.rating - rating) < Math.abs(best.rating - rating) ? bot : best,
  )
}

function playerKeyOf(player: Player) {
  return player.sub ? `u:${player.sub}` : `g:${player.id}`
}

async function calibrationFor(db: D1Database, key: string, pool: Pool) {
  return db
    .prepare('SELECT * FROM calibration_progress WHERE player_key = ? AND pool = ?')
    .bind(key, pool)
    .first<CalibrationRow>()
}

async function ratingRow(db: D1Database, sub: string, pool: Pool): Promise<RatingRowLike> {
  const row = await db
    .prepare('SELECT rating, deviation, games FROM ratings WHERE sub = ? AND pool = ?')
    .bind(sub, pool)
    .first<RatingRowLike>()
  return row ?? { rating: 1500, deviation: 350, games: 0 }
}

async function ensureProgress(
  db: D1Database,
  key: string,
  pool: Pool,
  control: string,
) {
  const now = Date.now()
  await db
    .prepare(
      'INSERT OR IGNORE INTO calibration_progress (player_key, pool, played, control, started_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)',
    )
    .bind(key, pool, control, now, now)
    .run()
  return (await calibrationFor(db, key, pool))!
}

function calibrationView(row: CalibrationRow) {
  return {
    played: row.played,
    total: CALIBRATION_TOTAL,
    control: row.control,
    done: row.played >= CALIBRATION_TOTAL,
    pool: row.pool,
  }
}

/** Rate limit: at most `limit` attempts of `kind` per player per window. */
async function rateLimited(
  db: D1Database,
  table: string,
  key: string,
  limit: number,
  windowMs: number,
) {
  const since = Date.now() - windowMs
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE player_key = ? AND created_at >= ?`)
    .bind(key, since)
    .first<{ n: number }>()
  return (row?.n ?? 0) >= limit
}

// The main app owns the context type; like the other route modules this
// registrar accepts it through a loose Hono type and narrows env locally.
export function registerRatingRoutes(app: Hono<any>) {
  app.get('/api/calibration', async (c) => {
    const player = c.get('player')
    const key = playerKeyOf(player)
    const pool = (c.req.query('pool') as Pool) || 'blitz'
    if (!POOLS.includes(pool))
      return c.json({ error: 'Choose a rating pool.' }, 400)
    const row = await calibrationFor(c.env.DB, key, pool)
    const rating = player.sub ? await ratingRow(c.env.DB, player.sub, pool) : null
    return c.json({
      pool,
      progress: row ? calibrationView(row) : null,
      rating,
      band: rating ? provisionalBand(rating) : null,
      provisional: rating ? rating.deviation > 110 : true,
      controls: [...CALIBRATION_CONTROLS],
      bands: [...CALIBRATION_BANDS],
      claimRequired: !player.sub,
      lichess: await linkedLichess(c.env.DB, key),
    })
  })

  app.post('/api/calibration/start', async (c) => {
    const player = c.get('player')
    if (!player.sub)
      return c.json(
        { error: 'Sign in and claim a profile first, then the placement games count.' },
        400,
      )
    const key = playerKeyOf(player)
    const body = (await (c.req.json() as Promise<Record<string, unknown>>).catch(() => ({}))) as Record<string, unknown>
    const pool = (body.pool as Pool) || 'blitz'
    if (!POOLS.includes(pool))
      return c.json({ error: 'Choose a rating pool.' }, 400)
    const control =
      typeof body.control === 'string' && CALIBRATION_CONTROLS.includes(body.control as never)
        ? body.control
        : '5+0'
    // A new account starts at 1500 with RD 350 in the chosen pool.
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO ratings (sub, pool, rating, deviation, volatility, games, peak, lowest, updated_at) VALUES (?, ?, 1500, 350, 0.06, 0, 1500, 1500, ?)',
    )
      .bind(player.sub, pool, Date.now())
      .run()
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO calibration_progress (player_key, pool, played, control, started_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)',
    )
      .bind(key, pool, control, Date.now(), Date.now())
      .run()
    const row = await ensureProgress(c.env.DB, key, pool, control)
    return c.json({ progress: calibrationView(row), pool })
  })

  app.post('/api/calibration/skip', async (c) => {
    const player = c.get('player')
    if (!player.sub)
      return c.json(
        { error: 'Sign in and claim a profile first, then the placement games count.' },
        400,
      )
    const key = playerKeyOf(player)
    const body = (await (c.req.json() as Promise<Record<string, unknown>>).catch(() => ({}))) as Record<string, unknown>
    const pool = (body.pool as Pool) || 'blitz'
    if (!POOLS.includes(pool))
      return c.json({ error: 'Choose a rating pool.' }, 400)
    const band = Number(body.band)
    if (!CALIBRATION_BANDS.includes(band as (typeof CALIBRATION_BANDS)[number]))
      return c.json({ error: 'Pick a starting band.' }, 400)
    const now = Date.now()
    // Skip starts at the picked band with RD 150, so a wrong pick corrects
    // fast and can never produce a settled fake high rating on its own.
    await c.env.DB.prepare(
      `INSERT INTO ratings (sub, pool, rating, deviation, volatility, games, peak, lowest, updated_at)
       VALUES (?, ?, ?, 150, 0.06, 0, ?, ?, ?)
       ON CONFLICT(sub, pool) DO UPDATE SET rating = excluded.rating, deviation = 150, volatility = 0.06, peak = excluded.peak, lowest = excluded.lowest, updated_at = excluded.updated_at`,
    )
      .bind(player.sub, pool, band, band, band, now)
      .run()
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO calibration_progress (player_key, pool, played, control, started_at, updated_at) VALUES (?, ?, 10, ?, ?, ?)',
    )
      .bind(key, pool, '5+0', now, now)
      .run()
    await c.env.DB.prepare(
      'UPDATE calibration_progress SET played = 10, updated_at = ? WHERE player_key = ? AND pool = ?',
    )
      .bind(now, key, pool)
      .run()
    const row = await calibrationFor(c.env.DB, key, pool)
    return c.json({ progress: row ? calibrationView(row) : null, pool, band })
  })

  app.post('/api/calibration/game', async (c) => {
    const player = c.get('player')
    if (!player.sub)
      return c.json(
        { error: 'Sign in and claim a profile first, then the placement games count.' },
        400,
      )
    const key = playerKeyOf(player)
    const body = (await (c.req.json() as Promise<Record<string, unknown>>).catch(() => ({}))) as Record<string, unknown>
    const pool = (body.pool as Pool) || 'blitz'
    if (!POOLS.includes(pool))
      return c.json({ error: 'Choose a rating pool.' }, 400)
    const existing = await calibrationFor(c.env.DB, key, pool)
    if (!existing)
      return c.json({ error: 'Start your placement games first.' }, 400)
    if (existing.played >= CALIBRATION_TOTAL)
      return c.json({ error: 'Placement games are already finished.', progress: calibrationView(existing) }, 400)
    const rating = await ratingRow(c.env.DB, player.sub, pool)
    const bot = pickCalibrationBot(rating.rating)
    const [minutes, increment] = existing.control.split('+').map(Number)
    if (!validControl(minutes, increment))
      return c.json({ error: 'Choose a valid time control.' }, 400)
    const color =
      body.color === 'b' ? 'b' : body.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : 'w'
    const game: Game = newGame(
      player,
      {
        minutes,
        increment,
        public: true,
        color,
        rated: true,
        botId: bot.id,
        calibration: true,
      },
      Date.now(),
    )
    game.pool = pool
    if (color === 'w') {
      game.black = botPlayer(bot)
      game.blackRating = bot.rating
    } else {
      game.white = botPlayer(bot)
      game.whiteRating = bot.rating
    }
    game.status = 'playing'
    game.tickAt = Date.now()
    game.startedAt = Date.now()
    await insertGameRow(c.env.DB, game)
    return c.json(
      {
        game: {
          ...publicGame(game, actorFor(game, player), Date.now()),
          bot: botView(game),
        },
        progress: calibrationView(existing),
        bot: { id: bot.id, name: bot.name, rating: bot.rating },
      },
      201,
    )
  })

  // --- Lichess login -------------------------------------------------------
  app.post('/api/lichess/auth', async (c) => {
    const player = c.get('player')
    if (!player.sub)
      return c.json({ error: 'Sign in and claim a profile first.' }, 400)
    const key = playerKeyOf(player)
    if (await rateLimited(c.env.DB, 'lichess_attempts', key, 10, 10 * 60_000))
      return c.json({ error: 'Too many attempts. Wait a few minutes and try again.' }, 429)
    const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
    const challenge = await pkceChallenge(verifier)
    const state = base64Url(crypto.getRandomValues(new Uint8Array(24)))
    await c.env.DB.prepare(
      'INSERT INTO lichess_attempts (state, player_key, verifier, created_at) VALUES (?, ?, ?, ?)',
    )
      .bind(state, key, verifier, Date.now())
      .run()
    const redirectUri =
      c.env.LICHESS_REDIRECT_URI ??
      `${c.env.APP_ORIGIN.replace(/\/$/, '')}/api/lichess/callback`
    const url = new URL(LICHESS_AUTHORIZE_URL)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', LICHESS_CLIENT_ID)
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('scope', 'email:read')
    url.searchParams.set('code_challenge', challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('state', state)
    return c.json({ url: url.toString() })
  })

  app.post('/api/lichess/callback', async (c) => {
    const player = c.get('player')
    if (!player.sub)
      return c.json({ error: 'Sign in and claim a profile first.' }, 400)
    const key = playerKeyOf(player)
    const body = (await (c.req.json() as Promise<Record<string, unknown>>).catch(() => ({}))) as Record<string, unknown>
    const code = typeof body.code === 'string' ? body.code : ''
    const state = typeof body.state === 'string' ? body.state : ''
    if (!code || !state)
      return c.json({ error: 'Missing the Lichess code.' }, 400)
    const attempt = await c.env.DB.prepare(
      'SELECT * FROM lichess_attempts WHERE state = ? AND player_key = ?',
    )
      .bind(state, key)
      .first() as { state: string; player_key: string; verifier: string; created_at: number } | null
    if (!attempt)
      return c.json({ error: 'This Lichess link has expired. Start it again.' }, 400)
    if (Date.now() - attempt.created_at > 10 * 60_000) {
      await c.env.DB.prepare('DELETE FROM lichess_attempts WHERE state = ?').bind(state).run()
      return c.json({ error: 'This Lichess link has expired. Start it again.' }, 400)
    }
    await c.env.DB.prepare('DELETE FROM lichess_attempts WHERE state = ?').bind(state).run()
    const fetchFn = c.env.LICHESS_FETCH ?? fetch
    const redirectUri =
      c.env.LICHESS_REDIRECT_URI ??
      `${c.env.APP_ORIGIN.replace(/\/$/, '')}/api/lichess/callback`
    let token: string
    try {
      const tokenResponse = await fetchFn(LICHESS_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: LICHESS_CLIENT_ID,
          code_verifier: attempt.verifier,
        }).toString(),
      })
      if (!tokenResponse.ok) throw new Error('token')
      const tokenBody = (await tokenResponse.json()) as { access_token?: string }
      if (!tokenBody.access_token) throw new Error('token')
      token = tokenBody.access_token
    } catch {
      return c.json({ error: 'Lichess refused the link. Placement games still work.' }, 400)
    }
    let account: LichessAccount
    try {
      const accountResponse = await fetchFn(LICHESS_ACCOUNT_URL, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!accountResponse.ok) throw new Error('account')
      account = (await accountResponse.json()) as LichessAccount
    } catch {
      return c.json({ error: 'Lichess refused the link. Placement games still work.' }, 400)
    }
    const username =
      typeof account.username === 'string' && account.username.trim()
        ? account.username.trim()
        : ''
    if (!username)
      return c.json({ error: 'Lichess sent no username. Placement games still work.' }, 400)
    const now = Date.now()
    await c.env.DB.prepare(
      "INSERT INTO linked_accounts (player_key, provider, username, token, linked_at) VALUES (?, 'lichess', ?, ?, ?) ON CONFLICT(player_key) DO UPDATE SET provider = 'lichess', username = excluded.username, token = excluded.token, linked_at = excluded.linked_at",
    )
      .bind(key, username, token, now)
      .run()
    const seeded: Record<string, number> = {}
    for (const pool of ['bullet', 'blitz', 'rapid'] as const) {
      const lichessRating = account.perfs?.[pool]?.rating
      if (typeof lichessRating !== 'number' || !Number.isFinite(lichessRating)) continue
      const rating = clampRating(lichessRating)
      seeded[pool] = rating
      await c.env.DB.prepare(
        `INSERT INTO ratings (sub, pool, rating, deviation, volatility, games, peak, lowest, updated_at)
         VALUES (?, ?, ?, 130, 0.06, 0, ?, ?, ?)
         ON CONFLICT(sub, pool) DO UPDATE SET rating = excluded.rating, deviation = 130, volatility = 0.06, peak = excluded.peak, lowest = excluded.lowest, updated_at = excluded.updated_at`,
      )
        .bind(player.sub, pool, rating, rating, rating, now)
        .run()
    }
    // A linked account counts as calibrated in blitz, the default ladder.
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO calibration_progress (player_key, pool, played, control, started_at, updated_at) VALUES (?, ?, 10, ?, ?, ?)',
    )
      .bind(key, 'blitz', '5+0', now, now)
      .run()
    return c.json({ linked: { provider: 'lichess', username }, seeded })
  })

  app.post('/api/lichess/unlink', async (c) => {
    const player = c.get('player')
    const key = playerKeyOf(player)
    await c.env.DB.prepare('DELETE FROM linked_accounts WHERE player_key = ?').bind(key).run()
    return c.json({ linked: null })
  })

  app.get('/api/lichess/link', async (c) => {
    const player = c.get('player')
    return c.json({ linked: await linkedLichess(c.env.DB, playerKeyOf(player)) })
  })
}

type LichessAccount = {
  username?: string
  perfs?: Record<string, { rating?: number } | undefined>
}

async function linkedLichess(db: D1Database, key: string) {
  const row = await db
    .prepare("SELECT username, linked_at FROM linked_accounts WHERE player_key = ? AND provider = 'lichess'")
    .bind(key)
    .first<{ username: string; linked_at: number }>()
  if (!row) return null
  return { provider: 'lichess' as const, username: row.username, linkedAt: row.linked_at }
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}
