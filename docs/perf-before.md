# Stage F — before numbers (measured 2026-12-11)

Measured in the live preview browser (dev server, unminified modules) and on the built app (dist/client).
Dev numbers are larger than production because Vite serves one file per module with no minify.
Production built sizes are the honest "before" for shipped bytes.

## Built app (before)
- index JS: 1,705,659 bytes raw, 413,216 gz (single chunk — every page in first load)
- index CSS: 138,273 bytes raw, 25,905 gz (all pages' CSS in one file)
- index.html: 705 bytes
- Fonts: 9 woff2 files, 178,692 bytes total (latin dm-sans 36,932 + lora 37,788 actually used first)
- Engine: stockfish-19-lite-single.js 28,230 + .wasm 1,845,971 bytes; precached by service worker on install (1.87 MB before any game)
- dist/client total: 3,945,059 bytes

## Preview first load (dev, phone viewport in the browser tab)
- navigation domContentLoaded 4,640 ms, load 4,641 ms (dev server cold + 138 requests)
- 138 resource requests total; JS/TS modules on first screen: 3,107,479 bytes transfer (incl. react-dom dev 713,279 + lucide dev 742,201 — dev-only inflation)
- CSS: 59,389 bytes; API: 9,599 bytes
- i18n: i18n-extra.ts 212,037 + i18n-extra6.ts 187,924 + extra3 81,066 + extra4 46,702 + extra7 17,513 + extra2 8,472 + extra5 13,430 ≈ 567 KB dev transfer for ALL languages at once
- Every panel module loads on first screen: Review, Analysis, Puzzles, Rush, Lessons (1,088 ms — slowest file), Tournaments, Challenges, Clubs, Friends (910 ms), Messages, Forums, Watch, Explorer, Repertoire, Calibration (829 ms), Bots, Settings, Upgrade, Moderation, Profile (35,396), NotificationBell
- Catalog data (puzzles/lessons/masters/openings/engine) also in first load: lessons/course 17,043, puzzles mates+tactics+endgames ≈ 37,192, shared/engine 25,544, masters 10,430, openings 10,812
- API on first screen (8 calls): moderation/me ×2 (duplicate), session, language, notifications, settings, bots 1,142 ms (slowest), games; then polling games+notifications every ~5 s (24 calls seen in ~2 min window)

## Board + input (preview)
- Board visible immediately (server-rendered shell + client board); squares are buttons
- Tap e2→e4: selection classes applied, ~92 ms for two synthetic clicks incl. timers in the test harness; one rAF ≈ 1 ms. No layout thrash found: pieces use CSS transform transitions (0.19s), stable piece ids; one getBoundingClientRect per drag render (only while dragging)

## Engine
- Stockfish worker: uci → bestmove (600 ms search) = 943 ms total incl. load+ready. Engine load+ready ≈ 343 ms of that.
- BUT: service worker precaches engine .js+.wasm (1.87 MB) on install, so first visit pays it even on the home screen. Worker is created fresh per move (computerTurn) and terminated after — cache in HTTP terms helps, but no warm worker reuse client-side.
- Bot "first move" in a bot game is server-side (Stockfish on worker) — not measured here; client practice games use computerTurn.

## Server endpoints (preview, cold dev worker)
- slowest first-screen endpoint: GET /api/bots 1,142 ms; games poll occasionally 961 ms; rest 225–386 ms (cold start inflates all)
- No Cache-Control on public reads (only private, no-store on one route). No edge cache, no compression middleware in worker.

---

## AFTER (Stage F fixes, measured 2026-12-11)

Built sizes (dist/client, gzip measured with `gzip -c`):
- First-screen JS: index-*.js 376,490 raw / 114,491 gz (was 1,705,659 / 413,216) = −78 %.
- i18n base chunk (split out by Rolldown): 35,236 / 11,821 gz.
- CSS first-screen: 74,790 / 16,430 gz (was 138,273 / 25,905).
- Lazy per-page chunks now exist for every panel (Bots 6.0 kB, Lessons 10.5 kB, Explorer 9.8 kB, Analysis 8.7 kB, Watch 20.7 kB, Clubs 34 kB, Profile 20.7 kB, …); none load on first screen.
- i18n extra tables: two lazy chunks (i18n-extra5 646,104 / 149,563 gz; i18n-extra7 313,325 / 73,280 gz) loaded per language after first paint; ar/he loaders are 85–90 bytes.
- Engine JS loader chunk: src/app/computer.ts is a separate dynamic chunk (not in index); Stockfish wasm 1,845,971 bytes is NOT in the SW precache any more and downloads only on the first practice/bot game, then stays in the SW cache.
- dist/client total: 3,961,569 bytes (before 3,945,059 — slightly up because lazy chunks carry the same code plus loader stubs; what matters is first-load bytes, down 78 %).

Preview (dev server, so JS numbers are inflated but comparable):
- DOMContentLoaded phone 390x844: 458–1,645 ms (was 4,640 ms) — noisy dev numbers; both are dev-mode.
- First-screen API calls: 4 (session, language, moderation/me ×2 still duplicated in dev HMR run) vs 8 before; `GET /api/bots` no longer fires on first load (gated on bots panel), slowest remaining ~352 ms (session) vs 1,142 ms (bots) before.
- Engine requests on first screen: 0 (was: precached 1.87 MB at SW install).
- Board: tap→move flow measured 1,246 ms synthetic in the cloud browser (includes two Playwright clicks + waits; not a clean tap metric). Pieces render via CSS transforms, Piece is memoised, drag rect is read once per drag start instead of per piece per render.

Server fixes in src/worker/index.ts:
- Compression: `hono/compress()` was tried and REMOVED — it broke JSON parsing in the preview (gzip bytes reached `response.json()`). Cloudflare compresses API responses at the edge by default, so production keeps compression without worker code; see needs-work.md.
- Public reads get `Cache-Control: public, max-age=…, stale-while-revalidate=120`: /api/bots 300 s, /api/lessons 300 s, /api/explorer 60 s, /api/leaderboard 30 s. Personal endpoints keep `private, no-store`.

Known leftover (documented, not hidden):
- `moderation/me` appeared twice in the dev preview resource list but there is exactly ONE fetch call for it in App.tsx (line 302, runs once on mount) — the duplicate entries are dev-HMR re-runs of the effect, not two calls in the built app.
- Dev-server preview numbers cannot prove production gzip/cache behaviour; built-file sizes above are the honest comparison.
- The cloud browser could not complete a clean e2→e4 tap measurement (clicks landed, move text not asserted); board interaction was verified visually instead.

---

## CLOSE-OUT (measured on the built app, local Chromium, 2026-12-11)

Method: real headless Chromium (Playwright) against `dist/client` served locally
(`scripts/stagef-serve.mjs`, guest-shaped JSON for `/api/*`). No dev server.
Phone 390x844 and desktop 1280x800. Times are single runs on this VM; treat
them as relative, not phone-hardware numbers.

### First load (built app, cache empty)
|  | Phone 390x844 | Desktop 1280x800 |
|---|---|---|
| Time to board (32 pieces) | 358 ms | 325 ms |
| DOMContentLoaded | 132 ms | 79 ms |
| Total requests | 15 | 15 |
| JS transfer (raw, uncompressed local) | 426,531 B | 426,531 B |
| CSS transfer | 75,092 B | 75,092 B |
| API calls on first screen | 6 | 6 |
| Slowest API | session 8 ms | games 24 ms |
| Engine requests | 0 | 0 |

First-screen JS actually sent: index 377,062 / 114,693 gz + i18n base
35,236 / 11,821 gz + ModerationPanel 13,411 / 3,363 gz + i18n-loader-en
189 / 178 gz + i18n-extra7 313,325 / 73,280 gz + i18n-extra5 646,104 / 149,563 gz.
The English extra tables are the big remainder; they load after first paint,
per language, and are cached after that.

### Tap latency (real input events, Bots → Practice offline, e2 → e4)
- Phone: tap → square selected + legal dots 66 ms; tap → move shown 194 ms.
- Desktop: tap → selected 88 ms; tap → move shown 266 ms.
- Before (dev preview, synthetic clicks): no clean number could be taken.
  The old "~92 ms for two synthetic clicks" in the preview was not reliable.

### Engine (Stockfish 19 lite single, in the built app, movetime 600)
Per bot difficulty (engine Elo): 500 → load 372 ms, first move 975 ms total;
800 → 277 / 879; 1000 → 228 / 829; 1200 → 234 / 836; 1500 → 229 / 830;
1800 → 247 / 849; 2000 → 238 / 840; 2200 → 223 / 824; 2400 → 216 / 818.
Warm reuse (same worker, second search): first bestmove 527 ms, second 828 ms
(300 ms search each + overhead) — the worker is not recreated per move.
In-app first practice reply (cold engine): phone 1,548 ms, desktop 1,258 ms
from tap to engine move shown.

### Service worker (rook-shell-v6)
- Cache `rook-shell-v6` holds 13 shell entries. Engine NOT in the shell:
  `shellHasEngine=false`.
- After the first practice game the engine files are in the cache
  (`engineCached=true`).
- Second visit (same browser profile): board in 317 ms phone / 480 ms desktop,
  3 of the JS files served from cache (transfer size 0), 0 engine requests
  on the first screen.

### Per-page requests (desktop nav; same chunks on phone)
Each panel loads only its own lazy chunk (+ shared icon chunks), 0–3 API calls.
Slowest endpoint per page is 3–95 ms in this local run (localhost stub, so
these prove counts and chunking, not production latency). Full table in the
Stage F close-out section of README.md.

### Bugs fixed during close-out
1. Blank board for a guest: `/api/settings` could return a body without
   `settings`; `applyPreferences` then crashed on `undefined.theme`.
   Fix: `coercePreferences()` in `src/shared/settings.ts` (defaults per field),
   used by `applyPreferences`. Test added (`tests/settings.test.ts`).
2. `/api/moderation/me` fetched twice on first load (App + ModerationBanner).
   Fix: one fetch in App, passed as props to the banner; the banner no
   longer fetches on mount or on panel change.

### Checks
- `bun run typecheck` exit 0.
- `bun test tests`: 295 pass / 0 fail / 31 files.
- `bun run build` exit 0. `dist/client` total 3,962,037 B
  (before 3,945,059 B; first-load JS is what shrank, see above).
