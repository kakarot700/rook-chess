import { describe, expect, test } from 'bun:test'
import {
  accuracyFromLosses,
  buildReview,
  classifyMove,
  winPercent,
  type RawMove,
} from '../src/shared/review'

function raw(overrides: Partial<RawMove>): RawMove {
  return {
    ply: 1,
    san: 'e4',
    color: 'w',
    uci: 'e2e4',
    cpBefore: 20,
    cpAfter: 20,
    best: 'e2e4',
    bestSan: 'e4',
    book: false,
    sacrifice: false,
    ...overrides,
  }
}

describe('review math', () => {
  test('win probability is symmetric around a level position', () => {
    expect(winPercent(0)).toBe(50)
    expect(winPercent(200)).toBeGreaterThan(65)
    expect(winPercent(200)).toBeLessThan(70)
    expect(winPercent(-200)).toBeLessThan(35)
    expect(winPercent(-200)).toBeGreaterThan(30)
    expect(winPercent(1000)).toBeGreaterThan(95)
    expect(winPercent(1000)).toBeLessThanOrEqual(100)
    expect(winPercent(-1000)).toBeLessThan(5)
    expect(winPercent(-1000)).toBeGreaterThanOrEqual(0)
  })

  test('classification follows the Chess.com-style bands', () => {
    const base = { best: false, before: 50, after: 45, sacrifice: false, missedWin: false }
    expect(classifyMove({ ...base, loss: 3, book: false })).toBe('Good')
    expect(classifyMove({ ...base, loss: 8, book: false })).toBe('Inaccuracy')
    expect(classifyMove({ ...base, loss: 15, book: false })).toBe('Mistake')
    expect(classifyMove({ ...base, loss: 30, book: false })).toBe('Blunder')
    expect(classifyMove({ ...base, loss: 0, book: true })).toBe('Book')
    // A book move is never graded, whatever it cost.
    expect(classifyMove({ ...base, loss: 40, book: true })).toBe('Book')
    expect(
      classifyMove({ ...base, best: true, loss: 0, book: false }),
    ).toBe('Best')
    expect(
      classifyMove({
        ...base,
        best: true,
        loss: 0,
        book: false,
        before: 30,
        after: 90,
      }),
    ).toBe('Great')
    expect(
      classifyMove({
        ...base,
        best: true,
        loss: 0,
        book: false,
        sacrifice: true,
        before: 60,
        after: 80,
      }),
    ).toBe('Brilliant')
    expect(
      classifyMove({
        ...base,
        loss: 20,
        book: false,
        missedWin: true,
        before: 92,
        after: 60,
      }),
    ).toBe('Miss')
  })

  test('accuracy comes from the unrounded average loss', () => {
    expect(accuracyFromLosses([])).toBe(100)
    expect(accuracyFromLosses([0, 0])).toBe(100)
    const exact = 103.1668 * Math.exp(-0.04354 * 10)
    expect(accuracyFromLosses([10, 10, 10])).toBeCloseTo(exact, 10)
    expect(accuracyFromLosses([5, 5, 5])).toBeGreaterThan(
      accuracyFromLosses([30, 30, 30]),
    )
    expect(accuracyFromLosses([40, 50])).toBeGreaterThanOrEqual(0)
    expect(accuracyFromLosses([0, 2])).toBeLessThan(100)
    expect(accuracyFromLosses([0, 2])).toBeGreaterThan(95)
  })
})

describe('review assembly', () => {
  test('a clean game with book moves keeps book out of accuracy', () => {
    const report = buildReview({
      gameId: 'g1',
      depth: 3,
      engine: 'test',
      now: 1000,
      moves: [
        raw({ ply: 1, uci: 'e2e4', best: 'e2e4', book: true, cpBefore: 20, cpAfter: 25 }),
        raw({
          ply: 2,
          san: 'e5',
          color: 'b',
          uci: 'e7e5',
          best: 'e7e5',
          book: true,
          cpBefore: 25,
          cpAfter: 25,
        }),
      ],
    })
    expect(report.moves).toHaveLength(2)
    expect(report.moves[0].classification).toBe('Book')
    expect(report.counts.w.Book).toBe(1)
    expect(report.counts.b.Book).toBe(1)
    expect(report.accuracy).toEqual({ w: 100, b: 100 })
    expect(report.keyMoments).toHaveLength(0)
    expect(report.version).toBe(2)
  })

  test('a blunder is classified, counted per side and stored with centipawn loss', () => {
    const report = buildReview({
      gameId: 'g2',
      depth: 3,
      engine: 'test',
      now: 1000,
      moves: [
        raw({ ply: 1, uci: 'f2f3', best: 'e2e4' }),
        raw({
          ply: 2,
          san: 'g4',
          uci: 'g2g4',
          best: 'g1f3',
          bestSan: 'Nf3',
          cpBefore: 20,
          cpAfter: -700,
        }),
      ],
    })
    const blunder = report.moves[1]
    expect(blunder.loss).toBeGreaterThan(30)
    expect(blunder.cpLoss).toBeGreaterThan(600)
    expect(['Blunder']).toContain(blunder.classification)
    expect(report.counts.w.Blunder).toBe(1)
    expect(report.counts.b.Blunder).toBe(0)
    expect(report.keyMoments[0].ply).toBe(2)
    expect(report.keyMoments[0].bestSan).toBe('Nf3')
    // White gave up points, so White's accuracy is lower than Black's.
    expect(report.accuracy.w).toBeLessThan(report.accuracy.b)
  })

  test('the engine move is kept for a mistake and omitted when the move was best', () => {
    const report = buildReview({
      gameId: 'g3',
      depth: 3,
      engine: 'test',
      now: 1000,
      moves: [
        raw({ ply: 1, uci: 'd2d4', best: 'd2d4' }),
        raw({ ply: 2, san: 'a6', color: 'b', uci: 'a7a6', best: 'e7e5' }),
      ],
    })
    expect(report.moves[0].bestSan).toBe('e4')
    expect(report.moves[1].best).toBe('e7e5')
  })
})
