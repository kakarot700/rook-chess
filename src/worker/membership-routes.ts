// Memberships: storage, the one entitlement check every route uses, the daily
// IST counters, and the checkout endpoints. The provider seam lives in
// ./checkout.ts.
import type { Hono } from 'hono'
import type { Player } from '../shared/game'
import {
  badgeFor,
  entitlementsFor,
  isPaidTier,
  istDay,
  nextIstMidnight,
  normalizeMembership,
  quotaLimit,
  settledMembership,
  type Entitlements,
  type Membership,
  type QuotaKind,
  type Receipt,
} from '../shared/membership'
import {
  PAID_PLANS,
  PLANS,
  PLAN_PERIOD_DAYS,
  planById,
  periodText,
  priceText,
  type PlanId,
} from '../shared/plans'
import { TEST_NOTICE } from './checkout'
import { createCheckout } from './checkout'

const TEST_PAYMENT_NOTICE = TEST_NOTICE

export const MEMBERSHIP_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS memberships (player_key TEXT PRIMARY KEY, tier TEXT NOT NULL, status TEXT NOT NULL, started_at INTEGER, renews_at INTEGER, canceled_at INTEGER, updated_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS membership_audit (id TEXT PRIMARY KEY, player_key TEXT NOT NULL, action TEXT NOT NULL, tier TEXT NOT NULL, detail TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS membership_audit_player ON membership_audit(player_key, created_at)',
  'CREATE TABLE IF NOT EXISTS membership_orders (id TEXT PRIMARY KEY, player_key TEXT NOT NULL, plan TEXT NOT NULL, amount_cents INTEGER NOT NULL, period_days INTEGER NOT NULL, status TEXT NOT NULL, test_mode INTEGER NOT NULL, created_at INTEGER NOT NULL, paid_at INTEGER)',
  'CREATE INDEX IF NOT EXISTS membership_orders_player ON membership_orders(player_key, created_at)',
  'CREATE TABLE IF NOT EXISTS membership_usage (player_key TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (player_key, kind, day))',
]


type MembershipRow = {
  player_key: string
  tier: string
  status: string
  started_at: number | null
  renews_at: number | null
  canceled_at: number | null
}
type OrderRow = {
  id: string
  player_key: string
  plan: string
  amount_cents: number
  period_days: number
  status: string
  test_mode: number
  created_at: number
  paid_at: number | null
}

function keyOf(player: Player) {
  return player.sub ? `u:${player.sub}` : `g:${player.id}`
}

function orderView(row: OrderRow): Receipt {
  const plan = planById(row.plan) ?? planById('free')!
  return {
    orderId: row.id,
    plan: plan.id,
    planName: plan.name,
    amountUsd: row.amount_cents / 100,
    periodDays: row.period_days,
    status:
      row.status === 'paid' || row.status === 'canceled' ? row.status : 'pending',
    createdAt: row.created_at,
    paidAt: row.paid_at,
    testMode: true,
  }
}

/** Stored membership, settled against the clock. Free when there is no row. */
export async function loadMembership(
  db: D1Database,
  key: string,
  now = Date.now(),
): Promise<Membership> {
  const row = await db
    .prepare('SELECT * FROM memberships WHERE player_key = ?')
    .bind(key)
    .first<MembershipRow>()
  return settledMembership(normalizeMembership(row), now)
}

export async function entitlementsForAccount(
  db: D1Database,
  key: string,
  now = Date.now(),
): Promise<Entitlements> {
  return entitlementsFor((await loadMembership(db, key, now)).tier)
}

/** Badge text for a group of profile keys, for message and forum payloads. */
export async function badgesFor(
  db: D1Database,
  keys: string[],
): Promise<Map<string, string>> {
  const badges = new Map<string, string>()
  const unique = Array.from(new Set(keys.filter(Boolean)))
  if (!unique.length) return badges
  const placeholders = unique.map(() => '?').join(', ')
  const rows = await db
    .prepare(
      `SELECT player_key, tier, status, renews_at FROM memberships WHERE player_key IN (${placeholders})`,
    )
    .bind(...unique)
    .all<{ player_key: string; tier: string; status: string; renews_at: number }>()
  const now = Date.now()
  for (const row of rows.results) {
    if (row.status !== 'active') continue
    if (row.renews_at && row.renews_at <= now) continue
    const badge = badgeFor(row.tier as PlanId)
    if (badge) badges.set(row.player_key, badge)
  }
  return badges
}

export type Usage = { day: string; analysis: number; rush: number; lesson: number }

const KINDS: QuotaKind[] = ['analysis', 'rush', 'lesson']

export async function readUsage(
  db: D1Database,
  key: string,
  now = Date.now(),
): Promise<Usage> {
  const day = istDay(now)
  const rows = await db
    .prepare('SELECT kind, used FROM membership_usage WHERE player_key = ? AND day = ?')
    .bind(key, day)
    .all<{ kind: string; used: number }>()
  const usage: Usage = { day, analysis: 0, rush: 0, lesson: 0 }
  for (const row of rows.results) {
    if (KINDS.includes(row.kind as QuotaKind))
      usage[row.kind as QuotaKind] = row.used
  }
  return usage
}

export type QuotaResult = {
  ok: boolean
  used: number
  limit: number | null
  day: string
  resetsAt: number
}

/**
 * Count one use of a daily feature. A `null` limit means no limit, and the
 * counter still moves so the page can say how much was used. The counter is
 * keyed by the IST day, so it resets at midnight in India.
 */
export async function useQuota(
  db: D1Database,
  key: string,
  kind: QuotaKind,
  ent: Entitlements,
  now = Date.now(),
): Promise<QuotaResult> {
  const day = istDay(now)
  const limit = quotaLimit(ent, kind)
  const usage = await readUsage(db, key, now)
  const used = usage[kind]
  if (limit !== null && used >= limit)
    return { ok: false, used, limit, day, resetsAt: nextIstMidnight(now) }
  await db
    .prepare(
      'INSERT INTO membership_usage (player_key, kind, day, used) VALUES (?, ?, ?, 1) ON CONFLICT(player_key, kind, day) DO UPDATE SET used = used + 1',
    )
    .bind(key, kind, day)
    .run()
  return { ok: true, used: used + 1, limit, day, resetsAt: nextIstMidnight(now) }
}

async function audit(
  db: D1Database,
  key: string,
  action: string,
  tier: PlanId,
  detail: string,
) {
  await db
    .prepare(
      'INSERT INTO membership_audit (id, player_key, action, tier, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), key, action, tier, detail, Date.now())
    .run()
}

async function profileFor(db: D1Database, key: string) {
  return db
    .prepare('SELECT username, display_name FROM player_profiles WHERE player_key = ?')
    .bind(key)
    .first<{ username: string; display_name: string }>()
}

async function ordersFor(db: D1Database, key: string): Promise<Receipt[]> {
  const rows = await db
    .prepare(
      'SELECT * FROM membership_orders WHERE player_key = ? ORDER BY created_at DESC LIMIT 25',
    )
    .bind(key)
    .all<OrderRow>()
  return rows.results.map(orderView)
}

async function writeMembership(
  db: D1Database,
  key: string,
  next: Membership,
) {
  await db
    .prepare(
      'INSERT INTO memberships (player_key, tier, status, started_at, renews_at, canceled_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_key) DO UPDATE SET tier = excluded.tier, status = excluded.status, started_at = excluded.started_at, renews_at = excluded.renews_at, canceled_at = excluded.canceled_at, updated_at = excluded.updated_at',
    )
    .bind(
      key,
      next.tier,
      next.status,
      next.startedAt,
      next.renewsAt,
      next.canceledAt,
      Date.now(),
    )
    .run()
}

/** Register every membership route on the main app. */
export function registerMembershipRoutes(app: Hono<any>) {
  app.get('/api/membership', async (c) => {
    const key = keyOf(c.get('player'))
    const now = Date.now()
    const membership = await loadMembership(c.env.DB, key, now)
    const ent = entitlementsFor(membership.tier)
    const usage = await readUsage(c.env.DB, key, now)
    return c.json({
      membership,
      plan: ent.plan,
      premium: ent.premium,
      badge: ent.badge,
      limits: {
        analysisPerDay: ent.analysisPerDay,
        rushRunsPerDay: ent.rushRunsPerDay,
        lessonStartsPerDay: ent.lessonStartsPerDay,
      },
      usage,
      resetsAt: nextIstMidnight(now),
      orders: await ordersFor(c.env.DB, key),
      plans: PLANS,
      testMode: true,
      notice: TEST_PAYMENT_NOTICE,
      canCancel: ent.premium && membership.status === 'active',
      period: periodText(),
    })
  })

  app.post('/api/membership/orders', async (c) => {
    const player = c.get('player')
    const key = keyOf(player)
    const profile = await profileFor(c.env.DB, key)
    if (!profile)
      return c.json({ error: 'Claim a profile before you upgrade.' }, 403)
    const body = await c.req
      .json<{ plan?: string }>()
      .catch(() => ({}) as { plan?: string })
    const plan = PAID_PLANS.find((entry) => entry.id === body.plan)
    if (!plan)
      return c.json({ error: 'Choose Gold or Diamond.' }, 400)
    const now = Date.now()
    const order: OrderRow = {
      id: crypto.randomUUID(),
      player_key: key,
      plan: plan.id,
      amount_cents: Math.round(plan.priceUsd * 100),
      period_days: PLAN_PERIOD_DAYS,
      status: 'pending',
      test_mode: 1,
      created_at: now,
      paid_at: null,
    }
    await c.env.DB.prepare(
      'INSERT INTO membership_orders (id, player_key, plan, amount_cents, period_days, status, test_mode, created_at, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(
        order.id,
        order.player_key,
        order.plan,
        order.amount_cents,
        order.period_days,
        order.status,
        order.test_mode,
        order.created_at,
        order.paid_at,
      )
      .run()
    const checkout = createCheckout(plan, { key, username: profile.username }, order.id)
    return c.json(
      {
        order: orderView(order),
        checkout,
        plan,
        price: priceText(plan),
        period: periodText(),
        notice: TEST_PAYMENT_NOTICE,
      },
      201,
    )
  })

  app.get('/api/membership/orders/:id', async (c) => {
    const key = keyOf(c.get('player'))
    const row = (await c.env.DB.prepare(
      'SELECT * FROM membership_orders WHERE id = ? AND player_key = ?',
    )
      .bind(c.req.param('id'), key)
      .first()) as OrderRow | null
    if (!row) return c.json({ error: 'Order not found.' }, 404)
    return c.json({
      order: orderView(row),
      notice: TEST_PAYMENT_NOTICE,
      testMode: true,
    })
  })

  // Test-mode completion. A real provider confirms with a webhook instead;
  // see src/worker/checkout.ts for the steps that replace this route body.
  app.post('/api/membership/orders/:id/pay', async (c) => {
    const key = keyOf(c.get('player'))
    const now = Date.now()
    const row = (await c.env.DB.prepare(
      'SELECT * FROM membership_orders WHERE id = ? AND player_key = ?',
    )
      .bind(c.req.param('id'), key)
      .first()) as OrderRow | null
    if (!row) return c.json({ error: 'Order not found.' }, 404)
    if (row.status === 'paid')
      return c.json({ error: 'This order is already paid.' }, 409)
    const plan = planById(row.plan)
    if (!plan) return c.json({ error: 'That plan no longer exists.' }, 400)
    const current = await loadMembership(c.env.DB, key, now)
    const startedAt = now
    const renewsAt =
      current.tier === plan.id && current.renewsAt && current.renewsAt > now
        ? current.renewsAt + row.period_days * 86_400_000
        : startedAt + row.period_days * 86_400_000
    const next: Membership = {
      tier: plan.id,
      status: 'active',
      startedAt,
      renewsAt,
      canceledAt: null,
    }
    await writeMembership(c.env.DB, key, next)
    await c.env.DB.prepare(
      "UPDATE membership_orders SET status = 'paid', paid_at = ? WHERE id = ?",
    )
      .bind(now, row.id)
      .run()
    await audit(c.env.DB, key, 'paid', plan.id, `Test payment for ${plan.name}`)
    const updated = { ...row, status: 'paid', paid_at: now }
    return c.json({
      membership: next,
      plan,
      order: orderView(updated),
      receipt: {
        orderId: row.id,
        plan: plan.id,
        planName: plan.name,
        amountUsd: row.amount_cents / 100,
        periodDays: row.period_days,
        paidAt: now,
        renewal: renewsAt,
        notice: TEST_PAYMENT_NOTICE,
      },
      notice: TEST_PAYMENT_NOTICE,
    })
  })

  // Cancel keeps the receipts and the audit rows, and the tier goes back to
  // Free at once so the paid features lock on the next request.
  app.post('/api/membership/cancel', async (c) => {
    const key = keyOf(c.get('player'))
    const now = Date.now()
    const current = await loadMembership(c.env.DB, key, now)
    if (!isPaidTier(current.tier))
      return c.json({ error: 'You are already on the Free plan.' }, 409)
    const next: Membership = {
      tier: 'free',
      status: 'canceled',
      startedAt: current.startedAt,
      renewsAt: current.renewsAt,
      canceledAt: now,
    }
    await writeMembership(c.env.DB, key, next)
    await audit(c.env.DB, key, 'canceled', current.tier, 'Player cancelled the plan')
    return c.json({
      membership: next,
      entitlements: entitlementsFor('free'),
      notice: 'Your plan is cancelled. You are back on Free.',
    })
  })
}

