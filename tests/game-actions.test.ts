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

async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  cookie?: string,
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
  const response = await api('/api/session', 'POST', {})
  expect(response.status).toBe(200)
  return { cookie: response.cookie!, name: response.body.name as string }
}
/** Two fresh players in a live 5+0 game. */
async function pair(publicGame = false) {
  const white = await guest()
  const black = await guest()
  const created = await api(
    '/api/games',
    'POST',
    { minutes: 5, increment: 0, public: publicGame, color: 'w' },
    white.cookie,
  )
  expect(created.status).toBe(201)
  const joined = await api(
    `/api/games/${created.body.id}/join`,
    'POST',
    {},
    black.cookie,
  )
  expect(joined.status).toBe(200)
  expect(joined.body.status).toBe('playing')
  return {
    id: created.body.id as string,
    revision: joined.body.revision as number,
    white,
    black,
  }
}
function act(
  cookie: string,
  id: string,
  action: string,
  revision: number,
  extra: object = {},
) {
  return api(
    `/api/games/${id}/${action}`,
    'POST',
    { revision, ...extra },
    cookie,
  )
}
function game(cookie: string, id: string) {
  return api(`/api/games/${id}`, 'GET', undefined, cookie)
}

describe('Live game actions', () => {
  test('a resign from either colour gives the opponent the win exactly once', async () => {
    const first = await pair()
    const resigned = await act(
      first.white.cookie,
      first.id,
      'resign',
      first.revision,
    )
    expect(resigned.status).toBe(200)
    expect(resigned.body.status).toBe('finished')
    expect(resigned.body.result).toBe('0-1')
    expect(resigned.body.reason).toBe('Resignation')

    // Both sides read the same persisted terminal state.
    for (const cookie of [first.white.cookie, first.black.cookie]) {
      const view = await game(cookie, first.id)
      expect(view.status).toBe(200)
      expect(view.body.status).toBe('finished')
      expect(view.body.result).toBe('0-1')
      expect(view.body.reason).toBe('Resignation')
    }
    const spectator = await guest()
    expect((await game(spectator.cookie, first.id)).body.result).toBe('0-1')

    // A second resign is refused and never overwrites the result.
    const again = await act(
      first.black.cookie,
      first.id,
      'resign',
      resigned.body.revision,
    )
    expect(again.status).toBe(409)
    expect(again.body.error).toContain('not in play')
    expect((await game(first.white.cookie, first.id)).body.result).toBe('0-1')

    // A move after the resignation is refused too.
    const late = await act(
      first.black.cookie,
      first.id,
      'move',
      resigned.body.revision,
      { from: 'e7', to: 'e5' },
    )
    expect(late.status).toBe(409)

    const second = await pair()
    const blackResigned = await act(
      second.black.cookie,
      second.id,
      'resign',
      second.revision,
    )
    expect(blackResigned.status).toBe(200)
    expect(blackResigned.body.result).toBe('1-0')
    expect(blackResigned.body.reason).toBe('Resignation')
    expect((await game(second.white.cookie, second.id)).body.result).toBe('1-0')
  })

  test('a draw offer is visible, accepted or declined, and only players may act', async () => {
    const first = await pair()
    const offered = await act(
      first.white.cookie,
      first.id,
      'draw',
      first.revision,
    )
    expect(offered.status).toBe(200)
    expect(offered.body.status).toBe('playing')
    expect(offered.body.drawOffer).toBe('w')
    // The opponent and a spectator both see the offer in the game state.
    expect((await game(first.black.cookie, first.id)).body.drawOffer).toBe('w')
    const spectator = await guest()
    expect((await game(spectator.cookie, first.id)).body.drawOffer).toBe('w')

    // A spectator cannot accept or decline.
    const outsiderAccept = await act(
      spectator.cookie,
      first.id,
      'draw',
      offered.body.revision,
    )
    expect(outsiderAccept.status).toBe(403)
    const outsiderDecline = await act(
      spectator.cookie,
      first.id,
      'decline',
      offered.body.revision,
    )
    expect(outsiderDecline.status).toBe(403)
    expect((await game(first.black.cookie, first.id)).body.drawOffer).toBe('w')

    const accepted = await act(
      first.black.cookie,
      first.id,
      'draw',
      offered.body.revision,
    )
    expect(accepted.status).toBe(200)
    expect(accepted.body.status).toBe('finished')
    expect(accepted.body.result).toBe('½-½')
    expect(accepted.body.reason).toBe('Draw agreed')
    expect(accepted.body.drawOffer).toBeNull()
    expect((await game(first.white.cookie, first.id)).body.result).toBe('½-½')

    // A declined offer leaves the game live and playable.
    const second = await pair()
    const offer = await act(
      second.white.cookie,
      second.id,
      'draw',
      second.revision,
    )
    expect(offer.status).toBe(200)
    const declined = await act(
      second.black.cookie,
      second.id,
      'decline',
      offer.body.revision,
    )
    expect(declined.status).toBe(200)
    expect(declined.body.status).toBe('playing')
    expect(declined.body.drawOffer).toBeNull()
    const played = await act(
      second.white.cookie,
      second.id,
      'move',
      declined.body.revision,
      { from: 'e2', to: 'e4' },
    )
    expect(played.status).toBe(200)
    expect(played.body.moves).toEqual(['e4'])
    expect(played.body.status).toBe('playing')
  })

  test('a non-participant cannot resign or end the game', async () => {
    const gamePair = await pair()
    const outsider = await guest()
    for (const action of ['resign', 'draw', 'decline', 'abort', 'rematch']) {
      const response = await act(
        outsider.cookie,
        gamePair.id,
        action,
        gamePair.revision,
      )
      expect(response.status).toBe(403)
      expect(response.body.error).toBe('Only the players can change this game.')
    }
    const view = await game(gamePair.white.cookie, gamePair.id)
    expect(view.body.status).toBe('playing')
    expect(view.body.result).toBeNull()
  })

  test('abort and rematch honour their preconditions', async () => {
    const aborted = await pair()
    const stop = await act(
      aborted.white.cookie,
      aborted.id,
      'abort',
      aborted.revision,
    )
    expect(stop.status).toBe(200)
    expect(stop.body.status).toBe('cancelled')
    expect(stop.body.reason).toBe('Aborted')
    expect(stop.body.result).toBeNull()
    expect((await game(aborted.black.cookie, aborted.id)).body.status).toBe(
      'cancelled',
    )

    const tooLate = await pair()
    const moved = await act(
      tooLate.white.cookie,
      tooLate.id,
      'move',
      tooLate.revision,
      { from: 'e2', to: 'e4' },
    )
    expect(moved.status).toBe(200)
    const refusedAbort = await act(
      tooLate.black.cookie,
      tooLate.id,
      'abort',
      moved.body.revision,
    )
    expect(refusedAbort.status).toBe(409)
    expect(refusedAbort.body.error).toContain('before the first move')
    expect((await game(tooLate.white.cookie, tooLate.id)).body.status).toBe(
      'playing',
    )

    const early = await act(
      tooLate.white.cookie,
      tooLate.id,
      'rematch',
      moved.body.revision,
    )
    expect(early.status).toBe(409)
    expect(early.body.error).toContain('Finish the game')

    const finished = await act(
      tooLate.white.cookie,
      tooLate.id,
      'resign',
      moved.body.revision,
    )
    expect(finished.status).toBe(200)
    const offered = await act(
      tooLate.white.cookie,
      tooLate.id,
      'rematch',
      finished.body.revision,
    )
    expect(offered.status).toBe(200)
    expect(offered.body.rematchOffer).toBe('w')
    expect(offered.body.rematchGameId).toBeNull()

    const accepted = await act(
      tooLate.black.cookie,
      tooLate.id,
      'rematch',
      offered.body.revision,
    )
    expect(accepted.status).toBe(200)
    const nextId = accepted.body.rematchGameId as string
    expect(nextId).toBeTruthy()
    expect(accepted.body.result).toBe('0-1')

    // The rematch is a new playable game with the colours swapped.
    const fresh = await game(tooLate.black.cookie, nextId)
    expect(fresh.status).toBe(200)
    expect(fresh.body.status).toBe('playing')
    expect(fresh.body.white.name).toBe(tooLate.black.name)
    expect(fresh.body.black.name).toBe(tooLate.white.name)
    expect(fresh.body.moves).toEqual([])
    const firstMove = await act(
      tooLate.black.cookie,
      nextId,
      'move',
      fresh.body.revision,
      { from: 'e2', to: 'e4' },
    )
    expect(firstMove.status).toBe(200)
    expect(firstMove.body.moves).toEqual(['e4'])

    const second = await act(
      tooLate.black.cookie,
      tooLate.id,
      'rematch',
      accepted.body.revision,
    )
    expect(second.status).toBe(409)
    expect(second.body.error).toContain('already ready')
    expect((await game(tooLate.white.cookie, tooLate.id)).body.result).toBe(
      '0-1',
    )
  })

  test('the game state and move endpoints still behave unchanged', async () => {
    const gamePair = await pair()
    const before = await game(gamePair.white.cookie, gamePair.id)
    expect(before.status).toBe(200)
    expect(before.body.status).toBe('playing')
    expect(before.body.revision).toBe(gamePair.revision)
    expect(before.body.fen.split(' ')[1]).toBe('w')

    const moved = await act(
      gamePair.white.cookie,
      gamePair.id,
      'move',
      gamePair.revision,
      { from: 'e2', to: 'e4' },
    )
    expect(moved.status).toBe(200)
    expect(moved.body.moves).toEqual(['e4'])
    expect(moved.body.fen.split(' ')[1]).toBe('b')

    const stale = await act(
      gamePair.black.cookie,
      gamePair.id,
      'move',
      gamePair.revision,
      { from: 'e7', to: 'e5' },
    )
    expect(stale.status).toBe(409)

    const history = await api(
      '/api/history',
      'GET',
      undefined,
      gamePair.white.cookie,
    )
    expect(history.status).toBe(200)
    expect(history.body.games[0].id).toBe(gamePair.id)
    expect(history.body.games[0].status).toBe('playing')
    expect(history.body.games[0].moves).toEqual(['e4'])
  })
})
