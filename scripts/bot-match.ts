// Automated bot-vs-bot match matrix on the real Stockfish in src/worker/stockfish.ts.
//
//   bun scripts/bot-match.ts [games] [plies] [budgetScale]
//
// Each pair plays an even number of games with the colours swapped. Games are
// adjudicated by material: +1 point for a win of 1 pawn or more, 0.5 for less.
// The stronger bot must score clearly more than half.
import { Chess } from 'chess.js'
import { botById, type Bot } from '../src/shared/bot'
import { botMove, engineStatus } from '../src/worker/stockfish'

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const games = Number(process.argv[2] ?? 3)
const plies = Number(process.argv[3] ?? 44)
const scale = Number(process.argv[4] ?? 0.35)

function material(fen: string) {
  const chess = new Chess(fen)
  let score = 0
  for (const row of chess.board())
    for (const piece of row)
      if (piece) score += piece.color === 'w' ? VALUE[piece.type] : -VALUE[piece.type]
  return score
}

async function play(white: Bot, black: Bot, seed: number) {
  const chess = new Chess()
  for (let ply = 0; ply < plies; ply++) {
    const bot = chess.turn() === 'w' ? white : black
    const budget = Math.max(15, Math.round(bot.moveTimeMs * scale))
    const result = await botMove(chess.fen(), bot, seed * 100 + ply + 1, chess.history(), budget)
    if (!result.move) break
    chess.move({ from: result.move.from, to: result.move.to, promotion: result.move.promotion })
    if (chess.isGameOver()) break
  }
  return material(chess.fen())
}

// Each seed is played twice with the colours swapped, so White's first-move
// edge cancels and the result shows the level difference instead.
async function pair(lowId: string, highId: string) {
  const low = botById(lowId)!
  const high = botById(highId)!
  let score = 0
  const detail: string[] = []
  for (let index = 0; index < games; index++) {
    const seed = index + 1
    const diff =
      (await play(high, low, seed)) - (await play(low, high, seed))
    score += diff > 1 ? 1 : diff < -1 ? 0 : 0.5
    detail.push(`${diff >= 0 ? '+' : ''}${diff}`)
  }
  return { high, low, score, detail }
}

const status = await engineStatus()
console.log(`engine: ${status.source} (${status.engine ?? 'none'})`)
console.log(
  `matrix: ${games} colour-paired openings (2 games each), ${plies} plies, budget scale ${scale}`,
)
for (const [low, high] of [
  ['pip', 'sage'],
  ['sage', 'kestrel'],
  ['kestrel', 'titan'],
  ['pip', 'titan'],
] as const) {
  const result = await pair(low, high)
  console.log(
    `${result.high.name} (${result.high.rating}) vs ${result.low.name} (${result.low.rating}): ${result.score} / ${games}  [${result.detail.join(' ')}]`,
  )
}
