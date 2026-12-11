import pathlib
p = pathlib.Path('src/app/App.tsx')
s = p.read_text()
orig = s

# 1) lazy import for computerTurn (Stockfish client engine) — code loads on first practice move
s = s.replace(
"import { computerTurn, COMPUTER_ELO_DEFAULT } from './computer'",
"import { COMPUTER_ELO_DEFAULT } from './computer'",
)
s = s.replace(
"""  useEffect(() => {
    if (!practice || practice.status !== 'playing' || turn !== 'b') return
    const snapshot = practice
    const chess = new Chess()
    if (snapshot.pgn) chess.loadPgn(snapshot.pgn)
    const engine = computerTurn({ fen: chess.fen(), elo: cpuElo })""",
"""  useEffect(() => {
    if (!practice || practice.status !== 'playing' || turn !== 'b') return
    const snapshot = practice
    const chess = new Chess()
    if (snapshot.pgn) chess.loadPgn(snapshot.pgn)
    let liveEngine: { cancel: () => void } | null = null
    let live = true
    void import('./computer').then(({ computerTurn }) => {
      if (!live) return
      const engine = computerTurn({ fen: chess.fen(), elo: cpuElo })
      liveEngine = engine""",
)
s = s.replace(
"""    return () => {
      live = false
      engine.cancel()
    }
  }, [practice?.revision, practice?.status, turn, cpuElo])""",
"""      return () => {
        live = false
        liveEngine?.cancel()
      }
    })
    return () => {
      live = false
      liveEngine?.cancel()
    }
  }, [practice?.revision, practice?.status, turn, cpuElo])""",
)

# 2) lazy panels via React.lazy dynamic imports
replacements = [
("import { LeaderboardPanel, type LeaderRow } from './LeaderboardPanel'",
 "import { lazy, Suspense } from 'react'\nimport type { LeaderRow } from './LeaderboardPanel'"),
("import { ReviewPanel } from './ReviewPanel'",
 "const ReviewPanel = lazy(() => import('./ReviewPanel').then(m => ({ default: m.ReviewPanel })))"),
("import { AnalysisBoard } from './AnalysisBoard'",
 "const AnalysisBoard = lazy(() => import('./AnalysisBoard').then(m => ({ default: m.AnalysisBoard })))"),
("import { PuzzlesPanel } from './PuzzlesPanel'",
 "const PuzzlesPanel = lazy(() => import('./PuzzlesPanel').then(m => ({ default: m.PuzzlesPanel })))"),
("import { RushPanel } from './RushPanel'",
 "const RushPanel = lazy(() => import('./RushPanel').then(m => ({ default: m.RushPanel })))"),
("import { LessonsPanel } from './LessonsPanel'",
 "const LessonsPanel = lazy(() => import('./LessonsPanel').then(m => ({ default: m.LessonsPanel })))"),
("import { TournamentsPanel } from './TournamentsPanel'",
 "const TournamentsPanel = lazy(() => import('./TournamentsPanel').then(m => ({ default: m.TournamentsPanel })))"),
("import { ChallengesPanel } from './ChallengesPanel'",
 "const ChallengesPanel = lazy(() => import('./ChallengesPanel').then(m => ({ default: m.ChallengesPanel })))"),
("import { ClubsPanel } from './ClubsPanel'",
 "const ClubsPanel = lazy(() => import('./ClubsPanel').then(m => ({ default: m.ClubsPanel })))"),
("import { FriendsPanel } from './FriendsPanel'",
 "const FriendsPanel = lazy(() => import('./FriendsPanel').then(m => ({ default: m.FriendsPanel })))"),
("import { MessagesPanel } from './MessagesPanel'",
 "const MessagesPanel = lazy(() => import('./MessagesPanel').then(m => ({ default: m.MessagesPanel })))"),
("import { ForumsPanel } from './ForumsPanel'",
 "const ForumsPanel = lazy(() => import('./ForumsPanel').then(m => ({ default: m.ForumsPanel })))"),
("import { WatchPanel } from './WatchPanel'",
 "const WatchPanel = lazy(() => import('./WatchPanel').then(m => ({ default: m.WatchPanel })))"),
("import { ExplorerPanel } from './ExplorerPanel'",
 "const ExplorerPanel = lazy(() => import('./ExplorerPanel').then(m => ({ default: m.ExplorerPanel })))"),
("import { RepertoirePanel } from './RepertoirePanel'",
 "const RepertoirePanel = lazy(() => import('./RepertoirePanel').then(m => ({ default: m.RepertoirePanel })))"),
("import { CalibrationPanel } from './CalibrationPanel'",
 "const CalibrationPanel = lazy(() => import('./CalibrationPanel').then(m => ({ default: m.CalibrationPanel })))"),
("import { BotsPanel, type BotRow, type BotTierRow } from './BotsPanel'",
 "const BotsPanel = lazy(() => import('./BotsPanel').then(m => ({ default: m.BotsPanel })))\nimport type { BotRow, BotTierRow } from './BotsPanel'"),
("import { SettingsPanel } from './SettingsPanel'",
 "const SettingsPanel = lazy(() => import('./SettingsPanel').then(m => ({ default: m.SettingsPanel })))"),
("import { UpgradePanel } from './UpgradePanel'",
 "const UpgradePanel = lazy(() => import('./UpgradePanel').then(m => ({ default: m.UpgradePanel })))"),
("import { ModerationBanner, ModerationPanel } from './ModerationPanel'",
 "const ModerationPanel = lazy(() => import('./ModerationPanel').then(m => ({ default: m.ModerationPanel })))\nconst ModerationBanner = lazy(() => import('./ModerationPanel').then(m => ({ default: m.ModerationBanner })))"),
("import { ProfilePanel } from './ProfilePanel'",
 "const ProfilePanel = lazy(() => import('./ProfilePanel').then(m => ({ default: m.ProfilePanel })))"),
]
for a,b in replacements:
    assert a in s, a
    s = s.replace(a,b)

# 3) fonts: load variable fonts via CSS @import is already injected by fontsource; keep — instead just note
# 4) defer /bots fetch until bots panel first opens (or practice starts)
s = s.replace(
"""  useEffect(() => {
    if (!ready) return
    let live = true
    api<{
      bots: BotRow[]
      tiers: BotTierRow[]
      engine?: { source: 'stockfish' | 'fallback'; detail: string }
    }>('/bots')""",
"""  useEffect(() => {
    if (!ready || panel !== 'bots') return
    let live = true
    api<{
      bots: BotRow[]
      tiers: BotTierRow[]
      engine?: { source: 'stockfish' | 'fallback'; detail: string }
    }>('/bots')""",
)
s = s.replace("  }, [ready, applyPreferences])\n  useEffect(() => {\n    setPendingMove(null)", "  }, [ready, applyPreferences])\n  useEffect(() => {\n    setPendingMove(null)")
# find the bots useEffect closing dep: it ends with "  }, [ready])" pattern — patch by context
s = s.replace(
"""    return () => {
      live = false
    }
  }, [ready])
  useEffect(() => {
    if (!ready) return""",
"""    return () => {
      live = false
    }
  }, [ready, panel])
  useEffect(() => {
    if (!ready) return""",
)

# 5) moderation/me: dedupe — only fetch once per mount, not on every panel change
s = s.replace("  }, [panel])\n  // A checkout link is /upgrade?order=", "  }, [])\n  // A checkout link is /upgrade?order=")

# 6) wrap lazy panels in Suspense: simplest is wrap main conditional block. Find the settings ternary start.
# We wrap by inserting Suspense around the whole panel switch.
old = """        {panel === 'settings' ? ("""
new = """        <Suspense fallback={null}>
        {panel === 'settings' ? ("""
assert old in s
s = s.replace(old,new,1)
# close it: the ternary ends right before "        ) : (" game-layout else block ends... easier: find the marker after clubs/bots/profile chain end.
# The chain ends with ") : (\n        <div className=\"game-layout\">" — we need to close Suspense after the game-layout div close.
# Find the game-layout closing: search for "\n        </div>\n      )}\n" pattern after that.
import re
idx = s.find('<div className="game-layout">')
close_idx = s.find('\n        </div>\n      )}', idx)
assert close_idx != -1, "game layout close not found"
s = s[:close_idx] + "\n        </div>\n      )}\n        </Suspense>" + s[close_idx+len("\n        </div>\n      )}"):]

# 7) ReviewPanel modal also lazy — it is inside Suspense? check location; wrap its usage too if outside.
# It is at line ~2809 separate from main switch; wrap with Suspense there.
s = s.replace("      {reviewOpen && (", "      {reviewOpen && (\n        <Suspense fallback={null}>", 1)

assert s != orig
p.write_text(s)
print("patched ok", len(s))
