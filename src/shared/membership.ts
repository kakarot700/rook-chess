// Membership rules shared by the worker and the UI. A tier turns into one set
// of entitlements in one place, so a limit is never checked twice in two ways.

import { FREE_PLAN, PLAN_PERIOD_DAYS, planById, type Plan, type PlanId } from './plans'

export type MembershipStatus = 'none' | 'active' | 'canceled'

export type Membership = {
  tier: PlanId
  status: MembershipStatus
  /** When the current paid period started, or null for Free. */
  startedAt: number | null
  /** When the paid period ends and would renew, or null for Free. */
  renewsAt: number | null
  /** When the player cancelled. The plan runs to `renewsAt`. */
  canceledAt: number | null
}

export type Entitlements = {
  plan: Plan
  tier: PlanId
  premium: boolean
  badge: string | null
  analysisPerDay: number | null
  rushRunsPerDay: number | null
  lessonStartsPerDay: number | null
  /** Depth-4 reviews and the premium board are for paid plans. */
  deepAnalysis: boolean
  premiumPieces: boolean
}

export const FREE_MEMBERSHIP: Membership = {
  tier: 'free',
  status: 'none',
  startedAt: null,
  renewsAt: null,
  canceledAt: null,
}

export function isPaidTier(tier: PlanId): boolean {
  return tier !== 'free'
}

/** Badge text for a tier, or null when the tier gets no badge. */
export function badgeFor(tier: PlanId): string | null {
  return planById(tier)?.badge ?? null
}

/** The single source of truth for what a tier may do. */
export function entitlementsFor(tier: PlanId): Entitlements {
  const plan = planById(tier) ?? FREE_PLAN
  return {
    plan,
    tier: plan.id,
    premium: isPaidTier(plan.id),
    badge: plan.badge,
    analysisPerDay: plan.limits.analysisPerDay,
    rushRunsPerDay: plan.limits.rushRunsPerDay,
    lessonStartsPerDay: plan.limits.lessonStartsPerDay,
    deepAnalysis: isPaidTier(plan.id),
    premiumPieces: isPaidTier(plan.id),
  }
}

/** A stored row can be older or hand-edited; callers get a safe membership. */
export function normalizeMembership(raw: {
  tier?: unknown
  status?: unknown
  started_at?: unknown
  renews_at?: unknown
  canceled_at?: unknown
} | null): Membership {
  if (!raw) return { ...FREE_MEMBERSHIP }
  const plan = planById(raw.tier)
  const canceledAt = Number(raw.canceled_at)
  if (!plan || plan.id === 'free') {
    // A cancelled plan keeps its dates so the page can say what ended and when.
    if (Number.isFinite(canceledAt) && canceledAt > 0)
      return {
        tier: 'free',
        status: 'canceled',
        startedAt: Number.isFinite(Number(raw.started_at))
          ? Number(raw.started_at)
          : null,
        renewsAt: Number.isFinite(Number(raw.renews_at))
          ? Number(raw.renews_at)
          : null,
        canceledAt,
      }
    return { ...FREE_MEMBERSHIP }
  }
  const status: MembershipStatus =
    raw.status === 'active' || raw.status === 'canceled' ? raw.status : 'active'
  const startedAt = Number(raw.started_at)
  const renewsAt = Number(raw.renews_at)
  if (!Number.isFinite(renewsAt) || renewsAt <= 0) return { ...FREE_MEMBERSHIP }
  return {
    tier: plan.id,
    status,
    startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
    renewsAt,
    canceledAt:
      Number.isFinite(Number(raw.canceled_at)) && Number(raw.canceled_at) > 0
        ? Number(raw.canceled_at)
        : null,
  }
}

/** A paid plan that ran past its end date is over, whatever the row says. */
export function settledMembership(membership: Membership, now: number): Membership {
  if (membership.tier === 'free') return membership
  if (membership.renewsAt !== null && membership.renewsAt <= now)
    return { ...FREE_MEMBERSHIP }
  return membership
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000

/**
 * The IST calendar day as YYYY-MM-DD. Daily limits reset at midnight in India,
 * which is what chess.com uses for its own daily counters.
 */
export function istDay(now: number): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10)
}

/** The UTC timestamp of the next IST midnight, used for "resets at" text. */
export function nextIstMidnight(now: number): number {
  const shifted = now + IST_OFFSET_MS
  const dayStart = Math.floor(shifted / 86_400_000) * 86_400_000
  return dayStart + 86_400_000 - IST_OFFSET_MS
}

export type QuotaKind = 'analysis' | 'rush' | 'lesson'

export function quotaLimit(ent: Entitlements, kind: QuotaKind): number | null {
  if (kind === 'analysis') return ent.analysisPerDay
  if (kind === 'rush') return ent.rushRunsPerDay
  return ent.lessonStartsPerDay
}

export const QUOTA_NOUN: Record<QuotaKind, string> = {
  analysis: 'game analyses',
  rush: 'Puzzle Rush runs',
  lesson: 'lesson pages',
}

export function quotaLabel(kind: QuotaKind, limit: number): string {
  return `${limit} free ${QUOTA_NOUN[kind]} a day`
}

/** The message a Free player sees when a daily limit is spent. */
export function quotaMessage(kind: QuotaKind, limit: number, tier: PlanId): string {
  return `You have used your ${limit} ${QUOTA_NOUN[kind]} for today on the ${planById(tier)?.name ?? 'Free'} plan. Open Upgrade for more.`
}

/** The message a Free player sees when calling a paid-only feature. */
export function premiumMessage(feature: string): string {
  return `${feature} is a Gold feature. Open Upgrade to unlock it.`
}

/** Receipt lines are written once and never rewritten by later actions. */
export type Receipt = {
  orderId: string
  plan: PlanId
  planName: string
  amountUsd: number
  periodDays: number
  status: 'pending' | 'paid' | 'canceled'
  createdAt: number
  paidAt: number | null
  testMode: true
}

export const TEST_PAYMENT_NOTICE = 'Test payment — no money is charged.'

export function renewalDateText(at: number | null, language?: string): string {
  if (at === null) return 'No renewal'
  return new Date(at).toLocaleDateString(language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

/** True when a renewal is due in the past — the plan has ended. */
export function periodEnd(startedAt: number): number {
  return startedAt + PLAN_PERIOD_DAYS * 86_400_000
}
