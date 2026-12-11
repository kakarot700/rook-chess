import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import {
  BookOpen,
  Check,
  GraduationCap,
  LoaderCircle,
  MonitorPlay,
  Play,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { Board } from './Board'
import { useLang } from './i18n'
import type { Preferences } from '../shared/settings'
import './repertoire.css'

type Line = {
  id: string
  name: string
  colour: 'w' | 'b'
  moves: string[]
  createdAt: number
  updatedAt: number
  drills: number
  bestScore: number
  lastDrillAt: number | null
}
type Drill = {
  id: string
  lineId: string
  colour: 'w' | 'b'
  fen: string
  played: string[]
  misses: number
  status: string
  score: number | null
}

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
  if (!response.ok) throw new Error(body.error || '')
  return body as T
}

/** Parse a move list typed by the player: "1. e4 e5 2. Nf3" or "e4 e5 Nf3". */
function parseLineText(text: string): string[] {
  const cleaned = text
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
  return cleaned.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)
}
function linePgn(moves: string[], startFen?: string) {
  const chess = new Chess(startFen)
  for (const san of moves) chess.move(san)
  return chess.pgn()
}
function fenAfter(moves: string[]) {
  const chess = new Chess()
  for (const san of moves) chess.move(san)
  return chess.fen()
}

export function RepertoirePanel({
  preferences,
  onOpenExplorer,
}: {
  preferences?: Preferences
  onOpenExplorer?: () => void
}) {
  const { t } = useLang()
  const [lines, setLines] = useState<Line[]>([])
  const [canSave, setCanSave] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [colour, setColour] = useState<'w' | 'b'>('w')
  const [text, setText] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [activeLine, setActiveLine] = useState<Line | null>(null)
  const [drill, setDrill] = useState<Drill | null>(null)
  const [drillFen, setDrillFen] = useState('')
  const [drillMessage, setDrillMessage] = useState('')
  const [drillBusy, setDrillBusy] = useState(false)
  const [showForm, setShowForm] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const body = await api<{ lines: Line[]; canSave: boolean }>('/repertoire')
      setLines(body.lines)
      setCanSave(body.canSave)
    } catch (err) {
      setError((err as Error).message || t('repertoire.errLoad'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load()
  }, [load])

  const previewMoves = useMemo(() => parseLineText(text), [text])
  const previewOk = useMemo(() => {
    if (!previewMoves.length) return false
    try {
      fenAfter(previewMoves)
      return previewMoves.some(
        (_m, i) => i % 2 === (colour === 'w' ? 0 : 1),
      )
    } catch {
      return false
    }
  }, [previewMoves, colour])

  const save = async () => {
    setFormError('')
    const moves = parseLineText(text)
    if (name.trim().length < 2) {
      setFormError(t('repertoire.errName'))
      return
    }
    if (!moves.length) {
      setFormError(t('repertoire.errMoves'))
      return
    }
    setSaving(true)
    try {
      const body = await api<{ line: Line }>('/repertoire', {
        name: name.trim(),
        colour,
        moves,
      })
      setLines((current) => [...current, body.line])
      setName('')
      setText('')
      setShowForm(false)
    } catch (err) {
      setFormError((err as Error).message || t('repertoire.errSave'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (line: Line) => {
    try {
      await api(`/repertoire/${line.id}/delete`, {})
      setLines((current) => current.filter((row) => row.id !== line.id))
      if (activeLine?.id === line.id) {
        setActiveLine(null)
        setDrill(null)
      }
    } catch (err) {
      setError((err as Error).message || t('repertoire.errLoad'))
    }
  }

  const startDrill = async (line: Line) => {
    setActiveLine(line)
    setDrillMessage('')
    setDrillBusy(true)
    try {
      const body = await api<{ drill: Drill }>('/repertoire/' + line.id + '/drill/start', {})
      setDrill(body.drill)
      setDrillFen(body.drill.fen)
      setDrillMessage(t('repertoire.drillYouToMove'))
    } catch (err) {
      setDrillMessage((err as Error).message || t('repertoire.errDrill'))
      setDrill(null)
    } finally {
      setDrillBusy(false)
    }
  }

  const drillMove = async (from: Square, to: Square, promotion?: string) => {
    if (!drill || drillBusy || drill.status !== 'playing') return
    setDrillBusy(true)
    setDrillMessage('')
    try {
      const body = await api<{
        correct: boolean
        solved: boolean
        failed: boolean
        fen: string
        replySan: string | null
        played: string[]
        misses: number
        score?: number
        status: string
      }>(`/repertoire/drills/${drill.id}/move`, { from, to, promotion })
      setDrillFen(body.fen)
      setDrill((current) =>
        current ? { ...current, played: body.played, misses: body.misses, status: body.status, score: body.score ?? current.score } : current,
      )
      if (body.solved) {
        setDrillMessage(t('repertoire.drillSolved', { score: body.score ?? 0 }))
      } else if (body.failed) {
        setDrillMessage(t('repertoire.drillFailed', { score: body.score ?? 0 }))
      } else if (!body.correct) {
        setDrillMessage(t('repertoire.drillMiss', { n: 3 - body.misses }))
      } else {
        setDrillMessage(body.replySan ? t('repertoire.drillCorrectReply', { san: body.replySan }) : t('repertoire.drillCorrect'))
      }
      if (body.solved || body.failed) void load()
    } catch (err) {
      setDrillMessage((err as Error).message || t('repertoire.errDrill'))
    } finally {
      setDrillBusy(false)
    }
  }

  const restartDrill = () => {
    if (activeLine) void startDrill(activeLine)
  }

  const closeDrill = () => {
    setActiveLine(null)
    setDrill(null)
    setDrillMessage('')
  }

  const boardMoves = drill ? drill.played : []
  // The board starts at the drill position. For Black that is after White's
  // first line move, so the visible history is the line prefix plus the drill
  // moves played so far.
  const drillStartMoves =
    activeLine && activeLine.colour === 'b' ? activeLine.moves.slice(0, 1) : []
  const boardStartFen = drillStartMoves.length ? fenAfter(drillStartMoves) : undefined
  // `played` already holds the drill-start move for Black (the server appends
  // the whole line prefix when a drill starts), so use it as the history.
  const boardHistory = boardMoves
  const boardTurn: 'w' | 'b' = drillFen
    ? (new Chess(drillFen).turn() as 'w' | 'b')
    : 'w'

  return (
    <div className="watch-page repertoire-page">
      <section className="watch-intro">
        <div>
          <span className="watch-eyebrow">{t('repertoire.eyebrow')}</span>
          <h2>{t('repertoire.title')}</h2>
          <p>{t('repertoire.intro')}</p>
          {onOpenExplorer && (
            <button className="text-button" onClick={onOpenExplorer}>
              <BookOpen size={14} /> {t('repertoire.openExplorer')}
            </button>
          )}
        </div>
        <span className="watch-mark" aria-hidden="true">
          <GraduationCap size={26} />
        </span>
      </section>

      {error && (
        <div className="watch-error" role="alert">
          <span>{error}</span>
          <button className="secondary-button" onClick={() => void load()}>
            <RefreshCw size={13} /> {t('watch.tryAgain')}
          </button>
        </div>
      )}

      {!canSave && !loading && (
        <p className="watch-empty repertoire-claim">
          {t('repertoire.claimFirst')}{' '}
          <button className="text-button" onClick={() => void load()}>
            {t('common.refresh')}
          </button>
        </p>
      )}

      {canSave && !drill && (
        <section className="repertoire-add">
          {!showForm ? (
            <button className="primary-button" onClick={() => setShowForm(true)}>
              <Save size={15} /> {t('repertoire.newLine')}
            </button>
          ) : (
            <form
              className="repertoire-form"
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              <div className="repertoire-form-row">
                <label className="repertoire-field repertoire-name">
                  <span>{t('repertoire.nameLabel')}</span>
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={t('repertoire.namePlaceholder')}
                    maxLength={60}
                    autoFocus
                  />
                </label>
                <label className="repertoire-field">
                  <span>{t('repertoire.colourLabel')}</span>
                  <span className="repertoire-colours" role="radiogroup" aria-label={t('repertoire.colourLabel')}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={colour === 'w'}
                      className={colour === 'w' ? 'repertoire-colour chosen' : 'repertoire-colour'}
                      onClick={() => setColour('w')}
                    >
                      {t('common.white')}
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={colour === 'b'}
                      className={colour === 'b' ? 'repertoire-colour chosen' : 'repertoire-colour'}
                      onClick={() => setColour('b')}
                    >
                      {t('common.black')}
                    </button>
                  </span>
                </label>
              </div>
              <label className="repertoire-field">
                <span>{t('repertoire.movesLabel')}</span>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="e4 e5 Nf3 Nc6 Bb5"
                  rows={3}
                  dir="ltr"
                />
                <em className="repertoire-hint">{t('repertoire.movesHint')}</em>
              </label>
              {previewMoves.length > 0 && (
                <p className={previewOk ? 'repertoire-preview ok' : 'repertoire-preview bad'} role="status">
                  {previewOk
                    ? `${t('repertoire.previewOk')} ${previewMoves.join(' ')}`
                    : t('repertoire.previewBad')}
                </p>
              )}
              {formError && (
                <p className="analysis-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="repertoire-form-actions">
                <button type="submit" className="primary-button" disabled={saving}>
                  {saving ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}
                  {t('repertoire.saveLine')}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setShowForm(false)
                    setFormError('')
                  }}
                >
                  <X size={14} /> {t('common.cancel')}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {loading ? (
        <p className="watch-empty">
          <LoaderCircle className="spin" size={16} /> {t('common.loading')}
        </p>
      ) : activeLine && drill ? (
        <section className="watch-viewer repertoire-drill">
          <div className="watch-board">
            <div className="watch-side">
              <span>
                <strong>{activeLine.name}</strong>
                <em>
                  {activeLine.colour === 'w' ? t('common.white') : t('common.black')}
                </em>
              </span>
              <span className="explorer-to-move">
                {drill.status === 'finished'
                  ? t('repertoire.drillSolvedTitle')
                  : drill.status === 'failed'
                    ? t('repertoire.failedTitle')
                    : t('repertoire.yourMove')}
              </span>
            </div>
            <Board
              fen={drillFen}
              pgn={boardHistory.length ? linePgn(boardHistory, boardStartFen) : ''}
              moves={boardHistory}
              startFen={boardStartFen}
              orientation={activeLine.colour}
              turn={boardTurn}
              enabled={drill.status === 'playing'}
              pieceSet={preferences?.pieces}
              coordinates={preferences?.coordinates}
              onMove={(from, to, promotion) => void drillMove(from, to, promotion)}
            />
          </div>
          <aside className="watch-info">
            <header className="watch-info-head">
              <span className="watch-live-badge">
                <MonitorPlay size={13} /> {t('repertoire.drillBadge')}
              </span>
              <span className="watch-info-meta">
                {activeLine.colour === 'w' ? t('common.white') : t('common.black')} ·{' '}
                {t('repertoire.drillMisses', { n: drill.misses })}
              </span>
            </header>
            {drillMessage && (
              <p className="repertoire-drill-message" role="status">
                {drillMessage}
              </p>
            )}
            <div className="explorer-line" aria-label={t('repertoire.yourLine')}>
              {activeLine.moves.map((move, index) => {
                const done = index < drill.played.length
                const isMine = index % 2 === (activeLine.colour === 'w' ? 0 : 1)
                return (
                  <span key={index} className={`explorer-chip ${done ? '' : 'muted'} ${isMine ? 'mine' : ''}`}>
                    {index % 2 === 0 ? `${index / 2 + 1}.` : ''} {move}
                    {done && (drill.played[index] === move ? '' : ` (${drill.played[index] ?? ''})`)}
                  </span>
                )
              })}
            </div>
            <div className="repertoire-drill-actions">
              <button className="secondary-button" onClick={restartDrill} disabled={drillBusy}>
                <RefreshCw size={14} /> {t('repertoire.restartDrill')}
              </button>
              <button className="secondary-button" onClick={closeDrill}>
                <X size={14} /> {t('repertoire.backToLines')}
              </button>
            </div>
            <p className="repertoire-note">{t('repertoire.drillNote')}</p>
          </aside>
        </section>
      ) : canSave ? (
        <section className="repertoire-list-section">
          {lines.length ? (
            <ul className="repertoire-list">
              {lines.map((line) => (
                <li key={line.id} className="repertoire-row">
                  <div className="repertoire-row-main">
                    <strong>{line.name}</strong>
                    <span className="repertoire-row-meta">
                      {line.colour === 'w' ? t('common.white') : t('common.black')} ·{' '}
                      {t('repertoire.moveCount', { n: line.moves.length })} ·{' '}
                      {t('repertoire.drillsDone', { n: line.drills })}
                      {line.bestScore > 0 ? ` · ${t('repertoire.bestScore', { n: line.bestScore })}` : ''}
                    </span>
                    <span className="repertoire-row-line" dir="ltr">
                      {line.moves.join(' ')}
                    </span>
                  </div>
                  <div className="repertoire-row-actions">
                    <button
                      className="primary-button"
                      onClick={() => void startDrill(line)}
                    >
                      <Play size={14} /> {t('repertoire.practise')}
                    </button>
                    <button
                      className="icon-button"
                      aria-label={t('repertoire.deleteLine', { name: line.name })}
                      title={t('repertoire.deleteLine', { name: line.name })}
                      onClick={() => void remove(line)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="watch-empty watch-empty-block">
              <GraduationCap size={22} />
              <strong>{t('repertoire.emptyStrong')}</strong>
              <p>{t('repertoire.emptySub')}</p>
              {!showForm && (
                <button
                  className="secondary-button"
                  onClick={() => setShowForm(true)}
                >
                  <Save size={14} /> {t('repertoire.newLine')}
                </button>
              )}
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}
