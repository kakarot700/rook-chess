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
async function claimedGuest(username: string) {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  const profile = await api(
    '/api/profile',
    'POST',
    { username, displayName: `Player ${username}`, country: 'US', avatar: 'violet' },
    session.cookie!,
  )
  expect(profile.status).toBe(200)
  return session.cookie!
}
async function createClub(cookie: string, name: string) {
  const created = await api(
    '/api/clubs',
    'POST',
    { name, description: `${name} description`, joinPolicy: 'open' },
    cookie,
  )
  expect(created.status).toBe(201)
  return created.body.slug as string
}
function join(cookie: string, slug: string) {
  return api(`/api/clubs/${slug}/join`, 'POST', {}, cookie)
}
function notificationTypes(cookie: string): Promise<ApiResult> {
  return api('/api/notifications', 'GET', undefined, cookie)
}

type LeagueFixture = {
  suffix: string
  owner: string
  member: string
  otherOwner: string
  otherMember: string
  slug: string
  otherSlug: string
}

async function leagueFixture(): Promise<LeagueFixture> {
  const suffix = Math.random().toString(36).slice(2, 8)
  const ownerName = `lowner_${suffix}`
  const memberName = `lmember_${suffix}`
  const otherOwnerName = `low_${suffix}`
  const otherMemberName = `lom_${suffix}`
  const owner = await claimedGuest(ownerName)
  const member = await claimedGuest(memberName)
  const otherOwner = await claimedGuest(otherOwnerName)
  const otherMember = await claimedGuest(otherMemberName)
  const slug = await createClub(owner, `League ${suffix}`)
  const otherSlug = await createClub(otherOwner, `Rivals ${suffix}`)
  await join(member, slug)
  await join(otherMember, otherSlug)
  return { suffix, owner, member, otherOwner, otherMember, slug, otherSlug }
}

describe('Club leagues', () => {
  test('creates a league, adds clubs and restricts management to host admins', async () => {
    const f = await leagueFixture()

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/leagues`,
          'POST',
          { name: `Winter League ${f.suffix}`, season: 'Season 1' },
          f.member,
        )
      ).status,
    ).toBe(403)

    const created = await api(
      `/api/clubs/${f.slug}/leagues`,
      'POST',
      { name: `Winter League ${f.suffix}`, season: 'Season 1' },
      f.owner,
    )
    expect(created.status).toBe(201)
    expect(created.body.name).toBe(`Winter League ${f.suffix}`)
    expect(created.body.season).toBe('Season 1')
    expect(created.body.host.slug).toBe(f.slug)
    expect(created.body.canAdmin).toBe(true)
    expect(created.body.standings).toHaveLength(1)
    expect(created.body.standings[0].slug).toBe(f.slug)
    expect(created.body.standings[0].played).toBe(0)
    expect(created.body.standings[0].points).toBe(0)
    const leagueSlug = created.body.slug

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/leagues/${leagueSlug}/clubs`,
          'POST',
          { clubSlug: f.otherSlug },
          f.member,
        )
      ).status,
    ).toBe(403)
    // A league is looked up through its host club, so another club cannot manage it.
    expect(
      (
        await api(
          `/api/clubs/${f.otherSlug}/leagues/${leagueSlug}/clubs`,
          'POST',
          { clubSlug: f.slug },
          f.otherOwner,
        )
      ).status,
    ).toBe(404)

    const added = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}/clubs`,
      'POST',
      { clubSlug: f.otherSlug },
      f.owner,
    )
    expect(added.status).toBe(201)
    expect(added.body.clubs.map((club: any) => club.slug).sort()).toEqual(
      [f.slug, f.otherSlug].sort(),
    )
    expect(added.body.standings).toHaveLength(2)
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/leagues/${leagueSlug}/clubs`,
          'POST',
          { clubSlug: f.otherSlug },
          f.owner,
        )
      ).status,
    ).toBe(409)
    const inbox = await notificationTypes(f.otherOwner)
    expect(
      inbox.body.notifications.some(
        (entry: any) =>
          entry.type === 'club-league' && entry.panel === 'clubs',
      ),
    ).toBe(true)

    const memberView = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}`,
      'GET',
      undefined,
      f.otherMember,
    )
    expect(memberView.status).toBe(200)
    expect(memberView.body.canAdmin).toBe(false)
    expect(memberView.body.standings).toHaveLength(2)
    expect(
      (
        await api('/api/clubs/missing-club/leagues', 'GET', undefined, f.member)
      ).status,
    ).toBe(404)
  })

  test('finished league matches update the standings table once', async () => {
    const f = await leagueFixture()
    const leagueSlug = (
      await api(
        `/api/clubs/${f.slug}/leagues`,
        'POST',
        { name: `Spring League ${f.suffix}` },
        f.owner,
      )
    ).body.slug
    await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}/clubs`,
      'POST',
      { clubSlug: f.otherSlug },
      f.owner,
    )

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/leagues/${leagueSlug}/matches`,
          'POST',
          {
            homeSlug: f.slug,
            awaySlug: 'not-in-league',
            minutes: 10,
            increment: 0,
          },
          f.owner,
        )
      ).status,
    ).toBe(404)

    const scheduled = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}/matches`,
      'POST',
      { homeSlug: f.slug, awaySlug: f.otherSlug, minutes: 10, increment: 0 },
      f.owner,
    )
    expect(scheduled.status).toBe(201)
    expect(scheduled.body.matches).toHaveLength(1)
    expect(scheduled.body.matches[0].status).toBe('scheduled')
    const matchId = scheduled.body.matches[0].id

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/matches/${matchId}/result`,
          'POST',
          { result: 'home' },
          f.member,
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await api(
          `/api/clubs/${f.otherSlug}/matches/${matchId}/result`,
          'POST',
          { result: 'maybe' },
          f.owner,
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await api(
          `/api/clubs/${f.otherSlug}/matches/${matchId}/result`,
          'POST',
          { result: 'home' },
          f.owner,
        )
      ).status,
    ).toBe(200)

    const afterWin = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}`,
      'GET',
      undefined,
      f.otherMember,
    )
    const table = afterWin.body.standings
    const host = table.find((row: any) => row.slug === f.slug)
    const away = table.find((row: any) => row.slug === f.otherSlug)
    expect(host).toMatchObject({ rank: 1, played: 1, won: 1, drawn: 0, lost: 0, points: 1 })
    expect(away).toMatchObject({ rank: 2, played: 1, won: 0, drawn: 0, lost: 1, points: 0 })
    expect(afterWin.body.matches[0].status).toBe('finished')
    expect(afterWin.body.matches[0].homeScore).toBe(1)
    expect(afterWin.body.matches[0].awayScore).toBe(0)

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/matches/${matchId}/result`,
          'POST',
          { result: 'away' },
          f.owner,
        )
      ).status,
    ).toBe(409)
    const unchanged = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}`,
      'GET',
      undefined,
      f.owner,
    )
    expect(
      unchanged.body.standings.find((row: any) => row.slug === f.slug).played,
    ).toBe(1)

    const drawMatch = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}/matches`,
      'POST',
      { homeSlug: f.slug, awaySlug: f.otherSlug, minutes: 5, increment: 3 },
      f.owner,
    )
    const drawId = drawMatch.body.matches[0].id
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/matches/${drawId}/result`,
          'POST',
          { result: 'draw' },
          f.otherOwner,
        )
      ).status,
    ).toBe(200)
    const drawn = await api(
      `/api/clubs/${f.slug}/leagues/${leagueSlug}`,
      'GET',
      undefined,
      f.member,
    )
    const hostRow = drawn.body.standings.find((row: any) => row.slug === f.slug)
    const awayRow = drawn.body.standings.find(
      (row: any) => row.slug === f.otherSlug,
    )
    expect(hostRow).toMatchObject({ played: 2, won: 1, drawn: 1, lost: 0, points: 1.5 })
    expect(awayRow).toMatchObject({ played: 2, won: 0, drawn: 1, lost: 1, points: 0.5 })

    const clubPage = await api(`/api/clubs/${f.slug}`, 'GET', undefined, f.owner)
    expect(
      clubPage.body.matches.some(
        (match: any) => match.id === drawId && match.status === 'finished',
      ),
    ).toBe(true)
  })
})

describe('Vote chess', () => {
  async function voteFixture() {
    const f = await leagueFixture()
    const started = await api(
      `/api/clubs/${f.slug}/vote`,
      'POST',
      { opponentSlug: f.otherSlug, windowMinutes: 10, hostColor: 'w' },
      f.owner,
    )
    return { ...f, started }
  }

  test('members vote, change their vote and only one ballot is counted', async () => {
    const f = await voteFixture()
    expect(f.started.status).toBe(201)
    expect(f.started.body.status).toBe('voting')
    expect(f.started.body.turn).toBe('w')
    expect(f.started.body.hostColor).toBe('w')
    expect(f.started.body.viewer.canVote).toBe(true)
    expect(f.started.body.moves).toEqual([])
    const gameId = f.started.body.id

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote/${gameId}/vote`,
          'POST',
          { move: 'e2e4' },
          f.otherMember,
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote/${gameId}/vote`,
          'POST',
          { move: 'e2e5' },
          f.member,
        )
      ).status,
    ).toBe(400)

    const first = await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'e2e4' },
      f.member,
    )
    expect(first.status).toBe(200)
    expect(first.body.myVote).toBe('e2e4')
    expect(first.body.votesTotal).toBe(1)
    expect(
      first.body.candidates.find((entry: any) => entry.uci === 'e2e4').votes,
    ).toBe(1)

    const second = await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'd2d4' },
      f.owner,
    )
    expect(second.status).toBe(200)
    expect(second.body.votesTotal).toBe(2)
    expect(
      second.body.candidates.find((entry: any) => entry.uci === 'd2d4').votes,
    ).toBe(1)
    expect(second.body.leader.uci).toBe('d2d4')

    const changed = await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'd2d4' },
      f.member,
    )
    expect(changed.status).toBe(200)
    expect(changed.body.myVote).toBe('d2d4')
    expect(changed.body.votesTotal).toBe(2)
    expect(
      changed.body.candidates.find((entry: any) => entry.uci === 'e2e4').votes,
    ).toBe(0)
    expect(
      changed.body.candidates.find((entry: any) => entry.uci === 'd2d4').votes,
    ).toBe(2)
    expect(changed.body.leader.san).toBe('d4')

    const page = await api(
      `/api/clubs/${f.slug}/vote/${gameId}`,
      'GET',
      undefined,
      f.otherOwner,
    )
    expect(page.status).toBe(200)
    expect(page.body.votesTotal).toBe(2)
    expect(page.body.viewer.canVote).toBe(false)

    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote/${gameId}/close`,
          'POST',
          {},
          f.member,
        )
      ).status,
    ).toBe(403)
  })

  test('closing a vote applies the winning move exactly once', async () => {
    const f = await voteFixture()
    const gameId = f.started.body.id

    await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'g1f3' },
      f.member,
    )
    await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'g1f3' },
      f.owner,
    )
    await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'b1c3' },
      f.owner,
    )

    const closed = await api(
      `/api/clubs/${f.slug}/vote/${gameId}/close`,
      'POST',
      {},
      f.owner,
    )
    expect(closed.status).toBe(200)
    expect(closed.body.applied).toBe('g1f3')
    expect(closed.body.moveNumber).toBe(2)
    expect(closed.body.moves).toEqual(['Nf3'])
    expect(closed.body.turn).toBe('b')
    expect(closed.body.side).toBe('away')
    expect(closed.body.votesTotal).toBe(0)
    expect(closed.body.fen).not.toContain('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')

    const second = await api(
      `/api/clubs/${f.slug}/vote/${gameId}/close`,
      'POST',
      {},
      f.owner,
    )
    expect(second.status).toBe(409)
    const after = await api(
      `/api/clubs/${f.slug}/vote/${gameId}`,
      'GET',
      undefined,
      f.owner,
    )
    expect(after.body.moveNumber).toBe(2)
    expect(after.body.moves).toEqual(['Nf3'])

    // Only the club on the move can vote, and the closed ballots do not carry over.
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote/${gameId}/vote`,
          'POST',
          { move: 'e7e5' },
          f.member,
        )
      ).status,
    ).toBe(403)
    const awayVote = await api(
      `/api/clubs/${f.otherSlug}/vote/${gameId}/vote`,
      'POST',
      { move: 'e7e5' },
      f.otherMember,
    )
    expect(awayVote.status).toBe(200)
    expect(awayVote.body.votesTotal).toBe(1)

    const inbox = await notificationTypes(f.otherOwner)
    expect(
      inbox.body.notifications.some(
        (entry: any) => entry.type === 'club-vote' && entry.panel === 'clubs',
      ),
    ).toBe(true)
  })

  test('the deadline closes the vote and late ballots are rejected', async () => {
    const f = await voteFixture()
    const gameId = f.started.body.id
    await api(
      `/api/clubs/${f.slug}/vote/${gameId}/vote`,
      'POST',
      { move: 'e2e4' },
      f.member,
    )
    db.db
      .query('UPDATE club_vote_games SET deadline = ? WHERE id = ?')
      .run(Date.now() - 1000, gameId)

    const settled = await api(
      `/api/clubs/${f.slug}/vote/${gameId}`,
      'GET',
      undefined,
      f.member,
    )
    expect(settled.status).toBe(200)
    expect(settled.body.moves).toEqual(['e4'])
    expect(settled.body.moveNumber).toBe(2)
    expect(settled.body.turn).toBe('b')

    // The auto-close is one-way: closing again has no votes to apply.
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote/${gameId}/close`,
          'POST',
          {},
          f.owner,
        )
      ).status,
    ).toBe(409)
    const final = await api(
      `/api/clubs/${f.slug}/vote/${gameId}`,
      'GET',
      undefined,
      f.owner,
    )
    expect(final.body.moves).toHaveLength(1)
  })

  test('only club admins can start a vote chess game', async () => {
    const f = await leagueFixture()
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote`,
          'POST',
          { opponentSlug: f.otherSlug, windowMinutes: 10 },
          f.member,
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote`,
          'POST',
          { opponentSlug: f.slug, windowMinutes: 10 },
          f.owner,
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote`,
          'POST',
          { opponentSlug: f.otherSlug, windowMinutes: 0 },
          f.owner,
        )
      ).status,
    ).toBe(400)
    const started = await api(
      `/api/clubs/${f.slug}/vote`,
      'POST',
      { opponentSlug: f.otherSlug, windowMinutes: 10 },
      f.owner,
    )
    expect(started.status).toBe(201)
    const list = await api(
      `/api/clubs/${f.otherSlug}/vote`,
      'GET',
      undefined,
      f.otherMember,
    )
    expect(list.body.games).toHaveLength(1)
    expect(list.body.games[0].host.slug).toBe(f.slug)
    expect(
      (
        await api(
          `/api/clubs/${f.slug}/vote/missing`,
          'GET',
          undefined,
          f.owner,
        )
      ).status,
    ).toBe(404)
  })
})
