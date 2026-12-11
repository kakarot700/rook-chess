import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'
import {
  PLANS,
  PLAN_PERIOD_DAYS,
  planById,
  priceText,
} from '../src/shared/plans'
import {
  badgeFor,
  entitlementsFor,
  istDay,
  nextIstMidnight,
  normalizeMembership,
  settledMembership,
  TEST_PAYMENT_NOTICE,
} from '../src/shared/membership'
import { createCheckout } from '../src/worker/checkout'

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
  const text = await response.text()
  const parsed = text ? JSON.parse(text) : null
  const setCookie = response.headers.get('set-cookie')
  return {
    status: response.status,
    body: parsed,
    cookie: setCookie?.split(';')[0],
  }
}

async function guest() {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  return { cookie: session.cookie!, name: session.body.name as string }
}
async function claimed(prefix = 'member') {
  const player = await guest()
  const username = `${prefix}_${Math.random().toString(36).slice(2, 8)}`
  const profile = await api(
    '/api/profile',
    'POST',
    { username, displayName: `Player ${username}`, country: 'US', avatar: 'jade' },
    player.cookie,
  )
  expect(profile.status).toBe(200)
  return { ...player, username }
}

/** Scholar's mate: a finished standard game the server will review. */
async function finishedGame(
  white: { cookie: string },
  black: { cookie: string },
) {
  const created = await api(
    '/api/games',
    'POST',
    { minutes: 5, increment: 0, public: false, color: 'w' },
    white.cookie,
  )
  expect(created.status).toBe(201)
  const id = created.body.id as string
  const joined = await api(`/api/games/${id}/join`, 'POST', {}, black.cookie)
  expect(joined.status).toBe(200)
  let revision = joined.body.revision as number
  const moves: [string, string, string][] = [
    [white.cookie, 'e2', 'e4'],
    [black.cookie, 'e7', 'e5'],
    [white.cookie, 'f1', 'c4'],
    [black.cookie, 'b8', 'c6'],
    [white.cookie, 'd1', 'h5'],
    [black.cookie, 'g8', 'f6'],
    [white.cookie, 'h5', 'f7'],
  ]
  for (const [cookie, from, to] of moves) {
    const played = await api(
      `/api/games/${id}/move`,
      'POST',
      { revision, from, to },
      cookie,
    )
    expect(played.status).toBe(200)
    revision = played.body.revision
  }
  return id
}

async function buy(cookie: string, plan: 'gold' | 'diamond' = 'gold') {
  const order = await api('/api/membership/orders', 'POST', { plan }, cookie)
  expect(order.status).toBe(201)
  const paid = await api(
    `/api/membership/orders/${order.body.order.orderId}/pay`,
    'POST',
    {},
    cookie,
  )
  expect(paid.status).toBe(200)
  return { order, paid }
}

describe('plans and entitlements', () => {
  test('the plan table has one row per tier and lookup is exact', () => {
    expect(PLANS.map((plan) => plan.id)).toEqual(['free', 'gold', 'diamond'])
    expect(planById('gold')?.priceUsd).toBe(5)
    expect(planById('diamond')?.priceUsd).toBe(10)
    expect(priceText(planById('gold')!)).toBe('US$5')
    expect(planById('platinum')).toBeNull()
    // Only paid plans carry a badge.
    expect(badgeFor('free')).toBeNull()
    expect(badgeFor('gold')).toBe('Gold')
    expect(badgeFor('diamond')).toBe('Diamond')
  })

  test('entitlements come from the tier in one place', () => {
    const free = entitlementsFor('free')
    const gold = entitlementsFor('gold')
    const diamond = entitlementsFor('diamond')
    expect(free.premium).toBe(false)
    expect(free.analysisPerDay).toBe(2)
    expect(free.deepAnalysis).toBe(false)
    expect(free.premiumPieces).toBe(false)
    expect(gold.analysisPerDay).toBeNull()
    expect(gold.deepAnalysis).toBe(true)
    expect(gold.premiumPieces).toBe(true)
    expect(gold.badge).toBe('Gold')
    expect(diamond.rushRunsPerDay).toBeNull()
    expect(diamond.lessonStartsPerDay).toBeNull()
    expect(diamond.premium).toBe(true)
  })

  test('the daily counter day is the IST date and resets at IST midnight', () => {
    // 2026-12-10T20:00Z is 2026-12-11 01:30 in India.
    const evening = Date.UTC(2026, 11, 10, 20, 0, 0)
    expect(istDay(evening)).toBe('2026-12-11')
    const reset = nextIstMidnight(evening)
    expect(istDay(reset)).toBe('2026-12-12')
    expect(istDay(reset - 1)).toBe('2026-12-11')
  })

  test('a stored row normalises and a plan past its end becomes Free', () => {
    const live = normalizeMembership({
      tier: 'gold',
      status: 'active',
      started_at: 1000,
      renews_at: 2000,
      canceled_at: null,
    })
    expect(live.tier).toBe('gold')
    expect(settledMembership(live, 1500).tier).toBe('gold')
    expect(settledMembership(live, 3000).tier).toBe('free')
    expect(normalizeMembership({ tier: 'free' }).tier).toBe('free')
    expect(normalizeMembership(null).tier).toBe('free')
  })

  test('createCheckout builds a local test checkout and no provider call', () => {
    const plan = planById('gold')!
    const checkout = createCheckout(plan, { key: 'g:test', username: 'tester' }, 'ord_1')
    expect(checkout.testMode).toBe(true)
    expect(checkout.provider).toBe('test')
    expect(checkout.url).toContain('/upgrade?order=ord_1')
    expect(checkout.amountCents).toBe(500)
    expect(checkout.periodDays).toBe(PLAN_PERIOD_DAYS)
    expect(checkout.notice).toBe(TEST_PAYMENT_NOTICE)
  })
})

describe('membership on the server', () => {
  test('a new account starts Free with no orders and a test-mode notice', async () => {
    const account = await claimed('freebie')
    const overview = await api('/api/membership', 'GET', undefined, account.cookie)
    expect(overview.status).toBe(200)
    expect(overview.body.membership.tier).toBe('free')
    expect(overview.body.premium).toBe(false)
    expect(overview.body.badge).toBeNull()
    expect(overview.body.orders).toEqual([])
    expect(overview.body.notice).toBe(TEST_PAYMENT_NOTICE)
    expect(overview.body.limits.analysisPerDay).toBe(2)
  })

  test('a Free account is refused the premium board and deep review', async () => {
    const account = await claimed('locked')
    const royal = await api(
      '/api/settings',
      'POST',
      {
        theme: 'royal',
        pieces: 'classic',
        sound: true,
        confirmMoves: false,
        coordinates: true,
      },
      account.cookie,
    )
    expect(royal.status).toBe(403)
    expect(royal.body.error).toContain('Gold feature')
    expect(royal.body.upgrade).toBe(true)

    const marble = await api(
      '/api/settings',
      'POST',
      {
        theme: 'green',
        pieces: 'marble',
        sound: true,
        confirmMoves: false,
        coordinates: true,
      },
      account.cookie,
    )
    expect(marble.status).toBe(403)
    expect(marble.body.error).toContain('Marble')

    const opponent = await guest()
    const id = await finishedGame(account, opponent)
    const deep = await api(
      `/api/games/${id}/analyze?depth=4`,
      'POST',
      {},
      account.cookie,
    )
    expect(deep.status).toBe(403)
    expect(deep.body.error).toContain('Gold feature')
  })

  test('the daily analysis limit is counted on the server and resets by date', async () => {
    const account = await claimed('limiter')
    const opponent = await guest()
    const id = await finishedGame(account, opponent)
    const first = await api(`/api/games/${id}/analyze`, 'POST', {}, account.cookie)
    expect(first.status).toBe(200)
    // force=1 is a fresh run, so it spends the second and last run of the day.
    const second = await api(
      `/api/games/${id}/analyze?force=1`,
      'POST',
      {},
      account.cookie,
    )
    expect(second.status).toBe(200)
    const third = await api(
      `/api/games/${id}/analyze?force=1`,
      'POST',
      {},
      account.cookie,
    )
    expect(third.status).toBe(403)
    expect(third.body.error).toContain('2 game analyses for today')
    expect(third.body.upgrade).toBe(true)
    // Reading a stored report is still free.
    const stored = await api(`/api/games/${id}/analysis`, 'GET', undefined, account.cookie)
    expect(stored.status).toBe(200)
    expect(stored.body.report).toBeTruthy()
    // The counter is per IST day, so yesterday's rows do not block today.
    db.db
      .query("UPDATE membership_usage SET day = '2026-01-01' WHERE kind = 'analysis'")
      .run()
    const nextDay = await api(
      `/api/games/${id}/analyze?force=1`,
      'POST',
      {},
      account.cookie,
    )
    expect(nextDay.status).toBe(200)
  })

  test('an order creates a checkout and paying it makes the account Gold', async () => {
    const account = await claimed('buyer')
    const order = await api(
      '/api/membership/orders',
      'POST',
      { plan: 'gold' },
      account.cookie,
    )
    expect(order.status).toBe(201)
    expect(order.body.order.status).toBe('pending')
    expect(order.body.order.amountUsd).toBe(5)
    expect(order.body.checkout.url).toBe(
      `/upgrade?order=${order.body.order.orderId}`,
    )
    expect(order.body.checkout.notice).toBe(TEST_PAYMENT_NOTICE)
    expect(order.body.period).toBe('1 month')
    // A second account cannot read or pay another order.
    const other = await claimed('nosy')
    const peek = await api(
      `/api/membership/orders/${order.body.order.orderId}`,
      'GET',
      undefined,
      other.cookie,
    )
    expect(peek.status).toBe(404)
    const thief = await api(
      `/api/membership/orders/${order.body.order.orderId}/pay`,
      'POST',
      {},
      other.cookie,
    )
    expect(thief.status).toBe(404)

    const paid = await api(
      `/api/membership/orders/${order.body.order.orderId}/pay`,
      'POST',
      {},
      account.cookie,
    )
    expect(paid.status).toBe(200)
    expect(paid.body.membership.tier).toBe('gold')
    expect(paid.body.membership.status).toBe('active')
    expect(paid.body.membership.renewsAt).toBeGreaterThan(Date.now())
    expect(paid.body.receipt.notice).toBe(TEST_PAYMENT_NOTICE)

    const again = await api(
      `/api/membership/orders/${order.body.order.orderId}/pay`,
      'POST',
      {},
      account.cookie,
    )
    expect(again.status).toBe(409)

    const overview = await api('/api/membership', 'GET', undefined, account.cookie)
    expect(overview.body.membership.tier).toBe('gold')
    expect(overview.body.orders[0].status).toBe('paid')
  })

  test('Gold lifts the limits and the premium look, and shows the badge', async () => {
    const account = await claimed('goldie')
    await buy(account.cookie, 'gold')

    const settings = await api(
      '/api/settings',
      'POST',
      {
        theme: 'royal',
        pieces: 'marble',
        sound: true,
        confirmMoves: false,
        coordinates: true,
      },
      account.cookie,
    )
    expect(settings.status).toBe(200)
    expect(settings.body.settings.theme).toBe('royal')

    // Deep review is allowed now.
    const opponent = await guest()
    const id = await finishedGame(account, opponent)
    const deep = await api(
      `/api/games/${id}/analyze?depth=4`,
      'POST',
      {},
      account.cookie,
    )
    expect(deep.status).toBe(200)

    // The badge is on the profile, in a message thread and on a forum topic.
    const profile = await api(
      `/api/profiles/${account.username}`,
      'GET',
      undefined,
      account.cookie,
    )
    expect(profile.status).toBe(200)
    expect(profile.body.membership).toEqual({ tier: 'gold', badge: 'Gold' })

    const friend = await claimed('friend')
    await api('/api/messages/' + friend.username, 'POST', { body: 'Hi' }, account.cookie)
    const thread = await api(
      `/api/messages/${account.username}`,
      'GET',
      undefined,
      friend.cookie,
    )
    expect(thread.status).toBe(200)
    expect(thread.body.player.badge).toBe('Gold')

    const topic = await api(
      '/api/forums',
      'POST',
      { title: 'Gold member topic', body: 'Hello from a member.', category: 'general' },
      account.cookie,
    )
    expect(topic.status).toBe(201)
    const detail = await api(
      `/api/forums/${topic.body.topic.id}`,
      'GET',
      undefined,
      friend.cookie,
    )
    expect(detail.body.topic.badge).toBe('Gold')
    // A Free player gets no badge on the same surface.
    const freeTopic = await api(
      '/api/forums',
      'POST',
      { title: 'Free member topic', body: 'Hello from a free player.', category: 'general' },
      friend.cookie,
    )
    expect(freeTopic.status).toBe(201)
    const freeDetail = await api(
      `/api/forums/${freeTopic.body.topic.id}`,
      'GET',
      undefined,
      account.cookie,
    )
    expect(freeDetail.body.topic.badge).toBeNull()
  })

  test('cancel returns to Free at once and keeps the receipts', async () => {
    const account = await claimed('quitter')
    await buy(account.cookie, 'diamond')
    const paid = await api('/api/membership', 'GET', undefined, account.cookie)
    expect(paid.body.membership.tier).toBe('diamond')
    expect(paid.body.canCancel).toBe(true)

    const canceled = await api('/api/membership/cancel', 'POST', {}, account.cookie)
    expect(canceled.status).toBe(200)
    expect(canceled.body.membership.tier).toBe('free')
    expect(canceled.body.membership.status).toBe('canceled')
    expect(canceled.body.membership.canceledAt).toBeGreaterThan(0)

    const after = await api('/api/membership', 'GET', undefined, account.cookie)
    expect(after.body.membership.tier).toBe('free')
    expect(after.body.badge).toBeNull()
    expect(after.body.canCancel).toBe(false)
    expect(after.body.orders).toHaveLength(1)
    expect(after.body.orders[0].status).toBe('paid')

    // The premium board locks again and a second cancel is refused.
    const royal = await api(
      '/api/settings',
      'POST',
      {
        theme: 'royal',
        pieces: 'classic',
        sound: true,
        confirmMoves: false,
        coordinates: true,
      },
      account.cookie,
    )
    expect(royal.status).toBe(403)
    // The stored premium look reads back as the default once the plan ends.
    const settingsAfter = await api('/api/settings', 'GET', undefined, account.cookie)
    expect(settingsAfter.body.settings.theme).toBe('green')
    expect(settingsAfter.body.settings.pieces).toBe('classic')
    expect(settingsAfter.body.premium).toBe(false)
    const twice = await api('/api/membership/cancel', 'POST', {}, account.cookie)
    expect(twice.status).toBe(409)
  })

  test('the daily rush limit is real and paid plans get more', async () => {
    const account = await claimed('rusher')
    for (let run = 0; run < 3; run++) {
      const started = await api(
        '/api/puzzle-rush/run',
        'POST',
        { mode: '3' },
        account.cookie,
      )
      expect(started.status).toBe(200)
    }
    const blocked = await api(
      '/api/puzzle-rush/run',
      'POST',
      { mode: '3' },
      account.cookie,
    )
    expect(blocked.status).toBe(403)
    expect(blocked.body.error).toContain('Puzzle Rush runs')
    await buy(account.cookie, 'gold')
    const allowed = await api(
      '/api/puzzle-rush/run',
      'POST',
      { mode: '3' },
      account.cookie,
    )
    expect(allowed.status).toBe(200)
  })
})
