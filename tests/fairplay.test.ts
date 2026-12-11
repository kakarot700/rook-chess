import { describe, expect, test } from 'bun:test'
import {
  COMPLEX_PIECES,
  INSTANT_MS,
  bandFor,
  expectedAccuracy,
  expectedTopShare,
  instantStats,
  longestInstantRun,
  scoreGame,
  shouldFlag,
  shortWinRun,
} from '../src/shared/fairplay'

const now = Date.UTC(2026, 11, 10)
const complex = (count: number) => Array.from({ length: count }, () => COMPLEX_PIECES + 2)

describe('fair-play signals', () => {
  test('instant share counts only moves under one second', () => {
    const times = [200, 400, 300, 5000, 1200, 800]
    const stats = instantStats(times)
    expect(stats.timed).toBe(6)
    expect(stats.instant).toBe(4)
    expect(stats.share).toBeCloseTo(4 / 6, 5)
    expect(instantStats([])).toEqual({ timed: 0, instant: 0, share: 0 })
    expect(instantStats(null).timed).toBe(0)
    expect(INSTANT_MS).toBe(1000)
  })

  test('the instant run counts consecutive fast moves in complex positions only', () => {
    const times = [200, 200, 200, 200, 200, 4000, 200]
    const pieces = [30, 30, 30, 30, 30, 30, 30]
    expect(longestInstantRun(times, pieces)).toBe(5)
    // The same times with a bare board do not count as a complex run.
    const simple = [6, 6, 6, 6, 6, 6, 6]
    expect(longestInstantRun(times, simple)).toBe(0)
    expect(longestInstantRun(null, null)).toBe(0)
  })

  test('the expected top-move share and accuracy rise with rating', () => {
    expect(expectedTopShare(500)).toBeCloseTo(0.35, 2)
    expect(expectedTopShare(2400)).toBeCloseTo(0.78, 1)
    expect(expectedTopShare(2400)).toBeGreaterThan(expectedTopShare(1200))
    expect(expectedAccuracy(500)).toBeLessThan(expectedAccuracy(2400))
    expect(expectedAccuracy(500)).toBeGreaterThan(50)
  })

  test('a fast game trips the move-time signal and nothing else is invented', () => {
    const report = scoreGame({
      times: Array.from({ length: 20 }, () => 250),
      pieceCounts: complex(20),
      topMoveShare: null,
      accuracy: null,
      rating: 1200,
      now,
    })
    const ids = report.signals.map((signal) => signal.id)
    expect(ids).toContain('move-time')
    expect(ids).not.toContain('engine')
    expect(report.score).toBeGreaterThanOrEqual(40)
    expect(report.signals[0].reason).toContain('%')
    expect(report.band).not.toBe('low')
    expect(shouldFlag(report)).toBe(true)
  })

  test('engine agreement is judged against the rating, not a fixed bar', () => {
    const lowRated = scoreGame({
      times: null,
      pieceCounts: null,
      topMoveShare: 0.8,
      accuracy: null,
      rating: 500,
      now,
    })
    const sameShareHighRated = scoreGame({
      times: null,
      pieceCounts: null,
      topMoveShare: 0.8,
      accuracy: null,
      rating: 2500,
      now,
    })
    expect(lowRated.signals.some((signal) => signal.id === 'engine')).toBe(true)
    expect(sameShareHighRated.signals.some((signal) => signal.id === 'engine')).toBe(false)
  })

  test('an accuracy far above the rating band is one signal', () => {
    const report = scoreGame({
      times: null,
      pieceCounts: null,
      topMoveShare: null,
      accuracy: 94,
      rating: 500,
      now,
    })
    expect(report.signals).toHaveLength(1)
    expect(report.signals[0].id).toBe('accuracy')
    expect(report.signals[0].reason).toContain('94')
  })

  test('short wins over higher-rated players in one week count', () => {
    const wins = [
      { opponentRating: 1800, plies: 30, endedAt: now - 1000 },
      { opponentRating: 1750, plies: 24, endedAt: now - 3_600_000 },
      { opponentRating: 1900, plies: 60, endedAt: now - 5_000_000 },
      { opponentRating: 1100, plies: 20, endedAt: now - 5000 },
      { opponentRating: 1800, plies: 20, endedAt: now - 30 * 86_400_000 },
    ]
    expect(shortWinRun(wins, 1000, now)).toBe(2)
  })

  test('every signal can add up, the total caps at 100 and the bands hold', () => {
    const report = scoreGame({
      times: Array.from({ length: 40 }, () => 120),
      pieceCounts: complex(40),
      topMoveShare: 1,
      accuracy: 100,
      rating: 500,
      recentWins: [
        { opponentRating: 1600, plies: 20, endedAt: now },
        { opponentRating: 1700, plies: 22, endedAt: now },
        { opponentRating: 1800, plies: 24, endedAt: now },
      ],
      now,
    })
    expect(report.score).toBe(100)
    expect(report.band).toBe('high')
    expect(report.signals.length).toBeGreaterThanOrEqual(4)
    expect(report.summary.length).toBeGreaterThan(10)
  })

  test('a quiet game stays low and is not flagged', () => {
    const report = scoreGame({
      times: Array.from({ length: 30 }, (_, index) => 1500 + index * 200),
      pieceCounts: complex(30),
      topMoveShare: 0.4,
      accuracy: expectedAccuracy(1600),
      rating: 1600,
      recentWins: [],
      now,
    })
    expect(report.score).toBe(0)
    expect(report.band).toBe('low')
    expect(shouldFlag(report)).toBe(false)
    expect(bandFor(29)).toBe('low')
    expect(bandFor(30)).toBe('watch')
    expect(bandFor(59)).toBe('watch')
    expect(bandFor(60)).toBe('high')
  })
})
