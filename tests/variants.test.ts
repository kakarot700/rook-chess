import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import {
  applyVariantMove,
  chess960StartFen,
  CRAZYHOUSE_FEN,
  explodedSquares,
  HORDE_FEN,
  legalDests,
  legalDropDests,
  pawnCount,
  pocketCounts,
  positionFromFen,
  RACING_KINGS_FEN,
  startFenFor,
  variantResult,
} from '../src/shared/variants'
import { app } from '../src/worker/index'

// Same in-memory D1 adapter the other endpoint suites use: the real Hono
// routes, real SQL and real move validation, without a network.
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
  const setCookie = response.headers.get('set-cookie')
  return {
    status: response.status,
    body: await response.json().catch(() => null),
    cookie: setCookie?.split(';')[0],
  }
}
async function guest() {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  return session.cookie!
}
async function newVariantGame(
  variant: string,
  color: 'w' | 'b' = 'w',
  extra: Record<string, unknown> = {},
) {
  const white = await guest()
  const black = await guest()
  const created = await api(
    '/api/games',
    'POST',
    { minutes: 5, increment: 0, public: false, color, variant, ...extra },
    white,
  )
  return { white, black, created }
}
async function joinGame(id: string, cookie: string) {
  const joined = await api(`/api/games/${id}/join`, 'POST', {}, cookie)
  expect(joined.status).toBe(200)
  return joined.body
}
async function playMoves(
  id: string,
  moves: [string, string, string][],
  startRevision: number,
) {
  let revision = startRevision
  let last: any = null
  for (const [cookie, from, to] of moves) {
    const moved = await api(`/api/games/${id}/move`, 'POST', { revision, from, to }, cookie)
    last = moved
    if (moved.status !== 200) break
    revision = moved.body.revision
  }
  return { revision, last }
}

describe('Chess960', () => {
  test('starts from a legal random back rank with 960 castling rights', () => {
    for (const seed of [0, 0.1, 0.37, 0.62, 0.99]) {
      const fen = chess960StartFen(() => seed)
      const position = positionFromFen('chess960', fen)
      expect(position).not.toBeNull()
      const board = position!.board
      const whiteBack = Array.from({ length: 8 }, (_, file) => board.get(file))
      const rooks = whiteBack
        .map((piece, file) => (piece?.role === 'rook' ? file : -1))
        .filter((file) => file >= 0)
      const king = whiteBack.findIndex((piece) => piece?.role === 'king')
      const bishops = whiteBack
        .map((piece, file) => (piece?.role === 'bishop' ? file : -1))
        .filter((file) => file >= 0)
      expect(rooks).toHaveLength(2)
      expect(king).toBeGreaterThan(rooks[0])
      expect(king).toBeLessThan(rooks[1])
      expect((bishops[0] + bishops[1]) % 2).toBe(1)
      expect(position!.castles.castlingRights.size()).toBe(4)
    }
  })

  test('castles on either side from a 960 position', () => {
    const fen = '4k3/8/8/8/8/8/8/R1K4R w AH - 0 1'
    expect(legalDests('chess960', fen, 'c1')).toEqual(
      expect.arrayContaining(['a1', 'h1']),
    )
    const queenside = applyVariantMove('chess960', fen, 'c1', 'a1')
    expect(queenside?.san).toBe('O-O-O')
    expect(queenside?.fen).toBe('4k3/8/8/8/8/8/8/2KR3R b - - 1 1')
    const kingside = applyVariantMove('chess960', fen, 'c1', 'h1')
    expect(kingside?.san).toBe('O-O')
    expect(kingside?.fen).toBe('4k3/8/8/8/8/8/8/R4RK1 b - - 1 1')
  })
})

describe('Antichess', () => {
  test('forces captures and ends when the king is taken', () => {
    let fen = startFenFor('antichess')
    fen = applyVariantMove('antichess', fen, 'e2', 'e4')!.fen
    fen = applyVariantMove('antichess', fen, 'd7', 'd5')!.fen
    // The e4 pawn may only capture on d5 while a capture exists.
    expect(legalDests('antichess', fen, 'e4')).toEqual(['d5'])

    let moveFen = startFenFor('antichess')
    let outcome = null
    for (const [from, to] of [
      ['f2', 'f3'],
      ['e7', 'e5'],
      ['g2', 'g4'],
      ['d8', 'h4'],
      ['b1', 'c3'],
      ['h4', 'e1'],
    ]) {
      const applied = applyVariantMove('antichess', moveFen, from, to)
      expect(applied).not.toBeNull()
      moveFen = applied!.fen
      outcome = variantResult('antichess', applied!.position) ?? outcome
    }
    expect(outcome).toEqual({ result: '0-1', reason: 'King captured' })
  })
})

describe('Atomic', () => {
  test('explodes adjacent non-pawns and ends when a king is blown up', () => {
    let fen = startFenFor('atomic')
    for (const [from, to] of [
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['f1', 'c4'],
      ['b8', 'c6'],
    ])
      fen = applyVariantMove('atomic', fen, from, to)!.fen
    const explosion = explodedSquares('atomic', startFenFor('atomic'), [
      'e4',
      'e5',
      'Bc4',
      'Nc6',
      'Bxf7#',
    ], 4)
    expect(explosion).toEqual(expect.arrayContaining(['e8', 'f8', 'g8']))
    const applied = applyVariantMove('atomic', fen, 'c4', 'f7')!
    expect(variantResult('atomic', applied.position)).toEqual({
      result: '1-0',
      reason: 'King exploded',
    })
    expect(applied.position.board.pieces('black', 'king').isEmpty()).toBe(true)
  })
})

describe('Horde', () => {
  test('starts without a white king and with 36 horde pawns', () => {
    const position = positionFromFen('horde', HORDE_FEN)!
    expect(position.board.pieces('white', 'king').isEmpty()).toBe(true)
    expect(position.board.pieces('black', 'king').size()).toBe(1)
    expect(pawnCount(HORDE_FEN, 'w')).toBe(36)
  })

  test('Black wins when the horde is gone; White wins by mating the army', () => {
    const emptyHorde = positionFromFen('horde', '4k3/8/8/8/8/8/8/8 w - - 0 1')!
    expect(variantResult('horde', emptyHorde)).toEqual({
      result: '0-1',
      reason: 'Horde captured',
    })
    // Black king h8 is mated by the rook on a8 and the pawns covering g7/h7.
    const blackMated = positionFromFen(
      'horde',
      'R6k/6P1/6PP/8/8/8/8/8 b - - 0 1',
    )
    expect(blackMated).not.toBeNull()
    expect(variantResult('horde', blackMated!)).toEqual({
      result: '1-0',
      reason: 'Checkmate',
    })
  })
})

describe('Crazyhouse', () => {
  test('captures pocket material and allows only legal drops', () => {
    let fen = startFenFor('crazyhouse')
    expect(fen).toBe(CRAZYHOUSE_FEN)
    for (const [from, to] of [
      ['f2', 'f3'],
      ['e7', 'e5'],
      ['g2', 'g4'],
      ['d8', 'g5'],
      ['a2', 'a3'],
      ['g5', 'g4'],
    ]) {
      const applied = applyVariantMove('crazyhouse', fen, from, to)
      expect(applied).not.toBeNull()
      fen = applied!.fen
    }
    // Black captured the g4 pawn, so only Black has a pawn in hand. White
    // must move before Black can use the pocket.
    expect(pocketCounts(fen, 'b').pawn).toBe(1)
    expect(pocketCounts(fen, 'w').pawn).toBe(0)
    fen = applyVariantMove('crazyhouse', fen, 'h2', 'h3')!.fen

    const pawnDrops = legalDropDests('crazyhouse', fen, 'pawn')
    expect(pawnDrops).toContain('a6')
    expect(
      pawnDrops.some((square) => square[1] === '1' || square[1] === '8'),
    ).toBe(false)
    expect(applyVariantMove('crazyhouse', fen, '', 'a8', undefined, 'pawn')).toBeNull()
    expect(applyVariantMove('crazyhouse', fen, '', 'a6', undefined, 'queen')).toBeNull()

    const dropped = applyVariantMove('crazyhouse', fen, '', 'a6', undefined, 'pawn')!
    expect(dropped.san).toBe('@a6')
    expect(pocketCounts(dropped.fen, 'b').pawn).toBe(0)
    const reply = applyVariantMove('crazyhouse', dropped.fen, 'b2', 'b3')!
    const mate = applyVariantMove('crazyhouse', reply.fen, 'g4', 'h4')!
    expect(mate.position.isCheckmate()).toBe(true)
    expect(variantResult('crazyhouse', mate.position)).toEqual({
      result: '0-1',
      reason: 'Checkmate',
    })
  })

  test('a pocketed queen can be dropped as checkmate', () => {
    const fen = '7k/8/6K1/8/8/8/8/8[Q] w - - 0 1'
    const applied = applyVariantMove('crazyhouse', fen, '', 'h7', undefined, 'queen')!
    expect(applied.san).toBe('Q@h7#')
    expect(applied.position.isCheckmate()).toBe(true)
    expect(variantResult('crazyhouse', applied.position)).toEqual({
      result: '1-0',
      reason: 'Checkmate',
    })
  })

  test('an endpoint game pockets a pawn and finishes by checkmate', async () => {
    const { white, black, created } = await newVariantGame('crazyhouse')
    expect(created.status).toBe(201)
    expect(created.body.startFen).toContain('[]')
    const joined = await joinGame(created.body.id, black)
    let revision = joined.revision
    let last: any = null
    const moves: ({ from: string; to: string; drop?: string })[] = [
      { from: 'f2', to: 'f3' },
      { from: 'e7', to: 'e5' },
      { from: 'g2', to: 'g4' },
      { from: 'd8', to: 'g5' },
      { from: 'a2', to: 'a3' },
      { from: 'g5', to: 'g4' },
      { from: 'h2', to: 'h3' },
    ]
    for (const body of moves) {
      const moved = await api(
        `/api/games/${created.body.id}/move`,
        'POST',
        { revision, ...body },
        body.from === 'f2' || body.from === 'g2' || body.from === 'a2' || body.from === 'h2'
          ? white
          : black,
      )
      expect(moved.status).toBe(200)
      last = moved
      revision = moved.body.revision
    }
    expect(pocketCounts(last.body.fen, 'b').pawn).toBe(1)
    const illegal = await api(
      `/api/games/${created.body.id}/move`,
      'POST',
      { revision, to: 'a6', drop: 'queen' },
      black,
    )
    expect(illegal.status).toBe(409)
    const drop = await api(
      `/api/games/${created.body.id}/move`,
      'POST',
      { revision, to: 'a6', drop: 'pawn' },
      black,
    )
    expect(drop.status).toBe(200)
    revision = drop.body.revision
    for (const [cookie, from, to] of [
      [white, 'b2', 'b3'],
      [black, 'g4', 'h4'],
    ] as const) {
      const moved = await api(
        `/api/games/${created.body.id}/move`,
        'POST',
        { revision, from, to },
        cookie,
      )
      expect(moved.status).toBe(200)
      last = moved
      revision = moved.body.revision
    }
    expect(last.body.status).toBe('finished')
    expect(last.body.result).toBe('0-1')
    expect(last.body.reason).toBe('Checkmate')

    const history = await api('/api/history', 'GET', undefined, white)
    const stored = history.body.games.find((game: any) => game.id === created.body.id)
    expect(stored?.variant).toBe('crazyhouse')
    expect(stored?.result).toBe('0-1')
    const profile = await api('/api/profile', 'GET', undefined, black)
    expect(profile.body.stats.variant.crazyhouse.wins).toBe(1)
    expect(profile.body.stats.variant.standard.played).toBe(0)
  })
})

describe('Racing Kings', () => {
  test('a king reaching the eighth rank wins with its own reason', () => {
    let fen = startFenFor('racingkings')
    expect(fen).toBe(RACING_KINGS_FEN)
    for (const [from, to] of [
      ['e1', 'd3'],
      ['a2', 'b3'],
      ['h2', 'h3'],
      ['b3', 'a2'],
      ['h3', 'h4'],
      ['a2', 'b3'],
      ['h4', 'h5'],
      ['b3', 'a2'],
      ['h5', 'h6'],
      ['a2', 'b3'],
      ['h6', 'h7'],
      ['b3', 'a2'],
    ]) {
      const applied = applyVariantMove('racingkings', fen, from, to)
      expect(applied).not.toBeNull()
      fen = applied!.fen
    }
    const finish = applyVariantMove('racingkings', fen, 'h7', 'h8')!
    expect(finish.position.isVariantEnd()).toBe(true)
    expect(variantResult('racingkings', finish.position)).toEqual({
      result: '1-0',
      reason: 'King reached the 8th rank',
    })
  })

  test('rejects moves that give check and king moves next to the enemy king', () => {
    // A rook move to the h-file would expose the black king on h8 to check.
    expect(
      applyVariantMove(
        'racingkings',
        '7k/8/8/8/8/8/8/K6R w - - 0 1',
        'h1',
        'h7',
      ),
    ).toBeNull()
    // The white king may not step from a1 to b1 beside the black king on c1.
    expect(
      applyVariantMove(
        'racingkings',
        '8/8/8/8/8/8/8/K1k5 w - - 0 1',
        'a1',
        'b1',
      ),
    ).toBeNull()
  })

  test('an endpoint game ends when White reaches the eighth rank', async () => {
    const { white, black, created } = await newVariantGame('racingkings')
    expect(created.status).toBe(201)
    expect(created.body.startFen).toBe(RACING_KINGS_FEN)
    const joined = await joinGame(created.body.id, black)
    const { last } = await playMoves(
      created.body.id,
      [
        [white, 'e1', 'd3'],
        [black, 'a2', 'b3'],
        [white, 'h2', 'h3'],
        [black, 'b3', 'a2'],
        [white, 'h3', 'h4'],
        [black, 'a2', 'b3'],
        [white, 'h4', 'h5'],
        [black, 'b3', 'a2'],
        [white, 'h5', 'h6'],
        [black, 'a2', 'b3'],
        [white, 'h6', 'h7'],
        [black, 'b3', 'a2'],
        [white, 'h7', 'h8'],
      ],
      joined.revision,
    )
    expect(last.status).toBe(200)
    expect(last.body.status).toBe('finished')
    expect(last.body.result).toBe('1-0')
    expect(last.body.reason).toBe('King reached the 8th rank')

    const history = await api('/api/history', 'GET', undefined, white)
    const stored = history.body.games.find((game: any) => game.id === created.body.id)
    expect(stored?.variant).toBe('racingkings')
    expect(stored?.result).toBe('1-0')
    const profile = await api('/api/profile', 'GET', undefined, white)
    expect(profile.body.stats.variant.racingkings.wins).toBe(1)
    expect(profile.body.stats.variant.standard.played).toBe(0)
  })
})

describe('variant endpoints', () => {
  test('an Atomic game reaches king-explosion checkmate and is archived', async () => {
    const { white, black, created } = await newVariantGame('atomic')
    expect(created.status).toBe(201)
    expect(created.body.variant).toBe('atomic')
    const joined = await joinGame(created.body.id, black)
    const { last } = await playMoves(
      created.body.id,
      [
        [white, 'e2', 'e4'],
        [black, 'e7', 'e5'],
        [white, 'f1', 'c4'],
        [black, 'b8', 'c6'],
        [white, 'c4', 'f7'],
      ],
      joined.revision,
    )
    expect(last.status).toBe(200)
    expect(last.body.status).toBe('finished')
    expect(last.body.result).toBe('1-0')
    expect(last.body.reason).toBe('King exploded')
    expect(last.body.rated).toBe(false)

    const history = await api('/api/history', 'GET', undefined, white)
    expect(history.body.games[0].variant).toBe('atomic')
    expect(history.body.games[0].result).toBe('1-0')
    const profile = await api('/api/profile', 'GET', undefined, white)
    expect(profile.body.stats.variant.atomic.played).toBe(1)
    expect(profile.body.stats.variant.atomic.wins).toBe(1)
    expect(profile.body.stats.variant.standard.played).toBe(0)
  })

  test('an Antichess game ends on a captured king', async () => {
    const { white, black, created } = await newVariantGame('antichess')
    const joined = await joinGame(created.body.id, black)
    const { last } = await playMoves(
      created.body.id,
      [
        [white, 'f2', 'f3'],
        [black, 'e7', 'e5'],
        [white, 'g2', 'g4'],
        [black, 'd8', 'h4'],
        [white, 'b1', 'c3'],
        [black, 'h4', 'e1'],
      ],
      joined.revision,
    )
    expect(last.body.status).toBe('finished')
    expect(last.body.result).toBe('0-1')
    expect(last.body.reason).toBe('King captured')
  })

  test('rejects illegal variant moves and non-casual variant games', async () => {
    const { white, black, created } = await newVariantGame('atomic')
    const joined = await joinGame(created.body.id, black)
    const illegal = await api(
      `/api/games/${created.body.id}/move`,
      'POST',
      { revision: joined.revision, from: 'e2', to: 'e5' },
      white,
    )
    expect(illegal.status).toBe(409)

    const rated = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: false, color: 'w', variant: 'atomic', rated: true },
      await guest(),
    )
    expect(rated.status).toBe(400)
    const daily = await api(
      '/api/games',
      'POST',
      { minutes: 0, increment: 0, public: false, color: 'w', variant: 'horde', days: 3 },
      await guest(),
    )
    expect(daily.status).toBe(400)
  })

  test('Chess960 and Horde games keep their start position in history', async () => {
    for (const variant of ['chess960', 'horde']) {
      const { white, black, created } = await newVariantGame(variant)
      expect(created.body.startFen).not.toBe(
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      )
      const joined = await joinGame(created.body.id, black)
      const resigned = await api(
        `/api/games/${created.body.id}/resign`,
        'POST',
        { revision: joined.revision },
        white,
      )
      expect(resigned.body.status).toBe('finished')
      const history = await api('/api/history', 'GET', undefined, black)
      const stored = history.body.games.find((game: any) => game.id === created.body.id)
      expect(stored?.variant).toBe(variant)
      expect(stored?.startFen).toBe(created.body.startFen)
    }
  })
})
