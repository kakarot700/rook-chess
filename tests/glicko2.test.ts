import { describe, expect, test } from 'bun:test'
import {
  defaultGlicko2,
  glicko2,
  isProvisional,
  isSettled,
  provisionalBand,
  toGlicko2,
  updateGlicko2,
  updatedVolatility,
} from '../src/shared/glicko2'

const paperPlayer = { rating: 1500, deviation: 200, volatility: 0.06, games: 0 }

describe('Glicko-2 known values', () => {
  test('matches the worked example of the Glicko-2 paper', () => {
    // Glickman: 1500/200/0.06 beats 1400/30, loses to 1550/100 and 1700/300.
    const next = updateGlicko2(paperPlayer, [
      { rating: 1400, deviation: 30, score: 1 },
      { rating: 1550, deviation: 100, score: 0 },
      { rating: 1700, deviation: 300, score: 0 },
    ])
    expect(next.rating).toBeGreaterThanOrEqual(1460)
    expect(next.rating).toBeLessThanOrEqual(1468)
    expect(next.deviation).toBeGreaterThanOrEqual(150)
    expect(next.deviation).toBeLessThanOrEqual(154)
    expect(next.volatility).toBeCloseTo(0.06, 3)
    expect(next.games).toBe(3)
  })
  test('one win against an equal new player matches the paper scale', () => {
    const next = updateGlicko2(defaultGlicko2(), [
      { rating: 1500, deviation: 350, score: 1 },
    ])
    expect(next.rating).toBe(1662)
    expect(next.deviation).toBe(290)
  })
  test('volatility update stays near tau bounds', () => {
    const phi = 200 / 173.7178
    const sigma = updatedVolatility(0.06, phi, 1.7789770897239976, -0.4839332609836549)
    expect(sigma).toBeGreaterThan(0.05)
    expect(sigma).toBeLessThan(0.07)
  })
  test('a period with no games only raises the deviation', () => {
    const next = updateGlicko2(
      { rating: 1500, deviation: 50, volatility: 0.06, games: 10 },
      [],
    )
    expect(next.rating).toBe(1500)
    expect(next.deviation).toBe(51)
    expect(next.games).toBe(10)
  })
})

describe('Glicko-2 behaviour', () => {
  test('a win gains more than a draw, and a loss drops', () => {
    const base = defaultGlicko2()
    const win = glicko2(base, base, 1).a
    const draw = glicko2(base, base, 0.5).a
    const loss = glicko2(base, base, 0).a
    expect(win.rating).toBeGreaterThan(draw.rating)
    expect(draw.rating).toBe(1500)
    expect(loss.rating).toBeLessThan(1500)
  })
  test('ten wins against the middle bot teach the level fast, then settle', () => {
    let state = defaultGlicko2()
    for (let i = 0; i < 10; i++)
      state = updateGlicko2(state, [{ rating: 1500, deviation: 60, score: 1 }])
    expect(state.games).toBe(10)
    expect(state.rating).toBeGreaterThan(1800)
    expect(state.deviation).toBeLessThan(350)
    expect(state.deviation).toBeGreaterThanOrEqual(30)
    // The maths converges honestly: a few more games cross into settled.
    for (let i = 0; i < 10; i++)
      state = updateGlicko2(state, [{ rating: state.rating, deviation: 60, score: 0.5 }])
    expect(state.deviation).toBeLessThanOrEqual(110)
  })
  test('old rows read through toGlicko2 with a safe volatility', () => {
    const read = toGlicko2({ rating: 1800, deviation: 120, games: 42 })
    expect(read).toMatchObject({ rating: 1800, deviation: 120, volatility: 0.06, games: 42 })
    const clamped = toGlicko2({ rating: 99999, deviation: 3, games: -1, volatility: 9 })
    expect(clamped.rating).toBe(3500)
    expect(clamped.deviation).toBe(30)
    expect(clamped.volatility).toBeLessThanOrEqual(0.3)
  })
})

describe('provisional band', () => {
  test('RD above 110 is provisional and the band is rating plus or minus twice RD', () => {
    expect(isProvisional({ deviation: 350 })).toBe(true)
    expect(isProvisional({ deviation: 111 })).toBe(true)
    expect(isProvisional({ deviation: 110 })).toBe(false)
    expect(provisionalBand({ rating: 1500, deviation: 350 })).toEqual({ low: 800, high: 2200 })
    expect(isSettled({ deviation: 110 })).toBe(true)
    expect(isSettled({ deviation: 80 })).toBe(true)
    expect(isSettled({ deviation: 111 })).toBe(false)
  })
})
