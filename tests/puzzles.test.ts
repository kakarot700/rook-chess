import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { Chess, type Square } from 'chess.js'
import { app } from '../src/worker/index'
import {
  checkPuzzleMove,
  dailyPuzzle,
  hintFor,
  initialPuzzleStats,
  nextPuzzle,
  PUZZLES,
  puzzleById,
  rateAttempt,
  solutionSan,
  solverColor,
} from '../src/shared/puzzles'

describe('puzzle bank', () => {
  test('every position is legal and the solver moves first', () => {
    for (const puzzle of PUZZLES) {
      expect(() => new Chess(puzzle.fen)).not.toThrow()
      expect(solverColor(puzzle)).toBe(new Chess(puzzle.fen).turn())
      expect(puzzle.moves.length % 2).toBe(1)
    }
  })

  test('every solution line is legal and alternates sides', () => {
    for (const puzzle of PUZZLES) {
      const board = new Chess(puzzle.fen)
      const first = board.turn()
      puzzle.moves.forEach((uci, ply) => {
        const move = board.move({
          from: uci.slice(0, 2) as Square,
          to: uci.slice(2, 4) as Square,
          promotion: uci[4],
        })
        expect(move.from).toBe(uci.slice(0, 2))
        expect(move.to).toBe(uci.slice(2, 4))
        if (ply % 2 === 0) expect(move.color).toBe(first)
        else expect(move.color).not.toBe(first)
      })
    }
  })

  test('ids are unique', () => {
    expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(PUZZLES.length)
  })
})

describe('puzzle stats', () => {
  test('solving a puzzle raises rating and extends the streak', () => {
    const start = initialPuzzleStats()
    const { stats, delta } = rateAttempt(start, 900, true)
    expect(stats.solved).toBe(1)
    expect(stats.attempted).toBe(1)
    expect(stats.streak).toBe(1)
    expect(stats.bestStreak).toBe(1)
    expect(delta).toBeGreaterThan(0)
    expect(stats.rating).toBeGreaterThan(start.rating)
  })

  test('a miss lowers the rating and resets the streak', () => {
    const warm = { ...initialPuzzleStats(), rating: 1400, streak: 4, bestStreak: 6 }
    const { stats, delta } = rateAttempt(warm, 1200, false)
    expect(stats.attempted).toBe(1)
    expect(stats.solved).toBe(0)
    expect(stats.streak).toBe(0)
    expect(stats.bestStreak).toBe(6)
    expect(delta).toBeLessThan(0)
  })

  test('rating stays inside the supported band', () => {
    let stats = initialPuzzleStats()
    for (let i = 0; i < 250; i++) stats = rateAttempt(stats, 600, true).stats
    expect(stats.rating).toBeLessThanOrEqual(3000)
    for (let i = 0; i < 400; i++) stats = rateAttempt(stats, 2900, false).stats
    expect(stats.rating).toBeGreaterThanOrEqual(400)
  })
})

describe('puzzle selection', () => {
  test('the daily puzzle is stable within a UTC day', () => {
    const morning = Date.parse('2026-12-03T01:00:00Z')
    const evening = Date.parse('2026-12-03T23:59:00Z')
    expect(dailyPuzzle(morning)).toBe(dailyPuzzle(evening))
    expect(dailyPuzzle(morning)).not.toBe(
      dailyPuzzle(morning + 86400000),
    )
  })

  test('the next puzzle avoids the current one and suits the rating', () => {
    const beginner = { ...initialPuzzleStats(), rating: 650 }
    const picked = nextPuzzle(beginner, 'rook-back-rank')
    expect(picked.id).not.toBe('rook-back-rank')
    expect(picked.rating).toBeLessThan(900)
  })

  test('attempted puzzles are skipped until the bank runs out', () => {
    const stats = initialPuzzleStats()
    const attempted = PUZZLES.slice(0, 3).map((puzzle) => puzzle.id)
    const picked = nextPuzzle(stats, null, attempted)
    expect(attempted).not.toContain(picked.id)
    expect(nextPuzzle(stats, null, PUZZLES.map((p) => p.id)).id).toBeTruthy()
  })

  test('hints and solutions follow the line', () => {
    const puzzle = puzzleById('smothered-mate')!
    expect(hintFor(puzzle, 0)).toEqual({
      square: 'b3',
      piece: 'queen',
      color: 'w',
    })
    expect(solutionSan(puzzle)).toEqual(['Qg8+', 'Rxg8', 'Nf7#'])
  })
})

// --- The trainer endpoints, against the real Hono routes and a D1 adapter ---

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
let seat = 0
async function guest() {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  return session.cookie!
}
/** A claimed profile is what lets the trainer store progress. */
async function member() {
  const cookie = await guest()
  seat += 1
  const claimed = await api(
    '/api/profile',
    'POST',
    { username: `puzzler${seat}`, displayName: `Puzzler ${seat}` },
    cookie,
  )
  expect(claimed.status).toBe(200)
  return cookie
}
/** Play the stored line through the move endpoint. */
async function solve(cookie: string, puzzle: (typeof PUZZLES)[number]) {
  let last: any = null
  // Only the solver moves: the odd plies are the forced replies.
  for (let ply = 0; ply < puzzle.moves.length; ply += 2) {
    const uci = puzzle.moves[ply]
    const moved = await api(
      `/api/puzzles/${puzzle.id}/move`,
      'POST',
      {
        ply,
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      },
      cookie,
    )
    expect(moved.status).toBe(200)
    expect(moved.body.correct).toBe(true)
    last = moved.body
  }
  return last
}

describe('puzzle library', () => {
  test('the bank has at least thirty titled puzzles across several themes', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(30)
    for (const puzzle of PUZZLES) {
      expect(puzzle.title.length).toBeGreaterThan(2)
      expect(puzzle.themes.length).toBeGreaterThan(0)
      expect(puzzle.rating).toBeGreaterThanOrEqual(400)
    }
    const themes = new Set(PUZZLES.flatMap((puzzle) => puzzle.themes))
    for (const theme of ['fork', 'pin', 'mate in 1', 'back rank', 'skewer'])
      expect(themes.has(theme)).toBe(true)
  })

  test('every mate line really ends in checkmate', () => {
    for (const puzzle of PUZZLES) {
      if (!puzzle.themes.some((theme) => theme.startsWith('mate'))) continue
      const board = new Chess(puzzle.fen)
      for (const uci of puzzle.moves)
        board.move({
          from: uci.slice(0, 2) as Square,
          to: uci.slice(2, 4) as Square,
          promotion: uci[4],
        })
      expect(board.isCheckmate()).toBe(true)
    }
  })

  test('a move check rejects an out-of-turn ply and a wrong move', () => {
    const puzzle = puzzleById('knight-fork-queen')!
    expect(checkPuzzleMove(puzzle, 1, 'h8', 'g8').correct).toBe(false)
    expect(checkPuzzleMove(puzzle, 0, 'e5', 'c4').correct).toBe(false)
    const right = checkPuzzleMove(puzzle, 0, 'e5', 'f7')
    expect(right.correct).toBe(true)
    expect(right.reply?.san).toBe('Kg8')
    expect(right.ply).toBe(2)
    expect(right.solved).toBe(false)
  })
})

describe('puzzle trainer endpoints', () => {
  test('the payload never carries the solution', async () => {
    const cookie = await member()
    const list = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(list.status).toBe(200)
    expect(list.body.canSave).toBe(true)
    expect(list.body.next).toBeTruthy()
    expect(list.body.next.moves).toBeUndefined()
    expect(list.body.daily.puzzle.moves).toBeUndefined()
    expect(JSON.stringify(list.body)).not.toContain('"moves"')
    const one = await api(`/api/puzzles/${list.body.next.id}`, 'GET', undefined, cookie)
    expect(one.status).toBe(200)
    expect(one.body.puzzle.moves).toBeUndefined()
    expect(one.body.puzzle.title).toBeTruthy()
    expect(one.body.puzzle.fen).toBe(list.body.next.fen)
  })

  test('a full correct line solves the puzzle and moves the counters', async () => {
    const cookie = await member()
    const puzzle = puzzleById('knight-fork-queen')!
    const before = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(before.body.stats).toMatchObject({ solved: 0, attempted: 0, streak: 0 })

    const done = await solve(cookie, puzzle)
    expect(done.solved).toBe(true)
    expect(done.result.solved).toBe(true)
    expect(done.result.stats.solved).toBe(1)
    expect(done.result.stats.attempted).toBe(1)
    expect(done.result.stats.streak).toBe(1)
    expect(done.result.stats.bestStreak).toBe(1)
    expect(done.result.delta).toBeGreaterThan(0)

    const after = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(after.body.stats.solved).toBe(1)
    expect(after.body.stats.streak).toBe(1)
    expect(after.body.bank.solved).toBe(1)
    // The solved puzzle is not served again.
    expect(after.body.next.id).not.toBe(puzzle.id)

    // A second report cannot count twice.
    const again = await api(
      '/api/puzzles/result',
      'POST',
      { id: puzzle.id, solved: true },
      cookie,
    )
    expect(again.status).toBe(200)
    expect(again.body.rated).toBe(false)
    expect(again.body.stats.solved).toBe(1)
    expect(again.body.stats.attempted).toBe(1)
  })

  test('a wrong move is rejected, resets the board and does not solve', async () => {
    const cookie = await member()
    const puzzle = puzzleById('attack-the-pinned-knight')!
    const wrong = await api(
      `/api/puzzles/${puzzle.id}/move`,
      'POST',
      { ply: 0, from: 'e1', to: 'd2' },
      cookie,
    )
    expect(wrong.status).toBe(200)
    expect(wrong.body.correct).toBe(false)
    expect(wrong.body.solved).toBe(false)
    expect(wrong.body.fen).toBe(puzzle.fen)
    expect(wrong.body.ply).toBe(0)
    expect(wrong.body.message).toContain('Not the move')
    expect(wrong.body.result.stats.solved).toBe(0)
    expect(wrong.body.result.stats.attempted).toBe(1)
    expect(wrong.body.result.stats.streak).toBe(0)

    // An illegal move is refused without touching the counters.
    const illegal = await api(
      `/api/puzzles/${puzzle.id}/move`,
      'POST',
      { ply: 0, from: 'd4', to: 'd4' },
      cookie,
    )
    expect(illegal.body.correct).toBe(false)
    expect(illegal.body.result).toBeNull()

    const after = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(after.body.stats.solved).toBe(0)
    expect(after.body.bank.solved).toBe(0)
  })

  test('solved puzzles leave the pool and the filter can empty it', async () => {
    const cookie = await member()
    const pin = PUZZLES.filter((puzzle) => puzzle.themes.includes('pin'))
    expect(pin.length).toBeGreaterThan(0)
    // Solving every pin puzzle (fresh member, so this member's pool only) empties the theme.
    for (const puzzle of pin) await solve(cookie, puzzle)
    const empty = await api('/api/puzzles?theme=pin', 'GET', undefined, cookie)
    expect(empty.status).toBe(200)
    expect(empty.body.next).toBeNull()
    // The unfiltered pool still serves a puzzle.
    const open = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(open.body.next).not.toBeNull()
    expect(open.body.themeProgress?.some((row: any) => row.theme === 'pin' && row.solved === pin.length && row.total === pin.length)).toBe(true)
  })

  test('theme and difficulty filters narrow the bank', async () => {
    const cookie = await member()
    const fork = await api('/api/puzzles?theme=fork', 'GET', undefined, cookie)
    expect(fork.body.filter.theme).toBe('fork')
    expect(fork.body.next.themes).toContain('fork')
    const easy = await api('/api/puzzles?difficulty=easy', 'GET', undefined, cookie)
    expect(easy.body.filter.difficulty).toBe('easy')
    expect(easy.body.next.rating).toBeLessThan(1000)
    const hard = await api('/api/puzzles?difficulty=hard', 'GET', undefined, cookie)
    expect(hard.body.next.rating).toBeGreaterThanOrEqual(1500)
    const both = await api(
      '/api/puzzles?theme=fork&difficulty=medium',
      'GET',
      undefined,
      cookie,
    )
    expect(both.body.next.themes).toContain('fork')
    expect(both.body.next.rating).toBeGreaterThanOrEqual(1000)
    expect(both.body.next.rating).toBeLessThan(1500)
    // A pin+hard filter must serve a hard pin puzzle (the library spreads every theme).
    const none = await api(
      '/api/puzzles?theme=pin&difficulty=hard',
      'GET',
      undefined,
      cookie,
    )
    expect(none.body.next.themes).toContain('pin')
    expect(none.body.next.rating).toBeGreaterThanOrEqual(1500)
    const unknown = await api('/api/puzzles?theme=nonsense', 'GET', undefined, cookie)
    expect(unknown.body.filter.theme).toBeNull()
    expect(unknown.body.next).toBeTruthy()
  })

  test('a guest can solve but nothing is written', async () => {
    const cookie = await guest()
    const list = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(list.status).toBe(200)
    expect(list.body.canSave).toBe(false)
    const puzzle = puzzleById('rook-back-rank')!
    const done = await solve(cookie, puzzle)
    expect(done.solved).toBe(true)
    expect(done.canSave).toBe(false)
    expect(done.result).toBeNull()
    const after = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(after.body.stats).toMatchObject({ solved: 0, attempted: 0 })
    const refused = await api(
      '/api/puzzles/result',
      'POST',
      { id: puzzle.id, solved: true },
      cookie,
    )
    expect(refused.status).toBe(403)
    expect(refused.body.error).toContain('Claim a profile')
  })

  test('hints and the revealed solution come from the server', async () => {
    const cookie = await member()
    const puzzle = puzzleById('skewer-the-queen-2')!
    const hint = await api(`/api/puzzles/${puzzle.id}/hint`, 'POST', { ply: 0 }, cookie)
    expect(hint.status).toBe(200)
    expect(hint.body.square).toBe(puzzle.moves[0].slice(0, 2))
    expect(hint.body.hint.length).toBeGreaterThan(0)
    const shown = await api(`/api/puzzles/${puzzle.id}/solution`, 'POST', {}, cookie)
    expect(shown.status).toBe(200)
    expect(shown.body.san).toEqual(solutionSan(puzzle))
    const after = await api('/api/puzzles', 'GET', undefined, cookie)
    expect(after.body.stats.solved).toBe(0)
    expect(after.body.stats.attempted).toBe(1)
  })
})

// --- Puzzle Rush, graded and timed on the server ---

async function rushStart(cookie: string, mode = '3') {
  const res = await api('/api/puzzle-rush/run', 'POST', { mode }, cookie)
  expect(res.status).toBe(200)
  return res.body
}
/** A legal move that is not in the stored line. */
function wrongFor(fen: string, line: string[]) {
  for (const move of new Chess(fen).moves({ verbose: true })) {
    const uci = `${move.from}${move.to}${move.promotion ?? ''}`
    if (!line.includes(uci))
      return { from: move.from, to: move.to, promotion: move.promotion }
  }
  return null
}
/** Play only the solver plies of a known line through the rush endpoint. */
async function rushSolveLine(
  cookie: string,
  runId: string,
  puzzle: (typeof PUZZLES)[number],
) {
  let last: any = null
  for (let ply = 0; ply < puzzle.moves.length; ply += 2) {
    const uci = puzzle.moves[ply]
    const res = await api(
      `/api/puzzle-rush/run/${runId}/move`,
      'POST',
      {
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      },
      cookie,
    )
    expect(res.status).toBe(200)
    expect(res.body.correct).toBe(true)
    last = res.body
  }
  return last
}

describe('puzzle rush', () => {
  test('a rush run hands out a view with no solution in it', async () => {
    const cookie = await member()
    const started = await rushStart(cookie)
    expect(started.run.status).toBe('running')
    expect(started.run.score).toBe(0)
    expect(started.puzzle.moves).toBeUndefined()
    expect(started.puzzle.fen).toBeTruthy()
    expect(started.puzzle.rating).toBeGreaterThan(0)
    expect(started.puzzle.id).toBeTruthy()
    expect(JSON.stringify(started)).not.toContain('"moves"')
    // The old full-line bank endpoint is gone.
    const bank = await api('/api/puzzle-bank', 'GET', undefined, cookie)
    expect(bank.status).toBe(404)
    const table = await api('/api/puzzle-rush?mode=3', 'GET', undefined, cookie)
    expect(table.status).toBe(200)
    expect(JSON.stringify(table.body)).not.toContain('"moves"')
  })

  test('a wrong rush move is refused and does not score', async () => {
    const cookie = await member()
    const started = await rushStart(cookie)
    const puzzle = puzzleById(started.puzzle.id)!
    const wrong = wrongFor(started.puzzle.fen, puzzle.moves)
    expect(wrong).not.toBeNull()
    const res = await api(
      `/api/puzzle-rush/run/${started.run.id}/move`,
      'POST',
      wrong,
      cookie,
    )
    expect(res.status).toBe(200)
    expect(res.body.correct).toBe(false)
    expect(res.body.strike).toBe(true)
    expect(res.body.run.score).toBe(0)
    expect(res.body.run.strikes).toBe(1)
    expect(res.body.puzzle.id).not.toBe(puzzle.id)
    const after = await api(
      `/api/puzzle-rush/run/${started.run.id}`,
      'GET',
      undefined,
      cookie,
    )
    expect(after.body.run.score).toBe(0)
    expect(after.body.run.strikes).toBe(1)
  })

  test('a correct rush line scores, advances and survives a reload', async () => {
    const cookie = await member()
    const started = await rushStart(cookie)
    const first = puzzleById(started.puzzle.id)!
    const solved = await rushSolveLine(cookie, started.run.id, first)
    expect(solved.run.score).toBe(1)
    expect(solved.run.strikes).toBe(0)
    expect(solved.puzzle.id).not.toBe(first.id)
    // Reading the run back is the reload path: the score is server state.
    const reloaded = await api(
      `/api/puzzle-rush/run/${started.run.id}`,
      'GET',
      undefined,
      cookie,
    )
    expect(reloaded.body.run.score).toBe(1)
    expect(reloaded.body.run.status).toBe('running')
    expect(reloaded.body.puzzle.id).toBe(solved.puzzle.id)
    // The solved position cannot be farmed again for a second point.
    expect(reloaded.body.puzzle.id).not.toBe(first.id)
    const replay = await api(
      `/api/puzzle-rush/run/${started.run.id}/move`,
      'POST',
      {
        from: first.moves[0].slice(0, 2),
        to: first.moves[0].slice(2, 4),
      },
      cookie,
    )
    expect(replay.body.correct).toBe(false)
    expect(replay.body.run.score).toBe(1)
  })

  test('only one rush run is live at a time', async () => {
    const cookie = await member()
    const started = await rushStart(cookie)
    const second = await rushStart(cookie)
    expect(second.run.id).not.toBe(started.run.id)
    const old = await api(
      `/api/puzzle-rush/run/${started.run.id}`,
      'GET',
      undefined,
      cookie,
    )
    expect(old.body.run.status).toBe('over')
    const move = await api(
      `/api/puzzle-rush/run/${started.run.id}/move`,
      'POST',
      { from: 'a2', to: 'a3' },
      cookie,
    )
    expect(move.status).toBe(409)
  })

  test('a guest rush is graded but never saved', async () => {
    const cookie = await guest()
    const started = await rushStart(cookie)
    expect(started.canSave).toBe(false)
    const first = puzzleById(started.puzzle.id)!
    const solved = await rushSolveLine(cookie, started.run.id, first)
    expect(solved.run.score).toBe(1)
    expect(solved.canSave).toBe(false)
    expect(solved.saved).toBeUndefined()
    const ended = await api(
      `/api/puzzle-rush/run/${started.run.id}/end`,
      'POST',
      {},
      cookie,
    )
    expect(ended.status).toBe(200)
    expect(ended.body.run.score).toBe(1)
    expect(ended.body.saved).toBe(false)
    expect(ended.body.best).toBe(0)
    const table = await api('/api/puzzle-rush?mode=5', 'GET', undefined, cookie)
    expect(table.body.best).toBe(0)
  })

  test('a claimed profile keeps the rush score it earned', async () => {
    const cookie = await member()
    const started = await rushStart(cookie, '5')
    const first = puzzleById(started.puzzle.id)!
    await rushSolveLine(cookie, started.run.id, first)
    const ended = await api(
      `/api/puzzle-rush/run/${started.run.id}/end`,
      'POST',
      {},
      cookie,
    )
    expect(ended.body.saved).toBe(true)
    expect(ended.body.best).toBe(1)
    const table = await api('/api/puzzle-rush?mode=5', 'GET', undefined, cookie)
    expect(table.body.best).toBe(1)
    expect(table.body.rows[0].best).toBe(1)
  })
})

// --- Guided lessons, graded on the server ---

async function lessonStart(cookie: string, id: string, step: number) {
  const res = await api(`/api/lessons/${id}/start`, 'POST', { step }, cookie)
  expect(res.status).toBe(200)
  return res.body
}

describe('lessons', () => {
  test('a lesson payload carries no drill line', async () => {
    const cookie = await member()
    const list = await api('/api/lessons', 'GET', undefined, cookie)
    expect(list.status).toBe(200)
    expect(list.body.canSave).toBe(true)
    expect(list.body.lessons.length).toBeGreaterThan(0)
    expect(JSON.stringify(list.body)).not.toContain('"moves"')
    const started = await lessonStart(cookie, 'back-rank', 1)
    expect(started.step).toBe(1)
    expect(started.lesson.steps[1].kind).toBe('drill')
    expect(started.drill.moves).toBeUndefined()
    expect(started.drill.fen).toBe(puzzleById('rook-back-rank')!.fen)
    expect(started.drill.rating).toBeGreaterThan(0)
    expect(JSON.stringify(started)).not.toContain('"moves"')
  })

  test('a wrong lesson move is refused and does not advance', async () => {
    const cookie = await member()
    const started = await lessonStart(cookie, 'back-rank', 1)
    const wrong = wrongFor(started.drill.fen, puzzleById('rook-back-rank')!.moves)
    expect(wrong).not.toBeNull()
    const res = await api(
      '/api/lessons/back-rank/move',
      'POST',
      { step: 1, ply: 0, ...wrong },
      cookie,
    )
    expect(res.status).toBe(200)
    expect(res.body.correct).toBe(false)
    expect(res.body.solved).toBe(false)
    expect(res.body.step).toBe(1)
    expect(res.body.next).toBeNull()
    expect(res.body.completedStep).toBe(-1)
    expect(res.body.message).toContain('Not the move')
    const list = await api('/api/lessons', 'GET', undefined, cookie)
    const lesson = list.body.lessons.find((entry: any) => entry.id === 'back-rank')
    expect(lesson.completedStep).toBe(-1)
    expect(lesson.completed).toBe(false)
  })

  test('a correct drill move completes the step and persists', async () => {
    const cookie = await member()
    const started = await lessonStart(cookie, 'back-rank', 1)
    const puzzle = puzzleById('rook-back-rank')!
    let last: any = null
    for (let ply = 0; ply < puzzle.moves.length; ply += 2) {
      const uci = puzzle.moves[ply]
      const res = await api(
        '/api/lessons/back-rank/move',
        'POST',
        {
          step: 1,
          ply,
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4],
        },
        cookie,
      )
      expect(res.status).toBe(200)
      expect(res.body.correct).toBe(true)
      last = res.body
    }
    expect(last.solved).toBe(true)
    expect(last.saved).toBe(true)
    expect(last.completedStep).toBe(1)
    expect(last.next.step).toBe(2)
    expect(last.next.drill.moves).toBeUndefined()
    expect(last.next.drill.id).toBe('queen-back-rank')
    // The stored progress comes back on a later read, which is the reload path.
    const list = await api('/api/lessons', 'GET', undefined, cookie)
    const lesson = list.body.lessons.find((entry: any) => entry.id === 'back-rank')
    expect(lesson.completedStep).toBe(1)
    const reopened = await lessonStart(cookie, 'back-rank', 2)
    expect(reopened.completedStep).toBe(1)
    expect(reopened.drill.id).toBe('queen-back-rank')
    // A read step can be marked from the Next button.
    const marked = await api(
      '/api/lessons/back-rank/step',
      'POST',
      { step: 2 },
      cookie,
    )
    expect(marked.body.saved).toBe(true)
    expect(marked.body.completedStep).toBe(2)
  })

  test('a guest drill is graded but the progress is not saved', async () => {
    const cookie = await guest()
    const started = await lessonStart(cookie, 'back-rank', 1)
    expect(started.canSave).toBe(false)
    const puzzle = puzzleById('rook-back-rank')!
    const uci = puzzle.moves[0]
    const res = await api(
      '/api/lessons/back-rank/move',
      'POST',
      {
        step: 1,
        ply: 0,
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      },
      cookie,
    )
    expect(res.body.correct).toBe(true)
    expect(res.body.solved).toBe(true)
    expect(res.body.saved).toBe(false)
    expect(res.body.canSave).toBe(false)
    expect(res.body.completedStep).toBe(-1)
    const list = await api('/api/lessons', 'GET', undefined, cookie)
    const lesson = list.body.lessons.find((entry: any) => entry.id === 'back-rank')
    expect(lesson.completedStep).toBe(-1)
  })
})
