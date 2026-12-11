# Rook

A standalone chess template on Freebuff Sites. Original SVG pieces, a responsive
board, drag or click moves, preset or custom time controls, public games, private
invite links and codes, rated quick match with Glicko ratings, leaderboards, an
a server engine game review with accuracy and move classifications, move replay,
game exports, a graded tactics trainer with 31 server-checked positions across themes
and difficulty bands, its own Elo rating, streaks and a daily puzzle,
Puzzle Rush with saved best scores, daily/correspondence games, eight variants
(Chess960, King of the Hill, Three-check, Antichess, Atomic, Horde, Crazyhouse
and Racing Kings) alongside standard chess, guided lessons, an opening book in
the analysis board,
arena, Swiss and knockout tournaments, direct player challenges, player profiles with
stats and follows, mutual friends with requests, a notification inbox, clubs
and teams with member roles, a club feed and club matches, club leagues with
seasons and automatic standings, vote chess where members vote on each move,
direct messages with blocking and reporting, community forums with topics and
author-owned replies, a Watch hub with a live public-game list and a replayable
finished-game archive, account settings for board theme, piece set, sound, move
confirmation and board coordinates, a nine-bot ladder from 500 to 2400 Elo
that plays on the server, a Stockfish 19 practice board with an Elo slider, a personal opening
repertoire with server-graded drills, an opening explorer over 29 master
games, watch chat on public games, PGN import on the analysis board, seven
interface languages including Arabic and Hebrew (right-to-left), and
optional Sign in with Freebuff. No account is required to play another person
or try puzzles; a claimed profile keeps puzzle progress and an account is
required for rated games.

## How to run and deploy

Run locally (app + local D1, at http://127.0.0.1:5184):

```sh
bun install
# Terminal 1: local managed realtime helper
bun run dev:realtime
# Terminal 2: app + local D1
bun run dev
```

Other commands: `bun run typecheck`, `bun test tests`, `bun run build`.

Environment values (set them as secrets or dashboard variables, never in a
file): `DB` and `REALTIME` are bindings from `wrangler.jsonc`. `APP_ORIGIN` is
the app origin used for cookies. Optional: `FREEBUFF_CLIENT_ID` and
`FREEBUFF_ISSUER` enable sign-in with Freebuff (without them sign-in answers
503 and guests can still play casual games). `MODERATOR_USERNAMES` lists usernames
that start as moderators; otherwise the first claimed account becomes one.

Deploy checklist (in order):

1. **Database.** Create the D1 database and put its id in `wrangler.jsonc`
   (the committed id is a placeholder). Confirm the `REALTIME` Durable Object
   and `ASSETS` bindings are present. There is no migration folder to run:
   the worker creates its tables on first request (`CREATE TABLE IF NOT
   EXISTS` in `src/worker/index.ts`), so a fresh database is complete as soon
   as the app has served one request. Older databases are widened in place by
   the same startup code.
2. **Secrets.** Set the values listed above in the dashboard, including
   `APP_ORIGIN` for the production origin (scheme + host, no trailing path).
   `FREEBUFF_CLIENT_ID` / `FREEBUFF_ISSUER` enable sign-in; without them
   guests can still play casual games and sign-in answers 503.
3. **Service worker.** Bump the cache version before deploying any build that
   changes the shell: increment `PWA_VERSION` in `src/shared/pwa.ts` and
   `VERSION` in `public/sw.js` by the same number (a test checks the two
   files agree). Old caches are deleted on activate, so returning visitors
   pick up the new shell.
4. **CI.** Run `bun run typecheck`, `bun test tests` and `bun run build`
   locally, or push and let `.github/workflows/ci.yml` run all three.
5. **Deploy.** Deploy the worker (`wrangler deploy` or the Sites deploy),
   then check an `/api/*` route returns JSON and not 503.
6. **Smoke.** Open the deployed origin as a guest, claim a profile, and play
   one casual bot game to the end before announcing the URL.

### Local backup and restore

`bun run backup` exports every table of the **local** wrangler D1 database to
timestamped JSON and SQL files under `backups/` (gitignored). It never touches
a remote database. Restore into a fresh local database with:

```sh
bunx wrangler d1 execute chess --local --file backups/<file>.sql
```

Start the app once first so the schema exists, then run the backup. For a
production export, use the Cloudflare dashboard's D1 export or
`wrangler d1 export chess --remote` and keep the file outside the repo.

## Run (local detail)

```sh
bun install
# Terminal 1: local managed realtime helper
bun run dev:realtime
# Terminal 2: app + local D1, at http://127.0.0.1:5184
bun run dev
```

Use two different browser profiles to play both sides. Two tabs in one profile
are the same guest. Bots need no second player: the ladder runs on the server,
so its games use the same board, clocks, archive and result handling as a game
between two people. The separate offline practice board uses Stockfish 19 in a
browser Worker.

```sh
bun run typecheck
bunx bun@1.3.14 test tests
bun scripts/smoke.ts http://127.0.0.1:5184
bun run build
```

The smoke test creates a disposable game and plays it to checkmate. It verifies
simultaneous seat claims, legal moves, stale revisions, same-origin protection,
nonmember rejection, a real WebSocket update, reload persistence and history.
Run it only against a local database or a dedicated preview.

## Deploy to Preview

Follow the repository's Freebuff Sites workflow: create the site, attach its
Preview D1 database as `DB`, enable Sign in with Freebuff for Preview, then
deploy `deploy.json`. Its `realtime: true` provisions the managed realtime helper.
The platform injects `APP_ORIGIN`, `FREEBUFF_CLIENT_ID` and `FREEBUFF_ISSUER`.
Local `wrangler.jsonc` values and database ids are never deployed as platform
configuration. No API key, session secret or external chess service is needed.

The hosted demo is at
https://site-9026a518791f45bbb3fe07b01ec05260.freebuff.page.
It has its own isolated database and realtime helper. Projects created from
this template provision their own resources; they do not share the demo's games
or accounts. Publishing the starter catalog does not promote the demo's data.

The generated `freebuff-realtime/worker.js` is **local development only**. Sites
deploys its own managed helper. Never upload the local helper as an app Worker.
Stop both local processes when finished.

## Where things live

- `src/styles.css`: colors, typography, responsive layout and board animation.
- `src/app/Piece.tsx`: the original, consistently shaded Staunton vector set.
- `src/app/Board.tsx`: stable piece identities, castling/capture animations,
  pointer handling, legal destinations, keyboard buttons, promotion, and a
  chessops path for Chess960, Antichess, Atomic, Horde, Crazyhouse and Racing
  Kings that includes Crazyhouse pocket drops.
- `src/shared/game.ts`: standard chess.js validation, game history, start FENs,
variant dispatch, outcomes and clocks.
- `src/shared/variants.ts`: chessops rules for Chess960, Antichess, Atomic,
Horde, Crazyhouse and Racing Kings: start positions, legal destinations, pocket
counts and drop destinations, outcomes, PGN replay and atomic explosion
squares.
- `src/shared/rating.ts`: Glicko updates and Bullet/Blitz/Rapid categories.
- `src/shared/plans.ts` and `src/shared/membership.ts`: the Free/Gold/Diamond
  table and one entitlements function, plus the IST day used by the daily
  counters. `src/worker/membership-routes.ts` stores the membership, its audit
  trail, orders and counters and runs the five `/api/membership` routes;
  `src/worker/checkout.ts` is the only place a payment provider would plug in.
  `src/app/UpgradePanel.tsx` is the plan page, checkout, receipt list and the
  badge shown by names.
- `src/app/LeaderboardPanel.tsx`: per-pool rating table.
- `src/shared/engine.ts`: the site chess engine. 0x88 board, iterative-deepening
  alpha-beta with a quiescence search, material and piece-square tables,
  mobility and king safety. It runs in the worker for game review and for the
  analysis board, and perft tests check its move generation.
- `src/shared/review.ts`: classification bands, the accuracy formula and the
  stored review report. The browser only formats what this module produced.
- `src/shared/book.ts`: the opening table keyed by the FEN prefix, so book moves
  are marked and never graded.
- `src/app/AnalysisBoard.tsx`: free-play analysis board with FEN/PGN import,
  undo, flip and a live server evaluation.
- `src/app/ReviewPanel.tsx`: the review modal with accuracy, per-side counts,
  evaluation graph, move list, key moments and board stepping.
- `src/shared/puzzles.ts` plus `src/shared/puzzles/` (mates/tactics/endgames): the 542-position tactics library with themes, difficulty
  bands, per-move checking, Elo update and daily-puzzle rotation.
- `src/app/PuzzlesPanel.tsx`: the puzzle board, theme and difficulty filters,
  retry, hint and solution flow, streak and rating panel, and the daily card.
- `src/app/RushPanel.tsx`: timed and survival Puzzle Rush. The run, its queue,
  clock and score live on the server; the panel only sends moves and reads the
  state back, and shows a per-mode leaderboard of saved scores.
- `src/app/LessonsPanel.tsx`: the lesson library and interactive lesson board.
  Every drill move is sent to the server and the panel reads its state back, so
  it imports no chess rules and no drill answers.
- `src/shared/lessons.ts`: six guided lessons built on tested positions. The
  steps and their ids stay on the server; only a position view reaches the page.
- `src/shared/openings.ts`: the opening book used by the analysis board and the
  review, with named lines, ideas and legal continuations.
- `src/shared/tournaments.ts`: arena/Swiss/knockout scoring, standings, Swiss
  pairings, knockout seeding and advancement, byes and tournament status.
- `src/app/TournamentsPanel.tsx`: the tournament lobby, creation form, join,
  leave and start actions, the pairing button, live standings and the knockout
  bracket.
- `src/app/ChallengesPanel.tsx`: the direct-challenge form, incoming and sent
offers, accept/decline/cancel actions, and profile autocomplete.
- `src/app/FriendsPanel.tsx`: mutual friend requests with accept, decline,
cancel and remove, plus a challenge hand-off that prefills the opponent.
- `src/app/NotificationBell.tsx`: the header inbox polling messages, friend
requests, challenge offers, club events and new followers, with per-item and
mark-all read.
- `src/app/MessagesPanel.tsx`: private conversations, the unread list, the
thread view and composer, the blocked-player list, and the profile hand-off that
opens a thread.
- `src/app/ForumsPanel.tsx`: the forum index with search and a category filter,
the topic view with its reply history, the create, reply, edit and delete
forms, and the profile hand-off.
- `src/app/WatchPanel.tsx`: the Watch hub: the live public-game list with both
  players, clocks, time control and running time on a 5-second poll, the
  finished-game archive with a player filter, and the read-only viewer with the
  board, clocks, move list and first/previous/next/last navigation.
- `src/app/SettingsPanel.tsx`: the account settings page: four board themes,
  three piece finishes, move-sound, move-confirmation and coordinate switches,
  the guest state, loading, saved confirmation and error states. `SettingsPanel`
  never writes local-only values: every save goes to `POST /api/settings`.
- `src/shared/settings.ts`: the option lists, defaults, stored-row normalisation
  and save validation shared by the worker and the panel.
- `src/app/ClubsPanel.tsx`: club browse/search and creation, the club page with
members and roles, the activity feed, join-request moderation, club matches and
the league and vote chess entry points.
- `src/app/LeagueView.tsx`: one league season with the standings table, league
matches, result reporting and the host admin forms.
- `src/app/VoteChessView.tsx`: the vote chess board, candidate moves with vote
counts, the vote clock and the admin close action.
- `src/worker/index.ts` also owns the `challenges`, `friendships`,
  `notifications`, `direct_messages`, `player_blocks`, `player_reports`,
  `forum_topics`, `forum_replies`, `player_settings`, `clubs`, `club_members`, `club_posts`, `club_matches`, `club_leagues`,
  `club_league_clubs`, `club_league_standings`, `club_vote_games` and
  `club_vote_ballots` tables and the `/api/challenges`, `/api/friends`,
  `/api/notifications`, `/api/messages`, `/api/blocks`, `/api/reports`,
  `/api/forums`, `/api/watch`, `/api/settings` and `/api/clubs` routes. Watch reads the existing
  `games` table, so a game leaves the live list and enters the archive as soon
  as its status becomes `finished`; no extra table is needed.
- `src/shared/profile.ts`: username validation, stat aggregation by colour, pool
  and opening, and derived achievements.
- `src/app/ProfilePanel.tsx`: the player card, claim/edit form, stat tables,
  achievements, player search, follow button and activity feed.
- `src/worker/index.ts`: guest sessions, Freebuff auth, D1, lobby, queue, ratings,
  chat, rematch/takeback, puzzles, Puzzle Rush, daily and variant games.
- `src/shared/bot.ts`: the bot ladder and its playing policy. Nine bots carry a
  `uciElo` target from 500 to 2400, an avatar colour, a rating range, a style
  line and an opening repertoire; `tuneLevel()` turns the Elo into depth, a
  per-move time budget, a node cap and a mistake chance that is zero from 1400
  up; `openingChoice()` picks a book line; `chooseBotMove()` is the fallback
  chooser that plays a softmax pick over the root scores with a bounded human
  mistake for the low levels.
- `src/worker/stockfish.ts`: one module for the engine. Stockfish 19 (lite,
  single-threaded WASM) runs **inside the worker isolate**: `scripts/build-stockfish-glue.mjs`
  turns the npm build into `src/worker/stockfish-glue.js` and copies
  `stockfish-lite.wasm` for a static `CompiledWasm` import, and the module
  drives it over UCI (`uci`, `UCI_LimitStrength`, `UCI_Elo`, `position fen`,
  `go movetime ... depth ...`). A `STOCKFISH_PATH` binary is tried second and
  `src/shared/engine.ts` only if neither can start. `engineStatus()` reports
  which one really ran plus the last turn's UCI Elo, depth cap, budget and time,
  and `GET /api/bots` and `GET /api/bots/:id` pass that to the page.
- `src/app/BotsPanel.tsx`: the ladder list from `GET /api/bots` with avatars
  and rating ranges, the bot profile card from `GET /api/bots/:id` (level,
  games against you, your score, engine line), the side and clock picker, the
  **Challenge** button, and the link to the offline Stockfish practice board.
- `src/app/computer.ts`: Stockfish 19 (lite single-threaded WASM) in a Web
  Worker, limited to a chosen `UCI_Elo` from 1320 to 3190.

`scripts/copy-engine.mjs` copies the engine and its `.wasm` from
`node_modules/stockfish/bin` into the git-ignored `public/engine` before `dev`
and `build`, keeping the worker and its WASM beside each other. The
single-threaded build needs no cross-origin isolation headers.

## State and identity

The server validates every online move. A compare-and-set on the game's revision
commits the entire state, clock and outcome atomically. Concurrent joins or moves
cannot overwrite each other. Published events contain only a revision; clients
fetch authoritative state, ignore older revisions and resync after reconnect.
A four-second snapshot fallback repairs a missed publication and resolves clocks
even if realtime is unavailable, and keeps a finished board watching for a
rematch offer. Takebacks rewind to the requesting player's turn only after the
opponent accepts; chat is stored per game in D1, readable by spectators but
writable only by the two seated players, rate-limited to one message per second
and capped at 300 characters. Puzzles are graded on the server. The bank stores each
position, its themes, rating and solution line; `/api/puzzles/:id/move` answers
only whether a move is right plus the forced reply, so the solution never
reaches the page payload. Progress (rating, streak, best streak, attempted and
solved) is stored per profile, only the first attempt at a position is rated so
retries and revealed solutions cannot farm points, and a guest can solve but
nothing is written. A solved position leaves the pool, and the panel filters by
theme and difficulty band. The daily puzzle is chosen by UTC date and remembers
whether it has been solved today. Daily games reset the mover’s
clock to the chosen days-per-move allowance and keep their own rating pool;
they never tick while it is not your turn. Standard chess and the King of the
Hill and Three-check variants use chess.js; Chess960, Antichess, Atomic, Horde,
Crazyhouse and Racing Kings use chessops in the shared rules layer and are
validated by the same server. Chess960 creates a random legal back rank with 960
castling rights. Antichess forces captures, has no check or checkmate and ends
when a king is captured. In Atomic every capture explodes the moving and
captured pieces plus adjacent non-pawns, and a blown-up king loses. Horde gives
White 36 pawns and no king: Black wins by capturing the horde, White wins by
checkmating Black. King of the Hill ends when a king reaches d4, e4, d5 or e5,
and Three-check ends when one side gives three checks. In Crazyhouse every
captured piece goes into the capturing side's pocket; that side may drop it on
a legal empty square when it is their turn, pawns may not be dropped on the
first or eighth rank, pocket counts are part of the FEN, and a drop may give
check or checkmate. Racing Kings forbids giving check, leaving your king in
check and moving a king next to the enemy king; the first king to reach the
eighth rank wins with the reason `King reached the 8th rank`. Variant games
store their `startFen` and `variant`, appear in history and in the profile's
by-variant table, and are always casual: they never change Bullet, Blitz, Rapid
or Daily ratings, the rated toggle is disabled, and the server rejects rated
variant games and tournaments. Daily games cannot be combined with a variant.
Bot games move on the server: the page asks `POST /api/games/:id/bot` and the
worker plays through the same `moveGame()` path as a person, so the next bot
move is never in the page before it happens. Each bot answers from Stockfish
inside its own level budget and pays for the think time on its own clock; a
game opened while the bot is on move asks for that move once on load. Bot games, quick match and
the server game review remain standard-only;
Bughouse, 4-player and the other Chess.com exclusives are not implemented.
Puzzle Rush
is a server-owned run: `POST /api/puzzle-rush/run` starts it, the server draws
the queue, keeps the clock and checks each move against the stored line, and a
reload reads the run back from `/api/puzzle-rush/run/:id` rather than trusting
the URL. Only a claimed profile writes a best score per mode; a guest run is
graded and then dropped. Tournaments are
stored as rows plus ordinary games and start only when their host starts them:
arena events pair the closest scores inside the live window, Swiss events pair
every entrant once per round with score groups and byes, and knockout events
run a bracket seeded by join order where the winner of each match advances.
Standings (1 point for a win, ½ for a draw, 1 for a bye) are recomputed from
finished games on every read, and a knockout champion is the winner of the
last decided match. Tournament games carry their tournament and round identity
and settle and rate exactly like any other game in the pool. A player with an
open tournament game cannot enter the casual queue, so a non-tournament game
never stands in for a pairing. Direct challenges are private casual offers between two claimed
profiles: the sender chooses a 3+2, 5+0, 10+0 or 15+10 control and a side, the
target has 24 hours to accept or decline, and only the target can accept while
only the sender can cancel. Acceptance creates a normal playing game with both
seats filled and starts its clock; the challenge, its expiry and its direction
are stored in D1 so the inbox survives reloads. Friendships are one row per
pair, so a request in either direction resolves to the same mutual
relationship; only the recipient can accept or decline, only the sender can
cancel, and either friend can remove the other. Notification rows are written
for friend requests, acceptances, challenges, accepted challenges and new
followers, capped at 60 per player and read one at a time or all at once. Clubs are a
row plus per-player memberships: `open` clubs join immediately, `approval`
clubs create a pending row that an owner or admin accepts or rejects, and
members can cancel a request or leave (an owner must transfer ownership
first). Roles are owner, admin and member; admins approve requests and remove
members but cannot remove the owner or another admin, and only the owner
promotes, demotes, transfers ownership or creates matches. Club posts store
the author snapshot and are readable by anyone. Club matches link two clubs
with a preset control, appear on both club pages and notify every active
member of both clubs except the creator, deduplicated when a player belongs
to both. Club leagues belong to a host club and have one row per participant:
the host admins create the season, add other clubs (their active members get a
`club-league` notification) and schedule league matches between participants.
Only an owner or admin of one of the two clubs may report a match result, and a
result is accepted once: the match row becomes `finished` and both clubs'
standings rows gain the played, won, drawn, lost and points totals in the same
request (win 1, draw 0.5). The standings read in points, then wins, then club
name order. Vote chess is a game between two clubs where the side on the move
votes: only active members of that club can ballot, one ballot per member per
move, and a member can change the ballot until the deadline. Each ballot stores
the UCI move, restricted to a legal move in the current position; a move_number
guard on the game row means the winning move (most votes, earliest first vote as
the tie-break) can be applied only once, by a deadline read or an admin close.
Ballots for a move are deleted when it is applied, and the next side gets a
fresh window. Vote starts, applied moves and league changes all use the
`clubs` notification panel. Direct messages are one row per message with a
stable two-player conversation key; only the sender and recipient own that key,
so a third player's read returns an empty thread instead of someone else's
history. The conversation list groups by the other player, keeps the latest
message and counts unread rows. Opening a thread keeps the unread count until
the read action clears every unread row for that pair. Sending needs a claimed
profile, and rejects yourself, empty text and text over 1000 characters. Each
message writes a `message` notification with the `messages` panel. A block is
one row in either direction: while it exists, direct messages, friend requests,
challenges and follows fail with `403` and an explicit reason, and the Messages
panel lists blocked players with an unblock action. Reports store a reason
(harassment, cheating, spam or other), an optional note and an open status; the
reporter reads only their own reports. Blocks do not delete existing follows,
friendships, pending challenges or message history, and there is no admin
console for reports. Forums are two tables: `forum_topics` stores the category,
title, body, author snapshot, reply count and last activity, and
`forum_replies` stores each reply with its author snapshot. Any claimed profile
may create a topic (category one of general, openings, analysis, clubs,
tournaments or help, defaulting to general) or reply to someone else's topic;
titles need 3-120 characters, topic bodies up to 4000 and replies up to 2000.
A reply bumps the topic's reply count and last activity; deleting one
decrements the count and recomputes last activity from the latest remaining
reply or the topic itself, and the index orders by last activity. Only the
author can edit or delete their own topic or reply (`403` otherwise), and
deleting a topic removes its replies. A block in either direction refuses a
reply with `You cannot reply to this topic because one of you blocked the
other.` and the topic view reports `canReply: false`. A reply writes a
`forum-reply` notification to the topic author (not yourself) and a new topic
writes a `forum-topic` notification to up to 20 followers who are not blocked;
both use the `forums` panel. Profiles are keyed by the same
identity as play (account subject,
otherwise the guest cookie): a claimed username is unique, carries a display
name, country, bio and generated avatar, and its stats are recomputed from
finished games on every read. Follows are one row per direction; the activity
feed shows the latest results of followed players. Rating history is recorded
for rated account games and charted per pool. Rematches create a fresh game with the colours
swapped and are linked from the finished game for both players. Clocks use server time; an expired clock is
settled when the game is next read or changed. Guests cannot publish game events.

D1 stores this site's games and a SHA-256 hash of each random guest credential.
The credential lives only in an HttpOnly, SameSite cookie (Secure on hosted
origins). Invites identify a game, never authorize a player's moves. Rated games use Glicko in
separate Bullet, Blitz, Rapid and Daily pools. Games and stats are casual, with
no anti-cheat claim.

Signing in before creating or joining a game associates that seat with the
server-verified Freebuff `sub`. That account can resume on another device and
its wins, losses and draws persist. Guest history remains in that browser;
signing in does not retroactively claim guest results. Signing out does not
permit the guest cookie to control the account's seats.

The lobby shows up to 20 public waiting games created in the last 30 minutes.
Game history shows the latest 50; signed-in stats aggregate completed account
games. Game creation has a per-session cooldown and active-game cap. The managed
realtime limits still apply; this is a small casual chess room, not a tournament
service. No platform Postgres schema, auth provider or dispatcher is changed.

## Variant verification

Six variants were driven to their own terminal conditions with two guest
identities: one side moved on the board in the preview, the opponent moved
through the app's own game endpoints.

| Variant | Moves | On screen | Server reason |
| --- | --- | --- | --- |
| King of the Hill | `1.d4 e5 2.Kd2 Ke7 3.Kd3 Ke6 4.dxe5 Ke7 5.Kd4` | White wins — King of the Hill | `King of the Hill` (king on d4) |
| Three-check | `1.e4 e5 2.Qh5 d6 3.Qxe5+ Qe7 4.Qxe7+ Bxe7 5.Bb5+` | White wins — Three checks | `Three checks` (3–0) |
| Chess960 | `1.e4 f6 2.d4 g5 3.Qh5#` from `nrbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/NRBQKBNR w KQkq - 0 1` | White wins — Checkmate | `Checkmate` |
| Horde | 76 plies, ending `37.g4 Qh4 38.g5 Qxg5#` | Black wins — Horde captured | `Horde captured` (0 horde pawns) |
| Crazyhouse | `1.f3 e5 2.g4 Qg5 3.a3 Qxg4 4.h3 @a6 5.b3 Qh4#` (game `e470c81d-19d7-4a77-92a9-37f43f2f62b5`) | Black wins — Checkmate; Black pocket showed pawn ×1 before the drop, then `@a6` and 0 | `Checkmate` (`0-1`) |
| Racing Kings | `1.Nd3 Kb3 2.Kh3 Ka2 3.Kh4 Kb3 4.Kh5 Ka2 5.Kh6 Kb3 6.Kh7 Ka2 7.Kh8#` (game `e565ddef-8743-4f56-9109-3bcfdd3e43b9`) | White wins — King reached the 8th rank; king state climbed h2→h8 | `King reached the 8th rank` (`1-0`) |

The running Three-check counter showed White 1, then 2, then 3, matching the
server's `checks` record at every step. The Chess960 game showed its variant chip,
random back rank and `KQkq` castling rights. Horde showed 36 pawns at the start
and 0 at the finish. Crazyhouse showed the pocketed black pawn during play, the
`@a6` drop in the move list, and the final `Qh4#` checkmate. Racing Kings showed
the white king's progress from h2 to h8 and the server's `King reached the 8th
rank` reason. All six games appeared in history, recent games and the profile's
by-variant table (`Crazyhouse 1, 0-0-1`; `Racing Kings 1, 1-0-0`), replayed
correctly after a reload (including pocket counts and the king-rank strip), and
produced no console page errors after the realtime ticket fallback was made
preview-safe.

**Moderation rules.** Any player can report another player. A moderator reads
the report, the account's history and any fair-play flags, then warns, mutes for
1–168 hours, restricts rated play for 1–30 days, or closes the report with no
action. A mute blocks forum topics, replies, club posts and direct messages. A
restriction blocks starting a rated game on both rated start routes. Every
action writes an audit row with who, what, when and why, a muted or restricted
player sees a banner with the reason and the end time, and that player can send
one appeal per action for a moderator to accept or reject.

**Membership rules.** A player is on Free, Gold or Diamond. `src/shared/plans.ts`
holds the price, colour, badge, limits and the list of what each plan gives,
and `src/shared/membership.ts` turns the tier into one entitlements object. The
worker enforces the rules: a Free account may analyse two games a day, start
three Puzzle Rush runs, open eight lesson pages, review at depth 3 at most, and
use only the free boards and pieces. Gold and Diamond lift those limits and add
a badge next to the name in messages, forums and the profile. Gold costs US$5 a
month and Diamond US$10. This build has no payment provider: a test checkout
completes the order and both the page and the receipt say "Test payment — no
money is charged."

## Chess.com parity checklist

This checklist was rebuilt from the routes and components in this repository,
not from prior notes. “Real” means the surface is wired to the server and
usable; “partial” means some of it exists but a named part does not; “absent”
means there is no route, table or panel for it.

| Surface | Evidence inspected | Status |
| --- | --- | --- |
| Live chess, clocks, replay and exports | `src/app/App.tsx`, `src/shared/game.ts`, `/api/games/:id/:action` | Real |
| Resigning, draw offers, aborts and rematches | `/api/games/:id/resign`, `/draw`, `/decline`, `/abort`, `/rematch`, `/rematch-decline`; `src/app/App.tsx` confirm modals, draw and rematch notices, result card | Real |
| Variants (Chess960, KotH, Three-check, Antichess, Atomic, Horde, Crazyhouse, Racing Kings) | `src/shared/variants.ts`, `tests/variants.test.ts` | Real |
| Daily/correspondence games | `DAILY_CONTROLS`, `days` in `game.ts` | Real |
| Puzzles, daily puzzle, Puzzle Rush, lessons | `PuzzlesPanel.tsx`, `RushPanel.tsx`, `LessonsPanel.tsx`, `/api/puzzles`, `/api/puzzles/:id/move`, `/api/puzzles/:id/hint`, `/api/puzzles/:id/solution`, `/api/puzzles/result`, `/api/puzzle-rush/run`, `/api/puzzle-rush/run/:id/move`, `/api/puzzle-rush/run/:id/end`, `/api/lessons`, `/api/lessons/:id/start`, `/api/lessons/:id/move`, `/api/lessons/:id/step`, `/api/lessons/:id/hint`, `/api/lessons/:id/solution` | Real; 31 graded positions, server-checked moves, theme and difficulty filters, per-profile progress, Puzzle Rush runs held, timed and scored on the server, and lesson drills graded on the server with saved progress |
| Analysis, opening book and game review | `AnalysisBoard.tsx`, `ReviewPanel.tsx`, `src/shared/engine.ts`, `src/shared/review.ts`, `src/shared/book.ts`, `POST /api/analysis/position`, `POST /api/games/:id/analyze`, `GET /api/games/:id/analysis` | Real; the engine runs in the worker, a stored report holds every eval, the best move, centipawn loss and classification, and a reload reads the same report |
| Arena, Swiss and knockout tournaments | `TournamentsPanel.tsx`, `src/shared/tournaments.ts`, `/api/tournaments`, `/:id/join`, `/:id/leave`, `/:id/start`, `/:id/pair` | Real; host-started, bracket champion |
| Profiles, stats, ratings, follows and leaderboard | `ProfilePanel.tsx`, `/api/profile`, `/api/profiles`, `/api/profiles/:username/follow`, `/api/leaderboard` | Real; follows are one-way, friends are mutual |
| Direct player challenges | `src/app/ChallengesPanel.tsx`, `/api/challenges`, `/api/challenges/:id/accept`, `/decline`, `/cancel` | Real |
| Friends list and friend requests | `src/app/FriendsPanel.tsx`, `/api/friends`, `/api/friends/request`, `/:username/accept`, `/decline`, `/cancel`, `/remove` | Real |
| Notifications | `src/app/NotificationBell.tsx`, `notifications` table, `/api/notifications`, `/api/notifications/read` | Real |
| Direct messages | `src/app/MessagesPanel.tsx`, `direct_messages` table, `/api/messages`, `/:username`, `/:username/read`, `message` notifications | **Shipped this pass** |
| Blocking and reporting | `player_blocks` and `player_reports` tables, `/api/blocks`, `/:username`, `/:username/remove`, `/api/reports`; guards in messages, friends, challenges and follow | **Shipped this pass**; the report list is read-only with no admin console |
| Clubs and teams | `src/app/ClubsPanel.tsx`, `clubs` and `club_members` tables, `/api/clubs`, `/:slug/join`, `/request/cancel`, `/leave`, `/members/:username/remove`, `/:username/role`, `/transfer`, `/requests/:username/approve`, `/reject`, `/posts` | Real |
| Club matches | `club_matches` table, `POST /api/clubs/:slug/matches`, `/:matchId/result`, both club pages, `club-match` notifications | Real; friendly and league matches, result reporting |
| Club leagues | `src/app/LeagueView.tsx`, `club_leagues`, `club_league_clubs` and `club_league_standings` tables, `/api/clubs/:slug/leagues`, `/:leagueSlug`, `/:leagueSlug/clubs`, `/:leagueSlug/matches` | **Shipped this pass** |
| Vote chess | `src/app/VoteChessView.tsx`, `club_vote_games` and `club_vote_ballots` tables, `/api/clubs/:slug/vote`, `/:id/vote`, `/:id/close` | **Shipped this pass** |
| Forums | `src/app/ForumsPanel.tsx`, `forum_topics` and `forum_replies` tables, `/api/forums`, `/:id`, `/:id/delete`, `/:id/replies`, `/:replyId`, `/:replyId/delete`; author-only edit/delete and a blocked-player reply guard | **Shipped this pass** |
| News and announcements | No news route, feed or editor found | Absent |
| Spectating and Watch | `src/app/WatchPanel.tsx`, `/api/watch/live`, `/api/watch/archive`, `/api/watch/games/:id`; live list, read-only viewer, archive, replay navigation and the profile live card | **Shipped this pass**; public games only |
| Computer opponents and difficulty ladder | `src/shared/bot.ts` (nine bots, `uciElo` 500–2400, five tiers, opening books, mistake policy), `src/worker/stockfish.ts` (Stockfish 19 Lite WASM in the worker via `UCI_LimitStrength`/`UCI_Elo`, generated glue, fallback to `src/shared/engine.ts`), `src/app/BotsPanel.tsx`, `GET /api/bots`, `GET /api/bots/:id` (level and the viewer's record), `POST /api/bots/:id/game`, `POST /api/games/:id/bot`; bot games are normal public server games with `botId` in the state, shown on Watch live and archive with a **Bot** tag. `src/app/computer.ts` keeps the offline Stockfish 19 practice board | **Shipped this pass**; real Stockfish answers in the worker in the preview, with per-level UCI Elo, a depth cap and a 60–500 ms budget; bots play standard chess only and bot games stay out of the profile record and the lobby |
| Memberships and premium plans | `src/shared/plans.ts` (Free, Gold US$5, Diamond US$10 with prices, colours, badges, limits and the list of what each gives), `src/shared/membership.ts` (entitlements from the tier in one function, IST day boundary), `src/worker/membership-routes.ts` (membership row, audit trail, orders, daily counters), `src/worker/checkout.ts` (`createCheckout` and the provider seam comment), `src/app/UpgradePanel.tsx`, `GET /api/membership`, `POST /api/membership/orders`, `GET /api/membership/orders/:id`, `POST /api/membership/orders/:id/pay`, `POST /api/membership/cancel` | **Shipped this pass**; test mode only, no payment provider and no card data. The worker refuses premium actions for a Free account: more than 2 game analyses a day, depth-4 review, the Royal Gold board, the Marble pieces, more than 3 Puzzle Rush runs and more than 8 lesson pages a day, each with a 403 message that names Upgrade |
| Fair play and moderation | `src/shared/fairplay.ts` (move-time, engine agreement, accuracy-vs-rating and short-win signals with one 0–100 score and band), `src/shared/moderation.ts` (action rules, end times, block text, appeal rules), `src/worker/fairplay-routes.ts` (`fairplay_flags`, flag list/detail/dismiss/case), `src/worker/moderation-routes.ts` (`moderation_actions`, `moderation_appeals`, `moderation_audit`, `moderation_cases`, roles), `src/app/ModerationPanel.tsx`, `/api/moderation/*` | **Shipped this pass**; flags are stored only for watch and high bands and are labelled as signals, not proof. Mutes block forum posts, forum replies, club posts and messages; rated-play restrictions block `POST /api/games` with `rated` and `POST /api/quickmatch` with `rated`; one appeal per action; every moderator action writes an audit row |
| Settings, themes and board sounds | `src/app/SettingsPanel.tsx`, `src/shared/settings.ts`, `player_settings` table, `GET`/`POST /api/settings`; four themes, three piece sets, sound, move confirmation and coordinates drive the Play and Watch boards | **Shipped this pass**; theme, pieces and coordinates reach Play and Watch, sound and confirmation change play behaviour |
| Variations/explore database | Opening explorer page (`src/app/ExplorerPanel.tsx`) over the book in `src/shared/openings.ts` plus 29 replay-verified master games in `src/shared/masters.ts`; tree by move with names, FENs and result rates from `GET /api/explorer`, master-game replay from `GET /api/explorer/games/:id`, linked from Analysis and Play | Real (excerpt games are labelled) |
| Mobile/responsive layout | `src/app/phone.css` (bottom tab bar, safe areas, board sized to the viewport, move sheet, touch targets, one column, tables stacked as cards), `src/app/MobileTabs.tsx`; desktop rules in `src/styles.css` | **Shipped this pass**; checked at 360x640, 390x844, 430x932, 844x390 and 1280x800 with no sideways scroll |
| Language and localisation | `src/shared/i18n.ts`, `src/app/i18n.tsx`, `src/app/LanguagePicker.tsx`, `src/app/i18n.css`, `src/worker/i18n-routes.ts` (`player_languages`), `/api/language`, `tests/i18n.test.ts` | **Shipped this pass**; seven languages — English, Hindi, Spanish, Portuguese, French, Arabic and Hebrew (right-to-left, board pinned left-to-right) — 2,410 keys each with 0 missing; a missing key falls back to English and Settings says `Partly translated`; proper names and notation stay English |


### Direct challenge verification

A profile-backed guest (`Rook Profile`) opened **Challenges** in the preview and
sent a 5+0 offer to `Challenge Rival` through the form. The target's inbox
exposed the offer; the target's attempt to cancel it was rejected with `403`
(`Only the sender can cancel this challenge.`), and accepting it returned a
private game, `98dbe501-0c6b-4835-8913-f6880d84ae85`, with `Rook Profile` as
White and `Challenge Rival` as Black. The game showed `Friendly game`, `5 + 0
Blitz`, both names and a running clock. `e4` was played on the preview board;
a reload preserved the move, and **Your games** listed the game as `Challenge
Rival · 5 + 0 · In play`. The focused endpoint tests cover listing, target-only
acceptance, decline, cancel, duplicate/self/unknown rejection and expiry.

### Friends and notification verification

A guest claimed `browser_rook` (**Browser Rook**) in the preview, opened
**Friends**, searched `verify_rival` and sent a request through the form. The
notice read `Friend request sent to @verify_rival.` and the sent row appeared.
The target's `/api/friends` inbox showed the same request and its
`/api/notifications` returned one unread `friend-request` entry. The target
accepted with `/api/friends/browser_rook/accept`; within the 8-second poll the
preview's **Your friends** list showed **Verify Rival** with **Challenge** and
**Remove**, and the header bell showed a `1` badge. Opening the bell showed
`Verify Rival accepted your friend request.`; clicking it marked the entry read
(the badge cleared and `/api/notifications` reported `unread 0`). The friend
row's **Challenge** button opened **Challenges** with `verify_rival` already in
the opponent field; sending it produced `Challenge sent to @verify_rival.` and
the target's inbox then reported two unread entries, including
`Browser Rook challenged you to 5 + 0.` The page reloaded with the friendship
intact and no console errors. Endpoint tests cover request/list direction,
target-only acceptance, reciprocal auto-accept, decline, cancel, removal,
notification creation and read state.

### Clubs verification

A claimed guest (`Browser Rook`) opened **Clubs** and created **Rook Street
Club** as an open club through the form; the page showed `@rook-street-club`,
the description, 1 member, the join policy and the owner. A second session
(`Verify Rival`, through the app's own endpoints) joined, posted `Rival Rooks
checking in. See you Thursday.` in the feed and created **Rival Rooks**.
Within the 10-second poll the owner's page listed both members with
Owner/Member roles and the post, and the bell showed `1` with `Verify Rival
joined Rook Street Club.` The owner created a 5+0 club match against **Rival
Rooks** from the page; it appeared under **Club matches** on both clubs
(`home` true for the host, false for the opponent) and wrote one `club-match`
notification per participant, deduplicated for players in both clubs.

The approval flow was exercised on **Rival Requests** (approval policy, owned
by `Verify Rival`): **Request to join** produced `Join request sent. An owner
or admin will review it.`, switched the action to **Cancel request** and hid
the post form. The owner's page listed the pending request; after approval the
preview showed **Leave club**, both members and the post composer within the
poll, and the bell showed `Your request to join Rival Requests was approved.`
A post from the preview appeared in the feed. After a full page reload and
reopening the club, the membership, the persisted post and the roles were
still present; **Leave club** then returned the page to **Request to join**,
one member and no composer. Reopening **Rook Street Club** after reload still
showed both matches, the feed post and the owner's Make admin/Transfer/Remove
controls, with no console errors. Six endpoint tests in `tests/clubs.test.ts`
cover create/open join and owner notification, approval/approve/reject/cancel,
leave and removal with owner protection, role permissions, feed posting and
read access, and match creation with per-member notifications.

### Club leagues and vote chess verification

A guest claimed `league_captain` in the preview, created **North Rooks** and
opened its **Club leagues** card. Creating **Winter League** (`Season 1`) opened
the league page with the **League admin** badge and one standings row at 0-0-0.
A second session (`vote_rival`, through the app's own endpoints) claimed a
profile, created **South Rooks** and joined North Rooks. **Add a club** in the
preview moved South Rooks into the league: the standings table showed both
clubs, the notice read `The club joined the league.` and South Rooks' owner
received `League Captain added South Rooks to Winter League (Season 1).` on the
`clubs` panel. **Schedule match** created North Rooks vs South Rooks (10 + 0) on
the league page and notified both clubs. **Home win** recorded the result: the
match row changed to `1 - 0`, and the standings became North Rooks 1 played, 1
won, 1 point and South Rooks 1 played, 1 lost, 0 points with no reload. The
South Rooks club page also listed the league as a participant with
`canAdmin: false`, and as a plain member `/api/clubs/north-rooks/leagues/winter-league`
returned the same standings.

**Start vote chess** on North Rooks created North Rooks vs South Rooks with a
10-minute window and White for the host. The board page showed the start
position, `9:58 left to vote`, the candidate move grid with counts and the hint
`Pick a move. You can change your vote until the clock ends.` The preview
(`league_captain`) voted `e4` and the leader line read `Leading: e4 with 1
vote`; the second session then voted `d4` through `/api/clubs/north-rooks/vote/
<id>/vote` and the page's poll showed `d4 1` and `e4 1`. The preview changed its
vote to `d4`: `d4 2`, `e4 0`, total still 2. **Close the vote now** applied the
move once: the notice read `The vote closed. d4 was played.`, the board lost the
d2 pawn and showed a pawn on d4, the move list read `1. d4`, and the API
returned `moveNumber 2`, `moves ["d4"]`, `turn b` and a FEN with `3P4`. The
candidates then listed Black's legal moves only and the preview's own club could
no longer vote (`Your club votes on its own turn.`); South Rooks received
`Vote chess vs North Rooks: d4 was played. South Rooks is on the move.` A full
reload kept the league standings, the finished match and the vote game at move
2 with `9:16 left`, with no browser console errors. Seven endpoint tests in
`tests/league-vote.test.ts` cover league creation and permissions, adding clubs,
standings updates from a finished league match, one result per match, vote
eligibility, one ballot per member, vote changes, applying the winning move
exactly once, the deadline close and start permissions.

### Messages, blocking and reporting verification

A claimed guest (`League Captain`) had one unread message from `vote_rival`
(**Vote Rival**), sent through the app's own endpoints. Opening **Messages**
showed one conversation, `Vote Rival`, the message text, `1m ago` and an unread
badge of `1` on the row and the header total. Opening it showed the
message in the thread, cleared both badges, and the composer sent `Yes.
Saturday 18:00 works for us.` The second session then listed the thread with
`unread: 1`, the new text as the last message and `fromMe: false`; its
`/api/notifications` contained `League Captain sent you a message.` with
`panel: messages`. A full reload kept all three messages in order and reopened
the thread from the conversation list.

**Block** on the thread replaced the composer with `You blocked this player.
Unblock them to send messages.`, added Vote Rival to **Blocked players** and
showed the notice `@vote_rival is blocked...`. The blocked session then received
`403` from all four surfaces: `This player has blocked you, so you cannot send
them a message.`, `You cannot send a friend request because one of you blocked
the other.`, `You cannot challenge this player...` and `You cannot follow this
player...`. **Unblock** restored the composer, emptied the blocked list and let
the blocked session send again (`201`, `Thanks. I sent the invite for
Saturday.`). The thread header name opened the Vote Rival profile, which showed
**Follow**, **Message**, **Block** and **Report**. **Message** opened the same
thread through the hand-off. **Report** sent `spam` with a note, showed `Report
sent. The moderation list now has it.` and `/api/reports` returned the stored
entry with status `open`; the reported player's own list was empty. The header
bell showed `3` with two `Vote Rival sent you a message.` items and clicking one
routed to **Messages** with the thread open. Browser console page errors were
empty throughout.

### Forums verification

The **Forums** nav item opened the index with the real empty state `No topics
yet. Start the first discussion above.` and the create form. `League Captain`
created `Saturday league match reports` in category **Clubs** with a body; the
topic view showed the title, `Clubs`, the author, the body, `0 replies`, the
reply composer and the notice `Topic posted.` Back on the index the row read
`Saturday league match reports ... CLUBS by League Captain · @league_captain 0
replies just now`. The second session (`vote_rival`) saw the same topic through
`/api/forums` and replied through the app endpoint (`201`, `replyCount: 1`).
The header bell then showed `3` unread with `Vote Rival replied to "Saturday
league match reports". Just now`, and clicking it routed to **Forums** with a
badge of `2`. Opening the topic showed the reply from **Vote Rival** and the
composer sent `Good win. Post the final position if you still have it.` to make
`2 replies`.

**Edit** on the topic opened the prefilled title, category and body form;
saving produced `Saturday league match reports (updated)`, the new body and
`Topic updated.` Editing the author's own reply changed its text, marked it
`· edited` and showed `Reply updated.`; deleting it through **Delete** then
**Confirm** returned the topic to `1 reply` with `Reply deleted.` The other
session got `403` from `Only the author can edit this topic.` and `Only the
author can delete this topic.` **Block** on the Vote Rival profile (opened from
the reply author) changed to **Unblock**, the topic view returned
`canReply: false` for the blocked session and its reply attempt failed with
`403 You cannot reply to this topic because one of you blocked the other.`
**Unblock** restored the button, and the reply then succeeded (`201`, back to
`2 replies`). A full reload kept the edited topic, both replies, the category,
the `2 replies` count and the last activity. A temporary second topic created
from the UI was deleted through **Delete** and **Confirm delete**, left the
index with only the league topic and showed `Topic deleted.` Browser console
page errors were empty throughout.

### Watch verification

The **Watch** nav item opened the hub with the real empty state `No public games
are running right now.` **Play** then created a public 10+0 game through **Play
online**. A second session (`Guest 1262`, through the app's own endpoints) joined
it; `/api/watch/live` then returned the game with both names, `10+0`, `Casual`,
`0 moves` and a running clock. The preview's live row read `Guest 1262 vs Guest
4930 · 10+0 · Casual · 0 moves · for under a minute` and its white clock ticked
from `9:36` to `9:33`; the viewer's clock read `9:31` and kept moving.

Opening the row showed the board, both clocks, `LIVE`, `10+0 · Casual`,
`Read-only: you cannot move, offer draws or chat in this game.` and
`Move 0 of 0`. Clicking `e2` then `e4` on the viewer board changed nothing: the
endpoint still returned `moves: []`. A third guest got `403 Only the players can
change this game.` from `/api/games/:id/move`, and `POST
/api/watch/games/:id/move` returned `404` because Watch has no write route. The
profile card showed `Watch live vs Guest 1262` and `Game archive (0)`; the live
button opened the same read-only viewer.

White played `e4` and `Nf3` through the game endpoint, and this session played
`e5` and `Nc6`. The viewer refreshed by itself: the move list showed `e4 e5` at
`Move 2 of 4`, then `e4 e5 Nf3 Nc6` at `Move 4 of 4`, while White's clock froze
at `9:44` and Black's kept running (`8:45` to `8:41`). White resigned through
`/api/games/:id/resign`: the viewer's badge changed from `LIVE` to `Black wins ·
Resignation`, the clocks stopped changing, and no `/api/watch/games/:id` request
was made in the next 8 seconds, so the finished viewer stopped polling.

`/api/watch/live` returned an empty list again, and the archive's top row read
`0-1 · Guest 1262 vs Guest 4930 · Black wins · Resignation · 10+0 · 4 moves`.
Opening it replayed the finished game: **First move** gave `Move 0 of 4` with the
start position, **Next move** twice gave `Move 2 of 4`, and clicking `Nc6` in the
move list gave `Move 4 of 4`. The profile's `Game archive (1)` link opened
the archive filtered to `Archive for @league_captain` with the same game;
**Show all finished games** returned 13 rows, and after a full page reload the
archive still held all 13 rows with the game first. Browser console page errors
were empty (only the existing AudioContext autoplay warning). Five endpoint
tests in `tests/watch.test.ts` cover the public-only live list with clocks and
moves, the viewer position/clock updates and read-only rejection, a finished
game moving from the live list to the archive with its result, private games
staying hidden from the list, viewer and archive, and the profile live card plus
per-player archive filter. The full suite is 118 tests in 15 files.

### Settings verification

A claimed account (`league_captain`) opened **Settings** from the nav. It loaded
with the documented defaults (`Forest` theme, `Classic` pieces, move sounds on,
confirm moves off, coordinates on) and the button read `Saved` because nothing
had changed. Choosing `Walnut`, `Outline` and turning coordinates, move sounds
and move confirmation the other way made the button read `Save settings`;
saving showed `Settings saved.` and the button returned to `Saved`.

The **Play** board changed at once: the app root carried `theme-1`, all 32 board
pieces carried `piece-outline`, the board had 0 rank and 0 file labels, and the
sound button's label became `Enable sound` (sound off). The **Watch** archive
replay of the resigned game (`Black wins · Resignation`) rendered with the same
`theme-1`, 32 outline pieces and no coordinates, and the live Watch viewer of a
public game did too. A full reload kept `theme-1`, the outline pieces and no
coordinates, and the Settings page still showed Walnut, Outline, sounds off,
confirm on and coordinates off.

Move confirmation was exercised in a real public game: after the setting was on,
clicking `e7` then `e5` showed `Send this move to the board?` with **Confirm move**
and **Cancel**, and `/api/games/:id` still returned only the earlier `e4`.
**Confirm move** sent the move, the bar disappeared and the endpoint returned
`moves: ["e4","e5"]`. The same account opened in a second browser context (a
second session with the same session credential) showed `theme-1`, Walnut,
Outline, sounds off, confirm on and coordinates off. A session without the
credential showed the guest banner, `Forest`/`Classic`, `theme-0` and a disabled
save button.

The error state was checked by failing the settings request: the panel showed
`Could not reach the settings service.` with **Reload settings**, and reloading
restored Walnut/Outline. A guest save is refused by the server with
`Claim a profile to save your settings.` Browser console and page errors were
empty across a reload and visits to Settings, Play and Watch. Five endpoint
tests in `tests/settings.test.ts` cover defaults for a fresh account and stored
row normalisation, the save round-trip on a fresh request, rejection of invalid
values and guest saves, isolation between two accounts, and unchanged game and
Watch endpoints after a save; the full suite is 123 tests in 16 files.

The account key is the app's existing identity: a Freebuff subject for signed-in
accounts (so preferences follow the account across devices) and the guest
session for a claimed guest profile (so preferences follow that browser session).
Settings cannot be shared across two unrelated guest sessions.

### Memberships and premium verification

The plan table lives in `src/shared/plans.ts`: Free at US$0, Gold at US$5 a
month (badge, unlimited analysis, deep review, 25 Puzzle Rush runs, no lesson
page limit, Royal Gold board and Marble pieces) and Diamond at US$10 with no
daily limits at all. The rules are enforced in the worker, not in the page.
`src/shared/membership.ts` turns a tier into one entitlements object, and the
daily counters are keyed by the IST date, so a limit resets at midnight in
India.

Checked on the running preview as a claimed Free account (`upgrade_bnx0u`).
Two fresh game reviews were allowed, and the third answer from
`POST /api/games/:id/analyze` was `403`:
`You have used your 2 game analyses for today on the Free plan. Open Upgrade for more.`
The same words appeared in the game review panel with **Open Upgrade** next to
**Try again**. The same account was refused `royal` and `marble` in
`POST /api/settings` with `The Royal Gold board is a Gold feature…` and refused
`?depth=4` with `Deep review at depth 4 is a Gold feature…`.

**Upgrade page.** The nav item opened the plan comparison: the Free card marked
`Your current plan`, gold and diamond cards with prices and five lines each,
and the usage block (`Game analyses today 2 of 2`, `Puzzle Rush runs today 0 of
3`, `Lesson pages today 0 of 8`). **Choose Gold** created an order and showed
`Gold · US$5 for 1 month`, `Plan: Gold`, `Price: US$5 per month`, `Period: 1
month` and `Test payment — no money is charged.` with **Pay with test card**
and **Close checkout**. The checkout is also reachable from its own URL
(`/upgrade?order=<id>`), which reopens the same order on reload.

**Test payment.** **Pay with test card** completed the order: the page read
`GOLD`, `Your plan: Gold`, `Active. Renews on Jan 9, 2027.`, usage changed to
`2 · unlimited` and `0 of 25`, and the receipt listed `Gold · US$5 · 30 days ·
paid Dec 10, 2026` with the same test-payment line. Paying the same order again
answers `409`.

**Badge and premium look.** `GET /api/settings` reported `premium: true`
after the payment; Royal Gold and Marble saved without a lock. The Play board carried
`theme-4` with the gold squares and the marble piece finish. A Diamond account
(`diamond_rival`) then messaged the Gold account and posted
`Diamond member post`: the Messages list, the thread header and the forum topic
all showed the **Diamond** chip, and the Free account saw no chip on its own
post. Badges come from `badgesFor()` in the worker, so a page cannot fake one.

**Cancel.** `Cancel plan and go back to Free` returned the account to Free at
once (`tier: free`, `status: canceled`, `canceledAt` set, `badge: null`), the
paid receipt stayed in the list, a second cancel answered `409`, and the
premium board and pieces showed the lock again: clicking Royal Gold opened
Upgrade with `The Royal Gold board is a Gold feature. Choose a plan to use it.`
The stored `royal`/`marble` row now reads back as `green`/`classic`, so the
board falls back with the plan. At 390×844 the Upgrade page is one readable
column with no cut text.

The payments seam is one function: `createCheckout(plan, account, orderId)` in
`src/worker/checkout.ts` returns `/upgrade?order=<id>` and its comment lists
exactly what a provider replaces — create the session, confirm through a
signed webhook, handle subscription updates, refunds and failed payments. No
external API is called and no card data is stored anywhere.

### Fair play and moderation verification

The signals are pure functions in `src/shared/fairplay.ts`: the share of moves
under one second, the longest run of instant moves while 20 or more pieces stay
on the board, engine agreement measured against what players of that rating
usually reach, accuracy against the rating band, and short wins over
higher-rated opponents in one week. They add into a 0–100 score with a reason
line each, and the band is `low` below 30, `watch` to 59 and `high` from 60.
Only `watch` and `high` produce a stored `fairplay_flags` row, one per game per
player, and the panel says "A flag is a signal from stored games, not proof of
cheating."

In the running preview a 14-ply game played in about 10 ms per move produced two
flags at `42/100`, band `WATCH`, with the reasons
`100% of 14 timed moves came in under 1 s.` and
`14 instant moves in a row while the board still had 20+ pieces.` Opening the
flag showed the note "Signal: 42/100. Not proof.", the move count and the
fastest and slowest move time, plus **Dismiss with note** and **Open a case**.

The moderator role starts with the first claimed account that opens the page
(`POST /api/moderation/claim`, kept honest by an audit row and usable only while
no moderator exists), or with an account named in `MODERATOR_USERNAMES`. Every
other account gets `403 Moderators only.` on the flags, queue, actions, appeals
and audit routes.

The report queue listed an open cheating report with the reporter's note and the
target's history (reports, flags, actions). Saving a 24-hour mute for
`@muted_lpaaa` answered `Mute saved`. Muting the signed-in preview account then
showed the banner
`You cannot post or send messages until 10 Dec 2026, 21:25 UTC. Reason: Spam check while testing the banner.`
on the Play and Forums pages, and **Create topic** was refused with the same
words plus the appeal path. **Appeal** opened a dialog, one appeal was accepted
with **Accept and lift**, the banner disappeared on reload, a new topic was
created, and the audit log listed `MUTE upgrade_bnx0u → upgrade_bnx0u` and
`APPEAL-ACCEPTED` with the actor, target, note and time. A restricted account is
refused a rated game on both rated start routes and a casual game still works.

At 390×844 the Moderation page is one readable column: the tabs wrap, the flag
rows stack and no text is cut.

`tests/fairplay.test.ts` (9 tests) covers each signal on made-up games, the
rating-relative engine check, the band edges, the 100 cap and the quiet game
that must not be flagged. `tests/moderation.test.ts` (8 tests) covers the action
rules, the live-action text, the 403 for non-moderators and the first-account
role, a mute blocking a forum post and a message with the banner text, a rated
restriction blocking both rated start routes while casual play still works, one
appeal per action, an accepted appeal restoring posting, the case view with the
target history, every action writing an audit row, and flags from a real game
with the reasons, the detail and the dismiss note. The full suite is 241 tests
in 24 files.


### Game endings verification

A public 10+0 game (`a10c3019-c17d-48d8-8003-3c2311f8c4dc`) was created in
**Play** as White and a second session (`Guest 7705`) joined as Black. Black
resigned through `/api/games/:id/resign`; the response was `finished`, `1-0`,
`Resignation` at revision 2. The preview showed `White wins.`, `Resignation` and
`1-0` with no action bar, the same after a full reload, and the **Watch**
archive's top row read `1-0 · Guest 4930 vs Guest 7705`. A second resign with
the finished revision and a move on the same game each returned `409 This game
is not in play.` and left the record unchanged.

A second game (`afcd1136-32dc-45fd-835a-b411c9f339d7`) tested draws. White
clicked **Offer draw**: the notice read `Draw offered — waiting for your
opponent`, the game carried `drawOffer: "w"` and **Offer draw** was disabled.
Black's own read showed the same offer, and its `/draw` call ended the game as
`½-½`, `Draw agreed`; the preview then showed `A well-played draw.`,
`Draw agreed` and `½-½`.

In a third game (`09527b10-5ea6-46db-be07-c5db285bfdb3`) White offered a draw and
Black called `/decline`: the game stayed `playing`, `drawOffer` became `null`,
the preview's notice cleared, and White then played `e4` through the board
(move confirmation bar) into `moves: ["e4"]`. Black resigned that game (`1-0`),
White clicked **Rematch** and the notice read `Rematch offered — waiting for
your opponent` with `rematchOffer: "w"`. Black's `/rematch` returned
`rematchGameId: c754946c-34d3-45d7-b83f-57636662d339`; the preview opened the
new game by itself, the colours were swapped (`Guest 7705` White, `Guest 4930`
Black) and Black's `e4` was accepted (`moves: ["e4"]`, move list `1. e4`).

Abort ran on a fresh joined game (`b16e3f10-4bbd-45e7-b2ea-dd5a3188c43f`): the
confirm modal read `Abort this game?` and `No moves have been played, so this
game is not rated.`; **Abort game** set the game to `cancelled`, reason
`Aborted`, the panel showed `Game cancelled.` and Black's read agreed.

A public game between two other guests (`44605f92-8a1c-4078-a676-ded09cc339ca`)
held a pending draw from White. Opened as a non-player, the panel read `Draw
offered by White — only the players can answer it.` with no Accept or Decline
and no game action buttons, and `POST /draw` for that session returned
`403 Only the players can change this game.` A finished public game between two
other guests (`e0e10f26-06a6-4e37-b2b7-67371e7a2ae6`) rendered `Black wins.`,
`0-1`, `Resignation` with only **Play again** and no **Rematch**, so a read-only
viewer never sees a control the server would refuse. Browser page errors were
empty;
the only console error was the deliberate `403` from that non-player call.

Five endpoint tests in `tests/game-actions.test.ts` cover a resign from each
colour ending the game once with the opponent's win and rejecting a second
resign plus a later move, the draw offer being visible to opponent and
spectator with acceptance ending the game and decline keeping it live, a
non-participant being refused on all five actions, abort/rematch preconditions
(abort after a move, rematch before the end, a rematch that accepts a move and
swaps colours), and the unchanged state, move and history endpoints including
a stale revision. The full suite is 136 tests in 18 files.

Still missing on this surface: draw and rematch offers send no notification
outside the game panel and never expire on their own, and the result card has no
**Decline** for an incoming rematch even though `rematch-decline` exists on the
server. Games can also be abandoned by closing the tab, which leaves the clock
to run rather than ending the game.

### Bot ladder verification

The Bots panel in the preview listed nine bots from `GET /api/bots`, each with
its avatar colour, style line and rating range: Pip 500 (450–550, Beginner,
Scatter), Nova 800 (750–850, Beginner, Material), Milo 1000 (950–1050, Novice,
Trades), Sage 1200 (1150–1250, Intermediate, Positional), Vera 1500
(1450–1550, Intermediate, Solid), Kestrel 1800 (1750–1850, Advanced,
Attacking), Talon 2000 (1950–2050, Advanced, Tactical), Zephyr 2200
(2150–2250, Master, Precise) and Titan 2400 (2350–2450, Master, Punishing).

**Engine that really ran:** Stockfish 19 Lite WASM, in-process inside the
worker. `GET /api/bots` answered `source: "stockfish"`, `engine: "Stockfish 19
Lite WASM"`, `detail: "Stockfish 19 Lite WASM runs inside the worker
(single-threaded, in-process) and answered in 132 ms."`, and the Bots panel
printed `Engine: Stockfish · Stockfish 19 Lite WASM runs inside the worker…`.
Every bot move sends `uci`, `setoption name UCI_LimitStrength value true`,
`setoption name UCI_Elo value <per-level value>`, `position fen …` and
`go movetime <budget> [depth <cap>]`. The response carries the last engine turn
so the value is checkable, for example Titan `uciElo 2400, sentElo 2400,
depthCap null, budgetMs 500, ms 506` and Pip `uciElo 500, sentElo 1320,
depthCap 1, budgetMs 60, ms 62`. Stockfish's own Elo range starts at 1320, so
the sub-1320 bots are clamped there and are weakened by their depth cap and
their human mistake layer instead; that limitation is stated in the docs, not
hidden.

**Strength gap on the board.** Two 5+0 games from the same opening as White,
both verified in the running preview. Against Pip (500) the game began
`1.e4 d6 2.Nf3 Nf6 3.d4 g6`, passive moves at depth 1 with `UCI_Elo 1320`; the
panel listed `Level depth 1 · 60 ms/move`. Against Titan (2400) the same
opening became `1.e4 g6 2.Nf3 Nf6 3.d4 Bg7`, a King's Indian setup at
`UCI_Elo 2400` with no depth cap and a 500 ms budget; Titan spent 1011 ms of
its own clock on three moves and Pip spent 5 ms. The profile cards then read
Pip `Games against you 2`, `Your score 0W 0D 2L · 0%` and Titan `1 game,
0W 0D 1L`.

**Server-side moves.** The bot reply is part of the same `POST` response as the
player's move, so the page never holds a move the bot has not played. A game
where the bot had White (`POST /api/bots/zephyr/game` with `color: 'b'`)
returned `moves: []` with no precomputed choice, and opening it asked
`POST /api/games/:id/bot` on load; the answer carried the first move, the bot's
identity and its clock at 297472 of 300000. The automated test also asserts
that the game payload contains no `bestmove`, `nextMove` or `choice` before
the bot plays.

**Automated strength evidence.** The full suite is 210 tests in 22 files,
including 4 in `tests/stockfish.test.ts`. They assert the in-process engine
(`source: "stockfish"`, `engine: "Stockfish 19 Lite WASM"`), that a Titan move
sends `UCI_Elo 2400` with no depth cap and a Pip move sends `sentElo 1320` with
`depthCap 1`, that the book and the below-1400 mistake layer still run on top of
Stockfish, and a colour-paired match. `bun scripts/bot-match.ts` prints the same
matrix: three openings per pair, each played twice with the colours swapped,
44 plies, budgets scaled to 35%. Latest run:

| Pair (stronger vs weaker) | Score |
| --- | --- |
| Sage 1200 vs Pip 500 | 2 / 3 (+22, −4, +16 pawns) |
| Kestrel 1800 vs Sage 1200 | 3 / 3 (+10, +29, +16) |
| Titan 2400 vs Kestrel 1800 | 2 / 3 (+1, +3, 0) |
| Titan 2400 vs Pip 500 | 3 / 3 (+32, +33, +33) |

The test version of the match runs Kestrel against Pip over three colour-paired
openings and requires at least 2.5 of 3; every measured run scored 3/3.

Bot games take part in Watch like a human public game. `POST /api/bots/:id/game`
creates the game as public, so a running bot game appears on the live list with
its bot name, its rating and a **Bot** tag next to the seat, and the read-only
viewer serves the same board, clocks, move list and result. In the preview, the
Pip game appeared as `Guest 4930 vs Pip [Bot] 500 · 5+0 · Casual · Bot game · 4
moves` and opened on the same position with `Move 4 of 4`, `1.e4 a6 2.Nf3 a5`
and a ticking clock. After the resign it left the live list and entered the
Watch archive as `0-1 · Black wins · Resignation · 5+0 · Bot game · 4 moves`. A
second Titan game was live on Watch at the same time (`Guest 4930 vs Titan [Bot]
2400`, `1.d4 Nc6 2.Bf4 d5`, clocks `5:00` and `4:34`), and a spectator attempt
to move returned `403`. A private human game stayed off the live list and its
direct Watch link returned `404`, so the privacy rule for every other game is
unchanged.

The ten endpoint and engine tests in `tests/bots.test.ts` assert the ladder
list with distinct ids, ratings and tiers, a bot seated on the correct colour
for White, Black and random, the bot opening when it has White, one legal reply
per player move that replays into the stored FEN with clocks inside the control
and a fresh tick, no second reply on the player's turn, no reply after the game
ends, out-of-turn, illegal and non-participant refusals with the stored moves,
revision, FEN and status unchanged afterwards, the casual result with no rating
change, the archive row, a fresh game after the finish, the instant draw answer
and takeback, the Watch live row and viewer with the bot name and rating, the
move and clock consistency in Watch, the read-only spectator refusal, the move
from live to archive, and a private human game staying out of Watch.

Tournaments run from create to a winner. The host starts an event, the entrant
list closes at the start, and only the host may start it (`403` for anyone
else). In the preview, `Saturday Knockout` (`82a65c7b-bb47-47e4-a833-8ccf6657b1be`)
was created from the Bots-age panel in two clicks with a description, a 3 + 2
control and the Knockout format, joined by the host, joined again from a second
guest session (`Guest 3739`), and started by the host. The bracket read `Round
1 · Guest 2644 vs Guest 3739` and offered **Open your game**. Both players played
through the board — `1.f3 e5 2.g4 Qh4#` — from their own sessions. The game
header read `3 + 2 Blitz Tournament · Round 1`, the result card read `Black
wins.`, `Checkmate`, `0-1`, and the tournament then read `Finished` with the
bracket marking `Guest 3739 ✓ Won` and a `Winner · Guest 3739 · 1` card. The
card in the lobby moved to `Finished` with the winner under it. The inbox held
`Saturday Knockout has started. Join a game from the tournament page.` and
`Guest 3739 won Saturday Knockout.` and both opened the Tournaments panel. A
reload kept the finished page, so the state comes from the server.

The arena ran the same way: `Sunday Arena` was created and started with two
entrants, the first player pressed **Find opponent** and waited, the second
pressed it and a real 3 + 2 tournament game opened, and the resign gave the
first player the point. The standings then read `1 Guest 2644 1 1 0 0` and `2
Guest 3739 0 0 0 1` with `0 in play`. Leaving and re-joining an upcoming event
worked (`You left the entrant list.`), and a join after the start returned
`409 This tournament has already started.`

`tests/tournaments.test.ts` grew to 20 tests. The new ones cover the host start
gate (empty field refused, guest start `403`, join and leave after the start
`409`), a four-seed knockout that plays two real rounds and ends with one
champion, an odd-field bracket where the bye advances, a non-tournament game
that leaves the standings at zero plus the casual-queue refusal while a
tournament game is open, the tournament inbox entries and their panel, and a
Swiss field of four where round two pairs different opponents. The full suite
is 210 tests in 22 files, including 30 in `tests/puzzles.test.ts`, 13 in
`tests/engine.test.ts`, 6 in `tests/review.test.ts` and 7 in
`tests/analysis.test.ts`.

Still missing on this surface: the bots share one engine instance per worker
isolate, so two bot games in the same isolate take moves in turn rather than in
parallel, and the depth caps, budgets (60–500 ms) and the 1320 `UCI_Elo` floor
mean the label 2400 is an internal ladder value, not Stockfish's full strength
in a long game. Bots play standard chess only, and there are no bot chat
lines, bot leaderboards, hint or coach button during a bot game, or per-bot
achievements; the bot still always accepts a takeback and only answers draw
offers (it never offers one). Bot games are public while they run and enter the Watch archive
when they finish, but they are kept out of the profile record and out of the
lobby, and there is no per-game privacy switch for them.

Still missing on the tournament surface: no scheduled start time or recurring
events, no club-only or invitation events, no ratings restriction or
"under 1600" sections, no arena streaks or berserk, no pairing score boards
beyond the placement pairing, no team or Swiss-team events, no prizes, no
spectator or broadcast page for a tournament game, and a knockout draw replays
with the colours swapped rather than using armageddon. There is no admin role:
hosting is the only privilege a player can get.

## Puzzles

The tactics trainer is a real graded trainer, not a label. `src/shared/puzzles.ts`
holds 31 positions, each with a start FEN, a theme list, a rating, a title and a
solution line of alternating solver and reply moves, from mate in one, back
rank, fork, pin, skewer and discovered attack to endgame conversion. Every
seeded line was replayed with chess.js to confirm each move is legal from its
FEN and that each mate theme really ends in checkmate. The worker imports that
same bank, so the page never receives the moves:

| Endpoint | What it does |
| --- | --- |
| `GET /api/puzzles?theme=&difficulty=` | Returns the stats, `canSave`, the theme and difficulty lists, the filter, the `bank` totals, the daily puzzle and the next unsolved position as a view without the line. Unknown filter values are ignored; `exclude` skips the current puzzle when loading the next one. |
| `POST /api/puzzles/:id/move` | Checks one solver move at a given ply. A wrong or illegal move resets to the start FEN with a message, a right move returns the forced reply, and the last solver move marks the puzzle solved. Only a real miss or a solve on the first attempt writes progress. |
| `POST /api/puzzles/:id/hint` | Returns a square and a spoken hint for the current ply. |
| `POST /api/puzzles/:id/solution` | Returns the remaining line in SAN for the reveal button; it does not count as a solve. |
| `POST /api/puzzles/result` | Legacy report used by the reveal flow; refused with `403 Claim a profile to save puzzle progress.` for a guest. |

Progress lives in the existing per-player stats row: rating (start 1200), attempted,
solved, streak and best streak, keyed by the claimed profile or the guest cookie,
and `recordPuzzleAttempt` only rates the first attempt at a position, so a retry,
a revealed solution or a second report never doubles a count. The panel shows the
rating with its delta, streak, best streak, solved/attempted with accuracy, theme
and difficulty selects, the puzzle title and chips, the daily card, the bank
count and a guest banner with a **Claim a profile** button. A solved position is
filtered out of the pool, so the trainer ends on `You solved every puzzle in the
bank.` or `No puzzle matches this filter.`

`tests/puzzles.test.ts` holds 30 tests: seeded legality and mate endings, a
replayed correct line that marks the puzzle solved and moves streak, solved and
rating, a wrong move that resets the board and records no solve, an absent
solution in both payloads, solved puzzles leaving the pool and emptying a
filter, theme and difficulty narrowing, a guest solving without a write plus the
`403`, the hint and solution endpoints, and six for Puzzle Rush: a run payload
with no line in it and the retired `/api/puzzle-bank` returning 404, a wrong rush
move refused with a strike and no score, a correct line scoring once and issuing
a new position that survives a reload and cannot be farmed again, one live run
per player, a guest run graded but never saved, and a claimed profile keeping
the score it earned, and four for guided lessons: a lesson payload with no drill
line, a wrong lesson move refused without advancing, a correct drill move that
completes the step and persists to a later read, and a guest drill that is graded
but not saved.

Verified in the running preview as a guest, then as the claimed `tacticsfan`
profile: the guest banner read `Progress is not saved`; clicking `e1` then `d2`
was refused with `Not the move. The board is back at the start.` and the king
returned to e1; after claiming the profile the pin puzzle was solved with the
wrong move first and then `d4-d5`, the reply `Kd8` and `d5xc6`, which gave
`Solved. Nicely found.`, a rating of 1215 with `+15`, streak 1, best streak 1 and
1/1 solved at 100%. **Next puzzle** loaded `Black knight fork` (Black to play),
the theme filter `fork` served `Knight fork on the rook` with its chip, and a
reload kept the rating, streak and `1 of 31 puzzles solved` while the solved pin
position was no longer served. No console page errors.

Still missing on the puzzle surface: puzzle battles, custom sets and collections,
puzzle points, a calendar with hearts, coach explanations, per-theme rating
pools, and the 1M+ position library — the bank is 31 hand-authored positions
spanning a few themes per band. Puzzle Rush has three modes with no Puzzle
Battle, combo or streak bonuses, and its score is the count of solved positions
only.

The rush refactor: Puzzle Rush used to fetch the whole bank with its lines and
check moves in the browser. It now runs on the server. `rush_runs` holds the run
id, the player key, the mode, the shuffled queue of position ids, the current
position and ply, the score, the strikes, the solved ids, the start and end
times, and its status. `POST /api/puzzle-rush/run` starts a run and retires any
earlier live run for that player, `GET /api/puzzle-rush/run/:id` returns the
state (and closes an expired run), `POST /api/puzzle-rush/run/:id/move` checks
one move with the same `checkPuzzleMove` the trainer uses, and
`POST /api/puzzle-rush/run/:id/end` closes a run early. A wrong move answers
`strike: true` with `Miss. Next position.` and scores nothing; a correct line
scores one, drops the position from the run queue and issues the next view; an
illegal move is refused without a strike. Survival ends on the third miss, a
timed run ends on the server clock, and the score is written to `rush_scores`
only for a claimed profile, under its display name. The guest panel now says
`Score is not saved` with a **Claim a profile** button, and the full-line
`/api/puzzle-bank` route and the client-posted score route are gone.

Verified in the running preview as the claimed `tacticsfan` profile. Puzzle Rush
started a 3-minute run on `Promote on a8` with `0 solved` and `2:58 left`; the
payload held only `run` (id, mode, status, score, strikes, times) and a puzzle
view with no lines. Clicking the king `g2` to `g3` was refused with
`Miss. Next position.`, the panel read `Solved 0 / Missed 1` and `0 solved`, and
the next position `Black knight fork` (Black to play) was issued. Its line
`Nd5-c3`, `Kf2`, `Nc3xa4` gave `Correct` and moved the panel to `Solved 1 /
Missed 1`, `Accuracy 50%`, with `Queen from the a-file` served next. A full page
reload restored the same run, `Solved 1 / Missed 1`, the same position and the
clock at `1:50`, all read from `/api/puzzle-rush/run/:id`. **End run** wrote the
score: the card read `1 puzzles solved`, `Best in 3 minutes: 1 · new personal
best` and the leaderboard listed `Tactics Fan 1`. A second run solved `Rook from
the b-file` with `Rb8` and showed `Best 1` in the panel as soon as it ended. The
tactics trainer then solved `Knight fork on the queen` through the board with
`Ne5-f7`, `Kg8` and `N7xd8`, giving `Solved. Nicely found.`, rating 1226 with
`+11`, streak 2 and 2/2 solved. The console had no page errors. Two defects found
in that pass were fixed: the panel's `Best` and leaderboard stayed stale after a
run ended, and a claimed profile's score was saved under the guest name instead
of the display name.

### Lessons

Guided lessons used to read the puzzle bank in the browser, so every drill line
shipped in the bundle and progress lived in `localStorage`. The drills now run
on the server. `lesson_progress` stores the furthest completed step per player
and lesson. `GET /api/lessons` returns the six lessons with their steps, saved
progress and `canSave`, and no step carries a move. `POST /api/lessons/:id/start`
returns the requested step and a view of its drill. `POST /api/lessons/:id/move`
checks one move with the same `checkPuzzleMove` the trainer and Puzzle Rush use;
a wrong move answers `correct: false` with `Not the move. The board is back at the
start.` and changes nothing, a right move confirms the line, and the last right
move marks the step done and returns the next step with its drill. A read step is
marked by `POST /api/lessons/:id/step`, `POST /api/lessons/:id/hint` answers from
the shared hint helper, and `POST /api/lessons/:id/solution` reveals a line
without completing the step. Progress is only written for a claimed profile; a
guest gets `Progress is not saved` with a **Claim a profile** button. The panel
keeps only the lesson id and step in the browser, so a reload reopens the step
from the server. `src/shared/rush.ts` now holds the rush modes, which lets the
client bundle drop the whole puzzle bank: the built `dist/client` no longer
contains any position line or drill id.

Verified in the running preview as the claimed `tacticsfan` profile. **Lessons**
listed six lessons from the server with no guest banner. The **back-rank** card
opened step 1 of 5 (a read step), and **Next step** marked it and served the
`Rook on the back rank` drill at step 2 of 5 with `20%` progress and no moves in
the payload. Playing the king `g1` to `f1` was refused with `Not the move. The
board is back at the start.`, and the lesson stayed on step 2 with `completedStep
0`. **Restart** then `Ra1-a8` gave `Solved. Nicely found.`, progress moved to
`40%`, and the panel advanced on its own to step 3 of 5 with the
`queen-back-rank` drill. A full reload reopened `The back-rank mate` at step 3 of
5 and `40%` with the drill from the server, and the console was clean. Puzzle
Rush still started a run, solved `Rook and king in the corner` with `Ra8` to
`Solved 1`, and the tactics trainer solved `Skewer the king and queen` with
`Rh1+`, `Kg5`, `Rxh7` for rating 1239 (`+13`), streak 3 and 3/3.

Still missing on the lesson surface: lessons are a fixed set of six short
lessons with no practice drills, video, quizzes, streaks or per-step analytics,
and there is no lesson catalogue beyond the six.

### Game analysis and review

Game review used to run Stockfish in the browser, so a reload lost the report and
every number was recomputed. It now runs on the site engine in the worker and the
finished report is stored with the game. `src/shared/engine.ts` is a 0x88 board
with iterative-deepening alpha-beta, a quiescence search, material and
piece-square tables, mobility and king safety. `POST /api/analysis/position`
answers one FEN with a White-perspective evaluation, the best move, the principal
variation, the depth reached and a node count; its depth is clamped to 2–4 and
the search stops at a node or time cap. The Analysis board posts its FEN to this
route on every move and has a depth control with 2, 3 and 4, so its badge, best
move and engine line all come from the server. A perft suite checks the move generation
(20/400/8902 from the start, 48/2039/97862 from Kiwipete), and depth 3 answers a
quiet middlegame in about 30–80 ms, so a 40-move game takes a few seconds.

`POST /api/games/:id/analyze` is open to the players in a finished standard game.
It analyses every position, stores the evaluation before and after each move,
the engine's choice in SAN, the centipawn loss, the win-chance loss, a
classification and a book flag in `game_analyses`, and returns the report.
`?force=1` runs the engine again; without it a stored report is returned as is.
`GET /api/games/:id/analysis` returns the stored report or `null`, so a reload
and the Watch replay page show the same numbers without another search. A guest
is refused with 403 `Claim a profile to save a game analysis.`, the same rule as
puzzle results; a player who is not in the game gets 403 `Only the players in
this game can analyse it.`, and an unfinished game gets 400.

`src/shared/book.ts` expands the 40 opening lines into a table keyed by the FEN
prefix (board, side, castling, en passant), so book moves are found after a
transposition. Book moves are stored as `Book` and left out of accuracy.
Classifications use Chess.com-style bands on the expected score given up:
`Best`, `Great` and `Brilliant` for the engine's move, then `Good` (up to 5
points), `Inaccuracy` (to 10), `Mistake` (to 20) and `Blunder`, with `Miss` when
a winning position was let go. Accuracy for each side is
`103.1668 · e^(-0.04354 · average win-chance loss)` from the unrounded average;
only the displayed percentage is rounded.

The review panel shows both accuracies, a per-side count of every class, an SVG
evaluation graph with blunder, mistake and miss points, the move list with class
icons and eval, **Previous**/**Next** that step the board, the engine move when
the shown move was a mistake or worse, and a **Key moments** list with jump
links. **Analyse game** opens it from the finished-game card and from a Watch
replay, and the profile has a **Recent analyses** section read from the stored
reports.

Verified in the running preview. A 500 Elo bot game opened the review from the
finished card: `Analysing every move on the server…` ran about 1.1 s for a
seven-ply game, and the report read White 92%, Black 46% after the fix below.
`e5` was a `Blunder` with `Blunder. The engine move was e6.`, `43.3% win chance
given up`, `Previous`/`Next` stepped the board through the game, and a reload
reopened the same report in 205 ms without a new search. A second finished
public game, analysed from the browser session, read White 93%, Black 34%, with
`e4` and `e5` as `Book`, `Bc4` as `Inaccuracy` and `Nf6` as `Blunder` with
`better: g6`; the **Watch** replay opened that stored report, and **Profile**
listed both games under **Recent analyses** with the stored accuracies. A guest
who played a bot game and pressed **Analyse game** saw `Claim a profile to save
a game analysis.` in the review panel. The Analysis board evaluated three
positions this way: the starting setup read `+0.51` with best move `Nc3`, after
`1. e4 e5` it read `+0.42` with `Nc3` and the opening card read `Open Game`, and
a loaded back-rank FEN read `# White mates` with `Ra8#`. Depth 2 gave `+0.10`
and depth 4 gave `+0.42` for the same position, and the panel showed the chosen
depth. The console had no page errors. The pass found and fixed one defect: a checkmated final position scored 0 instead of a
loss for the side to move, which had made both accuracies equal.

Still missing on this surface: the engine is a small search, not a strong one,
so its depth-3 eval can call a quiet move inaccurate; there are no arrows or
move-by-move comments, no opening-name labels from the book, no CAPS2 score, no
accuracy by phase, no puzzle or lesson stats in the review, and a report is
stored once per game rather than per viewer.

All visible copy uses sentence case. Fonts are bundled locally. No tracking,
remote image requests or purchased chess artwork are required.

### Phone layout and languages verification

On a phone the horizontal icon strip is replaced by a bottom tab bar
(`src/app/MobileTabs.tsx`, styled in `src/app/phone.css`) with five surfaces:
Play, Puzzles, Learn, Community and More. **More** opens a bottom sheet with
every other page (Your games, Watch, Bots, Analysis, Puzzle Rush, Tournaments,
Challenges, Friends, Messages, Clubs, Profile, Settings, Upgrade, Moderation,
Leaderboard, How to play). The bar respects the safe area at the bottom and the
page gets safe area at the top. Above 760px the desktop sidebar is unchanged.

The board is sized to the viewport width and centred, with the players' names,
clocks and captured pieces above and below. In a live game the move list is a
bottom sheet opened by the Moves button in the board footer. Controls under the
board are at least 44px high. Tap to move works first (tap a piece, tap a
square); drag still works. The promotion picker is a large overlay with buttons
at least 68px high at the bottom of the screen. Panels are full width, tables
stack into cards, modals open as bottom sheets, and form fields are at least
16px so the phone keyboard does not zoom the page. In landscape on a phone the
board is on the left and the moves stay on the right.

Checked in the preview at 360x640, 390x844, 430x932, 844x390 and 1280x800: the
tab bar shows on phones and landscape phones, the sidebar shows on desktop, and
the page width never exceeds the viewport on Play, Puzzles, Learn, Community,
Settings or Upgrade. At 390x844 a bot game started, a tap move `e4` was played,
the bot replied `g6`, and the move sheet opened over the board showing both
moves. Switching the language to Hindi showed `खेलें`, `पहेलियाँ`, `सीखें`,
`समुदाय`, `और` in the tab bar and `सेटिंग्स` as the Settings title; switching
to French showed `Jouer`, `Problèmes`, `Apprendre`, `Communauté`, `Plus` and
`Réglages`. In both cases `document.documentElement.lang` became `hi` or `fr`
and stayed that way after a reload. Screenshots: `phone-390-play.png`,
`phone-390-move-sheet.png`, `phone-390-settings.png`,
`phone-390-settings-hindi.png`, `phone-390-upgrade-hindi.png`,
`phone-844-landscape.png`, `desktop-1280.png`.

**Languages.** One translation layer in `src/shared/i18n.ts`: English is the
source, and Hindi, Spanish, Portuguese and French are fully translated for the
covered keys (navigation, tab bar, page titles and subtitles, the new game
panel labels, the board controls, the language picker and the upgrade words).
Dates, times, clocks and numbers use the chosen language. The page `lang`
attribute follows the choice. The Settings picker offers Auto (browser or
phone language) plus each language by its own name. The choice is stored in the
account (`player_languages`, `GET`/`POST /api/language`) when signed in and in
the browser (`localStorage`, key `rook.language`) for guests. A missing key
falls back to English and Settings shows a `Partly translated` note. Spacing
uses logical properties (inline-start/inline-end), so a right-to-left language
can be added later without a rewrite; Arabic and Hebrew are not included in
this stage.

**Phone and language rules.** Below 760px the app uses a bottom tab bar and a
single column; no page scrolls sideways. Touch targets are at least 44px.
The move list in a live game on a phone is a bottom sheet. Language codes are
`en`, `hi`, `es`, `pt`, `fr` and `auto`; Auto follows the browser language.
The choice is kept per account when signed in and in the browser for guests.
A missing translation shows English and a note in Settings, never a blank.

`tests/i18n.test.ts` (14 tests) covers every English key, full coverage of the
four translations on the covered surfaces, the English fallback for a missing
key, plural forms in English and French, language-aware dates, numbers and
clocks, Auto resolution, the guest browser copy, and the account route saving
and reading back the choice. The full suite is 241 tests in 25 files.


**Final audit build log.** `docs/needs-work.md` records, area by area, what is
real and tested, what is partial, and what is not built. The five health
checks ran against the preview server (127.0.0.1:3000): a claimed account
created a casual bot game (e4/d6), resigned to 0-1 and saw the result in
history; a re-read of the game after moves kept the moves and clock; a
same-revision double move returned 409 "The board changed. Try again." and a
sideline move returned 403 "Only the players can change this game."; an
invalid or unknown cookie returned 401 "Refresh to join as a guest."; unknown
and bad routes returned clean JSON errors (404, 400, 403, 503) with no stack
traces. Rated games need Freebuff sign-in (`FREEBUFF_CLIENT_ID`), which the
preview does not enable, so a rated bot game to the end is blocked by that
403 by design; the rating change itself is covered by
`tests/rating.test.ts` (6 tests). Browser click-through at 390x844 and
1280x800 opened every main page as guest and as the claimed preview account
with no crashes, no stuck loaders and no 500s. One breakage found and fixed:
the phone CSS now uses `!important` to hide the desktop sidebar below 760px
and in short landscape, because a later-imported stylesheet overrode it.

## Translations and PWA build log

Stage A (this build):

- **Localisation, finished.** Every user-facing string now lives in the
  `src/shared/i18n.ts` layer (with `src/shared/i18n-extra.ts`,
  `i18n-extra2.ts`, `i18n-extra3.ts` and the `src/shared/catalog.ts`
  id→key maps): bot names, styles and blurbs; lesson titles and text;
  puzzle themes, hints and openings; forum, club, league and vote-chess
  text; tournament formats, states and bracket labels; analysis and
  review; moderation actions; membership plans and settings; errors,
  empty states, buttons and dialogs, including the in-game status line,
  draw/takeback notices and modal buttons in `App.tsx`.
- Hindi, Spanish, Portuguese and French cover the full key set:
  **1,573 English keys; hi 1,573 translated / 0 missing, es 1,570 /
  0 missing, pt 1,567 / 0 missing, fr 1,567 / 0 missing** (the few `es/pt/fr`
  entries counted as "same as English" are proper nouns and chess notation
  such as "Chess960" or "Blitz"). No covered key is English-only in the
  four languages. A test (`tests/i18n.test.ts`) fails if any covered key
  goes missing in any of the four.
- Dates and times inside panels now use the chosen language
  (`formatDate`/`formatTime`/`formatNumber` with the selected language),
  not the browser locale.
- The "Partly translated" note in Settings appears only when a key is
  genuinely missing for the chosen language (`missingKeys(language)`),
  and no longer shows language names in the wrong script. Layout stays
  LTR-safe for a future Arabic/Hebrew; no Arabic/Hebrew text yet.
- **Installable PWA.** `public/manifest.webmanifest` (name "Rook — Chess,
  together", short name "Rook", standalone, start URL `/`, theme
  `#40594b`, 192/512 `any` + maskable icons, 180px Apple touch icon in
  `public/icons/`). `public/sw.js` is a versioned service worker
  (`rook-shell-v5`): it precaches the app shell (page, manifest, icons,
  offline page, Stockfish engine), deletes old caches on activate so a
  new build is never served stale, serves navigations network-first then
  from cache, static files cache-first, and never caches `/api/`.
- **Offline behaviour (honest).** Reloading with no network opens the
  cached app shell with a translated offline line ("You are offline. The
  board and saved pages open; actions that need the server will say so.")
  instead of a browser error; if no shell is cached yet,
  `public/offline.html` shows. Server actions fail with one short line
  ("No network. This action needs the server.") — chess needs the server,
  so games do not pretend to work offline.
- Settings shows an install button only when the browser offers install
  (`beforeinstallprompt`), with a short home-screen instruction.
- New tests: `tests/pwa.test.ts` (6 tests: cache name/version bump,
  `sw.js`↔`pwa.ts` agreement, manifest fields and icon files, offline
  route + text, shell assets on disk, API never cacheable).
  **247 tests pass, 0 fail (26 files). Typecheck and build exit 0.**

Still English (not covered by Stage A): server-written text (error
reasons, moderation reason/summary strings, club/forum user content),
proper nouns (bot names like Pip/Nova chosen by the user-facing copy,
tournament and opening names where they are names), and chess notation.

## Closing build log (Stage D)

- **Opening repertoire and drills.** A player with a claimed profile saves
  up to 20 of their own lines by colour, sees them listed with drill counts
  and best scores, and practises them as server-graded drills
  (`src/app/RepertoirePanel.tsx`, `/api/repertoire…`). The server plays the
  other side from the saved line; three misses stop the drill; progress and
  scores are saved per account. Guests can view the page but must save a
  profile name first. Tests: `tests/repertoire.test.ts` (10).
- **Watch chat and featured display.** Public watched games have a live
  chat stored on the server, rate-limited to one message every second and a
  half, capped at 300 characters, and blocked for muted players through the
  existing moderation tools; private games answer 404. Featured games
  (tournament games, bot games, or a stored rating of 2200+) get a featured
  strip and labels, and title chips (GM/IM/FM) come from stored ratings at
  2600/2400/2200 — titles are never invented. Tests in `tests/watch.test.ts`.
- **Arabic and Hebrew.** Seven languages now: English, Hindi, Spanish,
  Portuguese, French, Arabic, Hebrew — 2,410 keys each, 0 missing. Both new
  languages are right-to-left; the board and pocket bar stay left-to-right
  so squares and coordinates never mirror. Proper names and notation stay
  English in every language. Tests in `tests/i18n.test.ts`.
- **PGN import.** Paste a whole game on the Analysis page and the server
  checks every move before the board loads it (`POST /api/analysis/import`);
  empty, illegal and over-long games are refused. Tests in
  `tests/analysis.test.ts`.
- **Master games.** The 29 master games stay verified excerpts (result `*`):
  their full scores are not in this repo, and moves are never invented to
  finish them. See `docs/needs-work.md`.
- **Checks.** Typecheck exit 0; `bun test tests` 277 pass / 0 fail in 29
  files; build exit 0. Proved in the live preview: the repertoire page with
  a saved line and a played drill move, a public bot game on Watch with
  featured labelling and chat messages sent from the page, and Arabic at
  phone width with the board order unchanged (`staged-repertoire.png`,
  `staged-drill-fixed.png`, `staged-watch-list.png`, `staged-watch-chat.png`,
  `staged-arabic-phone.png`).

## Stage E — real rating system (Glicko-2) + Lichess link

- `src/shared/glicko2.ts`: pure Glicko-2 (rating, deviation, volatility, Illinois algorithm), provisional band (±2×RD when RD > 110), settled at RD ≤ 110. The worker computes every rating server-side; the client never sends one.
- One Glicko-2 rating per pool (bullet/blitz/rapid/daily). Peak, lowest and a `rating_history` row per change feed the profile graph. Old Glicko-1 numbers stay readable (volatility defaults 0.06).
- Rating placement: new accounts start 1500 / RD 350 and play 10 rated games vs fixed-strength bots near the current estimate (default 5+0; 3+2 or 10+0 selectable). Progress shows "n of 10" and resumes. Skip starts at 800/1200/1500/1800/2100 with RD 150, so a wrong pick corrects fast and never yields a settled fake rating.
- Lichess login (authorization code + PKCE, read-only scope, client id `rook-chess-app`): code exchanged server-side, `/api/account` read, username and token kept server-side only. Bullet/blitz/rapid start at the Lichess ratings with RD 130, profile shows a "checked by Lichess" mark, unlink deletes the token. No email stored, nothing posted to Lichess. If Lichess is down or refused, placement still works. Tests mock Lichess (`LICHESS_FETCH` seam).
- Leaderboard lists only settled players (RD ≤ 110) per pool. Placement and link attempts are rate-limited.
- Tests: 294 pass / 0 fail (31 files). Typecheck and build exit 0.

## Stage F: speed (measured before and after)

Full numbers: `docs/perf-before.md`, screenshots `stagef-after-phone.png` / `stagef-after-desktop.png`.

- First-screen JS: before 1,705,659 raw / 413,216 gz → after 376,490 / 114,491 gz (−78 %). Every panel (Analysis, Lessons, Explorer, Bots, Puzzles, Clubs, Watch, …) is now a lazy chunk that loads only when opened. First-screen CSS: 138,273 / 25,905 gz → 74,790 / 16,430 gz.
- Translation tables: only the base tables ship on first load; each language's extra tables load after first paint instead of on first load (the five main languages still share one lazy chunk today — see docs/needs-work.md).
- Stockfish: the 1.87 MB engine is no longer precached by the service worker. It downloads on the first practice or bot game, then stays cached. `src/app/computer.ts` is a separate chunk and keeps one warm worker alive between moves.
- Service worker v6: caches the app shell and static files; a second visit opens from the phone, then fills in live data.
- Board: `Piece` is memoised, the drag rectangle is read once per drag (not per piece per render), pieces use `will-change: transform` GPU transitions.
- Server: public reads cache at the edge with a short life (`/api/bots` 300 s, `/api/lessons` 300 s, `/api/explorer` 60 s, `/api/leaderboard` 30 s); personal endpoints stay `private, no-store`. `GET /api/bots` no longer fires on first load.
- Checks: typecheck exit 0, `bun test tests` 294 pass / 0 fail, build exit 0.

### Stage F close-out (built app, local Chromium, 2026-12-11)

Measured on `dist/client` with a real browser — see `docs/perf-before.md` for the full table.

- Time to board: 358 ms phone (390x844), 325 ms desktop. 15 requests, 0 engine requests on first screen.
- Tap to highlight: phone 66 ms to selected + legal dots, 194 ms to move shown. Desktop 88 ms / 266 ms.
- Engine: load+ready 216–372 ms per difficulty; first move total 818–975 ms (movetime 600). Warm worker reused between moves.
- Service worker: shell has 13 entries, no engine. Engine is cached after the first game. Second visit board: 317 ms phone / 480 ms desktop.
- Per page: each panel loads only its own chunk, 0–3 API calls; slowest endpoint 3–95 ms locally (stub server, so counts are proven, production times are not).
- Fixed here: a guest blank-board crash (`coercePreferences`) and a duplicate `/api/moderation/me` call. Tests: 295 pass / 0 fail (was 294). Build total 3,962,037 B (was 3,945,059 B); first-load JS fell 78 %.
- Still open in production: confirm `Content-Encoding: gzip` on `/api/*` and the `Cache-Control` values listed above after deploy. Exact checks are in `docs/needs-work.md`.


## How to deploy (rook-chess, workers.dev)

Live address (planned, not yet deployed): `https://rook-chess.sy3089682.workers.dev`
Repository: https://github.com/kakarot700/rook-chess (branch `main`)

`wrangler.jsonc` is set for this deploy: app name `rook-chess`,
`workers_dev: true`, D1 database `rook-chess`
(`730c94ec-5859-4884-95d4-382efc5e58ef`), and
`APP_ORIGIN=https://rook-chess.sy3089682.workers.dev`. The free
`FREEBUFF_CLIENT_ID` / `FREEBUFF_ISSUER` values are left unset.

Deploy, in order:

```sh
bun install
bun run typecheck
bun test tests
bun run build
# Apply migrations to the D1 database (same schema the worker creates on first request):
npx wrangler d1 execute rook-chess --remote --file=migrations/0001_initial_schema.sql
npx wrangler deploy
```

A `CLOUDFLARE_API_TOKEN` (or a logged-in `wrangler login`) with Workers Scripts
and D1 permissions for the account that owns `rook-chess` is required. Until
that deploy runs, the app is not live at the address above; there is no
separate production worker to fall back on.

## What a visitor gets on the live site

Without `FREEBUFF_CLIENT_ID` / `FREEBUFF_ISSUER`, sign-in answers 503 and the
closed parts stay closed: rated quick match (it needs a signed-in account),
signing in / resuming an account on another device, the Lichess account link,
and member admin actions that need a signed-in moderator. Visitors can still
play as guests: casual and bot games, puzzles, lessons, the opening explorer,
tournaments, clubs, forums, watch, and the offline Stockfish practice board.
Claimed guest profiles keep puzzle progress in this browser.

## Stage G status (2026-12-11)

- Git: local history is clean on `main`-style history; generated Stockfish
  files (`src/worker/stockfish-glue.js`, `stockfish-wasm.js`,
  `stockfish-lite.wasm`) are gitignored and regenerated by
  `bun run build`. `.gitignore` also keeps out `node_modules`, `dist`,
  `.dev.vars`, `.env`, `.wrangler`, backups and token/secret files.
- Config: `wrangler.jsonc` points at the real D1 id and the workers.dev
  address above; Freebuff sign-in values are unset by design.
- Database: migration `migrations/0001_initial_schema.sql` was applied to D1
  `rook-chess`; 56 tables, indexes included, were verified present.
- Deploy: not run. Wrangler in this environment printed: `In a
  non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN
  environment variable for wrangler to work.` No token was written to any file.
- GitHub push: not completed from this shell (no `gh` CLI and no stored
  credential). The local commits are ready to push to
  https://github.com/kakarot700/rook-chess on `main`.
- Live proof (homepage at phone/desktop sizes, public API headers, a write,
  console-error check, first-load measure): not run, because there is no live
  address yet. Stage F numbers below remain the last measured baseline.
