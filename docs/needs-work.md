# Audit — what is real, what is partial, what is not built

Checked on 11 Dec 2026 against the code and the automated tests (277 tests in 29 files). “Real and tested” means there are passing automated tests in
`tests/`. “Partial” means it exists but with a clear limit. “Not built” means
the code does not do it today.

## Accounts

- **Real and tested.** Guest sessions, claimed profiles, Freebuff sign-in
  plumbing, settings per account, profile pages, follows, friends, blocks.
  Tests: `profile.test.ts` (7), `social.test.ts` (5), `settings.test.ts` (5).
- **Partial.** Sign-in needs a Freebuff client id and issuer. Without them the
  app answers 503 (“Sign in with Freebuff has not been enabled for this
  preview.”) and every guest is a guest. There is no password sign-up of our
  own.
- **Not built.** Email sign-up or sign-in, password reset, account deletion,
  two-factor sign-in, linking an existing guest account to a named account
  after sign-in.

## Play

- **Real and tested.** Live games, quick match, invites by code, daily games,
  variants, clocks, resign, draw offers, takebacks, rematches, game chat,
  history and PGN export. Tests: `game.test.ts` (15), `game-actions.test.ts`
  (5), `variants.test.ts` (16), `features.test.ts` (12).
- **Partial.** Move times are stored per half-move, so review data for old
  games has no times. Realtime uses a ticket and falls back to polling when
  the Durable Object is not available.
- **Not built.** Playing a rated game without a signed-in account is blocked
  by design (403 “Sign in to play rated games.”). There is no premove
  indicator, no offline play against a person, and no board editor.

## Puzzles

- **Real and tested.** Puzzle service, hints, solutions, ratings, Puzzle Rush
  with daily limits. Tests: `puzzles.test.ts` (30).
- **Real and tested.** A 542-puzzle library across 14 themes (mate in 1/2,
  back rank, fork, pin, skewer, discovered attack, double check, deflection,
  removing the defender, promotion, stalemate trick, king and pawn, rook
  endings), each theme with easy, medium and hard entries, server-graded with
  theme/difficulty fetch, rating-following next puzzle, per-theme progress
  (solved/total, best streak) and Puzzle Rush drawing from the library.
  Tests: `puzzle-library.test.ts` (3, engine margin for every puzzle).
- **Not built.** Puzzle battles, blindfold puzzles, and user-made puzzles.

## Lessons

- **Real and tested.** Guided lessons with steps, hints, solutions and move
  checks. Tests: `features.test.ts` (12).
- **Real and tested.** 29 lessons in 5 ordered chapters (piece moves and
  values 6, basic mates 7, tactics 7, opening ideas 4, endgame basics 5), each with explanation
  steps and server-graded drills, chapter progress, done marks and a
  continue-where-you-left-off entry. Progress is saved per account.
- **Not built.** Video lessons and interactive quizzes inside a lesson.

## Analysis

- **Real and tested.** Position analysis, game review, engine lines, accuracy
  and move classes. Tests: `analysis.test.ts` (7), `review.test.ts` (6),
  `engine.test.ts` (13).
- **Partial.** The in-worker engine search is shallow. A position limit and a
  paid daily quota cap deep analysis.
- **Built (Stage D).** PGN import on the Analysis page: paste a whole game
  and the server checks every move with the site engine before the board
  loads it (`POST /api/analysis/import`, rejects empty, illegal and over-long
  games; a FEN header sets the start position).
- **Not built.** Uploading a game file from disk, tablebase play, and
  analysis sharing links. (PGN is pasted as text, not read from a file.)

## Bots

- **Real and tested.** Twelve server bots from 500 to 2400, opening book,
  style and rating range, games against you. Tests: `bots.test.ts` (17),
  `stockfish.test.ts` (4).
- **Partial.** Bot games are casual and never rated. The offline practice
  engine runs in the browser and is weaker than the server engine setting.
- **Not built.** Rated bot games, custom bots, bot tournaments and bot chat.

## Tournaments

- **Real and tested.** Arena and Swiss tournaments, joining, pairings,
  standings, rated tournament games. Tests: `tournaments.test.ts` (20).
- **Partial.** Tournaments are created by the worker seed and by moderators;
  there is no public tournament calendar or organiser tool.
- **Not built.** Team tournaments, broadcast boards, and prize or title
  handling.

## Openings

- **Real and tested.** A built-in opening book names the opening of a game and
  guides bot moves. Tests: `features.test.ts` (12).
- **Real and tested (Stage C).** An opening explorer page
  (`src/app/ExplorerPanel.tsx`, sidebar + phone More sheet + link from
  Analysis) walks the tree by move: every node shows the board position (FEN),
  the book name and idea, and white/draw/black result rates computed on the
  server from 29 master games (`src/shared/masters.ts`, `GET /api/explorer`).
  Each opening lists its master games with a step-through replay
  (`GET /api/explorer/games/:id`); games are labelled excerpts where only the
  verified opening prefix is in this copy. From the explorer you can open the
  position in Analysis or start a practice game from it. Tests:
  `explorer.test.ts` (9, every master game replay-checked with chess.js).
- **Partial.** Result rates come from the 29 bundled master games, so deep
  book-only lines show no games yet, and master games are verified opening
  excerpts rather than full scores (see the master-games note below).
- **Built (Stage D).** A personal opening repertoire and opening drills: a
  signed-in (claimed-profile) player saves up to 20 of their own lines by
  colour, sees them listed with drill counts and best scores, and practises
  them as server-graded drills — the server plays the other side from the
  saved line, three misses stop the drill, and the score and progress are
  saved per account. Guests can view the page but saving asks for a profile
  name first. Tests: `repertoire.test.ts` (10).

## Community

- **Real and tested.** Forums, clubs, club posts, club leagues, vote chess,
  messages, blocking, reporting, notifications. Tests: `forums.test.ts` (5),
  `clubs.test.ts` (6), `league-vote.test.ts` (6), `messages.test.ts` (4).
- **Partial.** Club leagues and vote games are club-internal tools. Message
  reports go to the moderation queue. Forum and club error lines now carry a
  retry button (Stage C); club detail “not found” retries the load.
- **Built (Stage C).** Server-side forum search (`GET /api/forums?q=…`
  matches title, body and author, combined with the category filter), with a
  translated “no matches” empty state and a clear-search button.
- **Not built.** Private club games against other clubs outside the league
  tool, and group chat.

## Watch

- **Real and tested.** Live game list, watching a game, replay stepping,
  archive. Tests: `watch.test.ts` (6).
- **Built (Stage C).** The archive can be filtered server-side by player,
  variant, result (white wins / black wins / draws) and rated-or-casual
  (`GET /api/watch/archive?…`), with a clear-filters control and an empty
  state that says the filters are on. The viewer’s “back” button is translated.
- **Partial.** Watch lists only public games made recently.
- **Built (Stage D).** Live chat on a watched public game: messages are
  stored on the server, polled a few times a second, rate-limited to one
  message every second and a half, capped at 300 characters, and blocked for
  muted players by the existing moderation tools. Private games answer 404,
  as the watch view itself does. Featured/titled display: the page marks
  featured games (tournament games, bot games, or either player’s stored
  rating at 2200 or above) with a featured strip and a BOT tag, and shows a
  title chip (GM/IM/FM) next to a player whose stored rating reaches 2600,
  2400 or 2200. Titles come from stored ratings only — this app has no title
  column, so no title is invented. Tests: `watch.test.ts` (10, chat and
  featured labels included).
- **Not built.** Following a player’s games live as a subscription, and real
  broadcast production (commentary streams, multiple boards side by side).

## Memberships

- **Real and tested.** Free, Gold and Diamond plans, quotas, receipts, cancel
  and renew dates, test checkout. Tests: `membership.test.ts` (12).
- **Partial.** Checkout is a test page. No card is read and no money moves.
  See `src/worker/checkout.ts` for the provider steps.
- **Not built.** A real payment provider (for example Stripe), webhooks for
  refunds and failed payments, trials, and family plans.

## Moderation

- **Real and tested.** Fair-play flags from stored games, report queue, cases,
  warn, mute, restrict rated play, close, one appeal per action, accepted
  appeals lift the action, audit log. Tests: `fairplay.test.ts` (9),
  `moderation.test.ts` (8).
- **Partial.** Flags are heuristic scores, not proof. Move-time rules cannot
  see premoves or a second screen. The first claimed account becomes the
  moderator.
- **Not built.** Automatic action on a flag, linking accounts by IP or
  device, a moderator console for editing or deleting messages, appeal
  deadlines, and a public fair-play policy page.

## Phone

- **Real and tested.** Bottom tab bar with a More sheet, board sized to the
  viewport, move list as a bottom sheet, tap to move, large promotion picker,
  one column, no sideways scroll. Checked at 360x640, 390x844, 430x932,
  844x390 and 1280x800.
- **Partial.** Landscape phone rules only apply under 540px high. Some old
  desktop rules still size the sidebar; see the audit note in the README.
- **Built (Stage A).** Versioned service worker (`rook-shell-v5`), a
  home-screen manifest with 192/512 any+maskable icons and a 180px Apple
  touch icon, an install prompt in Settings shown only when the browser
  offers it, and an honest offline shell: reload offline opens the cached
  app with a translated offline line; server actions say they need the
  server. Tests: `pwa.test.ts` (6). Chess needs the server, so live games
  do not work offline.

## Languages

- **Real and tested.** One translation layer. English is the source. Hindi,
  Spanish, Portuguese and French cover the navigation, titles, new game
  labels, board controls, the picker and the upgrade words. Auto follows the
  browser language. The choice is saved per account and in the browser for
  guests. Dates, times and numbers use the chosen language. Tests:
  `i18n.test.ts` (14). The Stage C explorer/watch/forum labels are translated
  the same way (`src/shared/i18n-extra5.ts`); opening names and master-game
  notes stay English, with one plain line on the explorer page saying so.
- **Built (Stage A).** All panel text is translated: bot names/descriptions,
  lessons, puzzle themes/hints, forums, clubs, leagues, vote chess,
  tournaments, analysis, moderation, membership, settings, errors and empty
  states. 1,573 English keys; hi/es/pt/fr have 0 missing (a few identical
  strings are proper nouns/notation). Dates inside panels use the chosen
  language. The "Partly translated" note shows only when a key is genuinely
  missing. Still English: server-written payload text and user content.
- **Built (Stage D).** Arabic and Hebrew are in the picker beside English,
  Hindi, Spanish, Portuguese and French — 2,410 keys in every language,
  0 missing. Both are right-to-left: the document direction flips, the
  sidebar and panel layouts use logical CSS, and the board and pocket bar
  pin their direction so squares and coordinates never mirror. Proper names
  (opening names, bot names, board-theme names, pure notation) stay in
  English, as they already did in the other languages. Checked on a
  phone-width screen: no sideways overflow, tabs and the More sheet work,
  the board order is unchanged. Tests: `i18n.test.ts` (Arabic/Hebrew
  coverage, RTL flags, auto-detect, sample labels).
- **Not built.** Any other language, and per-language plural text in the UI
  beyond the helper. The word-by-word Arabic/Hebrew dictionary translation
  is a coverage pass, not a native-speaker polish; a few short labels are
  plain and some like “Time control” keep an English word.

## Hosting

- **Real and tested.** One Cloudflare Worker serves the API and the built
  front end. D1 holds the data. The realtime Durable Object is optional and
  the app polls when it is missing. The worker config is `wrangler.jsonc`.
- **Partial.** The preview keeps the Freebuff auth client and the realtime
  binding unset, so sign-in answers 503 and realtime is off. The D1 database
  id in `wrangler.jsonc` is a placeholder and must be replaced before deploy.
- **Master games stay excerpts (Stage D, plainly).** The 29 master games in
  `src/shared/masters.ts` hold only the verified legal opening prefix of each
  named game, flagged `excerpt: true` with result `*`. The full scores are
  not in this repository, and the repo cannot reconstruct them — earlier
  attempts to extend them from memory produced illegal mid-game moves, so
  the prefixes were trimmed to the longest legal run instead of inventing
  moves. If complete legal PGNs for these games are ever supplied, they
  replace the prefixes move for move and the excerpt flags come off; until
  then the excerpts stay, honestly labelled in the explorer.
- **Built (Stage C).** A written deploy checklist in the README (D1 database,
  first-request schema creation, secrets, `APP_ORIGIN`, service-worker
  version bump in both files, CI, deploy, smoke), a local backup/export
  script (`bun run backup` → `backups/*.json` + `*.sql`, restore with
  `wrangler d1 execute --local --file`), and CI config
  (`.github/workflows/ci.yml` runs typecheck, tests and build on push).
- **Not built.** Any deploy was made, and there is no staging environment.
  Production backup/restore still needs the Cloudflare dashboard export or
  `wrangler d1 export --remote` by whoever holds the account.

## Stage E — done

- [x] Glicko-2 pure module, one rating per pool, peak/lowest, history row per change, old numbers readable.
- [x] Provisional band (RD > 110), settled leaderboard filter (RD ≤ 110).
- [x] Placement: 1500/RD 350 start, 10 bot games near estimate, 5+0 default (3+2, 10+0), progress with resume, calibrated after 10; skip band RD 150.
- [x] Lichess PKCE login, server-side token/username only, RD 130 seeding, checked-by mark, unlink deletes token, no email, nothing posted; placement fallback if Lichess is down; mocked in tests.
- [x] Server-only rating computation; placement and link attempts rate-limited.
- [x] Checks: typecheck 0, 295 tests pass / 0 fail, build 0 (294 before close-out; one test added for the guest settings crash). Live preview screenshots taken (calibration game, placement screen, profile graph, leaderboard). Not checkable live: Lichess callback (no preview network) and signed-in rated play (preview sign-in disabled).

## Stage F leftovers (speed)

- [ ] Bottleneck: first-screen JS is now 376 KB raw / 114 KB gz; the biggest remaining pieces inside it are React + the board/game code. Further gains need route-level code splitting inside App.tsx (big file) or a lighter framework — not done, risk > gain now.
- [ ] The i18n English extra tables are one lazy chunk (646 KB raw / 150 KB gz) shared by five languages (`i18n-extra5`/`i18n-extra7` chunking by Rolldown). A non-English player downloads extras for every language in that chunk. Fix when touching translations again: split extra files per language.
- [x] `moderation/me` fetched twice on first load (App + ModerationBanner). Fixed at close-out: one fetch in App, state passed to the banner. Built-app first load now has 6 API calls, `moderation/me` once.
- [x] Tap latency measured on the built app with real input events (local Chromium): phone 66 ms to selected + legal dots, 194 ms to move shown; desktop 88 ms / 266 ms. Single runs on a VM — treat as relative, not phone-hardware numbers.
- [ ] Server compression relies on Cloudflare edge defaults. Verify on the live deploy: `curl -si -H 'Accept-Encoding: gzip' https://YOUR-DOMAIN/api/bots` must show `content-encoding: gzip`; the same URL must show `cache-control: public, max-age=300` (bots/lessons), `max-age=60` for `/api/explorer`, `max-age=30` for `/api/leaderboard`. If gzip is absent, add a tested compress step (worker `hono/compress` broke JSON parsing in preview, so it was removed).
- [x] Built-app numbers now measured locally (close-out): board 358 ms phone / 325 ms desktop, 15 requests, 0 engine requests. Production numbers still need a re-measure on the real deploy before quoting page-load times to players.
- [ ] First-screen JS still sends the English i18n extra tables after first paint (i18n-extra5 646,104 B raw / 149,563 gz + i18n-extra7 313,325 / 73,280 gz, shared across five languages). A non-English player downloads extras for every language in that chunk until the tables are split per language.
- [ ] Engine first reply in a practice game costs ~1.3–1.5 s cold (phone 1,548 ms, desktop 1,258 ms from tap to engine move). The 600 ms search is the floor; the rest is the 1.87 MB wasm load. Later replies reuse the warm worker.


## Stage G — done locally, deploy still open (2026-12-11)

- [x] Git: clean local history; `.gitignore` keeps out `node_modules`, `dist`,
  `.dev.vars`, `.env`, `.wrangler`, backups and token/secret files. Generated
  Stockfish glue/wasm files are ignored and rebuilt by `bun run build`.
- [x] Config: `wrangler.jsonc` uses D1
  `730c94ec-5859-4884-95d4-382efc5e58ef`, app name `rook-chess`, and
  `APP_ORIGIN=https://rook-chess.sy3089682.workers.dev`. Freebuff sign-in
  values left unset on purpose.
- [x] Database: `migrations/0001_initial_schema.sql` applied to D1
  `rook-chess`; 56 tables verified with a count query.
- [ ] Deploy: not run. Wrangler printed: `In a non-interactive environment,
  it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for
  wrangler to work.` Fix: set `CLOUDFLARE_API_TOKEN` (Workers Scripts + D1
  permissions) in the environment, then run `npx wrangler deploy`.
- [ ] GitHub push: not completed from this shell (no `gh`, no stored
  credential). Push the local commits to
  https://github.com/kakarot700/rook-chess on `main` with a signed-in client.
- [ ] Live proof: home page at 390x844 and 1280x800, `/api/bots` gzip and
  cache-control headers, one public API write, console-error check, and a
  first-load measure against Stage F (board 358/325 ms). All wait for the
  first successful deploy.
- [ ] Closed without Freebuff sign-in values: rated quick match, account
  resume on another device, Lichess linking, signed-in moderator admin
  actions. Guests can still play casual and bot games, puzzles, lessons,
  explorer, tournaments, clubs, forums and watch.

## Stage H — frontend redesign + theme picker (done locally)

- [x] Design-token layer: CSS variables for colour, spacing, radius, type
  scale and shadows in `src/styles.css`, applied to the shell and the theme
  picker. Six app themes (Paper, Snow light; Midnight, Forest, Slate,
  Obsidian dark) plus a "follow my phone" system option.
- [x] Theme picker (`src/app/ThemePicker.tsx`) opened from Settings and the
  top bar, with live preview of a mini board, sample buttons and text.
- [x] App theme stored per account via `appTheme` in `player_settings`
  (migrated with a default) and in `localStorage` for guests; survives
  reload and works on phone. Old saved rows normalise to the default.
- [x] Board colour sets (5) and piece styles (4) kept and selectable.
- [x] Accessibility: visible focus rings (`:focus-visible`), keyboard-usable
  radiogroup chips, readable contrast in all six themes.
- [x] Tests: `tests/theme.test.ts` (theme storage helpers), settings API
  appTheme round-trip in `tests/settings.test.ts`. Typecheck 0, 301 tests
  pass, build 0.
- [ ] Full visual pass over every panel to consume the new tokens (panels
  still use their own colour rules; the shell and picker use tokens). Deeper
  redesign can follow without breaking the theme contract.
