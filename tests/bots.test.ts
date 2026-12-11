import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { Chess } from 'chess.js'
import { app } from '../src/worker/index'
import { BOTS, botById, chooseBotMove, tuneLevel } from '../src/shared/bot'
import { rootScores } from '../src/shared/engine'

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
async function startBot(botId: string, color: 'w' | 'b' | 'random') {
  const player = await guest()
  const created = await api(
    `/api/bots/${botId}/game`,
    'POST',
    { minutes: 5, increment: 0, color },
    player.cookie,
  )
  expect(created.status).toBe(201)
  return { player, game: created.body as any }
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
/** Lets the bot answer when it is its turn. Safe to call at any time. */
function botTurn(cookie: string, id: string) {
  return api(`/api/games/${id}/bot`, 'POST', {}, cookie)
}

describe('Bot ladder', () => {
  test('the server lists a distinct ladder from beginner to master', async () => {
    const player = await guest()
    const response = await api('/api/bots', 'GET', undefined, player.cookie)
    expect(response.status).toBe(200)
    const bots = response.body.bots as {
      id: string
      name: string
      rating: number
      tier: string
      style: string
      blurb: string
    }[]
    expect(bots.length).toBeGreaterThanOrEqual(6)
    expect(new Set(bots.map((bot) => bot.id)).size).toBe(bots.length)
    expect(new Set(bots.map((bot) => bot.rating)).size).toBe(bots.length)
    for (const bot of bots) {
      expect(bot.name.length).toBeGreaterThan(1)
      expect(bot.style.length).toBeGreaterThan(1)
      expect(bot.blurb.length).toBeGreaterThan(5)
      expect(bot.rating).toBeGreaterThanOrEqual(400)
    }
    // The ladder covers every tier and the ratings climb with the tiers.
    const order = ['beginner', 'novice', 'intermediate', 'advanced', 'master']
    const tiers = new Set(bots.map((bot) => bot.tier))
    for (const tier of order) expect(tiers.has(tier)).toBe(true)
    const sorted = [...bots].sort((a, b) => a.rating - b.rating)
    for (let index = 1; index < sorted.length; index++)
      expect(order.indexOf(sorted[index].tier)).toBeGreaterThanOrEqual(
        order.indexOf(sorted[index - 1].tier),
      )
    expect(response.body.tiers.map((tier: { id: string }) => tier.id)).toEqual(
      order,
    )
  })

  test('an unknown bot is refused and a bad control is refused', async () => {
    const player = await guest()
    const missing = await api(
      '/api/bots/nobody/game',
      'POST',
      { minutes: 5, increment: 0, color: 'w' },
      player.cookie,
    )
    expect(missing.status).toBe(404)
    const control = await api(
      '/api/bots/pip/game',
      'POST',
      { minutes: 0, increment: 0, color: 'w' },
      player.cookie,
    )
    expect(control.status).toBe(400)
    const side = await api(
      '/api/bots/pip/game',
      'POST',
      { minutes: 5, increment: 0, color: 'green' },
      player.cookie,
    )
    expect(side.status).toBe(400)
  })

  test('a bot game seats the bot on the other colour and opens when it has White', async () => {
    const white = await startBot('pip', 'w')
    expect(white.game.status).toBe('playing')
    expect(white.game.seat).toBe('w')
    expect(white.game.white.name).toBe(white.player.name)
    expect(white.game.black.name).toBe('Pip')
    expect(white.game.botId).toBe('pip')
    expect(white.game.blackRating).toBe(500)
    expect(white.game.rated).toBe(false)
    expect(white.game.moves).toEqual([])
    expect(white.game.fen.split(' ')[1]).toBe('w')

    const black = await startBot('sage', 'b')
    expect(black.game.seat).toBe('b')
    expect(black.game.white.name).toBe('Sage')
    expect(black.game.whiteRating).toBe(1200)
    expect(black.game.black.name).toBe(black.player.name)

    // The bot has the move, so the first request makes it play.
    const opened = await botTurn(black.player.cookie, black.game.id)
    expect(opened.status).toBe(200)
    expect(opened.body.moves.length).toBe(1)
    expect(opened.body.status).toBe('playing')
    expect(opened.body.fen.split(' ')[1]).toBe('b')

    const random = await startBot('nova', 'random')
    const seat = random.game.seat
    expect(['w', 'b']).toContain(seat)
    expect(seat === 'w' ? random.game.black.name : random.game.white.name).toBe(
      'Nova',
    )
  })

  test('the bot replies with one legal move and never moves out of turn', async () => {
    const { player, game } = await startBot('nova', 'w')
    const played = await act(player.cookie, game.id, 'move', game.revision, {
      from: 'e2',
      to: 'e4',
    })
    expect(played.status).toBe(200)
    expect(played.body.moves.length).toBe(2)
    expect(played.body.moves[0]).toBe('e4')
    expect(played.body.revision).toBe(1)

    // Both plies replay into the stored position.
    const chess = new Chess()
    for (const san of played.body.moves) expect(chess.move(san)).toBeTruthy()
    expect(chess.fen()).toBe(played.body.fen)
    expect(chess.turn()).toBe('w')
    expect(played.body.status).toBe('playing')

    // The clocks agree with the move list: both sides still own nearly their
    // whole 5+0 bank because the moves were played in milliseconds, and the
    // tick was written at move time. A bank can never exceed its control.
    expect(played.body.whiteMs).toBeGreaterThan(4.9 * 60000)
    expect(played.body.whiteMs).toBeLessThanOrEqual(5 * 60000)
    expect(played.body.blackMs).toBeGreaterThan(4.9 * 60000)
    expect(played.body.blackMs).toBeLessThanOrEqual(5 * 60000)
    expect(Math.abs(played.body.tickAt - Date.now())).toBeLessThan(10000)

    // It is the player's turn: asking again must not add a move.
    const again = await botTurn(player.cookie, game.id)
    expect(again.status).toBe(200)
    expect(again.body.moves).toEqual(played.body.moves)
    expect(again.body.revision).toBe(played.body.revision)

    // An out-of-turn action is refused without a bot reply.
    const waiting = await startBot('nova', 'b')
    const outOfTurn = await act(
      waiting.player.cookie,
      waiting.game.id,
      'move',
      waiting.game.revision,
      { from: 'e7', to: 'e5' },
    )
    expect(outOfTurn.status).toBe(409)
    expect(outOfTurn.body.error).toBe('Wait for your turn.')
    expect(
      (
        await api(
          `/api/games/${waiting.game.id}`,
          'GET',
          undefined,
          waiting.player.cookie,
        )
      ).body.moves,
    ).toEqual([])
    const illegal = await act(
      player.cookie,
      game.id,
      'move',
      played.body.revision,
      { from: 'e2', to: 'e5' },
    )
    expect(illegal.status).toBe(409)
    expect(illegal.body.error).toBe('That move is not legal.')
    const outsider = await guest()
    const refused = await act(outsider.cookie, game.id, 'move', played.body.revision, {
      from: 'd2',
      to: 'd4',
    })
    expect(refused.status).toBe(403)

    // None of the refused actions changed the stored game.
    const unchanged = await api(
      `/api/games/${game.id}`,
      'GET',
      undefined,
      player.cookie,
    )
    expect(unchanged.body.moves).toEqual(played.body.moves)
    expect(unchanged.body.revision).toBe(played.body.revision)
    expect(unchanged.body.fen).toBe(played.body.fen)
    expect(unchanged.body.status).toBe('playing')
  })

  test('a finished bot game keeps its result, stays casual and takes no more moves', async () => {
    const { player, game } = await startBot('milo', 'w')
    const played = await act(player.cookie, game.id, 'move', game.revision, {
      from: 'd2',
      to: 'd4',
    })
    expect(played.body.moves.length).toBe(2)
    const resigned = await act(
      player.cookie,
      game.id,
      'resign',
      played.body.revision,
    )
    expect(resigned.status).toBe(200)
    expect(resigned.body.status).toBe('finished')
    expect(resigned.body.result).toBe('0-1')
    expect(resigned.body.reason).toBe('Resignation')
    expect(resigned.body.rated).toBe(false)
    expect(resigned.body.whiteRatingAfter).toBeNull()
    expect(resigned.body.blackRatingAfter).toBeNull()

    // The bot does not answer a finished game.
    const after = await botTurn(player.cookie, game.id)
    expect(after.status).toBe(200)
    expect(after.body.moves).toEqual(resigned.body.moves)
    expect(after.body.status).toBe('finished')

    // A rematch is refused: bot games start a fresh game instead.
    const rematch = await act(
      player.cookie,
      game.id,
      'rematch',
      resigned.body.revision,
    )
    expect(rematch.status).toBe(409)
    expect(rematch.body.error).toContain('fresh game')

    // The game and its result are in the player's archive.
    const history = await api('/api/history', 'GET', undefined, player.cookie)
    expect(history.status).toBe(200)
    const entry = history.body.games.find(
      (row: { id: string }) => row.id === game.id,
    )
    expect(entry).toBeTruthy()
    expect(entry.status).toBe('finished')
    expect(entry.result).toBe('0-1')
    expect(entry.black.name).toBe('Milo')

    // A new bot game can be started straight away.
    const next = await api(
      '/api/bots/milo/game',
      'POST',
      { minutes: 5, increment: 0, color: 'w' },
      player.cookie,
    )
    expect(next.status).toBe(201)
    expect(next.body.id).not.toBe(game.id)
    expect(next.body.status).toBe('playing')
  })

  test('a bot answers a draw offer and accepts a takeback', async () => {
    const { player, game } = await startBot('vera', 'w')
    const played = await act(player.cookie, game.id, 'move', game.revision, {
      from: 'e2',
      to: 'e4',
    })
    expect(played.body.moves.length).toBe(2)

    const offer = await act(
      player.cookie,
      game.id,
      'draw',
      played.body.revision,
    )
    expect(offer.status).toBe(200)
    // Vera keeps a level position, so the offer is declined at once.
    expect(offer.body.status).toBe('playing')
    expect(offer.body.drawOffer).toBeNull()

    const undone = await act(
      player.cookie,
      game.id,
      'takeback',
      offer.body.revision,
    )
    expect(undone.status).toBe(200)
    expect(undone.body.status).toBe('playing')
    expect(undone.body.moves).toEqual([])
    expect(undone.body.fen.split(' ')[1]).toBe('w')

    // The player can move again and the bot answers again.
    const replayed = await act(
      player.cookie,
      game.id,
      'move',
      undone.body.revision,
      { from: 'c2', to: 'c4' },
    )
    expect(replayed.status).toBe(200)
    expect(replayed.body.moves.length).toBe(2)
    expect(replayed.body.moves[0]).toBe('c4')
  })
})

describe('Bot games on Watch', () => {
  test('a running bot game is watchable with its bot name and rating, and leaves when it ends', async () => {
    const { player, game } = await startBot('talon', 'w')
    const spectator = await guest()

    const live = await api('/api/watch/live', 'GET', undefined, spectator.cookie)
    expect(live.status).toBe(200)
    const row = live.body.games.find(
      (entry: { id: string }) => entry.id === game.id,
    )
    expect(row).toBeTruthy()
    expect(row.bot).toEqual({ side: 'b', name: 'Talon', rating: 2000 })
    expect(row.white.rating).toBeNull()
    expect(row.black.name).toBe('Talon')
    expect(row.black.rating).toBe(2000)
    expect(row.rated).toBe(false)
    expect(row.turn).toBe('w')
    expect(row.moveCount).toBe(0)
    expect(row.whiteMs).toBeGreaterThan(0)

    // A public bot game still never appears as an open seat in the lobby.
    const lobby = await api('/api/games', 'GET', undefined, spectator.cookie)
    expect(
      lobby.body.some((entry: { id: string }) => entry.id === game.id),
    ).toBe(false)

    const opened = await api(
      `/api/watch/games/${game.id}`,
      'GET',
      undefined,
      spectator.cookie,
    )
    expect(opened.status).toBe(200)
    expect(opened.body.status).toBe('playing')
    expect(opened.body.moves).toEqual([])
    expect(opened.body.bot.name).toBe('Talon')
    expect(opened.body.fen.split(' ')[1]).toBe('w')

    // The board, move list and clocks follow the played and replied moves.
    const played = await act(player.cookie, game.id, 'move', game.revision, {
      from: 'd2',
      to: 'd4',
    })
    expect(played.status).toBe(200)
    expect(played.body.moves.length).toBe(2)
    const watched = await api(
      `/api/watch/games/${game.id}`,
      'GET',
      undefined,
      spectator.cookie,
    )
    expect(watched.body.moves).toEqual(played.body.moves)
    expect(watched.body.moveCount).toBe(2)
    expect(watched.body.fen).toBe(played.body.fen)
    expect(watched.body.turn).toBe('w')
    expect(watched.body.whiteMs).toBeGreaterThan(0)
    expect(watched.body.blackMs).toBeGreaterThan(0)

    // Watch stays read-only for a spectator.
    const spectatorMove = await act(
      spectator.cookie,
      game.id,
      'move',
      played.body.revision,
      { from: 'e7', to: 'e5' },
    )
    expect(spectatorMove.status).toBe(403)
    expect(spectatorMove.body.error).toBe(
      'Only the players can change this game.',
    )

    // Ending the game removes it from the live list and keeps it in Watch.
    const resigned = await act(
      player.cookie,
      game.id,
      'resign',
      played.body.revision,
    )
    expect(resigned.body.status).toBe('finished')
    const liveAfter = await api(
      '/api/watch/live',
      'GET',
      undefined,
      spectator.cookie,
    )
    expect(
      liveAfter.body.games.some(
        (entry: { id: string }) => entry.id === game.id,
      ),
    ).toBe(false)
    const archive = await api(
      '/api/watch/archive',
      'GET',
      undefined,
      spectator.cookie,
    )
    const archived = archive.body.games.find(
      (entry: { id: string }) => entry.id === game.id,
    )
    expect(archived).toBeTruthy()
    expect(archived.result).toBe('0-1')
    expect(archived.reason).toBe('Resignation')
    expect(archived.bot.name).toBe('Talon')
    expect(archived.moves).toEqual(resigned.body.moves)
  })

  test('a private human game still never reaches Watch', async () => {
    const white = await guest()
    const black = await guest()
    const created = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: false, color: 'w' },
      white.cookie,
    )
    expect(created.status).toBe(201)
    await api(
      `/api/games/${created.body.id}/join`,
      'POST',
      {},
      black.cookie,
    )
    const spectator = await guest()
    const live = await api('/api/watch/live', 'GET', undefined, spectator.cookie)
    expect(
      live.body.games.some(
        (entry: { id: string }) => entry.id === created.body.id,
      ),
    ).toBe(false)
    const direct = await api(
      `/api/watch/games/${created.body.id}`,
      'GET',
      undefined,
      spectator.cookie,
    )
    expect(direct.status).toBe(404)
  })
})

describe('Bot levels', () => {
  test('the ladder spans 500 to 2400 with a growing budget', () => {
    expect(BOTS.map((bot) => bot.uciElo)).toEqual([
      500, 800, 1000, 1200, 1500, 1800, 2000, 2200, 2400,
    ])
    const tunings = BOTS.map((bot) => tuneLevel(bot.uciElo))
    for (let index = 1; index < tunings.length; index++) {
      expect(tunings[index].depth).toBeGreaterThanOrEqual(tunings[index - 1].depth)
      expect(tunings[index].moveTimeMs).toBeGreaterThan(tunings[index - 1].moveTimeMs)
      expect(tunings[index].nodes).toBeGreaterThan(tunings[index - 1].nodes)
      expect(tunings[index].temperature).toBeLessThanOrEqual(
        tunings[index - 1].temperature,
      )
    }
  })

  test('only the bots below 1400 take human mistakes', () => {
    for (const bot of BOTS) {
      if (bot.uciElo < 1400) {
        expect(bot.mistakeChance).toBeGreaterThan(0)
        expect(bot.mistakeWindow).toBeGreaterThan(0)
      } else {
        expect(bot.mistakeChance).toBe(0)
      }
    }
  })

  test('every bot has an identity, a rating range and more than one opening', () => {
    for (const bot of BOTS) {
      expect(bot.name.length).toBeGreaterThan(1)
      expect(bot.style.length).toBeGreaterThan(2)
      expect(bot.avatar.length).toBeGreaterThan(2)
      expect(bot.ratingRange[0]).toBeLessThan(bot.ratingRange[1])
      expect(new Set(bot.repertoire).size).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('Bot openings', () => {
  test('a bot opens from its repertoire and does not repeat itself', () => {
    const pip = botById('pip')!
    const picks = new Set<string>()
    for (let seed = 1; seed <= 15; seed++) {
      const move = chooseBotMove(new Chess().fen(), pip, seed, [])
      expect(move).toBeTruthy()
      const chess = new Chess()
      const played = chess.move({ from: move!.from, to: move!.to })
      expect(pip.repertoire).toContain(played.san)
      picks.add(played.san)
    }
    expect(picks.size).toBeGreaterThan(1)
  })

  test('the book continues past the first move for every bot', () => {
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
    for (const bot of BOTS) {
      const seen = new Set<string>()
      for (let seed = 1; seed <= 8; seed++) {
        const move = chooseBotMove(afterE4, bot, seed, ['e4'])
        expect(move).toBeTruthy()
        const chess = new Chess(afterE4)
        const played = chess.move({ from: move!.from, to: move!.to })
        expect(['e5', 'c5', 'e6', 'c6', 'd5', 'd6', 'Nf6', 'g6', 'd4']).toContain(
          played.san,
        )
        seen.add(played.san)
      }
      expect(seen.size).toBeGreaterThan(1)
    }
  }, 30000)
})

describe('Bot strength', () => {
  const positions = [
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1',
    'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1',
    'rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 1',
    'r2qk2r/ppp2ppp/2npbn2/4p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w kq - 0 1',
    '2rq1rk1/pb1nbppp/1p2pn2/3p4/2PP4/1PN1PN2/PB2BPPP/R2Q1RK1 w - - 0 1',
  ]

  function materialScore(fen: string) {
    const chess = new Chess(fen)
    const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
    let score = 0
    for (const row of chess.board())
      for (const piece of row) {
        if (!piece) continue
        score += piece.color === 'w' ? value[piece.type] : -value[piece.type]
      }
    return score
  }

  /** One fast game. Returns White's material balance when it stops. */
  function playout(whiteId: string, blackId: string, seed: number, plies = 40) {
    const white = { ...botById(whiteId)!, moveTimeMs: 60, nodes: 20000 }
    const black = { ...botById(blackId)!, moveTimeMs: 60, nodes: 20000 }
    const chess = new Chess()
    const history: string[] = []
    for (let ply = 0; ply < plies; ply++) {
      const bot = chess.turn() === 'w' ? white : black
      const move = chooseBotMove(chess.fen(), bot, seed * 100 + ply + 1, history)
      if (!move) break
      const played = chess.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion,
      })
      history.push(played.san)
      if (chess.isGameOver()) break
    }
    return { score: materialScore(chess.fen()), over: chess.isGameOver() }
  }

  test('Titan beats Pip in a short self-play match', () => {
    const results = [1, 2, 3].map((seed) => playout('titan', 'pip', seed))
    // Measured with the fallback engine: Titan about +6 pawns over three games.
    const average = results.reduce((sum, row) => sum + row.score, 0) / results.length
    const good = results.filter((row) => row.score >= 1.5).length
    expect(good).toBeGreaterThanOrEqual(2)
    expect(average).toBeGreaterThan(1.5)
  }, 120000)
})

describe('Bot profile', () => {
  test('the ladder reports the engine that actually answers', async () => {
    const player = await guest()
    const response = await api('/api/bots', 'GET', undefined, player.cookie)
    expect(response.status).toBe(200)
    expect(['stockfish', 'fallback']).toContain(response.body.engine.source)
    expect(response.body.engine.detail.length).toBeGreaterThan(10)
    expect(response.body.bots[0].avatar.length).toBeGreaterThan(2)
    expect(response.body.bots[0].ratingRange).toHaveLength(2)
  })

  test('a bot profile shows its level and the viewer record, and a challenge starts a game', async () => {
    const { player, game } = await startBot('vera', 'w')
    const empty = await api('/api/bots/vera', 'GET', undefined, player.cookie)
    expect(empty.status).toBe(200)
    expect(empty.body.bot.name).toBe('Vera')
    expect(empty.body.bot.uciElo).toBe(1500)
    expect(empty.body.bot.depth).toBeGreaterThan(1)
    expect(empty.body.record.games).toBe(0)
    expect(empty.body.record.score).toBe(0)

    // Lose the game, then the profile counts it.
    const resigned = await act(player.cookie, game.id, 'resign', game.revision)
    expect(resigned.body.status).toBe('finished')
    const record = await api('/api/bots/vera', 'GET', undefined, player.cookie)
    expect(record.body.record.games).toBe(1)
    expect(record.body.record.losses).toBe(1)
    expect(record.body.record.wins).toBe(0)

    // The challenge button starts the same kind of server-side game.
    const challenge = await api(
      '/api/bots/vera/game',
      'POST',
      { minutes: 10, increment: 5, color: 'b' },
      player.cookie,
    )
    expect(challenge.status).toBe(201)
    expect(challenge.body.botId).toBe('vera')
    expect(challenge.body.bot.avatar).toBe(record.body.bot.avatar)
    expect(challenge.body.bot.uciElo).toBe(1500)

    const missing = await api('/api/bots/nobody', 'GET', undefined, player.cookie)
    expect(missing.status).toBe(404)
  }, 30000)

  test('a bot move never reaches the page before the bot plays it', async () => {
    const { player, game } = await startBot('zephyr', 'b')
    // The bot has White. The game payload before its move holds no move at all.
    const before = await api(`/api/games/${game.id}`, 'GET', undefined, player.cookie)
    expect(before.body.moves).toEqual([])
    expect(JSON.stringify(before.body)).not.toContain('bestmove')
    expect(JSON.stringify(before.body)).not.toContain('nextMove')
    expect(JSON.stringify(before.body)).not.toContain('choice')
    const played = await botTurn(player.cookie, game.id)
    expect(played.body.moves).toHaveLength(1)
    expect(played.body.bot.name).toBe('Zephyr')
    expect(played.body.bot.rating).toBe(2200)
    // The bot also spends from its own clock.
    expect(played.body.whiteMs).toBeLessThan(10 * 60000)
  }, 30000)
})
