import pathlib
p = pathlib.Path('tests/analysis.test.ts'); s = p.read_text()
anchor = """  test('rejects a bad FEN and a missing FEN', async () => {"""
block = """  test('PGN import checks a whole game on the server and returns it ready to analyse', async () => {
    const player = await guest()
    const pgn = '[Event "Test"]\\n[Site "Rook"]\\n\\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *'
    const res = await api('/api/analysis/import', 'POST', { pgn }, player.cookie)
    expect(res.status).toBe(200)
    expect(res.body.moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'])
    expect(res.body.startFen).toContain('w KQkq')
    expect(res.body.fen).toBeTruthy()
    expect(res.body.pgn).toContain('Bb5')

    // A FEN header sets the start position.
    const fenPgn = '[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]\\n\\n1. Nf3 d6 *'
    const fenRes = await api('/api/analysis/import', 'POST', { pgn: fenPgn }, player.cookie)
    expect(fenRes.status).toBe(200)
    expect(fenRes.body.moves).toEqual(['Nf3', 'd6'])
    expect(fenRes.body.startFen).toContain('4p3')
  })

  test('PGN import refuses empty, illegal and over-long games', async () => {
    const player = await guest()
    expect((await api('/api/analysis/import', 'POST', { pgn: '   ' }, player.cookie)).status).toBe(400)
    expect((await api('/api/analysis/import', 'POST', {}, player.cookie)).status).toBe(400)
    expect(
      (await api('/api/analysis/import', 'POST', { pgn: '1. e4 Qh5 2. Bc4' }, player.cookie))
        .status,
    ).toBe(400)
    expect(
      (await api('/api/analysis/import', 'POST', { pgn: '[Event "Empty"]\\n\\n*' }, player.cookie))
        .status,
    ).toBe(400)
    const long = '1. Nf3 Nf6 '.repeat(220).trim()
    expect(
      (await api('/api/analysis/import', 'POST', { pgn: long }, player.cookie)).status,
    ).toBe(400)
  })

"""
assert anchor in s
s = s.replace(anchor, block + anchor, 1)
p.write_text(s)
print('import tests added')
