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
      avatar: 'jade',
    },
    cookie,
  )
  expect(profile.status).toBe(200)
  return cookie
}
function request(cookie: string, username: string) {
  return api('/api/friends/request', 'POST', { username }, cookie)
}
function names(body: any) {
  return body.friends.map((friend: any) => friend.username)
}

describe('Friends', () => {
  test('sends a request that appears as incoming for the target', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `falpha_${suffix}`
    const betaName = `fbeta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)

    const sent = await request(alpha, betaName)
    expect(sent.status).toBe(201)
    expect(sent.body.accepted).toBe(false)
    expect(sent.body.request.username).toBe(betaName)

    const alphaList = await api('/api/friends', 'GET', undefined, alpha)
    expect(alphaList.body.friends).toHaveLength(0)
    expect(alphaList.body.outgoing).toHaveLength(1)
    expect(alphaList.body.outgoing[0].username).toBe(betaName)
    expect(alphaList.body.incoming).toHaveLength(0)

    const betaList = await api('/api/friends', 'GET', undefined, beta)
    expect(betaList.body.incoming).toHaveLength(1)
    expect(betaList.body.incoming[0].username).toBe(alphaName)
    expect(betaList.body.outgoing).toHaveLength(0)

    expect((await request(alpha, betaName)).status).toBe(409)
    expect((await request(alpha, alphaName)).status).toBe(400)
    expect((await request(alpha, `missing_${suffix}`)).status).toBe(404)
  })

  test('only the recipient accepts, and the friendship is mutual', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `fgamma_${suffix}`
    const betaName = `fdelta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)
    await request(alpha, betaName)

    const wrongActor = await api(
      `/api/friends/${betaName}/accept`,
      'POST',
      {},
      alpha,
    )
    expect(wrongActor.status).toBe(403)

    const accepted = await api(
      `/api/friends/${alphaName}/accept`,
      'POST',
      {},
      beta,
    )
    expect(accepted.status).toBe(200)
    expect(accepted.body.friend.username).toBe(alphaName)

    expect(names((await api('/api/friends', 'GET', undefined, alpha)).body).sort()).toEqual(
      [betaName].sort(),
    )
    expect(names((await api('/api/friends', 'GET', undefined, beta)).body)).toEqual(
      [alphaName],
    )
    expect((await request(alpha, betaName)).status).toBe(409)
    expect((await request(beta, alphaName)).status).toBe(409)
  })

  test('a reciprocal request accepts the waiting one', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `feta_${suffix}`
    const betaName = `ftheta_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)
    await request(alpha, betaName)

    const reciprocal = await request(beta, alphaName)
    expect(reciprocal.status).toBe(200)
    expect(reciprocal.body.accepted).toBe(true)
    expect(reciprocal.body.friend.username).toBe(alphaName)

    const alphaList = await api('/api/friends', 'GET', undefined, alpha)
    expect(names(alphaList.body)).toEqual([betaName])
  })

  test('declines, cancellations and removals clear the relationship', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `fiota_${suffix}`
    const betaName = `fkappa_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)

    await request(alpha, betaName)
    const declined = await api(
      `/api/friends/${alphaName}/decline`,
      'POST',
      {},
      beta,
    )
    expect(declined.status).toBe(200)
    expect((await api('/api/friends', 'GET', undefined, beta)).body.incoming).toHaveLength(0)

    await request(alpha, betaName)
    const wrongCancel = await api(
      `/api/friends/${alphaName}/cancel`,
      'POST',
      {},
      beta,
    )
    expect(wrongCancel.status).toBe(403)
    const cancelled = await api(
      `/api/friends/${betaName}/cancel`,
      'POST',
      {},
      alpha,
    )
    expect(cancelled.status).toBe(200)
    expect((await api('/api/friends', 'GET', undefined, alpha)).body.outgoing).toHaveLength(0)

    await request(alpha, betaName)
    await api(`/api/friends/${alphaName}/accept`, 'POST', {}, beta)
    const removed = await api(
      `/api/friends/${betaName}/remove`,
      'POST',
      {},
      alpha,
    )
    expect(removed.status).toBe(200)
    expect((await api('/api/friends', 'GET', undefined, alpha)).body.friends).toHaveLength(0)
    expect((await api('/api/friends', 'GET', undefined, beta)).body.friends).toHaveLength(0)
    expect(
      (await api(`/api/friends/${betaName}/remove`, 'POST', {}, alpha)).status,
    ).toBe(404)
  })

  test('notifications record requests, acceptances and challenges, then mark read', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const alphaName = `flambda_${suffix}`
    const betaName = `fmu_${suffix}`
    const alpha = await claimedGuest(alphaName)
    const beta = await claimedGuest(betaName)

    await request(alpha, betaName)
    const betaInbox = await api('/api/notifications', 'GET', undefined, beta)
    expect(betaInbox.status).toBe(200)
    expect(betaInbox.body.unread).toBe(1)
    expect(betaInbox.body.notifications[0].type).toBe('friend-request')
    expect(betaInbox.body.notifications[0].panel).toBe('friends')
    expect(betaInbox.body.notifications[0].read).toBe(false)

    await api(`/api/friends/${alphaName}/accept`, 'POST', {}, beta)
    const alphaInbox = await api('/api/notifications', 'GET', undefined, alpha)
    expect(alphaInbox.body.unread).toBe(1)
    expect(alphaInbox.body.notifications[0].type).toBe('friend-accept')

    const challenge = await api(
      '/api/challenges',
      'POST',
      { username: betaName, minutes: 3, increment: 2, color: 'random' },
      alpha,
    )
    expect(challenge.status).toBe(201)
    const afterChallenge = await api('/api/notifications', 'GET', undefined, beta)
    expect(afterChallenge.body.unread).toBe(2)
    expect(
      afterChallenge.body.notifications.some(
        (entry: any) => entry.type === 'challenge',
      ),
    ).toBe(true)

    const marked = await api(
      '/api/notifications/read',
      'POST',
      { id: afterChallenge.body.notifications[0].id },
      beta,
    )
    expect(marked.status).toBe(200)
    const partiallyRead = await api('/api/notifications', 'GET', undefined, beta)
    expect(partiallyRead.body.unread).toBe(1)

    await api('/api/notifications/read', 'POST', {}, beta)
    expect((await api('/api/notifications', 'GET', undefined, beta)).body.unread).toBe(0)
    expect(
      (await api('/api/notifications', 'GET', undefined, alpha)).body.notifications,
    ).toHaveLength(1)
  })
})
