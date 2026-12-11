import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'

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
const env = {
  DB: db as unknown as D1Database,
  APP_ORIGIN: 'http://127.0.0.1:5184',
  ASSETS: { fetch: async () => new Response('<html></html>') },
} as never
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext

type ApiResult = { status: number; body: any; cookie?: string }
async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  cookie?: string,
): Promise<ApiResult> {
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
    env,
    ctx,
  )
  const text = await response.text()
  const parsed = text ? JSON.parse(text) : null
  const setCookie = response.headers.get('set-cookie')
  return {
    status: response.status,
    body: parsed,
    cookie: setCookie?.split(';')[0],
  }
}

async function guest() {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  return { cookie: session.cookie!, name: session.body.name as string }
}
async function claimed() {
  const player = await guest()
  const username = `review_${Math.random().toString(36).slice(2, 8)}`
  const profile = await api(
    '/api/profile',
    'POST',
    { username, displayName: `Review ${username}`, country: 'US', avatar: 'violet' },
    player.cookie,
  )
  expect(profile.status).toBe(200)
  return { ...player, username }
}
/** Scholar's mate: Black's Nf6 is a clear blunder that allows mate in one. */
async function scholarsMate(white: { cookie: string }, black: { cookie: string }) {
  const created = await api(
    '/api/games',
    'POST',
    { minutes: 5, increment: 0, public: false, color: 'w' },
    white.cookie,
  )
  expect(created.status).toBe(201)
  const id = created.body.id as string
  const joined = await api(`/api/games/${id}/join`, 'POST', {}, black.cookie)
  expect(joined.status).toBe(200)
  let revision = joined.body.revision as number
  const moves: [string, string, string][] = [
    [white.cookie, 'e2', 'e4'],
    [black.cookie, 'e7', 'e5'],
    [white.cookie, 'f1', 'c4'],
    [black.cookie, 'b8', 'c6'],
    [white.cookie, 'd1', 'h5'],
    [black.cookie, 'g8', 'f6'],
    [white.cookie, 'h5', 'f7'],
  ]
  for (const [cookie, from, to] of moves) {
    const played = await api(
      `/api/games/${id}/move`,
      'POST',
      { revision, from, to },
      cookie,
    )
    expect(played.status).toBe(200)
    revision = played.body.revision
  }
  return { id, game: (await api(`/api/games/${id}`, 'GET', undefined, white.cookie)).body }
}

describe('analysis engine endpoint', () => {
  test('answers one position with an evaluation, a best move and a line', async () => {
    const player = await guest()
    const result = await api(
      '/api/analysis/position',
      'POST',
      { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', depth: 3 },
      player.cookie,
    )
    expect(result.status).toBe(200)
    expect(typeof result.body.cp).toBe('number')
    expect(result.body.best).toBe('a1a8')
    expect(Array.isArray(result.body.pv)).toBe(true)
    expect(result.body.pv[0]).toBe('a1a8')
    expect(result.body.depth).toBeGreaterThan(0)
    expect(result.body.nodes).toBeGreaterThan(0)
  })

  test('PGN import checks a whole game on the server and returns it ready to analyse', async () => {
    const player = await guest()
    const pgn = '[Event "Test"]\n[Site "Rook"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *'
    const res = await api('/api/analysis/import', 'POST', { pgn }, player.cookie)
    expect(res.status).toBe(200)
    expect(res.body.moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'])
    expect(res.body.startFen).toContain('w KQkq')
    expect(res.body.fen).toBeTruthy()
    expect(res.body.pgn).toContain('Bb5')

    // A FEN header sets the start position.
    const fenPgn = '[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]\n\n1. Nf3 d6 *'
    const fenRes = await api('/api/analysis/import', 'POST', { pgn: fenPgn }, player.cookie)
    expect(fenRes.status).toBe(200)
    expect(fenRes.body.moves).toEqual(['Nf3', 'd6'])
    expect(fenRes.body.startFen).toContain('4p3')
  })

  test('PGN import refuses empty, illegal and over-long games', async () => {
    const player = await guest()
    expect((await api('/api/analysis/import', 'POST', { pgn: '   ' }, player.cookie)).status).toBe(400)
    expect((await api('/api/analysis/import', 'POST', {}, player.cookie)).status).toBe(400)
    expect(
      (await api('/api/analysis/import', 'POST', { pgn: '1. e4 Qh5 2. Bc4' }, player.cookie))
        .status,
    ).toBe(400)
    expect(
      (await api('/api/analysis/import', 'POST', { pgn: '[Event "Empty"]\n\n*' }, player.cookie))
        .status,
    ).toBe(400)
    const long = '1. Nf3 Nf6 '.repeat(220).trim()
    expect(
      (await api('/api/analysis/import', 'POST', { pgn: long }, player.cookie)).status,
    ).toBe(400)
  })

  test('rejects a bad FEN and a missing FEN', async () => {
    const player = await guest()
    expect(
      (await api('/api/analysis/position', 'POST', { fen: 'nonsense' }, player.cookie))
        .status,
    ).toBe(400)
    expect((await api('/api/analysis/position', 'POST', {}, player.cookie)).status).toBe(
      400,
    )
  })
})

describe('game review', () => {
  test('a guest player cannot save a review', async () => {
    const white = await guest()
    const black = await guest()
    const { id } = await scholarsMate(white, black)
    const result = await api(`/api/games/${id}/analyze`, 'POST', {}, white.cookie)
    expect(result.status).toBe(403)
    expect(result.body.error).toContain('Claim a profile')
  })

  test('only a player in the game can ask for the review', async () => {
    const white = await claimed()
    const black = await guest()
    const outsider = await claimed()
    const { id } = await scholarsMate(white, black)
    const result = await api(`/api/games/${id}/analyze`, 'POST', {}, outsider.cookie)
    expect(result.status).toBe(403)
    expect(result.body.error).toContain('Only the players')
  })

  test('an unfinished game is refused', async () => {
    const white = await claimed()
    const black = await guest()
    const created = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: false, color: 'w' },
      white.cookie,
    )
    const id = created.body.id as string
    await api(`/api/games/${id}/join`, 'POST', {}, black.cookie)
    const result = await api(`/api/games/${id}/analyze`, 'POST', {}, white.cookie)
    expect(result.status).toBe(400)
    expect(result.body.error).toContain('Finish the game')
  })

  test('the report holds real numbers, classifications and accuracy, and persists', async () => {
    const white = await claimed()
    const black = await guest()
    const { id } = await scholarsMate(white, black)

    const first = await api(`/api/games/${id}/analyze`, 'POST', {}, white.cookie)
    expect(first.status).toBe(200)
    const report = first.body.report
    expect(report.version).toBe(2)
    expect(report.gameId).toBe(id)
    expect(report.moves).toHaveLength(7)
    expect(report.moves.every((move: any) => typeof move.cpAfter === 'number')).toBe(
      true,
    )
    expect(report.moves.every((move: any) => typeof move.loss === 'number')).toBe(true)
    // The first plies are opening book, so they are not graded.
    expect(report.moves[0].classification).toBe('Book')
    expect(report.counts.w.Book).toBeGreaterThanOrEqual(1)
    // Black's Nf6 allows mate and must be graded harshly.
    const nf6 = report.moves[5]
    expect(nf6.san).toBe('Nf6')
    expect(['Blunder', 'Miss', 'Mistake']).toContain(nf6.classification)
    expect(nf6.cpLoss).toBeGreaterThan(300)
    expect(report.accuracy.b).toBeLessThan(report.accuracy.w)
    expect(report.accuracy.w).toBeGreaterThanOrEqual(0)
    expect(report.accuracy.b).toBeLessThanOrEqual(100)
    expect(report.keyMoments.length).toBeGreaterThan(0)
    expect(report.keyMoments[0].ply).toBe(6)

    const stored = await api(`/api/games/${id}/analysis`, 'GET', undefined, white.cookie)
    expect(stored.status).toBe(200)
    expect(stored.body.report.createdAt).toBe(report.createdAt)
    expect(stored.body.report.accuracy).toEqual(report.accuracy)

    // A second request reads the stored report instead of analysing again.
    const again = await api(`/api/games/${id}/analyze`, 'POST', {}, white.cookie)
    expect(again.body.report.createdAt).toBe(report.createdAt)

    // force=1 runs the engine again and replaces the stored report.
    const forced = await api(
      `/api/games/${id}/analyze?force=1`,
      'POST',
      {},
      white.cookie,
    )
    expect(forced.status).toBe(200)
    expect(forced.body.report.createdAt).toBeGreaterThanOrEqual(report.createdAt)
    expect(forced.body.report.moves).toHaveLength(7)
    const rows = db.db
      .query('SELECT COUNT(*) AS count FROM game_analyses')
      .get() as { count: number }
    expect(rows.count).toBe(1)
  })

  test('the profile lists recent analyses', async () => {
    const white = await claimed()
    const black = await guest()
    const { id } = await scholarsMate(white, black)
    await api(`/api/games/${id}/analyze`, 'POST', {}, white.cookie)
    const profile = await api('/api/profile', 'GET', undefined, white.cookie)
    expect(profile.status).toBe(200)
    expect(profile.body.analyses).toHaveLength(1)
    expect(profile.body.analyses[0].gameId).toBe(id)
    expect(profile.body.analyses[0].accuracy.b).toBeLessThan(
      profile.body.analyses[0].accuracy.w,
    )
    expect(profile.body.analyses[0].blunders + profile.body.analyses[0].mistakes)
      .toBeGreaterThan(0)
  })
})
