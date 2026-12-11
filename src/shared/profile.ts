// Profile rules and statistics shared by the worker, the profile panel and the
// tests. Everything here is pure so it can be verified without a database.
import { POOLS, type Pool } from './rating'
import type { Variant } from './game'

export const AVATARS = ['amber', 'jade', 'violet', 'rose', 'sky', 'slate'] as const
export type Avatar = (typeof AVATARS)[number]

export const COUNTRIES = [
  '',
  'AR', 'AU', 'AT', 'BE', 'BR', 'BG', 'CA', 'CL', 'CN', 'CO', 'HR', 'CZ',
  'DK', 'EG', 'EE', 'FI', 'FR', 'GE', 'DE', 'GR', 'HU', 'IN', 'ID', 'IE',
  'IL', 'IT', 'JP', 'KZ', 'KE', 'LV', 'LT', 'MY', 'MX', 'MA', 'NL', 'NZ',
  'NG', 'NO', 'PK', 'PE', 'PH', 'PL', 'PT', 'RO', 'RS', 'SG', 'SK', 'SI',
  'ZA', 'KR', 'ES', 'SE', 'CH', 'TW', 'TH', 'TR', 'UA', 'AE', 'GB', 'US',
  'UY', 'VE', 'VN',
] as const

export type Profile = {
  username: string
  displayName: string
  country: string
  bio: string
  avatar: Avatar
  joinedAt: number
}

export type Outcome = 'win' | 'draw' | 'loss'
export type Bucket = { played: number; wins: number; draws: number; losses: number }

export type PlayedGame = {
  id: string
  at: number
  colour: 'w' | 'b'
  outcome: Outcome
  category: Pool
  variant: Variant
  opening: string | null
  opponent: string
  rated: boolean
  tournament: boolean
  moves: number
}

export type OpeningRecord = Bucket & { name: string; winRate: number }

export type GameStats = {
  played: number
  wins: number
  draws: number
  losses: number
  winRate: number
  colour: { w: Bucket; b: Bucket }
  category: Record<Pool, Bucket>
  variant: Record<Variant, Bucket>
  openings: OpeningRecord[]
  form: Outcome[]
  currentStreak: number
  bestStreak: number
  rated: Bucket
}

export type Achievement = {
  id: string
  name: string
  detail: string
  earned: boolean
}

export function normalizeUsername(raw: unknown) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : ''
}

export function usernameProblem(raw: string): string | null {
  if (!/^[a-z0-9_]{3,20}$/.test(raw))
    return 'Use 3–20 letters, numbers or underscores.'
  if (/^\d+$/.test(raw)) return 'Add at least one letter to the username.'
  if (raw.startsWith('_') || raw.endsWith('_'))
    return 'A username cannot start or end with an underscore.'
  return null
}

export function displayNameProblem(raw: string): string | null {
  const name = raw.trim()
  if (name.length < 2 || name.length > 30)
    return 'A display name needs 2–30 characters.'
  return null
}

export function cleanCountry(raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
  if (!value) return ''
  if (!(COUNTRIES as readonly string[]).includes(value))
    return null
  return value
}

export function cleanAvatar(raw: unknown): Avatar | null {
  return typeof raw === 'string' && (AVATARS as readonly string[]).includes(raw)
    ? (raw as Avatar)
    : null
}

export function emptyBucket(): Bucket {
  return { played: 0, wins: 0, draws: 0, losses: 0 }
}

function add(bucket: Bucket, outcome: Outcome) {
  bucket.played += 1
  if (outcome === 'win') bucket.wins += 1
  else if (outcome === 'draw') bucket.draws += 1
  else bucket.losses += 1
}

function rate(bucket: Bucket) {
  return bucket.played ? Math.round((bucket.wins / bucket.played) * 100) : 0
}

export function outcomeFor(
  result: '1-0' | '0-1' | '½-½' | null,
  colour: 'w' | 'b',
): Outcome {
  if (result === '½-½') return 'draw'
  if (result === '1-0') return colour === 'w' ? 'win' : 'loss'
  return colour === 'b' ? 'win' : 'loss'
}

/** Aggregate a player's finished games into the stats shown on a profile. */
export function summarizeGames(games: PlayedGame[]): GameStats {
  const ordered = [...games].sort((a, b) => a.at - b.at)
  const stats: GameStats = {
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    winRate: 0,
    colour: { w: emptyBucket(), b: emptyBucket() },
    category: Object.fromEntries(POOLS.map((pool) => [pool, emptyBucket()])) as Record<
      Pool,
      Bucket
    >,
    variant: {
      standard: emptyBucket(),
      koth: emptyBucket(),
      threecheck: emptyBucket(),
      chess960: emptyBucket(),
      antichess: emptyBucket(),
      atomic: emptyBucket(),
      horde: emptyBucket(),
      crazyhouse: emptyBucket(),
      racingkings: emptyBucket(),
    },
    openings: [],
    form: [],
    currentStreak: 0,
    bestStreak: 0,
    rated: emptyBucket(),
  }
  const openings = new Map<string, Bucket>()
  let streak = 0
  for (const game of ordered) {
    add(stats, game.outcome)
    add(stats.colour[game.colour], game.outcome)
    add(stats.category[game.category], game.outcome)
    add(stats.variant[game.variant] ?? stats.variant.standard, game.outcome)
    if (game.rated) add(stats.rated, game.outcome)
    const name = game.opening ?? 'Uncommon opening'
    const record = openings.get(name) ?? emptyBucket()
    add(record, game.outcome)
    openings.set(name, record)
    if (game.outcome === 'win') {
      streak += 1
      stats.bestStreak = Math.max(stats.bestStreak, streak)
    } else streak = 0
  }
  stats.winRate = rate(stats)
  stats.form = ordered.slice(-12).map((game) => game.outcome)
  stats.currentStreak = streak
  stats.openings = Array.from(openings, ([name, bucket]) => ({
    name,
    ...bucket,
    winRate: rate(bucket),
  }))
    .sort((a, b) => b.played - a.played || a.name.localeCompare(b.name))
    .slice(0, 8)
  return stats
}

export type AchievementInput = {
  stats: GameStats
  puzzleRating: number
  puzzleStreak: number
  rushBest: number
  tournamentsPlayed: number
  tournamentsWon: number
  followers: number
}

/** Badges derived from totals, so they cannot drift from the underlying rows. */
export function achievementsFor(input: AchievementInput): Achievement[] {
  const { stats } = input
  const badges: Omit<Achievement, 'earned'>[] = [
    { id: 'first-game', name: 'First game', detail: 'Finish one game' },
    { id: 'first-win', name: 'First win', detail: 'Win a game' },
    { id: 'ten-wins', name: 'Ten wins', detail: 'Win 10 games' },
    { id: 'fifty-games', name: 'Regular', detail: 'Finish 50 games' },
    { id: 'tournament-player', name: 'Competitor', detail: 'Join a tournament' },
    { id: 'tournament-champion', name: 'Champion', detail: 'Win a tournament' },
    { id: 'puzzle-1200', name: 'Tactician', detail: 'Reach a 1200 puzzle rating' },
    { id: 'puzzle-streak-10', name: 'On a roll', detail: 'Solve 10 puzzles in a row' },
    { id: 'rush-20', name: 'Rush hour', detail: 'Score 20 in Puzzle Rush' },
    { id: 'followed-5', name: 'Well followed', detail: 'Gain 5 followers' },
  ]
  const earned: Record<string, boolean> = {
    'first-game': stats.played >= 1,
    'first-win': stats.wins >= 1,
    'ten-wins': stats.wins >= 10,
    'fifty-games': stats.played >= 50,
    'tournament-player': input.tournamentsPlayed >= 1,
    'tournament-champion': input.tournamentsWon >= 1,
    'puzzle-1200': input.puzzleRating >= 1200,
    'puzzle-streak-10': input.puzzleStreak >= 10,
    'rush-20': input.rushBest >= 20,
    'followed-5': input.followers >= 5,
  }
  return badges.map((badge) => ({ ...badge, earned: !!earned[badge.id] }))
}
