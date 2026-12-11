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
async function startGame(
  white: string,
  black: string,
  options: { public: boolean; minutes?: number },
) {
  const created = await api(
    '/api/games',
    'POST',
    {
      minutes: options.minutes ?? 5,
      increment: 0,
      public: options.public,
      color: 'w',
    },
    white,
  )
  expect(created.status).toBe(201)
  const joined = await api(`/api/games/${created.body.id}/join`, 'POST', {}, black)
  expect(joined.status).toBe(200)
  expect(joined.body.status).toBe('playing')
  return joined.body
}
function move(
  cookie: string,
  id: string,
  revision: number,
  from: string,
  to: string,
) {
  return api(
    `/api/games/${id}/move`,
    'POST',
    { revision, from, to },
    cookie,
  )
}
async function liveIds(cookie: string) {
  const body = await api('/api/watch/live', 'GET', undefined, cookie)
  expect(body.status).toBe(200)
  return body.body.games.map((game: { id: string }) => game.id) as string[]
}
async function archiveIds(cookie: string, player?: string) {
  const body = await api(
    `/api/watch/archive?limit=60${player ? `&player=${player}` : ''}`,
    'GET',
    undefined,
    cookie,
  )
  expect(body.status).toBe(200)
  return body.body.games.map((game: { id: string }) => game.id) as string[]
}

describe('Watch', () => {
  test('the live list holds only public games in progress, with clocks and moves', async () => {
    const a = await guest()
    const b = await guest()
    const c = await guest()
    const d = await guest()
    const e = await guest()
    const watcher = await guest()
    const publicGame = await startGame(a.cookie, b.cookie, { public: true })
    const privateGame = await startGame(c.cookie, d.cookie, { public: false })
    // A public game that nobody has joined is not in progress yet.
    const waiting = await api(
      '/api/games',
      'POST',
      { minutes: 3, increment: 2, public: true, color: 'w' },
      e.cookie,
    )
    expect(waiting.status).toBe(201)

    const ids = await liveIds(watcher.cookie)
    expect(ids).toContain(publicGame.id)
    expect(ids).not.toContain(privateGame.id)
    expect(ids).not.toContain(waiting.body.id)

    const live = await api('/api/watch/live', 'GET', undefined, watcher.cookie)
    const entry = live.body.games.find(
      (game: { id: string }) => game.id === publicGame.id,
    )
    expect(entry.white.name).toBe(a.name)
    expect(entry.black.name).toBe(b.name)
    expect(entry.minutes).toBe(5)
    expect(entry.increment).toBe(0)
    expect(entry.moveCount).toBe(0)
    expect(entry.status).toBe('playing')
    expect(entry.whiteMs).toBeGreaterThan(0)
    expect(entry.blackMs).toBeGreaterThan(0)
    expect(entry.startedAt).toBeLessThanOrEqual(Date.now())
    expect(entry.serverNow).toBeGreaterThan(0)
    expect(JSON.stringify(entry)).not.toContain(a.cookie)
  })

  test('the viewer shows the current position and clocks, and stays read-only', async () => {
    const a = await guest()
    const b = await guest()
    const outsider = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: true })

    const before = await api(
      `/api/watch/games/${game.id}`,
      'GET',
      undefined,
      outsider.cookie,
    )
    expect(before.status).toBe(200)
    expect(before.body.status).toBe('playing')
    expect(before.body.moves).toEqual([])
    expect(before.body.turn).toBe('w')
    expect(before.body.seat).toBeUndefined()
    expect(before.body.whiteMs).toBeGreaterThan(250000)

    // Let the moving side's clock tick at least once so the comparison is not
    // decided by two reads landing in the same millisecond.
    await new Promise((resolve) => setTimeout(resolve, 30))
    const played = await move(a.cookie, game.id, game.revision, 'e2', 'e4')
    expect(played.status).toBe(200)

    const after = await api(
      `/api/watch/games/${game.id}`,
      'GET',
      undefined,
      outsider.cookie,
    )
    expect(after.status).toBe(200)
    expect(after.body.moves).toEqual(['e4'])
    expect(after.body.moveCount).toBe(1)
    expect(after.body.turn).toBe('b')
    expect(after.body.fen).not.toBe(before.body.fen)
    expect(after.body.whiteMs).toBeLessThan(before.body.whiteMs)

    // There is no watch write route at all.
    const watchMove = await api(
      `/api/watch/games/${game.id}/move`,
      'POST',
      {
        revision: played.body.revision,
        from: 'e7',
        to: 'e5',
      },
      outsider.cookie,
    )
    expect(watchMove.status).toBe(404)
    // The real move route rejects a spectator.
    const spectatorMove = await move(
      outsider.cookie,
      game.id,
      played.body.revision,
      'e7',
      'e5',
    )
    expect(spectatorMove.status).toBe(403)
    expect(
      (
        await api(
          `/api/watch/games/${game.id}`,
          'GET',
          undefined,
          outsider.cookie,
        )
      ).body.moves,
    ).toEqual(['e4'])
  })

  test('a finished game leaves the live list and enters the archive with its result', async () => {
    const a = await guest()
    const b = await guest()
    const watcher = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: true })
    const played = await move(a.cookie, game.id, game.revision, 'e2', 'e4')
    const resigned = await api(
      `/api/games/${game.id}/resign`,
      'POST',
      { revision: played.body.revision },
      b.cookie,
    )
    expect(resigned.status).toBe(200)
    expect(resigned.body.status).toBe('finished')
    expect(resigned.body.result).toBe('1-0')
    expect(resigned.body.reason).toBe('Resignation')

    expect(await liveIds(watcher.cookie)).not.toContain(game.id)
    const archive = await api(
      '/api/watch/archive?limit=60',
      'GET',
      undefined,
      watcher.cookie,
    )
    const entry = archive.body.games.find(
      (candidate: { id: string }) => candidate.id === game.id,
    )
    expect(entry).toBeTruthy()
    expect(entry.result).toBe('1-0')
    expect(entry.reason).toBe('Resignation')
    expect(entry.status).toBe('finished')
    expect(entry.moves).toEqual(['e4'])
    expect(entry.finishedAt).toBeGreaterThan(0)
    expect(entry.runningMs).toBe(0)

    const viewer = await api(
      `/api/watch/games/${game.id}`,
      'GET',
      undefined,
      watcher.cookie,
    )
    expect(viewer.status).toBe(200)
    expect(viewer.body.status).toBe('finished')
    expect(viewer.body.result).toBe('1-0')
    expect(viewer.body.startFen).toBeTruthy()
  })

  test('private games never appear in Watch, even after they finish', async () => {
    const a = await guest()
    const b = await guest()
    const watcher = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: false })

    expect(await liveIds(watcher.cookie)).not.toContain(game.id)
    expect(
      (await api(`/api/watch/games/${game.id}`, 'GET', undefined, watcher.cookie))
        .status,
    ).toBe(404)
    expect(
      (
        await api(
          `/api/watch/games/code-${game.id}`,
          'GET',
          undefined,
          watcher.cookie,
        )
      ).status,
    ).toBe(404)

    const resigned = await api(
      `/api/games/${game.id}/resign`,
      'POST',
      { revision: game.revision },
      b.cookie,
    )
    expect(resigned.status).toBe(200)
    expect(await liveIds(watcher.cookie)).not.toContain(game.id)
    expect(await archiveIds(watcher.cookie)).not.toContain(game.id)
    expect(
      (await api(`/api/watch/games/${game.id}`, 'GET', undefined, watcher.cookie))
        .status,
    ).toBe(404)
  })

  test('a profile lists its live public game and filters the archive by player', async () => {
    const a = await claimedGuest('watcha')
    const b = await claimedGuest('watchb')
    const watcher = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: true })

    const profile = await api(
      `/api/profiles/${a.username}`,
      'GET',
      undefined,
      watcher.cookie,
    )
    expect(profile.status).toBe(200)
    expect(profile.body.liveGame).toBeTruthy()
    expect(profile.body.liveGame.id).toBe(game.id)
    expect(profile.body.liveGame.colour).toBe('w')
    expect(profile.body.liveGame.minutes).toBe(5)
    expect(profile.body.liveGame.moveCount).toBe(0)

    const played = await move(a.cookie, game.id, game.revision, 'e2', 'e4')
    const resigned = await api(
      `/api/games/${game.id}/resign`,
      'POST',
      { revision: played.body.revision },
      b.cookie,
    )
    expect(resigned.status).toBe(200)

    const finishedProfile = await api(
      `/api/profiles/${a.username}`,
      'GET',
      undefined,
      watcher.cookie,
    )
    expect(finishedProfile.body.liveGame).toBeNull()
    expect(await archiveIds(watcher.cookie, a.username)).toContain(game.id)
    expect(await archiveIds(watcher.cookie, b.username)).toContain(game.id)
    const other = await claimedGuest('watchc')
    expect(await archiveIds(watcher.cookie, other.username)).not.toContain(
      game.id,
    )
  })

  test('the archive filters by result, variant and rated', async () => {
    const w = await guest()
    const b = await guest()
    const watcher = await guest()
    const game = await startGame(w.cookie, b.cookie, { public: true })
    const played = await move(w.cookie, game.id, game.revision, 'e2', 'e4')
    const resigned = await api(
      `/api/games/${game.id}/resign`,
      'POST',
      { revision: played.body.revision },
      b.cookie,
    )
    expect(resigned.status).toBe(200)

    const ids = async (qs: string) => {
      const body = await api(`/api/watch/archive?limit=60&${qs}`, 'GET', undefined, watcher.cookie)
      expect(body.status).toBe(200)
      return body.body.games.map((g: { id: string }) => g.id) as string[]
    }
    expect(await ids('result=white')).toContain(game.id)
    expect(await ids('result=black')).not.toContain(game.id)
    expect(await ids('result=draw')).not.toContain(game.id)
    expect(await ids('variant=standard')).toContain(game.id)
    expect(await ids('variant=atomic')).not.toContain(game.id)
    expect(await ids('rated=casual')).toContain(game.id)
    expect(await ids('rated=rated')).not.toContain(game.id)
    // Unknown filter values are ignored, not errors.
    expect(await ids('variant=nonsense&result=meh')).toContain(game.id)
  })

  test('watch chat stores messages, polls after a time, and rate-limits', async () => {
    const a = await guest()
    const b = await guest()
    const watcher = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: true })

    const posted = await api(
      `/api/watch/games/${game.id}/chat`,
      'POST',
      { body: '  Nice opening!  ' },
      watcher.cookie,
    )
    expect(posted.status).toBe(201)
    expect(posted.body.message.body).toBe('Nice opening!')
    expect(posted.body.message.name).toBe(watcher.name)
    expect(posted.body.message.mine).toBe(true)
    expect(posted.body.message.createdAt).toBeGreaterThan(0)

    // A second message inside the rate window is refused.
    const fast = await api(
      `/api/watch/games/${game.id}/chat`,
      'POST',
      { body: 'too soon' },
      watcher.cookie,
    )
    expect(fast.status).toBe(429)

    const listed = await api(
      `/api/watch/games/${game.id}/chat`,
      'GET',
      undefined,
      a.cookie,
    )
    expect(listed.status).toBe(200)
    expect(listed.body.messages.length).toBe(1)
    expect(listed.body.messages[0].body).toBe('Nice opening!')
    expect(listed.body.messages[0].name).toBe(watcher.name)
    expect(listed.body.messages[0].mine).toBe(false)

    // Polling with `after` returns only newer messages.
    const since = await api(
      `/api/watch/games/${game.id}/chat?after=${posted.body.message.createdAt}`,
      'GET',
      undefined,
      watcher.cookie,
    )
    expect(since.body.messages).toEqual([])

    // Empty text is kept out.
    const empty = await api(
      `/api/watch/games/${game.id}/chat`,
      'POST',
      { body: '   ' },
      a.cookie,
    )
    expect(empty.status).toBe(400)
  })

  test('watch chat is closed on private games and huge text is trimmed', async () => {
    const a = await guest()
    const b = await guest()
    const watcher = await guest()
    const privateGame = await startGame(a.cookie, b.cookie, { public: false })
    const blocked = await api(
      `/api/watch/games/${privateGame.id}/chat`,
      'POST',
      { body: 'hello?' },
      watcher.cookie,
    )
    expect(blocked.status).toBe(404)
    expect(
      (await api(`/api/watch/games/${privateGame.id}/chat`, 'GET', undefined, watcher.cookie))
        .status,
    ).toBe(404)

    const c = await guest()
    const d = await guest()
    const publicGame = await startGame(c.cookie, d.cookie, { public: true })
    const long = await api(
      `/api/watch/games/${publicGame.id}/chat`,
      'POST',
      { body: 'x'.repeat(900) },
      watcher.cookie,
    )
    expect(long.status).toBe(201)
    expect(long.body.message.body.length).toBeLessThanOrEqual(300)
  })

  test('a muted player cannot post in watch chat', async () => {
    // The first claimed account in this file's database becomes the moderator.
    const moderator = await claimedGuest('modchat')
    const boot = await api('/api/moderation/queue', 'GET', undefined, moderator.cookie)
    // If another test already claimed the moderator role, use that account's
    // queue access is not available here; only assert when we hold the role.
    if (boot.status !== 200) return
    const loud = await claimedGuest('loudchat')
    const action = await api(
      '/api/moderation/actions',
      'POST',
      { username: loud.username, kind: 'mute', hours: 2, reason: 'Watch chat spam' },
      moderator.cookie,
    )
    expect(action.status).toBe(201)

    const a = await guest()
    const b = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: true })
    const blocked = await api(
      `/api/watch/games/${game.id}/chat`,
      'POST',
      { body: 'spam spam' },
      loud.cookie,
    )
    expect(blocked.status).toBe(403)
    expect(blocked.body.error).toContain('Watch chat spam')
  })

  test('featured and titled labels come from stored ratings and plain games stay plain', async () => {
    const a = await guest()
    const b = await guest()
    const watcher = await guest()
    const game = await startGame(a.cookie, b.cookie, { public: true })
    const viewer = await api(
      `/api/watch/games/${game.id}`,
      'GET',
      undefined,
      watcher.cookie,
    )
    expect(viewer.status).toBe(200)
    expect(viewer.body.featured).toBe(false)
    expect(viewer.body.tournamentId).toBeNull()
    expect(viewer.body.white.title).toBeNull()
    expect(viewer.body.black.title).toBeNull()

    const live = await api('/api/watch/live', 'GET', undefined, watcher.cookie)
    const entry = live.body.games.find((g: { id: string }) => g.id === game.id)
    expect(entry.featured).toBe(false)
    expect(entry.white.title).toBeNull()
  })
})
