import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MobileTabs } from './MobileTabs'
import { LanguageProvider, useLang } from './i18n'
import { formatDate, translateKey, type TranslationKey } from '../shared/i18n'
import { useOffline } from './pwa'
import { Chess, type Color, type Square } from 'chess.js'
import {
  ShieldCheck,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Bot as BotIcon,
  CalendarDays,
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Cog,
  Copy,
  Cpu,
  Crown,
  Eye,
  Flag,
  GraduationCap,
  History,
  Link2,
  List,
  LoaderCircle,
  MessageCircle,
  MessageSquare,
  Palette,
  Plus,
  ShieldAlert,
  BookOpen,
  Puzzle,
  RotateCcw,
  Shield,
  Shuffle,
  Swords,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react'
import { Board } from './Board'
import { Piece } from './Piece'
import {
  CONTROLS,
  DAILY_CONTROLS,
  VARIANTS,
  finish,
  moveGame,
  newGame,
  publicGame,
  remaining,
  settleClock,
  type Game,
  type PublicGame,
  type Variant,
} from '../shared/game'
import { connectRealtime } from '../../freebuff-realtime/browser.js'
import { COMPUTER_ELO_DEFAULT } from '../shared/engine-constants'
import { lazy, Suspense } from 'react'
import type { LeaderRow } from './LeaderboardPanel'
const LeaderboardPanel = lazy(() => import('./LeaderboardPanel').then(m => ({ default: m.LeaderboardPanel })))
import { categoryFor, type Pool } from '../shared/rating'
const ReviewPanel = lazy(() => import('./ReviewPanel').then(m => ({ default: m.ReviewPanel })))
const AnalysisBoard = lazy(() => import('./AnalysisBoard').then(m => ({ default: m.AnalysisBoard })))
const PuzzlesPanel = lazy(() => import('./PuzzlesPanel').then(m => ({ default: m.PuzzlesPanel })))
const RushPanel = lazy(() => import('./RushPanel').then(m => ({ default: m.RushPanel })))
const LessonsPanel = lazy(() => import('./LessonsPanel').then(m => ({ default: m.LessonsPanel })))
const TournamentsPanel = lazy(() => import('./TournamentsPanel').then(m => ({ default: m.TournamentsPanel })))
const ChallengesPanel = lazy(() => import('./ChallengesPanel').then(m => ({ default: m.ChallengesPanel })))
const ClubsPanel = lazy(() => import('./ClubsPanel').then(m => ({ default: m.ClubsPanel })))
const FriendsPanel = lazy(() => import('./FriendsPanel').then(m => ({ default: m.FriendsPanel })))
const MessagesPanel = lazy(() => import('./MessagesPanel').then(m => ({ default: m.MessagesPanel })))
const ForumsPanel = lazy(() => import('./ForumsPanel').then(m => ({ default: m.ForumsPanel })))
const WatchPanel = lazy(() => import('./WatchPanel').then(m => ({ default: m.WatchPanel })))
const ExplorerPanel = lazy(() => import('./ExplorerPanel').then(m => ({ default: m.ExplorerPanel })))
const RepertoirePanel = lazy(() => import('./RepertoirePanel').then(m => ({ default: m.RepertoirePanel })))
const CalibrationPanel = lazy(() => import('./CalibrationPanel').then(m => ({ default: m.CalibrationPanel })))
const BotsPanel = lazy(() => import('./BotsPanel').then(m => ({ default: m.BotsPanel })))
import type { BotRow, BotTierRow } from './BotsPanel'
import './bots.css'
const SettingsPanel = lazy(() => import('./SettingsPanel').then(m => ({ default: m.SettingsPanel })))
const UpgradePanel = lazy(() => import('./UpgradePanel').then(m => ({ default: m.UpgradePanel })))
import './upgrade.css'
const ModerationPanel = lazy(() => import('./ModerationPanel').then(m => ({ default: m.ModerationPanel })))
const ModerationBanner = lazy(() => import('./ModerationPanel').then(m => ({ default: m.ModerationBanner })))
import './moderation.css'
import {
  DEFAULT_PREFERENCES,
  coercePreferences,
  themeClass,
  type Preferences,
} from '../shared/settings'
import { readStoredAppTheme, writeStoredAppTheme } from '../shared/theme'
import { applyAppTheme, watchSystemAppTheme } from './appTheme'
import { NotificationBell } from './NotificationBell'
const ProfilePanel = lazy(() => import('./ProfilePanel').then(m => ({ default: m.ProfilePanel })))
import type { GameReview } from '../shared/review'
import {
  explodedSquares,
  isRuleVariant,
  kingSquare,
  pawnCount,
  pocketCounts,
  positionAt,
  supportsReview,
} from '../shared/variants'

type ChatMessage = {
  id: string
  name: string
  body: string
  createdAt: number
  mine: boolean
}
type Session = {
  name: string
  signedIn: boolean
  authEnabled: boolean
  realtime: boolean
  ratings: Record<
    Pool,
    { rating: number; deviation: number; games: number }
  > | null
}
async function api<T>(path: string, data?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(
    `/api${path}`,
    data === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
    )
  } catch {
    throw new Error('__OFFLINE__')
  }
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok)
    throw new Error(body.error || 'Connection interrupted. Try again.')
  return body as T
}
function time(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
function clockText(ms: number, days: number | null) {
  if (!days) return time(ms)
  const hours = Math.ceil(Math.max(0, ms) / 3600000)
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}
function useNow() {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(timer)
  }, [])
  return now
}
function PlayerBar({
  name,
  color,
  ms,
  active,
  you,
  waiting,
  connected,
  rating,
  days,
  botAvatar,
}: {
  name: string
  color: Color
  ms: number
  active: boolean
  you: boolean
  waiting?: boolean
  connected?: boolean
  rating?: number | null
  days?: number | null
  botAvatar?: string | null
}) {
  const { t } = useLang()
  return (
    <div className={`player-bar ${active ? 'active' : ''}`}>
      <div className={`player-avatar ${color}`}>
        <Piece type="k" color={color} />
      </div>
      <div className="player-identity">
        <strong>
          {name}
          {botAvatar && (
            <em className={`player-bot bot-avatar-${botAvatar}`}>{t('app.botWord')}</em>
          )}
        </strong>
        <span>
          {waiting
            ? t('app.openSeat')
            : you
              ? t('app.youWord')
              : color === 'w'
                ? t('app.whitePieces')
                : t('app.blackPieces')}
          {connected && <i className="presence-dot" title={t('app.connected')} />}
          {typeof rating === 'number' && (
            <em className="player-rating">{rating}</em>
          )}
        </span>
      </div>
      <div
        className={`clock ${active ? 'ticking' : ''} ${!days && ms < 30000 && active ? 'low' : ''}`}
      >
        <Clock3 size={17} />
        <span>{clockText(ms, days ?? null)}</span>
      </div>
    </div>
  )
}
const blank = new Chess()
const START_COUNTS: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const PIECE_GLYPHS: Record<string, string> = {
  q: '\u265B',
  r: '\u265C',
  b: '\u265D',
  n: '\u265E',
  p: '\u265F',
}

/** Pieces of `color` that the other side has captured, from the FEN counts. */
function capturedBy(fen: string, color: 'w' | 'b') {
  const board = (fen || '').split(' ')[0]
  const enemy = color === 'w' ? 'b' : 'w'
  const counts: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 }
  for (const char of board) {
    const type = char.toLowerCase()
    if (!(type in counts)) continue
    const owner = char === char.toLowerCase() ? 'b' : 'w'
    if (owner === enemy) counts[type] += 1
  }
  const out: string[] = []
  for (const type of ['q', 'r', 'b', 'n', 'p']) {
    const missing = Math.max(0, START_COUNTS[type] - counts[type])
    for (let i = 0; i < missing; i += 1) out.push(PIECE_GLYPHS[type])
  }
  return out
}

function AccountDialog({
  onClose,
  onDone,
}: {
  onClose: () => void
  onDone: () => void | Promise<void>
}) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'signup')
        await api('/auth/signup', {
          username: username.trim(),
          password,
          displayName: displayName.trim() || undefined,
        })
      else
        await api('/auth/signin', {
          username: username.trim(),
          password,
        })
      await onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal account-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Account"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
      >
        <button
          className="modal-close icon-button"
          aria-label="Close"
          onClick={onClose}
        >
          <X size={18} />
        </button>
        <h2>{mode === 'signin' ? 'Sign in' : 'Create account'}</h2>
        <p>Your account keeps your ratings and progress on any device.</p>
        {error && (
          <p role="alert" className="modal-error">
            {error}
          </p>
        )}
        <form className="account-form" onSubmit={submit}>
          <label>
            Username
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
            />
          </label>
          {mode === 'signup' && (
            <label>
              Display name
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoComplete="name"
              />
            </label>
          )}
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              required
              minLength={8}
            />
          </label>
          <button className="primary" type="submit" disabled={busy}>
            {busy
              ? 'Working…'
              : mode === 'signin'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>
        <button
          className="text-button"
          onClick={() => {
            setMode(mode === 'signin' ? 'signup' : 'signin')
            setError('')
          }}
        >
          {mode === 'signin'
            ? 'No account yet? Create one'
            : 'Already have an account? Sign in'}
        </button>
      </section>
    </div>
  )
}

function AppShell() {
  const { t, language } = useLang()
  const offline = useOffline()
  const variantName = (v: string) => translateKey(language, `variant.${v}.name`)
  const variantNote = (v: string) => translateKey(language, `variant.${v}.note`)
  const [session, setSession] = useState<Session | null>(null)
  const [game, setGame] = useState<PublicGame | null>(null)
  const [practice, setPractice] = useState<Game | null>(null)
  const [lobby, setLobby] = useState<PublicGame[]>([])
  const [games, setGames] = useState<PublicGame[]>([])
  const [stats, setStats] = useState<{
    played: number
    wins: number
    draws: number
  } | null>(null)
  const [panel, setPanel] = useState<
    | 'play'
    | 'history'
    | 'watch'
    | 'analysis'
    | 'settings'
    | 'puzzles'
    | 'rush'
    | 'lessons'
    | 'tournaments'
    | 'challenges'
    | 'friends'
    | 'messages'
    | 'forums'
    | 'clubs'
    | 'profile'
    | 'bots'
    | 'explorer'
    | 'repertoire'
    | 'calibration'
    | 'upgrade'
    | 'moderation'
  >('play')
  const [upgradeReason, setUpgradeReason] = useState('')
  const [moderator, setModerator] = useState(false)
  const [phoneSheet, setPhoneSheet] = useState(false)
  const [moderationOpen, setModerationOpen] = useState(false)
  const [restrictionSelf, setRestrictionSelf] = useState<{
    restriction: { id: string; kind: string; reason: string; until: string | null; message: string } | null
    appeal: { id: string; status: string; body: string; note: string | null } | null
  } | null>(null)
  const loadRestrictionSelf = useCallback(async () => {
    try {
      const body = (await api<Record<string, unknown>>('/moderation/me')) as {
        moderator?: boolean
        bootstrapOpen?: boolean
        restriction?: { id: string; kind: string; reason: string; until: string | null; message: string } | null
        appeal?: { id: string; status: string; body: string; note: string | null } | null
      }
      setModerator(!!body.moderator)
      setModerationOpen(!!body.bootstrapOpen)
      setRestrictionSelf({ restriction: body.restriction ?? null, appeal: body.appeal ?? null })
    } catch {
      setRestrictionSelf(null)
    }
  }, [])
  useEffect(() => {
    void loadRestrictionSelf()
  }, [loadRestrictionSelf])
  // A checkout link is /upgrade?order=…; open the Upgrade panel for it.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.pathname.replace(/\/$/, '').endsWith('/upgrade') || url.searchParams.has('order'))
      setPanel('upgrade')
  }, [])
  const [challengeTarget, setChallengeTarget] = useState('')
  const [watchTarget, setWatchTarget] = useState('')
  const [watchPlayer, setWatchPlayer] = useState('')
  const [profileTarget, setProfileTarget] = useState('')
  const [messageTarget, setMessageTarget] = useState('')
  const [analysisSeed, setAnalysisSeed] = useState<string[] | null>(null)
  const [explorerSeed, setExplorerSeed] = useState<string[] | null>(null)
  const [openingSeed, setOpeningSeed] = useState<string[] | null>(null)
  const [minutes, setMinutes] = useState(10)
  const [increment, setIncrement] = useState(0)
  const [days, setDays] = useState<number | null>(null)
  const [variant, setVariant] = useState<Variant>('standard')
  const [rated, setRated] = useState(false)
  const [searching, setSearching] = useState(false)
  const [waited, setWaited] = useState(0)
  const [boardOpen, setBoardOpen] = useState(false)
  const [boardPool, setBoardPool] = useState<Pool>('blitz')
  const [boardRows, setBoardRows] = useState<LeaderRow[]>([])
  const [boardLoading, setBoardLoading] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [gameReview, setGameReview] = useState<GameReview | null>(null)
  const [reviewLoading, setReviewLoading] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [chat, setChat] = useState<ChatMessage[]>([])
  const [chatText, setChatText] = useState('')
  const [chatOpen, setChatOpen] = useState(true)
  const [chatBusy, setChatBusy] = useState(false)
  const [cpuElo, setCpuElo] = useState(COMPUTER_ELO_DEFAULT)
  const [bots, setBots] = useState<BotRow[]>([])
  const [botTiers, setBotTiers] = useState<BotTierRow[]>([])
  const [botsLoading, setBotsLoading] = useState(true)
  const [botsError, setBotsError] = useState('')
  const [botEngine, setBotEngine] = useState<{
    source: 'stockfish' | 'fallback'
    detail: string
  } | null>(null)
  const [botThinking, setBotThinking] = useState(false)
  const [notice, setNotice] = useState('')
  const thinkingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [color, setColor] = useState<'w' | 'b' | 'random'>('random')
  const [flipped, setFlipped] = useState(false)
  const [sound, setSound] = useState(true)
  const [preferences, setPreferences] =
    useState<Preferences>(() => ({
      ...DEFAULT_PREFERENCES,
      // Guests keep their look in this browser; the server has the account copy.
      appTheme: readStoredAppTheme(),
    }))
  const [pendingMove, setPendingMove] = useState<{
    from: Square
    to: Square
    promotion?: string
    drop?: string
  } | null>(null)
  const [review, setReview] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [joinOpen, setJoinOpen] = useState(false)
  const [confirm, setConfirm] = useState<
    'resign' | 'abort' | 'help' | null
  >(null)
  const [copied, setCopied] = useState(false)
  const [connection, setConnection] = useState('connecting')
  const [peers, setPeers] = useState(0)
  const [ready, setReady] = useState(false)
  const moveList = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLElement>(null)
  const now = useNow()
  const offset = useRef(0),
    lastRevision = useRef(-1),
    gameId = useRef<string | null>(null),
    audio = useRef<AudioContext | null>(null)
  const current = practice ? publicGame(practice, 'practice-you', now) : game
  const active = current?.status === 'playing',
    waiting = current?.status === 'waiting'
  const orientation: Color = (current?.seat === 'b') !== flipped ? 'b' : 'w'
  const turn = (current?.fen.split(' ')[1] || 'w') as Color
  const visible = useMemo(() => {
    if (current && isRuleVariant(current.variant)) {
      const snapshot = positionAt(
        current.variant,
        current.startFen,
        current.moves,
        review ?? current.moves.length,
      )
      if (snapshot)
        return { fen: snapshot.fen, pgn: current.pgn, check: snapshot.check }
    }
    const chess = new Chess()
    if (current?.pgn) chess.loadPgn(current.pgn)
    if (review !== null) {
      while (chess.history().length > review) chess.undo()
    }
    return { fen: chess.fen(), pgn: chess.pgn(), check: chess.inCheck() }
  }, [
    current?.pgn,
    current?.variant,
    current?.startFen,
    current?.moves,
    review,
  ])
  const explosions = useMemo(
    () =>
      current?.variant === 'atomic'
        ? current.moves.map((_, index) =>
            explodedSquares(
              'atomic',
              current.startFen,
              current.moves,
              index,
            ),
          )
        : [],
    [current?.variant, current?.startFen, current?.moves],
  )
  const accept = useCallback((next: PublicGame) => {
    if (gameId.current !== next.id) {
      gameId.current = next.id
      lastRevision.current = -1
      setReview(null)
      setFlipped(false)
    }
    if (next.revision < lastRevision.current) return
    lastRevision.current = next.revision
    offset.current = next.serverNow - Date.now()
    setGame(next)
  }, [])
  const applyPreferences = useCallback((next: Preferences) => {
    const safe = coercePreferences(next)
    setPreferences(safe)
    setSound(safe.sound)
    writeStoredAppTheme(safe.appTheme)
  }, [])
  useEffect(() => {
    applyAppTheme(preferences.appTheme)
    if (preferences.appTheme !== 'system') return
    return watchSystemAppTheme(() => applyAppTheme('system'))
  }, [preferences.appTheme])
  const savePreferences = useCallback(
    (next: Preferences) => {
      applyPreferences(next)
      // Guests keep the change for this session; the server refuses to store it.
      void api('/settings', next).catch(() => {})
    },
    [applyPreferences],
  )
  const refresh = useCallback(
    async (id: string) => {
      const next = await api<PublicGame>(`/games/${id}`)
      if (gameId.current === id) accept(next)
    },
    [accept],
  )
  useEffect(() => {
    if (!ready) return
    let live = true
    api<{ settings: Preferences }>('/settings')
      .then((body) => {
        if (live) applyPreferences(body.settings)
      })
      .catch(() => {
        // Defaults stay applied; the Settings panel reports the failure.
      })
    return () => {
      live = false
    }
  }, [ready, applyPreferences])
  useEffect(() => {
    setPendingMove(null)
  }, [game?.revision])
  useEffect(() => {
    if (!ready || panel !== 'bots') return
    let live = true
    api<{
      bots: BotRow[]
      tiers: BotTierRow[]
      engine?: { source: 'stockfish' | 'fallback'; detail: string }
    }>('/bots')
      .then((result) => {
        if (!live) return
        setBots(result.bots)
        setBotTiers(result.tiers)
        setBotEngine(result.engine ?? null)
        setBotsError('')
      })
      .catch((e) => {
        if (live) setBotsError((e as Error).message)
      })
      .finally(() => {
        if (live) setBotsLoading(false)
      })
    return () => {
      live = false
    }
  }, [ready])
  useEffect(() => {
    let live = true
    api<Session>('/session', {})
      .then(async (s) => {
        if (!live) return
        setSession(s)
        setReady(true)
        const id = new URL(location.href).searchParams.get('game')
        if (id) {
          const next = await api<PublicGame>(`/games/${encodeURIComponent(id)}`)
          if (live) accept(next)
        }
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [accept])
  useEffect(() => {
    if (!ready) return
    let live = true
    const load = () =>
      api<PublicGame[]>('/games')
        .then((result) => {
          if (live) setLobby(result)
        })
        .catch(() => {})
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 8000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [ready, game?.id])
  useEffect(() => {
    if (!ready || panel !== 'history') return
    api<{ games: PublicGame[]; stats: typeof stats }>('/history')
      .then((result) => {
        setGames(result.games)
        setStats(result.stats)
      })
      .catch((e) => setError(e.message))
  }, [ready, panel])
  useEffect(() => {
    if (!searching) return
    let live = true
    const check = () =>
      api<{ game?: PublicGame; waiting?: boolean }>('/quickmatch')
        .then((result) => {
          if (!live || !result.game) return
          setSearching(false)
          setPractice(null)
          accept(result.game)
          setPanel('play')
          window.scrollTo({ top: 0 })
          history.replaceState(null, '', `?game=${result.game.id}`)
        })
        .catch((e) => {
          if (!live) return
          setSearching(false)
          setError((e as Error).message)
        })
    const poll = setInterval(check, 1500)
    const tick = setInterval(() => setWaited((value) => value + 1), 1000)
    return () => {
      live = false
      clearInterval(poll)
      clearInterval(tick)
    }
  }, [searching, accept])
  useEffect(() => {
    if (!boardOpen) return
    let live = true
    setBoardLoading(true)
    api<{ rows: LeaderRow[] }>(`/leaderboard?pool=${boardPool}`)
      .then((result) => {
        if (live) setBoardRows(result.rows)
      })
      .catch((e) => {
        if (live) setError((e as Error).message)
      })
      .finally(() => {
        if (live) setBoardLoading(false)
      })
    return () => {
      live = false
    }
  }, [boardOpen, boardPool])
  useEffect(() => {
    if (session && !session.signedIn) setRated(false)
  }, [session])
  useEffect(() => {
    if (variant !== 'standard') setRated(false)
  }, [variant])
  useEffect(() => {
    if (days !== null) setVariant('standard')
  }, [days])

  useEffect(() => {
    if (
      !game ||
      practice ||
      game.status === 'cancelled' ||
      game.rematchGameId
    )
      return
    const id = game.id
    const sync = () => {
      if (!document.hidden)
        void refresh(id).catch(() => {
          /* The next snapshot repairs transient HTTP failures. */
        })
    }
    const timer = setInterval(sync, 4000)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    const socket =
      session?.realtime && game.seat
        ? connectRealtime({
            room: `game:${id}`,
            onStatus: (status: string) => setConnection(status),
            onMessage: (message: {
              type: string
              members?: unknown[]
              userId?: string | null
            }) => {
              if (
                message.type === 'ready' ||
                (message.type === 'broadcast' && message.userId === null)
              )
                sync()
              if (message.type === 'presence')
                setPeers(message.members?.length || 0)
            },
          })
        : null
    return () => {
      clearInterval(timer)
      socket?.close()
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
      setPeers(0)
    }
  }, [
    game?.id,
    game?.seat,
    game?.status,
    game?.rematchGameId,
    practice !== null,
    ready,
    session?.realtime,
    refresh,
  ])
  const rematchId = practice ? null : game?.rematchGameId || null
  useEffect(() => {
    if (!rematchId) return
    let live = true
    api<PublicGame>(`/games/${rematchId}`)
      .then((next) => {
        if (live) openGame(next)
      })
      .catch(() => {
        /* The rematch stays available from the finished game. */
      })
    return () => {
      live = false
    }
  }, [rematchId])
  useEffect(() => {
    if (!game || practice || game.botId) {
      setChat([])
      return
    }
    const id = game.id
    let live = true
    const load = () =>
      api<{ messages: ChatMessage[] }>(`/games/${id}/chat`)
        .then((result) => {
          if (live) setChat(result.messages)
        })
        .catch(() => {
          /* Chat retries on the next poll. */
        })
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 4000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [game?.id, practice !== null])
  useEffect(() => {
    if (!practice || practice.status !== 'playing' || turn !== 'b') return
    const snapshot = practice
    const chess = new Chess()
    if (snapshot.pgn) chess.loadPgn(snapshot.pgn)
    let liveEngine: { cancel: () => void } | null = null
    let live = true
    void import('./computer').then(({ computerTurn }) => {
      if (!live) return
      const engine = computerTurn({ fen: chess.fen(), elo: cpuElo })
      liveEngine = engine
    void engine.result.then((best) => {
      if (!live || !best) return
      const move = chess.move(best)
      if (!move) return
      setPractice((previous) =>
        previous?.revision === snapshot.revision
          ? {
              ...moveGame(
                previous,
                'practice-computer',
                move.from,
                move.to,
                move.promotion,
                Date.now(),
              ),
              revision: previous.revision + 1,
            }
          : previous,
      )
    })
      return () => {
        live = false
        liveEngine?.cancel()
      }
    })
    return () => {
      live = false
      liveEngine?.cancel()
    }
  }, [practice?.revision, practice?.status, turn, cpuElo])
  useEffect(() => {
    if (!current?.moves.length || !sound) return
    try {
      audio.current ??= new AudioContext()
      const ctx = audio.current,
        oscillator = ctx.createOscillator(),
        gain = ctx.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(500, ctx.currentTime)
      oscillator.frequency.exponentialRampToValueAtTime(
        180,
        ctx.currentTime + 0.055,
      )
      gain.gain.setValueAtTime(0.07, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08)
      oscillator.connect(gain)
      gain.connect(ctx.destination)
      oscillator.start()
      oscillator.stop(ctx.currentTime + 0.09)
    } catch {
      /* Audio is optional, including browsers that require a gesture. */
    }
  }, [current?.moves.length, sound])
  useEffect(() => {
    if (practice?.status !== 'playing') return
    const settled = settleClock(practice, now)
    if (settled !== practice) setPractice(settled)
  }, [now, practice])
  useEffect(() => {
    if (current?.status === 'playing') window.scrollTo({ top: 0 })
  }, [current?.id, current?.status])
  useEffect(() => {
    if (review === null && moveList.current)
      moveList.current.scrollTop = moveList.current.scrollHeight
  }, [current?.moves.length, review])
  useEffect(() => {
    if (!joinOpen && !confirm) return
    const previous = document.activeElement as HTMLElement | null
    const root = dialog.current
    const focusable = () =>
      Array.from(
        root?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input, a[href]',
        ) ?? [],
      )
    const preferred = root?.querySelector<HTMLElement>('input, [autofocus]')
    ;(preferred ?? focusable()[0])?.focus()
    const trap = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setJoinOpen(false)
        setConfirm(null)
      }
      if (event.key !== 'Tab') return
      const elements = focusable(),
        first = elements[0],
        last = elements.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', trap)
    return () => {
      document.removeEventListener('keydown', trap)
      previous?.focus()
    }
  }, [joinOpen, confirm])
  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError((e as Error).message === '__OFFLINE__' ? t('offline.action') : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const openGame = (next: PublicGame) => {
    setPractice(null)
    accept(next)
    setPanel('play')
    window.scrollTo({ top: 0 })
    history.replaceState(null, '', `?game=${next.id}`)
  }
  const create = (isPublic: boolean) =>
    run(async () =>
      openGame(
        await api<PublicGame>('/games', {
          minutes,
          increment,
          public: isPublic,
          color,
          days,
          variant,
          rated,
        }),
      ),
    )
  const quick = () =>
    run(async () => {
      const result = await api<{ game?: PublicGame; waiting?: boolean }>(
        '/quickmatch',
        { minutes, increment, rated },
      )
      if (result.game) openGame(result.game)
      else {
        setWaited(0)
        setSearching(true)
      }
    })
  const cancelQuick = () => {
    setSearching(false)
    void api('/quickmatch/cancel', {}).catch(() => {
      /* Leaving the queue is best effort. */
    })
  }
  const join = (id: string) =>
    run(async () => {
      openGame(
        await api<PublicGame>(`/games/${encodeURIComponent(id)}/join`, {}),
      )
      setJoinOpen(false)
    })
  const showThinking = () => {
    if (thinkingTimer.current) clearTimeout(thinkingTimer.current)
    setBotThinking(true)
  }
  const hideThinking = () => {
    if (thinkingTimer.current) clearTimeout(thinkingTimer.current)
    thinkingTimer.current = setTimeout(() => setBotThinking(false), 450)
  }
  const action = (name: string, data: object = {}) =>
    run(async () => {
      if (!game) return
      // A bot game answers inside the request, so the board stays locked and
      // the panel shows a real thinking state until the reply lands.
      const botTurn = !!game.botId && name !== 'resign' && name !== 'abort'
      if (botTurn) showThinking()
      try {
        const next = await api<PublicGame>(`/games/${game.id}/${name}`, {
          revision: game.revision,
          ...data,
        })
        accept(next)
        if (next.botId && name === 'draw' && next.status === 'playing')
          setNotice(
            `${(next.seat === 'w' ? next.black?.name : next.white?.name) ?? t('app.botLabel')} — ${t('app.declinedDrawSuffix')}`,
          )
        if (next.botId && name === 'takeback')
          setNotice(t('app.takebackAccepted'))
        if (next.status === 'finished' && next.rated)
          await api<Session>('/session', {})
            .then(setSession)
            .catch(() => {
              /* Ratings refresh on the next load. */
            })
        setReview(null)
      } catch (e) {
        await refresh(game.id)
        throw e
      } finally {
        if (botTurn) hideThinking()
      }
    })
  const sendChat = (value: string) => {
    if (!game || practice || chatBusy) return
    const body = value.trim().slice(0, 300)
    if (!body) return
    setChatBusy(true)
    setError('')
    api<{ message: ChatMessage }>(`/games/${game.id}/chat`, { body })
      .then((result) => {
        setChatText('')
        setChat((messages) => [...messages, result.message])
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setChatBusy(false))
  }
  const move = (
    from: Square,
    to: Square,
    promotion?: string,
    drop?: string,
  ) => {
    if (practice) {
      try {
        setPractice({
          ...moveGame(
            practice,
            'practice-you',
            from,
            to,
            promotion,
            Date.now(),
            drop,
          ),
          revision: practice.revision + 1,
        })
      } catch (e) {
        setError((e as Error).message)
      }
    } else if (preferences.confirmMoves) {
      setPendingMove({ from, to, promotion, drop })
    } else void action('move', { from, to, promotion, drop })
  }
  const sendPendingMove = () => {
    const pending = pendingMove
    if (!pending) return
    setPendingMove(null)
    void action('move', {
      from: pending.from,
      to: pending.to,
      promotion: pending.promotion,
      drop: pending.drop,
    })
  }
  const startBotGame = (
    botId: string,
    botColor: 'w' | 'b' | 'random',
    gameMinutes: number,
    gameIncrement: number,
  ) =>
    run(async () => {
      setNotice('')
      const next = await api<PublicGame>(
        `/bots/${encodeURIComponent(botId)}/game`,
        {
          minutes: gameMinutes,
          increment: gameIncrement,
          color: botColor,
        },
      )
      openGame(next)
      // When the bot has White it must open the game.
      if (next.fen.split(' ')[1] !== next.seat) {
        showThinking()
        try {
          accept(await api<PublicGame>(`/games/${next.id}/bot`, {}))
        } finally {
          hideThinking()
        }
      }
    })
  // A game left open, or opened in a new tab while the bot is on move, asks
  // the server for the bot move once so the game never sits still.
  const botResume = useRef<string | null>(null)
  useEffect(() => {
    const live = current
    if (!ready || !live || live.status !== 'playing' || !live.botId) return
    if (!live.seat) return
    const botSeat = live.seat === 'w' ? 'b' : 'w'
    if (live.fen.split(' ')[1] !== botSeat) return
    if (botResume.current === live.id) return
    botResume.current = live.id
    showThinking()
    api<PublicGame>(`/games/${live.id}/bot`, {})
      .then((next) => {
        if (gameId.current === live.id) accept(next)
      })
      .catch(() => {
        botResume.current = null
      })
      .finally(hideThinking)
  }, [ready, current?.id, current?.revision, current?.status, current?.fen])
  const reopenBot = (snapshot: PublicGame) => {
    if (!snapshot.botId || !snapshot.seat) return
    void startBotGame(
      snapshot.botId,
      snapshot.seat === 'w' ? 'b' : 'w',
      snapshot.minutes || 10,
      snapshot.increment,
    )
  }
  const startPracticeWith = (seed: string[] | null) => {
    if (variant !== 'standard') return
    const game = newGame(
      { id: 'practice-you', name: session?.name || 'You', sub: null },
      { minutes, increment, public: false, color: 'w' },
      now,
    )
    let seeded = game
    if (seed && seed.length) {
      const chess = new Chess()
      const played: string[] = []
      for (const san of seed) {
        try {
          chess.move(san)
          played.push(san)
        } catch {
          break
        }
      }
      if (played.length) {
        seeded = {
          ...game,
          fen: chess.fen(),
          moves: played,
          checks: { w: 0, b: 0 },
        }
      }
    }
    setPractice({
      ...seeded,
      black: { id: 'practice-computer', name: 'Stockfish 19', sub: null },
      status: 'playing',
    })
    setReview(null)
    setFlipped(false)
    setGame(null)
    gameId.current = null
    setPanel('play')
    window.scrollTo({ top: 0 })
    history.replaceState(null, '', location.pathname)
  }
  const closeReview = () => {
    setReviewOpen(false)
    setReviewLoading(false)
  }
  // The report lives on the server: show a stored one at once, ask the server
  // to analyse the game only when there is none (or on a forced re-run).
  const loadReview = async (id: string, force = false) => {
    setReviewError('')
    setReviewLoading(true)
    try {
      if (!force) {
        const stored = await api<{ report: GameReview | null }>(
          `/games/${id}/analysis`,
        )
        if (stored.report) {
          setGameReview(stored.report)
          return
        }
      }
      const response = await fetch(
        `/api/games/${id}/analyze${force ? '?force=1' : ''}`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
      )
      const body = (await response.json()) as { report?: GameReview; error?: string }
      if (!response.ok || !body.report)
        throw new Error(body.error || 'The analysis failed.')
      setGameReview(body.report)
    } catch (e) {
      setReviewError((e as Error).message === '__OFFLINE__' ? t('offline.action') : (e as Error).message)
    } finally {
      setReviewLoading(false)
    }
  }
  const startReview = () => {
    if (!current || !current.moves.length) return
    if (!supportsReview(current.variant)) return
    setReviewOpen(true)
    setGameReview(null)
    void loadReview(current.id)
  }
  const home = () => {
    setGame(null)
    setPractice(null)
    gameId.current = null
    setPanel('play')
    setReview(null)
    setError('')
    history.replaceState(null, '', location.pathname)
  }
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(
        `${location.origin}/?game=${current!.id}`,
      )
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    })
  const [accountOpen, setAccountOpen] = useState(false)
  const count = current?.moves.length || 0
  const clock = (side: Color) =>
    current
      ? remaining(current, side, practice ? now : now + offset.current)
      : minutes * 60000
  const topColor = orientation === 'w' ? 'b' : 'w',
    bottomColor = orientation
  const player = (side: Color) =>
    current ? (side === 'w' ? current.white : current.black) : null
  // The bot sits opposite you, so its seat is the other colour.
  const botSeat: Color | null =
    current?.bot && current.seat ? (current.seat === 'w' ? 'b' : 'w') : null
  const botAvatar = (side: Color) =>
    botSeat === side ? (current?.bot?.avatar ?? null) : null
  const opponentLabel =
    (current?.seat === 'w' ? current?.black?.name : current?.white?.name) ??
    'your opponent'
  const status = waiting
    ? t('app.waitingPlayer')
    : current?.status === 'finished'
      ? current.reason
      : active
        ? visible.check
          ? t('app.check')
          : turn === current?.seat
            ? t('app.yourMove')
            : t('app.theirMove')
        : ''
  const ratingDelta = (() => {
    if (!current?.rated || !current.seat) return ''
    const before =
      current.seat === 'w' ? current.whiteRating : current.blackRating
    const after =
      current.seat === 'w' ? current.whiteRatingAfter : current.blackRatingAfter
    if (before == null || after == null) return ''
    const delta = after - before
    return `${delta >= 0 ? '+' : ''}${delta} · ${after}`
  })()
  const titlePanel = panel === 'history' ? 'games' : panel
  const headerTitleKey = `panel.${titlePanel}` as TranslationKey
  const headerSubKey = `sub.${titlePanel}` as TranslationKey
  const topCaptured = capturedBy(visible.fen || blank.fen(), topColor)
  const bottomCaptured = capturedBy(visible.fen || blank.fen(), bottomColor)
  return (
    <div
      className={`app ${phoneSheet ? 'phone-sheet ' : ''}${themeClass(preferences.theme)} ${!current || waiting || panel === 'history' || panel === 'watch' || panel === 'puzzles' || panel === 'rush' || panel === 'explorer' || panel === 'repertoire' || panel === 'calibration' || panel === 'lessons' || panel === 'tournaments' || panel === 'challenges' || panel === 'friends' || panel === 'messages' || panel === 'forums' || panel === 'clubs' || panel === 'profile' || panel === 'settings' || panel === 'bots' || panel === 'upgrade' || panel === 'moderation' ? 'setup' : 'in-game'}`}
    >
      <aside className="sidebar">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault()
            home()
          }}
        >
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <path d="M9 7h6v6h3V7h4v6h3V7h6v12l-5 5v8H14v-8l-5-5zM11 34h18" />
          </svg>
          <span>
            rook<span className="brand-period">.</span>
          </span>
        </a>
        <nav aria-label={t('app.mainNav')}>
          <button
            className={panel === 'play' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('play')}
          >
            <Swords size={19} />
            {t('nav.play')}
            <ArrowRight className="nav-arrow" size={16} />
          </button>
          <button
            className={panel === 'history' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('history')}
          >
            <History size={19} />
            {t('nav.games')}
          </button>
          <button
            className={panel === 'watch' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('watch')}
          >
            <Eye size={19} />
            {t('nav.watch')}
          </button>
          <button
            className={panel === 'bots' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('bots')}
          >
            <BotIcon size={19} />
            {t('nav.bots')}
          </button>
          <button
            className={panel === 'analysis' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('analysis')}
          >
            <Cpu size={19} />
            {t('nav.analysis')}
          </button>
          <button
            className={panel === 'puzzles' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('puzzles')}
          >
            <Puzzle size={19} />
            {t('nav.puzzles')}
          </button>
          <button
            className={panel === 'explorer' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('explorer')}
          >
            <BookOpen size={19} />
            {t('nav.explorer')}
          </button>
          <button
            className={panel === 'repertoire' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('repertoire')}
          >
            <GraduationCap size={19} />
            {t('nav.repertoire')}
          </button>
          <button
            className={panel === 'calibration' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('calibration')}
          >
            <ShieldCheck size={19} />
            {t('nav.calibration')}
          </button>
          <button
            className={panel === 'rush' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('rush')}
          >
            <Zap size={19} />
            {t('nav.rush')}
          </button>
          <button
            className={panel === 'lessons' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('lessons')}
          >
            <GraduationCap size={19} />
            {t('nav.lessons')}
          </button>
          <button
            className={
              panel === 'tournaments' ? 'nav-item selected' : 'nav-item'
            }
            onClick={() => setPanel('tournaments')}
          >
            <Crown size={19} />
            {t('nav.tournaments')}
          </button>
          <button
            className={
              panel === 'challenges' ? 'nav-item selected' : 'nav-item'
            }
            onClick={() => setPanel('challenges')}
          >
            <Swords size={19} />
            {t('nav.challenges')}
          </button>
          <button
            className={panel === 'friends' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('friends')}
          >
            <UserPlus size={19} />
            {t('nav.friends')}
          </button>
          <button
            className={panel === 'messages' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('messages')}
          >
            <MessageCircle size={19} />
            {t('nav.messages')}
          </button>
          <button
            className={panel === 'forums' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('forums')}
          >
            <MessageSquare size={19} />
            {t('nav.forums')}
          </button>
          <button
            className={panel === 'clubs' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('clubs')}
          >
            <Shield size={19} />
            {t('nav.clubs')}
          </button>
          <button
            className={panel === 'profile' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('profile')}
          >
            <Users size={19} />
            {t('nav.profile')}
          </button>
          <button
            className={panel === 'settings' ? 'nav-item selected' : 'nav-item'}
            onClick={() => setPanel('settings')}
          >
            <Cog size={19} />
            {t('nav.settings')}
          </button>
          <button
            className={panel === 'upgrade' ? 'nav-item selected' : 'nav-item'}
            onClick={() => {
              setUpgradeReason('')
              setPanel('upgrade')
            }}
          >
            <Crown size={19} />
            {t('nav.upgrade')}
          </button>
          {(moderator || moderationOpen) && (
            <button
              className={panel === 'moderation' ? 'nav-item selected' : 'nav-item'}
              onClick={() => {
                setPanel('moderation')
                if (!moderator) {
                  void fetch('/api/moderation/claim', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: '{}',
                  })
                    .then((response) => (response.ok ? response.json() : null))
                    .then(() => setModerator(true))
                    .catch(() => {})
                }
              }}
            >
              <ShieldAlert size={19} />
              {t('nav.moderation')}
            </button>
          )}
          <button
            className="nav-item"
            onClick={() => {
              setBoardPool(categoryFor(minutes, increment))
              setBoardOpen(true)
            }}
          >
            <Trophy size={19} />
            {t('nav.leaderboard')}
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setConfirm('help')}>
            <CircleHelp size={18} />
            {t('nav.howToPlay')}
          </button>
          <div className="account">
            <div className="account-avatar">
              {(session?.name || t('app.guestShort')).slice(0, 1)}
            </div>
            <div>
              <strong>
                {session?.signedIn ? session.name : t('app.guestPlayer')}
              </strong>
              {session?.signedIn && session.ratings && (
                <span className="account-rating">
                  {session.ratings[categoryFor(minutes, increment)].rating}{' '}
                  {t('pool.' + categoryFor(minutes, increment))}
                </span>
              )}
              {session?.signedIn ? (
                <button
                  onClick={() => {
                    void api('/auth/signout', {}).catch(() => {})
                    void api<Session>('/session', {}).then(setSession).catch(() => {})
                  }}
                >
                  {t('app.signOut')}
                </button>
              ) : (
                <button onClick={() => setAccountOpen(true)}>
                  Sign in <ArrowRight size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
      <main>
        <header className="page-header">
          <div>
            <h1>
              {t(headerTitleKey)}
            </h1>
          </div>
          <div className="header-actions">
            <NotificationBell
              enabled={!!session}
              onOpen={(next) => {
                setPanel(next)
              }}
            />
            <span className="quiet-badge">
              <i /> {t(headerSubKey)}
            </span>
            <button
              className="icon-button"
              aria-label={t('app.openBoardSettings')}
              title={t('app.boardSettings')}
              onClick={() => setPanel('settings')}
            >
              <Palette size={19} />
            </button>
          </div>
        </header>
        <ModerationBanner restrictionSelf={restrictionSelf} onReload={loadRestrictionSelf} />
        {offline && (
          <div className="notice-banner" role="status">
            <span>{t('offline.line')}</span>
          </div>
        )}
        {notice && (
          <div className="notice-banner" role="status">
            <span>{notice === '__OFFLINE__' ? t('offline.action') : notice}</span>
            <button
              className="icon-button"
              aria-label={t('app.dismissNotice')}
              onClick={() => setNotice('')}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {error && (
          <div className="error-banner" role="alert">
            <span>{error === '__OFFLINE__' ? t('offline.action') : error}</span>
            <button
              className="icon-button"
              aria-label={t('app.dismissError')}
              onClick={() => setError('')}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <Suspense fallback={null}>
        {panel === 'settings' ? (
          <SettingsPanel
            onSaved={applyPreferences}
            onOpenProfile={() => setPanel('profile')}
            onOpenUpgrade={(reason) => {
              setUpgradeReason(reason ?? '')
              setPanel('upgrade')
            }}
          />
        ) : panel === 'upgrade' ? (
          <UpgradePanel reason={upgradeReason} />
        ) : panel === 'moderation' ? (
          <ModerationPanel />
        ) : panel === 'watch' ? (
          <WatchPanel
            preferences={preferences}
            initialGameId={watchTarget}
            initialPlayer={watchPlayer}
            onConsumeInitial={() => {
              setWatchTarget('')
              setWatchPlayer('')
            }}
          />
        ) : panel === 'explorer' ? (
          <ExplorerPanel
            initialMoves={explorerSeed ?? undefined}
            onOpenAnalysis={(seed) => {
              setAnalysisSeed(seed)
              setPanel('analysis')
            }}
            onPlayOpening={(seed) => {
              setOpeningSeed(seed)
              startPracticeWith(seed)
            }}
          />
        ) : panel === 'calibration' ? (
          <CalibrationPanel onOpenGame={(next) => openGame(next)} />
        ) : panel === 'repertoire' ? (
          <RepertoirePanel
            preferences={preferences}
            onOpenExplorer={() => setPanel('explorer')}
          />
        ) : panel === 'analysis' ? (
          <AnalysisBoard
            initialMoves={analysisSeed ?? undefined}
            onOpenExplorer={(seed) => {
              setExplorerSeed(seed)
              setPanel('explorer')
            }}
          />
        ) : panel === 'puzzles' ? (
          <PuzzlesPanel onOpenProfile={() => setPanel('profile')} />
        ) : panel === 'rush' ? (
          <RushPanel onOpenProfile={() => setPanel('profile')} />
        ) : panel === 'lessons' ? (
          <LessonsPanel onOpenProfile={() => setPanel('profile')} />
        ) : panel === 'tournaments' ? (
          <TournamentsPanel
            signedIn={!!session?.signedIn}
            onOpenGame={(next) => openGame(next)}
          />
        ) : panel === 'challenges' ? (
          <ChallengesPanel
            onOpenGame={(next) => openGame(next)}
            initialOpponent={challengeTarget}
            onConsumeInitial={() => setChallengeTarget('')}
          />
        ) : panel === 'friends' ? (
          <FriendsPanel
            onChallenge={(username) => {
              setChallengeTarget(username)
              setPanel('challenges')
            }}
          />
        ) : panel === 'messages' ? (
          <MessagesPanel
            onOpenProfile={(username) => {
              setProfileTarget(username)
              setPanel('profile')
            }}
            initialUsername={messageTarget}
            onConsumeInitial={() => setMessageTarget('')}
          />
        ) : panel === 'forums' ? (
          <ForumsPanel
            onOpenProfile={(username) => {
              setProfileTarget(username)
              setPanel('profile')
            }}
          />
        ) : panel === 'clubs' ? (
          <ClubsPanel
            onOpenProfile={(username) => {
              setProfileTarget(username)
              setPanel('profile')
            }}
          />
        ) : panel === 'bots' ? (
          <BotsPanel
            bots={bots}
            tiers={botTiers}
            loading={botsLoading}
            error={botsError}
            busy={busy}
            onStart={startBotGame}
            cpuElo={cpuElo}
            onCpuElo={setCpuElo}
            onPractice={() => startPracticeWith(openingSeed)}
            engineSource={botEngine?.source}
            engineDetail={botEngine?.detail}
          />
        ) : panel === 'profile' ? (
          <ProfilePanel
            initialUsername={profileTarget}
            onConsumeInitial={() => setProfileTarget('')}
            onMessage={(username) => {
              setMessageTarget(username)
              setPanel('messages')
            }}
            onOpenWatch={(username) => {
              setWatchPlayer(username)
              setPanel('watch')
            }}
            onOpenWatchGame={(id) => {
              setWatchTarget(id)
              setPanel('watch')
            }}
          />
        ) : (
        <div className="game-layout">
          <section className="board-column" aria-label={t('app.game')}>
            <PlayerBar
              color={topColor}
              name={
                player(topColor)?.name ||
                (current ? t('app.waitingSomeone') : t('play.opponent'))
              }
              ms={clock(topColor)}
              active={!!active && turn === topColor}
              you={current?.seat === topColor}
              waiting={waiting && !player(topColor)}
              connected={peers > 1}
              days={current?.days}
              rating={
                topColor === 'w' ? current?.whiteRating : current?.blackRating
              }
              botAvatar={botAvatar(topColor)}
            />
            {topCaptured.length > 0 && (
              <div className="captured-strip phone-only" aria-label={t('board.captured')}>
                <span className="captured-label">{t('board.captured')}</span>
                {topCaptured.join('')}
              </div>
            )}
            <Board
              fen={visible.fen || blank.fen()}
              pgn={visible.pgn}
              moves={current?.moves.slice(
                0,
                review ?? current.moves.length,
              )}
              variant={current?.variant}
              startFen={current?.startFen}
              orientation={orientation}
              turn={turn}
              enabled={
                !!active &&
                current?.seat === turn &&
                review === null &&
                !busy &&
                !pendingMove
              }
              pieceSet={preferences.pieces}
              coordinates={preferences.coordinates}
              onMove={move}
            />
            {pendingMove && (
              <div className="move-confirm" role="group" aria-label={t('app.confirmMove')}>
                <span>{t('app.confirmMoveQ')}</span>
                <button className="primary-button" onClick={sendPendingMove}>
                  Confirm move
                </button>
                <button
                  className="text-button"
                  onClick={() => setPendingMove(null)}
                >
                  Cancel
                </button>
              </div>
            )}
            <PlayerBar
              color={bottomColor}
              name={
                player(bottomColor)?.name ||
                (current ? t('app.waitingSomeone') : session?.name || t('app.youWord'))
              }
              ms={clock(bottomColor)}
              active={!!active && turn === bottomColor}
              you={!current || current?.seat === bottomColor}
              waiting={waiting && !player(bottomColor)}
              days={current?.days}
              rating={
                bottomColor === 'w'
                  ? current?.whiteRating
                  : current?.blackRating
              }
              botAvatar={botAvatar(bottomColor)}
            />
            {bottomCaptured.length > 0 && (
              <div className="captured-strip phone-only" aria-label={t('board.captured')}>
                <span className="captured-label">{t('board.captured')}</span>
                {bottomCaptured.join('')}
              </div>
            )}
            <div className="board-footer">
              <span className={active || botThinking ? 'turn-status' : ''}>
                {(active || botThinking) && <i />}
                {botThinking ? (
                  <span className="bot-thinking">
                    <LoaderCircle className="spin" size={12} />
                    {(current?.seat === 'w'
                      ? current?.black?.name
                      : current?.white?.name) ?? t('app.botLabel')}{' '}
                    {t('app.thinking')}
                  </span>
                ) : review !== null ? (
                  t('app.moveNOf', { n: Math.ceil(review / 2) })
                ) : (
                  status
                )}
              </span>
              <div>
                <button
                  className="icon-button phone-only board-sheet-toggle"
                  title={t('board.moves')}
                  aria-label={t('board.moves')}
                  aria-expanded={phoneSheet}
                  onClick={() => setPhoneSheet((value) => !value)}
                >
                  <List size={17} />
                </button>
                <button
                  className="icon-button"
                  title={t('board.flip')}
                  aria-label={t('board.flip')}
                  onClick={() => setFlipped(!flipped)}
                >
                  <ArrowDownUp size={17} />
                </button>
                <button
                  className="icon-button"
                  title={sound ? t('app.muteSound') : t('app.enableSound')}
                  aria-label={sound ? t('app.muteSound') : t('app.enableSound')}
                  onClick={() =>
                    savePreferences({ ...preferences, sound: !sound })
                  }
                >
                  {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
                </button>
              </div>
            </div>
          </section>
          <aside className="game-panel">
            {panel === 'history' ? (
              <>
                <div className="panel-heading">
                  <h2>{t('app.yourGames')}</h2>
                  <button
                    className="icon-button"
                    aria-label={t('app.backToPlay')}
                    onClick={() => setPanel('play')}
                  >
                    <X size={18} />
                  </button>
                </div>
                {stats && (
                  <div className="stats">
                    <div>
                      <strong>{stats.played}</strong>
                      <span>{t('app.played')}</span>
                    </div>
                    <div>
                      <strong>{stats.wins || 0}</strong>
                      <span>{t('app.won')}</span>
                    </div>
                    <div>
                      <strong>{stats.draws || 0}</strong>
                      <span>{t('app.drawn')}</span>
                    </div>
                    <div>
                      <strong>
                        {stats.played - (stats.wins || 0) - (stats.draws || 0)}
                      </strong>
                      <span>{t('app.lost')}</span>
                    </div>
                  </div>
                )}
                <div className="history-list">
                  {games.length ? (
                    games.map((g) => (
                      <button
                        className="history-game"
                        key={g.id}
                        onClick={() =>
                          run(async () =>
                            openGame(await api<PublicGame>(`/games/${g.id}`)),
                          )
                        }
                      >
                        <div>
                          <strong>
                            {(g.seat === 'w' ? g.black : g.white)?.name ||
                              t('app.openSeat')}
                          </strong>
                          <span>
                            {formatDate(g.createdAt, language, { month: 'short', day: 'numeric' })}{' '}
                            ·{' '}
                            {g.days
                              ? `${g.days}d`
                              : `${g.minutes} + ${g.increment}`}
                            {g.variant !== 'standard' &&
                              ` · ${variantName(g.variant)}`}
                          </span>
                        </div>
                        <span className="game-result">
                          {g.result ||
                            (g.status === 'waiting'
                              ? t('app.waiting')
                              : g.status === 'cancelled'
                                ? t('app.cancelled')
                                : t('app.inPlay'))}
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))
                  ) : (
                    <div className="empty-history">
                      <History size={30} strokeWidth={1.3} />
                      <p>{t('app.firstGame')}</p>
                      <button
                        className="text-button"
                        onClick={() => setPanel('play')}
                      >
                        {t('app.letsPlay')} <ArrowRight size={15} />
                      </button>
                    </div>
                  )}
                </div>
                {!session?.signedIn && (
                  <button
                    className="signin-note"
                    onClick={() => setAccountOpen(true)}
                  >
                    Sign in to save your record <ArrowRight size={15} />
                  </button>
                )}
              </>
            ) : current ? (
              <>
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">
                      {practice
                        ? t('app.practice')
                        : current.botId
                          ? t('app.botCasual')
                          : current.public
                            ? t('app.openGame')
                            : t('app.friendly')}
                    </span>
                    <h2>
                      {current.days ? (
                        <>
                          {current.days}{' '}
                          {current.days === 1 ? 'day' : 'days'}
                        </>
                      ) : (
                        <>
                          {current.minutes}{' '}
                          <span className="time-plus">+</span>{' '}
                          {current.increment}
                        </>
                      )}
                      <small>{t('pool.' + current.pool)}</small>
                      {current.variant !== 'standard' && (
                        <em className="variant-chip">
                          {variantName(current.variant)}
                        </em>
                      )}
                      {current.tournamentId && (
                        <em className="variant-chip tournament-chip">
                          Tournament
                          {current.tournamentRound
                            ? ` · Round ${current.tournamentRound}`
                            : ''}
                        </em>
                      )}
                    </h2>
                  </div>
                  <button
                    className="icon-button"
                    aria-label={t('app.returnLobby')}
                    title={t('app.returnLobby')}
                    onClick={home}
                  >
                    <ArrowLeft size={18} />
                  </button>
                </div>
                {waiting ? (
                  <div className="waiting-content">
                    <div className="waiting-symbol">
                      <Piece type="n" color="w" />
                      <span className="waiting-pulse" />
                    </div>
                    <h3>
                      {current.seat ? t('app.waitingPlayer') : 'Join this game'}
                    </h3>
                    {current.seat ? (
                      <>
                        <div className="invite-code">
                          <span>{current.code}</span>
                          <button
                            className="icon-button"
                            title={t('app.copyCode')}
                            aria-label={t('app.copyCode')}
                            onClick={() =>
                              run(async () => {
                                await navigator.clipboard.writeText(
                                  current.code,
                                )
                                setCopied(true)
                                setTimeout(() => setCopied(false), 2200)
                              })
                            }
                          >
                            {copied ? <Check size={16} /> : <Copy size={16} />}
                          </button>
                        </div>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={copy}
                        >
                          {copied ? <Check size={17} /> : <Link2 size={17} />}{' '}
                          {copied ? t('app.copied') : t('app.copyLink')}
                        </button>
                        <span className="waiting-note">
                          {current.public
                            ? t('app.alsoLobby1')
                            : 'Anyone with the link can join.'}
                        </span>
                        <button
                          className="text-button muted"
                          onClick={() => action('cancel')}
                          disabled={busy}
                        >
                          Cancel game
                        </button>
                      </>
                    ) : (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => join(current.id)}
                      >
                        Join game <ArrowRight size={18} />
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {current.variant !== 'standard' && (
                      <div className="variant-state">
                        <strong>{variantName(current.variant)}</strong>
                        {current.variant === 'threecheck' && (
                          <span>
                            Checks: White {current.checks.w}, Black{' '}
                            {current.checks.b} — first to three wins
                          </span>
                        )}
                        {current.variant === 'horde' && (
                          <span>{t('app.hordePawns', { n: pawnCount(visible.fen, 'w') })}</span>
                        )}
                        {current.variant === 'atomic' && (
                          <span>
                            Captures explode every adjacent piece except pawns.
                          </span>
                        )}
                        {current.variant === 'antichess' && (
                          <span>
                            Captures are forced; lose every piece or take the king to
                            win.
                          </span>
                        )}
                        {current.variant === 'chess960' && (
                          <span>
                            Random back rank — castling rights:{' '}
                            {current.startFen.split(' ')[2] === '-'
                              ? 'none'
                              : current.startFen.split(' ')[2]} (Chess960 rules).
                          </span>
                        )}
                        {current.variant === 'crazyhouse' && (
                          <span>
                            Pockets — White{' '}
                            {(() => {
                              const pocket = pocketCounts(visible.fen, 'w')
                              return `Q${pocket.queen} R${pocket.rook} B${pocket.bishop} N${pocket.knight} P${pocket.pawn}`
                            })()}
                            {' · '}Black{' '}
                            {(() => {
                              const pocket = pocketCounts(visible.fen, 'b')
                              return `Q${pocket.queen} R${pocket.rook} B${pocket.bishop} N${pocket.knight} P${pocket.pawn}`
                            })()}
                            {' — captured pieces can be dropped.'}
                          </span>
                        )}
                        {current.variant === 'racingkings' && (
                          <span>
                            White king {kingSquare('racingkings', visible.fen, 'w') ?? '—'}
                            {' · '}Black king{' '}
                            {kingSquare('racingkings', visible.fen, 'b') ?? '—'} — first
                            king to the eighth rank wins.
                          </span>
                        )}
                      </div>
                    )}
                    <div className="game-state">
                      <span>
                        <i
                          className={`connection-dot ${connection === 'connected' || practice ? 'online' : ''}`}
                        />
                        {current.status === 'finished'
                          ? t('app.gameComplete')
                          : practice
                            ? t('app.playingHouse')
                            : current.botId
                              ? t('app.botGame')
                              : connection === 'connected'
                                ? t('app.connected')
                                : t('app.syncing')}
                      </span>
                      <span>
                        {current.seat
                          ? current.seat === 'w'
                            ? t('app.youreWhite')
                            : 'You’re black'
                          : 'Spectating'}
                      </span>
                    </div>
                    {current.status === 'finished' && (
                      <div className="result-card">
                        <Trophy size={25} strokeWidth={1.5} />
                        <h3>
                          {current.result === '½-½'
                            ? t('app.drawWell')
                            : t('app.winsLine', { name: current.result === '1-0' ? t('common.white') : t('common.black') })}
                        </h3>
                        <span>{current.reason}</span>
                        <strong>{current.result}</strong>
                        {ratingDelta && (
                          <span className="rating-delta">{ratingDelta}</span>
                        )}
                        {current.moves.length > 0 &&
                          supportsReview(current.variant) && (
                            <button className="secondary" onClick={startReview}>
                              Analyse game
                            </button>
                          )}
                        {current.botId && current.seat ? (
                          <>
                            <button
                              className="secondary"
                              onClick={() => reopenBot(current)}
                              disabled={busy}
                            >
                              Rematch vs {opponentLabel}
                            </button>
                            <button
                              className="text-button"
                              onClick={() => setPanel('bots')}
                            >
                              Choose another bot
                            </button>
                          </>
                        ) : (
                          <>
                            {!practice &&
                              current.white &&
                              current.black &&
                              !current.rematchGameId &&
                              !!current.seat &&
                              (current.rematchOffer ? (
                                current.rematchOffer === current.seat ? (
                                  <span className="rematch-note">
                                    Rematch offered — waiting for your opponent
                                  </span>
                                ) : (
                                  <button
                                    className="secondary"
                                    onClick={() => action('rematch')}
                                    disabled={busy}
                                  >
                                    Accept rematch
                                  </button>
                                )
                              ) : (
                                <button
                                  className="secondary"
                                  onClick={() => action('rematch')}
                                  disabled={busy}
                                >
                                  Rematch
                                </button>
                              ))}
                            <button
                              className="primary"
                              onClick={() => (practice ? startPracticeWith(openingSeed) : home())}
                            >
                              Play again <RotateCcw size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {current.status === 'cancelled' ? (
                      <div className="empty-history">
                        <p>{t('app.gameCancelled')}</p>
                        <button className="primary" onClick={home}>
                          New game
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="moves-heading">
                          <span>{t('app.moves')}</span>
                          {count > 0 && (
                            <button
                              className="text-button"
                              onClick={() => {
                                const blob = new Blob([current.pgn], {
                                    type: 'application/x-chess-pgn',
                                  }),
                                  url = URL.createObjectURL(blob),
                                  a = document.createElement('a')
                                a.href = url
                                a.download = 'rook-game.pgn'
                                a.click()
                                URL.revokeObjectURL(url)
                              }}
                            >
                              Export
                            </button>
                          )}
                        </div>
                        <div className="move-list" ref={moveList}>
                          {count ? (
                            Array.from(
                              { length: Math.ceil(count / 2) },
                              (_, i) => (
                                <div className="move-row" key={i}>
                                  <span>{i + 1}.</span>
                                  {[i * 2, i * 2 + 1].map((index) => (
                                    <button
                                      key={index}
                                      disabled={!current.moves[index]}
                                      className={
                                        (review ?? count) === index + 1
                                          ? 'current-move'
                                          : ''
                                      }
                                      onClick={() =>
                                        setReview(
                                          index + 1 === count
                                            ? null
                                            : index + 1,
                                        )
                                      }
                                    >
                                      {current.moves[index] || ''}
                                      {!!explosions[index]?.length && (
                                        <em
                                          className="boom-marker"
                                          title={t('app.exploded', { list: explosions[index].join(', ') })}
                                        >
                                          ✳
                                        </em>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              ),
                            )
                          ) : (
                            <div className="empty-moves">
                              <span>1.</span>
                              <span>{t('app.whiteToMove')}</span>
                            </div>
                          )}
                        </div>
                        <div className="replay-controls">
                          <button
                            className="icon-button"
                            aria-label={t('app.firstPosition')}
                            disabled={!count}
                            onClick={() => setReview(0)}
                          >
                            <ChevronFirst size={19} />
                          </button>
                          <button
                            className="icon-button"
                            aria-label={t('app.prevMove')}
                            disabled={!count || review === 0}
                            onClick={() =>
                              setReview(Math.max(0, (review ?? count) - 1))
                            }
                          >
                            <ChevronLeft size={19} />
                          </button>
                          <button
                            className="icon-button"
                            aria-label={t('app.nextMove')}
                            disabled={review === null}
                            onClick={() =>
                              setReview(
                                (review ?? count) + 1 >= count
                                  ? null
                                  : (review ?? count) + 1,
                              )
                            }
                          >
                            <ChevronRight size={19} />
                          </button>
                          <button
                            className="icon-button"
                            aria-label={t('app.liveBoard')}
                            disabled={review === null}
                            onClick={() => setReview(null)}
                          >
                            <ChevronLast size={19} />
                          </button>
                        </div>
                      </>
                    )}
                    {!practice && !current.botId && (game || current.seat) && (
                      <section className="chat">
                        <button
                          className="chat-heading"
                          onClick={() => setChatOpen(!chatOpen)}
                          aria-expanded={chatOpen}
                        >
                          <span>
                            <MessageCircle size={14} /> {t('app.chat')}
                          </span>
                          <small>
                            {chat.length ? `${chat.length}  ` : ''}
                            {chatOpen ? t('app.hide') : t('app.show')}
                          </small>
                        </button>
                        {chatOpen && (
                          <>
                            <div className="chat-log">
                              {chat.length ? (
                                chat.map((m) => (
                                  <div
                                    key={m.id}
                                    className={`chat-line ${m.mine ? 'mine' : ''}`}
                                  >
                                    <strong>{m.mine ? t('app.youWord') : m.name}</strong>
                                    <span>{m.body}</span>
                                  </div>
                                ))
                              ) : (
                                <p className="chat-empty">
                                  {current.seat
                                    ? 'Say hello. Messages are visible to both players.'
                                    : 'Spectators can follow the players’ chat.'}
                                </p>
                              )}
                            </div>
                            {current.seat ? (
                              <>
                                <form
                                  className="chat-form"
                                  onSubmit={(e) => {
                                    e.preventDefault()
                                    sendChat(chatText)
                                  }}
                                >
                                  <input
                                    value={chatText}
                                    maxLength={300}
                                    placeholder={t('app.message')}
                                    aria-label={t('app.chatMessage')}
                                    onChange={(e) => setChatText(e.target.value)}
                                  />
                                  <button
                                    disabled={chatBusy || !chatText.trim()}
                                    aria-label={t('app.sendMessage')}
                                  >
                                    <ArrowRight size={15} />
                                  </button>
                                </form>
                                {!chat.length && (
                                  <div className="chat-quick">
                                    {['Good luck!', 'Nice move!', 'Good game!'].map(
                                      (phrase) => (
                                        <button
                                          key={phrase}
                                          onClick={() => sendChat(phrase)}
                                          disabled={chatBusy}
                                        >
                                          {phrase}
                                        </button>
                                      ),
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <p className="chat-empty">
                                Only seated players can send messages.
                              </p>
                            )}
                          </>
                        )}
                      </section>
                    )}
                    {!practice && current.takebackOffer && active && (
                      <div className="draw-notice">
                        {current.takebackOffer === current.seat ? (
                          <span>{t('app.takebackReq')}</span>
                        ) : (
                          <>
                            <span>{t('app.takebackQ')}</span>
                            <button onClick={() => action('takeback')}>
                              Accept
                            </button>
                            <button onClick={() => action('takeback-decline')}>
                              Decline
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {current.drawOffer && active && (
                      <div className="draw-notice">
                        {current.drawOffer === current.seat ? (
                          <span>{t('app.drawOfferedWait')}</span>
                        ) : current.seat ? (
                          <>
                            <span>{t('app.drawQ')}</span>
                            <button onClick={() => action('draw')}>
                              Accept
                            </button>
                            <button onClick={() => action('decline')}>
                              Decline
                            </button>
                          </>
                        ) : (
                          <span>
                            Draw offered by{' '}
                            {current.drawOffer === 'w' ? 'White' : 'Black'} —
                            only the players can answer it.
                          </span>
                        )}
                      </div>
                    )}
                    {active && current.seat && (
                      <div className="game-actions">
                        {!practice && current.moves.length === 0 && (
                          <button
                            onClick={() => setConfirm('abort')}
                            disabled={busy}
                          >
                            <X size={15} />
                            Abort
                          </button>
                        )}
                        {!practice && (
                          <button
                            onClick={() => action('draw')}
                            disabled={busy || !!current.drawOffer}
                          >
                            <span className="draw-icon">½</span>{t('app.offerDraw')}
                          </button>
                        )}
                        {!practice && current.moves.length > 0 && (
                          <button
                            onClick={() => action('takeback')}
                            disabled={busy || !!current.takebackOffer}
                          >
                            <RotateCcw size={15} />
                            Takeback
                          </button>
                        )}
                        <button
                          onClick={() => setConfirm('resign')}
                          disabled={busy}
                        >
                          <Flag size={15} />
                          Resign
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="panel-heading">
                  <h2>{t('app.newGame')}</h2>
                  <span className="panel-emblem">
                    <Swords size={19} />
                  </span>
                </div>
                <div className="new-game-controls">
                  <div className="control-label">{t('app.gameType')}</div>
                  <div className="mode-switch" role="tablist" aria-label={t('app.gameType')}>
                    <button
                      role="tab"
                      aria-selected={days === null}
                      className={days === null ? 'chosen' : ''}
                      onClick={() => setDays(null)}
                    >
                      <Clock3 size={14} /> {t('app.live')}
                    </button>
                    {DAILY_CONTROLS.map((count) => (
                      <button
                        key={count}
                        role="tab"
                        aria-selected={days === count}
                        className={days === count ? 'chosen' : ''}
                        onClick={() => setDays(count)}
                      >
                        <CalendarDays size={14} /> {count}d
                      </button>
                    ))}
                  </div>
                  {days === null ? (
                    <>
                  <div className="control-label">{t('app.timeControl')}</div>
                  <div className="time-controls">
                    {CONTROLS.map((c) => (
                      <button
                        key={`${c.minutes}-${c.increment}`}
                        className={
                          minutes === c.minutes && increment === c.increment
                            ? 'chosen'
                            : ''
                        }
                        onClick={() => {
                          setMinutes(c.minutes)
                          setIncrement(c.increment)
                        }}
                      >
                        <strong>
                          {c.minutes} <span>+</span> {c.increment}
                        </strong>
                        <small>
                          {t('pool.' + categoryFor(c.minutes, c.increment))}
                        </small>
                      </button>
                    ))}
                  </div>
                  <div className="custom-control">
                    <label>
                      {t('app.minutes')}
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={minutes}
                        onChange={(event) =>
                          setMinutes(
                            Math.max(
                              1,
                              Math.min(60, Number(event.target.value) || 1),
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      {t('app.increment')}
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={increment}
                        onChange={(event) =>
                          setIncrement(
                            Math.max(
                              0,
                              Math.min(60, Number(event.target.value) || 0),
                            ),
                          )
                        }
                      />
                    </label>
                    <span className="control-category">
                      {t('pool.' + categoryFor(minutes, increment))}
                    </span>
                  </div>
                    </>
                  ) : (
                    <p className="daily-note">
                      <CalendarDays size={15} /> {t('app.perMove', { n: days, w: days === 1 ? t('app.dayWord') : t('app.daysWord') })}. {t('app.dailyNote')}
                    </p>
                  )}
                  <label className="rated-toggle">
                    <input
                      type="checkbox"
                      checked={rated}
                      disabled={!session?.signedIn || variant !== 'standard'}
                      onChange={(event) => setRated(event.target.checked)}
                    />
                    <span>
                      {t('app.ratedGame')}
                      <small>
                        {variant !== 'standard'
                          ? t('app.variantsCasual')
                          : session?.signedIn
                            ? `${session.ratings?.[days ? 'daily' : categoryFor(minutes, increment)]?.rating ?? 1500} ${t('pool.' + (days ? 'daily' : categoryFor(minutes, increment)))}`
                            : t('app.signInRated')}
                      </small>
                    </span>
                  </label>
                  <div className="control-label">{t('app.variant')}</div>
                  <div className="variant-controls" role="tablist" aria-label={t('app.variant')}>
                    {VARIANTS.map((entry) => (
                      <button
                        key={entry.id}
                        role="tab"
                        aria-selected={variant === entry.id}
                        className={variant === entry.id ? 'chosen' : ''}
                        onClick={() => setVariant(entry.id)}
                      >
                        <strong>{variantName(entry.id)}</strong>
                        <small>{variantNote(entry.id)}</small>
                      </button>
                    ))}
                  </div>
                  <div className="side-controls">
                    <span>{t('app.playAs')}</span>
                    <div role="group" aria-label={t('app.yourPieces')}>
                      <button
                        className={color === 'w' ? 'chosen' : ''}
                        aria-label={t('common.white')}
                        aria-pressed={color === 'w'}
                        title={t('common.white')}
                        onClick={() => setColor('w')}
                      >
                        <Piece type="k" color="w" />
                      </button>
                      <button
                        className={color === 'random' ? 'chosen' : ''}
                        aria-label={t('app.randomSide')}
                        aria-pressed={color === 'random'}
                        title={t('common.random')}
                        onClick={() => setColor('random')}
                      >
                        <Shuffle size={19} />
                      </button>
                      <button
                        className={color === 'b' ? 'chosen' : ''}
                        aria-label={t('common.black')}
                        aria-pressed={color === 'b'}
                        title={t('common.black')}
                        onClick={() => setColor('b')}
                      >
                        <Piece type="k" color="b" />
                      </button>
                    </div>
                  </div>
                  <button
                    className="primary"
                    disabled={busy || !ready || days !== null || variant !== 'standard'}
                    title={
                      days !== null || variant !== 'standard'
                        ? t('app.quickLive')
                        : undefined
                    }
                    onClick={quick}
                  >
                    {busy ? (
                      <LoaderCircle className="spin" size={18} />
                    ) : (
                      <Swords size={18} />
                    )}
                    {t('app.quickMatch')}
                    <ArrowRight size={17} />
                  </button>
                  <button
                    className="secondary"
                    disabled={busy || !ready}
                    onClick={() => create(true)}
                  >
                    <Users size={17} />{' '}
                    {days ? t('app.dailyChallenge') : t('app.playOnline')}
                  </button>
                  <button
                    className="secondary"
                    disabled={busy || !ready}
                    onClick={() => create(false)}
                  >
                    <Link2 size={17} />
                    {t('app.inviteFriend')}
                  </button>
                  <button
                    className="secondary"
                    disabled={!ready}
                    onClick={() => setPanel('bots')}
                  >
                    <BotIcon size={17} /> {t('app.playBotBtn')}
                    <ArrowRight size={16} />
                  </button>
                </div>
                <div className="lobby">
                  <div className="lobby-heading">
                    <h3>{t('app.openGames')}</h3>
                    <span className="count-badge">{lobby.length}</span>
                    <button
                      className="icon-button"
                      title={t('app.joinCode')}
                      aria-label={t('app.joinCode')}
                      onClick={() => setJoinOpen(true)}
                    >
                      <Plus size={17} />
                    </button>
                  </div>
                  {lobby.length ? (
                    <div className="lobby-list">
                      {lobby.map((g) => (
                        <button
                          key={g.id}
                          onClick={() => join(g.id)}
                          disabled={busy}
                        >
                          <div className="lobby-avatar">
                            <Users size={16} />
                          </div>
                          <div>
                            <strong>{(g.white || g.black)?.name}</strong>
                            <span>
                              {g.days
                                ? t('app.perMove', { n: g.days, w: g.days === 1 ? t('app.dayWord') : t('app.daysWord') })
                                : `${g.minutes} + ${g.increment}`}{' '}
                              · {t('pool.' + g.pool)}
                              {g.variant !== 'standard' &&
                                ` · ${variantName(g.variant)}`}
                            </span>
                          </div>
                          <ArrowRight size={17} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-lobby">
                      <Users size={24} strokeWidth={1.3} />
                      <p>{t('app.noOpen')}</p>
                    </div>
                  )}
                  <button
                    className="text-button join-code"
                    onClick={() => setJoinOpen(true)}
                  >
                    {t('app.haveCode')} <ArrowRight size={14} />
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
        )}
        </Suspense>
      </main>
      {(joinOpen || confirm) && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setJoinOpen(false)
            setConfirm(null)
          }}
        >
          <section
            className="modal"
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-label={
              joinOpen
                ? 'Join a game'
                : confirm === 'help'
                  ? 'How to play'
                  : confirm === 'abort'
                    ? t('app.abortGame')
                     : t('app.resignGame')
            }
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setJoinOpen(false)
                setConfirm(null)
              }
            }}
          >
            <button
              className="modal-close icon-button"
              aria-label={t('app.closeDialog')}
              onClick={() => {
                setJoinOpen(false)
                setConfirm(null)
              }}
            >
              <X size={19} />
            </button>
            {joinOpen ? (
              <>
                <Link2 className="modal-symbol" size={27} />
                <h2>{t('app.joinGameShort')}</h2>
                {error && (
                  <p role="alert" className="modal-error">
                    {error}
                  </p>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const parsed = code.includes('?game=')
                      ? code.split('?game=')[1]?.split('&')[0]
                      : code.trim().toLowerCase()
                    if (parsed) void join(parsed)
                  }}
                >
                  <label htmlFor="game-code">{t('app.gameCodePh')}</label>
                  <input
                    autoFocus
                    id="game-code"
                    autoComplete="off"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={t('app.codeExample')}
                    required
                  />
                  <button className="primary" disabled={busy || !code.trim()}>
                    {t('app.joinGameBtn')} <ArrowRight size={17} />
                  </button>
                </form>
              </>
            ) : confirm === 'help' ? (
              <>
                <h2>{t('app.makeMove')}</h2>
                <p>
                  Click a piece, then a highlighted square. Or simply drag it.
                </p>
                <p>
                  Invite a friend with a link or join an open game. No account
                  needed.
                </p>
                <button
                  className="primary"
                  autoFocus
                  onClick={() => setConfirm(null)}
                >
                  Got it
                </button>
              </>
            ) : confirm === 'abort' ? (
              <>
                <X className="modal-symbol" size={26} />
                <h2>{t('app.abortQ')}</h2>
                <p>{t('app.abortSub')}</p>
                <div className="modal-actions">
                  <button
                    className="secondary"
                    autoFocus
                    onClick={() => setConfirm(null)}
                  >
                    Keep playing
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      setConfirm(null)
                      void action('abort')
                    }}
                  >
                    Abort game
                  </button>
                </div>
              </>
            ) : (
              <>
                <Flag className="modal-symbol" size={26} />
                <h2>{t('app.resignQ')}</h2>
                <div className="modal-actions">
                  <button
                    className="secondary"
                    autoFocus
                    onClick={() => setConfirm(null)}
                  >
                    Keep playing
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      setConfirm(null)
                      if (practice)
                        setPractice(
                          finish(practice, '0-1', 'Resignation', Date.now()),
                        )
                      else void action('resign')
                    }}
                  >
                    Resign
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
            {accountOpen && (
        <AccountDialog
          onClose={() => setAccountOpen(false)}
          onDone={async () => {
            setAccountOpen(false)
            try {
              setSession(await api<Session>('/session', {}))
            } catch {
              /* The next session check repairs it. */
            }
          }}
        />
      )}
      {searching && (
        <div className="modal-backdrop" onClick={cancelQuick}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={t('app.finding')}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') cancelQuick()
            }}
          >
            <LoaderCircle className="spin modal-symbol" size={28} />
            <h2>{t('app.finding')}</h2>
            <p>
              {rated ? 'Rated' : 'Casual'} · {minutes} + {increment} ·{' '}
              {t('pool.' + categoryFor(minutes, increment))}
            </p>
            <p className="searching-note">
              Searching for {waited}s. The rating range widens while you wait.
            </p>
            <button className="secondary" onClick={cancelQuick}>
              Cancel search
            </button>
          </section>
        </div>
      )}
      {boardOpen && (
        <div className="modal-backdrop" onClick={() => setBoardOpen(false)}>
          <section
            className="modal leaderboard-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t('nav.leaderboard')}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setBoardOpen(false)
            }}
          >
            <LeaderboardPanel
              rows={boardRows}
              pool={boardPool}
              loading={boardLoading}
              onPool={setBoardPool}
              onClose={() => setBoardOpen(false)}
            />
          </section>
        </div>
      )}
      {reviewOpen && (
        <Suspense fallback={null}>
        <div className="modal-backdrop" onClick={closeReview}>
          <section
            className="modal review-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t('watch.review')}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeReview()
            }}
          >
            {current ? (
              <ReviewPanel
                game={{
                  id: current.id,
                  pgn: current.pgn,
                  moves: current.moves,
                  startFen: current.startFen,
                  orientation: current.seat === 'b' ? 'b' : 'w',
                  white: current.white?.name ?? 'White',
                  black: current.black?.name ?? 'Black',
                }}
                report={gameReview}
                loading={reviewLoading}
                error={reviewError}
                onAnalyse={() => void loadReview(current.id, true)}
                onClose={closeReview}
                onOpenUpgrade={() => {
                  closeReview()
                  setUpgradeReason('Game analysis needs Gold or Diamond.')
                  setPanel('upgrade')
                }}
              />
            ) : null}
          </section>
        </div>
        </Suspense>
      )}
      {phoneSheet && (
        <div
          className="move-sheet-backdrop"
          onClick={() => setPhoneSheet(false)}
          aria-hidden="true"
        />
      )}
      <MobileTabs
        panel={panel}
        moderator={moderator}
        onPanel={(next) => setPanel(next)}
        onLeaderboard={() => {
          setBoardPool(categoryFor(minutes, increment))
          setBoardOpen(true)
        }}
        onHowToPlay={() => setConfirm('help')}
      />

    </div>
  )
}

export function App() {
  return (
    <LanguageProvider>
      <AppShell />
    </LanguageProvider>
  )
}
