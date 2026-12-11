import pathlib

p = pathlib.Path('src/worker/index.ts'); s = p.read_text()

# 1) Import Glicko-2 beside the Glicko-1 import.
anchor = "  type RatingState,\n} from '../shared/rating'"
assert anchor in s, 'import anchor'
s = s.replace(anchor, """  type RatingState,
} from '../shared/rating'
import {
  clampDeviation as clampRd,
  clampRating as clampGlickoRating,
  glicko2,
  isProvisional,
  provisionalBand,
  toGlicko2,
  type Glicko2State,
} from '../shared/glicko2'""", 1)

# 2) New tables in the first batch: calibration progress, linked accounts,
#    and Lichess OAuth attempts (the codes are single-use and short-lived).
anchor = """        db.prepare(
          'CREATE INDEX IF NOT EXISTS repertoire_lines_player ON repertoire_lines(player_key, created_at)',
        ),"""
assert anchor in s, 'table anchor'
s = s.replace(anchor, anchor + """
        db.prepare(
          'CREATE TABLE IF NOT EXISTS calibration_progress (player_key TEXT NOT NULL, pool TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0, control TEXT NOT NULL DEFAULT \\'5+0\\', started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (player_key, pool))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS linked_accounts (player_key TEXT PRIMARY KEY, provider TEXT NOT NULL, username TEXT NOT NULL, token TEXT NOT NULL, linked_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS lichess_attempts (state TEXT PRIMARY KEY, player_key TEXT NOT NULL, verifier TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS lichess_attempts_player ON lichess_attempts(player_key, created_at)',
        ),""", 1)

# 3) Widening steps for older databases, run in the existing .then block.
anchor = """          "ALTER TABLE player_profiles ADD COLUMN role TEXT NOT NULL DEFAULT 'player'",
        ])"""
assert anchor in s, 'alter anchor'
s = s.replace(anchor, """          "ALTER TABLE player_profiles ADD COLUMN role TEXT NOT NULL DEFAULT 'player'",
          'ALTER TABLE ratings ADD COLUMN volatility REAL NOT NULL DEFAULT 0.06',
          'ALTER TABLE ratings ADD COLUMN peak INTEGER',
          'ALTER TABLE ratings ADD COLUMN lowest INTEGER',
          'ALTER TABLE rating_history ADD COLUMN deviation REAL',
          'ALTER TABLE games ADD COLUMN calibration INTEGER NOT NULL DEFAULT 0',
        ])""", 1)

p.write_text(s)
print('schema patched')
