import { useCallback, useEffect, useState } from 'react'
import type { Square } from 'chess.js'
import {
  ArrowRight,
  Check,
  Eye,
  Lightbulb,
  LoaderCircle,
  RefreshCw,
  Target,
  Trophy,
  UserRound,
} from 'lucide-react'
import { Board } from './Board'
import type { PuzzleStats, PuzzleView } from '../shared/puzzles'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'
import { CATALOG } from '../shared/catalog'

type Payload = {
  stats: PuzzleStats
  canSave: boolean
  themes: string[]
  difficulties: { id: string; label: string }[]
  filter: { theme: string | null; difficulty: string | null }
  bank: { total: number; solved: number }
  themeProgress?: { theme: string; total: number; solved: number; bestStreak: number }[]
  daily: { puzzle: PuzzleView; solved: boolean | null }
  next: PuzzleView | null
}
type MoveResult = {
  correct: boolean
  fen: string
  ply: number
  solved: boolean
  reply: { from: string; to: string; promotion?: string; san: string } | null
  message: string
  canSave: boolean
  result: { stats: PuzzleStats; delta: number; rated: boolean } | null
}
type Source = 'next' | 'daily' | 'retry'
type Filter = { theme: string; difficulty: string }

async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(
    `/api${path}`,
    data === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
  )
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok)
    throw new Error(body.error || '')
  return body as T
}

function query(filter: Filter, exclude?: string | null) {
  const params = new URLSearchParams()
  if (filter.theme) params.set('theme', filter.theme)
  if (filter.difficulty) params.set('difficulty', filter.difficulty)
  if (exclude) params.set('exclude', exclude)
  const text = params.toString()
  return text ? `?${text}` : ''
}

/**
 * The tactics trainer. The server holds the solution: every move is checked by
 * `/api/puzzles/:id/move`, and the client only learns the forced reply.
 */
export function PuzzlesPanel({
  onOpenProfile,
}: {
  onOpenProfile: () => void
}) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const [stats, setStats] = useState<PuzzleStats | null>(null)
  const [canSave, setCanSave] = useState(false)
  const [themes, setThemes] = useState<string[]>([])
  const [difficulties, setDifficulties] = useState<{ id: string; label: string }[]>([])
  const [bank, setBank] = useState({ total: 0, solved: 0 })
  const [themeProgress, setThemeProgress] = useState<Payload['themeProgress']>([])
  const [daily, setDaily] = useState<Payload['daily'] | null>(null)
  const [filter, setFilter] = useState<Filter>({ theme: '', difficulty: '' })
  const [puzzle, setPuzzle] = useState<PuzzleView | null>(null)
  const [source, setSource] = useState<Source>('next')
  const [fen, setFen] = useState('')
  const [ply, setPly] = useState(0)
  const [status, setStatus] = useState<'solving' | 'solved' | 'failed'>('solving')
  const [message, setMessage] = useState('')
  const [hint, setHint] = useState('')
  const [solution, setSolution] = useState<string[]>([])
  const [delta, setDelta] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const start = useCallback((next: PuzzleView, from: Source) => {
    setPuzzle(next)
    setSource(from)
    setFen(next.fen)
    setPly(0)
    setStatus('solving')
    setMessage('')
    setHint('')
    setSolution([])
    setDelta(null)
    setError('')
  }, [])

  const apply = useCallback(
    (body: Payload, from: Source) => {
      setStats(body.stats)
      setCanSave(body.canSave)
      setThemes(body.themes)
      setDifficulties(body.difficulties)
      setBank(body.bank)
      setThemeProgress(body.themeProgress ?? [])
      setDaily(body.daily)
      if (body.next) start(body.next, from)
      else {
        setPuzzle(null)
        setFen('')
      }
    },
    [start],
  )

  const load = useCallback(
    async (next: Filter, exclude?: string | null) => {
      setLoading(true)
      setError('')
      try {
        apply(await api<Payload>(`/puzzles${query(next, exclude)}`), 'next')
      } catch (err) {
        setError((err as Error).message || t('puzzles.err'))
      } finally {
        setLoading(false)
      }
    },
    [apply],
  )
  useEffect(() => {
    void load({ theme: '', difficulty: '' })
  }, [load])

  const surface = async (from: Square, to: Square, promotion?: string) => {
    if (!puzzle || status !== 'solving' || busy) return
    setBusy(true)
    setError('')
    try {
      const body = await api<MoveResult>(`/puzzles/${puzzle.id}/move`, {
        ply,
        from,
        to,
        promotion,
      })
      setCanSave(body.canSave)
      if (!body.correct) {
        setStatus('failed')
        setMessage(body.message)
        setFen(puzzle.fen)
        setPly(0)
        if (body.result) {
          setStats(body.result.stats)
          setDelta(body.result.delta)
        }
        return
      }
      setFen(body.fen)
      setPly(body.ply)
      setHint('')
      if (body.solved) {
        setStatus('solved')
        setMessage(body.message)
        if (body.result) {
          setStats(body.result.stats)
          setDelta(body.result.delta)
          // A rated solve is a new puzzle: keep the bank counter in step until
          // the next load confirms it.
          if (body.result.rated)
            setBank((current) => ({
              ...current,
              solved: Math.min(current.total, current.solved + 1),
            }))
        }
        if (daily?.puzzle.id === puzzle.id)
          setDaily((current) => (current ? { ...current, solved: true } : current))
      } else {
        setMessage(body.reply ? t('puzzles.correctReply', { san: body.reply.san }) : t('puzzles.correct'))
      }
    } catch (err) {
      setError((err as Error).message || t('puzzles.err'))
    } finally {
      setBusy(false)
    }
  }

  const showHint = async () => {
    if (!puzzle || status !== 'solving') return
    try {
      const body = await api<{ hint: string }>(`/puzzles/${puzzle.id}/hint`, { ply })
      setHint(body.hint)
    } catch (err) {
      setError((err as Error).message || t('puzzles.err'))
    }
  }

  const reveal = async () => {
    if (!puzzle || status !== 'solving') return
    setBusy(true)
    try {
      const body = await api<{ san: string[]; canSave: boolean }>(
        `/puzzles/${puzzle.id}/solution`,
        {},
      )
      setSolution(body.san)
      setStatus('failed')
      setMessage(t('puzzles.solutionShown'))
      setFen(puzzle.fen)
      setPly(0)
      setCanSave(body.canSave)
    } catch (err) {
      setError((err as Error).message || t('puzzles.err'))
    } finally {
      setBusy(false)
    }
  }

  const retry = () => {
    if (!puzzle) return
    start(puzzle, 'retry')
  }

  const nextUp = async () => {
    if (!puzzle) return
    await load(filter, puzzle.id)
  }

  const changeFilter = async (next: Filter) => {
    setFilter(next)
    await load(next, null)
  }

  const turn = puzzle?.orientation ?? 'w'
  const side = turn === 'w' ? t('common.white') : t('common.black')
  const accuracy =
    stats && stats.attempted
      ? Math.round((stats.solved / stats.attempted) * 100)
      : 0

  return (
    <div className="game-layout puzzle-layout">
      <section className="board-column" aria-label={t('puzzles.board')}>
        <div className="puzzle-top">
          <span className="puzzle-rating-chip">
            <Target size={15} />
            {puzzle ? puzzle.rating : '—'}
          </span>
          <span className="analysis-engine-state">
            {source === 'daily'
              ? t('puzzles.daily')
              : puzzle
                ? t('puzzles.puzzleSide', { side })
                : t('puzzles.trainer')}
          </span>
        </div>
        {loading ? (
          <div className="puzzle-loading">
            <LoaderCircle className="spin" size={22} />
            {t('puzzles.loading')}
          </div>
        ) : !puzzle ? (
          <div className="puzzle-loading">
            <Trophy size={22} />
            {bank.solved >= bank.total
              ? t('puzzles.allSolved')
              : t('puzzles.noMatch')}
          </div>
        ) : (
          <Board
            fen={fen}
            pgn=""
            orientation={turn}
            turn={turn}
            enabled={status === 'solving' && !busy}
            onMove={surface}
          />
        )}
        <div className="board-footer">
          <span className="puzzle-status">
            {status === 'solved' ? (
              <>
                <Check size={15} /> {message}
              </>
            ) : status === 'failed' ? (
              message
            ) : hint ? (
              <>
                <Lightbulb size={14} /> {hint}
              </>
            ) : message ? (
              message
            ) : puzzle ? (
              t('puzzles.sideToPlay', { side })
            ) : (
              t('puzzles.pickHint')
            )}
          </span>
          <div>
            <button
              className="icon-button"
              title={t('puzzles.hintBtn')}
              aria-label={t('puzzles.hintBtn')}
              disabled={status !== 'solving' || !puzzle || busy}
              onClick={() => void showHint()}
            >
              <Lightbulb size={17} />
            </button>
            <button
              className="icon-button"
              title={t('puzzles.solutionBtn')}
              aria-label={t('puzzles.solutionBtn')}
              disabled={status !== 'solving' || !puzzle || busy}
              onClick={() => void reveal()}
            >
              <Eye size={17} />
            </button>
            <button
              className="icon-button"
              title={t('puzzles.retryBtn')}
              aria-label={t('puzzles.retryBtn')}
              disabled={!puzzle || status === 'solving' || busy}
              onClick={retry}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>
      </section>
      <aside className="game-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">{t('puzzles.eyebrow')}</span>
            <h2>{t('puzzles.title')}</h2>
          </div>
          <span className="panel-emblem">
            <Target size={19} />
          </span>
        </div>
        <div className="puzzle-body">
          {!canSave && !loading && (
            <div className="puzzle-guest">
              <UserRound size={16} />
              <div>
                <strong>{t('puzzles.notSaved')}</strong>
                <p>{t('puzzles.claimBody')}</p>
                <button className="secondary" onClick={onOpenProfile}>
                  {t('profile.createProfile')}
                </button>
              </div>
            </div>
          )}
          <div className="puzzle-stats">
            <div>
              <span>{t('puzzles.rating')}</span>
              <strong>{stats?.rating ?? 1200}</strong>
              {delta !== null && (
                <em className={delta >= 0 ? 'up' : 'down'}>
                  {delta >= 0 ? '+' : ''}
                  {delta}
                </em>
              )}
            </div>
            <div>
              <span>{t('puzzles.streak')}</span>
              <strong>{stats?.streak ?? 0}</strong>
            </div>
            <div>
              <span>{t('puzzles.bestStreak')}</span>
              <strong>{stats?.bestStreak ?? 0}</strong>
            </div>
            <div>
              <span>{t('puzzles.solved')}</span>
              <strong>
                {stats?.solved ?? 0}
                <small>/{stats?.attempted ?? 0}</small>
              </strong>
              <em>{accuracy}%</em>
            </div>
          </div>
          <div className="puzzle-filters">
            <label>
              {t('common.theme')}
              <select
                value={filter.theme}
                onChange={(event) =>
                  void changeFilter({ ...filter, theme: event.target.value })
                }
              >
                <option value="">{t('puzzles.allThemes')}</option>
                {themes.map((theme) => (
                  <option key={theme} value={theme}>
                    {tk(CATALOG.theme(theme))}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('common.difficulty')}
              <select
                value={filter.difficulty}
                onChange={(event) =>
                  void changeFilter({ ...filter, difficulty: event.target.value })
                }
              >
                <option value="">{t('puzzles.anyRating')}</option>
                {difficulties.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {tk(`puzzle.difficulty.${entry.id}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="puzzle-theme-progress">
            <strong>{t('puzzles.themeProgress')}</strong>
            {themeProgress?.slice(0, 8).map((row) => (
              <button key={row.theme} type="button" className="puzzle-theme-row" onClick={() => void changeFilter({ ...filter, theme: row.theme })}>
                <span>{tk(CATALOG.theme(row.theme))}</span>
                <span>{t('puzzles.solvedOf', { solved: row.solved, total: row.total })}</span>
                <span>{t('puzzles.themeBestStreak')}: {row.bestStreak}</span>
              </button>
            ))}
          </div>
          <p className="analysis-note">{t('puzzles.englishNote')}</p>
          {puzzle && (
            <div className="puzzle-themes">
              <strong className="puzzle-title">{tk(CATALOG.puzzleTitle(puzzle.id))}</strong>
              {puzzle.themes.map((theme) => (
                <span key={theme}>{tk(CATALOG.theme(theme))}</span>
              ))}
            </div>
          )}
          {solution.length > 0 && (
            <div className="puzzle-solution">
              <span>{t('puzzles.solution')}</span>
              <p>{solution.join(' ')}</p>
            </div>
          )}
          <div className="puzzle-daily">
            <div>
              <span className="eyebrow">{t('puzzles.dailyTitle')}</span>
              <strong>
                {daily
                  ? t('puzzles.dailyTheme', {
                      rating: daily.puzzle.rating,
                      theme: tk(CATALOG.theme(daily.puzzle.themes[0])),
                    })
                  : '…'}
              </strong>
            </div>
            <button
              className={daily?.solved ? 'secondary' : 'primary'}
              disabled={!daily || busy}
              onClick={() => daily && start(daily.puzzle, 'daily')}
            >
              {daily?.solved ? (
                <>
                  <Check size={15} /> {t('puzzles.solvedToday')}
                </>
              ) : (
                <>
                  {t('puzzles.openDailyBtn')} <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
          <button
            className="primary puzzle-next"
            disabled={busy || loading}
            onClick={() => void nextUp()}
          >
            <Trophy size={16} />
            {t('puzzles.next')}
          </button>
          {error && <p className="analysis-error">{error}</p>}
          <p className="analysis-note">
            {t('puzzles.bankNote', { solved: bank.solved, total: bank.total })}
          </p>
        </div>
      </aside>
    </div>
  )
}
