import { useCallback, useEffect, useRef, useState } from 'react'
import type { Square } from 'chess.js'
import {
  ArrowRight,
  Check,
  LoaderCircle,
  RotateCcw,
  Skull,
  Target,
  Timer,
  Trophy,
  UserRound,
  X,
  Zap,
} from 'lucide-react'
import { Board } from './Board'
import { RUSH_MODES, type RushMode } from '../shared/rush'
import type { PuzzleView } from '../shared/puzzles'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'

type LeaderRow = { rank: number; name: string; best: number }
type Best = { mode: RushMode; best: number; rows: LeaderRow[]; canSave: boolean }
type Run = {
  id: string
  mode: RushMode
  status: 'running' | 'over'
  score: number
  strikes: number
  startedAt: number
  endsAt: number
  left: number
}
type Payload = {
  run: Run | null
  puzzle: PuzzleView | null
  canSave: boolean
  best?: number
  saved?: boolean
}
type MoveAnswer = Payload & {
  correct: boolean
  strike: boolean
  finished?: boolean
  message: string
  fen?: string
  reply?: { san: string } | null
}

/** The run id is the only thing the browser keeps; the state comes from D1. */
const RUN_KEY = 'rook.rush.run'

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

function clock(seconds: number) {
  const safe = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/**
 * Puzzle Rush. The server holds the queue, the clock and every line: a move is
 * sent to `/api/puzzle-rush/run/:id/move` and the answer is only whether it was
 * right plus the forced reply.
 */
export function RushPanel({ onOpenProfile }: { onOpenProfile?: () => void }) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const [mode, setMode] = useState<RushMode>('3')
  const [run, setRun] = useState<Run | null>(null)
  const [puzzle, setPuzzle] = useState<PuzzleView | null>(null)
  const [canSave, setCanSave] = useState(false)
  const [fen, setFen] = useState('')
  const [flash, setFlash] = useState<'' | 'good' | 'bad'>('')
  const [note, setNote] = useState('')
  const [left, setLeft] = useState(180)
  const [best, setBest] = useState<Record<string, number>>({})
  const [rows, setRows] = useState<LeaderRow[]>([])
  const [summary, setSummary] = useState<{
    score: number
    best: number
    saved: boolean
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const settling = useRef(false)

  const remember = (id: string | null, nextMode: RushMode) => {
    if (id) window.localStorage.setItem(RUN_KEY, JSON.stringify({ id, mode: nextMode }))
    else window.localStorage.removeItem(RUN_KEY)
  }

  /** The leaderboard and best score come from the server after a run ends. */
  const refresh = useCallback(async (target: RushMode) => {
    try {
      const data = await api<Best>(`/puzzle-rush?mode=${target}`)
      setRows(data.rows)
      setCanSave(data.canSave)
      setBest((current) => ({ ...current, [target]: data.best }))
    } catch {
      // A stale table is not worth an error banner over the result card.
    }
  }, [])

  const settle = (body: Payload) => {
    settling.current = false
    setSummary({
      score: body.run?.score ?? 0,
      best: body.best ?? 0,
      saved: !!body.saved,
    })
    if (body.saved) setBest((current) => ({ ...current, [mode]: body.best ?? 0 }))
    remember(null, mode)
    void refresh(mode)
  }

  const apply = (body: Payload) => {
    setCanSave(body.canSave)
    setRun(body.run)
    setPuzzle(body.puzzle)
    setFen(body.puzzle?.fen ?? '')
    if (body.run?.status === 'running') {
      setFlash('')
      setNote('')
      setLeft(body.run.left)
    }
  }

  const load = useCallback(
    async (target: RushMode) => {
      setLoading(true)
      setError('')
      try {
        const data = await api<Best>(`/puzzle-rush?mode=${target}`)
        setRows(data.rows)
        setCanSave(data.canSave)
        setBest((current) => ({ ...current, [target]: data.best }))
        const stored = window.localStorage.getItem(RUN_KEY)
        if (stored) {
          const saved = JSON.parse(stored) as { id: string; mode: RushMode }
          if (saved.mode === target) {
            const state = await api<Payload>(`/puzzle-rush/run/${saved.id}`).catch(
              () => null,
            )
            if (state) {
              apply(state)
              if (state.run?.status === 'over') settle(state)
              return
            }
            window.localStorage.removeItem(RUN_KEY)
          }
        }
        setRun(null)
        setPuzzle(null)
        setFen('')
        setSummary(null)
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setLoading(false)
      }
    },
    // `apply` and `settle` only touch setters, so the mode is the whole input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => {
    void load(mode)
  }, [load, mode])

  /** Read the run back from the server; this is the only clock authority. */
  const sync = useCallback(async (id: string) => {
    if (settling.current) return
    settling.current = true
    try {
      const state = await api<Payload>(`/puzzle-rush/run/${id}`)
      apply(state)
      if (state.run?.status === 'over') settle(state)
    } catch (err) {
      setError((err as Error).message)
      settling.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  useEffect(() => {
    if (!run || run.status !== 'running' || run.endsAt <= 0) return
    const timer = setInterval(() => {
      const remaining = (run.endsAt - Date.now()) / 1000
      setLeft(remaining)
      if (remaining <= 0) void sync(run.id)
    }, 200)
    return () => clearInterval(timer)
  }, [run, sync])

  const start = async () => {
    setBusy(true)
    setError('')
    setSummary(null)
    setFlash('')
    setNote('')
    try {
      const body = await api<Payload>('/puzzle-rush/run', { mode })
      apply(body)
      if (body.run) remember(body.run.id, mode)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const end = async () => {
    if (!run) return
    setBusy(true)
    try {
      const body = await api<Payload>(`/puzzle-rush/run/${run.id}/end`, {})
      apply(body)
      if (body.run?.status === 'over') settle(body)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const surface = async (from: Square, to: Square, promotion?: string) => {
    if (!run || run.status !== 'running' || busy) return
    setBusy(true)
    setError('')
    try {
      const body = await api<MoveAnswer>(
        `/puzzle-rush/run/${run.id}/move`,
        { from, to, promotion },
      )
      setCanSave(body.canSave)
      if (body.run) {
        setRun(body.run)
        setLeft(body.run.left)
      }
      if (body.correct) {
        setFlash('good')
        setNote('')
        if (body.puzzle) {
          const fresh = body.puzzle.id !== puzzle?.id
          setPuzzle(body.puzzle)
          setFen(fresh ? body.puzzle.fen : (body.fen ?? body.puzzle.fen))
        }
      } else if (body.strike) {
        setFlash('bad')
        setNote(t('rush.missNext'))
        if (body.puzzle) {
          setPuzzle(body.puzzle)
          setFen(body.puzzle.fen)
        }
      } else if (body.finished) {
        setNote(body.message)
      } else {
        setError(body.message)
      }
      if (body.run?.status === 'over') settle(body)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const solved = run?.score ?? 0
  const strikes = run?.strikes ?? 0
  const running = run?.status === 'running'
  const turn = puzzle?.orientation ?? 'w'
  const accuracy =
    solved + strikes ? Math.round((solved / (solved + strikes)) * 100) : 0
  const bestScore = best[mode] ?? 0
  const modeName = RUSH_MODES.find((entry) => entry.id === mode)?.name ?? mode

  return (
    <div className="game-layout puzzle-layout">
      <section className="board-column" aria-label={t('rush.board')}>
        <div className="puzzle-top">
          <span className="puzzle-rating-chip">
            <Zap size={15} />
            {mode === 'survival' ? t('rush.survival') : t('rush.minutesLeft', { clock: clock(left) })}
          </span>
          <span className="analysis-engine-state">
            {running
              ? `${solved} ${t('rush.solved').toLowerCase()} · ${mode === 'survival' ? `${strikes}/3` : clock(left)}`
              : t('rush.title')}
          </span>
        </div>
        {loading ? (
          <div className="puzzle-loading">
            <LoaderCircle className="spin" size={22} />
            {t('puzzles.loading')}
          </div>
        ) : !running || !puzzle ? (
          <div className="rush-ready">
            {summary ? (
              <>
                <Trophy size={26} strokeWidth={1.4} />
                <h3>{t('rush.solved')}: {summary.score}</h3>
                <p>
                  {t('rush.best')}: <strong>{summary.best}</strong> ({modeName})
                </p>
                {!summary.saved && (
                  <p className="rush-guest-note">{t('rush.notSaved')}</p>
                )}
              </>
            ) : (
              <>
                <Zap size={28} strokeWidth={1.4} />
                <h3>{t('rush.howMany')}</h3>
                <p>{mode === 'survival' ? t('rush.threeMisses') : t('rush.beatClock')}</p>
              </>
            )}
            <button
              className="primary rush-start"
              onClick={() => void start()}
              disabled={loading || busy}
            >
              {summary ? <RotateCcw size={16} /> : <ArrowRight size={16} />}
              {summary ? t('rush.again') : t('rush.start')}
            </button>
          </div>
        ) : (
          <>
            <Board
              fen={fen}
              pgn=""
              orientation={turn}
              turn={turn}
              enabled={running && !busy}
              onMove={(from, to, promotion) => void surface(from, to, promotion)}
            />
            <div className="board-footer">
              <span
                className={`puzzle-status ${flash === 'bad' ? 'rush-miss' : ''}`}
              >
                {flash === 'bad' ? (
                  <>
                    <X size={15} /> {note || t('rush.miss')}
                  </>
                ) : flash === 'good' ? (
                  <>
                    <Check size={15} /> {t('puzzles.correct')}
                  </>
                ) : (
                  `${turn === 'w' ? t('common.white') : t('common.black')} ${t('puzzles.toMoveWord')}`
                )}
              </span>
              <div className="rush-combo">
                {mode === 'survival' ? (
                  <span className="rush-strikes">
                    {[0, 1, 2].map((index) => (
                      <Skull
                        key={index}
                        size={16}
                        className={index < strikes ? 'spent' : ''}
                      />
                    ))}
                  </span>
                ) : (
                  <span className="rush-score">
                    <Target size={15} /> {solved}
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </section>
      <aside className="game-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">{t('rush.eyebrow')}</span>
            <h2>{t('rush.title')}</h2>
          </div>
          <span className="panel-emblem">
            <Zap size={19} />
          </span>
        </div>
        <div className="puzzle-body">
          {!canSave && !loading && (
            <div className="puzzle-guest">
              <UserRound size={16} />
              <div>
                <strong>{t('rush.notSaved')}</strong>
                <p>{t('lessons.claimNote')}</p>
                {onOpenProfile && (
                  <button className="secondary" onClick={onOpenProfile}>
                    {t('lessons.claimBtn')}
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="rush-modes" role="tablist" aria-label={t('rush.modeLabel')}>
            {RUSH_MODES.map((entry) => (
              <button
                key={entry.id}
                role="tab"
                aria-selected={entry.id === mode}
                className={entry.id === mode ? 'chosen' : ''}
                disabled={running || busy}
                onClick={() => setMode(entry.id)}
              >
                {entry.id === 'survival' ? <Skull size={14} /> : <Timer size={14} />}
                {tk(`rush.mode.${entry.id}`)}
              </button>
            ))}
          </div>
          <div className="puzzle-stats rush-stats">
            <div>
              <span>{t('rush.solved')}</span>
              <strong>{solved}</strong>
            </div>
            <div>
              <span>{t('rush.missed')}</span>
              <strong>{strikes}</strong>
            </div>
            <div>
              <span>{t('rush.accuracy')}</span>
              <strong>{accuracy}%</strong>
            </div>
            <div>
              <span>{t('rush.best')}</span>
              <strong>{bestScore}</strong>
            </div>
          </div>
          <button
            className="primary"
            disabled={loading || running || busy}
            onClick={() => void start()}
          >
            <Zap size={16} /> {summary ? t('rush.again') : t('rush.start')}
          </button>
          {running && (
            <button className="secondary" onClick={() => void end()} disabled={busy}>
              End run
            </button>
          )}
          <div className="moves-heading">
            <span>{t('rush.leaderboard')}</span>
            <span className="count-badge">{rows.length}</span>
          </div>
          {rows.length ? (
            <ol className="lb-list rush-leaderboard">
              {rows.map((row) => (
                <li key={`${row.rank}-${row.name}`}>
                  <span className="lb-rank">{row.rank}</span>
                  <strong>{row.name}</strong>
                  <span className="lb-rating">{row.best}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="analysis-note">{t('rush.notSaved')}</p>
          )}
          {error && <p className="analysis-error">{error}</p>}
          <p className="analysis-note">{t('rush.board')}</p>
        </div>
      </aside>
    </div>
  )
}
