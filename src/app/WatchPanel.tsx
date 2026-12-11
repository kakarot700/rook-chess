import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock3,
  Eye,
  LoaderCircle,
  Radio,
  RefreshCw,
  Send,
} from 'lucide-react'
import { Board } from './Board'
import { ReviewPanel } from './ReviewPanel'
import type { GameReview } from '../shared/review'
import { isRuleVariant, positionAt } from '../shared/variants'
import { type Variant } from '../shared/game'
import type { Preferences } from '../shared/settings'
import './watch.css'
import { useLang } from './i18n'
import { formatDate, formatTime, translateKey } from '../shared/i18n'

type WatchGame = {
  id: string
  status: 'waiting' | 'playing' | 'finished' | 'cancelled'
  white: { name: string; rating: number | null; title?: string | null } | null
  black: { name: string; rating: number | null; title?: string | null } | null
  featured?: boolean
  tournamentId?: string | null
  tournamentRound?: number | null
  minutes: number
  increment: number
  days: number | null
  variant: Variant
  rated: boolean
  moveCount: number
  fen: string
  startFen: string
  pgn: string
  moves: string[]
  turn: 'w' | 'b'
  whiteMs: number
  blackMs: number
  result: '1-0' | '0-1' | '½-½' | null
  reason: string | null
  startedAt: number
  finishedAt: number | null
  runningMs: number
  serverNow: number
  bot: { side: 'w' | 'b'; name: string; rating: number } | null
}

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/api${path}`, { cache: 'no-store' })
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || '')
  return body as T
}

function clockText(ms: number, days: number | null) {
  if (days) {
    const hours = Math.ceil(Math.max(0, ms) / 3600000)
    return `${Math.floor(hours / 24)}d ${hours % 24}h`
  }
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
function liveClock(
  game: WatchGame,
  colour: 'w' | 'b',
  now: number,
  syncedAt: number,
) {
  const base = colour === 'w' ? game.whiteMs : game.blackMs
  if (game.status !== 'playing' || game.turn !== colour) return base
  return Math.max(0, base - Math.max(0, now - syncedAt))
}
function prefixMoves(game: WatchGame, plies: number) {
  return game.moves.slice(0, Math.max(0, Math.min(plies, game.moves.length)))
}
/** A PGN of the shown prefix, so the board keeps stable piece identities. */
function prefixPgn(game: WatchGame, plies: number) {
  if (isRuleVariant(game.variant)) return ''
  try {
    const chess = new Chess(game.startFen)
    for (const san of prefixMoves(game, plies)) chess.move(san)
    return chess.pgn()
  } catch {
    return game.pgn
  }
}


type ChatMessage = { id: string; name: string; body: string; createdAt: number; mine: boolean }
function WatchChat({ gameId }: { gameId: string }) {
  const { t } = useLang()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const listRef = useRef<HTMLUListElement | null>(null)
  const seen = useRef(0)

  const load = useCallback(async (quiet = false) => {
    try {
      const body = await api<{ messages: ChatMessage[] }>(`/watch/games/${encodeURIComponent(gameId)}/chat${seen.current ? `?after=${seen.current}` : ''}`)
      if (body.messages.length) {
        setMessages((current) => {
          const ids = new Set(current.map((m) => m.id))
          const merged = [...current, ...body.messages.filter((m) => !ids.has(m.id))]
          return merged.slice(-100)
        })
        seen.current = Math.max(...body.messages.map((m) => m.createdAt), seen.current)
      }
      setLoaded(true)
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message || t('watch.chatErr'))
    }
  }, [gameId, t])

  useEffect(() => {
    seen.current = 0
    setMessages([])
    setLoaded(false)
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load(true) }, 4000)
    return () => clearInterval(timer)
  }, [load])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  const send = async (event: { preventDefault: () => void }) => {
    event.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy(true); setError('')
    try {
      const response = await fetch(`/api/watch/games/${encodeURIComponent(gameId)}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      const payload = (await response.json()) as { message?: ChatMessage; error?: string }
      if (!response.ok || !payload.message) throw new Error(payload.error || t('watch.chatErr'))
      setMessages((current) => [...current, payload.message!].slice(-100))
      seen.current = Math.max(seen.current, payload.message.createdAt)
      setText('')
    } catch (err) {
      setError((err as Error).message || t('watch.chatErr'))
    } finally { setBusy(false) }
  }

  return (
    <section className="watch-chat" aria-label={t('watch.chatTitle')}>
      <div className="watch-chat-head">
        <h3>{t('watch.chatTitle')}</h3>
      </div>
      {loaded && !messages.length ? (
        <p className="watch-empty">{t('watch.chatEmpty')}</p>
      ) : (
        <ul className="watch-chat-list" ref={listRef}>
          {messages.map((message) => (
            <li key={message.id} className={message.mine ? 'mine' : ''}>
              <span className="watch-chat-name">{message.mine ? t('common.you') : message.name}</span>
              <span className="watch-chat-body">{message.body}</span>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="watch-chat-error" role="alert">{error}</p>}
      <form className="watch-chat-form" onSubmit={(e) => void send(e)}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('watch.chatPlaceholder')}
          aria-label={t('watch.chatPlaceholder')}
          maxLength={300}
        />
        <button type="submit" className="secondary-button" disabled={busy || !text.trim()}>
          <Send size={14} /> {t('common.send')}
        </button>
      </form>
      <p className="watch-chat-note">{t('watch.chatNote')}</p>
    </section>
  )
}

export function WatchPanel({
  initialGameId,
  initialPlayer,
  onConsumeInitial,
  preferences,
}: {
  initialGameId?: string
  initialPlayer?: string
  onConsumeInitial?: () => void
  preferences?: Preferences
}) {
  const { t, language } = useLang()
  const variantLabel = (v: string) => translateKey(language, `variant.${v}.name`)
  const when = (at: number) => `${formatDate(at, language, { month: 'short', day: 'numeric' })} ${formatTime(at, language)}`
  const resultText = (game: WatchGame) => {
    if (!game.result) return game.status === 'playing' ? t('watch.inPlay') : t('watch.noResult')
    const winner = game.result === '1-0' ? t('watch.whiteWins') : game.result === '0-1' ? t('watch.blackWins') : t('watch.draw')
    return game.reason ? `${winner} · ${game.reason}` : winner
  }
  const timeControl = (game: WatchGame) => game.days ? t('watch.dayMove', { n: game.days }) : `${game.minutes}+${game.increment}`
  const running = (ms: number) => {
    const minutes = Math.max(0, Math.floor(ms / 60000))
    if (minutes < 1) return t('watch.underMinute')
    if (minutes < 60) return t('watch.minuteShort', { n: minutes })
    return t('watch.hourShort', { h: Math.floor(minutes / 60), m: minutes % 60 })
  }
  const [live, setLive] = useState<WatchGame[]>([])
  const [archive, setArchive] = useState<WatchGame[]>([])
  const [player, setPlayer] = useState(initialPlayer ?? '')
  const [filterVariant, setFilterVariant] = useState('')
  const [filterResult, setFilterResult] = useState('')
  const [filterRated, setFilterRated] = useState('')
  const [tab, setTab] = useState<'live' | 'archive'>(
    initialPlayer ? 'archive' : 'live',
  )
  const [loading, setLoading] = useState(true)
  const [archiveLoading, setArchiveLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeId, setActiveId] = useState(initialGameId ?? '')
  const [active, setActive] = useState<WatchGame | null>(null)
  const [activeError, setActiveError] = useState('')
  const [activeLoading, setActiveLoading] = useState(false)
  const [ply, setPly] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [liveAt, setLiveAt] = useState(Date.now())
  const [activeAt, setActiveAt] = useState(Date.now())
  const activeStatus = useRef('')
  const lastStatus = useRef('')
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewReport, setReviewReport] = useState<GameReview | null>(null)
  const [reviewLoading, setReviewLoading] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [reviewGame, setReviewGame] = useState<WatchGame | null>(null)

  // Read a stored report first; only ask the server to analyse when none exists.
  const openReview = useCallback(
    async (game: WatchGame, force = false) => {
      setReviewGame(game)
      setReviewOpen(true)
      setReviewError('')
      setReviewReport(null)
      setReviewLoading(true)
      try {
        if (!force) {
          const stored = await api<{ report: GameReview | null }>(
            `/games/${game.id}/analysis`,
          )
          if (stored.report) {
            setReviewReport(stored.report)
            return
          }
        }
        const response = await fetch(
          `/api/games/${game.id}/analyze${force ? '?force=1' : ''}`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          },
        )
        const body = (await response.json()) as {
          report?: GameReview
          error?: string
        }
        if (!response.ok || !body.report)
          throw new Error(body.error || 'The analysis failed.')
        setReviewReport(body.report)
      } catch (err) {
        setReviewError((err as Error).message)
      } finally {
        setReviewLoading(false)
      }
    },
    [],
  )

  const loadLive = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const body = await api<{ games: WatchGame[] }>('/watch/live')
      setLive(body.games)
      setLiveAt(Date.now())
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message || t('watch.err'))
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  const loadArchive = useCallback(
    async (who = '', quiet = false) => {
      if (!quiet) setArchiveLoading(true)
      try {
        const params = new URLSearchParams()
        if (who) params.set('player', who)
        if (filterVariant) params.set('variant', filterVariant)
        if (filterResult) params.set('result', filterResult)
        if (filterRated) params.set('rated', filterRated)
        const query = params.toString()
        const body = await api<{ games: WatchGame[]; player: string | null }>(
          `/watch/archive${query ? `?${query}` : ''}`,
        )
        setArchive(body.games)
        setError('')
      } catch (err) {
        if (!quiet) setError((err as Error).message || t('watch.err'))
      } finally {
        if (!quiet) setArchiveLoading(false)
      }
    },
    [filterVariant, filterResult, filterRated],
  )

  useEffect(() => {
    void loadLive()
  }, [loadLive])

  useEffect(() => {
    void loadArchive(player)
  }, [player, loadArchive])

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void loadLive(true)
    }, 5000)
    return () => clearInterval(timer)
  }, [loadLive])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!initialGameId && !initialPlayer) return
    onConsumeInitial?.()
    // Handed over once by the profile or another panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGameId, initialPlayer])

  useEffect(() => {
    if (!activeId) {
      setActive(null)
      return
    }
    let live = true
    setActiveLoading(true)
    activeStatus.current = ''
    const load = async (quiet: boolean) => {
      try {
        const body = await api<WatchGame>(
          `/watch/games/${encodeURIComponent(activeId)}`,
        )
        if (!live) return
        setActive(body)
        setActiveAt(Date.now())
        activeStatus.current = body.status
        setActiveError('')
      } catch (err) {
        if (live && !quiet) setActiveError((err as Error).message)
      } finally {
        if (live && !quiet) setActiveLoading(false)
      }
    }
    void load(false)
    const timer = setInterval(() => {
      if (!document.hidden && activeStatus.current === 'playing')
        void load(true)
    }, 3000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [activeId])

  useEffect(() => {
    if (!active) return
    if (lastStatus.current === 'playing' && active.status !== 'playing') {
      // A game just ended: refresh the list and move it into the archive.
      void loadLive(true)
      void loadArchive(player, true)
    }
    lastStatus.current = active.status
  }, [active, loadLive, loadArchive, player])

  const open = (id: string) => {
    setActiveId(id)
    setPly(null)
    setActiveError('')
    setActive(null)
    setActiveLoading(true)
  }
  const close = () => {
    setActiveId('')
    setActive(null)
    setPly(null)
    setActiveError('')
  }

  const plies = active ? (ply ?? active.moves.length) : 0
  const snapshot = useMemo(
    () =>
      active
        ? positionAt(active.variant, active.startFen, active.moves, plies)
        : null,
    [active, plies],
  )
  const boardPgn = useMemo(
    () => (active ? prefixPgn(active, plies) : ''),
    [active, plies],
  )

  if (activeId)
    return (
      <div className="watch-page">
        <button className="watch-back" onClick={close}>
          <ArrowLeft size={14} /> {t('watch.back')}
        </button>
        {activeError && (
          <div className="watch-error" role="alert">
            <span>{activeError}</span>
            <button
              className="secondary-button"
              onClick={() => {
                close()
                void loadLive()
                void loadArchive(player)
              }}
            >
              {t('watch.backList')}
            </button>
          </div>
        )}
        {activeLoading && !active ? (
          <p className="watch-empty">
            <LoaderCircle className="spin" size={16} /> {t('watch.opening')}
          </p>
        ) : active ? (
          <>
            <section className="watch-viewer">
              <div className="watch-board">
                <div className="watch-side">
                  <span className={active.turn === 'b' ? 'active' : ''}>
                    <strong>{active.black?.name ?? t('watch.unknown')}</strong>
                    {active.black?.title && <span className="watch-title-tag">{active.black.title}</span>}
                    {active.black?.rating != null && <em>{active.black.rating}</em>}
                  </span>
                  <span
                    className={
                      active.turn === 'b' && active.status === 'playing'
                        ? 'watch-clock ticking'
                        : 'watch-clock'
                    }
                  >
                    <Clock3 size={15} />
                    {clockText(
                      liveClock(active, 'b', now, activeAt),
                      active.days,
                    )}
                  </span>
                </div>
                <Board
                  fen={snapshot?.fen ?? active.fen}
                  pgn={boardPgn}
                  moves={prefixMoves(active, plies)}
                  variant={active.variant}
                  startFen={active.startFen}
                  orientation="w"
                  turn={snapshot?.turn ?? active.turn}
                  enabled={false}
                  pieceSet={preferences?.pieces}
                  coordinates={preferences?.coordinates}
                  onMove={() => {}}
                />
                <div className="watch-side">
                  <span className={active.turn === 'w' ? 'active' : ''}>
                    <strong>{active.white?.name ?? t('watch.unknown')}</strong>
                    {active.bot?.side === 'w' && (
                      <span className="watch-bot-tag">{t('watch.botTag')}</span>
                    )}
                    {active.white?.title && <span className="watch-title-tag">{active.white.title}</span>}
                    {active.white?.rating != null && <em>{active.white.rating}</em>}
                  </span>
                  <span
                    className={
                      active.turn === 'w' && active.status === 'playing'
                        ? 'watch-clock ticking'
                        : 'watch-clock'
                    }
                  >
                    <Clock3 size={15} />
                    {clockText(
                      liveClock(active, 'w', now, activeAt),
                      active.days,
                    )}
                  </span>
                </div>
              </div>
              <aside className="watch-info">
                <header className="watch-info-head">
                  {active.status === 'playing' ? (
                    <span className="watch-live-badge">
                      <Radio size={13} /> {t('watch.liveTag')}
                    </span>
                  ) : (
                    <span className="watch-result-badge">{resultText(active)}</span>
                  )}
                  {active.featured && active.tournamentId && (
                    <span className="watch-featured-tag">{t('watch.featured')}</span>
                  )}
                  <span className="watch-info-meta">
                    {timeControl(active)}
                    {active.variant !== 'standard'
                      ? ` · ${variantLabel(active.variant)}`
                      : ''}
                    {active.rated ? t('watch.ratedWord') : t('watch.casualWord')}
                    {active.bot ? t('watch.botGame') : ''}
                  </span>
                </header>
                <p className="watch-readonly">
                  <Eye size={14} /> {t('watch.readOnly')}
                </p>
                {active.status !== 'playing' && (
                  <p className="watch-final-result">{resultText(active)}</p>
                )}
                <div className="watch-nav">
                  <button
                    className="icon-button"
                    aria-label={t('watch.first')}
                    title={t('watch.first')}
                    disabled={plies === 0}
                    onClick={() => setPly(0)}
                  >
                    <ChevronsLeft size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={t('watch.prev')}
                    title={t('watch.prev')}
                    disabled={plies === 0}
                    onClick={() => setPly((current) => Math.max(0, (current ?? active.moves.length) - 1))}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="watch-ply">
                    {t('watch.moveOf', { a: plies, b: active.moves.length })}
                  </span>
                  <button
                    className="icon-button"
                    aria-label={t('watch.next')}
                    title={t('watch.next')}
                    disabled={plies >= active.moves.length}
                    onClick={() =>
                      setPly((current) =>
                        Math.min(active.moves.length, (current ?? active.moves.length) + 1),
                      )
                    }
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={t('watch.last')}
                    title={t('watch.last')}
                    disabled={plies >= active.moves.length}
                    onClick={() => setPly(null)}
                  >
                    <ChevronsRight size={16} />
                  </button>
                </div>
                {active.status === 'playing' && ply !== null && (
                  <button className="watch-follow" onClick={() => setPly(null)}>
                    <Radio size={13} /> {t('watch.returnLive')}
                  </button>
                )}
                {active.moves.length ? (
                  <ol className="watch-move-list" aria-label={t('watch.moves')}>
                    {Array.from(
                      { length: Math.ceil(active.moves.length / 2) },
                      (_, index) => {
                        const white = index * 2 + 1
                        return (
                          <li key={index}>
                            <span className="watch-move-number">{index + 1}.</span>
                            <button
                              className={plies === white ? 'current' : ''}
                              onClick={() => setPly(white)}
                            >
                              {active.moves[index * 2]}
                            </button>
                            {active.moves[index * 2 + 1] && (
                              <button
                                className={plies === white + 1 ? 'current' : ''}
                                onClick={() => setPly(white + 1)}
                              >
                                {active.moves[index * 2 + 1]}
                              </button>
                            )}
                          </li>
                        )
                      },
                    )}
                  </ol>
                ) : (
                  <p className="watch-empty">{t('watch.noMoves')}</p>
                )}
                <p className="watch-started">
                  {t('watch.startedAt', { when: when(active.startedAt) })}
                  {active.finishedAt ? t('watch.endsAt', { when: when(active.finishedAt) }) : ''}
                </p>
                <WatchChat gameId={active.id} />
                {active.status === 'finished' && active.moves.length > 0 && (
                  <button
                    className="watch-analyse"
                    onClick={() => void openReview(active)}
                  >
                    {t('watch.analyse')}
                  </button>
                )}
              </aside>
            </section>
            {reviewOpen && reviewGame && (
              <div
                className="modal-backdrop"
                onClick={() => setReviewOpen(false)}
              >
                <section
                  className="modal review-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('watch.review')}
                  onClick={(event) => event.stopPropagation()}
                >
                  <ReviewPanel
                    game={{
                      id: reviewGame.id,
                      pgn: reviewGame.pgn,
                      moves: reviewGame.moves,
                      startFen: reviewGame.startFen,
                      orientation: 'w',
                      white: reviewGame.white?.name ?? t('common.white'),
                      black: reviewGame.black?.name ?? t('common.black'),
                    }}
                    report={reviewReport}
                    loading={reviewLoading}
                    error={reviewError}
                    onAnalyse={() => void openReview(reviewGame, true)}
                    onClose={() => setReviewOpen(false)}
                  />
                </section>
              </div>
            )}
          </>
        ) : null}
      </div>
    )

  return (
    <div className="watch-page">
      <section className="watch-intro">
        <div>
          <span className="watch-eyebrow">{t('watch.eyebrow')}</span>
          <h2>{t('watch.title')}</h2>
          <p>{t('watch.intro')}</p>
        </div>
        <span className="watch-mark" aria-hidden="true">
          <Eye size={26} />
        </span>
      </section>

      {error && (
        <div className="watch-error" role="alert">
          <span>{error}</span>
          <button
            className="secondary-button"
            onClick={() => {
              void loadLive()
              void loadArchive(player)
            }}
          >
            <RefreshCw size={13} /> {t('watch.tryAgain')}
          </button>
        </div>
      )}

      <div className="watch-tabs" role="tablist" aria-label={t('watch.sections')}>
        <button
          role="tab"
          aria-selected={tab === 'live'}
          className={tab === 'live' ? 'selected' : ''}
          onClick={() => setTab('live')}
        >
          <Radio size={14} /> {t('watch.liveNow')}
          <span className="watch-count">{live.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'archive'}
          className={tab === 'archive' ? 'selected' : ''}
          onClick={() => {
            setTab('archive')
            void loadArchive(player, true)
          }}
        >
          {t('watch.archiveTab')}
          <span className="watch-count">{archive.length}</span>
        </button>
      </div>

      {tab === 'live' ? (
        <section className="watch-section">
          {live.some((game) => game.featured) && (
            <div className="watch-featured-strip">
              <h3>{t('watch.featuredTitle')}</h3>
              <ul className="watch-live-list">
                {live.filter((game) => game.featured).map((game) => (
                  <li key={game.id}>
                    <button className="watch-live-row" onClick={() => open(game.id)}>
                      <span className="watch-live-dot" aria-hidden="true" />
                      <span className="watch-featured-tag">{t('watch.featured')}</span>
                      <span className="watch-live-players">
                        <span><strong>{game.white?.name ?? t('watch.openSeat')}</strong>{game.white?.title && <span className="watch-title-tag">{game.white.title}</span>}{game.white?.rating != null && <em>{game.white.rating}</em>}</span>
                        <span className="watch-versus">{t('common.vs')}</span>
                        <span><strong>{game.black?.name ?? t('watch.openSeat')}</strong>{game.black?.title && <span className="watch-title-tag">{game.black.title}</span>}{game.black?.rating != null && <em>{game.black.rating}</em>}</span>
                      </span>
                      <span className="watch-live-meta">{timeControl(game)}{game.variant !== 'standard' ? ` · ${variantLabel(game.variant)}` : ''}{game.tournamentId ? ` · ${t('watch.tournamentWord')}` : ''}</span>
                      <Eye size={16} className="watch-open" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {loading ? (
            <p className="watch-empty">
              <LoaderCircle className="spin" size={16} /> {t('watch.loadingLive')}
            </p>
          ) : live.length ? (
            <ul className="watch-live-list">
              {live.map((game) => (
                <li key={game.id}>
                  <button
                    className="watch-live-row"
                    onClick={() => open(game.id)}
                  >
                    <span className="watch-live-dot" aria-hidden="true" />
                    <span className="watch-live-players">
                      <span>
                        <strong>{game.white?.name ?? t('watch.openSeat')}</strong>
                        {game.bot?.side === 'w' && (
                          <span className="watch-bot-tag">{t('watch.botTag')}</span>
                        )}
                        {game.white?.title && <span className="watch-title-tag">{game.white.title}</span>}
                        {game.white?.rating != null && (
                          <em>{game.white.rating}</em>
                        )}
                      </span>
                      <span className="watch-versus">{t('common.vs')}</span>
                      <span>
                        <strong>{game.black?.name ?? t('watch.openSeat')}</strong>
                        {game.bot?.side === 'b' && (
                          <span className="watch-bot-tag">{t('watch.botTag')}</span>
                        )}
                        {game.black?.title && <span className="watch-title-tag">{game.black.title}</span>}
                        {game.black?.rating != null && (
                          <em>{game.black.rating}</em>
                        )}
                      </span>
                    </span>
                    <span className="watch-live-meta">
                      {timeControl(game)}
                      {game.variant !== 'standard'
                        ? ` · ${variantLabel(game.variant)}`
                        : ''}
                      {game.rated ? t('watch.ratedWord') : t('watch.casualWord')}
                      {game.bot ? t('watch.botGame') : ''} ·{' '}
                      {game.moveCount === 1 ? t('watch.moveS', { n: game.moveCount }) : t('watch.movePl', { n: game.moveCount })} · {t('watch.forWord')}{' '}
                      {running(now - liveAt + game.runningMs)}
                    </span>
                    <span className="watch-live-clocks">
                      <span
                        className={
                          game.turn === 'w'
                            ? 'watch-clock ticking'
                            : 'watch-clock'
                        }
                      >
                        <Clock3 size={13} />
                        {clockText(
                          liveClock(game, 'w', now, liveAt),
                          game.days,
                        )}
                      </span>
                      <span
                        className={
                          game.turn === 'b'
                            ? 'watch-clock ticking'
                            : 'watch-clock'
                        }
                      >
                        <Clock3 size={13} />
                        {clockText(
                          liveClock(game, 'b', now, liveAt),
                          game.days,
                        )}
                      </span>
                    </span>
                    <Eye size={16} className="watch-open" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="watch-empty watch-empty-block">
              <Radio size={22} />
              <strong>{t('watch.noLiveStrong')}</strong>
              <p>{t('watch.noLiveSub')}</p>
              <button className="secondary-button" onClick={() => void loadLive()}>
                <RefreshCw size={13} /> {t('watch.checkAgain')}
              </button>
            </div>
          )}
          <p className="watch-poll-note">
            {t('watch.refreshNote')}
          </p>
        </section>
      ) : (
        <section className="watch-section">
          <div className="watch-filters">
            <label className="watch-filter-field">
              <span>{t('watch.filterVariant')}</span>
              <select
                value={filterVariant}
                onChange={(event) => setFilterVariant(event.target.value)}
              >
                <option value="">{t('watch.filterAllVariants')}</option>
                <option value="standard">{variantLabel('standard')}</option>
                <option value="koth">{variantLabel('koth')}</option>
                <option value="threecheck">{variantLabel('threecheck')}</option>
                <option value="chess960">{variantLabel('chess960')}</option>
                <option value="antichess">{variantLabel('antichess')}</option>
                <option value="atomic">{variantLabel('atomic')}</option>
                <option value="horde">{variantLabel('horde')}</option>
                <option value="crazyhouse">{variantLabel('crazyhouse')}</option>
                <option value="racingkings">{variantLabel('racingkings')}</option>
              </select>
            </label>
            <label className="watch-filter-field">
              <span>{t('watch.filterResult')}</span>
              <select
                value={filterResult}
                onChange={(event) => setFilterResult(event.target.value)}
              >
                <option value="">{t('watch.filterAnyResult')}</option>
                <option value="white">{t('watch.filterWhiteWins')}</option>
                <option value="black">{t('watch.filterBlackWins')}</option>
                <option value="draw">{t('watch.filterDraws')}</option>
              </select>
            </label>
            <label className="watch-filter-field">
              <span>{t('watch.filterRated')}</span>
              <select
                value={filterRated}
                onChange={(event) => setFilterRated(event.target.value)}
              >
                <option value="">{t('watch.filterAnyKind')}</option>
                <option value="rated">{t('watch.filterRatedOnly')}</option>
                <option value="casual">{t('watch.filterCasualOnly')}</option>
              </select>
            </label>
            {(filterVariant || filterResult || filterRated) && (
              <button
                className="text-button"
                onClick={() => {
                  setFilterVariant('')
                  setFilterResult('')
                  setFilterRated('')
                }}
              >
                {t('watch.clearFilters')}
              </button>
            )}
          </div>
          {player && (
            <div className="watch-filter">
              <span>
                {t('watch.archiveFor')} <strong>@{player}</strong>
              </span>
              <button
                className="text-button"
                onClick={() => setPlayer('')}
              >
                {t('watch.showAll')}
              </button>
            </div>
          )}
          {archiveLoading ? (
            <p className="watch-empty">
              <LoaderCircle className="spin" size={16} /> {t('watch.loadingArchive')}
            </p>
          ) : archive.length ? (
            <ul className="watch-archive-list">
              {archive.map((game) => (
                <li key={game.id}>
                  <button
                    className="watch-archive-row"
                    onClick={() => open(game.id)}
                  >
                    <span className="watch-archive-result">
                      {game.result}
                    </span>
                    <span className="watch-archive-players">
                      <strong>{game.white?.name ?? t('common.white')}</strong>
                      <span>{t('common.vs')}</span>
                      <strong>{game.black?.name ?? t('common.black')}</strong>
                    </span>
                    <span className="watch-archive-meta">
                      {resultText(game)} · {timeControl(game)}
                      {game.variant !== 'standard'
                        ? ` · ${variantLabel(game.variant)}`
                        : ''}
                      {game.bot ? t('watch.botGame') : ''} · {t('watch.archiveMoves', { n: game.moveCount })}
                    </span>
                    <time>
                      {when(game.finishedAt ?? game.startedAt)}
                    </time>
                    <Eye size={16} className="watch-open" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="watch-empty watch-empty-block">
              <Eye size={22} />
              <strong>
                {player
                  ? t('watch.noFinishedFor', { player })
                  : t('watch.noArchive')}
              </strong>
              <p>{t('watch.archiveSub')}</p>
              {(filterVariant || filterResult || filterRated) && (
                <>
                  <p>{t('watch.filtersActive')}</p>
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setFilterVariant('')
                      setFilterResult('')
                      setFilterRated('')
                    }}
                  >
                    {t('watch.clearFilters')}
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
