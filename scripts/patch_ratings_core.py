import pathlib

p = pathlib.Path('src/worker/index.ts'); s = p.read_text()

# --- rating row helpers: one enriched shape for the profile and the maths ---
old = """async function ensureRating(
  db: D1Database,
  sub: string,
  pool: Pool,
): Promise<RatingState> {
  await db
    .prepare(
      'INSERT OR IGNORE INTO ratings (sub, pool, rating, deviation, games, updated_at) VALUES (?, ?, ?, ?, 0, ?)',
    )
    .bind(sub, pool, DEFAULT_RATING, DEFAULT_DEVIATION, Date.now())
    .run()
  const row = await db
    .prepare(
      'SELECT rating, deviation, games FROM ratings WHERE sub = ? AND pool = ?',
    )
    .bind(sub, pool)
    .first<RatingState>()
  return row ?? { rating: DEFAULT_RATING, deviation: DEFAULT_DEVIATION, games: 0 }
}
async function ratingsFor(db: D1Database, sub: string) {
  const rows = await db
    .prepare('SELECT pool, rating, deviation, games FROM ratings WHERE sub = ?')
    .bind(sub)
    .all<RatingState & { pool: Pool }>()
  const ratings = {} as Record<Pool, RatingState>
  for (const pool of POOLS) {
    const row = rows.results.find((result) => result.pool === pool)
    ratings[pool] = row
      ? { rating: row.rating, deviation: row.deviation, games: row.games }
      : { rating: DEFAULT_RATING, deviation: DEFAULT_DEVIATION, games: 0 }
  }
  return ratings
}"""
new = """type RatingRow = {
  rating: number
  deviation: number
  games: number
  volatility: number | null
  peak: number | null
  lowest: number | null
}
async function readRatingRow(
  db: D1Database,
  sub: string,
  pool: Pool,
): Promise<RatingRow> {
  const row = await db
    .prepare(
      'SELECT rating, deviation, games, volatility, peak, lowest FROM ratings WHERE sub = ? AND pool = ?',
    )
    .bind(sub, pool)
    .first<RatingRow>()
  return (
    row ?? {
      rating: DEFAULT_RATING,
      deviation: DEFAULT_DEVIATION,
      games: 0,
      volatility: null,
      peak: null,
      lowest: null,
    }
  )
}
async function ensureRating(
  db: D1Database,
  sub: string,
  pool: Pool,
): Promise<Glicko2State> {
  await db
    .prepare(
      'INSERT OR IGNORE INTO ratings (sub, pool, rating, deviation, volatility, games, peak, lowest, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)',
    )
    .bind(
      sub,
      pool,
      DEFAULT_RATING,
      DEFAULT_DEVIATION,
      0.06,
      DEFAULT_RATING,
      DEFAULT_RATING,
      Date.now(),
    )
    .run()
  const row = await readRatingRow(db, sub, pool)
  return toGlicko2({
    rating: row.rating,
    deviation: row.deviation,
    games: row.games,
    volatility: row.volatility ?? undefined,
  })
}
function ratingView(state: Glicko2State, peak: number | null, lowest: number | null) {
  return {
    rating: state.rating,
    deviation: state.deviation,
    volatility: state.volatility,
    games: state.games,
    peak: peak ?? state.rating,
    lowest: lowest ?? state.rating,
    provisional: isProvisional(state),
    band: provisionalBand(state),
  }
}
async function ratingsFor(db: D1Database, sub: string) {
  const rows = await db
    .prepare(
      'SELECT pool, rating, deviation, games, volatility, peak, lowest FROM ratings WHERE sub = ?',
    )
    .bind(sub)
    .all<RatingRow & { pool: Pool }>()
  const ratings = {} as Record<Pool, ReturnType<typeof ratingView>>
  for (const pool of POOLS) {
    const row = rows.results.find((result) => result.pool === pool)
    ratings[pool] = row
      ? ratingView(
          toGlicko2({
            rating: row.rating,
            deviation: row.deviation,
            games: row.games,
            volatility: row.volatility ?? undefined,
          }),
          row.peak,
          row.lowest,
        )
      : ratingView(
          {
            rating: DEFAULT_RATING,
            deviation: DEFAULT_DEVIATION,
            volatility: 0.06,
            games: 0,
          },
          null,
          null,
        )
  }
  return ratings
}"""
assert old in s, 'ensure block'
s = s.replace(old, new, 1)

# --- applyRatings: Glicko-2, peak/lowest, deviation history, calibration ---
old = """  const white = await ensureRating(env.DB, game.white.sub, game.pool)
  const black = await ensureRating(env.DB, game.black.sub, game.pool)
  const score = (game.result === '1-0' ? 1 : game.result === '0-1' ? 0 : 0.5) as
    | 0
    | 0.5
    | 1
  const next = glicko(white, black, score)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare(
      'INSERT OR IGNORE INTO rated_games (game_id, applied_at) VALUES (?, ?)',
    ).bind(game.id, now),
    env.DB.prepare(
      'UPDATE ratings SET rating = ?, deviation = ?, games = ?, updated_at = ? WHERE sub = ? AND pool = ?',
    ).bind(
      next.a.rating,
      next.a.deviation,
      next.a.games,
      now,
      game.white.sub,
      game.pool,
    ),
    env.DB.prepare(
      'UPDATE ratings SET rating = ?, deviation = ?, games = ?, updated_at = ? WHERE sub = ? AND pool = ?',
    ).bind(
      next.b.rating,
      next.b.deviation,
      next.b.games,
      now,
      game.black.sub,
      game.pool,
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(
      game.white.sub,
      game.id,
      game.pool,
      next.a.rating,
      Math.round((next.a.rating - white.rating) * 10) / 10,
      now,
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(
      game.black.sub,
      game.id,
      game.pool,
      next.b.rating,
      Math.round((next.b.rating - black.rating) * 10) / 10,
      now,
    ),
  ])"""
new = """  const whiteRow = await readRatingRow(env.DB, game.white.sub, game.pool)
  const blackRow = await readRatingRow(env.DB, game.black.sub, game.pool)
  const white = toGlicko2({
    rating: whiteRow.rating,
    deviation: whiteRow.deviation,
    games: whiteRow.games,
    volatility: whiteRow.volatility ?? undefined,
  })
  const black = toGlicko2({
    rating: blackRow.rating,
    deviation: blackRow.deviation,
    games: blackRow.games,
    volatility: blackRow.volatility ?? undefined,
  })
  const score = (game.result === '1-0' ? 1 : game.result === '0-1' ? 0 : 0.5) as
    | 0
    | 0.5
    | 1
  const next = glicko2(white, black, score)
  const now = Date.now()
  const whitePeak = Math.max(whiteRow.peak ?? white.rating, next.a.rating)
  const whiteLowest = Math.min(whiteRow.lowest ?? white.rating, next.a.rating)
  const blackPeak = Math.max(blackRow.peak ?? black.rating, next.b.rating)
  const blackLowest = Math.min(blackRow.lowest ?? black.rating, next.b.rating)
  const statements = [
    env.DB.prepare(
      'INSERT OR IGNORE INTO rated_games (game_id, applied_at) VALUES (?, ?)',
    ).bind(game.id, now),
    env.DB.prepare(
      'UPDATE ratings SET rating = ?, deviation = ?, volatility = ?, games = ?, peak = ?, lowest = ?, updated_at = ? WHERE sub = ? AND pool = ?',
    ).bind(
      next.a.rating,
      next.a.deviation,
      next.a.volatility,
      next.a.games,
      whitePeak,
      whiteLowest,
      now,
      game.white.sub,
      game.pool,
    ),
    env.DB.prepare(
      'UPDATE ratings SET rating = ?, deviation = ?, volatility = ?, games = ?, peak = ?, lowest = ?, updated_at = ? WHERE sub = ? AND pool = ?',
    ).bind(
      next.b.rating,
      next.b.deviation,
      next.b.volatility,
      next.b.games,
      blackPeak,
      blackLowest,
      now,
      game.black.sub,
      game.pool,
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, deviation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      game.white.sub,
      game.id,
      game.pool,
      next.a.rating,
      Math.round((next.a.rating - white.rating) * 10) / 10,
      next.a.deviation,
      now,
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, deviation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      game.black.sub,
      game.id,
      game.pool,
      next.b.rating,
      Math.round((next.b.rating - black.rating) * 10) / 10,
      next.b.deviation,
      now,
    ),
  ]
  await env.DB.batch(statements)"""
assert old in s, 'apply block'
s = s.replace(old, new, 1)

# --- calibration branch: one human side against a fixed bot rating ---
old_seen = """  if (
    !game.rated ||
    game.status !== 'finished' ||
    !game.result ||
    !game.white?.sub ||
    !game.black?.sub
  )
    return game
  const seen = await env.DB.prepare(
    'SELECT 1 AS rated FROM rated_games WHERE game_id = ?',
  )
    .bind(game.id)
    .first()
  if (seen) return game"""
new_seen = """  const calibrationHuman =
    game.calibration && game.rated && game.status === 'finished' && game.result
      ? game.white?.sub
        ? { side: 'w' as const, player: game.white, opponentRating: game.blackRating }
        : game.black?.sub
          ? { side: 'b' as const, player: game.black, opponentRating: game.whiteRating }
          : null
      : null
  if (
    !game.rated ||
    game.status !== 'finished' ||
    !game.result ||
    (!calibrationHuman && (!game.white?.sub || !game.black?.sub))
  )
    return game
  const seen = await env.DB.prepare(
    'SELECT 1 AS rated FROM rated_games WHERE game_id = ?',
  )
    .bind(game.id)
    .first()
  if (seen) return game
  if (calibrationHuman) {
    const sub = calibrationHuman.player.sub as string
    await ensureRating(env.DB, sub, game.pool)
    const row = await readRatingRow(env.DB, sub, game.pool)
    const before = toGlicko2({
      rating: row.rating,
      deviation: row.deviation,
      games: row.games,
      volatility: row.volatility ?? undefined,
    })
    const humanScore = (
      calibrationHuman.side === 'w'
        ? game.result === '1-0'
          ? 1
          : game.result === '0-1'
            ? 0
            : 0.5
        : game.result === '0-1'
          ? 1
          : game.result === '1-0'
            ? 0
            : 0.5
    ) as 0 | 0.5 | 1
    const bot = game.botId ? botById(game.botId) : null
    const opponentRating =
      calibrationHuman.opponentRating ?? bot?.rating ?? before.rating
    const after = updateGlicko2(before, [
      { rating: opponentRating, deviation: 60, score: humanScore },
    ])
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare(
        'INSERT OR IGNORE INTO rated_games (game_id, applied_at) VALUES (?, ?)',
      ).bind(game.id, now),
      env.DB.prepare(
        'UPDATE ratings SET rating = ?, deviation = ?, volatility = ?, games = ?, peak = ?, lowest = ?, updated_at = ? WHERE sub = ? AND pool = ?',
      ).bind(
        after.rating,
        after.deviation,
        after.volatility,
        after.games,
        Math.max(row.peak ?? before.rating, after.rating),
        Math.min(row.lowest ?? before.rating, after.rating),
        now,
        sub,
        game.pool,
      ),
      env.DB.prepare(
        'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, deviation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        sub,
        game.id,
        game.pool,
        after.rating,
        Math.round((after.rating - before.rating) * 10) / 10,
        after.deviation,
        now,
      ),
      env.DB.prepare(
        'UPDATE calibration_progress SET played = played + 1, updated_at = ? WHERE player_key = ? AND pool = ?',
      ).bind(now, profileKey(calibrationHuman.player), game.pool),
    ])
    return {
      ...game,
      whiteRatingAfter: calibrationHuman.side === 'w' ? after.rating : game.whiteRatingAfter,
      blackRatingAfter: calibrationHuman.side === 'b' ? after.rating : game.blackRatingAfter,
    }
  }"""
assert old_seen in s, 'seen anchor'
s = s.replace(old_seen, new_seen, 1)

p.write_text(s)
print('ratings core patched')
