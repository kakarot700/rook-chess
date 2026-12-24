import { Hono } from 'hono'
import {
  createFreebuffAuth,
  isSameOriginRequest,
  type FreebuffAuth,
} from '@freebuff/auth'
import { getCookie, setCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
// No compress() middleware: Cloudflare compresses API responses at the edge
// by default, and hono/compress broke JSON parsing in the dev preview.
import {
  actorFor,
  GameError,
  finish,
  joinGame,
  moveGame,
  newGame,
  publicGame,
  remaining,
  seatFor,
  START_FEN,
  settleClock,
  undoMoves,
  type Game,
  type Player,
} from '../shared/game'
import {
  DEFAULT_DEVIATION,
  DEFAULT_RATING,
  POOLS,
  categoryFor,
  validControl,
  type Pool,
} from '../shared/rating'
import {
  glicko2,
  isProvisional,
  provisionalBand,
  toGlicko2,
  updateGlicko2,
  type Glicko2State,
} from '../shared/glicko2'
import {
  PUZZLES,
  PUZZLE_DIFFICULTIES,
  PUZZLE_THEMES,
  checkPuzzleMove,
  dailyPuzzle,
  difficultyById,
  hintFor,
  initialPuzzleStats,
  nextPuzzle,
  puzzleById,
  puzzleView,
  rateAttempt,
  rushQueue,
  solutionSan,
  themeById,
  type Puzzle,
  type PuzzleStats,
} from '../shared/puzzles'
import { rushMode, type RushMode } from '../shared/rush'
import { LESSONS, LESSON_CHAPTERS, lessonById, type Lesson } from '../shared/lessons'
import { DAILY_CONTROLS, type Variant } from '../shared/game'
import {
  arenaOpponent,
  firstKnockoutRound,
  knockoutChampion,
  nextKnockoutRound,
  playedPairs,
  standings,
  swissPairings,
  tournamentStatus,
  winnerOf,
  type BracketEntrant,
  type BracketMatch,
  type Tournament,
  type TournamentEntry,
  type TournamentFormat,
  type TournamentScore,
} from '../shared/tournaments'
import {
  achievementsFor,
  cleanAvatar,
  cleanCountry,
  displayNameProblem,
  normalizeUsername,
  outcomeFor,
  summarizeGames,
  usernameProblem,
  type PlayedGame,
  type Profile,
} from '../shared/profile'
import {
  DEFAULT_PREFERENCES,
  normalizeStoredPreferences,
  validatePreferences,
} from '../shared/settings'
import { quotaMessage } from '../shared/membership'
import {
  I18N_SCHEMA,
  registerI18nRoutes,
} from './i18n-routes'
import {
  MODERATION_SCHEMA,
  liveRestriction,
  registerModerationRoutes,
  restrictionText,
} from './moderation-routes'
import { FAIRPLAY_SCHEMA, registerFairplayRoutes } from './fairplay-routes'
import { RATING_SCHEMA, registerRatingRoutes } from './rating-routes'
import {
  MEMBERSHIP_SCHEMA,
  badgesFor,
  entitlementsForAccount,
  registerMembershipRoutes,
  useQuota,
} from './membership-routes'
import { explorerNode, openingFor } from '../shared/openings'
import {
  MAX_LINE_NAME,
  MAX_REPERTOIRE_LINES,
  cleanLineMoves,
  drillPlan,
  drillScore,
  drillStart,
  gradeDrillMove,
  type RepertoireColour,
} from '../shared/repertoire'
import { MASTER_GAMES, masterGameById, masterGamesFor } from '../shared/masters'
import { analyseFen, type EngineResult } from '../shared/engine'
import { isBookMove, sanForUci } from '../shared/book'
import { buildReview, type GameReview, type RawMove } from '../shared/review'
import {
  BOTS,
  BOT_TIERS,
  botById,
  botPlayer,
  evaluateFen,
  openingChoice,
  tuneLevel,
} from '../shared/bot'
import { botMove as engineBotMove, engineStatus } from './stockfish'
import { Chess } from 'chess.js'
import {
  createRealtimeTicket,
  publishRealtime,
  RookRealtime,
} from './realtime'
import {
  ACCOUNTS_SCHEMA,
  accountCookieName,
  accountForToken,
  playerForAccount,
  registerAccountRoutes,
} from './accounts'

export { RookRealtime }

type Env = {
  ASSETS: Fetcher
  DB: D1Database
  REALTIME?: DurableObjectNamespace
  FREEBUFF_CLIENT_ID?: string
  FREEBUFF_ISSUER?: string
  MODERATOR_USERNAMES?: string
  APP_ORIGIN: string
  LICHESS_FETCH?: typeof fetch
  LICHESS_REDIRECT_URI?: string
}
type Context = { Bindings: Env; Variables: { player: Player } }
let cached: { key: string; auth: FreebuffAuth } | undefined
function authFor(env: Env) {
  if (!env.FREEBUFF_CLIENT_ID) return null
  const key = `${env.FREEBUFF_CLIENT_ID}|${env.FREEBUFF_ISSUER}|${env.APP_ORIGIN}`
  if (cached?.key !== key)
    cached = {
      key,
      auth: createFreebuffAuth({
        clientId: env.FREEBUFF_CLIENT_ID,
        issuer: env.FREEBUFF_ISSUER,
        baseUrl: env.APP_ORIGIN,
        allowInsecureLocalhost: env.APP_ORIGIN.startsWith('http://127.0.0.1:'),
      }),
    }
  return cached.auth
}
const initialized = new WeakMap<D1Database, Promise<unknown>>()
function initialize(db: D1Database) {
  let pending = initialized.get(db)
  if (!pending) {
    pending = db
      .batch([
        db.prepare(
          'CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, expires_at INTEGER NOT NULL, last_create INTEGER NOT NULL DEFAULT 0)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL, public INTEGER NOT NULL, white_id TEXT, black_id TEXT, white_sub TEXT, black_sub TEXT, created_at INTEGER NOT NULL, state TEXT NOT NULL, tournament_id TEXT, tournament_round INTEGER)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS games_lobby ON games(status, public, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS games_white ON games(white_id, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS games_black ON games(black_id, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS games_white_sub ON games(white_sub, status, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS games_black_sub ON games(black_sub, status, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS profiles (sub TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS ratings (sub TEXT NOT NULL, pool TEXT NOT NULL, rating REAL NOT NULL, deviation REAL NOT NULL, games INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (sub, pool))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS queue (id TEXT PRIMARY KEY, sub TEXT, player_id TEXT NOT NULL, name TEXT NOT NULL, pool TEXT NOT NULL, rating REAL NOT NULL, deviation REAL NOT NULL, rated INTEGER NOT NULL, minutes INTEGER NOT NULL, increment INTEGER NOT NULL, created_at INTEGER NOT NULL, game_id TEXT)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS queue_pool ON queue(pool, rated, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS rated_games (game_id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS chat_messages (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS chat_messages_game ON chat_messages(game_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS puzzle_stats (player_key TEXT PRIMARY KEY, rating REAL NOT NULL, solved INTEGER NOT NULL, attempted INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS puzzle_attempts (player_key TEXT NOT NULL, puzzle_id TEXT NOT NULL, solved INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (player_key, puzzle_id))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS rush_scores (player_key TEXT NOT NULL, mode TEXT NOT NULL, name TEXT NOT NULL, best INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (player_key, mode))',
        ),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS rush_runs (id TEXT PRIMARY KEY, player_key TEXT NOT NULL, mode TEXT NOT NULL, name TEXT NOT NULL, puzzle_id TEXT, ply INTEGER NOT NULL, score INTEGER NOT NULL, strikes INTEGER NOT NULL, solved_ids TEXT NOT NULL, remaining TEXT NOT NULL, started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, status TEXT NOT NULL, finished_at INTEGER)",
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS rush_runs_player ON rush_runs(player_key, status)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS lesson_progress (player_key TEXT NOT NULL, lesson_id TEXT NOT NULL, step INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (player_key, lesson_id))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS game_analyses (game_id TEXT PRIMARY KEY, owner_key TEXT NOT NULL, engine TEXT NOT NULL, depth INTEGER NOT NULL, report TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS game_analyses_owner ON game_analyses(owner_key, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS tournaments (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT \'\', format TEXT NOT NULL, minutes INTEGER NOT NULL, increment INTEGER NOT NULL, variant TEXT NOT NULL, rounds INTEGER, duration_minutes INTEGER NOT NULL, rated INTEGER NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, started_at INTEGER, created_at INTEGER NOT NULL, created_by TEXT NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS tournament_matches (tournament_id TEXT NOT NULL, round INTEGER NOT NULL, slot INTEGER NOT NULL, a_key TEXT NOT NULL, a_name TEXT NOT NULL, b_key TEXT, b_name TEXT, game_id TEXT, winner_key TEXT, replays INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tournament_id, round, slot))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS tournament_entries (tournament_id TEXT NOT NULL, player_key TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL, sub TEXT, joined_at INTEGER NOT NULL, PRIMARY KEY (tournament_id, player_key))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS tournament_queue (tournament_id TEXT NOT NULL, player_key TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL, sub TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (tournament_id, player_key))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS tournament_byes (tournament_id TEXT NOT NULL, round INTEGER NOT NULL, player_key TEXT NOT NULL, points REAL NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (tournament_id, round, player_key))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS tournament_rounds (tournament_id TEXT NOT NULL, round INTEGER NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY (tournament_id, round))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS player_profiles (player_key TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL, country TEXT NOT NULL DEFAULT \'\', bio TEXT NOT NULL DEFAULT \'\', avatar TEXT NOT NULL DEFAULT \'amber\', player_id TEXT NOT NULL, sub TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS follows (follower_key TEXT NOT NULL, target_key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (follower_key, target_key))',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS follows_target ON follows(target_key, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS rating_history (sub TEXT NOT NULL, game_id TEXT NOT NULL, pool TEXT NOT NULL, rating REAL NOT NULL, delta REAL NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (sub, game_id))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, challenger_key TEXT NOT NULL, challenger_player_id TEXT NOT NULL, challenger_name TEXT NOT NULL, challenger_sub TEXT, challenger_username TEXT NOT NULL, challenger_display_name TEXT NOT NULL, target_key TEXT NOT NULL, target_player_id TEXT NOT NULL, target_name TEXT NOT NULL, target_sub TEXT, target_username TEXT NOT NULL, target_display_name TEXT NOT NULL, minutes INTEGER NOT NULL, increment INTEGER NOT NULL, color TEXT NOT NULL, status TEXT NOT NULL, game_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS challenges_target ON challenges(target_key, status, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS challenges_challenger ON challenges(challenger_key, status, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS friendships (pair TEXT PRIMARY KEY, a_key TEXT NOT NULL, b_key TEXT NOT NULL, requester_key TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS friendships_a ON friendships(a_key, status, updated_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS friendships_b ON friendships(b_key, status, updated_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, recipient_key TEXT NOT NULL, type TEXT NOT NULL, actor_username TEXT NOT NULL, actor_display_name TEXT NOT NULL, summary TEXT NOT NULL, panel TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS notifications_recipient ON notifications(recipient_key, read, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS direct_messages (id TEXT PRIMARY KEY, conversation_key TEXT NOT NULL, sender_key TEXT NOT NULL, recipient_key TEXT NOT NULL, sender_username TEXT NOT NULL, sender_display_name TEXT NOT NULL, body TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS direct_messages_thread ON direct_messages(conversation_key, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS direct_messages_unread ON direct_messages(recipient_key, read, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS player_blocks (blocker_key TEXT NOT NULL, blocked_key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_key, blocked_key))',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS player_blocks_blocked ON player_blocks(blocked_key, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS player_reports (id TEXT PRIMARY KEY, reporter_key TEXT NOT NULL, reporter_username TEXT NOT NULL, target_key TEXT NOT NULL, target_username TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\', status TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS player_reports_target ON player_reports(target_key, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS player_reports_reporter ON player_reports(reporter_key, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS forum_topics (id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, author_key TEXT NOT NULL, author_username TEXT NOT NULL, author_display_name TEXT NOT NULL, reply_count INTEGER NOT NULL DEFAULT 0, last_activity_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS forum_topics_activity ON forum_topics(last_activity_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS forum_topics_category ON forum_topics(category, last_activity_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS forum_replies (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL, author_key TEXT NOT NULL, author_username TEXT NOT NULL, author_display_name TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS forum_replies_topic ON forum_replies(topic_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS player_settings (player_key TEXT PRIMARY KEY, theme TEXT NOT NULL, pieces TEXT NOT NULL, sound INTEGER NOT NULL, confirm_moves INTEGER NOT NULL, coordinates INTEGER NOT NULL, app_theme TEXT NOT NULL DEFAULT \'system\', updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS clubs (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT \'\', join_policy TEXT NOT NULL, owner_key TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS clubs_name ON clubs(name, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_members (club_id TEXT NOT NULL, player_key TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, joined_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (club_id, player_key))',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_members_player ON club_members(player_key, status, updated_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_posts (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, player_key TEXT NOT NULL, username TEXT NOT NULL, display_name TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_posts_club ON club_posts(club_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_matches (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, opponent_club_id TEXT NOT NULL, opponent_name TEXT NOT NULL, minutes INTEGER NOT NULL, increment INTEGER NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_matches_club ON club_matches(club_id, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_matches_opponent ON club_matches(opponent_club_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_leagues (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, season TEXT NOT NULL, description TEXT NOT NULL DEFAULT \'\', status TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(club_id, slug))',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_leagues_club ON club_leagues(club_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_league_clubs (league_id TEXT NOT NULL, club_id TEXT NOT NULL, added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY (league_id, club_id))',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_league_clubs_club ON club_league_clubs(club_id)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_league_standings (league_id TEXT NOT NULL, club_id TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0, won INTEGER NOT NULL DEFAULT 0, drawn INTEGER NOT NULL DEFAULT 0, lost INTEGER NOT NULL DEFAULT 0, points REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (league_id, club_id))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_vote_games (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, opponent_club_id TEXT NOT NULL, fen TEXT NOT NULL, moves TEXT NOT NULL, turn TEXT NOT NULL, move_number INTEGER NOT NULL, status TEXT NOT NULL, host_color TEXT NOT NULL, window_ms INTEGER NOT NULL, deadline INTEGER NOT NULL, result TEXT, winner TEXT, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_vote_games_club ON club_vote_games(club_id, created_at)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_vote_games_opponent ON club_vote_games(opponent_club_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS club_vote_ballots (game_id TEXT NOT NULL, move_number INTEGER NOT NULL, player_key TEXT NOT NULL, vote TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (game_id, move_number, player_key))',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS club_vote_ballots_move ON club_vote_ballots(game_id, move_number, vote)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS watch_chat (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, player_key TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS watch_chat_game ON watch_chat(game_id, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS repertoire_lines (id TEXT PRIMARY KEY, player_key TEXT NOT NULL, name TEXT NOT NULL, colour TEXT NOT NULL, moves TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS repertoire_lines_player ON repertoire_lines(player_key, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS calibration_progress (player_key TEXT NOT NULL, pool TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0, control TEXT NOT NULL DEFAULT \'5+0\', started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (player_key, pool))',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS linked_accounts (player_key TEXT PRIMARY KEY, provider TEXT NOT NULL, username TEXT NOT NULL, token TEXT NOT NULL, linked_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS lichess_attempts (state TEXT PRIMARY KEY, player_key TEXT NOT NULL, verifier TEXT NOT NULL, created_at INTEGER NOT NULL)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS lichess_attempts_player ON lichess_attempts(player_key, created_at)',
        ),
        db.prepare(
          'CREATE TABLE IF NOT EXISTS repertoire_drills (id TEXT PRIMARY KEY, line_id TEXT NOT NULL, player_key TEXT NOT NULL, colour TEXT NOT NULL, played TEXT NOT NULL, misses INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, score INTEGER, started_at INTEGER NOT NULL, finished_at INTEGER)',
        ),
        db.prepare(
          'CREATE INDEX IF NOT EXISTS repertoire_drills_line ON repertoire_drills(line_id, player_key, started_at)',
        ),
        ...MEMBERSHIP_SCHEMA.map((statement) => db.prepare(statement)),
        ...MODERATION_SCHEMA.map((statement) => db.prepare(statement)),
        ...I18N_SCHEMA.map((statement) => db.prepare(statement)),
        ...FAIRPLAY_SCHEMA.map((statement) => db.prepare(statement)),
        ...RATING_SCHEMA.map((statement) => db.prepare(statement)),
        ...ACCOUNTS_SCHEMA.map((statement) => db.prepare(statement)),
      ])
      .then(async () => {
        // Older databases were created before tournament columns existed, so
        // widen them first and only then build the index that uses them.
        // Read the column before the widening below; a missing column means the
        // table predates the host-start rule.
        const hadStart = await db
          .prepare('SELECT started_at FROM tournaments LIMIT 1')
          .all()
          .then(() => true)
          .catch(() => false)
        for (const statement of [
          'ALTER TABLE games ADD COLUMN tournament_id TEXT',
          'ALTER TABLE games ADD COLUMN tournament_round INTEGER',
          "ALTER TABLE tournaments ADD COLUMN description TEXT NOT NULL DEFAULT ''",
          'ALTER TABLE tournaments ADD COLUMN started_at INTEGER',
          'ALTER TABLE club_matches ADD COLUMN league_id TEXT',
          "ALTER TABLE club_matches ADD COLUMN status TEXT NOT NULL DEFAULT 'scheduled'",
          'ALTER TABLE club_matches ADD COLUMN home_score REAL',
          'ALTER TABLE club_matches ADD COLUMN away_score REAL',
          'ALTER TABLE club_matches ADD COLUMN finished_at INTEGER',
          "ALTER TABLE player_profiles ADD COLUMN role TEXT NOT NULL DEFAULT 'player'",
          'ALTER TABLE ratings ADD COLUMN volatility REAL NOT NULL DEFAULT 0.06',
          'ALTER TABLE ratings ADD COLUMN peak INTEGER',
          'ALTER TABLE ratings ADD COLUMN lowest INTEGER',
          'ALTER TABLE rating_history ADD COLUMN deviation REAL',
          'ALTER TABLE games ADD COLUMN calibration INTEGER NOT NULL DEFAULT 0',
        ])
          await db.prepare(statement).run().catch(() => {})
        // Tournaments that existed before the host-start rule are already open,
        // so they keep their original start instead of waiting for a host.
        if (!hadStart)
          await db
            .prepare('UPDATE tournaments SET started_at = starts_at WHERE started_at IS NULL')
            .run()
            .catch(() => {})
        for (const statement of [
          'CREATE INDEX IF NOT EXISTS tournament_games ON games(tournament_id, tournament_round)',
          'CREATE INDEX IF NOT EXISTS club_matches_league ON club_matches(league_id, status)',
        ])
          await db.prepare(statement).run().catch(() => {})
      })
      .catch((error) => {
        initialized.delete(db)
        throw error
      })
    initialized.set(db, pending)
  }
  return pending
}
async function hash(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
async function load(db: D1Database, key: string) {
  if (!/^[a-z0-9-]{8,36}$/.test(key)) return null
  const row = await db
    .prepare('SELECT state FROM games WHERE id = ? OR code = ? LIMIT 1')
    .bind(key, key)
    .first<{ state: string }>()
  return row ? parseGame(row.state) : null
}
function parseGame(state: string): Game {
  const game = JSON.parse(state) as Game
  // Games stored before a feature landed keep playing with safe defaults.
  return {
    ...game,
    days: game.days ?? null,
    variant: game.variant ?? 'standard',
    checks: game.checks ?? { w: 0, b: 0 },
    startFen: game.startFen ?? START_FEN,
    startedAt: game.startedAt ?? null,
    tournamentId: game.tournamentId ?? null,
    tournamentRound: game.tournamentRound ?? null,
    botId: game.botId ?? null,
    calibration: game.calibration ?? false,
  }
}
/** A stable seed per position, so a retried bot move cannot change history. */
function botSeed(game: Game) {
  const text = `${game.id}:${game.moves.length}`
  let hash = 2166136261
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
  return hash >>> 0
}
/**
 * One legal bot move, applied through the normal moveGame() path. The bot
 * gets its level's time budget, cut down when its own clock is short, and the
 * move is always computed here on the server, never sent to the page first.
 */
async function botTurn(game: Game, now: number): Promise<Game> {
  if (!game.botId || game.status !== 'playing') return game
  const bot = botById(game.botId)
  if (!bot) return game
  const id = botPlayer(bot).id
  const seat = seatFor(game, id)
  if (!seat || game.fen.split(' ')[1] !== seat) return game
  const settled = settleClock(game, now)
  if (settled !== game) game = settled
  if (game.status !== 'playing') return game
  const clock = seat === 'w' ? game.whiteMs : game.blackMs
  const budget = Math.max(
    40,
    Math.min(bot.moveTimeMs, Math.floor(Math.max(0, clock) / 20)),
  )
  const { move } = await engineBotMove(game.fen, bot, botSeed(game), game.moves, budget)
  if (!move) return game
  return moveGame(game, id, move.from, move.to, move.promotion, Date.now())
}
const VARIANT_IDS: Variant[] = [
  'standard',
  'koth',
  'threecheck',
  'chess960',
  'antichess',
  'atomic',
  'horde',
  'crazyhouse',
  'racingkings',
]
function normalizeVariant(value: unknown): Variant {
  return typeof value === 'string' && (VARIANT_IDS as string[]).includes(value)
    ? (value as Variant)
    : 'standard'
}
async function save(db: D1Database, before: Game, next: Game) {
  next = { ...next, revision: before.revision + 1 }
  const result = await db
    .prepare(
      'UPDATE games SET state = ?, revision = ?, status = ?, white_id = ?, black_id = ?, white_sub = ?, black_sub = ? WHERE id = ? AND revision = ?',
    )
    .bind(
      JSON.stringify(next),
      next.revision,
      next.status,
      next.white?.id ?? null,
      next.black?.id ?? null,
      next.white?.sub ?? null,
      next.black?.sub ?? null,
      next.id,
      before.revision,
    )
    .run()
  if (result.meta.changes !== 1)
    throw new GameError('The game changed. Try again.')
  return next
}
async function broadcast(env: Env, game: Game) {
  if (!env.REALTIME) return
  try {
    await publishRealtime(env, {
      room: `game:${game.id}`,
      event: 'changed',
      data: { revision: game.revision },
    })
  } catch {
    console.warn(
      'Realtime publication unavailable; clients will refresh the snapshot.',
    )
  }
}
function view(game: Game, player: Player, now: number) {
  const bot = game.botId ? botById(game.botId) : null
  return {
    ...publicGame(game, actorFor(game, player), now),
    // The bot's identity travels with the game so the board can show who is
    // playing; its next move is never part of this payload.
    bot: bot
      ? {
          id: bot.id,
          name: bot.name,
          rating: bot.rating,
          avatar: bot.avatar,
          style: bot.style,
          uciElo: bot.uciElo,
        }
      : null,
  }
}
function insertGame(db: D1Database, game: Game) {
  return db
    .prepare(
      'INSERT INTO games (id, code, revision, status, public, white_id, black_id, white_sub, black_sub, created_at, state, tournament_id, tournament_round) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      game.id,
      game.code,
      game.revision,
      game.status,
      Number(game.public),
      game.white?.id ?? null,
      game.black?.id ?? null,
      game.white?.sub ?? null,
      game.black?.sub ?? null,
      game.createdAt,
      JSON.stringify(game),
      game.tournamentId ?? null,
      game.tournamentRound ?? null,
    )
    .run()
}
type QueueRow = {
  id: string
  sub: string | null
  player_id: string
  name: string
  pool: Pool
  rating: number
  deviation: number
  rated: number
  minutes: number
  increment: number
  created_at: number
  game_id: string | null
}
function queueKey(player: Player) {
  return player.sub ? `u:${player.sub}` : `g:${player.id}`
}
type PuzzleStatsRow = {
  rating: number
  solved: number
  attempted: number
  streak: number
  best_streak: number
}
async function readPuzzleStats(
  db: D1Database,
  key: string,
): Promise<PuzzleStats> {
  const row = await db
    .prepare(
      'SELECT rating, solved, attempted, streak, best_streak FROM puzzle_stats WHERE player_key = ?',
    )
    .bind(key)
    .first<PuzzleStatsRow>()
  return row
    ? {
        rating: row.rating,
        solved: row.solved,
        attempted: row.attempted,
        streak: row.streak,
        bestStreak: row.best_streak,
      }
    : initialPuzzleStats()
}
async function writePuzzleStats(
  db: D1Database,
  key: string,
  stats: PuzzleStats,
) {
  await db
    .prepare(
      'INSERT INTO puzzle_stats (player_key, rating, solved, attempted, streak, best_streak, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_key) DO UPDATE SET rating = excluded.rating, solved = excluded.solved, attempted = excluded.attempted, streak = excluded.streak, best_streak = excluded.best_streak, updated_at = excluded.updated_at',
    )
    .bind(
      key,
      stats.rating,
      stats.solved,
      stats.attempted,
      stats.streak,
      stats.bestStreak,
      Date.now(),
    )
    .run()
}
/**
 * Puzzle progress belongs to a claimed profile. A guest can still solve, but
 * nothing is written, so the panel can say so plainly.
 */
async function puzzleCanSave(db: D1Database, player: Player) {
  return !!(await profileRowByKey(db, profileKey(player)))
}

const REVIEW_ENGINE = 'Rook engine 1.0'
/** Depth for a game review: deep enough to see a blunder, fast enough to run. */
function reviewDepth(value: unknown) {
  const depth = Math.floor(Number(value ?? 3))
  return Number.isFinite(depth) ? Math.max(2, Math.min(4, depth)) : 3
}

/**
 * Analyse every position of a finished game on the server and assemble the
 * stored report. Evaluations, the engine's choice, the opening book and the
 * classification all come from here; the browser only reads the result back.
 */
async function analyseGame(game: Game, depth: number): Promise<GameReview> {
  const chess = new Chess(game.startFen)
  const positions = [chess.fen()]
  const played: {
    san: string
    uci: string
    color: 'w' | 'b'
    fenBefore: string
    fenAfter: string
    to: string
    piece: string
    capture: boolean
  }[] = []
  for (const san of game.moves) {
    const fenBefore = chess.fen()
    const move = chess.move(san)
    played.push({
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion ?? ''}`,
      color: move.color,
      fenBefore,
      fenAfter: chess.fen(),
      to: move.to,
      piece: move.piece,
      capture: !!move.captured,
    })
    positions.push(chess.fen())
  }
  const evaluations: EngineResult[] = positions.map((fen) =>
    analyseFen(fen, { depth, nodes: 60_000, timeMs: 120 }),
  )
  const moves: RawMove[] = played.map((move, index) => {
    const best = evaluations[index].best
    const offersMaterial =
      !!best &&
      best === move.uci &&
      !move.capture &&
      ['n', 'b', 'r', 'q'].includes(move.piece) &&
      new Chess(move.fenAfter)
        .moves({ verbose: true })
        .some((reply) => reply.to === move.to && !!reply.captured)
    return {
      ply: index + 1,
      san: move.san,
      color: move.color,
      uci: move.uci,
      cpBefore: evaluations[index].cp,
      cpAfter: evaluations[index + 1].cp,
      best,
      bestSan: sanForUci(move.fenBefore, best),
      book: isBookMove(move.fenBefore, move.san),
      sacrifice: offersMaterial,
    }
  })
  return buildReview({
    gameId: game.id,
    moves,
    depth,
    engine: REVIEW_ENGINE,
    now: Date.now(),
    white: game.white?.name ?? 'White',
    black: game.black?.name ?? 'Black',
    result: game.result ?? null,
  })
}
/**
 * Record one attempt. Only the first attempt at a position moves the rating,
 * so a retry or a second solve cannot count twice.
 */
async function recordPuzzleAttempt(
  db: D1Database,
  key: string,
  puzzle: Puzzle,
  solved: boolean,
  now: number,
) {
  const previous = await db
    .prepare(
      'SELECT solved FROM puzzle_attempts WHERE player_key = ? AND puzzle_id = ?',
    )
    .bind(key, puzzle.id)
    .first<{ solved: number }>()
  let stats = await readPuzzleStats(db, key)
  let delta = 0
  if (!previous) {
    const rated = rateAttempt(stats, puzzle.rating, solved)
    stats = rated.stats
    delta = rated.delta
    await writePuzzleStats(db, key, stats)
  }
  await db
    .prepare(
      'INSERT OR IGNORE INTO puzzle_attempts (player_key, puzzle_id, solved, created_at) VALUES (?, ?, ?, ?)',
    )
    .bind(key, puzzle.id, solved ? 1 : 0, now)
    .run()
  return { stats, delta, rated: !previous, solved }
}
type RushRunRow = {
  id: string
  player_key: string
  mode: RushMode
  name: string
  puzzle_id: string | null
  ply: number
  score: number
  strikes: number
  solved_ids: string
  remaining: string
  started_at: number
  ends_at: number
  status: 'running' | 'over'
  finished_at: number | null
}
type RushState = {
  id: string
  mode: RushMode
  status: 'running' | 'over'
  score: number
  strikes: number
  startedAt: number
  endsAt: number
  left: number
}
/** The run as the client may see it: counters and clock, never the lines. */
function rushState(row: RushRunRow, now = Date.now()): RushState {
  return {
    id: row.id,
    mode: row.mode,
    status: row.status,
    score: row.score,
    strikes: row.strikes,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    left:
      row.ends_at > 0 ? Math.max(0, Math.ceil((row.ends_at - now) / 1000)) : 0,
  }
}
async function readRushRun(db: D1Database, id: string) {
  return db
    .prepare('SELECT * FROM rush_runs WHERE id = ?')
    .bind(id)
    .first<RushRunRow>()
}
async function writeRushRun(db: D1Database, row: RushRunRow) {
  await db
    .prepare(
      'UPDATE rush_runs SET puzzle_id = ?, ply = ?, score = ?, strikes = ?, solved_ids = ?, remaining = ?, status = ?, finished_at = ? WHERE id = ?',
    )
    .bind(
      row.puzzle_id,
      row.ply,
      row.score,
      row.strikes,
      row.solved_ids,
      row.remaining,
      row.status,
      row.finished_at,
      row.id,
    )
    .run()
}
/**
 * Take the next position off the run's own queue. Solved and missed positions
 * leave it, so a client cannot farm the same id twice inside one run.
 */
async function issueRushPuzzle(
  db: D1Database,
  row: RushRunRow,
  solvedIds: string[],
  blocked: string[],
) {
  const keep = new Set(blocked)
  let remaining: string[] = JSON.parse(row.remaining || '[]')
  remaining = remaining.filter((id) => !keep.has(id))
  if (!remaining.length) remaining = rushQueue([...solvedIds, ...blocked])
  const next: RushRunRow = {
    ...row,
    puzzle_id: remaining.shift() ?? null,
    ply: 0,
    solved_ids: JSON.stringify(solvedIds),
    remaining: JSON.stringify(remaining),
  }
  await writeRushRun(db, next)
  return next
}
/** Close a run once and write the score only for a claimed profile. */
async function finishRushRun(
  db: D1Database,
  row: RushRunRow,
  canSave: boolean,
  now: number,
) {
  const done: RushRunRow = { ...row, status: 'over', finished_at: now }
  await writeRushRun(db, done)
  let best = 0
  if (canSave) {
    const previous = await db
      .prepare('SELECT best FROM rush_scores WHERE player_key = ? AND mode = ?')
      .bind(row.player_key, row.mode)
      .first<{ best: number }>()
    best = Math.max(row.score, previous?.best ?? 0)
    await db
      .prepare(
        'INSERT INTO rush_scores (player_key, mode, name, best, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(player_key, mode) DO UPDATE SET name = excluded.name, best = excluded.best, updated_at = excluded.updated_at',
      )
      .bind(row.player_key, row.mode, row.name, best, now)
      .run()
  }
  return { row: done, best, saved: canSave }
}
/** The body both the start, move and reload routes answer with. */
async function rushPayload(row: RushRunRow, canSave: boolean) {
  const puzzle = row.puzzle_id ? puzzleById(row.puzzle_id) : null
  return {
    run: rushState(row),
    puzzle: puzzle ? puzzleView(puzzle) : null,
    canSave,
  }
}
type LessonStepView = {
  title: string
  text: string
  kind: 'read' | 'drill'
  puzzleId: string | null
}
type LessonView = {
  id: string
  title: string
  level: string
  summary: string
  minutes: number
  chapter: string | null
  steps: LessonStepView[]
  completedStep: number
  completed: boolean
}
/** A lesson step list: text and ids only, never a line to play. */
function lessonView(lesson: Lesson, completedStep: number): LessonView {
  return {
    id: lesson.id,
    title: lesson.title,
    level: lesson.level,
    summary: lesson.summary,
    minutes: lesson.minutes,
    chapter: lesson.chapter ?? null,
    steps: lesson.steps.map((step) => ({
      title: step.title,
      text: step.text,
      kind: step.puzzleId ? 'drill' : 'read',
      puzzleId: step.puzzleId ?? null,
    })),
    completedStep,
    completed: completedStep >= lesson.steps.length - 1,
  }
}
function lessonStepAt(lesson: Lesson, value: unknown) {
  const step = Math.floor(Number(value ?? 0))
  if (!Number.isFinite(step)) return 0
  return Math.max(0, Math.min(lesson.steps.length - 1, step))
}
/** The drill on a step as the client may see it: a view with no line in it. */
function lessonDrillView(lesson: Lesson, step: number) {
  const entry = lesson.steps[step]
  const puzzle = entry?.puzzleId ? puzzleById(entry.puzzleId) : null
  return puzzle ? puzzleView(puzzle) : null
}
async function readLessonStep(db: D1Database, key: string, lessonId: string) {
  const row = await db
    .prepare('SELECT step FROM lesson_progress WHERE player_key = ? AND lesson_id = ?')
    .bind(key, lessonId)
    .first<{ step: number }>()
  return row?.step ?? -1
}
/** Lesson progress is the furthest completed step, so it never goes backwards. */
async function markLessonStep(
  db: D1Database,
  key: string,
  lessonId: string,
  step: number,
  now: number,
) {
  const current = await readLessonStep(db, key, lessonId)
  if (current >= step) return current
  await db
    .prepare(
      'INSERT INTO lesson_progress (player_key, lesson_id, step, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(player_key, lesson_id) DO UPDATE SET step = excluded.step, updated_at = excluded.updated_at',
    )
    .bind(key, lessonId, step, now)
    .run()
  return step
}
type TournamentRow = {
  id: string
  name: string
  description: string
  format: TournamentFormat
  minutes: number
  increment: number
  variant: Variant
  rounds: number | null
  duration_minutes: number
  rated: number
  starts_at: number
  ends_at: number
  started_at: number | null
  created_at: number
  created_by: string
}
type TournamentMatchRow = {
  tournament_id: string
  round: number
  slot: number
  a_key: string
  a_name: string
  b_key: string | null
  b_name: string | null
  game_id: string | null
  winner_key: string | null
}
type TournamentEntryRow = {
  player_key: string
  player_id: string
  name: string
  sub: string | null
  joined_at: number
}
type TournamentQueueRow = {
  player_key: string
  player_id: string
  name: string
  sub: string | null
  created_at: number
}
function tournamentFromRow(row: TournamentRow): Tournament {
  const format: TournamentFormat =
    row.format === 'swiss'
      ? 'swiss'
      : row.format === 'knockout'
        ? 'knockout'
        : 'arena'
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    format,
    minutes: row.minutes,
    increment: row.increment,
    variant: normalizeVariant(row.variant),
    rounds: row.rounds,
    durationMinutes: row.duration_minutes,
    rated: !!row.rated,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    startedAt: row.started_at ?? null,
    createdAt: row.created_at,
    createdBy: row.created_by,
  }
}
async function loadTournament(db: D1Database, id: string) {
  if (!/^[a-z0-9-]{8,36}$/.test(id)) return null
  const row = await db
    .prepare('SELECT * FROM tournaments WHERE id = ?')
    .bind(id)
    .first<TournamentRow>()
  return row ? tournamentFromRow(row) : null
}
async function tournamentEntries(db: D1Database, id: string) {
  const rows = await db
    .prepare(
      'SELECT player_key, player_id, name, sub, joined_at FROM tournament_entries WHERE tournament_id = ? ORDER BY joined_at ASC LIMIT 200',
    )
    .bind(id)
    .all<TournamentEntryRow>()
  return rows.results
}
async function tournamentGames(db: D1Database, id: string) {
  const rows = await db
    .prepare(
      'SELECT state FROM games WHERE tournament_id = ? ORDER BY created_at ASC LIMIT 300',
    )
    .bind(id)
    .all<{ state: string }>()
  return rows.results.map((row) => parseGame(row.state))
}
function tournamentScores(games: Game[]): TournamentScore[] {
  const results: TournamentScore[] = []
  for (const game of games) {
    if (game.status !== 'finished' || !game.result || !game.white || !game.black)
      continue
    results.push({
      whiteKey: queueKey(game.white),
      blackKey: queueKey(game.black),
      result: game.result,
    })
  }
  return results
}
function roundsPlayed(games: Game[]) {
  return games.reduce(
    (highest, game) => Math.max(highest, game.tournamentRound ?? 0),
    0,
  )
}
async function tournamentMatchRows(db: D1Database, id: string) {
  const rows = await db
    .prepare(
      'SELECT * FROM tournament_matches WHERE tournament_id = ? ORDER BY round ASC, slot ASC LIMIT 400',
    )
    .bind(id)
    .all<TournamentMatchRow & { replays: number }>()
  return rows.results
}
function bracketFromRows(rows: TournamentMatchRow[]): BracketMatch[] {
  return rows.map((row) => ({
    round: row.round,
    slot: row.slot,
    aKey: row.a_key,
    aName: row.a_name,
    bKey: row.b_key,
    bName: row.b_name,
    winnerKey: row.winner_key,
    gameId: row.game_id,
  }))
}
/**
 * Knockout results come from the finished games, never from a client. A drawn
 * game replays with the colours swapped (up to three attempts), then the
 * higher seed advances. Every decision is written back to the bracket row.
 */
async function syncKnockout(
  env: Env,
  tournament: Tournament,
  now: number,
): Promise<BracketMatch[]> {
  const rows = await tournamentMatchRows(env.DB, tournament.id)
  for (const row of rows) {
    if (row.winner_key || !row.game_id || !row.b_key) continue
    const game = await load(env.DB, row.game_id)
    if (!game || game.status !== 'finished' || !game.result) continue
    let winnerKey: string | null = null
    if (game.result !== '½-½' && game.white && game.black) {
      const whiteKey = queueKey(game.white),
        blackKey = queueKey(game.black)
      winnerKey = game.result === '1-0' ? whiteKey : blackKey
    }
    if (!winnerKey) {
      if (!game.white || !game.black) continue
      if ((row.replays ?? 0) < 2) {
        const next = await createTournamentGame(
          env,
          tournament,
          { id: game.black.id, name: game.black.name, sub: game.black.sub },
          { id: game.white.id, name: game.white.name, sub: game.white.sub },
          row.round,
          now,
          true,
        )
        await env.DB.prepare(
          'UPDATE tournament_matches SET game_id = ?, replays = replays + 1 WHERE tournament_id = ? AND round = ? AND slot = ?',
        )
          .bind(next.id, tournament.id, row.round, row.slot)
          .run()
        row.game_id = next.id
        row.replays = (row.replays ?? 0) + 1
        continue
      }
      winnerKey = row.a_key
    }
    await env.DB.prepare(
      'UPDATE tournament_matches SET winner_key = ? WHERE tournament_id = ? AND round = ? AND slot = ?',
    )
      .bind(winnerKey, tournament.id, row.round, row.slot)
      .run()
    row.winner_key = winnerKey
  }
  return bracketFromRows(rows)
}
/** Write one knockout round: real games for every match, byes advance at once. */
async function writeKnockoutRound(
  env: Env,
  tournament: Tournament,
  round: number,
  pairs: { aKey: string; aName: string; bKey: string | null; bName: string | null }[],
  entrants: Map<string, Player>,
  now: number,
): Promise<Game[]> {
  const games: Game[] = []
  for (const [slot, pair] of pairs.entries()) {
    let gameId: string | null = null
    let winner: string | null = null
    const first = entrants.get(pair.aKey)
    const second = pair.bKey ? entrants.get(pair.bKey) : null
    if (first && second) {
      const game = await createTournamentGame(
        env,
        tournament,
        first,
        second,
        round,
        now + slot,
        slot % 2 === 0,
      )
      gameId = game.id
      games.push(game)
    } else winner = pair.aKey
    await env.DB.prepare(
      'INSERT OR IGNORE INTO tournament_matches (tournament_id, round, slot, a_key, a_name, b_key, b_name, game_id, winner_key, replays) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
    )
      .bind(
        tournament.id,
        round,
        slot,
        pair.aKey,
        pair.aName,
        pair.bKey,
        pair.bName,
        gameId,
        winner,
      )
      .run()
    if (winner)
      await env.DB.prepare(
        'INSERT OR IGNORE INTO tournament_byes (tournament_id, round, player_key, points, created_at) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(tournament.id, round, winner, 1, now)
        .run()
  }
  await env.DB.prepare(
    'INSERT OR IGNORE INTO tournament_rounds (tournament_id, round, started_at) VALUES (?, ?, ?)',
  )
    .bind(tournament.id, round, now)
    .run()
  return games
}
/**
 * Open the next knockout round from the winners of the last one. Returns null
 * while a match is still in play or when the bracket already has a champion.
 */
async function advanceKnockout(
  env: Env,
  tournament: Tournament,
  entries: TournamentEntryRow[],
  now: number,
) {
  const bracket = await syncKnockout(env, tournament, now)
  if (knockoutChampion(bracket)) return null
  if (!bracket.length) return null
  const lastRound = Math.max(...bracket.map((match) => match.round))
  const open = bracket.filter((match) => match.round === lastRound)
  if (open.some((match) => !match.winnerKey)) return null
  const winners: BracketEntrant[] = open
    .sort((a, b) => a.slot - b.slot)
    .map((match) => ({
      playerKey: match.winnerKey!,
      name:
        match.winnerKey === match.aKey
          ? (match.aName ?? 'Player')
          : (match.bName ?? 'Player'),
    }))
  if (winners.length < 2) return null
  const entrants = new Map(
    entries.map((row) => [row.player_key, entrantFromRow(row)] as const),
  )
  return writeKnockoutRound(
    env,
    tournament,
    lastRound + 1,
    nextKnockoutRound(winners),
    entrants,
    now,
  )
}
function entryFromRow(
  row: Pick<TournamentEntryRow | TournamentQueueRow, 'player_key' | 'player_id' | 'name' | 'sub'>,
): TournamentEntry {
  return {
    playerKey: row.player_key,
    name: row.name,
    sub: row.sub,
    joinedAt: 0,
  }
}
function entrantFromRow(
  row: Pick<TournamentEntryRow | TournamentQueueRow, 'player_id' | 'name' | 'sub'>,
): Player {
  return { id: row.player_id, name: row.name, sub: row.sub }
}
async function createTournamentGame(
  env: Env,
  tournament: Tournament,
  first: Player,
  second: Player,
  round: number,
  now: number,
  firstIsWhite = Math.random() < 0.5,
) {
  const game = newGame(
    firstIsWhite ? first : second,
    {
      minutes: tournament.minutes,
      increment: tournament.increment,
      public: false,
      color: 'w',
      rated: tournament.rated,
      variant: tournament.variant,
      tournamentId: tournament.id,
      tournamentRound: round,
    },
    now,
  )
  game.white = firstIsWhite ? first : second
  game.black = firstIsWhite ? second : first
  game.status = 'playing'
  game.tickAt = now
  if (tournament.rated && game.white.sub && game.black.sub) {
    const white = await ensureRating(env.DB, game.white.sub, game.pool)
    const black = await ensureRating(env.DB, game.black.sub, game.pool)
    game.whiteRating = white.rating
    game.blackRating = black.rating
  }
  await insertGame(env.DB, game)
  return game
}
async function tournamentDetail(
  env: Env,
  tournament: Tournament,
  player: Player,
) {
  const now = Date.now()
  const [games, entries, byeRows] = await Promise.all([
    tournamentGames(env.DB, tournament.id),
    tournamentEntries(env.DB, tournament.id),
    env.DB.prepare(
      'SELECT player_key, round, points FROM tournament_byes WHERE tournament_id = ? ORDER BY round ASC LIMIT 200',
    )
      .bind(tournament.id)
      .all<{ player_key: string; round: number; points: number }>(),
  ])
  const rows = standings(
    entries.map((entry) => ({ ...entryFromRow(entry), joinedAt: entry.joined_at })),
    tournamentScores(games),
    byeRows.results.map((row) => ({
      playerKey: row.player_key,
      round: row.round,
      points: row.points,
    })),
  )
  const active = games.filter(
    (game) => game.status === 'waiting' || game.status === 'playing',
  )
  const played = roundsPlayed(games)
  const bracket =
    tournament.format === 'knockout'
      ? await syncKnockout(env, tournament, now)
      : null
  const champion = bracket ? knockoutChampion(bracket) : null
  const status = tournamentStatus(
    tournament,
    played,
    active.length,
    now,
    !!champion,
  )
  const myKey = queueKey(player)
  const myGame =
    active.find(
      (game) =>
        (game.white && queueKey(game.white) === myKey) ||
        (game.black && queueKey(game.black) === myKey),
    ) ?? null
  const championRow = champion
    ? (rows.find((row) => row.playerKey === champion) ?? null)
    : null
  const winnerRow =
    status === 'finished'
      ? tournament.format === 'knockout'
        ? (championRow ?? winnerOf(rows))
        : winnerOf(rows)
      : null
  // One inbox entry per entrant when the event is settled; the deterministic
  // id makes the write safe on every poll.
  if (winnerRow)
    await notifyEntrants(env.DB, tournament, {
      type: 'tournament-result',
      summary: `${winnerRow.name} won ${tournament.name}.`,
      key: 'result',
    })
  return {
    tournament: {
      ...tournament,
      status,
      roundsPlayed: played,
      entrantCount: entries.length,
      activeGames: active.length,
      host: tournament.createdBy === myKey,
    },
    standings: rows,
    // While the window is live the top row is the current leader; once the
    // tournament finishes it becomes the winner.
    leader: winnerOf(rows),
    winner: winnerRow,
    bracket: bracket
      ? {
          rounds: Array.from(new Set(bracket.map((match) => match.round)))
            .sort((a, b) => a - b)
            .map((round) => ({
              round,
              matches: bracket
                .filter((match) => match.round === round)
                .map((match) => ({
                  ...match,
                  mine:
                    match.aKey === myKey || match.bKey === myKey,
                })),
            })),
          champion,
          myMatch:
            [...bracket]
              .filter((match) => match.aKey === myKey || match.bKey === myKey)
              .sort((a, b) => b.round - a.round)[0] ?? null,
        }
      : null,
    joined: entries.some((entry) => entry.player_key === myKey),
    you: myKey,
    myGame: myGame ? view(myGame, player, now) : null,
  }
}
function validateTournament(body: {
  name?: unknown
  description?: unknown
  format?: unknown
  minutes?: unknown
  increment?: unknown
  rounds?: unknown
  durationMinutes?: unknown
  rated?: unknown
  variant?: unknown
}) {
  const name =
    typeof body.name === 'string'
      ? body.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40)
      : ''
  if (name.length < 3) return { error: 'Give the tournament a name.' } as const
  const description =
    typeof body.description === 'string'
      ? body.description.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200)
      : ''
  if (body.format !== 'arena' && body.format !== 'swiss' && body.format !== 'knockout')
    return { error: 'Choose an arena, Swiss or knockout tournament.' } as const
  const minutes = Number(body.minutes)
  const increment = Number(body.increment)
  if (!validControl(minutes, increment))
    return { error: 'Choose a valid time control.' } as const
  const format: TournamentFormat = body.format
  let rounds: number | null = null
  let durationMinutes = 0
  if (format === 'swiss') {
    rounds = Number(body.rounds)
    if (![3, 5, 7].includes(rounds))
      return { error: 'Choose 3, 5 or 7 rounds.' } as const
    durationMinutes = 0
  } else if (format === 'arena') {
    durationMinutes = Number(body.durationMinutes)
    if (![10, 30, 60].includes(durationMinutes))
      return { error: 'Choose a 10, 30 or 60 minute arena.' } as const
  } else {
    // A knockout bracket grows from the entrant list, so it needs no rounds or
    // window: it ends when the final has a winner.
    durationMinutes = 0
  }
  const variant = normalizeVariant(body.variant)
  if (body.rated === true && variant !== 'standard')
    return { error: 'Rated tournaments use standard chess.' } as const
  return {
    value: {
      name,
      description,
      format,
      minutes,
      increment,
      rounds,
      durationMinutes,
      rated: body.rated === true,
      variant,
    },
  } as const
}
type RatingRow = {
  rating: number
  deviation: number
  games: number
  volatility: number | null
  peak: number | null
  lowest: number | null
}
async function readRatingRow(
  db: D1Database,
  sub: string,
  pool: Pool,
): Promise<RatingRow> {
  const row = await db
    .prepare(
      'SELECT rating, deviation, games, volatility, peak, lowest FROM ratings WHERE sub = ? AND pool = ?',
    )
    .bind(sub, pool)
    .first<RatingRow>()
  return (
    row ?? {
      rating: DEFAULT_RATING,
      deviation: DEFAULT_DEVIATION,
      games: 0,
      volatility: null,
      peak: null,
      lowest: null,
    }
  )
}
async function ensureRating(
  db: D1Database,
  sub: string,
  pool: Pool,
): Promise<Glicko2State> {
  await db
    .prepare(
      'INSERT OR IGNORE INTO ratings (sub, pool, rating, deviation, volatility, games, peak, lowest, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)',
    )
    .bind(
      sub,
      pool,
      DEFAULT_RATING,
      DEFAULT_DEVIATION,
      0.06,
      DEFAULT_RATING,
      DEFAULT_RATING,
      Date.now(),
    )
    .run()
  const row = await readRatingRow(db, sub, pool)
  return toGlicko2({
    rating: row.rating,
    deviation: row.deviation,
    games: row.games,
    volatility: row.volatility ?? undefined,
  })
}
function ratingView(state: Glicko2State, peak: number | null, lowest: number | null) {
  return {
    rating: state.rating,
    deviation: state.deviation,
    volatility: state.volatility,
    games: state.games,
    peak: peak ?? state.rating,
    lowest: lowest ?? state.rating,
    provisional: isProvisional(state),
    band: provisionalBand(state),
  }
}
async function ratingsFor(db: D1Database, sub: string) {
  const rows = await db
    .prepare(
      'SELECT pool, rating, deviation, games, volatility, peak, lowest FROM ratings WHERE sub = ?',
    )
    .bind(sub)
    .all<RatingRow & { pool: Pool }>()
  const ratings = {} as Record<Pool, ReturnType<typeof ratingView>>
  for (const pool of POOLS) {
    const row = rows.results.find((result) => result.pool === pool)
    ratings[pool] = row
      ? ratingView(
          toGlicko2({
            rating: row.rating,
            deviation: row.deviation,
            games: row.games,
            volatility: row.volatility ?? undefined,
          }),
          row.peak,
          row.lowest,
        )
      : ratingView(
          {
            rating: DEFAULT_RATING,
            deviation: DEFAULT_DEVIATION,
            volatility: 0.06,
            games: 0,
          },
          null,
          null,
        )
  }
  return ratings
}
async function applyRatings(env: Env, game: Game) {
  const calibrationHuman =
    game.calibration && game.rated && game.status === 'finished' && game.result
      ? game.white?.sub
        ? { side: 'w' as const, player: game.white, opponentRating: game.blackRating }
        : game.black?.sub
          ? { side: 'b' as const, player: game.black, opponentRating: game.whiteRating }
          : null
      : null
  if (!calibrationHuman) {
    if (!game.white?.sub || !game.black?.sub) return game
  }
  const unratedHuman = calibrationHuman
    ? calibrationHuman.player.sub
      ? null
      : calibrationHuman.player
    : null
  if (unratedHuman) return game
  const seen = await env.DB.prepare(
    'SELECT 1 AS rated FROM rated_games WHERE game_id = ?',
  )
    .bind(game.id)
    .first()
  if (seen) return game
  if (calibrationHuman) {
    const sub = calibrationHuman.player.sub as string
    await ensureRating(env.DB, sub, game.pool)
    const row = await readRatingRow(env.DB, sub, game.pool)
    const before = toGlicko2({
      rating: row.rating,
      deviation: row.deviation,
      games: row.games,
      volatility: row.volatility ?? undefined,
    })
    const humanScore = (
      calibrationHuman.side === 'w'
        ? game.result === '1-0'
          ? 1
          : game.result === '0-1'
            ? 0
            : 0.5
        : game.result === '0-1'
          ? 1
          : game.result === '1-0'
            ? 0
            : 0.5
    ) as 0 | 0.5 | 1
    const bot = game.botId ? botById(game.botId) : null
    const opponentRating =
      calibrationHuman.opponentRating ?? bot?.rating ?? before.rating
    const after = updateGlicko2(before, [
      { rating: opponentRating, deviation: 60, score: humanScore },
    ])
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare(
        'INSERT OR IGNORE INTO rated_games (game_id, applied_at) VALUES (?, ?)',
      ).bind(game.id, now),
      env.DB.prepare(
        'UPDATE ratings SET rating = ?, deviation = ?, volatility = ?, games = ?, peak = ?, lowest = ?, updated_at = ? WHERE sub = ? AND pool = ?',
      ).bind(
        after.rating,
        after.deviation,
        after.volatility,
        after.games,
        Math.max(row.peak ?? before.rating, after.rating),
        Math.min(row.lowest ?? before.rating, after.rating),
        now,
        sub,
        game.pool,
      ),
      env.DB.prepare(
        'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, deviation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        sub,
        game.id,
        game.pool,
        after.rating,
        Math.round((after.rating - before.rating) * 10) / 10,
        after.deviation,
        now,
      ),
      env.DB.prepare(
        'UPDATE calibration_progress SET played = played + 1, updated_at = ? WHERE player_key = ? AND pool = ?',
      ).bind(now, profileKey(calibrationHuman.player), game.pool),
    ])
    return {
      ...game,
      whiteRatingAfter: calibrationHuman.side === 'w' ? after.rating : game.whiteRatingAfter,
      blackRatingAfter: calibrationHuman.side === 'b' ? after.rating : game.blackRatingAfter,
    }
  }
  if (!game.white?.sub || !game.black?.sub) return game
  const whiteRow = await readRatingRow(env.DB, game.white.sub, game.pool)
  const blackRow = await readRatingRow(env.DB, game.black.sub, game.pool)
  const white = toGlicko2({
    rating: whiteRow.rating,
    deviation: whiteRow.deviation,
    games: whiteRow.games,
    volatility: whiteRow.volatility ?? undefined,
  })
  const black = toGlicko2({
    rating: blackRow.rating,
    deviation: blackRow.deviation,
    games: blackRow.games,
    volatility: blackRow.volatility ?? undefined,
  })
  const score = (game.result === '1-0' ? 1 : game.result === '0-1' ? 0 : 0.5) as
    | 0
    | 0.5
    | 1
  const next = glicko2(white, black, score)
  const now = Date.now()
  const whitePeak = Math.max(whiteRow.peak ?? white.rating, next.a.rating)
  const whiteLowest = Math.min(whiteRow.lowest ?? white.rating, next.a.rating)
  const blackPeak = Math.max(blackRow.peak ?? black.rating, next.b.rating)
  const blackLowest = Math.min(blackRow.lowest ?? black.rating, next.b.rating)
  const statements = [
    env.DB.prepare(
      'INSERT OR IGNORE INTO rated_games (game_id, applied_at) VALUES (?, ?)',
    ).bind(game.id, now),
    env.DB.prepare(
      'UPDATE ratings SET rating = ?, deviation = ?, volatility = ?, games = ?, peak = ?, lowest = ?, updated_at = ? WHERE sub = ? AND pool = ?',
    ).bind(
      next.a.rating,
      next.a.deviation,
      next.a.volatility,
      next.a.games,
      whitePeak,
      whiteLowest,
      now,
      game.white.sub,
      game.pool,
    ),
    env.DB.prepare(
      'UPDATE ratings SET rating = ?, deviation = ?, volatility = ?, games = ?, peak = ?, lowest = ?, updated_at = ? WHERE sub = ? AND pool = ?',
    ).bind(
      next.b.rating,
      next.b.deviation,
      next.b.volatility,
      next.b.games,
      blackPeak,
      blackLowest,
      now,
      game.black.sub,
      game.pool,
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, deviation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      game.white.sub,
      game.id,
      game.pool,
      next.a.rating,
      Math.round((next.a.rating - white.rating) * 10) / 10,
      next.a.deviation,
      now,
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO rating_history (sub, game_id, pool, rating, delta, deviation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      game.black.sub,
      game.id,
      game.pool,
      next.b.rating,
      Math.round((next.b.rating - black.rating) * 10) / 10,
      next.b.deviation,
      now,
    ),
  ]
  await env.DB.batch(statements)
  return {
    ...game,
    whiteRatingAfter: next.a.rating,
    blackRatingAfter: next.b.rating,
  }
}
async function persistFinished(env: Env, before: Game, finished: Game) {
  let next = await save(env.DB, before, finished)
  if (next.status !== 'finished') return next
  const rated = await applyRatings(env, next)
  if (rated === next) return next
  try {
    return await save(env.DB, next, rated)
  } catch {
    return rated
  }
}
async function findMatch(
  env: Env,
  row: QueueRow,
  now: number,
): Promise<Game | null> {
  const band = 150 + Math.min(650, Math.floor((now - row.created_at) / 1000) * 25)
  const candidate = await env.DB.prepare(
    `SELECT * FROM queue WHERE pool = ? AND rated = ? AND id <> ? AND created_at > ? AND game_id IS NULL AND (? = 0 OR ABS(rating - ?) <= ?) ORDER BY ABS(rating - ?) ASC, created_at ASC LIMIT 1`,
  )
    .bind(
      row.pool,
      row.rated,
      row.id,
      now - 120000,
      row.rated,
      row.rating,
      band,
      row.rating,
    )
    .first<QueueRow>()
  if (!candidate) return null
  const me: Player = { id: row.player_id, name: row.name, sub: row.sub }
  const them: Player = {
    id: candidate.player_id,
    name: candidate.name,
    sub: candidate.sub,
  }
  const whiteFirst = Math.random() < 0.5
  const game = newGame(
    whiteFirst ? me : them,
    {
      minutes: row.minutes,
      increment: row.increment,
      public: false,
      color: 'w',
      rated: !!row.rated,
    },
    now,
  )
  game.white = whiteFirst ? me : them
  game.black = whiteFirst ? them : me
  game.status = 'playing'
  game.tickAt = now
  game.startedAt = now
  if (row.rated) {
    game.whiteRating = whiteFirst ? row.rating : candidate.rating
    game.blackRating = whiteFirst ? candidate.rating : row.rating
  }
  const claimed = await env.DB.prepare(
    'UPDATE queue SET game_id = ? WHERE id = ? AND game_id IS NULL',
  )
    .bind(game.id, candidate.id)
    .run()
  if (claimed.meta.changes !== 1) return null
  await insertGame(env.DB, game)
  await env.DB.prepare('DELETE FROM queue WHERE id = ?').bind(row.id).run()
  return game
}
export const app = new Hono<Context>()
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 4096,
    onError: (c) => c.json({ error: 'Request too large.' }, 413),
  }),
)
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  if (!c.env.DB || !c.env.APP_ORIGIN)
    return c.json({ error: 'The game database is not connected.' }, 503)
  const origin = new URL(c.req.url).origin
  const sameOrigin =
    isSameOriginRequest(c.req.raw, origin) ||
    isSameOriginRequest(c.req.raw, c.env.APP_ORIGIN) ||
    c.req.header('sec-fetch-site') === 'same-origin'
  if (c.req.method !== 'GET' && !sameOrigin)
    return c.json({ error: 'Cross-origin request refused.' }, 403)
  if (
    c.req.method !== 'GET' &&
    !c.req.header('content-type')?.startsWith('application/json')
  )
    return c.json({ error: 'Send JSON.' }, 415)
  if (Number(c.req.header('content-length') ?? 0) > 4096)
    return c.json({ error: 'Request too large.' }, 413)
  await initialize(c.env.DB)
  const token = getCookie(
    c,
    c.env.APP_ORIGIN.startsWith('https:') ? '__Host-rook' : 'rook-local',
  )
  const stored =
    token && /^[a-f0-9]{64}$/.test(token)
      ? await c.env.DB.prepare(
          'SELECT id, name FROM players WHERE token_hash = ? AND expires_at > ?',
        )
          .bind(await hash(token), Date.now())
          .first<{ id: string; name: string }>()
      : null
  const user = await authFor(c.env)?.getUser(c.req.raw)
  // Native account session (this app's own accounts). It wins over the
  // guest cookie: the account keeps its name, ratings and progress.
  const account = await accountForToken(
    c.env.DB,
    getCookie(c, accountCookieName(c.env.APP_ORIGIN)),
  ).catch(() => null)
  if (account) {
    const guest: Player = stored
      ? { ...stored, sub: `acct:${account.id}` }
      : {
          id: account.id,
          name: account.display_name,
          sub: `acct:${account.id}`,
        }
    c.set('player', playerForAccount(account, guest))
  } else if (stored) {
    // A claimed guest profile carries its own stable subject once it is
    // bound, so ratings and placement can attach to it. The signed-in
    // Freebuff subject, when present, still wins.
    let boundSub: string | null = user?.sub ?? null
    if (!boundSub) {
      const bound = await c.env.DB.prepare(
        'SELECT sub FROM player_profiles WHERE player_id = ? AND sub IS NOT NULL LIMIT 1',
      )
        .bind(stored.id)
        .first<{ sub: string }>()
      boundSub = bound?.sub ?? null
    }
    c.set('player', {
      ...stored,
      name: user?.name?.slice(0, 40) || stored.name,
      sub: boundSub,
    })
  }
  else if (c.req.path !== '/api/session')
    return c.json({ error: 'Refresh to join as a guest.' }, 401)
  await next()
})

// Stage F: public reads may sit in a browser/edge cache for a short life.
// Personal endpoints keep the private,no-store default from the auth middleware.
function publicCache(c: any, seconds = 60) {
  c.header('Cache-Control', `public, max-age=${seconds}, stale-while-revalidate=120`)
}
app.post('/api/session', async (c) => {
  let player = c.get('player')
  const user = await authFor(c.env)?.getUser(c.req.raw)
  if (!player) {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    player = {
      id: crypto.randomUUID(),
      name:
        user?.name?.slice(0, 40) ||
        `Guest ${Math.floor(1000 + Math.random() * 9000)}`,
      sub: user?.sub ?? null,
    }
    await c.env.DB.prepare(
      'INSERT INTO players (id, token_hash, name, expires_at) VALUES (?, ?, ?, ?)',
    )
      .bind(
        player.id,
        await hash(token),
        player.name,
        Date.now() + 30 * 86400000,
      )
      .run()
    const secure = c.env.APP_ORIGIN.startsWith('https:')
    setCookie(c, secure ? '__Host-rook' : 'rook-local', token, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: 30 * 86400,
    })
  }
  if (user && player.sub)
    await c.env.DB.prepare(
      'INSERT INTO profiles (sub, name, updated_at) VALUES (?, ?, ?) ON CONFLICT(sub) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at',
    )
      .bind(player.sub, player.name, Date.now())
      .run()
  let realtime = false
  if (c.env.REALTIME) {
    try {
      const ticket = (await createRealtimeTicket(c.env, {
        room: 'game:health',
        userId: player.id,
        origin: c.env.APP_ORIGIN,
        publish: false,
        presence: false,
      })) as { websocketUrl?: unknown }
      realtime = typeof ticket.websocketUrl === 'string'
    } catch {
      // A preview proxy may expose the binding without a usable ticket
      // service. Clients then use their polling fallback instead of logging a
      // failed realtime request on every reconnect.
      realtime = false
    }
  }
  return c.json({
    name: player.name,
    // Signed in means a native account or a Freebuff identity when its
    // values are set. Native accounts are always available.
    signedIn: !!(player.sub && player.sub.startsWith('acct:')) || !!user,
    authEnabled: true,
    realtime,
    ratings: player.sub ? await ratingsFor(c.env.DB, player.sub) : null,
  })
})
app.get('/api/games', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT state FROM games WHERE status = ? AND public = 1 AND created_at > ? ORDER BY created_at DESC LIMIT 20',
  )
    .bind('waiting', Date.now() - 1800000)
    .all<{ state: string }>()
  return c.json(
    rows.results.map((row) =>
      view(JSON.parse(row.state), c.get('player'), Date.now()),
    ),
  )
})
app.get('/api/history', async (c) => {
  const player = c.get('player')
  const rows = await c.env.DB.prepare(
    'SELECT state FROM games WHERE ((white_id = ? AND white_sub IS NULL) OR (black_id = ? AND black_sub IS NULL) OR white_sub = ? OR black_sub = ?) ORDER BY created_at DESC LIMIT 50',
  )
    .bind(player.id, player.id, player.sub, player.sub)
    .all<{ state: string }>()
  const games = rows.results.map((row) => {
    const game = JSON.parse(row.state) as Game
    const id =
      player.sub && game.white?.sub === player.sub
        ? game.white.id
        : player.sub && game.black?.sub === player.sub
          ? game.black.id
          : player.id
    return publicGame(game, id, Date.now())
  })
  // Aggregate completed games for this authenticated account, with indexed predicates.
  const stats = player.sub
    ? await c.env.DB.prepare(
        `SELECT COUNT(*) AS played, SUM(CASE WHEN (white_sub = ? AND json_extract(state, '$.result') = '1-0') OR (black_sub = ? AND json_extract(state, '$.result') = '0-1') THEN 1 ELSE 0 END) AS wins, SUM(CASE WHEN json_extract(state, '$.result') = '½-½' THEN 1 ELSE 0 END) AS draws FROM games WHERE status = 'finished' AND (white_sub = ? OR black_sub = ?)`,
      )
        .bind(player.sub, player.sub, player.sub, player.sub)
        .first()
    : null
  return c.json({ games, stats })
})
app.post('/api/games', async (c) => {
  const body = await c.req.json<{
    minutes: number
    increment: number
    public: boolean
    color: string
    days?: number | null
    variant?: string
    rated?: boolean
  }>()
  const days =
    body.days === undefined || body.days === null ? null : Number(body.days)
  if (days !== null && !(DAILY_CONTROLS as readonly number[]).includes(days))
    return c.json({ error: 'Choose 1, 3 or 7 days per move.' }, 400)
  if (
    (!days && !validControl(body.minutes, body.increment)) ||
    typeof body.public !== 'boolean' ||
    !['w', 'b', 'random'].includes(body.color)
  )
    return c.json({ error: 'Choose a time control and a side.' }, 400)
  const rated = body.rated === true
  const variant = normalizeVariant(body.variant)
  const player = c.get('player')
  if (variant !== 'standard' && rated)
    return c.json(
      { error: 'Variant games are casual; ratings use standard chess.' },
      400,
    )
  if (variant !== 'standard' && days !== null)
    return c.json({ error: 'Variants are live games only.' }, 400)
  if (rated) {
    const blocked = await moderationBlock(c.env.DB, profileKey(player), 'restrict')
    if (blocked) return c.json({ error: blocked, restricted: true }, 403)
  }
  if (rated && !player.sub)
    return c.json({ error: 'Sign in to play rated games.' }, 403)
  const admitted = await c.env.DB.prepare(
    'UPDATE players SET last_create = ? WHERE id = ? AND last_create < ?',
  )
    .bind(Date.now(), player.id, Date.now() - 5000)
    .run()
  if (!admitted.meta.changes)
    return c.json({ error: 'Wait a moment before creating another game.' }, 429)
  const active = await c.env.DB.prepare(
    "SELECT id FROM games WHERE status IN ('waiting', 'playing') AND (white_id = ? OR black_id = ?) AND created_at > ? LIMIT 5",
  )
    .bind(player.id, player.id, Date.now() - 86400000)
    .all()
  if (active.results.length >= 5)
    return c.json({ error: 'Finish or cancel an existing game first.' }, 409)
  const game = newGame(
    player,
    {
      minutes: body.minutes,
      increment: body.increment,
      public: body.public,
      rated,
      days,
      variant,
      color:
        body.color === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : (body.color as 'w' | 'b'),
    },
    Date.now(),
  )
  await insertGame(c.env.DB, game)
  return c.json(publicGame(game, player.id, Date.now()), 201)
})
app.get('/api/games/:id', async (c) => {
  let game = await load(c.env.DB, c.req.param('id'))
  if (!game) return c.json({ error: 'Game not found.' }, 404)
  const settled = settleClock(game, Date.now())
  if (settled !== game) {
    try {
      game = await persistFinished(c.env, game, settled)
      c.executionCtx.waitUntil(broadcast(c.env, game))
    } catch (error) {
      if (!(error instanceof GameError)) throw error
      game = (await load(c.env.DB, game.id))!
    }
  }
  return c.json(view(game, c.get('player'), Date.now()))
})
// Game review. The engine runs here, so every number the review shows is
// computed once on the server and stored with the game.
app.get('/api/games/:id/analysis', async (c) => {
  const id = c.req.param('id')
  const row = await c.env.DB.prepare(
    'SELECT report FROM game_analyses WHERE game_id = ?',
  )
    .bind(id)
    .first<{ report: string }>()
  return c.json({ report: row ? (JSON.parse(row.report) as GameReview) : null })
})
app.post('/api/analysis/position', async (c) => {
  const body = await c.req
    .json<{ fen?: string; depth?: number }>()
    .catch(() => ({}) as { fen?: string; depth?: number })
  if (typeof body.fen !== 'string')
    return c.json({ error: 'Send a FEN to analyse.' }, 400)
  try {
    const result = analyseFen(body.fen, {
      depth: reviewDepth(body.depth),
      nodes: 200_000,
      timeMs: 300,
    })
    return c.json({ fen: body.fen, ...result })
  } catch {
    return c.json({ error: 'That FEN is not a valid position.' }, 400)
  }
})
app.post('/api/games/:id/analyze', async (c) => {
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game) return c.json({ error: 'Game not found.' }, 404)
  if (game.status !== 'finished')
    return c.json({ error: 'Finish the game before analysis.' }, 400)
  if (game.variant !== 'standard' || game.startFen !== START_FEN)
    return c.json(
      { error: 'Game review covers standard chess from the usual start.' },
      400,
    )
  const player = c.get('player')
  if (!actorFor(game, player))
    return c.json({ error: 'Only the players in this game can analyse it.' }, 403)
  if (!(await puzzleCanSave(c.env.DB, player)))
    return c.json({ error: 'Claim a profile to save a game analysis.' }, 403)
  const analysisKey = profileKey(player)
  const ent = await entitlementsForAccount(c.env.DB, analysisKey)
  const depth = reviewDepth(c.req.query('depth'))
  if (depth >= 4 && !ent.deepAnalysis)
    return c.json(
      {
        error: 'Deep review at depth 4 is a Gold feature. Open Upgrade to unlock it.',
        upgrade: true,
      },
      403,
    )
  const stored = await c.env.DB.prepare(
    'SELECT report FROM game_analyses WHERE game_id = ?',
  )
    .bind(game.id)
    .first<{ report: string }>()
  if (stored && c.req.query('force') !== '1')
    return c.json({ report: JSON.parse(stored.report) as GameReview })
  // Reading a stored report is free; a new run spends one of the day's runs.
  const quota = await useQuota(c.env.DB, analysisKey, 'analysis', ent)
  if (!quota.ok)
    return c.json(
      {
        error: quotaMessage('analysis', quota.limit ?? 0, ent.tier),
        upgrade: true,
        used: quota.used,
        limit: quota.limit,
        resetsAt: quota.resetsAt,
      },
      403,
    )
  const report = await analyseGame(game, depth)
  await c.env.DB.prepare(
    'INSERT INTO game_analyses (game_id, owner_key, engine, depth, report, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(game_id) DO UPDATE SET owner_key = excluded.owner_key, engine = excluded.engine, depth = excluded.depth, report = excluded.report, created_at = excluded.created_at',
  )
    .bind(
      game.id,
      profileKey(player),
      report.engine,
      depth,
      JSON.stringify(report),
      report.createdAt,
    )
    .run()
  return c.json({ report })
})
app.get('/api/games/:id/chat', async (c) => {
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game) return c.json({ error: 'Game not found.' }, 404)
  const player = c.get('player')
  const after = Number(c.req.query('after') ?? 0)
  const rows = await c.env.DB.prepare(
    'SELECT id, player_id, name, body, created_at FROM chat_messages WHERE game_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT 100',
  )
    .bind(game.id, Number.isFinite(after) ? after : 0)
    .all<{
      id: string
      player_id: string
      name: string
      body: string
      created_at: number
    }>()
  return c.json({
    messages: rows.results.map((row) => ({
      id: row.id,
      name: row.name,
      body: row.body,
      createdAt: row.created_at,
      mine: row.player_id === player.id,
    })),
  })
})
app.post('/api/games/:id/chat', async (c) => {
  const body = await c.req.json<{ body?: string }>()
  const text =
    typeof body.body === 'string'
      ? body.body
          .replace(/[\u0000-\u001f\u007f]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300)
      : ''
  if (!text) return c.json({ error: 'Write a message first.' }, 400)
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game) return c.json({ error: 'Game not found.' }, 404)
  const player = c.get('player')
  if (!actorFor(game, player))
    return c.json({ error: 'Only seated players can send messages.' }, 403)
  const now = Date.now()
  const recent = await c.env.DB.prepare(
    'SELECT created_at FROM chat_messages WHERE game_id = ? AND player_id = ? ORDER BY created_at DESC LIMIT 1',
  )
    .bind(game.id, player.id)
    .first<{ created_at: number }>()
  if (recent && now - recent.created_at < 1000)
    return c.json({ error: 'Give the chat a second.' }, 429)
  const message = {
    id: crypto.randomUUID(),
    game_id: game.id,
    player_id: player.id,
    name: player.name,
    body: text,
    created_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO chat_messages (id, game_id, player_id, name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(
      message.id,
      message.game_id,
      message.player_id,
      message.name,
      message.body,
      message.created_at,
    )
    .run()
  return c.json(
    {
      message: {
        id: message.id,
        name: message.name,
        body: message.body,
        createdAt: message.created_at,
        mine: true,
      },
    },
    201,
  )
})
app.get('/api/bots', async (c) => {
  publicCache(c, 300)
  const engine = await engineStatus()
  return c.json({
    bots: BOTS.map(({ id, name, rating, tier, style, blurb, avatar, ratingRange, uciElo }) => ({
      id,
      name,
      rating,
      tier,
      style,
      blurb,
      avatar,
      ratingRange,
      uciElo,
    })),
    tiers: BOT_TIERS,
    engine,
  })
})
// One bot's profile: identity, its level, and the viewer's record against it.
app.get('/api/bots/:id', async (c) => {
  const bot = botById(c.req.param('id'))
  if (!bot) return c.json({ error: 'That bot does not exist.' }, 404)
  const player = c.get('player')
  const rows = await c.env.DB.prepare(
    'SELECT state FROM games WHERE status = ? AND json_extract(state, ?) = ?',
  )
    .bind('finished', '$.botId', bot.id)
    .all<{ state: string }>()
    .catch(() => ({ results: [] as { state: string }[] }))
  let games = 0
  let wins = 0
  let draws = 0
  let losses = 0
  for (const row of rows.results) {
    const game = JSON.parse(row.state) as Game
    const mine =
      game.white?.id === player.id || game.black?.id === player.id
    if (!mine) continue
    games += 1
    const botSeat = seatFor(game, botPlayer(bot).id)
    if (!botSeat) continue
    if (!game.result) {
      losses += 1
      continue
    }
    const mineSeat = botSeat === 'w' ? 'b' : 'w'
    const won = mineSeat === 'w' ? game.result === '1-0' : game.result === '0-1'
    const drawn = game.result === '½-½'
    if (drawn) draws += 1
    else if (won) wins += 1
    else losses += 1
  }
  const level = tuneLevel(bot.uciElo)
  const engine = await engineStatus()
  return c.json({
    bot: {
      id: bot.id,
      name: bot.name,
      rating: bot.rating,
      ratingRange: bot.ratingRange,
      tier: bot.tier,
      style: bot.style,
      blurb: bot.blurb,
      avatar: bot.avatar,
      uciElo: bot.uciElo,
      depth: level.depth,
      moveTimeMs: level.moveTimeMs,
      mistakeChance: level.mistakeChance,
      repertoire: bot.repertoire,
      openingSample: openingChoice([], bot, () => 0.5),
    },
    record: {
      games,
      wins,
      draws,
      losses,
      score: games ? Math.round(((wins + draws / 2) / games) * 100) : 0,
    },
    engine,
  })
})
app.post('/api/bots/:id/game', async (c) => {
  const bot = botById(c.req.param('id'))
  if (!bot) return c.json({ error: 'That bot does not exist.' }, 404)
  const body = await c.req.json<{
    minutes?: number
    increment?: number
    color?: string
  }>()
  const minutes = Number(body.minutes),
    increment = Number(body.increment)
  if (!validControl(minutes, increment))
    return c.json({ error: 'Choose a valid time control.' }, 400)
  if (!['w', 'b', 'random'].includes(body.color ?? ''))
    return c.json({ error: 'Choose a side.' }, 400)
  const player = c.get('player'),
    now = Date.now(),
    color: 'w' | 'b' =
      body.color === 'random'
        ? Math.random() < 0.5
          ? 'w'
          : 'b'
        : (body.color as 'w' | 'b')
  // Bot games are public so they take part in Watch while they run, exactly
  // like a human public game. They never enter the lobby because that list
  // only holds games still waiting for a seat.
  const game = newGame(
    player,
    {
      minutes,
      increment,
      public: true,
      color,
      rated: false,
      botId: bot.id,
    },
    now,
  )
  if (color === 'w') {
    game.black = botPlayer(bot)
    game.blackRating = bot.rating
  } else {
    game.white = botPlayer(bot)
    game.whiteRating = bot.rating
  }
  game.status = 'playing'
  game.tickAt = now
  game.startedAt = now
  await insertGame(c.env.DB, game)
  c.executionCtx.waitUntil(broadcast(c.env, game))
  return c.json(view(game, player, Date.now()), 201)
})
/** Lets the seated player ask the bot to take its turn. Idempotent. */
app.post('/api/games/:id/bot', async (c) => {
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game) return c.json({ error: 'Game not found.' }, 404)
  const player = c.get('player')
  if (!seatFor(game, actorFor(game, player)))
    return c.json({ error: 'Only the players can change this game.' }, 403)
  if (!game.botId) return c.json({ error: 'This game has no bot.' }, 400)
  const now = Date.now()
  let next = settleClock(game, now)
  next = await botTurn(next, now)
  if (next !== game) next = await persistFinished(c.env, game, next)
  c.executionCtx.waitUntil(broadcast(c.env, next))
  return c.json(view(next, player, Date.now()))
})
app.post('/api/games/:id/:action', async (c) => {
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game) return c.json({ error: 'Game not found.' }, 404)
  const player = c.get('player'),
    action = c.req.param('action'),
    now = Date.now()
  const body = await c.req.json<{
    revision?: number
    from?: string
    to?: string
    promotion?: string
    drop?: string
  }>()
  const actor = actorFor(game, player)
  const seat = seatFor(game, actor)
  let next: Game
  if (action === 'join') next = actor ? game : joinGame(game, player, now)
  else {
    if (!seat)
      return c.json({ error: 'Only the players can change this game.' }, 403)
    if (body.revision !== game.revision)
      return c.json({ error: 'The board changed. Try again.' }, 409)
    next = settleClock(game, now)
    if (next === game) {
      if (action === 'cancel' && game.status === 'waiting')
        next = { ...game, status: 'cancelled' }
      else if (action === 'rematch') {
        if (game.botId)
          throw new GameError('Bot games start a fresh game, not a rematch.')
        if (game.status !== 'finished' || !game.white || !game.black)
          throw new GameError('Finish the game before a rematch.')
        if (game.rematchGameId)
          throw new GameError('A rematch is already ready.')
        if (game.rematchOffer && game.rematchOffer !== seat) {
          const fresh = newGame(
            game.black,
            {
              minutes: game.minutes,
              increment: game.increment,
              public: false,
              color: 'w',
              rated: game.rated,
              days: game.days,
              variant: game.variant,
            },
            now,
          )
          fresh.black = game.white
          fresh.status = 'playing'
          fresh.tickAt = now
          fresh.whiteRating = game.blackRating
          fresh.blackRating = game.whiteRating
          await insertGame(c.env.DB, fresh)
          next = { ...game, rematchOffer: null, rematchGameId: fresh.id }
        } else next = { ...game, rematchOffer: seat }
      } else if (action === 'rematch-decline')
        next = { ...game, rematchOffer: null }
      else if (game.status !== 'playing')
        return c.json({ error: 'This game is not in play.' }, 409)
      else if (action === 'move') {
        next = moveGame(
          game,
          actor,
          body.from ?? '',
          body.to ?? '',
          body.promotion,
          now,
          body.drop,
        )
        // The bot answers in the same request, so the board, clocks and move
        // list see one authoritative revision.
        next = await botTurn(next, now)
      }
      else if (action === 'abort') {
        if (game.moves.length > 0)
          throw new GameError('You can only abort before the first move.')
        next = { ...game, status: 'cancelled', reason: 'Aborted', drawOffer: null }
      } else if (action === 'resign')
        next = finish(game, seat === 'w' ? '0-1' : '1-0', 'Resignation', now)
      else if (action === 'draw') {
        if (game.botId) {
          // A bot answers at once: it agrees when the position is lost for it.
          const bot = botById(game.botId)
          const turn = game.fen.split(' ')[1]
          const raw = bot ? evaluateFen(game.fen, bot) : 0
          const forBot = turn === (seat === 'w' ? 'b' : 'w') ? raw : -raw
          next =
            forBot <= -150
              ? finish(game, '½-½', 'Draw agreed', now)
              : { ...game, drawOffer: null }
        } else
          next =
            game.drawOffer && game.drawOffer !== seat
              ? finish(game, '½-½', 'Draw agreed', now)
              : { ...game, drawOffer: seat }
      } else if (action === 'decline') next = { ...game, drawOffer: null }
      else if (action === 'takeback')
        next = game.botId
          ? undoMoves(game, actor, now)
          : game.takebackOffer && game.takebackOffer !== seat
            ? undoMoves(
                game,
                (game.takebackOffer === 'w' ? game.white : game.black)?.id ??
                  '',
                now,
              )
            : { ...game, takebackOffer: seat }
      else if (action === 'takeback-decline')
        next = { ...game, takebackOffer: null }
      else return c.json({ error: 'Unknown action.' }, 400)
    }
  }
  if (next !== game) next = await persistFinished(c.env, game, next)
  c.executionCtx.waitUntil(broadcast(c.env, next))
  return c.json(view(next, player, Date.now()))
})
app.post('/api/quickmatch', async (c) => {
  const body = await c.req.json<{
    minutes: number
    increment: number
    rated: boolean
    variant?: string
  }>()
  if (!validControl(body.minutes, body.increment))
    return c.json({ error: 'Choose a valid time control.' }, 400)
  if (body.rated && body.variant && body.variant !== 'standard')
    return c.json({ error: 'Quick match runs standard chess.' }, 400)
  if (typeof body.rated !== 'boolean')
    return c.json({ error: 'Choose rated or casual.' }, 400)
  const player = c.get('player')
  if (body.rated) {
    const blocked = await moderationBlock(c.env.DB, profileKey(player), 'restrict')
    if (blocked) return c.json({ error: blocked, restricted: true }, 403)
  }
  if (body.rated && !player.sub)
    return c.json({ error: 'Sign in to play rated games.' }, 403)
  // A player with an open tournament game must finish it first: a casual queue
  // game cannot stand in for a tournament pairing.
  const openTournament = await c.env.DB.prepare(
    "SELECT id FROM games WHERE tournament_id IS NOT NULL AND status IN ('waiting', 'playing') AND (white_id = ? OR black_id = ? OR white_sub = ? OR black_sub = ?) LIMIT 1",
  )
    .bind(player.id, player.id, player.sub ?? '', player.sub ?? '')
    .first<{ id: string }>()
  if (openTournament)
    return c.json({ error: 'Finish your tournament game first.' }, 409)
  const now = Date.now(),
    pool = categoryFor(body.minutes, body.increment),
    key = queueKey(player)
  const state = player.sub
    ? await ensureRating(c.env.DB, player.sub, pool)
    : { rating: DEFAULT_RATING, deviation: DEFAULT_DEVIATION, games: 0 }
  await c.env.DB.prepare('DELETE FROM queue WHERE id = ? OR created_at < ?')
    .bind(key, now - 120000)
    .run()
  const row: QueueRow = {
    id: key,
    sub: player.sub,
    player_id: player.id,
    name: player.name,
    pool,
    rating: state.rating,
    deviation: state.deviation,
    rated: body.rated ? 1 : 0,
    minutes: body.minutes,
    increment: body.increment,
    created_at: now,
    game_id: null,
  }
  const game = await findMatch(c.env, row, now)
  if (game) return c.json({ game: view(game, player, Date.now()) }, 201)
  await c.env.DB.prepare(
    'INSERT INTO queue (id, sub, player_id, name, pool, rating, deviation, rated, minutes, increment, created_at, game_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)',
  )
    .bind(
      row.id,
      row.sub,
      row.player_id,
      row.name,
      row.pool,
      row.rating,
      row.deviation,
      row.rated,
      row.minutes,
      row.increment,
      row.created_at,
    )
    .run()
  return c.json({ waiting: true, waited: 0 })
})
app.get('/api/quickmatch', async (c) => {
  const player = c.get('player'),
    key = queueKey(player),
    now = Date.now()
  const row = await c.env.DB.prepare('SELECT * FROM queue WHERE id = ?')
    .bind(key)
    .first<QueueRow>()
  if (!row) return c.json({ waiting: false, waited: 0 })
  if (row.game_id) {
    const game = await load(c.env.DB, row.game_id)
    await c.env.DB.prepare('DELETE FROM queue WHERE id = ?').bind(key).run()
    if (game)
      return c.json({
        game: view(game, player, Date.now()),
        waited: Math.floor((now - row.created_at) / 1000),
      })
  }
  const game = await findMatch(c.env, row, now)
  if (game) return c.json({ game: view(game, player, Date.now()) })
  return c.json({
    waiting: true,
    waited: Math.floor((now - row.created_at) / 1000),
  })
})
app.post('/api/quickmatch/cancel', async (c) => {
  await c.env.DB.prepare('DELETE FROM queue WHERE id = ?')
    .bind(queueKey(c.get('player')))
    .run()
  return c.json({ waiting: false })
})
app.get('/api/puzzles', async (c) => {
  const player = c.get('player'),
    key = queueKey(player),
    stats = await readPuzzleStats(c.env.DB, key),
    canSave = await puzzleCanSave(c.env.DB, player),
    daily = dailyPuzzle()
  const attempt = await c.env.DB.prepare(
    'SELECT solved FROM puzzle_attempts WHERE player_key = ? AND puzzle_id = ?',
  )
    .bind(key, daily.id)
    .first<{ solved: number }>()
  const exclude = c.req.query('exclude') ?? null
  const theme = themeById(c.req.query('theme'))
  const difficulty = difficultyById(c.req.query('difficulty'))
  const attempts = await c.env.DB.prepare(
    'SELECT puzzle_id, solved FROM puzzle_attempts WHERE player_key = ? LIMIT 300',
  )
    .bind(key)
    .all<{ puzzle_id: string; solved: number }>()
  const attempted = attempts.results.map((row) => row.puzzle_id)
  const solved = attempts.results
    .filter((row) => row.solved)
    .map((row) => row.puzzle_id)
  const next = nextPuzzle(
    stats,
    puzzleById(exclude ?? '') ? exclude : null,
    attempted,
    solved,
    { theme, difficulty: difficulty?.id ?? null },
  )
  const solvedSet = new Set(solved)
  const themeProgress = PUZZLE_THEMES.map((name) => {
    const inTheme = PUZZLES.filter((p) => p.themes.includes(name))
    return {
      theme: name,
      total: inTheme.length,
      solved: inTheme.filter((p) => solvedSet.has(p.id)).length,
      bestStreak: stats.bestStreak,
    }
  })
  return c.json({
    stats,
    canSave,
    themes: PUZZLE_THEMES,
    difficulties: PUZZLE_DIFFICULTIES,
    filter: { theme, difficulty: difficulty?.id ?? null },
    bank: { total: PUZZLES.length, solved: solved.length },
    themeProgress,
    daily: { puzzle: puzzleView(daily), solved: attempt ? !!attempt.solved : null },
    next: next ? puzzleView(next) : null,
  })
})
app.get('/api/puzzles/:id', async (c) => {
  const puzzle = puzzleById(c.req.param('id'))
  if (!puzzle) return c.json({ error: 'Puzzle not found.' }, 404)
  const player = c.get('player')
  const stats = await readPuzzleStats(c.env.DB, queueKey(player))
  return c.json({
    puzzle: puzzleView(puzzle),
    stats,
    canSave: await puzzleCanSave(c.env.DB, player),
  })
})
/** One solver move, checked on the server against the stored line. */
app.post('/api/puzzles/:id/move', async (c) => {
  const puzzle = puzzleById(c.req.param('id'))
  if (!puzzle) return c.json({ error: 'Puzzle not found.' }, 404)
  type MoveBody = {
    ply?: number
    from?: string
    to?: string
    promotion?: string
  }
  const body = await c.req
    .json<MoveBody>()
    .catch(() => ({}) as MoveBody)
  if (
    !Number.isInteger(body.ply) ||
    typeof body.from !== 'string' ||
    typeof body.to !== 'string'
  )
    return c.json({ error: 'Send a move and its ply.' }, 400)
  const player = c.get('player')
  const check = checkPuzzleMove(
    puzzle,
    body.ply as number,
    body.from,
    body.to,
    body.promotion,
  )
  const canSave = await puzzleCanSave(c.env.DB, player)
  // A real miss and a solve both count as the first attempt; a repeat never
  // does, and an illegal move is a client bug rather than an attempt.
  const result =
    canSave && (check.solved || check.reason === 'wrong')
      ? await recordPuzzleAttempt(
          c.env.DB,
          queueKey(player),
          puzzle,
          check.solved,
          Date.now(),
        )
      : null
  return c.json({ ...check, canSave, result })
})
app.post('/api/puzzles/:id/hint', async (c) => {
  const puzzle = puzzleById(c.req.param('id'))
  if (!puzzle) return c.json({ error: 'Puzzle not found.' }, 404)
  const body = await c.req
    .json<{ ply?: number }>()
    .catch(() => ({}) as { ply?: number })
  const spot = hintFor(puzzle, Number(body.ply ?? 0))
  return c.json({
    hint: spot
      ? `Look at the ${spot.piece} on ${spot.square}.`
      : 'Look for a forcing move.',
    square: spot?.square ?? null,
  })
})
app.post('/api/puzzles/:id/solution', async (c) => {
  const puzzle = puzzleById(c.req.param('id'))
  if (!puzzle) return c.json({ error: 'Puzzle not found.' }, 404)
  const player = c.get('player')
  const canSave = await puzzleCanSave(c.env.DB, player)
  if (canSave)
    await recordPuzzleAttempt(
      c.env.DB,
      queueKey(player),
      puzzle,
      false,
      Date.now(),
    )
  return c.json({ san: solutionSan(puzzle), canSave })
})
// Puzzle Rush is a run held on the server: the queue, the clock, the score and
// every move check live in `rush_runs`, so no line is ever sent to the browser.
app.get('/api/puzzle-rush', async (c) => {
  const mode = rushMode(c.req.query('mode') ?? '3')
  if (!mode) return c.json({ error: 'Choose a rush mode.' }, 400)
  const key = queueKey(c.get('player'))
  const best = await c.env.DB.prepare(
    'SELECT best FROM rush_scores WHERE player_key = ? AND mode = ?',
  )
    .bind(key, mode.id)
    .first<{ best: number }>()
  const rows = await c.env.DB.prepare(
    'SELECT name, best FROM rush_scores WHERE mode = ? AND best > 0 ORDER BY best DESC, updated_at ASC LIMIT 10',
  )
    .bind(mode.id)
    .all<{ name: string; best: number }>()
  return c.json({
    mode: mode.id,
    best: best?.best ?? 0,
    rows: rows.results.map((row, index) => ({ rank: index + 1, ...row })),
    canSave: await puzzleCanSave(c.env.DB, c.get('player')),
  })
})
/** Start a run. One live run per player; the queue and clock are server state. */
app.post('/api/puzzle-rush/run', async (c) => {
  const body = await c.req
    .json<{ mode?: string }>()
    .catch(() => ({}) as { mode?: string })
  const mode = rushMode(body.mode ?? '')
  if (!mode) return c.json({ error: 'Choose a rush mode.' }, 400)
  const player = c.get('player')
  const key = queueKey(player)
  const profile = await profileRowByKey(c.env.DB, profileKey(player))
  const canSave = !!profile
  if (canSave) {
    // Rush runs are part of the daily allowance on the Free plan.
    const ent = await entitlementsForAccount(c.env.DB, profileKey(player))
    const quota = await useQuota(c.env.DB, profileKey(player), 'rush', ent)
    if (!quota.ok)
      return c.json(
        {
          error: quotaMessage('rush', quota.limit ?? 0, ent.tier),
          upgrade: true,
          resetsAt: quota.resetsAt,
        },
        403,
      )
  }
  const now = Date.now()
  await c.env.DB.prepare(
    "UPDATE rush_runs SET status = 'over', finished_at = ? WHERE player_key = ? AND status = 'running'",
  )
    .bind(now, key)
    .run()
  const order = rushQueue()
  const row: RushRunRow = {
    id: crypto.randomUUID(),
    player_key: key,
    mode: mode.id,
    name: profile?.display_name ?? player.name,
    puzzle_id: order[0] ?? null,
    ply: 0,
    score: 0,
    strikes: 0,
    solved_ids: '[]',
    remaining: JSON.stringify(order.slice(1)),
    started_at: now,
    ends_at: mode.seconds ? now + mode.seconds * 1000 : 0,
    status: 'running',
    finished_at: null,
  }
  await c.env.DB.prepare(
    'INSERT INTO rush_runs (id, player_key, mode, name, puzzle_id, ply, score, strikes, solved_ids, remaining, started_at, ends_at, status, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      row.id,
      row.player_key,
      row.mode,
      row.name,
      row.puzzle_id,
      row.ply,
      row.score,
      row.strikes,
      row.solved_ids,
      row.remaining,
      row.started_at,
      row.ends_at,
      row.status,
      row.finished_at,
    )
    .run()
  return c.json(await rushPayload(row, canSave))
})
/** Reload a run: the client reads its state from here, never from the URL. */
app.get('/api/puzzle-rush/run/:id', async (c) => {
  const player = c.get('player')
  const canSave = await puzzleCanSave(c.env.DB, player)
  const row = await readRushRun(c.env.DB, c.req.param('id'))
  if (!row || row.player_key !== queueKey(player))
    return c.json({ error: 'Rush run not found.' }, 404)
  const now = Date.now()
  if (row.status === 'running' && row.ends_at > 0 && now >= row.ends_at) {
    const done = await finishRushRun(c.env.DB, row, canSave, now)
    return c.json({
      ...(await rushPayload(done.row, canSave)),
      best: done.best,
      saved: done.saved,
      ended: 'time',
    })
  }
  return c.json(await rushPayload(row, canSave))
})
/** One rush move, checked against the stored line on the server. */
app.post('/api/puzzle-rush/run/:id/move', async (c) => {
  type MoveBody = { from?: string; to?: string; promotion?: string }
  const body = await c.req
    .json<MoveBody>()
    .catch(() => ({}) as MoveBody)
  const player = c.get('player')
  const canSave = await puzzleCanSave(c.env.DB, player)
  const row = await readRushRun(c.env.DB, c.req.param('id'))
  if (!row || row.player_key !== queueKey(player))
    return c.json({ error: 'Rush run not found.' }, 404)
  if (row.status !== 'running')
    return c.json({ error: 'This rush run has finished.' }, 409)
  const now = Date.now()
  if (row.ends_at > 0 && now >= row.ends_at) {
    const done = await finishRushRun(c.env.DB, row, canSave, now)
    return c.json({
      correct: false,
      strike: false,
      finished: true,
      message: 'Time is up.',
      ...(await rushPayload(done.row, canSave)),
      best: done.best,
      saved: done.saved,
    })
  }
  if (typeof body.from !== 'string' || typeof body.to !== 'string')
    return c.json({ error: 'Send a move.' }, 400)
  const puzzle = row.puzzle_id ? puzzleById(row.puzzle_id) : null
  if (!puzzle) return c.json({ error: 'No puzzle on this run.' }, 409)
  const check = checkPuzzleMove(
    puzzle,
    row.ply,
    body.from,
    body.to,
    body.promotion,
  )
  if (!check.correct) {
    // An illegal move is a client bug: it is refused without a strike.
    if (check.reason !== 'wrong')
      return c.json({
        ...check,
        strike: false,
        run: rushState(row),
        canSave,
      })
    const strikes = row.strikes + 1
    const solvedIds: string[] = JSON.parse(row.solved_ids)
    let next: RushRunRow = { ...row, strikes }
    next = await issueRushPuzzle(c.env.DB, next, solvedIds, [
      ...solvedIds,
      puzzle.id,
    ])
    if (row.mode === 'survival' && strikes >= 3) {
      const done = await finishRushRun(c.env.DB, next, canSave, now)
      return c.json({
        ...check,
        strike: true,
        finished: true,
        message: 'Three misses. The run is over.',
        ...(await rushPayload(done.row, canSave)),
        best: done.best,
        saved: done.saved,
      })
    }
    return c.json({
      ...check,
      strike: true,
      message: 'Miss. Next position.',
      ...(await rushPayload(next, canSave)),
    })
  }
  if (check.solved) {
    const solvedIds: string[] = [...JSON.parse(row.solved_ids), puzzle.id]
    const scored: RushRunRow = { ...row, score: row.score + 1 }
    const next = await issueRushPuzzle(
      c.env.DB,
      scored,
      solvedIds,
      solvedIds,
    )
    return c.json({
      ...check,
      strike: false,
      ...(await rushPayload(next, canSave)),
    })
  }
  const moved: RushRunRow = { ...row, ply: check.ply }
  await writeRushRun(c.env.DB, moved)
  return c.json({
    ...check,
    strike: false,
    ...(await rushPayload(moved, canSave)),
  })
})
/** End a run early; the server decides whether the score is written. */
app.post('/api/puzzle-rush/run/:id/end', async (c) => {
  const player = c.get('player')
  const canSave = await puzzleCanSave(c.env.DB, player)
  const row = await readRushRun(c.env.DB, c.req.param('id'))
  if (!row || row.player_key !== queueKey(player))
    return c.json({ error: 'Rush run not found.' }, 404)
  if (row.status !== 'running')
    return c.json({
      ...(await rushPayload(row, canSave)),
      best: 0,
      saved: false,
    })
  const done = await finishRushRun(c.env.DB, row, canSave, Date.now())
  return c.json({
    ...(await rushPayload(done.row, canSave)),
    best: done.best,
    saved: done.saved,
    ended: 'self',
  })
})
app.post('/api/puzzles/result', async (c) => {
  const body = await c.req.json<{ id?: string; solved?: boolean }>()
  const puzzle = typeof body.id === 'string' ? puzzleById(body.id) : null
  if (!puzzle || typeof body.solved !== 'boolean')
    return c.json({ error: 'Send a puzzle and a result.' }, 400)
  const player = c.get('player')
  if (!(await puzzleCanSave(c.env.DB, player)))
    return c.json(
      { error: 'Claim a profile to save puzzle progress.' },
      403,
    )
  return c.json(
    await recordPuzzleAttempt(
      c.env.DB,
      queueKey(player),
      puzzle,
      body.solved,
      Date.now(),
    ),
  )
})
// Guided lessons. A drill step is played through the same server check the
// trainer uses; the client only ever receives a view of the position.
app.get('/api/lessons', async (c) => {
  publicCache(c, 300)
  const player = c.get('player')
  const key = queueKey(player)
  const canSave = await puzzleCanSave(c.env.DB, player)
  const rows = await c.env.DB.prepare(
    'SELECT lesson_id, step FROM lesson_progress WHERE player_key = ?',
  )
    .bind(key)
    .all<{ lesson_id: string; step: number }>()
  const progress = new Map(
    rows.results.map((row) => [row.lesson_id, row.step] as const),
  )
  const views = LESSONS.map((lesson) =>
    lessonView(lesson, progress.get(lesson.id) ?? -1),
  )
  const viewById = new Map(views.map((v) => [v.id, v] as const))
  const chapters = LESSON_CHAPTERS.map((chapter) => {
    const items = chapter.lessonIds
      .map((id) => viewById.get(id))
      .filter((v): v is NonNullable<typeof v> => !!v)
    const done = items.filter((v) => v.completed).length
    return {
      id: chapter.id,
      title: chapter.title,
      total: items.length,
      done,
      lessonIds: items.map((v) => v.id),
    }
  })
  const continueAt =
    LESSONS.map((lesson) => viewById.get(lesson.id)).find(
      (v) => v && !v.completed && v.completedStep >= 0,
    ) ??
    views.find((v) => !v.completed) ??
    null
  return c.json({
    lessons: views,
    chapters,
    continueAt: continueAt
      ? { id: continueAt.id, step: continueAt.completedStep + 1 }
      : null,
    practice: PUZZLES.length,
    canSave,
  })
})
/** Open a lesson step: the drill view and the stored progress. */
app.post('/api/lessons/:id/start', async (c) => {
  const lesson = lessonById(c.req.param('id'))
  if (!lesson) return c.json({ error: 'Lesson not found.' }, 404)
  const body = await c.req
    .json<{ step?: number }>()
    .catch(() => ({}) as { step?: number })
  const player = c.get('player')
  const key = queueKey(player)
  const canSave = await puzzleCanSave(c.env.DB, player)
  if (canSave) {
    // Lesson pages are part of the daily allowance on the Free plan.
    const ent = await entitlementsForAccount(c.env.DB, profileKey(player))
    const quota = await useQuota(c.env.DB, profileKey(player), 'lesson', ent)
    if (!quota.ok)
      return c.json(
        {
          error: quotaMessage('lesson', quota.limit ?? 0, ent.tier),
          upgrade: true,
          resetsAt: quota.resetsAt,
        },
        403,
      )
  }
  const completedStep = await readLessonStep(c.env.DB, key, lesson.id)
  const step = lessonStepAt(lesson, body.step)
  return c.json({
    lesson: lessonView(lesson, completedStep),
    step,
    drill: lessonDrillView(lesson, step),
    completedStep,
    canSave,
  })
})
/** One drill move, checked against the stored line on the server. */
app.post('/api/lessons/:id/move', async (c) => {
  const lesson = lessonById(c.req.param('id'))
  if (!lesson) return c.json({ error: 'Lesson not found.' }, 404)
  type MoveBody = {
    step?: number
    ply?: number
    from?: string
    to?: string
    promotion?: string
  }
  const body = await c.req
    .json<MoveBody>()
    .catch(() => ({}) as MoveBody)
  const step = lessonStepAt(lesson, body.step)
  const puzzle = lesson.steps[step]?.puzzleId
    ? puzzleById(lesson.steps[step].puzzleId as string)
    : null
  if (!puzzle)
    return c.json({ error: 'This step has no position to play.' }, 400)
  if (
    !Number.isInteger(body.ply) ||
    typeof body.from !== 'string' ||
    typeof body.to !== 'string'
  )
    return c.json({ error: 'Send a move and its ply.' }, 400)
  const player = c.get('player')
  const key = queueKey(player)
  const canSave = await puzzleCanSave(c.env.DB, player)
  const check = checkPuzzleMove(
    puzzle,
    body.ply as number,
    body.from,
    body.to,
    body.promotion,
  )
  if (!check.correct)
    return c.json({
      ...check,
      step,
      canSave,
      saved: false,
      completedStep: await readLessonStep(c.env.DB, key, lesson.id),
      next: null,
    })
  if (!check.solved)
    return c.json({
      ...check,
      step,
      canSave,
      saved: false,
      completedStep: await readLessonStep(c.env.DB, key, lesson.id),
      next: null,
    })
  const completedStep = canSave
    ? await markLessonStep(c.env.DB, key, lesson.id, step, Date.now())
    : await readLessonStep(c.env.DB, key, lesson.id)
  const nextStep = step + 1 < lesson.steps.length ? step + 1 : null
  return c.json({
    ...check,
    step,
    canSave,
    saved: canSave,
    completedStep,
    done: nextStep === null,
    next:
      nextStep === null
        ? null
        : {
            step: nextStep,
            title: lesson.steps[nextStep].title,
            drill: lessonDrillView(lesson, nextStep),
          },
  })
})
/** Mark a step read, which is what the Next button does. */
app.post('/api/lessons/:id/step', async (c) => {
  const lesson = lessonById(c.req.param('id'))
  if (!lesson) return c.json({ error: 'Lesson not found.' }, 404)
  const body = await c.req
    .json<{ step?: number }>()
    .catch(() => ({}) as { step?: number })
  const player = c.get('player')
  const key = queueKey(player)
  const canSave = await puzzleCanSave(c.env.DB, player)
  const step = lessonStepAt(lesson, body.step)
  const completedStep = canSave
    ? await markLessonStep(c.env.DB, key, lesson.id, step, Date.now())
    : await readLessonStep(c.env.DB, key, lesson.id)
  const nextStep = step + 1 < lesson.steps.length ? step + 1 : null
  return c.json({
    step,
    canSave,
    saved: canSave,
    completedStep,
    done: nextStep === null,
    next:
      nextStep === null
        ? null
        : {
            step: nextStep,
            title: lesson.steps[nextStep].title,
            drill: lessonDrillView(lesson, nextStep),
          },
  })
})
app.post('/api/lessons/:id/hint', async (c) => {
  const lesson = lessonById(c.req.param('id'))
  if (!lesson) return c.json({ error: 'Lesson not found.' }, 404)
  const body = await c.req
    .json<{ step?: number; ply?: number }>()
    .catch(() => ({}) as { step?: number; ply?: number })
  const step = lessonStepAt(lesson, body.step)
  const puzzle = lesson.steps[step]?.puzzleId
    ? puzzleById(lesson.steps[step].puzzleId as string)
    : null
  if (!puzzle) return c.json({ error: 'This step has no position.' }, 400)
  const spot = hintFor(puzzle, Number(body.ply ?? 0))
  return c.json({
    hint: spot
      ? `Look at the ${spot.piece} on ${spot.square}.`
      : 'Look for a forcing move.',
    square: spot?.square ?? null,
  })
})
/** Reveal the line for a drill. It does not complete the step. */
app.post('/api/lessons/:id/solution', async (c) => {
  const lesson = lessonById(c.req.param('id'))
  if (!lesson) return c.json({ error: 'Lesson not found.' }, 404)
  const body = await c.req
    .json<{ step?: number }>()
    .catch(() => ({}) as { step?: number })
  const step = lessonStepAt(lesson, body.step)
  const puzzle = lesson.steps[step]?.puzzleId
    ? puzzleById(lesson.steps[step].puzzleId as string)
    : null
  if (!puzzle) return c.json({ error: 'This step has no position.' }, 400)
  return c.json({
    san: solutionSan(puzzle),
    step,
    canSave: await puzzleCanSave(c.env.DB, c.get('player')),
    saved: false,
  })
})
app.get('/api/tournaments', async (c) => {
  const player = c.get('player')
  const myKey = queueKey(player)
  const rows = await c.env.DB.prepare(
    'SELECT * FROM tournaments ORDER BY created_at DESC LIMIT 20',
  ).all<TournamentRow>()
  const now = Date.now()
  const tournaments = []
  for (const row of rows.results) {
    const tournament = tournamentFromRow(row)
    const [games, entries] = await Promise.all([
      tournamentGames(c.env.DB, tournament.id),
      tournamentEntries(c.env.DB, tournament.id),
    ])
    const active = games.filter(
      (game) => game.status === 'waiting' || game.status === 'playing',
    )
    const played = roundsPlayed(games)
    const champion =
      tournament.format === 'knockout'
        ? knockoutChampion(await syncKnockout(c.env, tournament, now))
        : null
    const status = tournamentStatus(
      tournament,
      played,
      active.length,
      now,
      !!champion,
    )
    const table = standings(
      entries.map((entry) => ({
        ...entryFromRow(entry),
        joinedAt: entry.joined_at,
      })),
      tournamentScores(games),
    )
    tournaments.push({
      ...tournament,
      status,
      roundsPlayed: played,
      entrantCount: entries.length,
      activeGames: active.length,
      joined: entries.some((entry) => entry.player_key === myKey),
      host: tournament.createdBy === myKey,
      winner:
        status === 'finished'
          ? (table.find((row) => row.playerKey === champion) ?? winnerOf(table))
          : null,
    })
  }
  return c.json({ tournaments })
})
app.post('/api/tournaments', async (c) => {
  const player = c.get('player')
  const check = validateTournament(await c.req.json())
  if ('error' in check) return c.json({ error: check.error }, 400)
  const { value } = check
  if (value.rated && !player.sub)
    return c.json({ error: 'Sign in to create a rated tournament.' }, 403)
  const now = Date.now()
  const tournament: Tournament = {
    id: crypto.randomUUID(),
    name: value.name,
    description: value.description,
    format: value.format,
    minutes: value.minutes,
    increment: value.increment,
    variant: value.variant,
    rounds: value.rounds,
    durationMinutes: value.durationMinutes,
    rated: value.rated,
    startsAt: now,
    // The host starts the event, so the window opens then. Swiss and knockout
    // events end on their last result; the long window is a safety cap so an
    // abandoned event can still be retired.
    endsAt: now + 7 * 86400000,
    startedAt: null,
    createdAt: now,
    createdBy: queueKey(player),
  }
  await c.env.DB.prepare(
    'INSERT INTO tournaments (id, name, description, format, minutes, increment, variant, rounds, duration_minutes, rated, starts_at, ends_at, started_at, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      tournament.id,
      tournament.name,
      tournament.description,
      tournament.format,
      tournament.minutes,
      tournament.increment,
      tournament.variant,
      tournament.rounds,
      tournament.durationMinutes,
      Number(tournament.rated),
      tournament.startsAt,
      tournament.endsAt,
      null,
      tournament.createdAt,
      tournament.createdBy,
    )
    .run()
  return c.json(await tournamentDetail(c.env, tournament, player), 201)
})
app.get('/api/tournaments/:id', async (c) => {
  const tournament = await loadTournament(c.env.DB, c.req.param('id'))
  if (!tournament) return c.json({ error: 'Tournament not found.' }, 404)
  return c.json(await tournamentDetail(c.env, tournament, c.get('player')))
})
app.post('/api/tournaments/:id/join', async (c) => {
  const player = c.get('player')
  const tournament = await loadTournament(c.env.DB, c.req.param('id'))
  if (!tournament) return c.json({ error: 'Tournament not found.' }, 404)
  const [games, entries] = await Promise.all([
    tournamentGames(c.env.DB, tournament.id),
    tournamentEntries(c.env.DB, tournament.id),
  ])
  const active = games.filter(
    (game) => game.status === 'waiting' || game.status === 'playing',
  )
  const played = roundsPlayed(games)
  const status = tournamentStatus(tournament, played, active.length, Date.now())
  if (status === 'finished')
    return c.json({ error: 'This tournament has finished.' }, 409)
  // The entrant list closes when the host starts the event.
  if (tournament.startedAt || status !== 'upcoming')
    return c.json({ error: 'This tournament has already started.' }, 409)
  if (tournament.rated && !player.sub)
    return c.json({ error: 'Sign in to join a rated tournament.' }, 403)
  if (tournament.format === 'swiss' && played > 0)
    return c.json({ error: 'Swiss tournaments lock after the first round.' }, 409)
  if (!entries.some((entry) => entry.player_key === queueKey(player)))
    await c.env.DB.prepare(
      'INSERT INTO tournament_entries (tournament_id, player_key, player_id, name, sub, joined_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(
        tournament.id,
        queueKey(player),
        player.id,
        player.name,
        player.sub,
        Date.now(),
      )
      .run()
  return c.json(await tournamentDetail(c.env, tournament, player))
})
app.post('/api/tournaments/:id/leave', async (c) => {
  const player = c.get('player')
  const tournament = await loadTournament(c.env.DB, c.req.param('id'))
  if (!tournament) return c.json({ error: 'Tournament not found.' }, 404)
  if (tournament.startedAt)
    return c.json({ error: 'This tournament has already started.' }, 409)
  await c.env.DB.prepare(
    'DELETE FROM tournament_entries WHERE tournament_id = ? AND player_key = ?',
  )
    .bind(tournament.id, queueKey(player))
    .run()
  await c.env.DB.prepare(
    'DELETE FROM tournament_queue WHERE tournament_id = ? AND player_key = ?',
  )
    .bind(tournament.id, queueKey(player))
    .run()
  return c.json(await tournamentDetail(c.env, tournament, player))
})
app.post('/api/tournaments/:id/start', async (c) => {
  const player = c.get('player')
  const tournament = await loadTournament(c.env.DB, c.req.param('id'))
  if (!tournament) return c.json({ error: 'Tournament not found.' }, 404)
  if (tournament.createdBy !== queueKey(player))
    return c.json({ error: 'Only the host can start this tournament.' }, 403)
  if (tournament.startedAt)
    return c.json({ error: 'This tournament has already started.' }, 409)
  const entries = await tournamentEntries(c.env.DB, tournament.id)
  if (entries.length < 2)
    return c.json({ error: 'A tournament needs at least two entrants.' }, 409)
  const now = Date.now()
  const endsAt =
    tournament.format === 'arena'
      ? now + tournament.durationMinutes * 60000
      : now + 7 * 86400000
  await c.env.DB.prepare(
    'UPDATE tournaments SET started_at = ?, starts_at = ?, ends_at = ? WHERE id = ? AND started_at IS NULL',
  )
    .bind(now, now, endsAt, tournament.id)
    .run()
  const started: Tournament = { ...tournament, startedAt: now, startsAt: now, endsAt }
  if (started.format === 'knockout') {
    const seats = new Map(
      entries.map((row) => [row.player_key, entrantFromRow(row)] as const),
    )
    const seeds = entries.map((row) => ({
      playerKey: row.player_key,
      name: row.name,
    }))
    const games = await writeKnockoutRound(
      c.env,
      started,
      1,
      firstKnockoutRound(seeds),
      seats,
      now,
    )
    for (const game of games) c.executionCtx.waitUntil(broadcast(c.env, game))
  }
  await notifyEntrants(c.env.DB, started, {
    type: 'tournament-start',
    summary: `${started.name} has started. Join a game from the tournament page.`,
    key: 'start',
  })
  return c.json(await tournamentDetail(c.env, started, player))
})
app.post('/api/tournaments/:id/pair', async (c) => {
  const player = c.get('player')
  const tournament = await loadTournament(c.env.DB, c.req.param('id'))
  if (!tournament) return c.json({ error: 'Tournament not found.' }, 404)
  const myKey = queueKey(player)
  const now = Date.now()
  const entries = await tournamentEntries(c.env.DB, tournament.id)
  const entry = entries.find((row) => row.player_key === myKey)
  if (!entry)
    return c.json({ error: 'Join the tournament before pairing.' }, 403)
  const games = await tournamentGames(c.env.DB, tournament.id)
  const active = games.filter(
    (game) => game.status === 'waiting' || game.status === 'playing',
  )
  const played = roundsPlayed(games)
  const status = tournamentStatus(tournament, played, active.length, now)
  const myGame = active.find(
    (game) =>
      (game.white && queueKey(game.white) === myKey) ||
      (game.black && queueKey(game.black) === myKey),
  )
  if (myGame)
    return c.json({ game: view(myGame, player, now), waiting: false })
  // A completed Swiss event reports its final table rather than an error, so
  // the last pairing request closes the tournament cleanly.
  if (
    tournament.format === 'swiss' &&
    played >= (tournament.rounds ?? 0) &&
    active.length === 0
  )
    return c.json({
      complete: true,
      detail: await tournamentDetail(c.env, tournament, player),
    })
  // A decided knockout reports its bracket instead of an error.
  if (
    tournament.format === 'knockout' &&
    knockoutChampion(await syncKnockout(c.env, tournament, now))
  )
    return c.json({
      complete: true,
      detail: await tournamentDetail(c.env, tournament, player),
    })
  if (status === 'finished')
    return c.json({ error: 'This tournament has finished.' }, 409)
  if (status === 'upcoming')
    return c.json({ error: 'This tournament has not started yet.' }, 409)

  if (tournament.format === 'knockout') {
    // Every match of the open round must finish before the next round opens.
    const before = await syncKnockout(c.env, tournament, now)
    if (before.some((match) => !match.winnerKey))
      return c.json({
        waiting: true,
        message: 'Your round is still in play.',
        detail: await tournamentDetail(c.env, tournament, player),
      })
    const created = await advanceKnockout(c.env, tournament, entries, now)
    for (const game of created ?? []) c.executionCtx.waitUntil(broadcast(c.env, game))
    const mine = (await tournamentGames(c.env.DB, tournament.id)).find(
      (game) =>
        (game.status === 'waiting' || game.status === 'playing') &&
        ((game.white && queueKey(game.white) === myKey) ||
          (game.black && queueKey(game.black) === myKey)),
    )
    const detail = await tournamentDetail(c.env, tournament, player)
    if (mine)
      return c.json(
        { game: view(mine, player, Date.now()), round: mine.tournamentRound, waiting: false, detail },
        201,
      )
    if (detail.tournament.status === 'finished')
      return c.json({ complete: true, detail })
    return c.json({
      waiting: true,
      message: 'Waiting for the other matches.',
      detail,
    })
  }

  if (tournament.format === 'arena') {
    await c.env.DB.prepare(
      'DELETE FROM tournament_queue WHERE tournament_id = ? AND created_at < ?',
    )
      .bind(tournament.id, now - 60000)
      .run()
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO tournament_queue (tournament_id, player_key, player_id, name, sub, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(tournament.id, myKey, player.id, player.name, player.sub, now)
      .run()
    const waitingRows = await c.env.DB.prepare(
      'SELECT * FROM tournament_queue WHERE tournament_id = ? AND player_key <> ? ORDER BY created_at ASC LIMIT 8',
    )
      .bind(tournament.id, myKey)
      .all<TournamentQueueRow>()
    const table = standings(
      entries.map((row) => ({ ...entryFromRow(row), joinedAt: row.joined_at })),
      tournamentScores(games),
    )
    const scoreOf = new Map(table.map((row) => [row.playerKey, row.score]))
    const candidates = waitingRows.results.map((row) => ({
      row,
      score: scoreOf.get(row.player_key) ?? 0,
      createdAt: row.created_at,
    }))
    const opponent = arenaOpponent(candidates, scoreOf.get(myKey) ?? 0)
    if (opponent) {
      const claimed = await c.env.DB.prepare(
        'DELETE FROM tournament_queue WHERE tournament_id = ? AND player_key = ?',
      )
        .bind(tournament.id, opponent.row.player_key)
        .run()
      if (claimed.meta.changes === 1) {
        await c.env.DB.prepare(
          'DELETE FROM tournament_queue WHERE tournament_id = ? AND player_key = ?',
        )
          .bind(tournament.id, myKey)
          .run()
        const game = await createTournamentGame(
          c.env,
          tournament,
          entrantFromRow(entry),
          entrantFromRow(opponent.row),
          played + 1,
          now,
        )
        c.executionCtx.waitUntil(broadcast(c.env, game))
        return c.json({ game: view(game, player, now), waiting: false }, 201)
      }
    }
    return c.json({ waiting: true, message: 'Waiting for an opponent.' })
  }

  // Swiss: one game per entrant per round, generated when the round is clear.
  if (active.length)
    return c.json({ waiting: true, message: 'The current round is still in play.' })
  const rounds = tournament.rounds ?? 0
  if (played >= rounds) {
    return c.json({
      complete: true,
      detail: await tournamentDetail(c.env, tournament, player),
    })
  }
  const round = played + 1
  const claimed = await c.env.DB.prepare(
    'INSERT OR IGNORE INTO tournament_rounds (tournament_id, round, started_at) VALUES (?, ?, ?)',
  )
    .bind(tournament.id, round, now)
    .run()
  if (claimed.meta.changes !== 1) {
    // Another request is building this round; clients poll for their game.
    return c.json({
      waiting: true,
      detail: await tournamentDetail(c.env, tournament, player),
    })
  }
  try {
    const table = standings(
      entries.map((row) => ({ ...entryFromRow(row), joinedAt: row.joined_at })),
      tournamentScores(games),
    )
    const scoreOf = new Map(table.map((row) => [row.playerKey, row.score]))
    const playedSet = playedPairs(
      games
        .filter((game) => game.white && game.black)
        .map((game) => ({
          whiteKey: queueKey(game.white!),
          blackKey: queueKey(game.black!),
        })),
    )
    const board = swissPairings(
      entries.map((row) => ({
        playerKey: row.player_key,
        name: row.name,
        score: scoreOf.get(row.player_key) ?? 0,
        joinedAt: row.joined_at,
      })),
      playedSet,
      round,
    )
    const byKey = new Map(entries.map((row) => [row.player_key, row]))
    let myNewGame: Game | null = null
    for (const [index, pairing] of board.pairs.entries()) {
      const white = byKey.get(pairing.white)
      const black = byKey.get(pairing.black)
      if (!white || !black) continue
      const game = await createTournamentGame(
        c.env,
        tournament,
        entrantFromRow(white),
        entrantFromRow(black),
        round,
        now + index,
      )
      if (pairing.white === myKey || pairing.black === myKey) myNewGame = game
      await notifyEntrants(c.env.DB, tournament, {
        type: 'tournament-round',
        summary: `Round ${round} is open in ${tournament.name}. Open your game.`,
        key: `round-${round}-${index}`,
        only: [pairing.white, pairing.black],
      })
    }
    if (board.bye)
      await c.env.DB.prepare(
        'INSERT OR IGNORE INTO tournament_byes (tournament_id, round, player_key, points, created_at) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(tournament.id, round, board.bye, 1, now)
        .run()
    const detail = await tournamentDetail(c.env, tournament, player)
    if (myNewGame)
      return c.json(
        { game: view(myNewGame, player, Date.now()), round, waiting: false, detail },
        201,
      )
    if (board.bye === myKey)
      return c.json({ bye: true, round, detail })
    return c.json({ waiting: true, round, detail })
  } catch (error) {
    await c.env.DB.prepare(
      'DELETE FROM tournament_rounds WHERE tournament_id = ? AND round = ?',
    )
      .bind(tournament.id, round)
      .run()
      .catch(() => {})
    throw error
  }
})
type ProfileRow = {
  player_key: string
  username: string
  display_name: string
  country: string
  bio: string
  avatar: string
  player_id: string
  sub: string | null
  created_at: number
  updated_at: number
}
type FeedItem = {
  id: string
  username: string
  displayName: string
  avatar: string
  outcome: 'win' | 'draw' | 'loss'
  opponent: string
  category: Pool
  variant: Variant
  rated: boolean
  at: number
}
function profileKey(player: Player) {
  return player.sub ? `u:${player.sub}` : `g:${player.id}`
}
/**
 * The block text when a moderation action stops this account, or null. The
 * same words are shown wherever the blocked action is attempted.
 */
async function moderationBlock(
  db: D1Database,
  key: string,
  need: 'mute' | 'restrict',
) {
  const action = await liveRestriction(db, key)
  if (!action || action.kind !== need) return null
  return restrictionText(action)
}
async function profileRowByKey(db: D1Database, key: string) {
  return db
    .prepare('SELECT * FROM player_profiles WHERE player_key = ?')
    .bind(key)
    .first<ProfileRow>()
}
async function profileRowByUsername(db: D1Database, username: string) {
  return db
    .prepare('SELECT * FROM player_profiles WHERE username = ?')
    .bind(username)
    .first<ProfileRow>()
}
function profileFromRow(row: ProfileRow): Profile {
  return {
    username: row.username,
    displayName: row.display_name,
    country: row.country,
    bio: row.bio,
    avatar: cleanAvatar(row.avatar) ?? 'amber',
    joinedAt: row.created_at,
  }
}
/** Finished games for a profile, whichever pool they were played in. */
async function playedFor(
  db: D1Database,
  row: Pick<ProfileRow, 'player_id' | 'sub'>,
): Promise<PlayedGame[]> {
  const rows = row.sub
    ? await db
        .prepare(
          "SELECT state FROM games WHERE status = 'finished' AND (white_sub = ? OR black_sub = ?) ORDER BY created_at DESC LIMIT 200",
        )
        .bind(row.sub, row.sub)
        .all<{ state: string }>()
    : await db
        .prepare(
          "SELECT state FROM games WHERE status = 'finished' AND ((white_id = ? AND white_sub IS NULL) OR (black_id = ? AND black_sub IS NULL)) ORDER BY created_at DESC LIMIT 200",
        )
        .bind(row.player_id, row.player_id)
        .all<{ state: string }>()
  const played: PlayedGame[] = []
  const opponentKeys: string[] = []
  for (const stored of rows.results) {
    const game = parseGame(stored.state)
    // Bot games are practice and stay out of the profile record.
    if (game.botId) continue
    if (!game.result || !game.white || !game.black) continue
    const colour = row.sub
      ? game.white.sub === row.sub
        ? 'w'
        : game.black.sub === row.sub
          ? 'b'
          : null
      : game.white.id === row.player_id && !game.white.sub
        ? 'w'
        : game.black.id === row.player_id && !game.black.sub
          ? 'b'
          : null
    if (!colour) continue
    const opponent = colour === 'w' ? game.black : game.white
    opponentKeys.push(opponent.sub ? `u:${opponent.sub}` : `g:${opponent.id}`)
    played.push({
      id: game.id,
      at: game.tickAt || game.createdAt,
      colour,
      outcome: outcomeFor(game.result, colour),
      category: game.pool,
      variant: game.variant,
      opening: openingFor(game.moves)?.name ?? null,
      opponent: opponent.name,
      rated: game.rated,
      tournament: !!game.tournamentId,
      moves: game.moves.length,
    })
  }
  // Prefer a claimed profile's display name over the name stored at game time.
  const unique = Array.from(new Set(opponentKeys))
  if (unique.length) {
    const names = await db
      .prepare(
        `SELECT player_key, display_name FROM player_profiles WHERE player_key IN (${unique.map(() => '?').join(',')})`,
      )
      .bind(...unique)
      .all<{ player_key: string; display_name: string }>()
    const resolved = new Map(
      names.results.map((entry) => [entry.player_key, entry.display_name]),
    )
    played.forEach((game, index) => {
      const name = resolved.get(opponentKeys[index])
      if (name) game.opponent = name
    })
  }
  return played
}
async function followCounts(db: D1Database, key: string) {
  const row = await db
    .prepare(
      'SELECT (SELECT COUNT(*) FROM follows WHERE target_key = ?) AS followers, (SELECT COUNT(*) FROM follows WHERE follower_key = ?) AS following',
    )
    .bind(key, key)
    .first<{ followers: number; following: number }>()
  return { followers: row?.followers ?? 0, following: row?.following ?? 0 }
}
async function isFollowing(db: D1Database, follower: string, target: string) {
  const row = await db
    .prepare(
      'SELECT 1 AS yes FROM follows WHERE follower_key = ? AND target_key = ?',
    )
    .bind(follower, target)
    .first()
  return !!row
}
async function isBlockedBy(db: D1Database, blocker: string, blocked: string) {
  const row = await db
    .prepare(
      'SELECT 1 AS yes FROM player_blocks WHERE blocker_key = ? AND blocked_key = ?',
    )
    .bind(blocker, blocked)
    .first()
  return !!row
}
/** A block in either direction stops direct contact between two players. */
async function blocksBetween(db: D1Database, a: string, b: string) {
  const row = await db
    .prepare(
      'SELECT 1 AS yes FROM player_blocks WHERE (blocker_key = ? AND blocked_key = ?) OR (blocker_key = ? AND blocked_key = ?)',
    )
    .bind(a, b, b, a)
    .first()
  return !!row
}
/** One stable key for a two-player thread, whatever the sender order. */
function conversationKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}
const FORUM_CATEGORIES = [
  'general',
  'openings',
  'analysis',
  'clubs',
  'tournaments',
  'help',
] as const
function forumCategory(value: unknown, fallback = 'general') {
  return typeof value === 'string' &&
    (FORUM_CATEGORIES as readonly string[]).includes(value)
    ? value
    : fallback
}
const REPORT_REASONS = ['harassment', 'cheating', 'spam', 'other'] as const
function reportReason(value: unknown) {
  return typeof value === 'string' &&
    (REPORT_REASONS as readonly string[]).includes(value)
    ? value
    : null
}
/** Tournament entries plus any events this profile actually won. */
async function tournamentsRecord(db: D1Database, key: string) {
  const rows = await db
    .prepare(
      'SELECT t.id FROM tournaments t JOIN tournament_entries e ON e.tournament_id = t.id WHERE e.player_key = ? ORDER BY t.created_at DESC LIMIT 30',
    )
    .bind(key)
    .all<{ id: string }>()
  let won = 0
  for (const row of rows.results) {
    const tournament = await loadTournament(db, row.id)
    if (!tournament) continue
    const games = await tournamentGames(db, tournament.id)
    const entries = await tournamentEntries(db, tournament.id)
    const byes = await db
      .prepare(
        'SELECT player_key, round, points FROM tournament_byes WHERE tournament_id = ?',
      )
      .bind(tournament.id)
      .all<{ player_key: string; round: number; points: number }>()
    const status = tournamentStatus(
      tournament,
      roundsPlayed(games),
      games.filter((game) => game.status === 'playing' || game.status === 'waiting')
        .length,
      Date.now(),
    )
    if (status !== 'finished') continue
    const table = standings(
      entries.map((entry) => ({
        playerKey: entry.player_key,
        name: entry.name,
        sub: entry.sub,
        joinedAt: entry.joined_at,
      })),
      tournamentScores(games),
      byes.results.map((bye) => ({
        playerKey: bye.player_key,
        round: bye.round,
        points: bye.points,
      })),
    )
    if (winnerOf(table)?.playerKey === key) won += 1
  }
  return { played: rows.results.length, won }
}
type LiveGameSummary = {
  id: string
  colour: 'w' | 'b'
  opponent: string
  minutes: number
  increment: number
  days: number | null
  variant: Variant
  rated: boolean
  moveCount: number
  startedAt: number
}
/** The public game this profile is playing right now, if there is one. */
async function liveGameFor(
  db: D1Database,
  subject: Pick<ProfileRow, 'player_id' | 'sub'>,
  now: number,
): Promise<LiveGameSummary | null> {
  const rows = await db
    .prepare(
      "SELECT state FROM games WHERE status = 'playing' AND public = 1 AND created_at > ? AND (white_sub = ? OR black_sub = ? OR (white_id = ? AND white_sub IS NULL) OR (black_id = ? AND black_sub IS NULL)) ORDER BY created_at DESC LIMIT 5",
    )
    .bind(
      now - 43200000,
      subject.sub ?? '',
      subject.sub ?? '',
      subject.player_id,
      subject.player_id,
    )
    .all<{ state: string }>()
  for (const stored of rows.results) {
    const game = parseGame(stored.state)
    if (!game.white || !game.black) continue
    const colour = subject.sub
      ? game.white.sub === subject.sub
        ? 'w'
        : game.black.sub === subject.sub
          ? 'b'
          : null
      : game.white.id === subject.player_id && !game.white.sub
        ? 'w'
        : game.black.id === subject.player_id && !game.black.sub
          ? 'b'
          : null
    if (!colour) continue
    return {
      id: game.id,
      colour,
      opponent: (colour === 'w' ? game.black : game.white).name,
      minutes: game.minutes,
      increment: game.increment,
      days: game.days,
      variant: game.variant,
      rated: game.rated,
      moveCount: game.moves.length,
      startedAt: game.startedAt ?? game.createdAt,
    }
  }
  return null
}
async function buildProfile(
  env: Env,
  viewer: Player,
  row: ProfileRow | null,
  targetKey?: string,
) {
  const key = targetKey ?? row?.player_key ?? profileKey(viewer)
  const subject = row ?? {
    player_key: key,
    player_id: viewer.id,
    sub: viewer.sub,
  }
  const played = await playedFor(env.DB, subject)
  const stats = summarizeGames(played)
  const puzzle = await readPuzzleStats(env.DB, key)
  const rush = await env.DB.prepare(
    'SELECT MAX(best) AS best FROM rush_scores WHERE player_key = ?',
  )
    .bind(key)
    .first<{ best: number | null }>()
  const record = await tournamentsRecord(env.DB, key)
  const counts = await followCounts(env.DB, key)
  const viewerKey = profileKey(viewer)
  const followed = await db_followed(env.DB, viewerKey)
  const feed: FeedItem[] = []
  for (const followedRow of followed) {
    const games = await playedFor(env.DB, followedRow)
    for (const game of games.slice(0, 2))
      feed.push({
        id: game.id,
        username: followedRow.username,
        displayName: followedRow.display_name,
        avatar: followedRow.avatar,
        outcome: game.outcome,
        opponent: game.opponent,
        category: game.category,
        variant: game.variant,
        rated: game.rated,
        at: game.at,
      })
  }
  feed.sort((a, b) => b.at - a.at)
  const followingYou = row
    ? await isFollowing(env.DB, row.player_key, viewerKey)
    : false
  const ratingHistory = row?.sub
    ? (
        await env.DB.prepare(
          'SELECT pool, rating, delta, deviation, created_at FROM rating_history WHERE sub = ? ORDER BY created_at ASC LIMIT 80',
        )
          .bind(row.sub)
          .all<{ pool: Pool; rating: number; delta: number; deviation: number | null; created_at: number }>()
      ).results.map((entry) => ({
        pool: entry.pool,
        rating: entry.rating,
        delta: entry.delta,
        deviation: entry.deviation ?? null,
        at: entry.created_at,
      }))
    : []
  const analyses = row
    ? (
        await env.DB.prepare(
          'SELECT game_id, report, created_at FROM game_analyses WHERE owner_key = ? ORDER BY created_at DESC LIMIT 6',
        )
          .bind(row.player_key)
          .all<{ game_id: string; report: string; created_at: number }>()
      ).results.map((entry) => {
        const report = JSON.parse(entry.report) as GameReview
        return {
          gameId: entry.game_id,
          white: report.white,
          black: report.black,
          result: report.result,
          accuracy: report.accuracy,
          blunders: report.counts.w.Blunder + report.counts.b.Blunder,
          mistakes: report.counts.w.Mistake + report.counts.b.Mistake,
          at: entry.created_at,
        }
      })
    : []
  const membership = await entitlementsForAccount(env.DB, key)
  return {
    claimed: !!row,
    profile: row ? profileFromRow(row) : null,
    membership: { tier: membership.tier, badge: membership.badge },
    analyses,
    viewer: { name: viewer.name, signedIn: !!viewer.sub },
    ratings: row?.sub ? await ratingsFor(env.DB, row.sub) : null,
    linked: row
      ? await env.DB
          .prepare(
            "SELECT username, linked_at FROM linked_accounts WHERE player_key = ? AND provider = 'lichess'",
          )
          .bind(row.player_key)
          .first<{ username: string; linked_at: number }>()
          .then((hit) =>
            hit
              ? { provider: 'lichess' as const, username: hit.username, linkedAt: hit.linked_at }
              : null,
          )
      : null,
    puzzle,
    stats,
    achievements: achievementsFor({
      stats,
      puzzleRating: puzzle.rating,
      puzzleStreak: puzzle.bestStreak,
      rushBest: rush?.best ?? 0,
      tournamentsPlayed: record.played,
      tournamentsWon: record.won,
      followers: counts.followers,
    }),
    followers: counts.followers,
    following: counts.following,
    followingYou,
    isFollowing: row ? await isFollowing(env.DB, viewerKey, row.player_key) : false,
    isSelf: key === viewerKey,
    blockedByMe: row ? await isBlockedBy(env.DB, viewerKey, row.player_key) : false,
    blockedMe: row ? await isBlockedBy(env.DB, row.player_key, viewerKey) : false,
    followingProfiles: followed.map((entry) => ({
      username: entry.username,
      displayName: entry.display_name,
      avatar: entry.avatar,
      country: entry.country,
    })),
    feed: feed.slice(0, 12),
    ratingHistory,
    recent: played.slice(0, 12),
    liveGame: await liveGameFor(env.DB, subject, Date.now()),
  }
}
function db_followed(db: D1Database, key: string) {
  return db
    .prepare(
      'SELECT p.* FROM follows f JOIN player_profiles p ON p.player_key = f.target_key WHERE f.follower_key = ? ORDER BY f.created_at DESC LIMIT 20',
    )
    .bind(key)
    .all<ProfileRow>()
    .then((rows) => rows.results)
}
type ChallengeRow = {
  id: string
  challenger_key: string
  challenger_player_id: string
  challenger_name: string
  challenger_sub: string | null
  challenger_username: string
  challenger_display_name: string
  target_key: string
  target_player_id: string
  target_name: string
  target_sub: string | null
  target_username: string
  target_display_name: string
  minutes: number
  increment: number
  color: string
  status: string
  game_id: string | null
  created_at: number
  updated_at: number
  expires_at: number
}
type ChallengeView = {
  id: string
  direction: 'incoming' | 'outgoing'
  challenger: { username: string; displayName: string; name: string }
  target: { username: string; displayName: string; name: string }
  minutes: number
  increment: number
  color: 'w' | 'b' | 'random'
  yourColor: 'w' | 'b' | 'random'
  status: 'pending'
  createdAt: number
  expiresAt: number
}
function challengeView(
  row: ChallengeRow,
  direction: 'incoming' | 'outgoing',
): ChallengeView {
  const color =
    row.color === 'w' || row.color === 'b' ? row.color : ('random' as const)
  const yourColor =
    direction === 'outgoing'
      ? color
      : color === 'random'
        ? ('random' as const)
        : color === 'w'
          ? ('b' as const)
          : ('w' as const)
  return {
    id: row.id,
    direction,
    challenger: {
      username: row.challenger_username,
      displayName: row.challenger_display_name,
      name: row.challenger_name,
    },
    target: {
      username: row.target_username,
      displayName: row.target_display_name,
      name: row.target_name,
    },
    minutes: row.minutes,
    increment: row.increment,
    color,
    yourColor,
    status: 'pending',
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }
}
async function expireChallenges(db: D1Database, now: number) {
  await db
    .prepare(
      "UPDATE challenges SET status = 'expired', updated_at = ? WHERE status = 'pending' AND expires_at <= ?",
    )
    .bind(now, now)
    .run()
}
async function loadChallenge(db: D1Database, id: string) {
  if (!/^[a-z0-9-]{8,64}$/i.test(id)) return null
  return db
    .prepare('SELECT * FROM challenges WHERE id = ?')
    .bind(id)
    .first<ChallengeRow>()
}
type FriendRow = {
  pair: string
  a_key: string
  b_key: string
  requester_key: string
  status: string
  created_at: number
  updated_at: number
}
type FriendEntry = {
  username: string
  displayName: string
  country: string
  avatar: string
  since: number
  requesterKey: string
}
function friendPair(first: string, second: string) {
  return [first, second].sort().join('|')
}
function friendEntry(row: {
  username: string
  display_name: string
  country: string
  avatar: string
  updated_at: number
  requester_key?: string
}): FriendEntry {
  return {
    username: row.username,
    displayName: row.display_name,
    country: row.country,
    avatar: row.avatar,
    since: row.updated_at,
    requesterKey: row.requester_key ?? '',
  }
}
async function friendRows(db: D1Database, key: string) {
  const rows = await db
    .prepare(
      `SELECT f.requester_key, f.updated_at, p.username, p.display_name, p.country, p.avatar
       FROM friendships f
       JOIN player_profiles p ON p.player_key = CASE WHEN f.a_key = ? THEN f.b_key ELSE f.a_key END
       WHERE (f.a_key = ? OR f.b_key = ?) AND f.status = 'pending'
       ORDER BY f.updated_at DESC LIMIT 50`,
    )
    .bind(key, key, key)
    .all<{
      requester_key: string
      updated_at: number
      username: string
      display_name: string
      country: string
      avatar: string
    }>()
  return rows.results.map(friendEntry)
}
/** Inbox row with a caller-chosen id, so repeated calls cannot duplicate. */
async function notifyKey(
  db: D1Database,
  input: {
    id?: string
    recipientKey: string
    type: string
    actorUsername: string
    actorDisplayName: string
    summary: string
    panel: string
  },
) {
  await db
    .prepare(
      'INSERT OR IGNORE INTO notifications (id, recipient_key, type, actor_username, actor_display_name, summary, panel, read, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
    )
    .bind(
      input.id ?? crypto.randomUUID(),
      input.recipientKey,
      input.type,
      input.actorUsername,
      input.actorDisplayName,
      input.summary,
      input.panel,
      Date.now(),
    )
    .run()
}
/** Tournament inbox entries route to the Tournaments panel. */
async function notifyEntrants(
  db: D1Database,
  tournament: Tournament,
  input: { type: string; summary: string; key: string; only?: string[] },
) {
  const entries = await tournamentEntries(db, tournament.id)
  for (const entry of entries) {
    if (input.only && !input.only.includes(entry.player_key)) continue
    await notifyKey(db, {
      id: `tour:${tournament.id}:${input.key}:${entry.player_key}`,
      recipientKey: entry.player_key,
      type: input.type,
      actorUsername: 'tournaments',
      actorDisplayName: tournament.name,
      summary: input.summary,
      panel: 'tournaments',
    }).catch(() => {})
  }
}
/** Best-effort inbox entry; a failed notification never blocks the action. */
async function notify(
  db: D1Database,
  input: {
    recipientKey: string
    type: string
    actor: ProfileRow
    summary: string
    panel: string
  },
) {
  await db
    .prepare(
      'INSERT INTO notifications (id, recipient_key, type, actor_username, actor_display_name, summary, panel, read, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
    )
    .bind(
      crypto.randomUUID(),
      input.recipientKey,
      input.type,
      input.actor.username,
      input.actor.display_name,
      input.summary,
      input.panel,
      Date.now(),
    )
    .run()
  await db
    .prepare(
      'DELETE FROM notifications WHERE recipient_key = ? AND id NOT IN (SELECT id FROM notifications WHERE recipient_key = ? ORDER BY created_at DESC LIMIT 60)',
    )
    .bind(input.recipientKey, input.recipientKey)
    .run()
    .catch(() => {})
}
type SettingsRow = {
  theme: string
  pieces: string
  sound: number
  confirm_moves: number
  coordinates: number
  app_theme: string | null
}
app.get('/api/settings', async (c) => {
  const key = profileKey(c.get('player'))
  const [row, profile] = await Promise.all([
    c.env.DB.prepare(
      'SELECT theme, pieces, sound, confirm_moves, coordinates, app_theme FROM player_settings WHERE player_key = ?',
    )
      .bind(key)
      .first<SettingsRow>(),
    profileRowByKey(c.env.DB, key),
  ])
  const ent = await entitlementsForAccount(c.env.DB, key)
  const saved = row
    ? normalizeStoredPreferences({
        theme: row.theme,
        pieces: row.pieces,
        sound: !!row.sound,
        confirmMoves: !!row.confirm_moves,
        coordinates: !!row.coordinates,
        appTheme: row.app_theme,
      })
    : DEFAULT_PREFERENCES
  // A stored premium look falls back to the default once the plan ends.
  const settings = {
    ...saved,
    theme: saved.theme === 'royal' && !ent.premiumPieces ? DEFAULT_PREFERENCES.theme : saved.theme,
    pieces:
      saved.pieces === 'marble' && !ent.premiumPieces
        ? DEFAULT_PREFERENCES.pieces
        : saved.pieces,
  }
  return c.json({
    claimed: !!profile,
    premium: ent.premiumPieces,
    settings,
    defaults: DEFAULT_PREFERENCES,
  })
})
app.post('/api/settings', async (c) => {
  const player = c.get('player')
  const key = profileKey(player)
  const profile = await profileRowByKey(c.env.DB, key)
  if (!profile)
    return c.json(
      { error: 'Claim a profile to save your settings.' },
      400,
    )
  const checked = validatePreferences(await c.req.json().catch(() => null))
  if (!checked.ok) return c.json({ error: checked.error }, 400)
  const preferences = checked.preferences
  // The premium board and piece set are paid perks, so the worker refuses
  // them for a Free account even if the request skips the UI.
  const ent = await entitlementsForAccount(c.env.DB, key)
  if (preferences.theme === 'royal' && !ent.premiumPieces)
    return c.json(
      {
        error: 'The Royal Gold board is a Gold feature. Open Upgrade to unlock it.',
        upgrade: true,
      },
      403,
    )
  if (preferences.pieces === 'marble' && !ent.premiumPieces)
    return c.json(
      {
        error: 'The Marble pieces are a Gold feature. Open Upgrade to unlock it.',
        upgrade: true,
      },
      403,
    )
  await c.env.DB.prepare(
    'INSERT INTO player_settings (player_key, theme, pieces, sound, confirm_moves, coordinates, app_theme, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_key) DO UPDATE SET theme = excluded.theme, pieces = excluded.pieces, sound = excluded.sound, confirm_moves = excluded.confirm_moves, coordinates = excluded.coordinates, app_theme = excluded.app_theme, updated_at = excluded.updated_at',
  )
    .bind(
      key,
      preferences.theme,
      preferences.pieces,
      Number(preferences.sound),
      Number(preferences.confirmMoves),
      Number(preferences.coordinates),
      preferences.appTheme,
      Date.now(),
    )
    .run()
  return c.json({ settings: preferences })
})
app.get('/api/profile', async (c) => {
  const player = c.get('player')
  const row = await profileRowByKey(c.env.DB, profileKey(player))
  return c.json(await buildProfile(c.env, player, row))
})
app.post('/api/profile', async (c) => {
  const player = c.get('player')
  const body = await c.req.json<Record<string, unknown>>()
  const username = normalizeUsername(body.username)
  const displayName =
    typeof body.displayName === 'string' ? body.displayName.trim() : ''
  const problem = usernameProblem(username) ?? displayNameProblem(displayName)
  if (problem) return c.json({ error: problem }, 400)
  // A claimed profile gets a stable rating subject: the signed-in one when
  // present, otherwise a subject bound to this guest player id. Guests who
  // never claim a profile never receive one and never get a rating.
  player.sub = player.sub ?? `guest:${player.id}`
  const country = cleanCountry(body.country)
  if (country === null)
    return c.json({ error: 'Choose a country from the list.' }, 400)
  const avatar = body.avatar === undefined ? 'amber' : cleanAvatar(body.avatar)
  if (!avatar) return c.json({ error: 'Choose an avatar colour.' }, 400)
  const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 160) : ''
  const key = profileKey(player)
  const taken = await c.env.DB.prepare(
    'SELECT player_key FROM player_profiles WHERE username = ? AND player_key <> ?',
  )
    .bind(username, key)
    .first()
  if (taken) return c.json({ error: 'That username is taken.' }, 409)
  try {
    await c.env.DB.prepare(
      'INSERT INTO player_profiles (player_key, username, display_name, country, bio, avatar, player_id, sub, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_key) DO UPDATE SET username = excluded.username, display_name = excluded.display_name, country = excluded.country, bio = excluded.bio, avatar = excluded.avatar, player_id = excluded.player_id, sub = excluded.sub, updated_at = excluded.updated_at',
    )
      .bind(
        key,
        username,
        displayName,
        country,
        bio,
        avatar,
        player.id,
        player.sub,
        Date.now(),
        Date.now(),
      )
      .run()
  } catch {
    return c.json({ error: 'That username is taken.' }, 409)
  }
  return c.json(await buildProfile(c.env, player, await profileRowByKey(c.env.DB, key)))
})
app.get('/api/profiles', async (c) => {
  const query = normalizeUsername(c.req.query('q') ?? '')
  if (query.length < 2) return c.json({ players: [] })
  const rows = await c.env.DB.prepare(
    'SELECT * FROM player_profiles WHERE username LIKE ? ORDER BY username ASC LIMIT 10',
  )
    .bind(`${query}%`)
    .all<ProfileRow>()
  return c.json({
    players: rows.results.map((row) => ({
      ...profileFromRow(row),
      followers: 0,
    })),
  })
})
app.get('/api/profiles/:username', async (c) => {
  const username = normalizeUsername(c.req.param('username'))
  if (usernameProblem(username)) return c.json({ error: 'Player not found.' }, 404)
  const row = await profileRowByUsername(c.env.DB, username)
  if (!row) return c.json({ error: 'Player not found.' }, 404)
  return c.json(await buildProfile(c.env, c.get('player'), row))
})
app.post('/api/profiles/:username/follow', async (c) => {
  const username = normalizeUsername(c.req.param('username'))
  const row = await profileRowByUsername(c.env.DB, username)
  if (!row) return c.json({ error: 'Player not found.' }, 404)
  const viewerKey = profileKey(c.get('player'))
  if (row.player_key === viewerKey)
    return c.json({ error: 'You cannot follow yourself.' }, 400)
  if (await blocksBetween(c.env.DB, viewerKey, row.player_key))
    return c.json(
      {
        error:
          'You cannot follow this player because one of you blocked the other.',
      },
      403,
    )
  const removed = await c.env.DB.prepare(
    'DELETE FROM follows WHERE follower_key = ? AND target_key = ?',
  )
    .bind(viewerKey, row.player_key)
    .run()
  let following = false
  if (!removed.meta.changes) {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO follows (follower_key, target_key, created_at) VALUES (?, ?, ?)',
    )
      .bind(viewerKey, row.player_key, Date.now())
      .run()
    following = true
    const follower = await profileRowByKey(c.env.DB, viewerKey)
    if (follower)
      await notify(c.env.DB, {
        recipientKey: row.player_key,
        type: 'follow',
        actor: follower,
        summary: `${follower.display_name} started following you.`,
        panel: 'profile',
      })
  }
  const counts = await followCounts(c.env.DB, row.player_key)
  return c.json({ following, followers: counts.followers, followingCount: counts.following })
})
app.get('/api/challenges', async (c) => {
  const key = profileKey(c.get('player'))
  const now = Date.now()
  await expireChallenges(c.env.DB, now)
  const rows = await c.env.DB.prepare(
    "SELECT * FROM challenges WHERE status = 'pending' AND (challenger_key = ? OR target_key = ?) ORDER BY created_at DESC LIMIT 40",
  )
    .bind(key, key)
    .all<ChallengeRow>()
  return c.json({
    incoming: rows.results
      .filter((row) => row.target_key === key)
      .map((row) => challengeView(row, 'incoming')),
    outgoing: rows.results
      .filter((row) => row.challenger_key === key)
      .map((row) => challengeView(row, 'outgoing')),
  })
})
app.post('/api/challenges', async (c) => {
  const player = c.get('player')
  const me = await profileRowByKey(c.env.DB, profileKey(player))
  if (!me)
    return c.json(
      { error: 'Claim a profile before challenging another player.' },
      400,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const username = normalizeUsername(
    typeof body.username === 'string' ? body.username : '',
  )
  const minutes = Number(body.minutes)
  const increment = Number(body.increment)
  const color =
    body.color === 'w' || body.color === 'b' ? body.color : 'random'
  const target = await profileRowByUsername(c.env.DB, username)
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You cannot challenge yourself.' }, 400)
  if (await blocksBetween(c.env.DB, me.player_key, target.player_key))
    return c.json(
      {
        error:
          'You cannot challenge this player because one of you blocked the other.',
      },
      403,
    )
  if (!validControl(minutes, increment))
    return c.json({ error: 'Choose a valid time control.' }, 400)
  const pendingPair = await c.env.DB.prepare(
    "SELECT id FROM challenges WHERE status = 'pending' AND ((challenger_key = ? AND target_key = ?) OR (challenger_key = ? AND target_key = ?))",
  )
    .bind(me.player_key, target.player_key, target.player_key, me.player_key)
    .first()
  if (pendingPair)
    return c.json(
      { error: 'There is already a waiting challenge between you.' },
      409,
    )
  const outgoing = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM challenges WHERE status = 'pending' AND challenger_key = ?",
  )
    .bind(me.player_key)
    .first<{ count: number }>()
  if ((outgoing?.count ?? 0) >= 5)
    return c.json(
      { error: 'Cancel a waiting challenge before sending another.' },
      409,
    )
  const now = Date.now()
  const id = crypto.randomUUID()
  const row: ChallengeRow = {
    id,
    challenger_key: me.player_key,
    challenger_player_id: me.player_id,
    challenger_name: me.display_name,
    challenger_sub: me.sub,
    challenger_username: me.username,
    challenger_display_name: me.display_name,
    target_key: target.player_key,
    target_player_id: target.player_id,
    target_name: target.display_name,
    target_sub: target.sub,
    target_username: target.username,
    target_display_name: target.display_name,
    minutes,
    increment,
    color,
    status: 'pending',
    game_id: null,
    created_at: now,
    updated_at: now,
    expires_at: now + 86400000,
  }
  await c.env.DB.prepare(
    'INSERT INTO challenges (id, challenger_key, challenger_player_id, challenger_name, challenger_sub, challenger_username, challenger_display_name, target_key, target_player_id, target_name, target_sub, target_username, target_display_name, minutes, increment, color, status, game_id, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      row.id,
      row.challenger_key,
      row.challenger_player_id,
      row.challenger_name,
      row.challenger_sub,
      row.challenger_username,
      row.challenger_display_name,
      row.target_key,
      row.target_player_id,
      row.target_name,
      row.target_sub,
      row.target_username,
      row.target_display_name,
      row.minutes,
      row.increment,
      row.color,
      row.status,
      row.game_id,
      row.created_at,
      row.updated_at,
      row.expires_at,
    )
    .run()
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'challenge',
    actor: me,
    summary: `${me.display_name} challenged you to ${minutes} + ${increment}.`,
    panel: 'challenges',
  })
  return c.json({ challenge: challengeView(row, 'outgoing') }, 201)
})
app.post('/api/challenges/:id/accept', async (c) => {
  const player = c.get('player')
  const now = Date.now()
  await expireChallenges(c.env.DB, now)
  const row = await loadChallenge(c.env.DB, c.req.param('id'))
  if (!row) return c.json({ error: 'Challenge not found.' }, 404)
  if (row.target_key !== profileKey(player))
    return c.json({ error: 'This challenge is for another player.' }, 403)
  if (row.status !== 'pending')
    return c.json({ error: 'That challenge is no longer waiting.' }, 409)
  const challengerColor =
    row.color === 'w' || row.color === 'b'
      ? row.color
      : Math.random() < 0.5
        ? ('w' as const)
        : ('b' as const)
  const challenger: Player = {
    id: row.challenger_player_id,
    name: row.challenger_display_name,
    sub: row.challenger_sub,
  }
  const target: Player = {
    id: player.id,
    name: row.target_display_name,
    sub: player.sub ?? row.target_sub,
  }
  const game = newGame(
    challenger,
    {
      minutes: row.minutes,
      increment: row.increment,
      public: false,
      color: challengerColor,
    },
    now,
  )
  game.white = challengerColor === 'w' ? challenger : target
  game.black = challengerColor === 'w' ? target : challenger
  game.status = 'playing'
  game.tickAt = now
  const claimed = await c.env.DB.prepare(
    "UPDATE challenges SET status = 'accepted', updated_at = ? WHERE id = ? AND status = 'pending'",
  )
    .bind(now, row.id)
    .run()
  if (!claimed.meta.changes)
    return c.json({ error: 'That challenge is no longer waiting.' }, 409)
  try {
    await insertGame(c.env.DB, game)
  } catch (error) {
    await c.env.DB.prepare(
      "UPDATE challenges SET status = 'pending', updated_at = ? WHERE id = ? AND status = 'accepted'",
    )
      .bind(now, row.id)
      .run()
    throw error
  }
  await c.env.DB.prepare(
    'UPDATE challenges SET game_id = ?, updated_at = ? WHERE id = ?',
  )
    .bind(game.id, now, row.id)
    .run()
  const accepter = await profileRowByKey(c.env.DB, profileKey(player))
  if (accepter)
    await notify(c.env.DB, {
      recipientKey: row.challenger_key,
      type: 'challenge-accepted',
      actor: accepter,
      summary: `${accepter.display_name} accepted your challenge.`,
      panel: 'challenges',
    })
  return c.json({ game: publicGame(game, player.id, now) }, 201)
})
app.post('/api/challenges/:id/decline', async (c) => {
  const player = c.get('player')
  const row = await loadChallenge(c.env.DB, c.req.param('id'))
  if (!row) return c.json({ error: 'Challenge not found.' }, 404)
  if (row.target_key !== profileKey(player))
    return c.json({ error: 'This challenge is for another player.' }, 403)
  if (row.status !== 'pending')
    return c.json({ error: 'That challenge is no longer waiting.' }, 409)
  await c.env.DB.prepare(
    "UPDATE challenges SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'",
  )
    .bind(Date.now(), row.id)
    .run()
  return c.json({ ok: true })
})
app.post('/api/challenges/:id/cancel', async (c) => {
  const player = c.get('player')
  const row = await loadChallenge(c.env.DB, c.req.param('id'))
  if (!row) return c.json({ error: 'Challenge not found.' }, 404)
  if (row.challenger_key !== profileKey(player))
    return c.json({ error: 'Only the sender can cancel this challenge.' }, 403)
  if (row.status !== 'pending')
    return c.json({ error: 'That challenge is no longer waiting.' }, 409)
  await c.env.DB.prepare(
    "UPDATE challenges SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'",
  )
    .bind(Date.now(), row.id)
    .run()
  return c.json({ ok: true })
})
app.get('/api/friends', async (c) => {
  const key = profileKey(c.get('player'))
  const friends = await c.env.DB.prepare(
    `SELECT f.updated_at, p.username, p.display_name, p.country, p.avatar
     FROM friendships f
     JOIN player_profiles p ON p.player_key = CASE WHEN f.a_key = ? THEN f.b_key ELSE f.a_key END
     WHERE (f.a_key = ? OR f.b_key = ?) AND f.status = 'accepted'
     ORDER BY f.updated_at DESC LIMIT 50`,
  )
    .bind(key, key, key)
    .all<{
      updated_at: number
      username: string
      display_name: string
      country: string
      avatar: string
    }>()
  const pending = await friendRows(c.env.DB, key)
  return c.json({
    friends: friends.results.map(friendEntry),
    incoming: pending.filter((entry) => entry.requesterKey !== key),
    outgoing: pending.filter((entry) => entry.requesterKey === key),
  })
})
app.post('/api/friends/request', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me)
    return c.json({ error: 'Claim a profile before adding friends.' }, 400)
  const body = await c.req.json<Record<string, unknown>>()
  const username = normalizeUsername(
    typeof body.username === 'string' ? body.username : '',
  )
  const target = await profileRowByUsername(c.env.DB, username)
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You cannot add yourself as a friend.' }, 400)
  if (await blocksBetween(c.env.DB, me.player_key, target.player_key))
    return c.json(
      {
        error:
          'You cannot send a friend request because one of you blocked the other.',
      },
      403,
    )
  const pair = friendPair(me.player_key, target.player_key)
  const existing = await c.env.DB.prepare(
    'SELECT * FROM friendships WHERE pair = ?',
  )
    .bind(pair)
    .first<FriendRow>()
  if (existing?.status === 'accepted')
    return c.json({ error: 'You are already friends.' }, 409)
  if (existing?.status === 'pending') {
    if (existing.requester_key === me.player_key)
      return c.json({ error: 'Your friend request is already waiting.' }, 409)
    const now = Date.now()
    await c.env.DB.prepare(
      "UPDATE friendships SET status = 'accepted', updated_at = ? WHERE pair = ? AND status = 'pending'",
    )
      .bind(now, pair)
      .run()
    await notify(c.env.DB, {
      recipientKey: target.player_key,
      type: 'friend-accept',
      actor: me,
      summary: `${me.display_name} accepted your friend request.`,
      panel: 'friends',
    })
    return c.json({
      accepted: true,
      friend: friendEntry({ ...target, updated_at: now }),
    })
  }
  const now = Date.now()
  await c.env.DB.prepare(
    'INSERT INTO friendships (pair, a_key, b_key, requester_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(pair) DO UPDATE SET requester_key = excluded.requester_key, status = excluded.status, created_at = excluded.created_at, updated_at = excluded.updated_at',
  )
    .bind(pair, me.player_key, target.player_key, me.player_key, 'pending', now, now)
    .run()
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'friend-request',
    actor: me,
    summary: `${me.display_name} sent you a friend request.`,
    panel: 'friends',
  })
  return c.json(
    {
      accepted: false,
      request: friendEntry({ ...target, updated_at: now }),
    },
    201,
  )
})
app.post('/api/friends/:username/accept', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me)
    return c.json({ error: 'Claim a profile before adding friends.' }, 400)
  const username = normalizeUsername(c.req.param('username'))
  const target = await profileRowByUsername(c.env.DB, username)
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const pair = friendPair(me.player_key, target.player_key)
  const row = await c.env.DB.prepare(
    'SELECT * FROM friendships WHERE pair = ?',
  )
    .bind(pair)
    .first<FriendRow>()
  if (!row || row.status !== 'pending')
    return c.json({ error: 'That friend request is no longer waiting.' }, 409)
  if (row.requester_key === me.player_key)
    return c.json(
      { error: 'Only the player who received the request can accept it.' },
      403,
    )
  const now = Date.now()
  const updated = await c.env.DB.prepare(
    "UPDATE friendships SET status = 'accepted', updated_at = ? WHERE pair = ? AND status = 'pending'",
  )
    .bind(now, pair)
    .run()
  if (!updated.meta.changes)
    return c.json({ error: 'That friend request is no longer waiting.' }, 409)
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'friend-accept',
    actor: me,
    summary: `${me.display_name} accepted your friend request.`,
    panel: 'friends',
  })
  return c.json({ friend: friendEntry({ ...target, updated_at: now }) })
})
app.post('/api/friends/:username/decline', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me)
    return c.json({ error: 'Claim a profile before adding friends.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const pair = friendPair(me.player_key, target.player_key)
  const row = await c.env.DB.prepare(
    'SELECT * FROM friendships WHERE pair = ?',
  )
    .bind(pair)
    .first<FriendRow>()
  if (!row || row.status !== 'pending')
    return c.json({ error: 'That friend request is no longer waiting.' }, 409)
  if (row.requester_key === me.player_key)
    return c.json(
      { error: 'Only the player who received the request can decline it.' },
      403,
    )
  await c.env.DB.prepare(
    "DELETE FROM friendships WHERE pair = ? AND status = 'pending'",
  )
    .bind(pair)
    .run()
  return c.json({ ok: true })
})
app.post('/api/friends/:username/cancel', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me)
    return c.json({ error: 'Claim a profile before adding friends.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const pair = friendPair(me.player_key, target.player_key)
  const row = await c.env.DB.prepare(
    'SELECT * FROM friendships WHERE pair = ?',
  )
    .bind(pair)
    .first<FriendRow>()
  if (!row || row.status !== 'pending')
    return c.json({ error: 'That friend request is no longer waiting.' }, 409)
  if (row.requester_key !== me.player_key)
    return c.json(
      { error: 'Only the player who sent the request can cancel it.' },
      403,
    )
  await c.env.DB.prepare(
    "DELETE FROM friendships WHERE pair = ? AND status = 'pending'",
  )
    .bind(pair)
    .run()
  return c.json({ ok: true })
})
app.post('/api/friends/:username/remove', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me)
    return c.json({ error: 'Claim a profile before adding friends.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const removed = await c.env.DB.prepare(
    "DELETE FROM friendships WHERE pair = ? AND status = 'accepted' AND (a_key = ? OR b_key = ?)",
  )
    .bind(friendPair(me.player_key, target.player_key), me.player_key, me.player_key)
    .run()
  if (!removed.meta.changes)
    return c.json({ error: 'You are not friends with that player.' }, 404)
  return c.json({ ok: true })
})
type ForumTopicRow = {
  id: string
  category: string
  title: string
  body: string
  author_key: string
  author_username: string
  author_display_name: string
  reply_count: number
  last_activity_at: number
  created_at: number
  updated_at: number
}
type ForumReplyRow = {
  id: string
  topic_id: string
  author_key: string
  author_username: string
  author_display_name: string
  body: string
  created_at: number
  updated_at: number
}
function forumTopicView(row: ForumTopicRow, viewerKey: string) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    author: {
      username: row.author_username,
      displayName: row.author_display_name,
    },
    replyCount: row.reply_count,
    lastActivityAt: row.last_activity_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: row.author_key === viewerKey,
  }
}
app.get('/api/forums', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  const viewerKey = profileKey(c.get('player'))
  const category = c.req.query('category')
  const filter =
    typeof category === 'string' &&
    (FORUM_CATEGORIES as readonly string[]).includes(category)
      ? category
      : ''
  const search = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 60)
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter) {
    clauses.push('category = ?')
    params.push(filter)
  }
  if (search) {
    clauses.push(
      "(lower(title) LIKE ? OR lower(body) LIKE ? OR lower(author_username) LIKE ? OR lower(author_display_name) LIKE ?)",
    )
    const like = `%${search}%`
    params.push(like, like, like, like)
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
  const rows = await c.env.DB.prepare(
    `SELECT * FROM forum_topics${where} ORDER BY last_activity_at DESC LIMIT 60`,
  )
    .bind(...params)
    .all<ForumTopicRow>()
  const topicBadges = await badgesFor(
    c.env.DB,
    rows.results.map((row) => row.author_key),
  )
  return c.json({
    categories: FORUM_CATEGORIES,
    topics: rows.results.map((row) => ({
      ...forumTopicView(row, viewerKey),
      badge: topicBadges.get(row.author_key) ?? null,
    })),
    query: search || null,
    viewer: { claimed: !!me, username: me?.username ?? null },
  })
})
app.get('/api/forums/:id', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  const viewerKey = profileKey(c.get('player'))
  const topic = await c.env.DB.prepare(
    'SELECT * FROM forum_topics WHERE id = ?',
  )
    .bind(c.req.param('id'))
    .first<ForumTopicRow>()
  if (!topic) return c.json({ error: 'Forum topic not found.' }, 404)
  const replies = await c.env.DB.prepare(
    'SELECT * FROM forum_replies WHERE topic_id = ? ORDER BY created_at ASC LIMIT 200',
  )
    .bind(topic.id)
    .all<ForumReplyRow>()
  const blocked = me
    ? await blocksBetween(c.env.DB, me.player_key, topic.author_key)
    : false
  const replyBadges = await badgesFor(c.env.DB, [
    topic.author_key,
    ...replies.results.map((row) => row.author_key),
  ])
  return c.json({
    topic: {
      ...forumTopicView(topic, viewerKey),
      badge: replyBadges.get(topic.author_key) ?? null,
    },
    replies: replies.results.map((row) => ({
      id: row.id,
      body: row.body,
      author: {
        username: row.author_username,
        displayName: row.author_display_name,
        badge: replyBadges.get(row.author_key) ?? null,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      canEdit: row.author_key === viewerKey,
    })),
    viewer: {
      claimed: !!me,
      username: me?.username ?? null,
      canReply: !!me && !blocked,
    },
  })
})
app.post('/api/forums', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me)
    return c.json({ error: 'Claim a profile before starting a topic.' }, 400)
  const body = await c.req.json<Record<string, unknown>>()
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 4000) : ''
  const category = forumCategory(body.category)
  if (title.length < 3)
    return c.json({ error: 'A topic title needs at least 3 characters.' }, 400)
  if (!text) return c.json({ error: 'Write something in the topic body.' }, 400)
  {
    const blocked = await moderationBlock(c.env.DB, me.player_key, 'mute')
    if (blocked) return c.json({ error: blocked, muted: true }, 403)
  }
  const now = Date.now()
  const topic: ForumTopicRow = {
    id: crypto.randomUUID(),
    category,
    title,
    body: text,
    author_key: me.player_key,
    author_username: me.username,
    author_display_name: me.display_name,
    reply_count: 0,
    last_activity_at: now,
    created_at: now,
    updated_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO forum_topics (id, category, title, body, author_key, author_username, author_display_name, reply_count, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
  )
    .bind(
      topic.id,
      topic.category,
      topic.title,
      topic.body,
      topic.author_key,
      topic.author_username,
      topic.author_display_name,
      topic.last_activity_at,
      topic.created_at,
      topic.updated_at,
    )
    .run()
  // Followers hear about a new topic; a block stops that notification too.
  const followers = await c.env.DB.prepare(
    'SELECT follower_key FROM follows WHERE target_key = ? ORDER BY created_at DESC LIMIT 20',
  )
    .bind(me.player_key)
    .all<{ follower_key: string }>()
  for (const follower of followers.results) {
    if (await blocksBetween(c.env.DB, me.player_key, follower.follower_key))
      continue
    await notify(c.env.DB, {
      recipientKey: follower.follower_key,
      type: 'forum-topic',
      actor: me,
      summary: `${me.display_name} started "${title}" in the forums.`,
      panel: 'forums',
    })
  }
  return c.json(
    { topic: forumTopicView(topic, me.player_key) },
    201,
  )
})
app.post('/api/forums/:id', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before editing a topic.' }, 400)
  const topic = await c.env.DB.prepare(
    'SELECT * FROM forum_topics WHERE id = ?',
  )
    .bind(c.req.param('id'))
    .first<ForumTopicRow>()
  if (!topic) return c.json({ error: 'Forum topic not found.' }, 404)
  if (topic.author_key !== me.player_key)
    return c.json({ error: 'Only the author can edit this topic.' }, 403)
  const body = await c.req.json<Record<string, unknown>>()
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 4000) : ''
  const category = forumCategory(body.category, topic.category)
  if (title.length < 3)
    return c.json({ error: 'A topic title needs at least 3 characters.' }, 400)
  if (!text) return c.json({ error: 'Write something in the topic body.' }, 400)
  const now = Date.now()
  await c.env.DB.prepare(
    'UPDATE forum_topics SET category = ?, title = ?, body = ?, updated_at = ? WHERE id = ?',
  )
    .bind(category, title, text, now, topic.id)
    .run()
  const updated = await c.env.DB.prepare(
    'SELECT * FROM forum_topics WHERE id = ?',
  )
    .bind(topic.id)
    .first<ForumTopicRow>()
  return c.json({ topic: forumTopicView(updated ?? topic, me.player_key) })
})
app.post('/api/forums/:id/delete', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const topic = await c.env.DB.prepare(
    'SELECT * FROM forum_topics WHERE id = ?',
  )
    .bind(c.req.param('id'))
    .first<ForumTopicRow>()
  if (!topic) return c.json({ error: 'Forum topic not found.' }, 404)
  if (topic.author_key !== me.player_key)
    return c.json({ error: 'Only the author can delete this topic.' }, 403)
  await c.env.DB.prepare('DELETE FROM forum_replies WHERE topic_id = ?')
    .bind(topic.id)
    .run()
  await c.env.DB.prepare('DELETE FROM forum_topics WHERE id = ?')
    .bind(topic.id)
    .run()
  return c.json({ ok: true })
})
app.post('/api/forums/:id/replies', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before replying.' }, 400)
  const topic = await c.env.DB.prepare(
    'SELECT * FROM forum_topics WHERE id = ?',
  )
    .bind(c.req.param('id'))
    .first<ForumTopicRow>()
  if (!topic) return c.json({ error: 'Forum topic not found.' }, 404)
  if (await blocksBetween(c.env.DB, me.player_key, topic.author_key))
    return c.json(
      {
        error:
          'You cannot reply to this topic because one of you blocked the other.',
      },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 2000) : ''
  if (!text) return c.json({ error: 'Write a reply first.' }, 400)
  {
    const blocked = await moderationBlock(c.env.DB, me.player_key, 'mute')
    if (blocked) return c.json({ error: blocked, muted: true }, 403)
  }
  const now = Date.now()
  const reply: ForumReplyRow = {
    id: crypto.randomUUID(),
    topic_id: topic.id,
    author_key: me.player_key,
    author_username: me.username,
    author_display_name: me.display_name,
    body: text,
    created_at: now,
    updated_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO forum_replies (id, topic_id, author_key, author_username, author_display_name, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      reply.id,
      reply.topic_id,
      reply.author_key,
      reply.author_username,
      reply.author_display_name,
      reply.body,
      reply.created_at,
      reply.updated_at,
    )
    .run()
  await c.env.DB.prepare(
    'UPDATE forum_topics SET reply_count = reply_count + 1, last_activity_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind(now, now, topic.id)
    .run()
  if (topic.author_key !== me.player_key)
    await notify(c.env.DB, {
      recipientKey: topic.author_key,
      type: 'forum-reply',
      actor: me,
      summary: `${me.display_name} replied to "${topic.title}".`,
      panel: 'forums',
    })
  return c.json(
    {
      reply: {
        id: reply.id,
        body: reply.body,
        author: {
          username: reply.author_username,
          displayName: reply.author_display_name,
        },
        createdAt: reply.created_at,
        updatedAt: reply.updated_at,
        canEdit: true,
      },
      replyCount: topic.reply_count + 1,
      lastActivityAt: now,
    },
    201,
  )
})
app.post('/api/forums/:id/replies/:replyId', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before editing a reply.' }, 400)
  const reply = await c.env.DB.prepare(
    'SELECT * FROM forum_replies WHERE id = ? AND topic_id = ?',
  )
    .bind(c.req.param('replyId'), c.req.param('id'))
    .first<ForumReplyRow>()
  if (!reply) return c.json({ error: 'Reply not found.' }, 404)
  if (reply.author_key !== me.player_key)
    return c.json({ error: 'Only the author can edit this reply.' }, 403)
  const body = await c.req.json<Record<string, unknown>>()
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 2000) : ''
  if (!text) return c.json({ error: 'Write a reply first.' }, 400)
  const now = Date.now()
  await c.env.DB.prepare(
    'UPDATE forum_replies SET body = ?, updated_at = ? WHERE id = ?',
  )
    .bind(text, now, reply.id)
    .run()
  return c.json({
    reply: {
      id: reply.id,
      body: text,
      author: {
        username: reply.author_username,
        displayName: reply.author_display_name,
      },
      createdAt: reply.created_at,
      updatedAt: now,
      canEdit: true,
    },
  })
})
app.post('/api/forums/:id/replies/:replyId/delete', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const reply = await c.env.DB.prepare(
    'SELECT * FROM forum_replies WHERE id = ? AND topic_id = ?',
  )
    .bind(c.req.param('replyId'), c.req.param('id'))
    .first<ForumReplyRow>()
  if (!reply) return c.json({ error: 'Reply not found.' }, 404)
  if (reply.author_key !== me.player_key)
    return c.json({ error: 'Only the author can delete this reply.' }, 403)
  const topic = await c.env.DB.prepare(
    'SELECT * FROM forum_topics WHERE id = ?',
  )
    .bind(reply.topic_id)
    .first<ForumTopicRow>()
  await c.env.DB.prepare('DELETE FROM forum_replies WHERE id = ?')
    .bind(reply.id)
    .run()
  const latest = await c.env.DB.prepare(
    'SELECT MAX(created_at) AS at FROM forum_replies WHERE topic_id = ?',
  )
    .bind(reply.topic_id)
    .first<{ at: number | null }>()
  const lastActivity = Math.max(
    topic?.created_at ?? Date.now(),
    latest?.at ?? 0,
  )
  await c.env.DB.prepare(
    'UPDATE forum_topics SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END, last_activity_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind(lastActivity, Date.now(), reply.topic_id)
    .run()
  return c.json({ ok: true, lastActivityAt: lastActivity })
})
type WatchSide = { name: string; rating: number | null; title?: string | null }
type WatchGameView = {
  id: string
  status: Game['status']
  white: WatchSide | null
  black: WatchSide | null
  minutes: number
  increment: number
  days: number | null
  variant: Variant
  rated: boolean
  pool: Pool
  moveCount: number
  fen: string
  startFen: string
  pgn: string
  moves: string[]
  turn: 'w' | 'b'
  whiteMs: number
  blackMs: number
  result: Game['result']
  reason: string | null
  startedAt: number
  finishedAt: number | null
  runningMs: number
  serverNow: number
  // Which seat is a ladder bot, with its name and rating, so Watch can mark it.
  featured: boolean
  tournamentId: string | null
  tournamentRound: number | null
  bot: { side: 'w' | 'b'; name: string; rating: number } | null
}
/** Ratings for the accounts seated in a batch of games, for Watch labels. */
async function watchRatings(db: D1Database, games: Game[]) {
  const subs = Array.from(
    new Set(
      games.flatMap((game) => [game.white?.sub, game.black?.sub]).filter(
        (sub): sub is string => !!sub,
      ),
    ),
  )
  const ratings = new Map<string, number>()
  if (!subs.length) return ratings
  const rows = await db
    .prepare(
      `SELECT sub, pool, rating FROM ratings WHERE sub IN (${subs.map(() => '?').join(',')})`,
    )
    .bind(...subs)
    .all<{ sub: string; pool: Pool; rating: number }>()
  for (const row of rows.results)
    ratings.set(`${row.sub}|${row.pool}`, Math.round(row.rating))
  return ratings
}
function watchSide(
  player: Player,
  stored: number | null,
  pool: Pool,
  ratings: Map<string, number>,
): WatchSide {
  const rating =
    typeof stored === 'number'
      ? Math.round(stored)
      : player.sub
        ? ratings.get(`${player.sub}|${pool}`) ?? null
        : null
  return { name: player.name, rating }
}
/** A read-only public view of a game: no seat, no identifiers, no chat. */
function watchView(
  game: Game,
  now: number,
  ratings: Map<string, number>,
): WatchGameView {
  return {
    id: game.id,
    status: game.status,
    white: game.white ? { ...watchSide(game.white, game.whiteRating, game.pool, ratings), title: titledIn(game, ratings, 'w') } : null,
    black: game.black ? { ...watchSide(game.black, game.blackRating, game.pool, ratings), title: titledIn(game, ratings, 'b') } : null,
    minutes: game.minutes,
    increment: game.increment,
    days: game.days,
    variant: game.variant,
    rated: game.rated,
    pool: game.pool,
    moveCount: game.moves.length,
    fen: game.fen,
    startFen: game.startFen,
    pgn: game.pgn,
    moves: game.moves,
    turn: (game.fen.split(' ')[1] || 'w') as 'w' | 'b',
    whiteMs: remaining(game, 'w', now),
    blackMs: remaining(game, 'b', now),
    result: game.result,
    reason: game.reason,
    startedAt: game.startedAt ?? game.createdAt,
    finishedAt: game.status === 'finished' ? game.tickAt : null,
    runningMs:
      game.status === 'playing'
        ? Math.max(0, now - (game.startedAt ?? game.createdAt))
        : 0,
    serverNow: now,
    bot: botSeatIn(game),
    featured: featuredIn(game),
    tournamentId: game.tournamentId ?? null,
    tournamentRound: game.tournamentRound ?? null,
  }
}
/** A broadcast-style flag from stored data: a tournament game, or a game with
 * a ladder bot, or a player rated 2200 or more in this pool. */
function featuredIn(game: Game) {
  if (game.tournamentId) return true
  if (game.botId) return true
  const poolRatings = [game.whiteRating, game.blackRating]
  return poolRatings.some((rating) => typeof rating === 'number' && rating >= 2200)
}
function titledIn(game: Game, ratings: Map<string, number>, side: 'w' | 'b') {
  const player = side === 'w' ? game.white : game.black
  const stored = side === 'w' ? game.whiteRating : game.blackRating
  const rating = typeof stored === 'number' ? stored : player?.sub ? ratings.get(`${player.sub}|${game.pool}`) ?? null : null
  if (rating == null || rating < 2200) return null
  return rating >= 2600 ? 'GM' : rating >= 2400 ? 'IM' : 'FM'
}
/** The ladder bot in a game, if any, and the seat it holds. */
function botSeatIn(game: Game) {
  const bot = game.botId ? botById(game.botId) : null
  if (!bot) return null
  const side = seatFor(game, botPlayer(bot).id)
  return side ? { side, name: bot.name, rating: bot.rating } : null
}
/** Whether a claimed profile or a guest session sat in this game. */
function seatedIn(
  game: Game,
  subject: Pick<ProfileRow, 'player_id' | 'sub'>,
) {
  return [game.white, game.black].some((player) =>
    !player
      ? false
      : subject.sub
        ? player.sub === subject.sub
        : player.id === subject.player_id && !player.sub,
  )
}

app.post('/api/analysis/import', async (c) => {
  const body = await c.req.json<{ pgn?: string }>().catch(() => ({} as { pgn?: string }))
  const text = typeof body.pgn === 'string' ? body.pgn.slice(0, 200000) : ''
  if (!text.trim()) return c.json({ error: 'Paste a game first.' }, 400)
  const chess = new Chess()
  try {
    chess.loadPgn(text)
  } catch {
    return c.json({ error: 'That is not a legal game. Check the moves and try again.' }, 400)
  }
  const moves = chess.history({ verbose: true }).map((m) => m.san)
  if (!moves.length) return c.json({ error: 'That game has no moves to analyse.' }, 400)
  if (moves.length > 400) return c.json({ error: 'That game is too long to analyse here.' }, 400)
  // Rebuild the start FEN by replaying from the header FEN when present.
  let fen = START_FEN
  const fenHeader = text.match(/\[FEN\s+"([^"]+)"/i)?.[1]
  if (fenHeader) {
    try { fen = new Chess(fenHeader).fen() } catch { fen = START_FEN }
  }
  const replay = new Chess(fen)
  for (const san of moves) replay.move(san)
  return c.json({ moves, startFen: fen, fen: replay.fen(), pgn: replay.pgn() })
})

type RepertoireRow = {
  id: string
  name: string
  colour: string
  moves: string
  created_at: number
  updated_at: number
}
type DrillStatRow = { drills: number; best: number | null; last_at: number | null }
async function repertoireFor(c: any) {
  const player = c.get('player') as Player
  const key = profileKey(player)
  const profile = await profileRowByKey(c.env.DB, key)
  return { player, key, profile }
}
async function repertoireView(db: D1Database, row: RepertoireRow) {
  const stat = await db
    .prepare(
      'SELECT COUNT(*) AS drills, MAX(score) AS best, MAX(finished_at) AS last_at FROM repertoire_drills WHERE line_id = ? AND status = \'finished\'',
    )
    .bind(row.id)
    .first<DrillStatRow>()
  let moves: string[] = []
  try { moves = JSON.parse(row.moves) as string[] } catch {}
  return {
    id: row.id,
    name: row.name,
    colour: row.colour === 'b' ? 'b' : 'w',
    moves,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    drills: Number(stat?.drills ?? 0),
    bestScore: stat?.best == null ? 0 : Number(stat.best),
    lastDrillAt: stat?.last_at == null ? null : Number(stat.last_at),
  }
}
async function repertoireLineRow(db: D1Database, key: string, id: string) {
  return db
    .prepare('SELECT id, name, colour, moves, created_at, updated_at FROM repertoire_lines WHERE id = ? AND player_key = ?')
    .bind(id, key)
    .first<RepertoireRow>()
}
function repertoireColour(value: unknown): RepertoireColour | null {
  return value === 'w' || value === 'b' ? value : null
}
function cleanWatchText(value: unknown, max = 300) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : ''
}
app.get('/api/repertoire', async (c) => {
  const { key, profile } = await repertoireFor(c)
  if (!profile)
    return c.json({ lines: [], canSave: false, error: 'Claim a profile to save your own lines.' })
  const rows = await c.env.DB.prepare(
    'SELECT id, name, colour, moves, created_at, updated_at FROM repertoire_lines WHERE player_key = ? ORDER BY created_at ASC LIMIT ?',
  )
    .bind(key, MAX_REPERTOIRE_LINES)
    .all<RepertoireRow>()
  const lines = []
  for (const row of rows.results) lines.push(await repertoireView(c.env.DB, row))
  return c.json({ lines, canSave: true })
})
app.post('/api/repertoire', async (c) => {
  const { key, profile } = await repertoireFor(c)
  if (!profile)
    return c.json({ error: 'Claim a profile before saving a line.' }, 400)
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>))
  const name = cleanWatchText(body.name, MAX_LINE_NAME)
  const colour = repertoireColour(body.colour)
  const moves = cleanLineMoves(body.moves)
  if (name.length < 2) return c.json({ error: 'Give the line a short name.' }, 400)
  if (!colour) return c.json({ error: 'Choose the colour you play in this line.' }, 400)
  if (!moves) return c.json({ error: 'Those moves are not a legal line. Check every move and try again.' }, 400)
  if (!drillPlan(moves, colour))
    return c.json({ error: 'This line has no move for that colour. Add one move for your side, or choose the other colour.' }, 400)
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM repertoire_lines WHERE player_key = ?').bind(key).first<{ n: number }>()
  if (Number(count?.n ?? 0) >= MAX_REPERTOIRE_LINES)
    return c.json({ error: `You can keep at most ${MAX_REPERTOIRE_LINES} lines. Delete one first.` }, 400)
  const now = Date.now()
  const row: RepertoireRow = {
    id: crypto.randomUUID(), name, colour, moves: JSON.stringify(moves), created_at: now, updated_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO repertoire_lines (id, player_key, name, colour, moves, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(row.id, key, row.name, row.colour, row.moves, now, now).run()
  return c.json({ line: await repertoireView(c.env.DB, row) }, 201)
})
app.post('/api/repertoire/:id/delete', async (c) => {
  const { key, profile } = await repertoireFor(c)
  if (!profile) return c.json({ error: 'Claim a profile first.' }, 400)
  const row = await repertoireLineRow(c.env.DB, key, c.req.param('id'))
  if (!row) return c.json({ error: 'That line was not found.' }, 404)
  await c.env.DB.prepare('DELETE FROM repertoire_drills WHERE line_id = ? AND player_key = ?').bind(row.id, key).run()
  await c.env.DB.prepare('DELETE FROM repertoire_lines WHERE id = ? AND player_key = ?').bind(row.id, key).run()
  return c.json({ ok: true })
})
type DrillRow = {
  id: string
  line_id: string
  colour: string
  played: string
  misses: number
  status: string
  score: number | null
  started_at: number
}
async function drillRow(db: D1Database, key: string, id: string) {
  return db
    .prepare('SELECT id, line_id, colour, played, misses, status, score, started_at FROM repertoire_drills WHERE id = ? AND player_key = ?')
    .bind(id, key)
    .first<DrillRow>()
}
app.post('/api/repertoire/:id/drill/start', async (c) => {
  const { key, profile } = await repertoireFor(c)
  if (!profile) return c.json({ error: 'Claim a profile before you practise a line.' }, 400)
  const row = await repertoireLineRow(c.env.DB, key, c.req.param('id'))
  if (!row) return c.json({ error: 'That line was not found.' }, 404)
  let moves: string[] = []
  try { moves = JSON.parse(row.moves) as string[] } catch {}
  const colour = (row.colour === 'b' ? 'b' : 'w') as RepertoireColour
  const fen = drillStart(moves, colour)
  if (!fen) return c.json({ error: 'That line has no move for this colour.' }, 400)
  const drillId = crypto.randomUUID()
  await c.env.DB.prepare(
    "INSERT INTO repertoire_drills (id, line_id, player_key, colour, played, misses, status, started_at) VALUES (?, ?, ?, ?, '[]', 0, 'playing', ?)",
  ).bind(drillId, row.id, key, colour, Date.now()).run()
  return c.json({
    drill: { id: drillId, lineId: row.id, colour, fen, played: [] as string[], misses: 0, status: 'playing', score: null },
    line: await repertoireView(c.env.DB, row),
  }, 201)
})
app.post('/api/repertoire/drills/:id/move', async (c) => {
  const { key, profile } = await repertoireFor(c)
  if (!profile) return c.json({ error: 'Claim a profile first.' }, 400)
  const drill = await drillRow(c.env.DB, key, c.req.param('id'))
  if (!drill) return c.json({ error: 'That drill was not found.' }, 404)
  if (drill.status !== 'playing') return c.json({ error: 'That drill is finished. Start a new one.' }, 400)
  const line = await repertoireLineRow(c.env.DB, key, drill.line_id)
  if (!line) return c.json({ error: 'That line was not found.' }, 404)
  let moves: string[] = []
  let played: string[] = []
  try { moves = JSON.parse(line.moves) as string[]; played = JSON.parse(drill.played) as string[] } catch {}
  const colour = (drill.colour === 'b' ? 'b' : 'w') as RepertoireColour
  const body = await c.req.json<{ from?: string; to?: string; promotion?: string }>().catch(() => ({} as { from?: string; to?: string; promotion?: string }))
  if (typeof body.from !== 'string' || typeof body.to !== 'string')
    return c.json({ error: 'Send a move first.' }, 400)
  const grade = gradeDrillMove(moves, colour, played, body.from, body.to, body.promotion)
  if (!grade.ok) return c.json({ error: grade.error }, 400)
  const now = Date.now()
  if (!grade.correct) {
    const misses = drill.misses + 1
    if (misses >= 3) {
      const score = drillScore(misses, false)
      await c.env.DB.prepare(
        'UPDATE repertoire_drills SET misses = ?, status = \'failed\', score = ?, finished_at = ? WHERE id = ? AND player_key = ?',
      ).bind(misses, score, now, drill.id, key).run()
      return c.json({ correct: false, solved: false, failed: true, fen: grade.fen, replySan: null, played: [...played], misses, score, status: 'failed' })
    }
    await c.env.DB.prepare('UPDATE repertoire_drills SET misses = ? WHERE id = ? AND player_key = ?').bind(misses, drill.id, key).run()
    return c.json({ correct: false, solved: false, failed: false, fen: grade.fen, replySan: null, played: [...played], misses, status: 'playing' })
  }
  // Rebuild the played list: the player's SAN, then the server reply. The
  // board starts at the drill start (the line up to the player's first move);
  // `played` holds drill moves only, matching gradeDrillMove.
  const chess = new Chess()
  for (const san of moves.slice(0, colour === 'b' ? 1 : 0)) chess.move(san)
  for (const san of played) chess.move(san)
  const playedMove = chess.move({ from: body.from, to: body.to, promotion: body.promotion })
  const nextPlayed = [...played, playedMove.san]
  if (grade.replySan) nextPlayed.push(grade.replySan)
  const solved = grade.solved
  if (solved) {
    const score = drillScore(drill.misses, true)
    await c.env.DB.prepare(
      'UPDATE repertoire_drills SET played = ?, status = \'finished\', score = ?, finished_at = ? WHERE id = ? AND player_key = ?',
    ).bind(JSON.stringify(nextPlayed), score, now, drill.id, key).run()
    return c.json({ correct: true, solved: true, failed: false, fen: grade.fen, replySan: grade.replySan, played: nextPlayed, misses: drill.misses, score, status: 'finished' })
  }
  await c.env.DB.prepare('UPDATE repertoire_drills SET played = ? WHERE id = ? AND player_key = ?').bind(JSON.stringify(nextPlayed), drill.id, key).run()
  return c.json({ correct: true, solved: false, failed: false, fen: grade.fen, replySan: grade.replySan, played: nextPlayed, misses: drill.misses, status: 'playing' })
})
app.get('/api/watch/games/:id/chat', async (c) => {
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game || !game.public) return c.json({ error: 'This game is not on Watch.' }, 404)
  const player = c.get('player')
  const after = Number(c.req.query('after') ?? 0)
  const rows = await c.env.DB.prepare(
    'SELECT id, player_id, player_key, name, body, created_at FROM watch_chat WHERE game_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT 100',
  ).bind(game.id, Number.isFinite(after) ? after : 0).all<{ id: string; player_id: string; player_key: string; name: string; body: string; created_at: number }>()
  const myKeys = new Set([player.id, profileKey(player)])
  return c.json({
    messages: rows.results.map((row) => ({
      id: row.id,
      name: row.name,
      body: row.body,
      createdAt: row.created_at,
      mine: myKeys.has(row.player_id) || myKeys.has(row.player_key),
    })),
  })
})
app.post('/api/watch/games/:id/chat', async (c) => {
  const game = await load(c.env.DB, c.req.param('id'))
  if (!game || !game.public) return c.json({ error: 'This game is not on Watch.' }, 404)
  const player = c.get('player')
  const key = profileKey(player)
  const profile = await profileRowByKey(c.env.DB, key)
  const blocked = await moderationBlock(c.env.DB, key, 'mute')
  if (blocked) return c.json({ error: blocked, muted: true }, 403)
  const body = await c.req.json<{ body?: string }>().catch(() => ({} as { body?: string }))
  const text = cleanWatchText(body.body, 300)
  if (!text) return c.json({ error: 'Write a message first.' }, 400)
  const now = Date.now()
  const recent = await c.env.DB.prepare(
    'SELECT created_at FROM watch_chat WHERE game_id = ? AND player_key = ? ORDER BY created_at DESC LIMIT 1',
  ).bind(game.id, key).first<{ created_at: number }>()
  if (recent && now - recent.created_at < 1500)
    return c.json({ error: 'Give the chat a second.' }, 429)
  const name = profile?.display_name ?? player.name
  const message = {
    id: crypto.randomUUID(), game_id: game.id, player_key: key, player_id: player.id, name, body: text, created_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO watch_chat (id, game_id, player_key, player_id, name, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(message.id, message.game_id, message.player_key, message.player_id, message.name, message.body, message.created_at).run()
  return c.json({ message: { id: message.id, name: message.name, body: message.body, createdAt: message.created_at, mine: true } }, 201)
})

const EXPLORER_MAX_MOVES = 24
function explorerMoves(c: { req: { query(name: string): string | undefined } }): string[] | null {
  const raw = (c.req.query('moves') ?? '').trim()
  if (!raw) return []
  const moves = raw.split(',').map((move) => move.trim()).filter(Boolean)
  if (moves.length > EXPLORER_MAX_MOVES) return null
  return moves
}
app.get('/api/explorer', async (c) => {
  publicCache(c, 60)
  const moves = explorerMoves(c)
  if (!moves) return c.json({ error: 'That line is too long for the explorer.' }, 400)
  const node = explorerNode(moves)
  if (!node.fen) return c.json({ error: 'Those moves are not legal in that order.' }, 400)
  const games = masterGamesFor(moves)
  return c.json({
    moves,
    fen: node.fen,
    name: node.name,
    idea: node.idea,
    games: node.games,
    whiteWins: node.whiteWins,
    draws: node.draws,
    blackWins: node.blackWins,
    total: node.total,
    next: node.next,
    masterGames: games.map((game) => ({
      id: game.id,
      white: game.white,
      black: game.black,
      year: game.year,
      event: game.event,
      result: game.result,
      excerpt: game.excerpt,
      moveCount: game.moves.length,
    })),
    openings: MASTER_GAMES.length,
  })
})
app.get('/api/explorer/games/:id', async (c) => {
  const game = masterGameById(c.req.param('id'))
  if (!game) return c.json({ error: 'Master game not found.' }, 404)
  const opening = openingFor(game.moves)
  return c.json({
    id: game.id,
    white: game.white,
    black: game.black,
    year: game.year,
    event: game.event,
    result: game.result,
    excerpt: game.excerpt,
    moves: game.moves,
    opening: opening ? { name: opening.name, idea: opening.idea, moves: opening.moves } : null,
  })
})
app.get('/api/watch/live', async (c) => {
  const now = Date.now()
  const rows = await c.env.DB.prepare(
    "SELECT state FROM games WHERE status = 'playing' AND public = 1 AND created_at > ? ORDER BY created_at DESC LIMIT 60",
  )
    .bind(now - 43200000)
    .all<{ state: string }>()
  const games: Game[] = []
  for (const row of rows.results) {
    const game = parseGame(row.state)
    const settled = settleClock(game, now)
    if (settled !== game) {
      // A clock ran out while nobody watched. Persist the result so the game
      // leaves the live list and arrives in the archive. A concurrent update
      // wins instead of failing the whole list.
      try {
        await persistFinished(c.env, game, settled)
      } catch {}
      continue
    }
    games.push(game)
  }
  const ratings = await watchRatings(c.env.DB, games)
  return c.json({
    games: games.map((game) => watchView(game, now, ratings)),
    serverNow: now,
  })
})
app.get('/api/watch/archive', async (c) => {
  const now = Date.now()
  const wanted = (c.req.query('player') ?? '').trim().toLowerCase()
  const limit = Math.min(
    60,
    Math.max(1, Number(c.req.query('limit') ?? 24) || 24),
  )
  const rows = await c.env.DB.prepare(
    "SELECT state FROM games WHERE status = 'finished' AND public = 1 ORDER BY created_at DESC LIMIT 200",
  ).all<{ state: string }>()
  let games = rows.results
    .map((row) => parseGame(row.state))
    .filter((game) => game.result && game.white && game.black)
  if (wanted) {
    const profile = await profileRowByUsername(c.env.DB, wanted)
    games = profile ? games.filter((game) => seatedIn(game, profile)) : []
  }
  const variantFilter = (c.req.query('variant') ?? '').trim()
  if (variantFilter && (VARIANT_IDS as string[]).includes(variantFilter)) {
    games = games.filter((game) => (game.variant ?? 'standard') === variantFilter)
  }
  const resultFilter = (c.req.query('result') ?? '').trim()
  if (resultFilter === 'white') games = games.filter((game) => game.result === '1-0')
  else if (resultFilter === 'black') games = games.filter((game) => game.result === '0-1')
  else if (resultFilter === 'draw') games = games.filter((game) => game.result === '½-½')
  const ratedFilter = (c.req.query('rated') ?? '').trim()
  if (ratedFilter === 'rated') games = games.filter((game) => game.rated)
  else if (ratedFilter === 'casual') games = games.filter((game) => !game.rated)
  const ratings = await watchRatings(c.env.DB, games)
  return c.json({
    games: games
      .sort((a, b) => (b.tickAt || b.createdAt) - (a.tickAt || a.createdAt))
      .slice(0, limit)
      .map((game) => watchView(game, now, ratings)),
    player: wanted || null,
    serverNow: now,
  })
})
app.get('/api/watch/games/:id', async (c) => {
  let game = await load(c.env.DB, c.req.param('id'))
  // Private games never enter Watch, even with a direct link.
  if (!game || !game.public)
    return c.json({ error: 'This game is not on Watch.' }, 404)
  const now = Date.now()
  const settled = settleClock(game, now)
  if (settled !== game) {
    try {
      game = await persistFinished(c.env, game, settled)
      c.executionCtx.waitUntil(broadcast(c.env, game))
    } catch (error) {
      if (!(error instanceof GameError)) throw error
      game = (await load(c.env.DB, game.id)) ?? game
    }
  }
  const ratings = await watchRatings(c.env.DB, [game])
  return c.json(watchView(game, now, ratings))
})
app.get('/api/messages', async (c) => {
  const key = profileKey(c.get('player'))
  const rows = await c.env.DB.prepare(
    'SELECT * FROM direct_messages WHERE sender_key = ? OR recipient_key = ? ORDER BY created_at DESC LIMIT 400',
  )
    .bind(key, key)
    .all<{
      sender_key: string
      recipient_key: string
      body: string
      read: number
      created_at: number
    }>()
  const threads = new Map<
    string,
    { last: string; lastAt: number; fromMe: boolean; unread: number; messages: number }
  >()
  for (const row of rows.results) {
    const other = row.sender_key === key ? row.recipient_key : row.sender_key
    const thread = threads.get(other)
    if (!thread) {
      threads.set(other, {
        last: row.body,
        lastAt: row.created_at,
        fromMe: row.sender_key === key,
        unread: row.recipient_key === key && !row.read ? 1 : 0,
        messages: 1,
      })
      continue
    }
    thread.messages += 1
    if (row.recipient_key === key && !row.read) thread.unread += 1
  }
  const conversations = []
  const badges = await badgesFor(c.env.DB, Array.from(threads.keys()))
  for (const [otherKey, thread] of threads) {
    const player = await profileRowByKey(c.env.DB, otherKey)
    if (!player) continue
    conversations.push({
      username: player.username,
      displayName: player.display_name,
      avatar: player.avatar,
      badge: badges.get(otherKey) ?? null,
      lastMessage: thread.last,
      lastAt: thread.lastAt,
      fromMe: thread.fromMe,
      unread: thread.unread,
      messages: thread.messages,
    })
  }
  conversations.sort((a, b) => b.lastAt - a.lastAt)
  return c.json({
    conversations: conversations.slice(0, 50),
    unread: conversations.reduce((total, entry) => total + entry.unread, 0),
  })
})
app.get('/api/messages/:username', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before reading messages.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You cannot message yourself.' }, 400)
  const key = conversationKey(me.player_key, target.player_key)
  const rows = await c.env.DB.prepare(
    'SELECT * FROM direct_messages WHERE conversation_key = ? ORDER BY created_at ASC LIMIT 200',
  )
    .bind(key)
    .all<{
      id: string
      sender_key: string
      recipient_key: string
      body: string
      read: number
      created_at: number
    }>()
  const unread = await c.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM direct_messages WHERE conversation_key = ? AND recipient_key = ? AND read = 0',
  )
    .bind(key, me.player_key)
    .first<{ count: number }>()
  const blockedByMe = await isBlockedBy(c.env.DB, me.player_key, target.player_key)
  const blockedMe = await isBlockedBy(c.env.DB, target.player_key, me.player_key)
  const threadBadges = await badgesFor(c.env.DB, [target.player_key])
  return c.json({
    player: {
      username: target.username,
      displayName: target.display_name,
      avatar: target.avatar,
      country: target.country,
      badge: threadBadges.get(target.player_key) ?? null,
    },
    messages: rows.results.map((row) => ({
      id: row.id,
      body: row.body,
      mine: row.sender_key === me.player_key,
      read: !!row.read,
      at: row.created_at,
    })),
    unread: unread?.count ?? 0,
    blockedByMe,
    blockedMe,
    canSend: !blockedByMe && !blockedMe,
  })
})
app.post('/api/messages/:username', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before sending messages.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You cannot send a message to yourself.' }, 400)
  const body = await c.req.json<Record<string, unknown>>()
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 1000) : ''
  if (!text) return c.json({ error: 'Write a message first.' }, 400)
  {
    const blocked = await moderationBlock(c.env.DB, me.player_key, 'mute')
    if (blocked) return c.json({ error: blocked, muted: true }, 403)
  }
  if (await isBlockedBy(c.env.DB, me.player_key, target.player_key))
    return c.json(
      { error: 'You blocked this player. Unblock them to send messages.' },
      403,
    )
  if (await isBlockedBy(c.env.DB, target.player_key, me.player_key))
    return c.json(
      { error: 'This player has blocked you, so you cannot send them a message.' },
      403,
    )
  const now = Date.now()
  const message = {
    id: crypto.randomUUID(),
    body: text,
    at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO direct_messages (id, conversation_key, sender_key, recipient_key, sender_username, sender_display_name, body, read, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
  )
    .bind(
      message.id,
      conversationKey(me.player_key, target.player_key),
      me.player_key,
      target.player_key,
      me.username,
      me.display_name,
      message.body,
      message.at,
    )
    .run()
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'message',
    actor: me,
    summary: `${me.display_name} sent you a message.`,
    panel: 'messages',
  })
  return c.json({ message: { ...message, mine: true, read: false } }, 201)
})
app.post('/api/messages/:username/read', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before reading messages.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const updated = await c.env.DB.prepare(
    'UPDATE direct_messages SET read = 1 WHERE conversation_key = ? AND recipient_key = ? AND read = 0',
  )
    .bind(conversationKey(me.player_key, target.player_key), me.player_key)
    .run()
  return c.json({ ok: true, read: updated.meta.changes })
})
app.get('/api/blocks', async (c) => {
  const key = profileKey(c.get('player'))
  const rows = await c.env.DB.prepare(
    `SELECT b.created_at, p.username, p.display_name, p.avatar
     FROM player_blocks b JOIN player_profiles p ON p.player_key = b.blocked_key
     WHERE b.blocker_key = ? ORDER BY b.created_at DESC LIMIT 100`,
  )
    .bind(key)
    .all<{
      created_at: number
      username: string
      display_name: string
      avatar: string
    }>()
  return c.json({
    blocked: rows.results.map((row) => ({
      username: row.username,
      displayName: row.display_name,
      avatar: row.avatar,
      at: row.created_at,
    })),
  })
})
app.post('/api/blocks/:username', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before blocking players.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You cannot block yourself.' }, 400)
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO player_blocks (blocker_key, blocked_key, created_at) VALUES (?, ?, ?)',
  )
    .bind(me.player_key, target.player_key, Date.now())
    .run()
  return c.json({ blocked: true, username: target.username })
})
app.post('/api/blocks/:username/remove', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const removed = await c.env.DB.prepare(
    'DELETE FROM player_blocks WHERE blocker_key = ? AND blocked_key = ?',
  )
    .bind(me.player_key, target.player_key)
    .run()
  if (!removed.meta.changes)
    return c.json({ error: 'That player is not blocked.' }, 404)
  return c.json({ blocked: false, username: target.username })
})
app.post('/api/reports', async (c) => {
  const me = await profileRowByKey(c.env.DB, profileKey(c.get('player')))
  if (!me) return c.json({ error: 'Claim a profile before reporting players.' }, 400)
  const body = await c.req.json<Record<string, unknown>>()
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(typeof body.username === 'string' ? body.username : ''),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You cannot report yourself.' }, 400)
  const reason = reportReason(body.reason)
  if (!reason)
    return c.json(
      { error: 'Choose a reason: harassment, cheating, spam or other.' },
      400,
    )
  const note =
    typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  const report = {
    id: crypto.randomUUID(),
    target: target.username,
    reason,
    note,
    status: 'open',
    at: Date.now(),
  }
  await c.env.DB.prepare(
    "INSERT INTO player_reports (id, reporter_key, reporter_username, target_key, target_username, reason, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)",
  )
    .bind(
      report.id,
      me.player_key,
      me.username,
      target.player_key,
      target.username,
      report.reason,
      report.note,
      report.at,
    )
    .run()
  return c.json({ report }, 201)
})
app.get('/api/reports', async (c) => {
  const key = profileKey(c.get('player'))
  const rows = await c.env.DB.prepare(
    'SELECT id, target_username, reason, note, status, created_at FROM player_reports WHERE reporter_key = ? ORDER BY created_at DESC LIMIT 30',
  )
    .bind(key)
    .all<{
      id: string
      target_username: string
      reason: string
      note: string
      status: string
      created_at: number
    }>()
  return c.json({
    reports: rows.results.map((row) => ({
      id: row.id,
      target: row.target_username,
      reason: row.reason,
      note: row.note,
      status: row.status,
      at: row.created_at,
    })),
  })
})
app.get('/api/notifications', async (c) => {
  const key = profileKey(c.get('player'))
  const rows = await c.env.DB.prepare(
    'SELECT * FROM notifications WHERE recipient_key = ? ORDER BY created_at DESC LIMIT 30',
  )
    .bind(key)
    .all<{
      id: string
      type: string
      actor_username: string
      actor_display_name: string
      summary: string
      panel: string
      read: number
      created_at: number
    }>()
  const unread = await c.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM notifications WHERE recipient_key = ? AND read = 0',
  )
    .bind(key)
    .first<{ count: number }>()
  return c.json({
    unread: unread?.count ?? 0,
    notifications: rows.results.map((row) => ({
      id: row.id,
      type: row.type,
      actor: {
        username: row.actor_username,
        displayName: row.actor_display_name,
      },
      summary: row.summary,
      panel: row.panel,
      read: !!row.read,
      at: row.created_at,
    })),
  })
})
app.post('/api/notifications/read', async (c) => {
  const key = profileKey(c.get('player'))
  const body = await c.req
    .json<{ id?: string }>()
    .catch(() => ({}) as { id?: string })
  if (body.id && typeof body.id === 'string') {
    await c.env.DB.prepare(
      'UPDATE notifications SET read = 1 WHERE id = ? AND recipient_key = ?',
    )
      .bind(body.id, key)
      .run()
  } else {
    await c.env.DB.prepare(
      'UPDATE notifications SET read = 1 WHERE recipient_key = ?',
    )
      .bind(key)
      .run()
  }
  return c.json({ ok: true })
})
type ClubRow = {
  id: string
  slug: string
  name: string
  description: string
  join_policy: string
  owner_key: string
  created_at: number
  updated_at: number
}
type ClubMemberRow = {
  club_id: string
  player_key: string
  role: string
  status: string
  joined_at: number
  updated_at: number
}
type ClubMatchRow = {
  id: string
  club_id: string
  opponent_club_id: string
  opponent_name: string
  minutes: number
  increment: number
  created_by: string
  created_at: number
  league_id: string | null
  status: string
  home_score: number | null
  away_score: number | null
  finished_at: number | null
}
type ClubLeagueRow = {
  id: string
  club_id: string
  slug: string
  name: string
  season: string
  description: string
  status: string
  created_by: string
  created_at: number
  updated_at: number
}
type ClubVoteGameRow = {
  id: string
  club_id: string
  opponent_club_id: string
  fen: string
  moves: string
  turn: string
  move_number: number
  status: string
  host_color: string
  window_ms: number
  deadline: number
  result: string | null
  winner: string | null
  created_by: string
  created_at: number
  updated_at: number
}
function clubSlugBase(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}
async function clubBySlug(db: D1Database, slug: string) {
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) return null
  return db
    .prepare('SELECT * FROM clubs WHERE slug = ?')
    .bind(slug)
    .first<ClubRow>()
}
async function clubMembership(db: D1Database, clubId: string, key: string) {
  return db
    .prepare(
      'SELECT * FROM club_members WHERE club_id = ? AND player_key = ?',
    )
    .bind(clubId, key)
    .first<ClubMemberRow>()
}
async function clubMemberCount(db: D1Database, clubId: string) {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS count FROM club_members WHERE club_id = ? AND status = 'active'",
    )
    .bind(clubId)
    .first<{ count: number }>()
  return row?.count ?? 0
}
async function clubMemberViews(db: D1Database, clubId: string, status: string) {
  const rows = await db
    .prepare(
      `SELECT m.role, m.status, m.joined_at, p.username, p.display_name, p.country, p.avatar
       FROM club_members m JOIN player_profiles p ON p.player_key = m.player_key
       WHERE m.club_id = ? AND m.status = ?
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.joined_at ASC`,
    )
    .bind(clubId, status)
    .all<{
      role: string
      status: string
      joined_at: number
      username: string
      display_name: string
      country: string
      avatar: string
    }>()
  return rows.results.map((row) => ({
    username: row.username,
    displayName: row.display_name,
    country: row.country,
    avatar: row.avatar,
    role: row.role,
    joinedAt: row.joined_at,
  }))
}
async function clubMatchViews(db: D1Database, clubId: string) {
  const rows = await db
    .prepare(
      `SELECT m.id, m.club_id, m.opponent_club_id, m.minutes, m.increment, m.created_at,
              m.status, m.home_score, m.away_score, m.finished_at,
              h.slug AS host_slug, h.name AS host_name,
              o.slug AS opponent_slug, o.name AS opponent_name,
              l.slug AS league_slug, l.name AS league_name
       FROM club_matches m
       JOIN clubs h ON h.id = m.club_id
       JOIN clubs o ON o.id = m.opponent_club_id
       LEFT JOIN club_leagues l ON l.id = m.league_id
       WHERE m.club_id = ? OR m.opponent_club_id = ?
       ORDER BY m.created_at DESC LIMIT 30`,
    )
    .bind(clubId, clubId)
    .all<{
      id: string
      club_id: string
      opponent_club_id: string
      minutes: number
      increment: number
      created_at: number
      status: string
      home_score: number | null
      away_score: number | null
      finished_at: number | null
      host_slug: string
      host_name: string
      opponent_slug: string
      opponent_name: string
      league_slug: string | null
      league_name: string | null
    }>()
  return rows.results.map((row) => ({
    id: row.id,
    host: { slug: row.host_slug, name: row.host_name },
    opponent: { slug: row.opponent_slug, name: row.opponent_name },
    home: row.club_id === clubId,
    minutes: row.minutes,
    increment: row.increment,
    createdAt: row.created_at,
    status: row.status === 'finished' ? 'finished' : 'scheduled',
    homeScore: row.home_score,
    awayScore: row.away_score,
    finishedAt: row.finished_at,
    league:
      row.league_slug && row.league_name
        ? { slug: row.league_slug, name: row.league_name }
        : null,
  }))
}
async function clubPosts(db: D1Database, clubId: string) {
  const rows = await db
    .prepare(
      'SELECT * FROM club_posts WHERE club_id = ? ORDER BY created_at DESC LIMIT 40',
    )
    .bind(clubId)
    .all<{
      id: string
      username: string
      display_name: string
      body: string
      created_at: number
    }>()
  return rows.results.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    body: row.body,
    at: row.created_at,
  }))
}
async function clubView(
  env: Env,
  club: ClubRow,
  viewerKey: string,
  detail: boolean,
) {
  const membership = await clubMembership(env.DB, club.id, viewerKey)
  const owner = await profileRowByKey(env.DB, club.owner_key)
  const canModerate =
    !!membership &&
    membership.status === 'active' &&
    (membership.role === 'owner' || membership.role === 'admin')
  const base = {
    slug: club.slug,
    name: club.name,
    description: club.description,
    joinPolicy: club.join_policy === 'approval' ? 'approval' : 'open',
    owner: owner
      ? {
          username: owner.username,
          displayName: owner.display_name,
          avatar: owner.avatar,
        }
      : null,
    members: await clubMemberCount(env.DB, club.id),
    viewer: {
      role: membership?.role ?? null,
      status: membership?.status ?? null,
      canModerate,
    },
    createdAt: club.created_at,
  }
  if (!detail) return base
  return {
    ...base,
    memberList: await clubMemberViews(env.DB, club.id, 'active'),
    requests: canModerate
      ? await clubMemberViews(env.DB, club.id, 'pending')
      : [],
    posts: await clubPosts(env.DB, club.id),
    matches: await clubMatchViews(env.DB, club.id),
    leagues: await clubLeagueViews(env.DB, club.id, canModerate),
    votes: await clubVoteSummaries(env, club.id, viewerKey),
  }
}
async function clubActor(c: {
  env: Env
  get: (key: 'player') => Player
}) {
  return profileRowByKey(c.env.DB, profileKey(c.get('player')))
}
async function clubById(db: D1Database, id: string) {
  return db.prepare('SELECT * FROM clubs WHERE id = ?').bind(id).first<ClubRow>()
}
async function notifyClubMembers(
  db: D1Database,
  clubIds: (string | null | undefined)[],
  actor: ProfileRow,
  summary: string,
  type: string,
) {
  const ids = [...new Set(clubIds.filter((id): id is string => !!id))]
  if (!ids.length) return
  const rows = await db
    .prepare(
      `SELECT DISTINCT player_key FROM club_members WHERE club_id IN (${ids
        .map(() => '?')
        .join(', ')}) AND status = 'active'`,
    )
    .bind(...ids)
    .all<{ player_key: string }>()
  for (const row of rows.results) {
    if (row.player_key === actor.player_key) continue
    await notify(db, {
      recipientKey: row.player_key,
      type,
      actor,
      summary,
      panel: 'clubs',
    })
  }
}

/* Club leagues: a host club runs a season, adds clubs and records results. */
async function clubLeagueBySlug(
  db: D1Database,
  clubId: string,
  slug: string,
) {
  if (!/^[a-z0-9-]{2,48}$/.test(slug)) return null
  return db
    .prepare('SELECT * FROM club_leagues WHERE club_id = ? AND slug = ?')
    .bind(clubId, slug)
    .first<ClubLeagueRow>()
}
async function clubLeagueViews(
  db: D1Database,
  clubId: string,
  canModerate: boolean,
) {
  const rows = await db
    .prepare(
      `SELECT l.*, h.slug AS host_slug, h.name AS host_name,
              (SELECT COUNT(*) FROM club_league_clubs x WHERE x.league_id = l.id) AS clubs
       FROM club_leagues l JOIN clubs h ON h.id = l.club_id
       WHERE l.club_id = ? OR EXISTS (
         SELECT 1 FROM club_league_clubs x WHERE x.league_id = l.id AND x.club_id = ?
       )
       ORDER BY l.created_at DESC LIMIT 20`,
    )
    .bind(clubId, clubId)
    .all<ClubLeagueRow & { host_slug: string; host_name: string; clubs: number }>()
  return rows.results.map((row) => ({
    slug: row.slug,
    name: row.name,
    season: row.season,
    status: row.status,
    host: { slug: row.host_slug, name: row.host_name },
    clubs: row.clubs,
    canAdmin: canModerate && row.club_id === clubId,
    createdAt: row.created_at,
  }))
}
async function leagueClubRows(db: D1Database, leagueId: string) {
  const rows = await db
    .prepare(
      `SELECT c.id, c.slug, c.name, c.description
       FROM club_league_clubs p JOIN clubs c ON c.id = p.club_id
       WHERE p.league_id = ? ORDER BY c.name ASC`,
    )
    .bind(leagueId)
    .all<{ id: string; slug: string; name: string; description: string }>()
  return rows.results
}
async function leagueStandings(db: D1Database, leagueId: string) {
  const rows = await db
    .prepare(
      `SELECT c.slug, c.name, COALESCE(s.played, 0) AS played, COALESCE(s.won, 0) AS won,
              COALESCE(s.drawn, 0) AS drawn, COALESCE(s.lost, 0) AS lost,
              COALESCE(s.points, 0) AS points
       FROM club_league_clubs p JOIN clubs c ON c.id = p.club_id
       LEFT JOIN club_league_standings s
         ON s.league_id = p.league_id AND s.club_id = p.club_id
       WHERE p.league_id = ?`,
    )
    .bind(leagueId)
    .all<{
      slug: string
      name: string
      played: number
      won: number
      drawn: number
      lost: number
      points: number
    }>()
  return rows.results
    .sort(
      (a, b) =>
        b.points - a.points || b.won - a.won || a.name.localeCompare(b.name),
    )
    .map((row, index) => ({
      rank: index + 1,
      slug: row.slug,
      name: row.name,
      played: row.played,
      won: row.won,
      drawn: row.drawn,
      lost: row.lost,
      points: row.points,
    }))
}
async function leagueMatchViews(db: D1Database, leagueId: string) {
  const rows = await db
    .prepare(
      `SELECT m.id, m.status, m.home_score, m.away_score, m.finished_at,
              m.minutes, m.increment, m.created_at,
              h.slug AS host_slug, h.name AS host_name,
              o.slug AS opponent_slug, o.name AS opponent_name
       FROM club_matches m
       JOIN clubs h ON h.id = m.club_id
       JOIN clubs o ON o.id = m.opponent_club_id
       WHERE m.league_id = ?
       ORDER BY m.created_at DESC LIMIT 40`,
    )
    .bind(leagueId)
    .all<{
      id: string
      status: string
      home_score: number | null
      away_score: number | null
      finished_at: number | null
      minutes: number
      increment: number
      created_at: number
      host_slug: string
      host_name: string
      opponent_slug: string
      opponent_name: string
    }>()
  return rows.results.map((row) => ({
    id: row.id,
    host: { slug: row.host_slug, name: row.host_name },
    opponent: { slug: row.opponent_slug, name: row.opponent_name },
    status: row.status === 'finished' ? 'finished' : 'scheduled',
    homeScore: row.home_score,
    awayScore: row.away_score,
    finishedAt: row.finished_at,
    minutes: row.minutes,
    increment: row.increment,
    createdAt: row.created_at,
  }))
}
async function leagueView(
  env: Env,
  league: ClubLeagueRow,
  viewerKey: string,
) {
  const host = await clubById(env.DB, league.club_id)
  const membership = host
    ? await clubMembership(env.DB, host.id, viewerKey)
    : null
  return {
    slug: league.slug,
    name: league.name,
    season: league.season,
    description: league.description,
    status: league.status,
    host: host ? { slug: host.slug, name: host.name } : null,
    canAdmin:
      !!membership &&
      membership.status === 'active' &&
      membership.role !== 'member',
    createdAt: league.created_at,
    standings: await leagueStandings(env.DB, league.id),
    clubs: (await leagueClubRows(env.DB, league.id)).map((club) => ({
      slug: club.slug,
      name: club.name,
    })),
    matches: await leagueMatchViews(env.DB, league.id),
  }
}
async function updateLeagueStandings(
  db: D1Database,
  leagueId: string,
  homeClubId: string,
  awayClubId: string,
  result: 'home' | 'away' | 'draw',
) {
  const now = Date.now()
  const sides = [
    {
      clubId: homeClubId,
      won: result === 'home' ? 1 : 0,
      drawn: result === 'draw' ? 1 : 0,
      lost: result === 'away' ? 1 : 0,
    },
    {
      clubId: awayClubId,
      won: result === 'away' ? 1 : 0,
      drawn: result === 'draw' ? 1 : 0,
      lost: result === 'home' ? 1 : 0,
    },
  ]
  for (const side of sides) {
    await db
      .prepare(
        'INSERT OR IGNORE INTO club_league_standings (league_id, club_id, played, won, drawn, lost, points, updated_at) VALUES (?, ?, 0, 0, 0, 0, 0, ?)',
      )
      .bind(leagueId, side.clubId, now)
      .run()
    await db
      .prepare(
        'UPDATE club_league_standings SET played = played + 1, won = won + ?, drawn = drawn + ?, lost = lost + ?, points = points + ?, updated_at = ? WHERE league_id = ? AND club_id = ?',
      )
      .bind(
        side.won,
        side.drawn,
        side.lost,
        side.won + side.drawn * 0.5,
        now,
        leagueId,
        side.clubId,
      )
      .run()
  }
}

/* Vote chess: one club-side ballot per member for each move. */
function parseVoteMoves(raw: string): string[] {
  try {
    const value = JSON.parse(raw)
    return Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === 'string')
      : []
  } catch {
    return []
  }
}
function voteTurnSide(game: ClubVoteGameRow): 'home' | 'away' {
  return game.turn === game.host_color ? 'home' : 'away'
}
async function voteGameRowById(db: D1Database, id: string) {
  return db
    .prepare('SELECT * FROM club_vote_games WHERE id = ?')
    .bind(id)
    .first<ClubVoteGameRow>()
}
async function voteGameForClub(
  db: D1Database,
  clubId: string,
  id: string,
) {
  return db
    .prepare(
      'SELECT * FROM club_vote_games WHERE id = ? AND (club_id = ? OR opponent_club_id = ?)',
    )
    .bind(id, clubId, clubId)
    .first<ClubVoteGameRow>()
}
async function voteCandidates(db: D1Database, game: ClubVoteGameRow) {
  if (game.status !== 'voting') return []
  const rows = await db
    .prepare(
      'SELECT vote, COUNT(*) AS count FROM club_vote_ballots WHERE game_id = ? AND move_number = ? GROUP BY vote',
    )
    .bind(game.id, game.move_number)
    .all<{ vote: string; count: number }>()
  const counts = new Map(rows.results.map((row) => [row.vote, row.count]))
  const chess = new Chess(game.fen)
  return chess
    .moves({ verbose: true })
    .map((move) => {
      const uci = `${move.from}${move.to}${move.promotion ?? ''}`
      return {
        uci,
        san: move.san,
        from: move.from,
        to: move.to,
        promotion: move.promotion ?? null,
        votes: counts.get(uci) ?? 0,
      }
    })
    .sort((a, b) => b.votes - a.votes || a.san.localeCompare(b.san))
}
async function voteGameView(
  env: Env,
  game: ClubVoteGameRow,
  viewerKey: string,
  detail: boolean,
) {
  const host = await clubById(env.DB, game.club_id)
  const opponent = await clubById(env.DB, game.opponent_club_id)
  const hostMembership = await clubMembership(env.DB, game.club_id, viewerKey)
  const awayMembership = await clubMembership(
    env.DB,
    game.opponent_club_id,
    viewerKey,
  )
  const mySide =
    hostMembership?.status === 'active'
      ? 'home'
      : awayMembership?.status === 'active'
        ? 'away'
        : null
  const side = voteTurnSide(game)
  const isAdmin = (membership: ClubMemberRow | null) =>
    !!membership &&
    membership.status === 'active' &&
    membership.role !== 'member'
  const open = game.status === 'voting' && game.deadline > Date.now()
  const base = {
    id: game.id,
    host: host ? { slug: host.slug, name: host.name } : null,
    opponent: opponent ? { slug: opponent.slug, name: opponent.name } : null,
    hostColor: game.host_color,
    turn: game.turn,
    side,
    moveNumber: game.move_number,
    status: game.status === 'finished' ? 'finished' : 'voting',
    fen: game.fen,
    moves: parseVoteMoves(game.moves),
    deadline: game.deadline,
    windowMinutes: Math.max(1, Math.round(game.window_ms / 60000)),
    result: game.result,
    winner: game.winner,
    viewer: {
      mySide,
      canVote: mySide === side && open,
      canAdmin: isAdmin(hostMembership ?? null) || isAdmin(awayMembership ?? null),
    },
  }
  if (!detail) return base
  const candidates = await voteCandidates(env.DB, game)
  const mine = await env.DB
    .prepare(
      'SELECT vote FROM club_vote_ballots WHERE game_id = ? AND move_number = ? AND player_key = ?',
    )
    .bind(game.id, game.move_number, viewerKey)
    .first<{ vote: string }>()
  return {
    ...base,
    candidates,
    myVote: mine?.vote ?? null,
    votesTotal: candidates.reduce((total, entry) => total + entry.votes, 0),
    leader: candidates.find((entry) => entry.votes > 0) ?? null,
  }
}
async function clubVoteSummaries(
  env: Env,
  clubId: string,
  viewerKey: string,
) {
  const rows = await env.DB.prepare(
    'SELECT * FROM club_vote_games WHERE club_id = ? OR opponent_club_id = ? ORDER BY created_at DESC LIMIT 20',
  )
    .bind(clubId, clubId)
    .all<ClubVoteGameRow>()
  const summaries = []
  for (const row of rows.results)
    summaries.push(await voteGameView(env, row, viewerKey, false))
  return summaries
}
async function applyVoteMove(
  env: Env,
  game: ClubVoteGameRow,
  uci: string,
  actor: ProfileRow | null,
) {
  if (game.status !== 'voting') return null
  const chess = new Chess(game.fen)
  const move = chess
    .moves({ verbose: true })
    .find((entry) => `${entry.from}${entry.to}${entry.promotion ?? ''}` === uci)
  if (!move) return null
  chess.move({ from: move.from, to: move.to, promotion: move.promotion })
  const moves = parseVoteMoves(game.moves)
  moves.push(move.san)
  const now = Date.now()
  const turn = chess.turn()
  const finished = chess.isGameOver()
  const winner = chess.isCheckmate()
    ? turn === 'w'
      ? 'black'
      : 'white'
    : null
  const result = finished
    ? chess.isCheckmate()
      ? winner === 'white'
        ? '1-0'
        : '0-1'
      : '1/2-1/2'
    : null
  const deadline = finished ? game.deadline : now + game.window_ms
  // The move_number guard means two readers can never apply the same move twice.
  const updated = await env.DB.prepare(
    "UPDATE club_vote_games SET fen = ?, moves = ?, turn = ?, move_number = ?, status = ?, deadline = ?, result = ?, winner = ?, updated_at = ? WHERE id = ? AND move_number = ? AND status = 'voting'",
  )
    .bind(
      chess.fen(),
      JSON.stringify(moves),
      turn,
      game.move_number + 1,
      finished ? 'finished' : 'voting',
      deadline,
      result,
      winner,
      now,
      game.id,
      game.move_number,
    )
    .run()
  if (!updated.meta.changes) return null
  await env.DB.prepare(
    'DELETE FROM club_vote_ballots WHERE game_id = ? AND move_number = ?',
  )
    .bind(game.id, game.move_number)
    .run()
  const next: ClubVoteGameRow = {
    ...game,
    fen: chess.fen(),
    moves: JSON.stringify(moves),
    turn,
    move_number: game.move_number + 1,
    status: finished ? 'finished' : 'voting',
    deadline,
    result,
    winner,
    updated_at: now,
  }
  const notifyActor = actor ?? (await profileRowByKey(env.DB, game.created_by))
  if (notifyActor) {
    const nextSide = voteTurnSide(next)
    const onMove = await clubById(
      env.DB,
      nextSide === 'home' ? next.club_id : next.opponent_club_id,
    )
    const other = await clubById(
      env.DB,
      nextSide === 'home' ? next.opponent_club_id : next.club_id,
    )
    await notifyClubMembers(
      env.DB,
      [onMove?.id],
      notifyActor,
      finished
        ? `Vote chess vs ${other?.name ?? 'the other club'}: ${move.san} was played. The game is over (${result}).`
        : `Vote chess vs ${other?.name ?? 'the other club'}: ${move.san} was played. ${onMove?.name ?? 'Your club'} is on the move.`,
      'club-vote',
    )
  }
  return next
}
async function settleVoteGame(
  env: Env,
  game: ClubVoteGameRow,
  actor: ProfileRow | null,
) {
  if (game.status !== 'voting' || game.deadline > Date.now()) return game
  const tally = await env.DB.prepare(
    'SELECT vote, COUNT(*) AS count, MIN(updated_at) AS first_vote FROM club_vote_ballots WHERE game_id = ? AND move_number = ? GROUP BY vote ORDER BY count DESC, first_vote ASC, vote ASC LIMIT 1',
  )
    .bind(game.id, game.move_number)
    .first<{ vote: string; count: number; first_vote: number }>()
  if (!tally) {
    // Nobody voted yet: keep the vote open for one more window.
    const now = Date.now()
    await env.DB.prepare(
      "UPDATE club_vote_games SET deadline = ?, updated_at = ? WHERE id = ? AND move_number = ? AND status = 'voting'",
    )
      .bind(now + game.window_ms, now, game.id, game.move_number)
      .run()
    return {
      ...game,
      deadline: now + game.window_ms,
      updated_at: now,
    }
  }
  return (
    (await applyVoteMove(env, game, tally.vote, actor)) ??
    (await voteGameRowById(env.DB, game.id)) ??
    game
  )
}
app.get('/api/clubs', async (c) => {
  const query = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 32)
  const viewerKey = profileKey(c.get('player'))
  const rows = query
    ? await c.env.DB.prepare(
        'SELECT * FROM clubs WHERE name LIKE ? OR slug LIKE ? ORDER BY name ASC LIMIT 30',
      )
        .bind(`%${query}%`, `%${query}%`)
        .all<ClubRow>()
    : await c.env.DB.prepare(
        'SELECT * FROM clubs ORDER BY created_at DESC LIMIT 30',
      ).all<ClubRow>()
  const memberships = await c.env.DB.prepare(
    'SELECT club_id, role, status FROM club_members WHERE player_key = ?',
  )
    .bind(viewerKey)
    .all<{ club_id: string; role: string; status: string }>()
  const mine = new Map(
    memberships.results.map((row) => [row.club_id, row]),
  )
  const counts = await c.env.DB.prepare(
    "SELECT club_id, COUNT(*) AS count FROM club_members WHERE status = 'active' GROUP BY club_id",
  ).all<{ club_id: string; count: number }>()
  const countByClub = new Map(counts.results.map((row) => [row.club_id, row.count]))
  return c.json({
    clubs: rows.results.map((club) => ({
      slug: club.slug,
      name: club.name,
      description: club.description,
      joinPolicy: club.join_policy === 'approval' ? 'approval' : 'open',
      members: countByClub.get(club.id) ?? 0,
      viewer: {
        role: mine.get(club.id)?.role ?? null,
        status: mine.get(club.id)?.status ?? null,
      },
    })),
  })
})
app.get('/api/clubs/:slug', async (c) => {
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  return c.json(await clubView(c.env, club, profileKey(c.get('player')), true))
})
app.post('/api/clubs', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile before creating a club.' }, 400)
  const body = await c.req.json<Record<string, unknown>>()
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : ''
  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 280) : ''
  const joinPolicy = body.joinPolicy === 'approval' ? 'approval' : 'open'
  if (name.length < 3)
    return c.json({ error: 'A club name needs at least 3 characters.' }, 400)
  const base = clubSlugBase(name)
  if (base.length < 2)
    return c.json({ error: 'Use letters or numbers in the club name.' }, 400)
  let slug = base
  for (let attempt = 2; attempt < 40; attempt += 1) {
    const taken = await clubBySlug(c.env.DB, slug)
    if (!taken) break
    slug = `${base}-${attempt}`
  }
  if (await clubBySlug(c.env.DB, slug))
    return c.json({ error: 'That club name is already in use.' }, 409)
  const now = Date.now()
  const club: ClubRow = {
    id: crypto.randomUUID(),
    slug,
    name,
    description,
    join_policy: joinPolicy,
    owner_key: me.player_key,
    created_at: now,
    updated_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO clubs (id, slug, name, description, join_policy, owner_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      club.id,
      club.slug,
      club.name,
      club.description,
      club.join_policy,
      club.owner_key,
      club.created_at,
      club.updated_at,
    )
    .run()
  await c.env.DB.prepare(
    "INSERT INTO club_members (club_id, player_key, role, status, joined_at, updated_at) VALUES (?, ?, 'owner', 'active', ?, ?)",
  )
    .bind(club.id, me.player_key, now, now)
    .run()
  return c.json(await clubView(c.env, club, me.player_key, true), 201)
})
app.post('/api/clubs/:slug/join', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile before joining a club.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const existing = await clubMembership(c.env.DB, club.id, me.player_key)
  if (existing?.status === 'active')
    return c.json({ error: 'You are already a member of this club.' }, 409)
  if (existing?.status === 'pending')
    return c.json({ error: 'Your join request is already waiting.' }, 409)
  const now = Date.now()
  const status = club.join_policy === 'approval' ? 'pending' : 'active'
  await c.env.DB.prepare(
    "INSERT INTO club_members (club_id, player_key, role, status, joined_at, updated_at) VALUES (?, ?, 'member', ?, ?, ?) ON CONFLICT(club_id, player_key) DO UPDATE SET role = 'member', status = excluded.status, joined_at = excluded.joined_at, updated_at = excluded.updated_at",
  )
    .bind(club.id, me.player_key, status, now, now)
    .run()
  const owner = await profileRowByKey(c.env.DB, club.owner_key)
  if (owner && owner.player_key !== me.player_key)
    await notify(c.env.DB, {
      recipientKey: owner.player_key,
      type: status === 'pending' ? 'club-request' : 'club-join',
      actor: me,
      summary:
        status === 'pending'
          ? `${me.display_name} asked to join ${club.name}.`
          : `${me.display_name} joined ${club.name}.`,
      panel: 'clubs',
    })
  return c.json(
    { status, club: await clubView(c.env, club, me.player_key, true) },
    status === 'pending' ? 202 : 201,
  )
})
app.post('/api/clubs/:slug/request/cancel', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const removed = await c.env.DB.prepare(
    "DELETE FROM club_members WHERE club_id = ? AND player_key = ? AND status = 'pending'",
  )
    .bind(club.id, me.player_key)
    .run()
  if (!removed.meta.changes)
    return c.json({ error: 'You have no waiting request for this club.' }, 404)
  return c.json({ ok: true })
})
app.post('/api/clubs/:slug/leave', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const membership = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!membership || membership.status !== 'active')
    return c.json({ error: 'You are not a member of this club.' }, 404)
  if (membership.role === 'owner')
    return c.json(
      {
        error:
          'Owners cannot leave their club. Transfer ownership to another member first.',
      },
      400,
    )
  await c.env.DB.prepare(
    'DELETE FROM club_members WHERE club_id = ? AND player_key = ?',
  )
    .bind(club.id, me.player_key)
    .run()
  return c.json({ ok: true })
})
app.post('/api/clubs/:slug/members/:username/remove', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json({ error: 'Only club owners and admins can remove members.' }, 403)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const membership = await clubMembership(c.env.DB, club.id, target.player_key)
  if (!membership || membership.status !== 'active')
    return c.json({ error: 'That player is not a member of this club.' }, 404)
  if (membership.role === 'owner')
    return c.json({ error: 'The club owner cannot be removed.' }, 403)
  if (mine.role === 'admin' && membership.role === 'admin')
    return c.json({ error: 'Only the owner can remove another admin.' }, 403)
  await c.env.DB.prepare(
    'DELETE FROM club_members WHERE club_id = ? AND player_key = ?',
  )
    .bind(club.id, target.player_key)
    .run()
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'club-remove',
    actor: me,
    summary: `You were removed from ${club.name}.`,
    panel: 'clubs',
  })
  return c.json({ ok: true })
})
app.post('/api/clubs/:slug/members/:username/role', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role !== 'owner')
    return c.json({ error: 'Only the club owner can change roles.' }, 403)
  const body = await c.req.json<Record<string, unknown>>()
  const role = body.role === 'admin' ? 'admin' : body.role === 'member' ? 'member' : ''
  if (!role) return c.json({ error: 'Choose admin or member.' }, 400)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const membership = await clubMembership(c.env.DB, club.id, target.player_key)
  if (!membership || membership.status !== 'active')
    return c.json({ error: 'That player is not a member of this club.' }, 404)
  if (membership.role === 'owner')
    return c.json({ error: 'The owner already has full control.' }, 400)
  await c.env.DB.prepare(
    'UPDATE club_members SET role = ?, updated_at = ? WHERE club_id = ? AND player_key = ?',
  )
    .bind(role, Date.now(), club.id, target.player_key)
    .run()
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'club-role',
    actor: me,
    summary:
      role === 'admin'
        ? `You are now an admin of ${club.name}.`
        : `You are now a member of ${club.name}.`,
    panel: 'clubs',
  })
  return c.json({ ok: true, role })
})
app.post('/api/clubs/:slug/transfer', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role !== 'owner')
    return c.json({ error: 'Only the club owner can transfer ownership.' }, 403)
  const body = await c.req.json<Record<string, unknown>>()
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(typeof body.username === 'string' ? body.username : ''),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  if (target.player_key === me.player_key)
    return c.json({ error: 'You already own this club.' }, 400)
  const membership = await clubMembership(c.env.DB, club.id, target.player_key)
  if (!membership || membership.status !== 'active')
    return c.json({ error: 'Choose an active member of this club.' }, 400)
  const now = Date.now()
  await c.env.DB.prepare(
    "UPDATE club_members SET role = 'admin', updated_at = ? WHERE club_id = ? AND player_key = ?",
  )
    .bind(now, club.id, me.player_key)
    .run()
  await c.env.DB.prepare(
    "UPDATE club_members SET role = 'owner', updated_at = ? WHERE club_id = ? AND player_key = ?",
  )
    .bind(now, club.id, target.player_key)
    .run()
  await c.env.DB.prepare(
    'UPDATE clubs SET owner_key = ?, updated_at = ? WHERE id = ?',
  )
    .bind(target.player_key, now, club.id)
    .run()
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'club-owner',
    actor: me,
    summary: `${me.display_name} made you the owner of ${club.name}.`,
    panel: 'clubs',
  })
  return c.json({ ok: true })
})
app.post('/api/clubs/:slug/requests/:username/approve', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json({ error: 'Only club owners and admins can approve requests.' }, 403)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const updated = await c.env.DB.prepare(
    "UPDATE club_members SET status = 'active', role = 'member', updated_at = ? WHERE club_id = ? AND player_key = ? AND status = 'pending'",
  )
    .bind(Date.now(), club.id, target.player_key)
    .run()
  if (!updated.meta.changes)
    return c.json({ error: 'That player has no waiting request.' }, 404)
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'club-approved',
    actor: me,
    summary: `Your request to join ${club.name} was approved.`,
    panel: 'clubs',
  })
  return c.json({ ok: true })
})
app.post('/api/clubs/:slug/requests/:username/reject', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json({ error: 'Only club owners and admins can reject requests.' }, 403)
  const target = await profileRowByUsername(
    c.env.DB,
    normalizeUsername(c.req.param('username')),
  )
  if (!target) return c.json({ error: 'Player not found.' }, 404)
  const removed = await c.env.DB.prepare(
    "DELETE FROM club_members WHERE club_id = ? AND player_key = ? AND status = 'pending'",
  )
    .bind(club.id, target.player_key)
    .run()
  if (!removed.meta.changes)
    return c.json({ error: 'That player has no waiting request.' }, 404)
  await notify(c.env.DB, {
    recipientKey: target.player_key,
    type: 'club-rejected',
    actor: me,
    summary: `Your request to join ${club.name} was declined.`,
    panel: 'clubs',
  })
  return c.json({ ok: true })
})
app.post('/api/clubs/:slug/posts', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const membership = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!membership || membership.status !== 'active')
    return c.json({ error: 'Only club members can post in the feed.' }, 403)
  const body = await c.req.json<Record<string, unknown>>()
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 500) : ''
  if (!text) return c.json({ error: 'Write something before posting.' }, 400)
  {
    const blocked = await moderationBlock(c.env.DB, me.player_key, 'mute')
    if (blocked) return c.json({ error: blocked, muted: true }, 403)
  }
  const post = {
    id: crypto.randomUUID(),
    username: me.username,
    displayName: me.display_name,
    body: text,
    at: Date.now(),
  }
  await c.env.DB.prepare(
    'INSERT INTO club_posts (id, club_id, player_key, username, display_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(post.id, club.id, me.player_key, post.username, post.displayName, post.body, post.at)
    .run()
  return c.json({ post }, 201)
})
app.post('/api/clubs/:slug/matches', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json({ error: 'Only club owners and admins can create matches.' }, 403)
  const body = await c.req.json<Record<string, unknown>>()
  const minutes = Number(body.minutes)
  const increment = Number(body.increment)
  if (!validControl(minutes, increment))
    return c.json({ error: 'Choose a valid time control.' }, 400)
  const opponent = await clubBySlug(
    c.env.DB,
    typeof body.opponentSlug === 'string' ? body.opponentSlug.toLowerCase() : '',
  )
  if (!opponent) return c.json({ error: 'Choose an opponent club.' }, 404)
  if (opponent.id === club.id)
    return c.json({ error: 'A club cannot play itself.' }, 400)
  const now = Date.now()
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    'INSERT INTO club_matches (id, club_id, opponent_club_id, opponent_name, minutes, increment, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, club.id, opponent.id, opponent.name, minutes, increment, me.player_key, now)
    .run()
  const participants = await c.env.DB.prepare(
    "SELECT m.player_key FROM club_members m WHERE m.club_id IN (?, ?) AND m.status = 'active'",
  )
    .bind(club.id, opponent.id)
    .all<{ player_key: string }>()
  const summary = `${club.name} scheduled a ${minutes} + ${increment} club match against ${opponent.name}.`
  // One notification per player, even when they belong to both clubs.
  for (const recipientKey of new Set(
    participants.results.map((participant) => participant.player_key),
  )) {
    if (recipientKey === me.player_key) continue
    await notify(c.env.DB, {
      recipientKey,
      type: 'club-match',
      actor: me,
      summary,
      panel: 'clubs',
    })
  }
  return c.json(
    {
      match: {
        id,
        host: { slug: club.slug, name: club.name },
        opponent: { slug: opponent.slug, name: opponent.name },
        home: true,
        minutes,
        increment,
        createdAt: now,
      },
    },
    201,
  )
})
app.get('/api/clubs/:slug/leagues', async (c) => {
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const membership = await clubMembership(
    c.env.DB,
    club.id,
    profileKey(c.get('player')),
  )
  const canModerate =
    !!membership &&
    membership.status === 'active' &&
    membership.role !== 'member'
  return c.json({
    leagues: await clubLeagueViews(c.env.DB, club.id, canModerate),
  })
})
app.post('/api/clubs/:slug/leagues', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json(
      { error: 'Only club owners and admins can create a league.' },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 48) : ''
  const season =
    typeof body.season === 'string' && body.season.trim()
      ? body.season.trim().slice(0, 32)
      : 'Season 1'
  const description =
    typeof body.description === 'string'
      ? body.description.trim().slice(0, 280)
      : ''
  if (name.length < 3)
    return c.json({ error: 'A league name needs at least 3 characters.' }, 400)
  const base = clubSlugBase(name)
  if (base.length < 2)
    return c.json({ error: 'Use letters or numbers in the league name.' }, 400)
  let slug = base
  for (let attempt = 2; attempt < 40; attempt += 1) {
    if (!(await clubLeagueBySlug(c.env.DB, club.id, slug))) break
    slug = `${base}-${attempt}`
  }
  if (await clubLeagueBySlug(c.env.DB, club.id, slug))
    return c.json({ error: 'That league already exists in this club.' }, 409)
  const now = Date.now()
  const league: ClubLeagueRow = {
    id: crypto.randomUUID(),
    club_id: club.id,
    slug,
    name,
    season,
    description,
    status: 'active',
    created_by: me.player_key,
    created_at: now,
    updated_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO club_leagues (id, club_id, slug, name, season, description, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      league.id,
      league.club_id,
      league.slug,
      league.name,
      league.season,
      league.description,
      league.status,
      league.created_by,
      league.created_at,
      league.updated_at,
    )
    .run()
  for (const participant of [
    { clubId: club.id, addedBy: me.player_key },
  ]) {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO club_league_clubs (league_id, club_id, added_by, added_at) VALUES (?, ?, ?, ?)',
    )
      .bind(league.id, participant.clubId, participant.addedBy, now)
      .run()
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO club_league_standings (league_id, club_id, played, won, drawn, lost, points, updated_at) VALUES (?, ?, 0, 0, 0, 0, 0, ?)',
    )
      .bind(league.id, participant.clubId, now)
      .run()
  }
  return c.json(await leagueView(c.env, league, me.player_key), 201)
})
app.get('/api/clubs/:slug/leagues/:leagueSlug', async (c) => {
  const host = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!host) return c.json({ error: 'Club not found.' }, 404)
  const league = await clubLeagueBySlug(
    c.env.DB,
    host.id,
    c.req.param('leagueSlug').toLowerCase(),
  )
  if (!league) return c.json({ error: 'League not found.' }, 404)
  return c.json(await leagueView(c.env, league, profileKey(c.get('player'))))
})
app.post('/api/clubs/:slug/leagues/:leagueSlug/clubs', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const host = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!host) return c.json({ error: 'Club not found.' }, 404)
  const league = await clubLeagueBySlug(
    c.env.DB,
    host.id,
    c.req.param('leagueSlug').toLowerCase(),
  )
  if (!league) return c.json({ error: 'League not found.' }, 404)
  const mine = await clubMembership(c.env.DB, host.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json(
      { error: 'Only the league host club admins can add clubs.' },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const target = await clubBySlug(
    c.env.DB,
    typeof body.clubSlug === 'string' ? body.clubSlug.toLowerCase() : '',
  )
  if (!target) return c.json({ error: 'Choose a club to add.' }, 404)
  const now = Date.now()
  const added = await c.env.DB.prepare(
    'INSERT OR IGNORE INTO club_league_clubs (league_id, club_id, added_by, added_at) VALUES (?, ?, ?, ?)',
  )
    .bind(league.id, target.id, me.player_key, now)
    .run()
  if (!added.meta.changes)
    return c.json({ error: 'That club is already in this league.' }, 409)
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO club_league_standings (league_id, club_id, played, won, drawn, lost, points, updated_at) VALUES (?, ?, 0, 0, 0, 0, 0, ?)',
  )
    .bind(league.id, target.id, now)
    .run()
  await notifyClubMembers(
    c.env.DB,
    [target.id],
    me,
    `${me.display_name} added ${target.name} to ${league.name} (${league.season}).`,
    'club-league',
  )
  return c.json(await leagueView(c.env, league, me.player_key), 201)
})
app.post('/api/clubs/:slug/leagues/:leagueSlug/matches', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const host = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!host) return c.json({ error: 'Club not found.' }, 404)
  const league = await clubLeagueBySlug(
    c.env.DB,
    host.id,
    c.req.param('leagueSlug').toLowerCase(),
  )
  if (!league) return c.json({ error: 'League not found.' }, 404)
  const mine = await clubMembership(c.env.DB, host.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json(
      { error: 'Only the league host club admins can create league matches.' },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const minutes = Number(body.minutes)
  const increment = Number(body.increment)
  if (!validControl(minutes, increment))
    return c.json({ error: 'Choose a valid time control.' }, 400)
  const home = await clubBySlug(
    c.env.DB,
    typeof body.homeSlug === 'string' ? body.homeSlug.toLowerCase() : '',
  )
  const away = await clubBySlug(
    c.env.DB,
    typeof body.awaySlug === 'string' ? body.awaySlug.toLowerCase() : '',
  )
  if (!home || !away) return c.json({ error: 'Choose two league clubs.' }, 404)
  if (home.id === away.id)
    return c.json({ error: 'A club cannot play itself.' }, 400)
  const participants = await leagueClubRows(c.env.DB, league.id)
  const participantIds = new Set(participants.map((club) => club.id))
  if (!participantIds.has(home.id) || !participantIds.has(away.id))
    return c.json({ error: 'Both clubs must be in this league.' }, 400)
  const now = Date.now()
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    "INSERT INTO club_matches (id, club_id, opponent_club_id, opponent_name, minutes, increment, created_by, created_at, league_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled')",
  )
    .bind(
      id,
      home.id,
      away.id,
      away.name,
      minutes,
      increment,
      me.player_key,
      now,
      league.id,
    )
    .run()
  await notifyClubMembers(
    c.env.DB,
    [home.id, away.id],
    me,
    `${league.name}: ${home.name} vs ${away.name} (${minutes} + ${increment}) is scheduled.`,
    'club-match',
  )
  return c.json(await leagueView(c.env, league, me.player_key), 201)
})
app.post('/api/clubs/:slug/matches/:matchId/result', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const match = await c.env.DB.prepare(
    'SELECT * FROM club_matches WHERE id = ? AND (club_id = ? OR opponent_club_id = ?)',
  )
    .bind(c.req.param('matchId'), club.id, club.id)
    .first<ClubMatchRow>()
  if (!match) return c.json({ error: 'Club match not found.' }, 404)
  const mine = await clubMembership(c.env.DB, match.club_id, me.player_key)
  const theirs = await clubMembership(
    c.env.DB,
    match.opponent_club_id,
    me.player_key,
  )
  const canManage = [mine, theirs].some(
    (entry) =>
      !!entry && entry.status === 'active' && entry.role !== 'member',
  )
  if (!canManage)
    return c.json(
      { error: 'Only owners and admins of the two clubs can record a result.' },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const result =
    body.result === 'home' || body.result === 'away' || body.result === 'draw'
      ? body.result
      : null
  if (!result)
    return c.json({ error: 'Choose the home club, the away club or a draw.' }, 400)
  const homeScore = result === 'home' ? 1 : result === 'draw' ? 0.5 : 0
  const awayScore = result === 'away' ? 1 : result === 'draw' ? 0.5 : 0
  const updated = await c.env.DB.prepare(
    "UPDATE club_matches SET status = 'finished', home_score = ?, away_score = ?, finished_at = ? WHERE id = ? AND status != 'finished'",
  )
    .bind(homeScore, awayScore, Date.now(), match.id)
    .run()
  if (!updated.meta.changes)
    return c.json({ error: 'This match already has a result.' }, 409)
  if (match.league_id) {
    const league = await c.env.DB.prepare(
      'SELECT * FROM club_leagues WHERE id = ?',
    )
      .bind(match.league_id)
      .first<ClubLeagueRow>()
    if (league)
      await updateLeagueStandings(
        c.env.DB,
        league.id,
        match.club_id,
        match.opponent_club_id,
        result,
      )
    const home = await clubById(c.env.DB, match.club_id)
    const away = await clubById(c.env.DB, match.opponent_club_id)
    await notifyClubMembers(
      c.env.DB,
      [match.club_id, match.opponent_club_id],
      me,
      `${league?.name ?? 'League'} result: ${home?.name ?? 'Home'} ${homeScore}-${awayScore} ${away?.name ?? 'Away'}. Standings updated.`,
      'club-league',
    )
  }
  const refreshed = await c.env.DB.prepare(
    'SELECT * FROM club_matches WHERE id = ?',
  )
    .bind(match.id)
    .first<ClubMatchRow>()
  return c.json({
    match: {
      id: match.id,
      status: 'finished',
      homeScore: refreshed?.home_score ?? homeScore,
      awayScore: refreshed?.away_score ?? awayScore,
      leagueId: match.league_id,
    },
  })
})
app.get('/api/clubs/:slug/vote', async (c) => {
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  return c.json({
    games: await clubVoteSummaries(
      c.env,
      club.id,
      profileKey(c.get('player')),
    ),
  })
})
app.post('/api/clubs/:slug/vote', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  const mine = await clubMembership(c.env.DB, club.id, me.player_key)
  if (!mine || mine.status !== 'active' || mine.role === 'member')
    return c.json(
      { error: 'Only club owners and admins can start a vote chess game.' },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const opponent = await clubBySlug(
    c.env.DB,
    typeof body.opponentSlug === 'string' ? body.opponentSlug.toLowerCase() : '',
  )
  if (!opponent) return c.json({ error: 'Choose an opponent club.' }, 404)
  if (opponent.id === club.id)
    return c.json({ error: 'A club cannot play itself.' }, 400)
  const windowMinutes = Math.round(Number(body.windowMinutes))
  if (!Number.isFinite(windowMinutes) || windowMinutes < 1 || windowMinutes > 1440)
    return c.json({ error: 'Choose a vote window from 1 to 1440 minutes.' }, 400)
  const hostColor = body.hostColor === 'b' ? 'b' : 'w'
  const now = Date.now()
  const game: ClubVoteGameRow = {
    id: crypto.randomUUID(),
    club_id: club.id,
    opponent_club_id: opponent.id,
    fen: START_FEN,
    moves: '[]',
    turn: 'w',
    move_number: 1,
    status: 'voting',
    host_color: hostColor,
    window_ms: windowMinutes * 60000,
    deadline: now + windowMinutes * 60000,
    result: null,
    winner: null,
    created_by: me.player_key,
    created_at: now,
    updated_at: now,
  }
  await c.env.DB.prepare(
    'INSERT INTO club_vote_games (id, club_id, opponent_club_id, fen, moves, turn, move_number, status, host_color, window_ms, deadline, result, winner, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)',
  )
    .bind(
      game.id,
      game.club_id,
      game.opponent_club_id,
      game.fen,
      game.moves,
      game.turn,
      game.move_number,
      game.status,
      game.host_color,
      game.window_ms,
      game.deadline,
      game.created_by,
      game.created_at,
      game.updated_at,
    )
    .run()
  await notifyClubMembers(
    c.env.DB,
    [club.id, opponent.id],
    me,
    `${club.name} started a vote chess game against ${opponent.name}. Vote on each move before the deadline.`,
    'club-vote',
  )
  return c.json(
    await voteGameView(c.env, game, me.player_key, true),
    201,
  )
})
app.get('/api/clubs/:slug/vote/:id', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  let game = await voteGameForClub(c.env.DB, club.id, c.req.param('id'))
  if (!game) return c.json({ error: 'Vote chess game not found.' }, 404)
  game = await settleVoteGame(c.env, game, me)
  return c.json(await voteGameView(c.env, game, me.player_key, true))
})
app.post('/api/clubs/:slug/vote/:id/vote', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  let game = await voteGameForClub(c.env.DB, club.id, c.req.param('id'))
  if (!game) return c.json({ error: 'Vote chess game not found.' }, 404)
  game = await settleVoteGame(c.env, game, me)
  if (game.status !== 'voting')
    return c.json({ error: 'This vote chess game is over.' }, 409)
  if (game.deadline <= Date.now())
    return c.json({ error: 'The vote for this move is closed.' }, 409)
  const side = voteTurnSide(game)
  const membership = await clubMembership(
    c.env.DB,
    side === 'home' ? game.club_id : game.opponent_club_id,
    me.player_key,
  )
  if (!membership || membership.status !== 'active')
    return c.json(
      { error: 'Only members of the club on the move can vote.' },
      403,
    )
  const body = await c.req.json<Record<string, unknown>>()
  const uci = typeof body.move === 'string' ? body.move.trim().toLowerCase() : ''
  const chess = new Chess(game.fen)
  const legal = chess
    .moves({ verbose: true })
    .find((entry) => `${entry.from}${entry.to}${entry.promotion ?? ''}` === uci)
  if (!legal) return c.json({ error: 'That move is not legal here.' }, 400)
  const now = Date.now()
  await c.env.DB.prepare(
    'INSERT INTO club_vote_ballots (game_id, move_number, player_key, vote, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(game_id, move_number, player_key) DO UPDATE SET vote = excluded.vote, updated_at = excluded.updated_at',
  )
    .bind(game.id, game.move_number, me.player_key, uci, now, now)
    .run()
  return c.json(await voteGameView(c.env, game, me.player_key, true))
})
app.post('/api/clubs/:slug/vote/:id/close', async (c) => {
  const me = await clubActor(c)
  if (!me) return c.json({ error: 'Claim a profile first.' }, 400)
  const club = await clubBySlug(c.env.DB, c.req.param('slug').toLowerCase())
  if (!club) return c.json({ error: 'Club not found.' }, 404)
  let game = await voteGameForClub(c.env.DB, club.id, c.req.param('id'))
  if (!game) return c.json({ error: 'Vote chess game not found.' }, 404)
  game = await settleVoteGame(c.env, game, me)
  if (game.status !== 'voting')
    return c.json({ error: 'This vote chess game is over.' }, 409)
  const first = await clubMembership(c.env.DB, game.club_id, me.player_key)
  const second = await clubMembership(
    c.env.DB,
    game.opponent_club_id,
    me.player_key,
  )
  const canClose = [first, second].some(
    (entry) =>
      !!entry && entry.status === 'active' && entry.role !== 'member',
  )
  if (!canClose)
    return c.json(
      { error: 'Only owners and admins of the two clubs can close a vote.' },
      403,
    )
  const tally = await c.env.DB.prepare(
    'SELECT vote, COUNT(*) AS count, MIN(updated_at) AS first_vote FROM club_vote_ballots WHERE game_id = ? AND move_number = ? GROUP BY vote ORDER BY count DESC, first_vote ASC, vote ASC LIMIT 1',
  )
    .bind(game.id, game.move_number)
    .first<{ vote: string; count: number; first_vote: number }>()
  if (!tally)
    return c.json({ error: 'No votes have been cast for this move yet.' }, 409)
  const applied = await applyVoteMove(c.env, game, tally.vote, me)
  const current = applied ?? (await voteGameRowById(c.env.DB, game.id))
  if (!current) return c.json({ error: 'Vote chess game not found.' }, 404)
  return c.json({
    ...(await voteGameView(c.env, current, me.player_key, true)),
    applied: applied ? tally.vote : null,
  })
})
app.get('/api/leaderboard', async (c) => {
  publicCache(c, 30)
  const pool = c.req.query('pool') as Pool | undefined
  if (!pool || !POOLS.includes(pool))
    return c.json({ error: 'Choose a rating pool.' }, 400)
  const rows = await c.env.DB.prepare(
    'SELECT p.name, r.rating, r.games, r.deviation FROM ratings r JOIN profiles p ON p.sub = r.sub WHERE r.pool = ? AND r.games > 0 AND r.deviation <= 110 ORDER BY r.rating DESC, r.games DESC LIMIT 20',
  )
    .bind(pool)
    .all<{ name: string; rating: number; games: number; deviation: number }>()
  return c.json({
    pool,
    rows: rows.results.map((row, index) => ({ rank: index + 1, ...row })),
  })
})
app.post('/api/realtime/ticket', async (c) => {
  if (!c.env.REALTIME) return c.json({ error: 'Realtime unavailable.' }, 503)
  const { room } = await c.req.json<{ room: string }>()
  if (typeof room !== 'string' || !room.startsWith('game:'))
    return c.json({ error: 'Invalid room.' }, 400)
  const game = await load(c.env.DB, room.slice(5))
  if (!game || !actorFor(game, c.get('player')))
    return c.json({ error: 'Join the game first.' }, 403)
  return c.json(
    await createRealtimeTicket(c.env, {
      room: `game:${game.id}`,
      userId: c.get('player').id,
      origin: c.env.APP_ORIGIN,
      publish: false,
      presence: true,
    }),
  )
})
registerMembershipRoutes(app)
registerAccountRoutes(app)
registerModerationRoutes(app)
registerI18nRoutes(app)
registerFairplayRoutes(app)
registerRatingRoutes(app)
app.onError((error, c) => {
  if (error instanceof GameError) return c.json({ error: error.message }, 409)
  if (error instanceof SyntaxError)
    return c.json({ error: 'Invalid request.' }, 400)
  console.error('Chess request failed', error.name)
  return c.json({ error: 'Could not complete that request. Try again.' }, 500)
})
app.notFound((c) =>
  c.req.path.startsWith('/auth/')
    ? c.json(
        {
          error: 'Native accounts are used here. Use the Sign in form.',
        },
        503,
      )
    : c.req.path.startsWith('/api/')
      ? c.json({ error: 'Not found.' }, 404)
      : c.env.ASSETS.fetch(c.req.raw),
)
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    // In-app live socket: upgrade requests go straight to the hub class.
    // The ticket was minted by the ticket route after a membership check.
    if (
      new URL(request.url).pathname === '/.well-known/rook/realtime' &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      if (!env.REALTIME)
        return Response.json(
          { error: 'Realtime unavailable.' },
          { status: 503 },
        )
      return env.REALTIME.get(env.REALTIME.idFromName('hub')).fetch(request)
    }
    const handler = (req: Request) => Promise.resolve(app.fetch(req, env, ctx))
    return authFor(env)?.wrap(handler)(request) ?? handler(request)
  },
}
