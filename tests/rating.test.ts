import { describe, expect, test } from 'bun:test'
import {
  categoryFor,
  DEFAULT_DEVIATION,
  DEFAULT_RATING,
  glicko,
  validControl,
} from '../src/shared/rating'

const fresh = () => ({
  rating: DEFAULT_RATING,
  deviation: DEFAULT_DEVIATION,
  games: 0,
})

describe('time control categories', () => {
  test('uses base plus 40 increments', () => {
    expect(categoryFor(1, 0)).toBe('bullet')
    expect(categoryFor(2, 0)).toBe('bullet')
    expect(categoryFor(3, 0)).toBe('blitz')
    expect(categoryFor(2, 12)).toBe('rapid')
    expect(categoryFor(10, 0)).toBe('rapid')
    expect(categoryFor(15, 10)).toBe('rapid')
  })
  test('rejects impossible controls', () => {
    expect(validControl(3, 2)).toBe(true)
    expect(validControl(0, 0)).toBe(false)
    expect(validControl(61, 0)).toBe(false)
    expect(validControl(3, -1)).toBe(false)
    expect(validControl(3.5, 0)).toBe(false)
  })
})

describe('glicko', () => {
  test('equal players split a draw evenly', () => {
    const { a, b } = glicko(fresh(), fresh(), 0.5)
    expect(a.rating).toBe(DEFAULT_RATING)
    expect(b.rating).toBe(DEFAULT_RATING)
    expect(a.deviation).toBeLessThan(DEFAULT_DEVIATION)
  })
  test('an upset gains more than a favourite gains by winning', () => {
    const strong = { rating: 2000, deviation: 80, games: 50 }
    const weak = { rating: 1500, deviation: 80, games: 50 }
    const upset = glicko(weak, strong, 1).a.rating - weak.rating
    const expectedWin = glicko(strong, weak, 1).a.rating - strong.rating
    expect(upset).toBeGreaterThan(expectedWin)
    expect(upset).toBeGreaterThan(0)
    expect(expectedWin).toBeGreaterThan(0)
  })
  test('ratings and deviations stay in range after many games', () => {
    let low = fresh()
    let high = fresh()
    for (let i = 0; i < 40; i++) {
      const result = glicko(low, high, 0)
      low = result.a
      high = result.b
    }
    expect(low.rating).toBeGreaterThanOrEqual(100)
    expect(high.rating).toBeLessThanOrEqual(3500)
    expect(low.games).toBe(40)
    expect(low.deviation).toBeGreaterThanOrEqual(45)
    expect(high.deviation).toBeGreaterThanOrEqual(45)
  })
  test('a win scores more than a draw for the same player', () => {
    const win = glicko(fresh(), fresh(), 1).a.rating
    const draw = glicko(fresh(), fresh(), 0.5).a.rating
    expect(win).toBeGreaterThan(draw)
  })
})
