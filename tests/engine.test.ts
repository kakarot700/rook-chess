import { describe, expect, test } from 'bun:test'
import { analyseFen, evaluate, legalMoves, parseFen, perft } from '../src/shared/engine'
import { isBookMove, openingBook } from '../src/shared/book'
import { OPENINGS } from '../src/shared/openings'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const KIWIPETE = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'
const BACK_RANK = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'

describe('engine move generation', () => {
  test('perft matches the known counts from the start position', () => {
    expect(perft(START, 1)).toBe(20)
    expect(perft(START, 2)).toBe(400)
    expect(perft(START, 3)).toBe(8902)
  })
  test('perft matches the known counts from Kiwipete', () => {
    expect(perft(KIWIPETE, 1)).toBe(48)
    expect(perft(KIWIPETE, 2)).toBe(2039)
  })
  test('a pinned piece may not move', () => {
    // The knight on e4 is pinned to the king on e1 by the rook on e7.
    const position = parseFen('4k3/4r3/8/8/4N3/8/8/4K3 w - - 0 1')!
    const moves = legalMoves(position)
    expect(moves.length).toBeGreaterThan(0)
    for (const move of moves) expect(move & 127).not.toBe(0x44)
  })
  test('an illegal FEN is rejected', () => {
    expect(() => analyseFen('not a position', { depth: 2 })).toThrow()
  })
})

describe('engine search', () => {
  test('a mated position scores as a loss for the side to move', () => {
    const mated = analyseFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', {
      depth: 2,
    })
    expect(mated.best).toBeNull()
    expect(mated.cp).toBeLessThan(-10000)
    expect(mated.mate).toBe(0)
  })
  test('finds mate in one and reports it as a mate', () => {
    const result = analyseFen(BACK_RANK, { depth: 3 })
    expect(result.best).toBe('a1a8')
    expect(Math.abs(result.cp)).toBeGreaterThan(10000)
    expect(result.mate).toBe(1)
  })
  test('keeps White ahead when White is a queen up, whoever moves', () => {
    const white = analyseFen('4k3/8/8/8/8/8/8/3QK3 w - - 0 1', { depth: 2 })
    const black = analyseFen('4k3/8/8/8/8/8/8/3QK3 b - - 0 1', { depth: 2 })
    expect(white.cp).toBeGreaterThan(400)
    expect(black.cp).toBeGreaterThan(400)
  })
  test('the static evaluation is symmetric and from White’s point of view', () => {
    const start = parseFen(START)!
    expect(Math.abs(evaluate(start))).toBeLessThan(60)
    const mirror = parseFen('4k3/8/8/8/8/8/8/3QK3 w - - 0 1')!
    expect(evaluate(mirror)).toBeGreaterThan(700)
    expect(evaluate(parseFen('4k3/8/8/8/8/8/8/3qK3 b - - 0 1')!)).toBeLessThan(-700)
  })
  test('the same position and limits give the same answer twice', () => {
    const first = analyseFen(KIWIPETE, { depth: 2 })
    const second = analyseFen(KIWIPETE, { depth: 2 })
    expect(second.cp).toBe(first.cp)
    expect(second.best).toBe(first.best)
    expect(second.pv).toEqual(first.pv)
    expect(second.nodes).toBe(first.nodes)
  })
  test('reports a principal variation that starts with the best move', () => {
    const result = analyseFen('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1', {
      depth: 2,
    })
    expect(result.best).not.toBeNull()
    expect(result.pv[0]).toBe(result.best!)
    expect(result.depth).toBeGreaterThan(0)
    expect(result.nodes).toBeGreaterThan(0)
  })
})

describe('opening book', () => {
  test('the table holds about forty lines', () => {
    expect(OPENINGS.length).toBeGreaterThanOrEqual(40)
    expect(OPENINGS.length).toBeLessThanOrEqual(50)
  })
  test('common opening moves are book and odd first moves are not', () => {
    expect(isBookMove(START, 'e4')).toBe(true)
    expect(isBookMove(START, 'd4')).toBe(true)
    expect(isBookMove(START, 'Nf3')).toBe(true)
    expect(isBookMove(START, 'a3')).toBe(false)
    expect(isBookMove(START, 'h4')).toBe(false)
  })
  test('the book continues past the first move and is keyed by position', () => {
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
    expect(isBookMove(afterE4, 'e5')).toBe(true)
    expect(isBookMove(afterE4, 'c5')).toBe(true)
    expect(isBookMove(afterE4, 'a5')).toBe(false)
    // The same position with other clocks is the same book key.
    expect(isBookMove(afterE4.replace('- 0 1', '- 7 12'), 'e5')).toBe(true)
    expect(openingBook().size).toBeGreaterThan(25)
  })
})
