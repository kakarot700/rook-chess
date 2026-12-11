import pathlib

# ---------- docs/needs-work.md ----------
p = pathlib.Path('docs/needs-work.md'); s = p.read_text()
s = s.replace('(261 tests in\n28 files)', '(277 tests in 29 files)')
s = s.replace(
"""- **Not built.** Cloud analysis of a whole imported game file (PGN upload),
  tablebase play, and analysis sharing links.""",
"""- **Built (Stage D).** PGN import on the Analysis page: paste a whole game
  and the server checks every move with the site engine before the board
  loads it (`POST /api/analysis/import`, rejects empty, illegal and over-long
  games; a FEN header sets the start position).
- **Not built.** Uploading a game file from disk, tablebase play, and
  analysis sharing links. (PGN is pasted as text, not read from a file.)""")
s = s.replace(
"""- **Partial.** Result rates come from the 29 bundled master games, so deep
  book-only lines show no games yet, and master games are verified opening
  excerpts rather than full scores.
- **Not built.** A personal opening repertoire and opening drills.""",
"""- **Partial.** Result rates come from the 29 bundled master games, so deep
  book-only lines show no games yet, and master games are verified opening
  excerpts rather than full scores (see the master-games note below).
- **Built (Stage D).** A personal opening repertoire and opening drills: a
  signed-in (claimed-profile) player saves up to 20 of their own lines by
  colour, sees them listed with drill counts and best scores, and practises
  them as server-graded drills — the server plays the other side from the
  saved line, three misses stop the drill, and the score and progress are
  saved per account. Guests can view the page but saving asks for a profile
  name first. Tests: `repertoire.test.ts` (10).""")
s = s.replace(
"""- **Partial.** Watch lists only public games made recently.
- **Not built.** Following a player’s games live, broadcast of titled-player
  games, and watch chat.""",
"""- **Partial.** Watch lists only public games made recently.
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
  broadcast production (commentary streams, multiple boards side by side).""")
s = s.replace(
"""- **Not built.** Arabic and Hebrew (right-to-left), any other language, and
  per-language plural text in the UI beyond the helper.""",
"""- **Built (Stage D).** Arabic and Hebrew are in the picker beside English,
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
  plain and some like “Time control” keep an English word.""")
s = s.replace(
"""- **Partial.** The preview keeps the Freebuff auth client and the realtime
  binding unset, so sign-in answers 503 and realtime is off. The D1 database
  id in `wrangler.jsonc` is a placeholder and must be replaced before deploy.""",
"""- **Partial.** The preview keeps the Freebuff auth client and the realtime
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
  then the excerpts stay, honestly labelled in the explorer.""")
p.write_text(s); print('needs-work.md updated')

# ---------- docs/parity.md : append Stage D log ----------
p = pathlib.Path('docs/parity.md'); s = p.read_text()
log = """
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
"""
if 'Closing build log (Stage D)' not in s:
    s = s.rstrip() + '\n' + log
p.write_text(s); print('parity.md updated')

# ---------- README.md ----------
p = pathlib.Path('README.md'); s = p.read_text()
old = """a Stockfish 19 practice board with an Elo slider and\noptional Sign in with Freebuff."""
new = """a Stockfish 19 practice board with an Elo slider, a personal opening
repertoire with server-graded drills, an opening explorer over 29 master
games, watch chat on public games, PGN import on the analysis board, seven
interface languages including Arabic and Hebrew (right-to-left), and\noptional Sign in with Freebuff."""
assert old in s; s = s.replace(old, new, 1)
old_row = """| Language and localisation | `src/shared/i18n.ts`, `src/app/i18n.tsx`, `src/app/LanguagePicker.tsx`, `src/app/i18n.css`, `src/worker/i18n-routes.ts` (`player_languages`), `/api/language`, `tests/i18n.test.ts` | **Shipped this pass**; English, Hindi, Spanish, Portuguese and French for the covered surfaces; a missing key falls back to English and Settings says `Partly translated` |"""
new_row = """| Language and localisation | `src/shared/i18n.ts`, `src/app/i18n.tsx`, `src/app/LanguagePicker.tsx`, `src/app/i18n.css`, `src/worker/i18n-routes.ts` (`player_languages`), `/api/language`, `tests/i18n.test.ts` | **Shipped this pass**; seven languages — English, Hindi, Spanish, Portuguese, French, Arabic and Hebrew (right-to-left, board pinned left-to-right) — 2,410 keys each with 0 missing; a missing key falls back to English and Settings says `Partly translated`; proper names and notation stay English |"""
if old_row in s:
    s = s.replace(old_row, new_row, 1); print('README language row updated')
else:
    print('README language row NOT FOUND')
anchor = """- **Hosting (Stage C).** Deploy checklist in the README, `bun run backup` for"""
stage_d = """- **Repertoire, drills, watch chat, Arabic/Hebrew (Stage D).** A saved-lines
  repertoire page with server-graded drills (`src/app/RepertoirePanel.tsx`,
  `/api/repertoire…`); live watch chat with rate limit and the existing
  moderation mute, plus featured/titled labels from stored ratings
  (tournament/bot games or a rating of 2200+ count as featured, GM/IM/FM
  chips at 2600/2400/2200); Arabic and Hebrew added to the five languages
  (2,410 keys each, RTL layout, board direction pinned); PGN import checked
  on the server from the Analysis page. Master games stay verified excerpts:
  their full scores are not in this repo and moves are never invented.
  Final checks: typecheck 0, tests 277 pass / 0 fail in 29 files, build 0.
"""
if 'Arabic/Hebrew (Stage D)' not in s and anchor in s:
    s = s.replace(anchor, stage_d + anchor, 1)
    print('README Stage D log added')
p.write_text(s); print('README.md updated')
