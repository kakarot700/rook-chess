import { describe, expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { PUZZLES } from '../src/shared/puzzles'
import { rootScores, analyseFen } from '../src/shared/engine'

const MARGIN = 150
const MATE_AT = 90000

function matingMoves(fen: string) {
  const b = new Chess(fen)
  const out: string[] = []
  for (const m of b.moves({ verbose: true })) {
    const c = new Chess(b.fen())
    c.move(m)
    if (c.isCheckmate()) out.push(m.from + m.to + (m.promotion ?? ''))
  }
  return out
}

/** One honest-puzzle proof. Returns '' when good, else why with the id printed by the caller. */
function badReason(p: (typeof PUZZLES)[number]): string {
  let board: Chess
  try {
    board = new Chess(p.fen)
  } catch {
    return 'illegal FEN'
  }
  const sign = board.turn() === 'w' ? 1 : -1
  const first = board.turn()
  if (p.moves.length % 2 !== 1) return 'solution must be odd length (solver moves last)'
  for (let i = 0; i < p.moves.length; i++) {
    const u = p.moves[i]
    let m
    try {
      m = board.move({ from: u.slice(0, 2) as never, to: u.slice(2, 4) as never, promotion: u[4] as never })
    } catch {
      return `illegal solution move ${u} at ply ${i}`
    }
    if (m.color !== (i % 2 === 0 ? first : first === 'w' ? 'b' : 'w'))
      return `move ${u} at ply ${i} by wrong side`
  }
  const isMate = board.isCheckmate()
  const scores = rootScores(p.fen, { depth: 3, nodes: 40000, timeMs: 150 })
  const sol = scores.find((s) => s.uci === p.moves[0])
  if (!sol) return 'first solution move not scored by engine'
  const solScore = sol.cp * sign
  const bestWrong = Math.max(-999999, ...scores.filter((s) => s.uci !== p.moves[0]).map((s) => s.cp * sign))
  const gap = solScore - bestWrong
  if (p.themes.includes('mate in 1')) {
    if (!isMate) return 'mate in 1 line does not end in mate'
    const mm = matingMoves(p.fen)
    if (mm.length !== 1 || mm[0] !== p.moves[0]) return `mate in 1 not unique (${mm.join(',')})`
    return ''
  }
  if (p.themes.includes('mate in 2')) {
    if (!isMate) return 'mate in 2 line does not end in mate'
    const mm = scores.filter((s) => s.cp * sign >= MATE_AT).map((s) => s.uci)
    if (mm.length !== 1 || mm[0] !== p.moves[0]) return `mate in 2 not unique at depth 3 (${mm.join(',')})`
    return ''
  }
  if (p.themes.includes('promotion') && p.moves[0].length < 5) return 'promotion puzzle first move lacks promotion suffix'
  if (solScore >= MATE_AT && bestWrong >= MATE_AT) return 'two mating first moves'
  if (solScore < MATE_AT && gap < MARGIN) return `engine margin ${gap}cp < ${MARGIN}cp`
  if (solScore < 200 && solScore < MATE_AT) return `first move score ${solScore}cp (not winning)`
  if (!isMate && !p.themes.includes('stalemate trick')) {
    const end = analyseFen(board.fen(), { depth: 3, nodes: 40000, timeMs: 150 })
    const es = end.cp * sign
    if (es < 200 && es < MATE_AT) return `end of line only ${es}cp (not winning)`
  }
  return ''
}

describe('puzzle library validity (every puzzle)', () => {
  test('the library has at least 400 puzzles with unique ids', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(400)
    expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(PUZZLES.length)
  })

  test('every required theme has easy, medium and hard entries', () => {
    const required = [
      'mate in 1', 'mate in 2', 'back rank', 'fork', 'pin', 'skewer',
      'discovered attack', 'double check', 'deflection', 'removing the defender',
      'promotion', 'stalemate trick', 'king and pawn', 'rook endings',
    ]
    for (const theme of required) {
      const ps = PUZZLES.filter((p) => p.themes.includes(theme))
      expect(ps.length, `${theme} count`).toBeGreaterThan(0)
      expect(ps.some((p) => p.rating < 1000), `${theme} easy`).toBe(true)
      expect(ps.some((p) => p.rating >= 1000 && p.rating < 1500), `${theme} medium`).toBe(true)
      expect(ps.some((p) => p.rating >= 1500), `${theme} hard`).toBe(true)
    }
  })

  test('FEN legal, solution and opponent replies legal, engine margin clear', () => {
    for (const puzzle of PUZZLES) {
      const why = badReason(puzzle)
      if (why) {
        // Print the first bad puzzle id prominently, then fail on it.
        console.error(`BAD PUZZLE ${puzzle.id}: ${why}`)
      }
      expect(why, `${puzzle.id}`).toBe('')
    }
  }, 600_000)
})
