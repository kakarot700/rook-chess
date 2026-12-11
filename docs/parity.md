# Parity notes

This file tracks what Rook has from the Chess.com feature list, with the code
that proves each row. It is a snapshot, not a contract: Chess.com ships changes
weekly.

## Surface table

| Surface | Where it lives | Status |
| --- | --- | --- |
| Live chess, clocks, replay, PGN export | `src/shared/game.ts`, `src/app/Board.tsx`, `/api/games/:id/:action` | Real |
| Rated play, Glicko pools, leaderboard | `src/shared/rating.ts`, `/api/queue`, `/api/leaderboard` | Real |
| Puzzles, Daily Puzzle, Puzzle Rush, lessons | `src/shared/puzzles.ts`, `src/shared/lessons.ts`, `/api/puzzles`, `/api/puzzle-rush/run`, `/api/lessons` | Real, server-graded |
| Game review and analysis board | `src/shared/review.ts`, `src/shared/engine.ts`, `/api/games/:id/analyze`, `/api/analysis/position` | Real, stored report |
| Bots and the difficulty ladder | `src/shared/bot.ts`, `src/worker/stockfish.ts`, `/api/bots` | Real, Stockfish 19 Lite in the worker |
| Tournaments | `src/shared/tournaments.ts`, `src/app/TournamentsPanel.tsx` | Real (Arena, Swiss, knockout) |
| Profiles, social, messages, forums, clubs | `src/shared/profile.ts`, `src/app/*Panel.tsx`, `/api/profiles`, `/api/messages`, `/api/forums`, `/api/clubs` | Real |
| Settings, themes, piece sets | `src/shared/settings.ts`, `src/app/SettingsPanel.tsx`, `/api/settings` | Real |
| **Memberships and premium plans** | `src/shared/plans.ts`, `src/shared/membership.ts`, `src/worker/membership-routes.ts`, `src/worker/checkout.ts`, `src/app/UpgradePanel.tsx`, `/api/membership*` | **Real rules, test-mode payments** |
| **Fair play and moderation** | `src/shared/fairplay.ts`, `src/shared/moderation.ts`, `src/worker/fairplay-routes.ts`, `src/worker/moderation-routes.ts`, `src/app/ModerationPanel.tsx`, `/api/moderation/*` | **Real signals, heuristic** |
| **Phone layout and languages** | `src/app/phone.css`, `src/app/MobileTabs.tsx`, `src/shared/i18n.ts`, `src/app/i18n.tsx`, `src/app/LanguagePicker.tsx`, `src/app/i18n.css`, `src/worker/i18n-routes.ts`, `player_languages`, `/api/language` | **Shipped this pass**; bottom tab bar and move sheet on phones, five languages for the covered keys, English fallback with a note in Settings |
| Payments with a real provider | Not built: `createCheckout` returns a local test checkout | Absent (seam only) |
| Broadcasts, ChessTV, news, blogs, native apps | No route, table or panel | Absent |

## Memberships build log

The app now has three plans, defined once in `src/shared/plans.ts`:

| Plan | Price | Badge | Limits |
| --- | --- | --- | --- |
| Free | US$0 | none | 2 game analyses a day, 3 Puzzle Rush runs a day, 8 lesson pages a day, no deep review, no premium board |
| Gold | US$5 a month | Gold | unlimited analysis, deep review, 25 Puzzle Rush runs a day, no lesson page limit, Royal Gold board and Marble pieces |
| Diamond | US$10 a month | Diamond | everything Gold gives, with no daily limits |

Rules are enforced in the worker, not only hidden in the page:

- `src/shared/membership.ts` turns a tier into one entitlements object, so a
  limit is checked in one place. A Free account that calls a premium endpoint
  directly gets `403` with a short message that names Upgrade.
- Daily counters live in `membership_usage`, keyed by the IST date
  (`istDay()`), so they reset at midnight in India.
- The membership row (`tier`, `status`, `started_at`, `renews_at`,
  `canceled_at`) sits in D1 with `membership_audit` rows for every paid and
  cancel action, and `membership_orders` holds the receipts.
- Badges come from `badgesFor()` in the worker and are attached to profile,
  message and forum payloads, so the page cannot fake a badge.
- The stored premium board or pieces fall back to the default once the plan
  ends.

Checkout without a provider: `POST /api/membership/orders` creates an order and
`createCheckout(plan, account, orderId)` in `src/worker/checkout.ts` returns
`/upgrade?order=<id>`. That page shows the plan, the price and the period, and
**Pay with test card**. In test mode the order completes and the membership is
set, and both the page and the receipt say `Test payment — no money is charged.`

To make payments real, replace the body of `createCheckout` and add a webhook
route. The comment above `createCheckout` lists the exact steps: create the
provider session, store the session and subscription ids, confirm through a
signed `checkout.session.completed` / `invoice.paid` webhook, handle
`customer.subscription.updated`, `customer.subscription.deleted`,
`charge.refunded` and `invoice.payment_failed`, and keep the test path behind a
flag. No card data is stored in this build.

### What was verified

In the running preview, as a claimed Free account:

- Two game reviews were allowed; the third returned
  `You have used your 2 game analyses for today on the Free plan. Open Upgrade for more.`,
  and the review panel showed the same words with **Open Upgrade**.
- `royal` and `marble` were refused with `403` in `POST /api/settings`, and
  `?depth=4` was refused as a Gold feature.
- The Upgrade page listed the three plans and the usage block; **Choose Gold**
  opened a checkout with the plan, `US$5`, `1 month` and the test-payment line;
  **Pay with test card** set Gold, `Renews on Jan 9, 2027`, and wrote a receipt.
- A Diamond account's message and forum post showed the **Diamond** chip in the
  Messages list, the thread header and the topic; the Free account's post had
  no chip.
- The Play board used the gold `theme-4` squares and the marble pieces.
- **Cancel plan** went straight back to Free (`status: canceled`, receipt kept,
  `409` on a second cancel), the badge disappeared and the premium tiles locked
  again with `The Royal Gold board is a Gold feature. Choose a plan to use it.`
- At 390×844 the Upgrade page is one readable column with no cut text.

`tests/membership.test.ts` holds 12 tests: plan lookup and prices, entitlements
per tier, the IST day boundary, the daily analysis limit and its date reset, the
server `403` for the premium board and deep review, order creation and test-mode
completion, the badge only for paid tiers, cancel back to Free with the receipts
kept, the daily rush limit, and the stored premium look falling back after a
cancel. The full suite is 210 tests in 22 files.

## Fair play build log

Signals come from stored games and are computed in `src/shared/fairplay.ts` as
pure functions:

| Signal | What it measures | Points (max) |
| --- | --- | --- |
| Move time | Share of moves under 1 s, plus the longest run of instant moves while 20+ pieces stay on the board | 30 + 12 |
| Engine agreement | Share of graded moves that were the engine's first choice, compared with `expectedTopShare(rating)` (35% at 500, about 78% at 2400) | 32 |
| Accuracy vs rating | Review accuracy against `expectedAccuracy(rating)` for the same rating | 16 |
| Short wins | Wins in at most 40 plies against opponents rated 150+ higher, in the last 7 days | 24 |

They add into a 0–100 score, with one plain sentence per signal. Bands are
`low` (<30), `watch` (30–59) and `high` (≥60). Only bands above low create a
`fairplay_flags` row, one per game per player. The panel repeats that a flag is
a signal from stored games, not proof.

Game move times are now stored per half-move in the game state (`times`), which
is what the move-time signal reads. Older games and daily games have no list and
the signal is skipped for them.

Moderation runs on `moderation_actions`, `moderation_appeals`, `moderation_audit`
and `moderation_cases`, with a `role` column on `player_profiles`. Actions are
warn, mute (1–168 h), restrict rated play (1–30 days) and close with no action.
A mute blocks forum topics, forum replies, club posts and direct messages; a
restriction blocks `POST /api/games` with `rated` and `POST /api/quickmatch`
with `rated`. Every blocked call answers 403 with the reason, the end time and
the appeal path. One appeal per action (the table has `UNIQUE(action_id)`), and
an accepted appeal lifts the action and writes an audit row.

The moderator role is granted by the first claimed account that opens the page
(`POST /api/moderation/claim`), by `MODERATOR_USERNAMES`, or by an existing
moderator through `POST /api/moderation/role`. All moderator routes answer
`403 Moderators only.` for anyone else.

What was checked in the preview: a 14-ply game played in about 10 ms per move
produced two flags at 42/100 with both move-time reasons; the report case showed
the reporter's note and the target history; a 24-hour mute was saved; the muted
account saw the banner on Play and Forums, was refused a new topic, sent one
appeal, the moderator accepted it, the banner cleared and the topic was created;
the audit log showed the mute and the accepted appeal. The Moderation page was
checked at 390×844 and stacks to one column.

What is only a heuristic: the score and the bands. Engine agreement is measured
with the site engine at a shallow depth, move times do not know about premoves,
tables or a player reading a second screen, and short wins can be a genuine
streak. Nothing here claims engine detection. Accounts are not linked across
IPs or devices, there is no automated action on a flag, no appeal deadline, no
moderator console for editing or deleting messages, and no public fair-play
policy page.

## Phone layout and languages build log

`src/app/phone.css` holds the phone rules. Below 760px the horizontal icon
strip is hidden and `src/app/MobileTabs.tsx` shows a bottom tab bar: Play,
Puzzles, Learn, Community and More, with icons, short labels and safe-area
padding. **More** opens a bottom sheet with every other page. The desktop
sidebar is unchanged above 760px.

The board is sized to the viewport width and centred. Player names, clocks and
captured pieces sit above and below the board. In a live game the move list is
a bottom sheet opened from the board footer and closed by tapping the dimmed
area behind it. Board controls are at least 44px. Tap to move is first
(tap piece, tap square); drag also works. The promotion picker is a large
overlay at the bottom with buttons at least 68px high. Panels are full width,
tables stack into cards, modals open as bottom sheets, and form fields use at
least 16px text so the phone does not zoom when the keyboard opens. Safe areas
are respected at the top and bottom. In landscape on a phone
(under 540px high) the sidebar is hidden, the board is on the left and the
moves stay on the right.

Checked at 360x640, 390x844, 430x932, 844x390 and 1280x800 in the preview: no
page is wider than the viewport on Play, Puzzles, Learn, Community, Settings
or Upgrade. At 390x844 a bot game was started, `e4` was played by tap, the bot
answered, and the move sheet opened showing both moves.

**Languages.** `src/shared/i18n.ts` is the one place with every covered UI
string. English is the source. Hindi, Spanish, Portuguese and French are fully
translated for those keys: navigation and tab bar, page titles and subtitles,
new game labels, board controls, the language picker and the upgrade words.
Times, dates, clocks and numbers use the chosen language
(`Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.PluralRules`). The
`<html lang>` attribute follows the choice. The Settings picker
(`src/app/LanguagePicker.tsx`) offers Auto plus each language by its own name.
The choice is stored per account in `player_languages`
(`GET`/`POST /api/language`) and in the browser for guests.

A missing key falls back to English. Settings then shows a small
`Partly translated` note. Spacing uses logical properties, so a right-to-left
language can be added later without a rewrite. Arabic and Hebrew are not in
this stage.

What is still missing on this surface: most strings inside the panels (bot
descriptions, lesson text, forum and club text, tournament and analysis labels,
moderation text) are still English. Dates inside panels still use the browser
locale in a few places. There is no per-language plural text in the UI beyond
the helper, no name transliteration, and no right-to-left language yet.

## Translations and PWA build log

Stage A adds the finished localisation layer and the installable PWA.

- **Localisation complete for hi/es/pt/fr.** 1,573 English keys in
  `src/shared/i18n.ts` (+ `i18n-extra*.ts`, `catalog.ts` id→key maps).
  Coverage: hi 1,573/1,573, es 1,570, pt 1,567, fr 1,567 translated with
  0 missing in each (remaining identical strings are proper nouns /
  notation). Bots, lessons, puzzles (themes/hints), forums, clubs,
  leagues, vote chess, tournaments, analysis/review, challenges, friends,
  messages, moderation, membership, settings, leaderboard, watch, profile
  and the main play shell (status line, notices, dialogs) all read from
  the layer. Panel dates/times use the chosen language. The "Partly
  translated" note only shows when `missingKeys(language)` is non-empty.
  `tests/i18n.test.ts` fails if any covered key is missing in any of the
  four languages.
- **PWA.** Manifest (`public/manifest.webmanifest`): name, short name,
  standalone, `/` start, theme `#40594b`, 192/512 any + maskable icons,
  180 Apple touch icon. Versioned service worker `rook-shell-v5`
  (`public/sw.js`, mirrored in `src/shared/pwa.ts`, agreement tested):
  precaches the shell, clears old caches on activate, network-first
  navigations, cache-first statics, never caches `/api/`.
- **Offline.** Reload offline → cached app shell + translated offline
  line in the app ("Hors ligne…" in French, etc.), or `offline.html`
  when nothing is cached. Server actions show one short line
  ("No network. This action needs the server."). Verified in the browser:
  offline reload opens the shell, back online actions work again.
- Settings install prompt only when the browser offers it, with a short
  home-screen instruction.
- Checks: `bun run typecheck` exit 0, `bun test tests` **247 pass / 0 fail
  (26 files)**, `bun run build` exit 0.
- Still English: server-written payload text (reasons, summaries, user
  content), proper nouns, chess notation. No Arabic/Hebrew text yet;
  layout remains RTL-safe (all `dir=ltr`, `isRtl` guards in place).


## Puzzles and lessons build log

Stage B (11 Dec 2026) replaced the 31-puzzle bank and 6-lesson starter set
with verified libraries. Content lives in new files; grading stayed on the
server exactly as before (the client never receives a solution up front).

**Puzzles: 542 total.** Files: `src/shared/puzzles/mates.ts` (294),
`tactics.ts` (196), `endgames.ts` (52), loaded by `src/shared/puzzles/index.ts`
and merged into `PUZZLES` in `src/shared/puzzles.ts`. Eleven legacy puzzles
that failed the engine check (two mating moves, or margin under 150cp) were
dropped and replaced by verified equivalents; their ids were retired, and
the lessons/tests that referenced them now use verified library ids
(`promotion-a8` → `promote-the-pawn-2`, `skewer-king-queen` →
`skewer-the-queen-2`, `bishop-pin-win` → `attack-the-pinned-knight`, etc.).
During generation 1,362 further candidates were dropped for failing
verification (recorded in the scratch dropped list before cleanup).

| Theme | Total | Easy (<1000) | Medium (1000-1499) | Hard (>=1500) |
|---|---|---|---|---|
| mate in 1 | 289 | 119 | 66 | 104 |
| mate in 2 | 17 | 5 | 5 | 7 |
| back rank | 54 | 21 | 27 | 6 |
| fork | 58 | 18 | 21 | 19 |
| pin | 20 | 7 | 6 | 7 |
| skewer | 10 | 3 | 3 | 4 |
| discovered attack | 42 | 14 | 14 | 14 |
| double check | 40 | 13 | 13 | 14 |
| deflection | 26 | 9 | 8 | 9 |
| removing the defender | 28 | 11 | 8 | 9 |
| promotion | 16 | 5 | 5 | 6 |
| stalemate trick | 36 | 12 | 12 | 12 |
| king and pawn | 24 | 8 | 8 | 8 |
| rook endings | 12 | 4 | 4 | 4 |

`tests/puzzle-library.test.ts` proves every item: legal FEN, legal solution
and opponent replies, and the site engine at depth 3 confirms the first
solution move beats the best wrong move by at least 150cp (mate-in-1/mate-in-2
must be the unique mating first move). The test prints `BAD PUZZLE <id>` and
fails on the first bad puzzle.

Server additions (additive only): `GET /api/puzzles` now also returns
`themeProgress` (per theme: total, solved, best streak); theme+difficulty
fetch and the rating-following next puzzle are the existing routes.
`GET /api/lessons` now also returns `chapters` and `continueAt`.
Puzzle Rush draws its queue from the full 542-puzzle library.

**Lessons: 29.** Files: `src/shared/lessons/course.ts`, merged into
`LESSONS` in `src/shared/lessons.ts` (the legacy `back-rank` lesson is kept
first). Chapters: piece moves and values (6), basic mates (7 including the legacy
`back-rank` lesson), tactics (7), opening ideas (4), endgame basics (5
including the legacy `promotion` lesson) — 6+7+7+4+5 = 29 lessons. Each lesson has explanation steps and
server-graded drills; the panel shows chapter progress, done/in-progress
marks and a continue entry. New UI labels are in `src/shared/i18n-extra4.ts`
for Hindi, Spanish, Portuguese and French; puzzle and lesson content itself
stays English and both pages say so in one line.

## Opening explorer build log (Stage C)

- **Page.** `src/app/ExplorerPanel.tsx` in the sidebar nav (and phone More
  sheet), opening from Analysis via “open in the explorer” and from the
  explorer back into Analysis or a practice game seeded with the opening.
- **Data.** The 42-line book in `src/shared/openings.ts` plus 29 master games
  in `src/shared/masters.ts`. Every master-game move list is the verified
  opening prefix of the named game, replay-checked with chess.js in
  `tests/explorer.test.ts`; games whose full score is not in this copy are
  `excerpt: true` with result `*`, never an invented finish.
- **Server.** `GET /api/explorer?moves=e4,c5` returns the node (FEN, book
  name/idea, white/draw/black tallies, next moves with their own tallies and
  FENs, master games here) computed by `explorerNode()`; illegal or overlong
  lines are 400. `GET /api/explorer/games/:id` returns one replayable game.
  Win rates are computed from the master-game results at the node, not labels.
- **Watch/community polish (Stage C).** Watch archive filters by variant,
  result and rated/casual server-side; forum search is server-side (`?q=`);
  forum and club errors carry retry buttons; the Watch viewer back button is
  translated.
- **Hosting (Stage C).** Deploy checklist in the README, `bun run backup` for
  a local D1 export (JSON + SQL under `backups/`), and
  `.github/workflows/ci.yml` running typecheck/tests/build on push. Service
  worker bumped to `rook-shell-v5` in both files.

## Closing build log (Stage D)

- **Opening repertoire and drills.** `src/shared/repertoire.ts` (line
  cleaning, drill start and grading) and `src/app/RepertoirePanel.tsx`:
  a player with a claimed profile saves up to 20 lines by colour (40 moves
  each), sees them listed with finished-drill counts and best scores, and
  drills them on the board. Server routes: `GET/POST /api/repertoire`,
  `POST /api/repertoire/:id/delete`, `POST /api/repertoire/:id/drill/start`,
  `POST /api/repertoire/drills/:id/move`. The server plays the other side
  from the saved line; three misses fail the drill; clean drills score 100,
  minus 10 per miss. Guests get `canSave: false` and cannot save. The drill
  board starts at the drill position (after White's first line move for
  Black), and the shared `Board` history now honours `startFen`. Tests:
  `tests/repertoire.test.ts` (10).
- **Watch chat and featured display.** `watch_chat` table; `GET/POST
  /api/watch/games/:id/chat` (public games only, 404 otherwise); messages
  cleaned and capped at 300 characters, one per 1.5 seconds per player per
  game (429), muted players blocked with the existing moderation mute
  (403). The watch page polls with `?after=` and shows the sender name.
  Featured games (tournament, bot, or a stored rating of 2200+) get a
  featured strip and labels; title chips GM/IM/FM derive from stored ratings
  at 2600/2400/2200 — there is no title column, so nothing is invented.
  Tests in `tests/watch.test.ts` (4 new).
- **Arabic and Hebrew.** `src/shared/i18n-extra6.ts` adds 56 hand-written
  Stage D keys in all seven languages plus full Arabic and Hebrew maps for
  the older 2,354 keys (word-dictionary generated by `scripts/gen-rtl.py`;
  proper names and notation stay English). Language count is now seven;
  every language holds 2,410 keys with 0 missing. Right-to-left: document
  direction follows the language, sidebar and panel CSS use logical
  properties, and the board and pocket bar pin `dir="ltr"` so the grid and
  coordinates never flip. Tests in `tests/i18n.test.ts`.
- **PGN import (Analysis).** `POST /api/analysis/import` checks a pasted
  game with chess.js on the server and returns the move list, start FEN and
  final FEN; the Analysis page loads it. Over-long games (over 400 moves)
  are refused. Tests in `tests/analysis.test.ts` (2 new).
- **Master games.** Unchanged data, plainly stated: the 29 games stay
  verified excerpts (`excerpt: true`, result `*`) because their full scores
  are not in this repo and moves must never be invented. See
  `docs/needs-work.md`.
- **Checks.** `bun run typecheck` exit 0; `bun test tests` 277 pass / 0 fail
  in 29 files; `bun run build` exit 0. Proved live in the preview:
  repertoire page with a saved line and a played drill move, a public bot
  game on Watch with featured labelling and two chat messages sent from the
  page, and Arabic at phone width (RTL, board order intact, no sideways
  overflow, phone tabs and More sheet working). Screenshots:
  `staged-repertoire.png`, `staged-drill-fixed.png`, `staged-watch-list.png`,
  `staged-watch-chat.png`, `staged-arabic-phone.png` (and
  `staged-arabic-more.png`).

## Closing build log (Stage E)

- Glicko-2 in `src/shared/glicko2.ts` replaces the plain Elo update for all rated games; worker-only computation, peak/lowest and one history row per change. Old ratings readable.
- Provisional band and settled filter: RD > 110 shows "still finding your level" with band rating ±2×RD; leaderboard (bullet/blitz/rapid/daily) shows only RD ≤ 110 players.
- Rating placement: 1500/RD 350 start, 10 games vs fixed-strength bots near the estimate, 5+0 default (3+2, 10+0 selectable), "n of 10" progress with resume, calibrated after 10. Skip band (800–2100) starts RD 150. No settled fake high rating path.
- Lichess: PKCE authorization-code flow, read-only scope, server-side token exchange, username/token server-side only, ladders seeded at Lichess rating with RD 130, "checked by Lichess" mark, unlink deletes token, no email stored, nothing posted. Placement works if Lichess is down. Mocked in tests.
- Integrity: server computes ratings and validates moves; client never sends a rating; existing fair-play flags unchanged; calibration and link attempts rate-limited.
- Verified live: calibration game vs Vera (1 e4 d5), placement screen "1 of 10", profile band 746–1578 after 2 games with rating-history graph, leaderboard settled-only note. Preview sign-in is disabled and there is no Lichess network in preview, so the Lichess callback is proven by mocked tests only.
- Final checks: typecheck 0, `bun test tests` 294 pass / 0 fail, build 0.

## Stage F — speed parity (2026-12-11)

- Measured before any change (`docs/perf-before.md`): one JS chunk 1,705,659 raw / 413,216 gz, CSS 138,273 / 25,905 gz, engine 1.87 MB precached by the service worker, 8 first-screen API calls with `GET /api/bots` slowest at 1,142 ms (preview dev numbers).
- After: first-screen JS 376,490 / 114,491 gz (−78 %), CSS 74,790 / 16,430 gz. All panels lazy per page; i18n extras per language after first paint; engine chunk separate, downloads on first game only; SW precache no longer holds the engine.
- Board: memoised pieces, one rect read per drag, GPU transform transitions. Server: edge cache headers on public reads, bots call deferred until the bots panel opens.
- Still slow / not proven here: dev-preview numbers are inflated and noisy (DOMContentLoaded 458–1,645 ms after vs 4,640 ms before); a clean tap-to-highlight number could not be taken in the cloud browser (click flow measured instead, 1,246 ms synthetic including harness waits). Worker gzip comes from Cloudflare's edge compression, not worker code (hono/compress was tried, broke JSON parse in preview, removed). Production cache behaviour needs the real deploy to prove.
- Final checks: typecheck 0, `bun test tests` 294 pass / 0 fail, build 0.

### Stage F close-out (2026-12-11, built app)

- All measures now come from the built app in a real local Chromium at phone 390x844 and desktop 1280x800 (full table in `docs/perf-before.md`): board 358/325 ms, tap-to-selected 66/88 ms, tap-to-move 194/266 ms.
- Engine per difficulty and warm reuse measured in the browser; service worker proven: no engine in the shell precache, engine cached after first game, second-visit board 317/480 ms.
- Two real bugs fixed and tested: guest blank board (`coercePreferences`, `tests/settings.test.ts`) and duplicate `/api/moderation/me` (one fetch, passed to the banner).
- Checks: typecheck 0, 295 tests pass / 0 fail, build 0; build total 3,962,037 B vs 3,945,059 B before.
- Production-only residue: edge gzip and cache headers must be confirmed on the live deploy (exact headers in `docs/needs-work.md`).


## Stage G — GitHub and live deploy (2026-12-11)

- Repository target: https://github.com/kakarot700/rook-chess (branch `main`).
  Local history is ready; the push from this shell was not completed because
  there is no `gh` CLI and no stored GitHub credential here.
- Live address target: `https://rook-chess.sy3089682.workers.dev` from
  `wrangler.jsonc` (`APP_ORIGIN` matches, so cookie and origin checks use the
  same address). The deploy itself was not run: wrangler needs
  `CLOUDFLARE_API_TOKEN`, which this environment does not have.
- Database: migration applied to D1 `rook-chess`
  (`730c94ec-5859-4884-95d4-382efc5e58ef`); 56 tables verified present.
- With the Freebuff sign-in values unset, sign-in answers 503 and these stay
  closed on the live site: rated quick match, account resume on another
  device, Lichess linking, and signed-in moderator admin actions. Guest play,
  bots, puzzles, lessons, explorer, tournaments, clubs, forums and watch
  remain available.
- Live proof (screenshots, API headers, write, first-load measure vs Stage F)
  is still open until the first `wrangler deploy` succeeds.
