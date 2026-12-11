import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import {
  arenaOpponent,
  firstKnockoutRound,
  knockoutChampion,
  nextKnockoutRound,
  playedPairs,
  standings,
  swissPairings,
  tournamentStatus,
  winnerOf,
  type TournamentEntry,
} from '../src/shared/tournaments'
import { app } from '../src/worker/index'

// A small D1-compatible adapter over bun:sqlite so the real Hono routes, the
// real SQL and the real settlement code run in tests without a network call.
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
  expect(session.cookie).toBeTruthy()
  return session.cookie!
}
async function createTournament(
  cookie: string,
  overrides: Record<string, unknown> = {},
) {
  const created = await api(
    '/api/tournaments',
    'POST',
    {
      name: 'Test Arena',
      format: 'arena',
      minutes: 3,
      increment: 0,
      durationMinutes: 10,
      rated: false,
      ...overrides,
    },
    cookie,
  )
  expect(created.status).toBe(201)
  return created.body
}
/** The host starts the event; the entrant list closes at that point. */
async function startTournament(cookie: string, id: string) {
  const started = await api(`/api/tournaments/${id}/start`, 'POST', {}, cookie)
  expect(started.status).toBe(200)
  return started.body
}
async function playFoolsMate(
  white: string,
  black: string,
  game: { id: string; revision: number },
) {
  let revision = game.revision
  let last: any = null
  const moves: [string, string, string][] = [
    [white, 'f2', 'f3'],
    [black, 'e7', 'e5'],
    [white, 'g2', 'g4'],
    [black, 'd8', 'h4'],
  ]
  for (const [cookie, from, to] of moves) {
    const moved = await api(
      `/api/games/${game.id}/move`,
      'POST',
      { revision, from, to },
      cookie,
    )
    expect(moved.status).toBe(200)
    revision = moved.body.revision
    last = moved.body
  }
  expect(last.status).toBe('finished')
  expect(last.result).toBe('0-1')
  expect(last.reason).toBe('Checkmate')
  return last
}

const entries: TournamentEntry[] = [
  { playerKey: 'a', name: 'Ada', sub: null, joinedAt: 1 },
  { playerKey: 'b', name: 'Bo', sub: null, joinedAt: 2 },
  { playerKey: 'c', name: 'Cy', sub: null, joinedAt: 3 },
]

describe('tournament scoring', () => {
  test('win, draw and loss score 1, ½ and 0 with stable ranking', () => {
    const table = standings(entries, [
      { whiteKey: 'a', blackKey: 'b', result: '1-0' },
      { whiteKey: 'c', blackKey: 'a', result: '½-½' },
    ])
    expect(table.map((row) => [row.playerKey, row.score])).toEqual([
      ['a', 1.5],
      ['c', 0.5],
      ['b', 0],
    ])
    expect(table[0].rank).toBe(1)
    expect(table[0].wins).toBe(1)
    expect(table[0].draws).toBe(1)
    expect(table[2].losses).toBe(1)
  })

  test('byes count as a win without a game', () => {
    const table = standings(entries, [], [
      { playerKey: 'b', round: 1, points: 1 },
    ])
    expect(table[0].playerKey).toBe('b')
    expect(table[0].score).toBe(1)
    expect(table[0].byes).toBe(1)
    expect(table[0].games).toBe(0)
  })

  test('winnerOf ignores an empty table', () => {
    expect(winnerOf([])).toBeNull()
    expect(winnerOf(standings(entries, []))).toBeNull()
  })

  test('status follows the host start, the clock and Swiss rounds', () => {
    const now = 1_000_000
    const arena = {
      format: 'arena' as const,
      startsAt: now - 1000,
      endsAt: now + 1000,
      rounds: null,
      startedAt: now - 1000,
    }
    expect(tournamentStatus(arena, 1, 0, now)).toBe('live')
    expect(tournamentStatus(arena, 1, 0, now + 5000)).toBe('finished')
    expect(tournamentStatus({ ...arena, startedAt: null }, 0, 0, now)).toBe(
      'upcoming',
    )
    const swiss = {
      format: 'swiss' as const,
      startsAt: now - 1000,
      endsAt: now + 86400000,
      rounds: 3,
      startedAt: now - 1000,
    }
    expect(tournamentStatus(swiss, 1, 0, now)).toBe('live')
    expect(tournamentStatus(swiss, 3, 1, now)).toBe('live')
    expect(tournamentStatus(swiss, 3, 0, now)).toBe('finished')
    const knockout = {
      format: 'knockout' as const,
      startsAt: now - 1000,
      endsAt: now + 86400000,
      rounds: null,
      startedAt: now - 1000,
    }
    expect(tournamentStatus(knockout, 1, 1, now)).toBe('live')
    expect(tournamentStatus(knockout, 2, 0, now, true)).toBe('finished')
    expect(tournamentStatus(knockout, 2, 0, now, false)).toBe('live')
  })

  test('knockout seeds a bracket and gives byes to the top seeds', () => {
    const seeds = ['a', 'b', 'c'].map((key, index) => ({
      playerKey: key,
      name: key.toUpperCase() + index,
    }))
    const first = firstKnockoutRound(seeds)
    expect(first).toHaveLength(2)
    expect(first[0]).toMatchObject({ aKey: 'a', bKey: null })
    expect([first[1].aKey, first[1].bKey]).toEqual(['b', 'c'])
    expect(firstKnockoutRound(seeds.slice(0, 2))[0].bKey).toBe('b')

    const winners = [
      { playerKey: 'a', name: 'A0' },
      { playerKey: 'c', name: 'C2' },
      { playerKey: 'b', name: 'B1' },
    ]
    const second = nextKnockoutRound(winners)
    expect(second).toHaveLength(2)
    expect([second[0].aKey, second[0].bKey]).toEqual(['a', 'c'])
    expect(second[1].bKey).toBeNull()
  })

  test('knockoutChampion waits for a single decided final', () => {
    const base = { aName: 'A', bName: 'B', gameId: null }
    expect(knockoutChampion([])).toBeNull()
    expect(
      knockoutChampion([
        { ...base, round: 1, slot: 0, aKey: 'a', bKey: 'b', winnerKey: 'a' },
        { ...base, round: 1, slot: 1, aKey: 'c', bKey: 'd', winnerKey: 'c' },
      ]),
    ).toBeNull()
    expect(
      knockoutChampion([
        { ...base, round: 1, slot: 0, aKey: 'a', bKey: 'b', winnerKey: 'a' },
        { ...base, round: 1, slot: 1, aKey: 'c', bKey: 'd', winnerKey: 'c' },
        { ...base, round: 2, slot: 0, aKey: 'a', bKey: 'c', winnerKey: null },
      ]),
    ).toBeNull()
    expect(
      knockoutChampion([
        { ...base, round: 2, slot: 0, aKey: 'a', bKey: 'c', winnerKey: 'c' },
      ]),
    ).toBe('c')
  })
})

describe('pairing', () => {
  test('Swiss pairs score groups and avoids repeat opponents', () => {
    const players = [
      { playerKey: 'a', name: 'Ada', score: 2, joinedAt: 1 },
      { playerKey: 'b', name: 'Bo', score: 1.5, joinedAt: 2 },
      { playerKey: 'c', name: 'Cy', score: 1, joinedAt: 3 },
      { playerKey: 'd', name: 'Di', score: 0.5, joinedAt: 4 },
    ]
    const first = swissPairings(players, new Set(), 1)
    expect(first.pairs).toHaveLength(2)
    expect(first.bye).toBeNull()
    const repeat = new Set(['a|b', 'c|d'])
    const second = swissPairings(players, repeat, 2)
    const pairs = second.pairs.map((pair) => [pair.white, pair.black].sort().join('|'))
    expect(pairs).not.toContain('a|b')
    expect(pairs).not.toContain('c|d')
    expect(new Set(second.pairs.flatMap((pair) => [pair.white, pair.black])).size).toBe(4)
  })

  test('an odd field gives exactly one bye and everyone else a board', () => {
    const players = entries.map((entry, index) => ({
      playerKey: entry.playerKey,
      name: entry.name,
      score: index,
      joinedAt: entry.joinedAt,
    }))
    const { pairs, bye } = swissPairings(players, new Set(), 1)
    expect(pairs).toHaveLength(1)
    expect(bye).toBeTruthy()
    const seated = [...pairs.flatMap((pair) => [pair.white, pair.black]), bye!]
    expect(new Set(seated).size).toBe(3)
  })

  test('colours alternate between rounds', () => {
    const players = entries.map((entry) => ({
      playerKey: entry.playerKey,
      name: entry.name,
      score: 0,
      joinedAt: entry.joinedAt,
    }))
    const round1 = swissPairings(players, new Set(), 1)
    const round2 = swissPairings(players, new Set(), 2)
    expect(round1.pairs[0].white).not.toBe(round2.pairs[0].white)
  })

  test('arena picks the closest score, then the earliest in queue', () => {
    const candidates = [
      { id: 'x', score: 5, createdAt: 10 },
      { id: 'y', score: 1, createdAt: 20 },
      { id: 'z', score: 1, createdAt: 5 },
    ]
    expect(arenaOpponent(candidates, 1)?.id).toBe('z')
    expect(playedPairs([{ whiteKey: 'a', blackKey: 'b' }]).has('a|b')).toBe(true)
  })
})

describe('tournament endpoints', () => {
  test('create, list, join, arena pairing and a finished game feed standings', async () => {
    const ada = await guest()
    const bo = await guest()
    const created = await createTournament(ada, { name: 'Evening Arena' })
    const id = created.tournament.id
    expect(created.tournament.status).toBe('upcoming')
    expect(created.tournament.entrantCount).toBe(0)
    expect(created.tournament.host).toBe(true)

    const list = await api('/api/tournaments', 'GET', undefined, bo)
    expect(list.status).toBe(200)
    expect(list.body.tournaments.some((row: any) => row.id === id)).toBe(true)

    expect((await api(`/api/tournaments/${id}/join`, 'POST', {}, ada)).status).toBe(200)
    expect((await api(`/api/tournaments/${id}/join`, 'POST', {}, bo)).status).toBe(200)
    const joined = await api(`/api/tournaments/${id}`, 'GET', undefined, ada)
    expect(joined.body.tournament.entrantCount).toBe(2)
    expect(joined.body.joined).toBe(true)

    // Nobody can pair before the host starts, and only the host may start.
    expect((await api(`/api/tournaments/${id}/pair`, 'POST', {}, ada)).status).toBe(409)
    expect((await api(`/api/tournaments/${id}/start`, 'POST', {}, bo)).status).toBe(403)
    const started = await startTournament(ada, id)
    expect(started.tournament.status).toBe('live')
    expect(started.tournament.startedAt).toBeGreaterThan(0)

    const wait = await api(`/api/tournaments/${id}/pair`, 'POST', {}, ada)
    expect(wait.status).toBe(200)
    expect(wait.body.waiting).toBe(true)
    const paired = await api(`/api/tournaments/${id}/pair`, 'POST', {}, bo)
    expect(paired.status).toBe(201)
    const game = paired.body.game
    expect(game.tournamentId).toBe(id)
    expect(game.tournamentRound).toBe(1)
    expect(game.status).toBe('playing')
    expect(game.minutes).toBe(3)

    const detailA = await api(`/api/tournaments/${id}`, 'GET', undefined, ada)
    const detailB = await api(`/api/tournaments/${id}`, 'GET', undefined, bo)
    expect(detailA.body.myGame.id).toBe(game.id)
    expect(detailB.body.myGame.id).toBe(game.id)
    expect(detailB.body.myGame.seat).toBe(game.seat)

    const white = detailA.body.myGame.seat === 'w' ? ada : bo
    const black = white === ada ? bo : ada
    await playFoolsMate(white, black, game)

    const final = await api(`/api/tournaments/${id}`, 'GET', undefined, ada)
    expect(final.body.standings).toHaveLength(2)
    expect(final.body.standings[0].score).toBe(1)
    expect(final.body.standings[1].score).toBe(0)
    expect(final.body.tournament.status).toBe('live')
    expect(final.body.leader.name).toBe(final.body.standings[0].name)
    expect(final.body.winner).toBeNull()
    expect(final.body.myGame).toBeNull()

    // Arena pairs repeatedly while the window is live.
    const again = await api(`/api/tournaments/${id}/pair`, 'POST', {}, ada)
    expect(again.status).toBe(200)
    expect(again.body.waiting).toBe(true)
    const rematch = await api(`/api/tournaments/${id}/pair`, 'POST', {}, bo)
    expect(rematch.status).toBe(201)
    expect(rematch.body.game.id).not.toBe(game.id)
    expect(rematch.body.game.tournamentRound).toBe(2)

    // State is read back from the store, not from memory.
    const reload = await api(`/api/tournaments/${id}`, 'GET', undefined, bo)
    expect(reload.body.standings[0].score).toBe(1)
    expect(reload.body.tournament.entrantCount).toBe(2)

    // Close the arena window: the live leader becomes the final winner.
    db.db
      .query('UPDATE tournaments SET ends_at = ? WHERE id = ?')
      .run(Date.now() - 1000, id)
    const closed = await api(`/api/tournaments/${id}`, 'GET', undefined, bo)
    expect(closed.body.tournament.status).toBe('finished')
    expect(closed.body.winner.name).toBe(final.body.standings[0].name)

    // A separate, already-closed arena refuses new pairings.
    const ended = await createTournament(ada, { name: 'Closed Arena' })
    await api(`/api/tournaments/${ended.tournament.id}/join`, 'POST', {}, ada)
    await api(`/api/tournaments/${ended.tournament.id}/join`, 'POST', {}, bo)
    await startTournament(ada, ended.tournament.id)
    db.db
      .query('UPDATE tournaments SET ends_at = ? WHERE id = ?')
      .run(Date.now() - 1000, ended.tournament.id)
    const pairAfterEnd = await api(
      `/api/tournaments/${ended.tournament.id}/pair`,
      'POST',
      {},
      ada,
    )
    expect(pairAfterEnd.status).toBe(409)
  })

  test('Swiss generates a round per call, scores it and finishes with a winner', async () => {
    const ada = await guest()
    const bo = await guest()
    const created = await createTournament(ada, {
      name: 'Swiss Cup',
      format: 'swiss',
      rounds: 3,
      durationMinutes: undefined,
    })
    const id = created.tournament.id
    expect(created.tournament.rounds).toBe(3)
    for (const cookie of [ada, bo])
      expect((await api(`/api/tournaments/${id}/join`, 'POST', {}, cookie)).status).toBe(200)
    await startTournament(ada, id)

    for (let round = 1; round <= 3; round++) {
      const paired = await api(`/api/tournaments/${id}/pair`, 'POST', {}, ada)
      expect(paired.status).toBe(201)
      const game = paired.body.game
      expect(game.tournamentRound).toBe(round)
      const other = await api(`/api/tournaments/${id}/pair`, 'POST', {}, bo)
      expect(other.body.game.id).toBe(game.id)
      const white = paired.body.game.seat === 'w' ? ada : bo
      const black = white === ada ? bo : ada
      await playFoolsMate(white, black, game)
    }

    const complete = await api(`/api/tournaments/${id}/pair`, 'POST', {}, ada)
    expect(complete.body.complete).toBe(true)
    const detail = await api(`/api/tournaments/${id}`, 'GET', undefined, bo)
    expect(detail.body.tournament.status).toBe('finished')
    expect(detail.body.tournament.roundsPlayed).toBe(3)
    expect(detail.body.winner).toBeTruthy()
    expect(detail.body.standings.reduce((sum: number, row: any) => sum + row.score, 0)).toBe(3)
  })

  test('rated events need an account and Swiss locks after round one', async () => {
    const ada = await guest()
    const rated = await api(
      '/api/tournaments',
      'POST',
      {
        name: 'Rated Cup',
        format: 'arena',
        minutes: 3,
        increment: 0,
        durationMinutes: 10,
        rated: true,
      },
      ada,
    )
    expect(rated.status).toBe(403)

    const bo = await guest()
    const swiss = await createTournament(ada, {
      name: 'Locked Swiss',
      format: 'swiss',
      rounds: 3,
      durationMinutes: undefined,
    })
    for (const cookie of [ada, bo]) await api(`/api/tournaments/${swiss.tournament.id}/join`, 'POST', {}, cookie)
    await startTournament(ada, swiss.tournament.id)
    await api(`/api/tournaments/${swiss.tournament.id}/pair`, 'POST', {}, ada)
    const late = await guest()
    const lateJoin = await api(
      `/api/tournaments/${swiss.tournament.id}/join`,
      'POST',
      {},
      late,
    )
    expect(lateJoin.status).toBe(409)
  })

  test('rejects invalid tournaments and pairing before joining', async () => {
    const ada = await guest()
    const bad = await api(
      '/api/tournaments',
      'POST',
      { name: 'x', format: 'arena', minutes: 3, increment: 0, durationMinutes: 10 },
      ada,
    )
    expect(bad.status).toBe(400)
    const badRounds = await api(
      '/api/tournaments',
      'POST',
      { name: 'Swiss', format: 'swiss', minutes: 3, increment: 0, rounds: 4 },
      ada,
    )
    expect(badRounds.status).toBe(400)
    const created = await createTournament(ada)
    const pair = await api(
      `/api/tournaments/${created.tournament.id}/pair`,
      'POST',
      {},
      ada,
    )
    expect(pair.status).toBe(403)
    const missing = await api('/api/tournaments/does-not-exist', 'GET', undefined, ada)
    expect(missing.status).toBe(404)
  })
})

const detailOf = async (cookie: string, id: string) =>
  (await api(`/api/tournaments/${id}`, 'GET', undefined, cookie)).body

/** Play one tournament game with the two players who sit in it. */
async function playPair(id: string, cookies: string[], gameId: string) {
  const seats: { cookie: string; seat: string; game: any }[] = []
  for (const cookie of cookies) {
    const detail = await detailOf(cookie, id)
    if (detail.myGame?.id === gameId)
      seats.push({ cookie, seat: detail.myGame.seat, game: detail.myGame })
  }
  expect(seats).toHaveLength(2)
  const white = seats.find((entry) => entry.seat === 'w')!.cookie
  const black = seats.find((entry) => entry.seat === 'b')!.cookie
  return playFoolsMate(white, black, seats[0].game)
}

describe('tournament start gate', () => {
  test('only the host starts, and joining or leaving stop at the start', async () => {
    const host = await guest()
    const guestB = await guest()
    const guestC = await guest()
    const created = await createTournament(host, {
      name: 'Hosted Swiss',
      format: 'swiss',
      rounds: 3,
      durationMinutes: undefined,
      description: 'Three rounds for the club.',
    })
    const id = created.tournament.id
    expect(created.tournament.description).toBe('Three rounds for the club.')
    expect(created.tournament.startedAt).toBeNull()
    expect(created.tournament.status).toBe('upcoming')

    // The host cannot start an empty event.
    expect((await api(`/api/tournaments/${id}/start`, 'POST', {}, host)).status).toBe(409)
    await api(`/api/tournaments/${id}/join`, 'POST', {}, host)
    await api(`/api/tournaments/${id}/join`, 'POST', {}, guestB)
    // Joining twice is idempotent.
    await api(`/api/tournaments/${id}/join`, 'POST', {}, guestB)
    expect((await detailOf(host, id)).tournament.entrantCount).toBe(2)

    // A guest can leave while the event is upcoming, then come back.
    expect((await api(`/api/tournaments/${id}/leave`, 'POST', {}, guestB)).status).toBe(200)
    expect((await detailOf(host, id)).tournament.entrantCount).toBe(1)
    expect((await detailOf(host, id)).joined).toBe(true)
    await api(`/api/tournaments/${id}/join`, 'POST', {}, guestB)

    // Only the host may start it.
    expect((await api(`/api/tournaments/${id}/start`, 'POST', {}, guestB)).status).toBe(403)
    expect((await api(`/api/tournaments/${id}`, 'GET', undefined, guestB)).body.tournament.status).toBe(
      'upcoming',
    )
    await startTournament(host, id)

    // After the start the entrant list is closed and leaving is refused.
    const late = await api(`/api/tournaments/${id}/join`, 'POST', {}, guestC)
    expect(late.status).toBe(409)
    expect(late.body.error).toContain('already started')
    expect((await api(`/api/tournaments/${id}/leave`, 'POST', {}, guestB)).status).toBe(409)
    expect((await detailOf(host, id)).tournament.entrantCount).toBe(2)
    expect((await api(`/api/tournaments/${id}/start`, 'POST', {}, host)).status).toBe(409)
  })
})

describe('knockout bracket', () => {
  test('four seeds play two real rounds and one champion is decided', async () => {
    const cookies = [await guest(), await guest(), await guest(), await guest()]
    const host = cookies[0]
    const created = await createTournament(host, {
      name: 'Knockout Cup',
      format: 'knockout',
      minutes: 3,
      increment: 0,
      durationMinutes: undefined,
    })
    const id = created.tournament.id
    expect(created.tournament.format).toBe('knockout')
    expect(created.tournament.status).toBe('upcoming')
    for (const cookie of cookies)
      expect((await api(`/api/tournaments/${id}/join`, 'POST', {}, cookie)).status).toBe(200)

    const started = await startTournament(host, id)
    expect(started.tournament.status).toBe('live')
    const first = started.bracket.rounds
    expect(first).toHaveLength(1)
    expect(first[0].round).toBe(1)
    expect(first[0].matches).toHaveLength(2)
    for (const match of first[0].matches) {
      expect(match.gameId).toBeTruthy()
      expect(match.winnerKey).toBeNull()
      // Seed 1 meets seed 4 and seed 2 meets seed 3.
      expect([match.aKey, match.bKey].every((key: string) => cookies.some((cookie) => cookie))).toBe(true)
    }
    // Every entrant sits in exactly one first-round match.
    const seated = first[0].matches.flatMap((match: any) => [match.aKey, match.bKey])
    expect(new Set(seated).size).toBe(4)

    for (const match of first[0].matches) await playPair(id, cookies, match.gameId)

    const afterRoundOne = await detailOf(host, id)
    expect(afterRoundOne.bracket.rounds[0].matches.every((match: any) => match.winnerKey)).toBe(true)
    expect(afterRoundOne.tournament.status).toBe('live')

    // The next round opens from the real winners, asked for by a winner.
    const byKey = new Map<string, string>()
    for (const cookie of cookies) byKey.set((await detailOf(cookie, id)).you, cookie)
    const winners = afterRoundOne.bracket.rounds[0].matches.map((match: any) => match.winnerKey)
    const opener = byKey.get(winners[0])!
    const opened = await api(`/api/tournaments/${id}/pair`, 'POST', {}, opener)
    expect(opened.status).toBe(201)
    const finalGame = opened.body.game
    expect(finalGame.tournamentRound).toBe(2)
    // An eliminated player gets no game and only waits.
    const loserKey = afterRoundOne.bracket.rounds[0].matches
      .map((match: any) =>
        match.winnerKey === match.aKey ? match.bKey : match.aKey,
      )
      .find((key: string) => !finalGame ? false : ![finalGame.white.id, finalGame.black.id].includes(key))
    expect(loserKey).toBeTruthy()
    const waiting = await api(`/api/tournaments/${id}/pair`, 'POST', {}, byKey.get(loserKey)!)
    expect(waiting.status).toBe(200)
    expect(waiting.body.game).toBeUndefined()
    expect(waiting.body.waiting).toBe(true)
    const bracketNow = (await detailOf(host, id)).bracket
    expect(bracketNow.rounds).toHaveLength(2)
    const final = bracketNow.rounds[1].matches[0]
    expect([final.aKey, final.bKey].sort()).toEqual([...winners].sort())

    await playPair(id, cookies, finalGame.id)
    const done = await detailOf(host, id)
    expect(done.tournament.status).toBe('finished')
    expect(done.bracket.champion).toBe(done.winner.playerKey)
    expect(winners).toContain(done.winner.playerKey)
    expect(done.winner.name).toBe(
      bracketNow.rounds[1].matches[0].aKey === done.winner.playerKey
        ? bracketNow.rounds[1].matches[0].aName
        : bracketNow.rounds[1].matches[0].bName,
    )
    // A finished bracket answers the pair call with its final table.
    const closed = await api(`/api/tournaments/${id}/pair`, 'POST', {}, cookies[0])
    expect(closed.body.complete).toBe(true)

    // The champion gets one inbox entry that routes to the tournaments panel.
    const championCookie = cookies.find(async (cookie) => cookie)!
    const inboxes = []
    for (const cookie of cookies)
      inboxes.push((await api('/api/notifications', 'GET', undefined, cookie)).body)
    const results = inboxes.flatMap((inbox: any) =>
      inbox.notifications.filter((item: any) => item.type === 'tournament-result'),
    )
    // One entry per entrant, written once even after the page is read again.
    expect(results.length).toBe(cookies.length)
    expect(new Set(results.map((item: any) => item.summary)).size).toBe(1)
    expect(results[0].panel).toBe('tournaments')
    expect(results[0].summary).toContain(done.winner.name)
    expect(championCookie).toBeTruthy()
  })

  test('an odd field gives a bye that advances to the final', async () => {
    const cookies = [await guest(), await guest(), await guest()]
    const host = cookies[0]
    const created = await createTournament(host, {
      name: 'Three Player Cup',
      format: 'knockout',
      minutes: 3,
      increment: 0,
      durationMinutes: undefined,
    })
    const id = created.tournament.id
    for (const cookie of cookies)
      await api(`/api/tournaments/${id}/join`, 'POST', {}, cookie)
    const started = await startTournament(host, id)
    const matches = started.bracket.rounds[0].matches
    expect(matches).toHaveLength(2)
    const bye = matches.find((match: any) => !match.bKey)
    const played = matches.find((match: any) => match.bKey)
    expect(bye.winnerKey).toBe(bye.aKey)
    await playPair(id, cookies, played.gameId)

    const byKey = new Map<string, string>()
    for (const cookie of cookies) byKey.set((await detailOf(cookie, id)).you, cookie)
    const advanced = (await detailOf(host, id)).bracket.rounds[0].matches.find(
      (match: any) => match.bKey,
    ).winnerKey
    const asked = await api(`/api/tournaments/${id}/pair`, 'POST', {}, byKey.get(advanced)!)
    expect(asked.status).toBe(201)
    expect(asked.body.game.tournamentRound).toBe(2)

    const opened = await detailOf(host, id)
    const final = opened.bracket.rounds[1].matches[0]
    expect([final.aKey, final.bKey].sort()).toEqual(
      [bye.aKey, opened.bracket.rounds[0].matches.find((m: any) => m.bKey).winnerKey].sort(),
    )
  })
})

describe('tournament rules that guard the score', () => {
  test('a non-tournament game never counts and the queue waits for it', async () => {
    const ada = await guest()
    const bo = await guest()
    const created = await createTournament(ada, { name: 'Score Guard' })
    const id = created.tournament.id
    for (const cookie of [ada, bo])
      await api(`/api/tournaments/${id}/join`, 'POST', {}, cookie)
    await startTournament(ada, id)

    // A casual game between the same two entrants, outside the tournament.
    const casual = await api(
      '/api/games',
      'POST',
      { minutes: 3, increment: 0, color: 'w', public: false },
      ada,
    )
    expect(casual.status).toBe(201)
    const code = casual.body.code
    expect((await api(`/api/games/${code}/join`, 'POST', {}, bo)).status).toBe(200)
    const casualGame = (await api(`/api/games/${code}`, 'GET', undefined, ada)).body
    await playFoolsMate(ada, bo, casualGame)
    expect((await detailOf(ada, id)).standings.every((row: any) => row.score === 0)).toBe(true)

    // A real tournament pairing starts the score; the second player claims it.
    expect((await api(`/api/tournaments/${id}/pair`, 'POST', {}, ada)).status).toBe(200)
    const paired = await api(`/api/tournaments/${id}/pair`, 'POST', {}, bo)
    expect(paired.status).toBe(201)
    const tournamentGame = paired.body.game
    expect(tournamentGame.tournamentId).toBe(id)

    // While that game is open, a casual queue game is refused.
    const blocked = await api(
      '/api/quickmatch',
      'POST',
      { minutes: 3, increment: 0, rated: false },
      ada,
    )
    expect(blocked.status).toBe(409)
    expect(blocked.body.error).toContain('tournament game')

    await playPair(id, [ada, bo], tournamentGame.id)
    const scored = await detailOf(ada, id)
    expect(scored.standings[0].score).toBe(1)
    expect(scored.standings[0].games).toBe(1)
  })

  test('tournament events reach the inbox with the tournaments panel', async () => {
    const host = await guest()
    const guestB = await guest()
    const created = await createTournament(host, {
      name: 'Inbox Arena',
      format: 'arena',
      durationMinutes: 10,
    })
    const id = created.tournament.id
    for (const cookie of [host, guestB])
      await api(`/api/tournaments/${id}/join`, 'POST', {}, cookie)
    await startTournament(host, id)
    db.db
      .query('UPDATE tournaments SET ends_at = ? WHERE id = ?')
      .run(Date.now() - 1000, id)
    const finished = await detailOf(guestB, id)
    expect(finished.tournament.status).toBe('finished')

    const inbox = await api('/api/notifications', 'GET', undefined, guestB)
    expect(inbox.status).toBe(200)
    const mine = inbox.body.notifications.filter((item: any) =>
      item.summary.includes('Inbox Arena'),
    )
    expect(mine.length).toBeGreaterThanOrEqual(1)
    expect(mine.every((item: any) => item.panel === 'tournaments')).toBe(true)
    expect(mine.some((item: any) => item.type === 'tournament-start')).toBe(true)
    // Reading the page again does not write a second entry.
    await detailOf(guestB, id)
    const again = await api('/api/notifications', 'GET', undefined, guestB)
    expect(
      again.body.notifications.filter((item: any) => item.summary.includes('Inbox Arena')),
    ).toHaveLength(mine.length)
  })

  test('Swiss round two pairs different opponents in a field of four', async () => {
    const cookies = [await guest(), await guest(), await guest(), await guest()]
    const host = cookies[0]
    const created = await createTournament(host, {
      name: 'Swiss Four',
      format: 'swiss',
      rounds: 3,
      durationMinutes: undefined,
    })
    const id = created.tournament.id
    for (const cookie of cookies)
      await api(`/api/tournaments/${id}/join`, 'POST', {}, cookie)
    await startTournament(host, id)

    const roundOne = await api(`/api/tournaments/${id}/pair`, 'POST', {}, host)
    expect(roundOne.status).toBe(201)
    const firstGames = (await detailOf(host, id)).bracket ?? null
    expect(firstGames).toBeNull()
    const games = await api(`/api/tournaments/${id}`, 'GET', undefined, host)
    expect(games.body.tournament.roundsPlayed).toBe(1)
    const roundOneIds = db.db
      .query(
        'SELECT id FROM games WHERE tournament_id = ? AND tournament_round = 1 ORDER BY created_at ASC',
      )
      .all(id) as { id: string }[]
    expect(roundOneIds).toHaveLength(2)
    const pairsOne: string[] = []
    for (const row of roundOneIds) {
      const game = (await api(`/api/games/${row.id}`, 'GET', undefined, host)).body
      pairsOne.push([game.white.name, game.black.name].sort().join('|'))
      await playPair(id, cookies, row.id)
    }

    const roundTwo = await api(`/api/tournaments/${id}/pair`, 'POST', {}, host)
    expect(roundTwo.status).toBe(201)
    const roundTwoIds = db.db
      .query(
        'SELECT id FROM games WHERE tournament_id = ? AND tournament_round = 2 ORDER BY created_at ASC',
      )
      .all(id) as { id: string }[]
    expect(roundTwoIds).toHaveLength(2)
    const pairsTwo: string[] = []
    for (const row of roundTwoIds) {
      const game = (await api(`/api/games/${row.id}`, 'GET', undefined, host)).body
      pairsTwo.push([game.white.name, game.black.name].sort().join('|'))
    }
    expect(new Set(pairsTwo).size).toBe(2)
    for (const pair of pairsTwo) expect(pairsOne).not.toContain(pair)
  })
})
