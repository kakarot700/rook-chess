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
async function claimedGuest(username: string) {
  const cookie = await guest()
  const profile = await api(
    '/api/profile',
    'POST',
    {
      username,
      displayName: `Player ${username}`,
      country: 'US',
      avatar: 'amber',
    },
    cookie,
  )
  expect(profile.status).toBe(200)
  return cookie
}
async function challenge(
  cookie: string,
  username: string,
  extra: Record<string, unknown> = {},
) {
  return api(
    '/api/challenges',
    'POST',
    { username, minutes: 5, increment: 0, color: 'w', ...extra },
    cookie,
  )
}

describe('Direct challenges', () => {
  test('creates a waiting offer and lists it for both players', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `alpha_${suffix}`
    const betaName = `beta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)

    const created = await challenge(alpha, betaName)
    expect(created.status).toBe(201)
    expect(created.body.challenge.target.username).toBe(betaName)
    expect(created.body.challenge.direction).toBe('outgoing')
    expect(created.body.challenge.yourColor).toBe('w')

    const betaInbox = await api('/api/challenges', 'GET', undefined, beta)
    expect(betaInbox.status).toBe(200)
    expect(betaInbox.body.incoming).toHaveLength(1)
    expect(betaInbox.body.incoming[0].challenger.username).toBe(alphaName)
    expect(betaInbox.body.incoming[0].yourColor).toBe('b')

    const alphaInbox = await api('/api/challenges', 'GET', undefined, alpha)
    expect(alphaInbox.body.outgoing).toHaveLength(1)
    expect(alphaInbox.body.outgoing[0].target.username).toBe(betaName)
  })

  test('only the target can accept, and acceptance creates a live game', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `gamma_${suffix}`
    const betaName = `delta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)
    const created = await challenge(alpha, betaName, { color: 'b' })
    const id = created.body.challenge.id

    const wrongActor = await api(`/api/challenges/${id}/accept`, 'POST', {}, alpha)
    expect(wrongActor.status).toBe(403)

    const accepted = await api(`/api/challenges/${id}/accept`, 'POST', {}, beta)
    expect(accepted.status).toBe(201)
    expect(accepted.body.game.status).toBe('playing')
    expect(accepted.body.game.seat).toBe('w')
    expect(accepted.body.game.white.name).toBe(`Player ${betaName}`)
    expect(accepted.body.game.black.name).toBe(`Player ${alphaName}`)
    expect(accepted.body.game.public).toBe(false)

    const again = await api(`/api/challenges/${id}/accept`, 'POST', {}, beta)
    expect(again.status).toBe(409)

    const betaInbox = await api('/api/challenges', 'GET', undefined, beta)
    expect(betaInbox.body.incoming).toHaveLength(0)
    const history = await api('/api/history', 'GET', undefined, alpha)
    expect(history.body.games.some((game: any) => game.id === accepted.body.game.id)).toBe(true)
  })

  test('declines and cancellations remove the offer without creating a game', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `epsilon_${suffix}`
    const betaName = `zeta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)

    const declined = await challenge(alpha, betaName)
    const declineResult = await api(
      `/api/challenges/${declined.body.challenge.id}/decline`,
      'POST',
      {},
      beta,
    )
    expect(declineResult.status).toBe(200)
    expect(
      (await api('/api/challenges', 'GET', undefined, beta)).body.incoming,
    ).toHaveLength(0)

    const cancelled = await challenge(alpha, betaName)
    const cancelResult = await api(
      `/api/challenges/${cancelled.body.challenge.id}/cancel`,
      'POST',
      {},
      alpha,
    )
    expect(cancelResult.status).toBe(200)
    expect(
      (await api('/api/challenges', 'GET', undefined, beta)).body.incoming,
    ).toHaveLength(0)

    const history = await api('/api/history', 'GET', undefined, alpha)
    expect(history.body.games).toHaveLength(0)
  })

  test('rejects self, unknown, duplicate and invalid offers', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `eta_${suffix}`
    const betaName = `theta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    await claimedGuest(betaName)

    expect((await challenge(alpha, alphaName)).status).toBe(400)
    expect((await challenge(alpha, `missing_${suffix}`)).status).toBe(404)
    expect((await challenge(alpha, betaName, { minutes: 0 })).status).toBe(400)

    expect((await challenge(alpha, betaName)).status).toBe(201)
    expect((await challenge(alpha, betaName)).status).toBe(409)
  })

  test('expires stale offers before listing them', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `iota_${suffix}`
    const betaName = `kappa_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)
    const created = await challenge(alpha, betaName)
    db.db
      .prepare('UPDATE challenges SET expires_at = ? WHERE id = ?')
      .run(Date.now() - 1, created.body.challenge.id)

    const inbox = await api('/api/challenges', 'GET', undefined, beta)
    expect(inbox.body.incoming).toHaveLength(0)
    const stored = db.db
      .prepare('SELECT status FROM challenges WHERE id = ?')
      .get(created.body.challenge.id) as { status: string }
    expect(stored.status).toBe('expired')
  })
})
