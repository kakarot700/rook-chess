import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import {
  countChecks,
  DAILY_CONTROLS,
  moveGame,
  newGame,
  type Game,
} from '../src/shared/game'
import { OPENINGS, bookMoves, openingFor } from '../src/shared/openings'
import { LESSONS } from '../src/shared/lessons'
import { PUZZLES, puzzleById } from '../src/shared/puzzles'
import { RUSH_MODES, rushMode } from '../src/shared/rush'

const player = { id: 'white-player', name: 'White', sub: null }
const opponent = { id: 'black-player', name: 'Black', sub: null }

function playing(overrides: Partial<Game> = {}): Game {
  const game = newGame(
    player,
    { minutes: 10, increment: 0, public: false, color: 'w' },
    Date.now(),
  )
  return {
    ...game,
    black: opponent,
    status: 'playing',
    tickAt: Date.now(),
    ...overrides,
  }
}

describe('daily chess', () => {
  test('daily games reserve a day-scale clock and the daily pool', () => {
    const game = newGame(
      player,
      { minutes: 10, increment: 0, public: true, color: 'w', days: 3 },
      1000,
    )
    expect(game.days).toBe(3)
    expect(game.minutes).toBe(0)
    expect(game.pool).toBe('daily')
    expect(game.whiteMs).toBe(3 * 86400000)
    expect(game.blackMs).toBe(3 * 86400000)
    expect(DAILY_CONTROLS).toEqual([1, 3, 7])
  })

  test('each daily move refills the mover’s bank by the per-move allowance', () => {
    const game = playing({
      days: 3,
      minutes: 0,
      pool: 'daily',
      whiteMs: 3 * 86400000,
      blackMs: 3 * 86400000,
    })
    const now = game.tickAt + 5000
    const next = moveGame(game, player.id, 'e2', 'e4', undefined, now)
    expect(next.days).toBe(3)
    // The mover's clock resets to the full per-move allowance; the opponent's
    // clock only starts once it is their turn.
    expect(next.whiteMs).toBe(3 * 86400000)
    expect(next.blackMs).toBe(3 * 86400000)
    expect(next.moves).toEqual(['e4'])
    const reply = moveGame(next, opponent.id, 'e7', 'e5', undefined, now + 5000)
    expect(reply.blackMs).toBe(3 * 86400000)
    expect(reply.whiteMs).toBe(3 * 86400000)
  })

  test('only the three supported daily controls are accepted', () => {
    expect(() =>
      newGame(
        player,
        { minutes: 0, increment: 0, public: false, color: 'w', days: 5 },
        1000,
      ),
    ).toThrow()
  })
})

describe('variants', () => {
  test('king of the hill ends the game when a king reaches the centre', () => {
    const game = playing({
      variant: 'koth',
      fen: '7k/8/8/8/8/2K5/8/8 w - - 0 1',
    })
    const next = moveGame(game, player.id, 'c3', 'd4', undefined, Date.now())
    expect(next.status).toBe('finished')
    expect(next.result).toBe('1-0')
    expect(next.reason).toBe('King of the Hill')
  })

  test('three-check counts checks and finishes on the third', () => {
    const game = playing({
      variant: 'threecheck',
      fen: '7k/8/8/8/8/8/6K1/R7 w - - 0 1',
    })
    let next = moveGame(game, player.id, 'a1', 'a8', undefined, Date.now())
    expect(next.checks.w).toBe(1)
    next = moveGame(next, opponent.id, 'h8', 'h7', undefined, Date.now())
    next = moveGame(next, player.id, 'a8', 'a7', undefined, Date.now())
    expect(next.checks.w).toBe(2)
    next = moveGame(next, opponent.id, 'h7', 'h8', undefined, Date.now())
    next = moveGame(next, player.id, 'a7', 'a8', undefined, Date.now())
    expect(next.checks.w).toBe(3)
    expect(next.status).toBe('finished')
    expect(next.reason).toBe('Three checks')
    expect(next.result).toBe('1-0')
  })

  test('countChecks replays a game', () => {
    const chess = new Chess()
    for (const move of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6'])
      chess.move(move)
    chess.move('Qxf7')
    expect(countChecks(chess.history())).toEqual({ w: 1, b: 0 })
  })
})

describe('opening book', () => {
  test('every line is legal from the start position', () => {
    for (const line of OPENINGS) {
      const chess = new Chess()
      for (const san of line.moves) expect(() => chess.move(san)).not.toThrow()
    }
  })

  test('looks up the deepest matching line and its continuations', () => {
    expect(openingFor(['e4', 'c5'])?.name).toBe('Sicilian Defence')
    expect(openingFor(['e4', 'c5', 'Nf3', 'd6', 'd4'])?.name).toBe(
      'Open Sicilian',
    )
    expect(openingFor([])).toBeNull()
    expect(bookMoves(['e4', 'e5']).map((entry) => entry.move)).toContain('Nf3')
    expect(bookMoves(['e4', 'e5', 'Nf3', 'Nc6']).map((entry) => entry.move)).toEqual(
      expect.arrayContaining(['Bb5', 'Bc4', 'd4']),
    )
  })

  test('book continuations are legal on the board', () => {
    const chess = new Chess()
    chess.move('e4')
    chess.move('e5')
    for (const entry of bookMoves(['e4', 'e5'])) {
      const probe = new Chess(chess.fen())
      expect(() => probe.move(entry.move)).not.toThrow()
    }
  })
})

describe('lessons and rush', () => {
  test('lesson steps point at real, tested positions', () => {
    const ids = new Set(PUZZLES.map((puzzle) => puzzle.id))
    for (const lesson of LESSONS) {
      expect(lesson.steps.length).toBeGreaterThan(1)
      expect(new Set(LESSONS.map((entry) => entry.id)).size).toBe(LESSONS.length)
      for (const step of lesson.steps) {
        expect(step.text.length).toBeGreaterThan(10)
        if (step.puzzleId) expect(ids.has(step.puzzleId)).toBe(true)
      }
    }
  })

  test('lesson practice positions are playable to the end', () => {
    for (const lesson of LESSONS) {
      for (const step of lesson.steps) {
        if (!step.puzzleId) continue
        const puzzle = puzzleById(step.puzzleId)!
        const chess = new Chess(puzzle.fen)
        for (const uci of puzzle.moves)
          chess.move({
            from: uci.slice(0, 2) as never,
            to: uci.slice(2, 4) as never,
            promotion: uci[4],
          })
      }
    }
  })

  test('rush modes resolve by id', () => {
    expect(rushMode('3')?.seconds).toBe(180)
    expect(rushMode('survival')?.seconds).toBe(0)
    expect(rushMode('nope')).toBeNull()
    expect(RUSH_MODES.length).toBe(3)
  })
})
