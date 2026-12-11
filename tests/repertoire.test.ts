import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'
import {
  MAX_REPERTOIRE_LINES,
  cleanLineMoves,
  drillScore,
  drillStart,
  gradeDrillMove,
} from '../src/shared/repertoire'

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
    { username, displayName: `Player ${username}`, country: 'US', avatar: 'violet' },
    session.cookie,
  )
  expect(profile.status).toBe(200)
  return { cookie: session.cookie, username }
}

describe('repertoire lines', () => {
  test('a claimed player saves, lists and deletes a line', async () => {
    const me = await claimedGuest('rep')
    const saved = await api(
      '/api/repertoire',
      'POST',
      { name: 'My Sicilian', colour: 'b', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4'] },
      me.cookie,
    )
    expect(saved.status).toBe(201)
    expect(saved.body.line.name).toBe('My Sicilian')
    expect(saved.body.line.colour).toBe('b')
    expect(saved.body.line.moves).toEqual(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4'])
    expect(saved.body.line.drills).toBe(0)

    const listed = await api('/api/repertoire', 'GET', undefined, me.cookie)
    expect(listed.status).toBe(200)
    expect(listed.body.canSave).toBe(true)
    expect(listed.body.lines.map((l: any) => l.id)).toContain(saved.body.line.id)

    const removed = await api(
      `/api/repertoire/${saved.body.line.id}/delete`,
      'POST',
      {},
      me.cookie,
    )
    expect(removed.status).toBe(200)
    const after = await api('/api/repertoire', 'GET', undefined, me.cookie)
    expect(after.body.lines.map((l: any) => l.id)).not.toContain(saved.body.line.id)
  })

  test('a guest without a claimed profile cannot save', async () => {
    const g = await guest()
    const listed = await api('/api/repertoire', 'GET', undefined, g.cookie)
    expect(listed.status).toBe(200)
    expect(listed.body.canSave).toBe(false)
    expect(listed.body.lines).toEqual([])
    const saved = await api(
      '/api/repertoire',
      'POST',
      { name: 'Nope', colour: 'w', moves: ['e4', 'e5', 'Nf3'] },
      g.cookie,
    )
    expect(saved.status).toBe(400)
  })

  test('illegal, short and wrong-colour lines are refused', async () => {
    const me = await claimedGuest('rep')
    const illegal = await api(
      '/api/repertoire',
      'POST',
      { name: 'Bad line', colour: 'w', moves: ['e4', 'Qh5', 'Bc4'] },
      me.cookie,
    )
    expect(illegal.status).toBe(400)
    const shortName = await api(
      '/api/repertoire',
      'POST',
      { name: 'x', colour: 'w', moves: ['e4', 'e5'] },
      me.cookie,
    )
    expect(shortName.status).toBe(400)
    // Black has no move in a one-move line.
    const noMove = await api(
      '/api/repertoire',
      'POST',
      { name: 'Only e4', colour: 'b', moves: ['e4'] },
      me.cookie,
    )
    expect(noMove.status).toBe(400)
    const wrongColour = await api(
      '/api/repertoire',
      'POST',
      { name: 'Bad colour', colour: 'x', moves: ['e4', 'e5', 'Nf3'] },
      me.cookie,
    )
    expect(wrongColour.status).toBe(400)
  })

  test('lines belong to their owner only', async () => {
    const me = await claimedGuest('rep')
    const other = await claimedGuest('rep')
    const saved = await api(
      '/api/repertoire',
      'POST',
      { name: 'Private line', colour: 'w', moves: ['d4', 'd5', 'c4'] },
      me.cookie,
    )
    expect(saved.status).toBe(201)
    const listed = await api('/api/repertoire', 'GET', undefined, other.cookie)
    expect(listed.body.lines.map((l: any) => l.id)).not.toContain(saved.body.line.id)
    const del = await api(
      `/api/repertoire/${saved.body.line.id}/delete`,
      'POST',
      {},
      other.cookie,
    )
    expect(del.status).toBe(404)
    const missing = await api('/api/repertoire/nope/drill/start', 'POST', {}, me.cookie)
    expect(missing.status).toBe(404)
  })

  test(`at most ${MAX_REPERTOIRE_LINES} lines are kept`, async () => {
    const me = await claimedGuest('rep')
    for (let i = 0; i < MAX_REPERTOIRE_LINES; i++) {
      const res = await api(
        '/api/repertoire',
        'POST',
        { name: `Line ${i}`, colour: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6'] },
        me.cookie,
      )
      expect(res.status).toBe(201)
    }
    const over = await api(
      '/api/repertoire',
      'POST',
      { name: 'One too many', colour: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6'] },
      me.cookie,
    )
    expect(over.status).toBe(400)
  })
})

describe('repertoire drills', () => {
  async function savedLine(cookie: string) {
    const saved = await api(
      '/api/repertoire',
      'POST',
      { name: 'Drill line', colour: 'b', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4'] },
      cookie,
    )
    expect(saved.status).toBe(201)
    return saved.body.line
  }

  test('a drill for Black starts after White opens and grades every move', async () => {
    const me = await claimedGuest('rep')
    const line = await savedLine(me.cookie)
    const started = await api(
      `/api/repertoire/${line.id}/drill/start`,
      'POST',
      {},
      me.cookie,
    )
    expect(started.status).toBe(201)
    expect(started.body.drill.colour).toBe('b')
    expect(started.body.drill.played).toEqual([])
    expect(started.body.drill.misses).toBe(0)
    // The drill fen is the position after 1.e4, Black to move.
    const startFen = started.body.drill.fen as string
    expect(startFen.split(' ')[1]).toBe('b')
    expect(startFen.split(' ')[0]).toContain('4P3')

    const drillId = started.body.drill.id
    // Correct: c7-c5.
    const first = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'c7', to: 'c5' },
      me.cookie,
    )
    expect(first.status).toBe(200)
    expect(first.body.correct).toBe(true)
    expect(first.body.replySan).toBe('Nf3')
    expect(first.body.played).toEqual(['c5', 'Nf3'])
    expect(first.body.solved).toBe(false)

    // Wrong: ...d5 instead of ...d6 (the line wants d6 after Nf3).
    const wrong = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'd7', to: 'd5' },
      me.cookie,
    )
    expect(wrong.status).toBe(200)
    expect(wrong.body.correct).toBe(false)
    expect(wrong.body.misses).toBe(1)

    // Correct: d7-d6 was the reply after Nf3? No: after Black's c5 and
    // White's Nf3, Black to move: the saved reply is d6.
    const second = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'd7', to: 'd6' },
      me.cookie,
    )
    expect(second.status).toBe(200)
    expect(second.body.correct).toBe(true)
    expect(second.body.replySan).toBe('d4')

    // Correct: c5xd4.
    const third = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'c5', to: 'd4' },
      me.cookie,
    )
    expect(third.status).toBe(200)
    expect(third.body.correct).toBe(true)
    expect(third.body.solved).toBe(true)
    expect(third.body.status).toBe('finished')
    expect(third.body.replySan).toBe('Nxd4')
    expect(third.body.score).toBe(90) // one miss
  })

  test('three misses fail the drill and a finished drill takes no more moves', async () => {
    const me = await claimedGuest('rep')
    const line = await savedLine(me.cookie)
    const started = await api(
      `/api/repertoire/${line.id}/drill/start`,
      'POST',
      {},
      me.cookie,
    )
    const drillId = started.body.drill.id
    // c5 is correct here (it is the only correct first reply); afterwards the
    // player must answer d4 with cxd4: three other legal moves fail the drill.
    const first = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'c7', to: 'c5' },
      me.cookie,
    )
    expect(first.status).toBe(200)
    expect(first.body.correct).toBe(true)
    expect(first.body.replySan).toBe('Nf3')
    // Expected reply now is d6 (after Nf3). Wrong legal moves: c5xc4?? there is
    // no piece on c4; legal wrong Black moves after 1.e4 c5 2.Nf3 include
    // ...d5, ...e6, ...Nc6. Two wrongs plus... we need three misses total:
    let missesSeen = 0
    for (const [from, to] of [['d7', 'd5'], ['e7', 'e6'], ['b8', 'c6']] as const) {
      const res = await api(
        `/api/repertoire/drills/${drillId}/move`,
        'POST',
        { from, to },
        me.cookie,
      )
      expect(res.status).toBe(200)
      expect(res.body.correct).toBe(false)
      missesSeen += 1
      if (missesSeen === 3) {
        expect(res.body.status).toBe('failed')
        expect(res.body.failed).toBe(true)
      }
    }
    const again = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'd7', to: 'd6' },
      me.cookie,
    )
    expect(again.status).toBe(400) // finished drills refuse moves
    const listed = await api('/api/repertoire', 'GET', undefined, me.cookie)
    const view = listed.body.lines.find((l: any) => l.id === line.id)
    // The failed drill is recorded; drills count finished ones only.
    expect(typeof view.drills).toBe('number')
  })

  test('a drill move from the wrong side or an illegal square is refused', async () => {
    const me = await claimedGuest('rep')
    const line = await savedLine(me.cookie)
    const started = await api(
      `/api/repertoire/${line.id}/drill/start`,
      'POST',
      {},
      me.cookie,
    )
    const drillId = started.body.drill.id
    // A move that is not legal in this position is refused (400).
    const illegal = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'a1', to: 'a8' },
      me.cookie,
    )
    expect(illegal.status).toBe(400)
    const missing = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'c7' },
      me.cookie,
    )
    expect(missing.status).toBe(400)
    const other = await claimedGuest('rep')
    const foreign = await api(
      `/api/repertoire/drills/${drillId}/move`,
      'POST',
      { from: 'c7', to: 'c5' },
      other.cookie,
    )
    expect(foreign.status).toBe(404)
  })
})

describe('repertoire helpers', () => {
  test('cleanLineMoves accepts a legal line and rejects bad text', () => {
    expect(cleanLineMoves(['e4', 'c5', 'Nf3'])).toEqual(['e4', 'c5', 'Nf3'])
    expect(cleanLineMoves(['e4', 'Qh5'])).toBeNull()
    expect(cleanLineMoves([])).toBeNull()
    expect(cleanLineMoves('e4')).toBeNull()
    expect(cleanLineMoves(Array(41).fill('Nf3'))).toBeNull()
  })

  test('drillStart and grading follow the saved line', () => {
    const moves = ['e4', 'c5', 'Nf3', 'd6']
    expect(drillStart(moves, 'b')!.split(' ')[1]).toBe('b')
    expect(drillStart(moves, 'w')!.split(' ')[1]).toBe('w')
    const grade = gradeDrillMove(moves, 'b', [], 'c7', 'c5')
    expect(grade.ok).toBe(true)
    if (grade.ok) {
      expect(grade.correct).toBe(true)
      expect(grade.replySan).toBe('Nf3')
    }
    const miss = gradeDrillMove(moves, 'b', [], 'c7', 'c6')
    expect(miss.ok).toBe(true)
    if (miss.ok) expect(miss.correct).toBe(false)
    expect(drillScore(0, true)).toBe(100)
    expect(drillScore(2, true)).toBe(80)
    expect(drillScore(3, false)).toBe(30)
  })
})
