import pathlib

p = pathlib.Path('src/shared/game.ts'); s = p.read_text()

old = """  // A bot game holds the ladder bot's id. The bot seat is a normal player row
  // (`bot:<id>`), so every other game rule applies unchanged.
  botId: string | null
}"""
new = """  // A bot game holds the ladder bot's id. The bot seat is a normal player row
  // (`bot:<id>`), so every other game rule applies unchanged.
  botId: string | null
  // A calibration game is a rated bot game that counts toward the 10-game
  // rating placement. Defaults to false for games stored before it existed.
  calibration: boolean
}"""
assert old in s; s = s.replace(old, new, 1)

old = """    tournamentId?: string | null
    tournamentRound?: number | null
    botId?: string | null
  },"""
new = """    tournamentId?: string | null
    tournamentRound?: number | null
    botId?: string | null
    calibration?: boolean
  },"""
assert old in s; s = s.replace(old, new, 1)

old = """    tournamentId: options.tournamentId ?? null,
    tournamentRound: options.tournamentRound ?? null,
    botId: options.botId ?? null,
  }"""
new = """    tournamentId: options.tournamentId ?? null,
    tournamentRound: options.tournamentRound ?? null,
    botId: options.botId ?? null,
    calibration: options.calibration ?? false,
  }"""
assert old in s; s = s.replace(old, new, 1)

p.write_text(s)
print('game calibration patched')
