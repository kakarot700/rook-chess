import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'
import {
  fenAfterMoves,
  explorerNode,
  resultPercents,
} from '../src/shared/openings'
import {
  MASTER_GAMES,
  masterGameById,
  masterGamesFor,
} from '../src/shared/masters'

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

async function api(path: string, cookie?: string) {
  const headers = new Headers({
    origin: 'http://127.0.0.1:5184',
    'sec-fetch-site': 'same-origin',
  })
  if (cookie) headers.set('cookie', cookie)
  const response = await app.fetch(
    new Request(`http://127.0.0.1:5184${path}`, { headers }),
    env,
    ctx,
  )
  return {
    status: response.status,
    body: (await response.json()) as any,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  }
}
async function guestCookie() {
  const res = await api('/api/session', undefined as never)
  // session is POST; use a direct fetch instead
  const response = await app.fetch(
    new Request('http://127.0.0.1:5184/api/session', {
      method: 'POST',
      headers: {
        origin: 'http://127.0.0.1:5184',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      },
      body: '{}',
    }),
    env,
    ctx,
  )
  expect(response.status).toBe(200)
  return response.headers.get('set-cookie')?.split(';')[0]
}

describe('Master games data', () => {
  test('every game replays legally with chess.js and ids are unique', () => {
    const ids = new Set<string>()
    for (const game of MASTER_GAMES) {
      expect(ids.has(game.id)).toBe(false)
      ids.add(game.id)
      const chess = new Chess()
      for (const san of game.moves) {
        expect(() => chess.move(san), `${game.id}: ${san}`).not.toThrow()
      }
      expect(game.moves.length).toBeGreaterThanOrEqual(10)
      expect(['1-0', '0-1', '½-½', '*']).toContain(game.result)
      if (game.excerpt) expect(game.result).toBe('*')
      if (chess.isCheckmate()) {
        expect(game.result).toBe(chess.turn() === 'w' ? '0-1' : '1-0')
      }
    }
    expect(MASTER_GAMES.length).toBeGreaterThanOrEqual(20)
  })

  test('masterGamesFor matches by SAN prefix', () => {
    const sicilian = masterGamesFor(['e4', 'c5', 'Nf3'])
    expect(sicilian.length).toBeGreaterThanOrEqual(3)
    expect(masterGamesFor([]).length).toBe(MASTER_GAMES.length)
    expect(masterGameById('morphy-opera-1858')?.white).toBe('Paul Morphy')
    expect(masterGameById('no-such-game')).toBeNull()
  })
})

describe('Explorer tree', () => {
  test('the start node lists first moves with FENs and tallies', () => {
    const node = explorerNode([])
    expect(node.fen).toBe(new Chess().fen())
    const moves = node.next.map((entry) => entry.move)
    expect(moves).toContain('e4')
    expect(moves).toContain('d4')
    expect(moves).toContain('c4')
    expect(moves).toContain('Nf3')
    for (const entry of node.next) {
      expect(entry.fen).toBe(fenAfterMoves([entry.move]))
      expect(entry.games).toBeGreaterThanOrEqual(0)
    }
    expect(node.games).toBe(MASTER_GAMES.length)
  })

  test('win rates come from real game results and sum to 100', () => {
    const node = explorerNode(['e4'])
    const decided = node.whiteWins + node.draws + node.blackWins
    // Cross-check against the raw list.
    const here = masterGamesFor(['e4'])
    expect(node.games).toBe(here.length)
    expect(node.whiteWins).toBe(here.filter((g) => g.result === '1-0').length)
    expect(node.draws).toBe(here.filter((g) => g.result === '½-½').length)
    expect(node.blackWins).toBe(here.filter((g) => g.result === '0-1').length)
    expect(decided).toBe(node.total)
    // Percentages always sum to 100 when any game is decided.
    if (decided > 0) {
      const pct = resultPercents(node)
      expect(pct.white + pct.draws + pct.black).toBe(100)
    }
    expect(resultPercents({ whiteWins: 1, draws: 1, blackWins: 1 })).toEqual({
      white: 33,
      draws: 33,
      black: 34,
    })
    expect(resultPercents({ whiteWins: 0, draws: 0, blackWins: 0 })).toEqual({
      white: 0,
      draws: 0,
      black: 0,
    })
  })

  test('named positions carry book names; illegal prefixes have no FEN', () => {
    const ruy = explorerNode(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
    expect(ruy.name).toBe('Ruy López')
    expect(ruy.fen).toBe(fenAfterMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']))
    expect(explorerNode(['e4', 'e4']).fen).toBeNull()
  })

  test('deep lines still resolve through master games', () => {
    const game = MASTER_GAMES[0]
    const prefix = game.moves.slice(0, 8)
    const node = explorerNode(prefix)
    expect(node.fen).not.toBeNull()
    expect(node.games).toBeGreaterThanOrEqual(1)
  })
})

describe('Explorer API', () => {
  test('GET /api/explorer returns the tree node for a prefix', async () => {
    const cookie = await guestCookie()
    const res = await api('/api/explorer?moves=e4,c5,Nf3', cookie)
    expect(res.status).toBe(200)
    expect(res.body.fen).toBe(fenAfterMoves(['e4', 'c5', 'Nf3']))
    expect(Array.isArray(res.body.next)).toBe(true)
    expect(res.body.next.length).toBeGreaterThan(0)
    expect(Array.isArray(res.body.masterGames)).toBe(true)
    expect(res.body.masterGames.length).toBeGreaterThanOrEqual(1)
  })

  test('GET /api/explorer rejects illegal and overlong lines', async () => {
    const cookie = await guestCookie()
    const bad = await api('/api/explorer?moves=e4,e4', cookie)
    expect(bad.status).toBe(400)
    const long = await api(
      `/api/explorer?moves=${Array.from({ length: 30 }, () => 'e4').join(',')}`,
      cookie,
    )
    expect(long.status).toBe(400)
  })

  test('GET /api/explorer/games/:id returns a replayable game', async () => {
    const cookie = await guestCookie()
    const res = await api('/api/explorer/games/morphy-opera-1858', cookie)
    expect(res.status).toBe(200)
    expect(res.body.white).toBe('Paul Morphy')
    const chess = new Chess()
    for (const san of res.body.moves) chess.move(san)
    const missing = await api('/api/explorer/games/no-such-game', cookie)
    expect(missing.status).toBe(404)
  })
})
