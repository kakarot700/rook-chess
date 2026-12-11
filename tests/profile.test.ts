import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import {
  achievementsFor,
  summarizeGames,
  usernameProblem,
  type PlayedGame,
} from '../src/shared/profile'
import { app } from '../src/worker/index'

// The same in-memory D1 adapter used by the tournament suite: real Hono
// routes, real SQL, real settlement, no network.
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
function profileBody(username: string, overrides: Record<string, unknown> = {}) {
  return {
    username,
    displayName: username[0].toUpperCase() + username.slice(1),
    country: 'GB',
    bio: 'Play for the middle.',
    avatar: 'jade',
    ...overrides,
  }
}
async function claim(cookie: string, username: string, overrides = {}) {
  const response = await api('/api/profile', 'POST', profileBody(username, overrides), cookie)
  expect({ status: response.status, body: response.body }).toMatchObject({ status: 200 })
  return response.body
}

describe('profile rules', () => {
  test('usernames are normalised and validated', () => {
    expect(usernameProblem('ada_lovelace')).toBeNull()
    expect(usernameProblem('ad')).toContain('3–20')
    expect(usernameProblem('12345')).toContain('letter')
    expect(usernameProblem('_ada')).toContain('underscore')
    expect(usernameProblem('ada lovelace')).toContain('3–20')
  })

  test('stats split by colour, pool, opening and form', () => {
    const games: PlayedGame[] = [
      {
        id: '1',
        at: 1,
        colour: 'w',
        outcome: 'win',
        category: 'blitz',
        variant: 'standard',
        opening: 'Italian Game',
        opponent: 'Bo',
        rated: true,
        tournament: false,
        moves: 30,
      },
      {
        id: '2',
        at: 2,
        colour: 'b',
        outcome: 'loss',
        category: 'blitz',
        variant: 'standard',
        opening: 'Italian Game',
        opponent: 'Cy',
        rated: true,
        tournament: false,
        moves: 40,
      },
      {
        id: '3',
        at: 3,
        colour: 'w',
        outcome: 'draw',
        category: 'rapid',
        variant: 'koth',
        opening: null,
        opponent: 'Di',
        rated: false,
        tournament: true,
        moves: 20,
      },
    ]
    const stats = summarizeGames(games)
    expect(stats.played).toBe(3)
    expect([stats.wins, stats.draws, stats.losses]).toEqual([1, 1, 1])
    expect(stats.winRate).toBe(33)
    expect(stats.colour.w).toMatchObject({ played: 2, wins: 1, draws: 1 })
    expect(stats.colour.b).toMatchObject({ played: 1, losses: 1 })
    expect(stats.category.rapid.played).toBe(1)
    expect(stats.variant.koth.played).toBe(1)
    expect(stats.rated.played).toBe(2)
    expect(stats.openings[0]).toMatchObject({
      name: 'Italian Game',
      played: 2,
      wins: 1,
      losses: 1,
    })
    expect(stats.openings.some((line) => line.name === 'Uncommon opening')).toBe(true)
    expect(stats.form).toEqual(['win', 'loss', 'draw'])
    expect(stats.bestStreak).toBe(1)
  })

  test('achievements follow the totals', () => {
    const stats = summarizeGames([
      {
        id: '1',
        at: 1,
        colour: 'w',
        outcome: 'win',
        category: 'bullet',
        variant: 'standard',
        opening: null,
        opponent: 'Bo',
        rated: false,
        tournament: false,
        moves: 10,
      },
    ])
    const badges = achievementsFor({
      stats,
      puzzleRating: 1250,
      puzzleStreak: 4,
      rushBest: 12,
      tournamentsPlayed: 1,
      tournamentsWon: 0,
      followers: 0,
    })
    const earned = badges.filter((badge) => badge.earned).map((badge) => badge.id)
    expect(earned).toContain('first-game')
    expect(earned).toContain('first-win')
    expect(earned).toContain('tournament-player')
    expect(earned).toContain('puzzle-1200')
    expect(earned).not.toContain('ten-wins')
    expect(earned).not.toContain('champion')
  })
})

describe('profile endpoints', () => {
  test('a guest claims a profile and it becomes public', async () => {
    const ada = await guest()
    const body = await claim(ada, 'ada')
    expect(body.claimed).toBe(true)
    expect(body.profile.username).toBe('ada')
    expect(body.profile.avatar).toBe('jade')
    expect(body.isSelf).toBe(true)

    const own = await api('/api/profile', 'GET', undefined, ada)
    expect(own.body.profile.displayName).toBe('Ada')

    const bo = await guest()
    const publicView = await api('/api/profiles/ada', 'GET', undefined, bo)
    expect(publicView.status).toBe(200)
    expect(publicView.body.profile.username).toBe('ada')
    expect(publicView.body.isSelf).toBe(false)
  })

  test('usernames are unique and input is validated', async () => {
    const bo = await guest()
    const duplicate = await api('/api/profile', 'POST', profileBody('ada'), bo)
    expect(duplicate.status).toBe(409)

    const invalid = await api(
      '/api/profile',
      'POST',
      profileBody('x', { displayName: 'X' }),
      bo,
    )
    expect(invalid.status).toBe(400)

    const unknown = await api('/api/profiles/nobody_here', 'GET', undefined, bo)
    expect(unknown.status).toBe(404)
  })

  test('following is a toggle and the feed reports the followed player', async () => {
    const ada = await guest()
    await claim(ada, 'ada_two')
    const cy = await guest()
    await claim(cy, 'cyrus')

    const follow = await api('/api/profiles/ada_two/follow', 'POST', {}, cy)
    expect(follow.status).toBe(200)
    expect(follow.body.following).toBe(true)
    expect(follow.body.followers).toBe(1)

    const target = await api('/api/profiles/ada_two', 'GET', undefined, cy)
    expect(target.body.isFollowing).toBe(true)
    expect(target.body.followers).toBe(1)

    const self = await api('/api/profiles/cyrus/follow', 'POST', {}, cy)
    expect(self.status).toBe(400)

    const undo = await api('/api/profiles/ada_two/follow', 'POST', {}, cy)
    expect(undo.body.following).toBe(false)
    expect(undo.body.followers).toBe(0)

    const search = await api('/api/profiles?q=ad', 'GET', undefined, cy)
    expect(search.body.players.map((player: any) => player.username)).toContain('ada_two')
  })

  test('finished games appear in the record, opening stats and feed', async () => {
    const white = await guest()
    const black = await guest()
    await claim(white, 'whit')
    await claim(black, 'blak')

    const created = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: false, color: 'w', rated: false },
      white,
    )
    expect(created.status).toBe(201)
    const joined = await api(`/api/games/${created.body.id}/join`, 'POST', {}, black)
    expect(joined.status).toBe(200)
    let revision = joined.body.revision
    const moves: [string, string, string][] = [
      [white, 'e2', 'e4'],
      [black, 'e7', 'e5'],
      [white, 'g1', 'f3'],
      [black, 'b8', 'c6'],
    ]
    for (const [cookie, from, to] of moves) {
      const moved = await api(
        `/api/games/${created.body.id}/move`,
        'POST',
        { revision, from, to },
        cookie,
      )
      expect(moved.status).toBe(200)
      revision = moved.body.revision
    }
    const resigned = await api(
      `/api/games/${created.body.id}/resign`,
      'POST',
      { revision },
      white,
    )
    expect(resigned.body.status).toBe('finished')
    expect(resigned.body.result).toBe('0-1')

    const record = await api('/api/profile', 'GET', undefined, black)
    expect(record.body.stats.played).toBe(1)
    expect(record.body.stats.wins).toBe(1)
    expect(record.body.stats.colour.b.wins).toBe(1)
    expect(record.body.stats.openings[0].name).toBe('Open Game: Knight Attack')
    expect(record.body.recent[0].opponent).toBe('Whit')
    const badges = record.body.achievements.filter((badge: any) => badge.earned)
    expect(badges.map((badge: any) => badge.id)).toContain('first-win')

    const follower = await guest()
    await claim(follower, 'fan')
    await api('/api/profiles/blak/follow', 'POST', {}, follower)
    const feed = await api('/api/profile', 'GET', undefined, follower)
    expect(feed.body.feed.length).toBeGreaterThan(0)
    expect(feed.body.feed[0].username).toBe('blak')
    expect(feed.body.feed[0].outcome).toBe('win')
  })
})
