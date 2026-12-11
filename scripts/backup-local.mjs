// Local data backup/export for the Rook app.
//
// The worker creates its schema on first request (CREATE TABLE IF NOT EXISTS
// in src/worker/index.ts), so there is no migration folder to run: a fresh
// local database is complete as soon as the app has served one request.
//
// This script exports every table of the LOCAL wrangler D1 database to a
// timestamped JSON file under backups/. It never touches a remote database.
//
//   bun run backup            (or: bun scripts/backup-local.mjs)
//
// Restore into a fresh local database with:
//   bunx wrangler d1 execute chess --local --file backups/<file>.sql
// (the export also writes a .sql twin with INSERT statements).
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const TABLES = [
  'players',
  'games',
  'profiles',
  'ratings',
  'queue',
  'rated_games',
  'chat_messages',
  'puzzle_stats',
  'puzzle_attempts',
  'rush_scores',
  'rush_runs',
  'lesson_progress',
  'game_analyses',
  'tournaments',
  'tournament_matches',
  'tournament_entries',
  'tournament_queue',
  'tournament_byes',
  'tournament_rounds',
  'player_profiles',
  'follows',
  'rating_history',
  'challenges',
  'friendships',
  'notifications',
  'direct_messages',
  'player_blocks',
  'player_reports',
  'forum_topics',
  'forum_replies',
  'player_settings',
  'clubs',
  'club_members',
  'club_posts',
  'club_matches',
  'club_leagues',
  'club_league_clubs',
  'club_league_standings',
  'club_vote_games',
  'club_vote_ballots',
]

function runWrangler(sql) {
  const out = execFileSync(
    'bunx',
    [
      'wrangler',
      'd1',
      'execute',
      'chess',
      '--local',
      '--json',
      `--command=${sql}`,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const parsed = JSON.parse(out)
  const first = Array.isArray(parsed) ? parsed[0] : parsed
  return first?.results ?? []
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const dir = join(process.cwd(), 'backups')
mkdirSync(dir, { recursive: true })

const dump = { exportedAt: new Date().toISOString(), tables: {} }
const sqlLines = ['-- Rook local backup. Restore with:', '--   bunx wrangler d1 execute chess --local --file <this file>', '']
let totalRows = 0

for (const table of TABLES) {
  let rows
  try {
    rows = runWrangler(`SELECT * FROM ${table}`)
  } catch {
    console.warn(`skip ${table} (table not created yet — start the app once)`)
    continue
  }
  dump.tables[table] = rows
  totalRows += rows.length
  if (rows.length) {
    const cols = Object.keys(rows[0])
    for (const row of rows) {
      const values = cols
        .map((col) => {
          const value = row[col]
          if (value === null || value === undefined) return 'NULL'
          if (typeof value === 'number') return String(value)
          return `'${String(value).replace(/'/g, "''")}'`
        })
        .join(', ')
      sqlLines.push(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${values});`)
    }
  }
  console.log(`${table}: ${rows.length} rows`)
}

const jsonPath = join(dir, `rook-backup-${stamp}.json`)
const sqlPath = join(dir, `rook-backup-${stamp}.sql`)
writeFileSync(jsonPath, JSON.stringify(dump, null, 2))
writeFileSync(sqlPath, `${sqlLines.join('\n')}\n`)
console.log(`\nWrote ${jsonPath}`)
console.log(`Wrote ${sqlPath}`)
console.log(`Total rows: ${totalRows}`)
