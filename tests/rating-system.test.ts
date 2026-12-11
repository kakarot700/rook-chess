import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'
import { pickCalibrationBot } from '../src/worker/rating-routes'

class TestStatement {
  constructor(
    private db: Database,
    private sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new TestStatement(this.db, this.sql, params)
  }
  async first<T>() {
    const row = this.db.query(this.sql).get(...this.params)
    return (row as T) ?? null
  }
  async all<T>() {
    return { results: this.db.query(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const result = this.db.query(this.sql).run(...this.params)
    return { meta: { changes: result.changes } }
  }
}
class TestD1 {
  db = new Database(':memory:')
  prepare(sql: string) {
    return new TestStatement(this.db, sql)
  }
  async batch(statements: TestStatement[]) {
    return Promise.all(statements.map((statement) => statement.run()))
  }
}

const db = new TestD1()
const lichessFetch = (async (input: string, init?: RequestInit) => {
  const url = String(input)
  if (url.includes('/api/token')) {
    const body = String(init?.body ?? '')
    if (!body.includes('code_verifier=')) return new Response('bad', { status: 400 })
    return Response.json({ access_token: 'mock-token-123' })
  }
  if (url.includes('/api/account')) {
    const auth = new Headers(init?.headers).get('authorization')
    if (auth !== 'Bearer mock-token-123') return new Response('no', { status: 401 })
    return Response.json({
      username: 'lichess_hero',
      perfs: {
        bullet: { rating: 1900 },
        blitz: { rating: 2100 },
        rapid: { rating: 1850 },
      },
    })
  }
  return new Response('missing', { status: 404 })
}) as typeof fetch

const env = {
  DB: db as unknown as D1Database,
  APP_ORIGIN: 'http://127.0.0.1:5184',
  ASSETS: { fetch: async () => new Response('<html></html>') },
  LICHESS_FETCH: lichessFetch,
} as never
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext

async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  cookie?: string,
  useEnv: unknown = env,
): Promise<{ status: number; body: any; cookie?: string }> {
  const headers = new Headers({
    origin: 'http://127.0.0.1:5184',
    'sec-fetch-site': 'same-origin',
  })
  if (body !== undefined) headers.set('content-type', 'application/json')
  if (cookie) headers.set('cookie', cookie)
  const response = await app.fetch(
    new Request(`http://127.0.0.1:5184${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    useEnv as never,
    ctx,
  )
  const setCookie = response.headers.get('set-cookie')
  return {
    status: response.status,
    body: await response.json().catch(() => null),
    cookie: setCookie?.split(';')[0],
  }
}
async function claimedGuest(prefix: string) {
  const suffix = Math.random().toString(36).slice(2, 8)
  const username = `${prefix}_${suffix}`
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  const profile = await api(
    '/api/profile',
    'POST',
    { username, displayName: `Player ${username}`, country: 'US', avatar: 'violet' },
    session.cookie,
  )
  expect(profile.status).toBe(200)
  // Signed-in account subject for ratings: the profile claim binds the guest
  // cookie to a sub through player_profiles. Reading the profile gives it.
  const me = await api('/api/profile', 'GET', undefined, session.cookie)
  return { cookie: session.cookie, username, profileBody: me.body }
}

describe('calibration bot choice', () => {
  test('picks the nearest ladder bot and caps at the strongest', () => {
    expect(pickCalibrationBot(1500).rating).toBe(1500)
    expect(pickCalibrationBot(490).rating).toBe(500)
    expect(pickCalibrationBot(9999).rating).toBe(2400)
  })
})

describe('calibration flow', () => {
  test('guest without a claimed profile cannot start placement', async () => {
    const session = await api('/api/session', 'POST', {})
    const start = await api('/api/calibration/start', 'POST', { pool: 'blitz', control: '5+0' }, session.cookie)
    expect(start.status).toBe(400)
  })
  test('start seeds 1500 RD 350, game is rated vs a near bot, progress resumes', async () => {
    const player = await claimedGuest('calone')
    const start = await api('/api/calibration/start', 'POST', { pool: 'blitz', control: '3+2' }, player.cookie)
    expect(start.status).toBe(200)
    const view = await api('/api/calibration?pool=blitz', 'GET', undefined, player.cookie)
    expect(view.body.progress).toMatchObject({ played: 0, total: 10, control: '3+2', done: false })
    expect(view.body.rating.rating).toBe(1500)
    expect(view.body.rating.deviation).toBe(350)
    const game = await api('/api/calibration/game', 'POST', { pool: 'blitz', color: 'w' }, player.cookie)
    expect(game.status).toBe(201)
    expect(game.body.bot.rating).toBe(1500)
    expect(game.body.game.rated).toBe(true)
    expect(game.body.game.pool).toBe('blitz')
    // Resume later: progress is still there, untouched before the finish.
    const again = await api('/api/calibration?pool=blitz', 'GET', undefined, player.cookie)
    expect(again.body.progress.played).toBe(0)
  })
  test('skip band starts at RD 150 and never settles on its own', async () => {
    const player = await claimedGuest('calskip')
    const skip = await api('/api/calibration/skip', 'POST', { pool: 'blitz', band: 2100 }, player.cookie)
    expect(skip.status).toBe(200)
    const view = await api('/api/calibration?pool=blitz', 'GET', undefined, player.cookie)
    expect(view.body.rating.rating).toBe(2100)
    expect(view.body.rating.deviation).toBe(150)
    expect(view.body.provisional).toBe(true)
    expect(view.body.band).toEqual({ low: 1800, high: 2400 })
    expect(view.body.progress.done).toBe(true)
  })
  test('a finished calibration game writes rating history and counts once', async () => {
    const white = await claimedGuest('calhist')
    const black = await claimedGuest('calhistb')
    const start = await api('/api/calibration/start', 'POST', { pool: 'blitz', control: '5+0' }, white.cookie)
    expect(start.status).toBe(200)
    const created = await api('/api/calibration/game', 'POST', { pool: 'blitz', color: 'w' }, white.cookie)
    expect(created.status).toBe(201)
    const gameId = created.body.game.id as string
    // White resigns: the calibration path must credit the human side once.
    const current = await api(`/api/games/${gameId}`, 'GET', undefined, white.cookie)
    const resigned = await api(`/api/games/${gameId}/resign`, 'POST', { revision: current.body.revision }, white.cookie)
    expect([200, 409]).toContain(resigned.status)
    const after = await api('/api/profile', 'GET', undefined, white.cookie)
    const blitz = after.body.ratings?.blitz
    expect(blitz).toBeTruthy()
    expect(blitz.games).toBe(1)
    expect(blitz.peak).toBeGreaterThanOrEqual(1500)
    expect(after.body.ratingHistory.length).toBeGreaterThanOrEqual(1)
    const last = after.body.ratingHistory.at(-1)
    expect(last.pool).toBe('blitz')
    expect(typeof last.deviation).toBe('number')
    void black
  })
})

describe('leaderboard filter', () => {
  test('only settled players (RD at most 110) are listed', async () => {
    const settled = await claimedGuest('boardok')
    const fresh = await claimedGuest('boardnew')
    await api('/api/calibration/start', 'POST', { pool: 'blitz', control: '5+0' }, settled.cookie)
    await api('/api/calibration/start', 'POST', { pool: 'blitz', control: '5+0' }, fresh.cookie)
    // Seed both rows directly through the skip/lichess style updates is not
    // possible for a settled row here, so lower one RD via a DB write.
    const rows = db.db
      .query('SELECT sub FROM ratings WHERE pool = ?')
      .all('blitz') as Array<{ sub: string }>
    expect(rows.length).toBeGreaterThanOrEqual(2)
    db.db.run('UPDATE ratings SET deviation = 60, games = 5 WHERE sub = ?', [
      (await api('/api/profile', 'GET', undefined, settled.cookie)).body.viewer?.sub ?? rows[0]!.sub,
    ])
    const board = await api('/api/leaderboard?pool=blitz', 'GET', undefined, settled.cookie)
    expect(board.status).toBe(200)
    for (const row of board.body.rows) expect(row.deviation).toBeLessThanOrEqual(110)
  })
})

describe('Lichess link with mocked calls', () => {
  test('callback seeds ratings at RD 130, stores no email, unlink deletes the token', async () => {
    const player = await claimedGuest('lichuser')
    const auth = await api('/api/lichess/auth', 'POST', {}, player.cookie)
    expect(auth.status).toBe(200)
    expect(auth.body.url).toContain('lichess.org/oauth')
    expect(auth.body.url).toContain('code_challenge=')
    const state = new URL(auth.body.url).searchParams.get('state')
    expect(state).toBeTruthy()
    const callback = await api('/api/lichess/callback', 'POST', { code: 'mock-code', state }, player.cookie)
    expect(callback.status).toBe(200)
    expect(callback.body.linked.username).toBe('lichess_hero')
    expect(callback.body.seeded).toMatchObject({ bullet: 1900, blitz: 2100, rapid: 1850 })
    const profile = await api('/api/profile', 'GET', undefined, player.cookie)
    expect(profile.body.linked?.username).toBe('lichess_hero')
    expect(profile.body.ratings.blitz.rating).toBe(2100)
    expect(profile.body.ratings.blitz.deviation).toBe(130)
    // Token is server-side only; the profile never exposes it.
    expect(JSON.stringify(profile.body)).not.toContain('mock-token-123')
    const unlink = await api('/api/lichess/unlink', 'POST', {}, player.cookie)
    expect(unlink.status).toBe(200)
    expect(unlink.body.linked).toBeNull()
    const after = await api('/api/profile', 'GET', undefined, player.cookie)
    expect(after.body.linked).toBeNull()
  })
  test('a state cannot be reused after a successful callback', async () => {
    const player = await claimedGuest('lichagain')
    const auth = await api('/api/lichess/auth', 'POST', {}, player.cookie)
    const state = new URL(auth.body.url).searchParams.get('state')
    const first = await api('/api/lichess/callback', 'POST', { code: 'mock-code', state }, player.cookie)
    expect(first.status).toBe(200)
    const second = await api('/api/lichess/callback', 'POST', { code: 'mock-code', state }, player.cookie)
    expect(second.status).toBe(400)
  })
  test('when Lichess refuses, calibration still works', async () => {
    const refusingEnv = {
      ...env,
      LICHESS_FETCH: (async () => new Response('down', { status: 503 })) as typeof fetch,
    } as never
    const player = await claimedGuest('lichdown')
    const auth = await api('/api/lichess/auth', 'POST', {}, player.cookie, refusingEnv)
    expect(auth.status).toBe(200)
    const state = new URL(auth.body.url).searchParams.get('state')
    const callback = await api('/api/lichess/callback', 'POST', { code: 'x', state }, player.cookie, refusingEnv)
    expect(callback.status).toBe(400)
    const start = await api('/api/calibration/start', 'POST', { pool: 'blitz', control: '5+0' }, player.cookie, refusingEnv)
    expect(start.status).toBe(200)
  })
})
