// The plans a player can be on. Every price, limit and promise the app makes
// about memberships comes from this file; the worker and the UI both read it,
// so a plan cannot mean one thing on the server and another in the browser.

export type PlanId = 'free' | 'gold' | 'diamond'

export type PlanLimits = {
  /** Fresh game analyses per IST day. null means no limit. */
  analysisPerDay: number | null
  /** Puzzle Rush runs started per IST day. null means no limit. */
  rushRunsPerDay: number | null
  /** Lesson pages opened per IST day. null means no limit. */
  lessonStartsPerDay: number | null
}

export type Plan = {
  id: PlanId
  name: string
  /** Price in US dollars per month. Free is 0. */
  priceUsd: number
  /** Badge text shown next to the username, or null for Free. */
  badge: string | null
  /** Accent colour used by the plan cards. */
  colour: string
  tagline: string
  limits: PlanLimits
  /** What this plan gives, in short sentences. */
  gives: string[]
}

export const PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    priceUsd: 0,
    badge: null,
    colour: '#6c7263',
    tagline: 'Play, solve and study with a small daily allowance.',
    limits: { analysisPerDay: 2, rushRunsPerDay: 3, lessonStartsPerDay: 8 },
    gives: [
      'Live games, puzzles, tours and watch',
      '2 game analyses a day, at normal depth',
      '3 Puzzle Rush runs a day',
      '8 lesson pages a day',
      'No badge next to your name',
    ],
  },
  {
    id: 'gold',
    name: 'Gold',
    priceUsd: 5,
    badge: 'Gold',
    colour: '#b8862b',
    tagline: 'Unlimited analysis and a badge, for one step up.',
    limits: { analysisPerDay: null, rushRunsPerDay: 25, lessonStartsPerDay: null },
    gives: [
      'Unlimited game analysis, including deep review',
      'Gold badge next to your name in messages, forums and your profile',
      '25 Puzzle Rush runs a day',
      'All lessons, with no daily page limit',
      'The Royal Gold board and Marble pieces',
    ],
  },
  {
    id: 'diamond',
    name: 'Diamond',
    priceUsd: 10,
    badge: 'Diamond',
    colour: '#3f76a8',
    tagline: 'Everything Gold gives, with no daily limits at all.',
    limits: { analysisPerDay: null, rushRunsPerDay: null, lessonStartsPerDay: null },
    gives: [
      'Unlimited game analysis and deep review',
      'Diamond badge next to your name in messages, forums and your profile',
      'Unlimited Puzzle Rush runs',
      'All lessons, with no daily page limit',
      'The Royal Gold board and Marble pieces',
    ],
  },
]

export const PAID_PLANS: Plan[] = PLANS.filter((plan) => plan.id !== 'free')

export const FREE_PLAN: Plan = PLANS[0]

/** Days added to the renewal date when a plan is paid for one period. */
export const PLAN_PERIOD_DAYS = 30

export function planById(id: unknown): Plan | null {
  return PLANS.find((plan) => plan.id === id) ?? null
}

export function isPlanId(id: unknown): id is PlanId {
  return PLANS.some((plan) => plan.id === id)
}

/** $5 → "US$5", $5.5 → "US$5.50". */
export function priceText(plan: Plan): string {
  if (plan.priceUsd === 0) return 'Free'
  const fixed = Number.isInteger(plan.priceUsd)
    ? plan.priceUsd.toFixed(0)
    : plan.priceUsd.toFixed(2)
  return `US$${fixed}`
}

/** Words used for the billing period on the checkout page and receipt. */
export function periodText(): string {
  return '1 month'
}
