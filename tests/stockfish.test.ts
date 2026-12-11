import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { botById, type Bot } from '../src/shared/bot'
import { botMove, engineStatus, resetStockfish } from '../src/worker/stockfish'

// The Ruy Lopez after 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7.
const MIDDLEGAME =
  'r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 6 6'
const MIDDLEGAME_HISTORY = [
  'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7',
]

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
function material(fen: string) {
  const chess = new Chess(fen)
  let score = 0
  for (const row of chess.board())
    for (const piece of row)
      if (piece) score += piece.color === 'w' ? VALUE[piece.type] : -VALUE[piece.type]
  return score
}

async function play(white: Bot, black: Bot, seed: number, plies: number) {
  const chess = new Chess()
  for (let ply = 0; ply < plies; ply++) {
    const bot = chess.turn() === 'w' ? white : black
    const budget = Math.max(15, Math.round(bot.moveTimeMs * 0.35))
    const result = await botMove(chess.fen(), bot, seed * 100 + ply + 1, chess.history(), budget)
    expect(result.source).toBe('stockfish')
    if (!result.move) break
    chess.move({ from: result.move.from, to: result.move.to, promotion: result.move.promotion })
    if (chess.isGameOver()) break
  }
  return material(chess.fen())
}

describe('Stockfish in the worker', () => {
  test('the worker reports the in-process Stockfish build, not the site engine', async () => {
    resetStockfish()
    const status = await engineStatus()
    expect(status.source).toBe('stockfish')
    expect(status.engine).toBe('Stockfish 19 Lite WASM')
    expect(status.detail).toContain('inside the worker')
  }, 30000)

  test('every move comes from Stockfish with the level UCI_Elo and depth cap', async () => {
    const titan = botById('titan')!
    const risks = await botMove(MIDDLEGAME, titan, 7, MIDDLEGAME_HISTORY, 80)
    expect(risks.source).toBe('stockfish')
    expect(risks.origin).toBe('engine')
    expect(risks.move).toBeTruthy()
    let status = await engineStatus()
    expect(status.lastTurn?.uciElo).toBe(2400)
    expect(status.lastTurn?.sentElo).toBe(2400)
    expect(status.lastTurn?.depthCap).toBeNull()
    expect(status.lastTurn?.budgetMs).toBe(80)

    // Stockfish's own Elo floor is 1320, so the 500 bot is clamped there and is
    // weakened by its depth-1 cap and its mistake layer instead.
    const pip = botById('pip')!
    const slip = await botMove(MIDDLEGAME, pip, 3, MIDDLEGAME_HISTORY, 80)
    expect(slip.source).toBe('stockfish')
    status = await engineStatus()
    expect(status.lastTurn?.uciElo).toBe(500)
    expect(status.lastTurn?.sentElo).toBe(1320)
    expect(status.lastTurn?.depthCap).toBe(1)
  }, 60000)

  test('the opening repertoire and the human mistake layer still run', async () => {
    const pip = botById('pip')!
    const book = await botMove(new Chess().fen(), pip, 11, [], 80)
    expect(book.origin).toBe('book')
    expect(book.source).toBe('stockfish')
    const legal = new Chess().moves({ verbose: true })
    const played = legal.find(
      (move) => move.from === book.move?.from && move.to === book.move?.to,
    )
    expect(pip.repertoire).toContain(played?.san)

    const origins = new Set<string>()
    for (let seed = 1; seed <= 12; seed++) {
      const move = await botMove(MIDDLEGAME, pip, seed, MIDDLEGAME_HISTORY, 60)
      origins.add(move.origin)
    }
    expect(origins.has('mistake')).toBe(true)
    // A top bot never takes a deliberate mistake.
    const clean = await botMove(MIDDLEGAME, botById('titan')!, 5, MIDDLEGAME_HISTORY, 60)
    expect(clean.origin).toBe('engine')
  }, 60000)

  test('the higher level wins the match', async () => {
    const pip = botById('pip')!
    const kestrel = botById('kestrel')!
    // Three openings, each played twice with the colours swapped, so White's
    // first-move edge cancels. Measured on this machine: Kestrel won every
    // pair, by +12 pawns or more in total.
    const results: number[] = []
    for (let seed = 1; seed <= 3; seed++) {
      results.push(
        (await play(kestrel, pip, seed, 40)) - (await play(pip, kestrel, seed, 40)),
      )
    }
    const score = results.reduce(
      (sum, diff) => sum + (diff > 1 ? 1 : diff < -1 ? 0 : 0.5),
      0,
    )
    expect(score).toBeGreaterThanOrEqual(2.5)
  }, 120000)
})
