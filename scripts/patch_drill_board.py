import pathlib

# Board.tsx: build identity/last-move history from the board start position.
p = pathlib.Path('src/app/Board.tsx'); s = p.read_text()
old1 = """    const board = chess!
    const replay = new Chess(),"""
new1 = """    const board = chess!
    const replay = new Chess(startFen),"""
assert old1 in s; s = s.replace(old1, new1, 1)
old2 = """    if (pgn) {
      const history = new Chess()
      history.loadPgn(pgn)"""
new2 = """    if (pgn) {
      const history = new Chess(startFen)
      history.loadPgn(pgn)"""
assert old2 in s; s = s.replace(old2, new2, 1)
old3 = """    const game = new Chess()
    if (pgn) game.loadPgn(pgn)"""
new3 = """    const game = new Chess(startFen)
    if (pgn) game.loadPgn(pgn)"""
assert old3 in s; s = s.replace(old3, new3, 1)
p.write_text(s); print('Board.tsx patched')

# RepertoirePanel.tsx: pass the drill start position and full line history.
p = pathlib.Path('src/app/RepertoirePanel.tsx'); s = p.read_text()
old = """  const boardMoves = drill ? drill.played : []
  const boardTurn: 'w' | 'b' = drillFen"""
new = """  const boardMoves = drill ? drill.played : []
  // The board starts at the drill position. For Black that is after White's
  // first line move, so the visible history is the line prefix plus the drill
  // moves played so far.
  const drillStartMoves =
    activeLine && activeLine.colour === 'b' ? activeLine.moves.slice(0, 1) : []
  const boardStartFen = drillStartMoves.length ? fenAfter(drillStartMoves) : undefined
  const boardHistory = [...drillStartMoves, ...boardMoves]
  const boardTurn: 'w' | 'b' = drillFen"""
assert old in s; s = s.replace(old, new, 1)
old_b = """            <Board
              fen={drillFen}
              pgn={boardMoves.length ? linePgn(boardMoves) : ''}
              moves={boardMoves}"""
new_b = """            <Board
              fen={drillFen}
              pgn={boardHistory.length ? linePgn(boardHistory, boardStartFen) : ''}
              moves={boardHistory}
              startFen={boardStartFen}"""
assert old_b in s; s = s.replace(old_b, new_b, 1)
old_f = """function linePgn(moves: string[]) {
  const chess = new Chess()
  for (const san of moves) chess.move(san)
  return chess.pgn()
}"""
new_f = """function linePgn(moves: string[], startFen?: string) {
  const chess = new Chess(startFen)
  for (const san of moves) chess.move(san)
  return chess.pgn()
}"""
assert old_f in s; s = s.replace(old_f, new_f, 1)
p.write_text(s); print('RepertoirePanel.tsx patched')
