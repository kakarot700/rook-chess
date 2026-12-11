// Tournament rules that are shared by the worker and the tests. Everything is
// derived from immutable inputs (entries, finished games, byes) so standings
// can be recomputed after every read and survive restarts.
import type { Variant } from './game'

export type TournamentFormat = 'arena' | 'swiss' | 'knockout'
export type TournamentStatus = 'upcoming' | 'live' | 'finished'

export type Tournament = {
  id: string
  name: string
  description: string
  format: TournamentFormat
  minutes: number
  increment: number
  variant: Variant
  rounds: number | null
  durationMinutes: number
  rated: boolean
  startsAt: number
  endsAt: number
  startedAt: number | null
  createdAt: number
  createdBy: string
}

export type TournamentEntry = {
  playerKey: string
  name: string
  sub: string | null
  joinedAt: number
}

export type TournamentScore = {
  whiteKey: string
  blackKey: string
  result: '1-0' | '0-1' | '½-½'
}

export type TournamentBye = { playerKey: string; round: number; points: number }

export type Standing = {
  rank: number
  playerKey: string
  name: string
  score: number
  wins: number
  draws: number
  losses: number
  games: number
  byes: number
}

export const TOURNAMENT_DURATIONS = [10, 30, 60] as const
export const SWISS_ROUNDS = [3, 5, 7] as const

/**
 * A tournament is only live after its host starts it. Arenas also end when
 * their window is up, Swiss events when their rounds are done, and a knockout
 * when its last match has a winner (the worker passes `decided`).
 */
export function tournamentStatus(
  tournament: Pick<Tournament, 'format' | 'startsAt' | 'endsAt' | 'rounds' | 'startedAt'>,
  roundsPlayed: number,
  activeGames: number,
  now: number,
  decided = false,
): TournamentStatus {
  if (!tournament.startedAt) return 'upcoming'
  if (tournament.format === 'knockout') return decided ? 'finished' : 'live'
  if (tournament.format === 'swiss') {
    const rounds = tournament.rounds ?? 0
    if (roundsPlayed >= rounds && activeGames === 0 && roundsPlayed > 0)
      return 'finished'
    return now >= tournament.endsAt ? 'finished' : 'live'
  }
  return now >= tournament.endsAt ? 'finished' : 'live'
}

/** 1 / ½ / 0 points for win, draw and loss, matching the app's game results. */
export function standings(
  entries: TournamentEntry[],
  results: TournamentScore[],
  byes: TournamentBye[] = [],
): Standing[] {
  const table = new Map<string, Standing>()
  for (const entry of entries)
    table.set(entry.playerKey, {
      rank: 0,
      playerKey: entry.playerKey,
      name: entry.name,
      score: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      games: 0,
      byes: 0,
    })
  const credit = (key: string, points: number, kind: 'win' | 'draw' | 'loss') => {
    const row = table.get(key)
    if (!row) return
    row.score += points
    row.games += 1
    if (kind === 'win') row.wins += 1
    else if (kind === 'draw') row.draws += 1
    else row.losses += 1
  }
  for (const result of results) {
    if (result.result === '½-½') {
      credit(result.whiteKey, 0.5, 'draw')
      credit(result.blackKey, 0.5, 'draw')
      continue
    }
    const whiteWon = result.result === '1-0'
    credit(result.whiteKey, whiteWon ? 1 : 0, whiteWon ? 'win' : 'loss')
    credit(result.blackKey, whiteWon ? 0 : 1, whiteWon ? 'loss' : 'win')
  }
  for (const bye of byes) {
    const row = table.get(bye.playerKey)
    if (!row) continue
    row.score += bye.points
    row.byes += 1
  }
  return Array.from(table.values())
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.wins - a.wins ||
        a.name.localeCompare(b.name),
    )
    .map((row, index) => ({ ...row, rank: index + 1 }))
}

export function winnerOf(rows: Standing[]) {
  const leader = rows[0]
  if (!leader || leader.score <= 0) return null
  return leader
}

const pairKey = (a: string, b: string) => [a, b].sort().join('|')

/** Every unordered matchup already played or in progress in a tournament. */
export function playedPairs(
  results: { whiteKey: string; blackKey: string }[],
) {
  return new Set(results.map((game) => pairKey(game.whiteKey, game.blackKey)))
}

/**
 * Swiss pairing for one round: highest scores first, skip opponents already
 * played when another option exists, and give one bye when the field is odd.
 * Colours alternate by board and round so nobody gets white every time.
 */
export function swissPairings(
  players: { playerKey: string; name: string; score: number; joinedAt: number }[],
  played: Set<string>,
  round: number,
) {
  const order = [...players].sort(
    (a, b) =>
      b.score - a.score ||
      a.joinedAt - b.joinedAt ||
      a.name.localeCompare(b.name),
  )
  const used = new Set<string>()
  const pairs: { white: string; black: string }[] = []
  for (let index = 0; index < order.length; index++) {
    const first = order[index]
    if (used.has(first.playerKey)) continue
    let opponent: (typeof order)[number] | null = null
    for (const candidate of order) {
      if (candidate.playerKey === first.playerKey) continue
      if (used.has(candidate.playerKey)) continue
      if (!played.has(pairKey(first.playerKey, candidate.playerKey))) {
        opponent = candidate
        break
      }
    }
    // A repeat is better than dropping a player when the field is too small.
    if (!opponent)
      opponent =
        order.find(
          (entry) =>
            entry.playerKey !== first.playerKey && !used.has(entry.playerKey),
        ) ?? null
    // No opponent at all: this player receives the bye instead.
    if (!opponent) continue
    used.add(first.playerKey)
    used.add(opponent.playerKey)
    const firstIsWhite = (pairs.length + round) % 2 === 0
    pairs.push(
      firstIsWhite
        ? { white: first.playerKey, black: opponent.playerKey }
        : { white: opponent.playerKey, black: first.playerKey },
    )
  }
  const bye = order.find((entry) => !used.has(entry.playerKey))?.playerKey ?? null
  return { pairs, bye }
}

export type BracketEntrant = { playerKey: string; name: string }
export type BracketPairing = {
  aKey: string
  aName: string
  bKey: string | null
  bName: string | null
}
export type BracketMatch = {
  round: number
  slot: number
  aKey: string | null
  aName: string | null
  bKey: string | null
  bName: string | null
  winnerKey: string | null
  gameId: string | null
}

/**
 * Knockout seeding: seed 1 meets the lowest seed, so byes go to the top seeds
 * when the field is not a power of two. Entrants are seeded by join order.
 */
export function firstKnockoutRound(seeds: BracketEntrant[]): BracketPairing[] {
  if (seeds.length < 2) return []
  let size = 2
  while (size < seeds.length) size *= 2
  const pairs: BracketPairing[] = []
  for (let index = 0; index < size / 2; index++) {
    const a = seeds[index]
    if (!a) continue
    const b = seeds[size - 1 - index] ?? null
    pairs.push({
      aKey: a.playerKey,
      aName: a.name,
      bKey: b?.playerKey ?? null,
      bName: b?.name ?? null,
    })
  }
  return pairs
}

/** Next knockout round: winners meet in seed order, odd field gives one bye. */
export function nextKnockoutRound(winners: BracketEntrant[]): BracketPairing[] {
  const pairs: BracketPairing[] = []
  for (let index = 0; index + 1 < winners.length; index += 2) {
    const a = winners[index],
      b = winners[index + 1]
    pairs.push({ aKey: a.playerKey, aName: a.name, bKey: b.playerKey, bName: b.name })
  }
  if (winners.length % 2 === 1) {
    const last = winners[winners.length - 1]
    pairs.push({ aKey: last.playerKey, aName: last.name, bKey: null, bName: null })
  }
  return pairs
}

/** The final winner, once the last round holds one decided match. */
export function knockoutChampion(matches: BracketMatch[]) {
  if (!matches.length) return null
  const lastRound = Math.max(...matches.map((match) => match.round))
  const final = matches.filter((match) => match.round === lastRound)
  if (final.length !== 1) return null
  return final[0].winnerKey
}

/** Closest-score opponent for an arena pairing, falling back to the queue order. */
export function arenaOpponent<T extends { score: number; createdAt: number }>(
  candidates: T[],
  score: number,
) {
  return (
    [...candidates].sort(
      (a, b) =>
        Math.abs(a.score - score) - Math.abs(b.score - score) ||
        a.createdAt - b.createdAt,
    )[0] ?? null
  )
}
