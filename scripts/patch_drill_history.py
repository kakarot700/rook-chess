import pathlib
p = pathlib.Path('src/app/RepertoirePanel.tsx'); s = p.read_text()
old = """  const boardHistory = [...drillStartMoves, ...boardMoves]"""
new = """  // `played` already holds the drill-start move for Black (the server appends
  // the whole line prefix when a drill starts), so use it as the history.
  const boardHistory = boardMoves"""
assert old in s; s = s.replace(old, new, 1)
p.write_text(s); print('history fixed')
