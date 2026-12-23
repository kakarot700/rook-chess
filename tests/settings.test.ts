import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'
import {
  DEFAULT_PREFERENCES,
  coercePreferences,
  normalizeStoredPreferences,
} from '../src/shared/settings'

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
async function claimedGuest(prefix: string) {
  const suffix = Math.random().toString(36).slice(2, 8)
  const username = `${prefix}_${suffix}`
  const session = await guest()
  const profile = await api(
    '/api/profile',
    'POST',
    {
      username,
      displayName: `Player ${username}`,
      country: 'US',
      avatar: 'violet',
    },
    session.cookie,
  )
  expect(profile.status).toBe(200)
  return { cookie: session.cookie, username }
}
const custom = {
  theme: 'walnut',
  pieces: 'outline',
  sound: false,
  confirmMoves: true,
  coordinates: false,
  appTheme: 'paper',
}

describe('Player settings', () => {
  test('a fresh account gets the documented defaults and stale rows normalise', async () => {
    const fresh = await claimedGuest('setfresh')
    const response = await api('/api/settings', 'GET', undefined, fresh.cookie)
    expect(response.status).toBe(200)
    expect(response.body.claimed).toBe(true)
    expect(response.body.settings).toEqual(DEFAULT_PREFERENCES)
    expect(response.body.defaults).toEqual(DEFAULT_PREFERENCES)

    // A stored row with an option that no longer exists falls back per field.
    expect(
      normalizeStoredPreferences({
        theme: 'lava',
        pieces: 'classic',
        sound: false,
        confirmMoves: false,
        coordinates: false,
      }),
    ).toEqual({
      theme: DEFAULT_PREFERENCES.theme,
      pieces: 'classic',
      sound: false,
      confirmMoves: false,
      coordinates: false,
      appTheme: 'system',
    })
  })

  test('a missing or malformed settings body coerces to defaults, never undefined', () => {
    expect(coercePreferences(undefined)).toEqual(DEFAULT_PREFERENCES)
    expect(coercePreferences(null)).toEqual(DEFAULT_PREFERENCES)
    expect(coercePreferences({})).toEqual(DEFAULT_PREFERENCES)
    expect(coercePreferences('green')).toEqual(DEFAULT_PREFERENCES)
    expect(coercePreferences({ theme: 'walnut', sound: false })).toEqual({
      ...DEFAULT_PREFERENCES,
      theme: 'walnut',
      sound: false,
    })
  })

  test('a saved set round-trips and comes back on a fresh request', async () => {
    const account = await claimedGuest('setsave')
    const saved = await api('/api/settings', 'POST', custom, account.cookie)
    expect(saved.status).toBe(200)
    expect(saved.body.settings).toEqual(custom)

    // A new request with the same session cookie is the same account.
    const again = await api('/api/settings', 'GET', undefined, account.cookie)
    expect(again.status).toBe(200)
    expect(again.body.settings).toEqual(custom)

    // Saving a second time updates the one row instead of adding another.
    const changed = await api(
      '/api/settings',
      'POST',
      { ...custom, theme: 'midnight', coordinates: true },
      account.cookie,
    )
    expect(changed.status).toBe(200)
    const after = await api('/api/settings', 'GET', undefined, account.cookie)
    expect(after.body.settings.theme).toBe('midnight')
    expect(after.body.settings.coordinates).toBe(true)
    expect(after.body.settings.pieces).toBe('outline')
  })

  test('invalid values are rejected and a guest cannot save', async () => {
    const account = await claimedGuest('setvalid')
    const cases = [
      { ...custom, theme: 'lava' },
      { ...custom, pieces: 'unicorn' },
      { ...custom, sound: 'yes' },
      { ...custom, confirmMoves: 1 },
      { ...custom, coordinates: null },
      { theme: 'walnut' },
      {},
    ]
    for (const body of cases) {
      const response = await api('/api/settings', 'POST', body, account.cookie)
      expect(response.status).toBe(400)
      expect(typeof response.body.error).toBe('string')
    }
    const kept = await api('/api/settings', 'GET', undefined, account.cookie)
    expect(kept.body.settings).toEqual(DEFAULT_PREFERENCES)

    const anon = await guest()
    const read = await api('/api/settings', 'GET', undefined, anon.cookie)
    expect(read.status).toBe(200)
    expect(read.body.claimed).toBe(false)
    expect(read.body.settings).toEqual(DEFAULT_PREFERENCES)
    const write = await api('/api/settings', 'POST', custom, anon.cookie)
    expect(write.status).toBe(400)
    expect(write.body.error).toContain('Claim a profile')
  })

  test('one account cannot read or change another account settings', async () => {
    const first = await claimedGuest('setone')
    const second = await claimedGuest('settwo')
    expect(
      (await api('/api/settings', 'POST', custom, first.cookie)).status,
    ).toBe(200)
    const other = await api('/api/settings', 'GET', undefined, second.cookie)
    expect(other.body.settings).toEqual(DEFAULT_PREFERENCES)
    expect(
      (await api('/api/settings', 'POST', custom, second.cookie)).status,
    ).toBe(200)
    expect(
      (await api('/api/settings', 'POST', { ...custom, theme: 'slate' }, second.cookie))
        .status,
    ).toBe(200)
    const still = await api('/api/settings', 'GET', undefined, first.cookie)
    expect(still.body.settings).toEqual(custom)

    const anonymous = await guest()
    expect(
      (await api('/api/settings', 'GET', undefined, anonymous.cookie)).body
        .settings,
    ).toEqual(DEFAULT_PREFERENCES)
  })

  test('saving settings leaves game and board endpoints unchanged', async () => {
    const white = await claimedGuest('setgame')
    const black = await guest()
    expect(
      (await api('/api/settings', 'POST', custom, white.cookie)).status,
    ).toBe(200)
    const created = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: true, color: 'w' },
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
    const moved = await api(
      `/api/games/${created.body.id}/move`,
      'POST',
      { revision: joined.body.revision, from: 'e2', to: 'e4' },
      white.cookie,
    )
    expect(moved.status).toBe(200)
    expect(moved.body.moves).toEqual(['e4'])
    expect(moved.body.fen).toContain('4P3')
    const watched = await api(
      `/api/watch/games/${created.body.id}`,
      'GET',
      undefined,
      black.cookie,
    )
    expect(watched.status).toBe(200)
    expect(watched.body.moves).toEqual(['e4'])
    expect(
      (await api('/api/settings', 'GET', undefined, white.cookie)).body.settings,
    ).toEqual(custom)
  })
})
