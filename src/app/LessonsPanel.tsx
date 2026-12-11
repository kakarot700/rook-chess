import { useCallback, useEffect, useRef, useState } from 'react'
import type { Square } from 'chess.js'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  Eye,
  GraduationCap,
  Lightbulb,
  LoaderCircle,
  RotateCcw,
  UserRound,
} from 'lucide-react'
import { Board } from './Board'
import type { PuzzleView } from '../shared/puzzles'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'
import { CATALOG } from '../shared/catalog'

type Step = {
  title: string
  text: string
  kind: 'read' | 'drill'
  puzzleId: string | null
}
type Lesson = {
  id: string
  title: string
  level: string
  summary: string
  minutes: number
  chapter?: string | null
  steps: Step[]
  completedStep: number
  completed: boolean
}
type Chapter = { id: string; title: string; total: number; done: number; lessonIds: string[] }
type ListPayload = { lessons: Lesson[]; practice: number; canSave: boolean; chapters?: Chapter[]; continueAt?: { id: string; step: number } | null }
type StartPayload = {
  lesson: Lesson
  step: number
  drill: PuzzleView | null
  completedStep: number
  canSave: boolean
}
type NextStep = { step: number; title: string; drill: PuzzleView | null }
type MoveAnswer = {
  correct: boolean
  solved: boolean
  fen: string
  ply: number
  message: string
  reply: { san: string } | null
  step: number
  canSave: boolean
  saved: boolean
  completedStep: number
  done?: boolean
  next: NextStep | null
}

/** Only the lesson id and step are kept here; answers stay on the server. */
const STORE = 'rook.lesson'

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

/**
 * Guided lessons. A drill step is played through `/api/lessons/:id/move`, so the
 * page never holds the expected line and the server owns the progress.
 */
export function LessonsPanel({ onOpenProfile }: { onOpenProfile?: () => void }) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const lessonName = (id: string, title: string) => tk(CATALOG.lesson(id)?.nameKey ?? title)
  const stepTitle = (id: string, index: number, title: string) =>
    tk(CATALOG.lesson(id)?.stepKeys?.[index]?.title ?? title)
  const stepText = (id: string, index: number, text: string) =>
    tk(CATALOG.lesson(id)?.stepKeys?.[index]?.text ?? text)
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [continueAt, setContinueAt] = useState<ListPayload['continueAt']>(null)
  const [practice, setPractice] = useState(0)
  const [canSave, setCanSave] = useState(false)
  const [active, setActive] = useState<Lesson | null>(null)
  const [step, setStep] = useState(0)
  const [drill, setDrill] = useState<PuzzleView | null>(null)
  const [fen, setFen] = useState('')
  const [ply, setPly] = useState(0)
  const [state, setState] = useState<'solving' | 'solved' | 'shown'>('solving')
  const [message, setMessage] = useState('')
  const [completedStep, setCompletedStep] = useState(-1)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimer = () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current)
    advanceTimer.current = null
  }
  useEffect(() => clearTimer, [])

  const remember = (id: string | null, at: number) => {
    try {
      if (id) localStorage.setItem(STORE, JSON.stringify({ id, step: at }))
      else localStorage.removeItem(STORE)
    } catch {
      /* The server still holds the progress when storage is blocked. */
    }
  }

  const applyStep = (lesson: Lesson, at: number, next: PuzzleView | null) => {
    clearTimer()
    setActive(lesson)
    setStep(at)
    setDrill(next)
    setFen(next?.fen ?? '')
    setPly(0)
    setState('solving')
    setMessage('')
    remember(lesson.id, at)
  }

  /** Read a lesson step from the server; this is the reload path too. */
  const openStep = useCallback(async (lessonId: string, at: number) => {
    setBusy(true)
    setError('')
    try {
      const body = await api<StartPayload>(`/lessons/${lessonId}/start`, {
        step: at,
      })
      setCanSave(body.canSave)
      setCompletedStep(body.completedStep)
      setLessons((current) =>
        current.map((entry) =>
          entry.id === body.lesson.id ? body.lesson : entry,
        ),
      )
      applyStep(body.lesson, body.step, body.drill)
    } catch (err) {
      setError((err as Error).message || t('lessons.err'))
    } finally {
      setBusy(false)
    }
    // applyStep only touches setters and a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const body = await api<ListPayload>('/lessons')
      setLessons(body.lessons)
      setChapters(body.chapters ?? [])
      setContinueAt(body.continueAt ?? null)
      setPractice(body.practice)
      setCanSave(body.canSave)
      const stored = localStorage.getItem(STORE)
      if (stored) {
        const saved = JSON.parse(stored) as { id: string; step: number }
        const found = body.lessons.find((entry) => entry.id === saved.id)
        if (found) {
          await openStep(
            found.id,
            Math.max(0, Math.min(found.steps.length - 1, saved.step)),
          )
          return
        }
        localStorage.removeItem(STORE)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [openStep])
  useEffect(() => {
    void load()
  }, [load])

  const surface = async (from: Square, to: Square, promotion?: string) => {
    if (!active || !drill || !fen || state !== 'solving' || busy) return
    setBusy(true)
    setError('')
    try {
      const body = await api<MoveAnswer>(`/lessons/${active.id}/move`, {
        step,
        ply,
        from,
        to,
        promotion,
      })
      setCanSave(body.canSave)
      if (!body.correct) {
        setState('shown')
        setMessage(t('lessons.notMove'))
        return
      }
      setFen(body.fen)
      setPly(body.ply)
      if (!body.solved) {
        setMessage(body.reply ? t('puzzles.correctReply', { san: body.reply.san }) : t('lessons.correct'))
        return
      }
      setState('solved')
      setMessage(t('lessons.nice'))
      setCompletedStep(body.completedStep)
      const next = body.next
      if (next) {
        advanceTimer.current = setTimeout(() => {
          applyStep(
            { ...active, completedStep: body.completedStep },
            next.step,
            next.drill,
          )
        }, 1100)
      }
    } catch (err) {
      setError((err as Error).message || t('lessons.err'))
    } finally {
      setBusy(false)
    }
  }

  const nextStep = async () => {
    if (!active) return
    setBusy(true)
    setError('')
    try {
      const body = await api<{
        step: number
        canSave: boolean
        completedStep: number
        done: boolean
        next: NextStep | null
      }>(`/lessons/${active.id}/step`, { step })
      setCanSave(body.canSave)
      setCompletedStep(body.completedStep)
      if (body.next) applyStep({ ...active, completedStep: body.completedStep }, body.next.step, body.next.drill)
      else {
        remember(null, 0)
        setActive(null)
        setMessage('')
        void load()
      }
    } catch (err) {
      setError((err as Error).message || t('lessons.err'))
    } finally {
      setBusy(false)
    }
  }

  const hint = async () => {
    if (!active) return
    try {
      const body = await api<{ hint: string }>(`/lessons/${active.id}/hint`, {
        step,
        ply,
      })
      setMessage(body.hint)
    } catch (err) {
      setError((err as Error).message || t('lessons.hintWrong'))
    }
  }

  const show = async () => {
    if (!active || !drill) return
    setBusy(true)
    try {
      const body = await api<{ san: string[] }>(`/lessons/${active.id}/solution`, {
        step,
      })
      setState('shown')
      setMessage(`${t('puzzles.solution')} ${body.san.join(' ')}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const restart = () => {
    if (!active) return
    void openStep(active.id, step)
  }

  const close = () => {
    clearTimer()
    remember(null, 0)
    setActive(null)
    setDrill(null)
    setFen('')
    setMessage('')
  }

  if (loading) {
    return (
      <div className="lessons-page">
        <div className="puzzle-loading">
          <LoaderCircle className="spin" size={22} />
          {t('lessons.err') === '' ? '' : t('puzzles.loading')}
        </div>
        {error && <p className="analysis-error">{error}</p>}
      </div>
    )
  }

  if (active) {
    const current = active.steps[step]
    const turn = drill?.orientation ?? 'w'
    return (
      <div className="game-layout analysis-layout">
        <section className="board-column" aria-label={t('lessons.board')}>
          <div className="analysis-top">
            <span className="lesson-badge">
              <GraduationCap size={15} /> {tk(CATALOG.level(active.level))}
            </span>
            <span className="analysis-engine-state">
              {step + 1} / {active.steps.length}
            </span>
          </div>
          {drill && current?.kind === 'drill' ? (
            <>
              <Board
                fen={fen || drill.fen}
                pgn=""
                orientation={turn}
                turn={turn}
                enabled={state === 'solving' && !!fen && !busy}
                onMove={(from, to, promotion) => void surface(from, to, promotion)}
              />
              <div className="board-footer">
                <span className="puzzle-status">
                  {state === 'solved' ? (
                    <>
                      <Check size={15} /> {message}
                    </>
                  ) : state === 'shown' ? (
                    message
                  ) : message ? (
                    message
                  ) : (
                    t('lessons.playPosition')
                  )}
                </span>
                <div>
                  <button
                    className="icon-button"
                    title={t('lessons.hintBtn')}
                    aria-label={t('lessons.hintBtn')}
                    disabled={state !== 'solving' || busy}
                    onClick={() => void hint()}
                  >
                    <Lightbulb size={17} />
                  </button>
                  <button
                    className="icon-button"
                    title={t('lessons.solutionBtn')}
                    aria-label={t('lessons.solutionBtn')}
                    disabled={state !== 'solving' || busy}
                    onClick={() => void show()}
                  >
                    <Eye size={17} />
                  </button>
                  <button
                    className="icon-button"
                    title={t('lessons.restart')}
                    aria-label={t('lessons.restart')}
                    disabled={busy}
                    onClick={restart}
                  >
                    <RotateCcw size={16} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="lesson-card">
              <BookOpen size={28} strokeWidth={1.4} />
              <h3>{current ? stepTitle(active.id, step, current.title) : lessonName(active.id, active.title)}</h3>
              <p>{current ? stepText(active.id, step, current.text) : ''}</p>
              <div className="lesson-dots">
                {active.steps.map((entry, index) => (
                  <span
                    key={stepTitle(active.id, index, entry.title)}
                    className={index === step ? 'active' : index < step ? 'past' : ''}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
        <aside className="game-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{t('lessons.eyebrow')}</span>
              <h2>{t('lessons.title')}</h2>
            </div>
            <span className="panel-emblem">
              <GraduationCap size={19} />
            </span>
          </div>
          <div className="analysis-body">
            <button className="text-button lesson-back" onClick={close}>
              <ChevronLeft size={15} /> {t('lessons.title')}
            </button>
            <h3 className="lesson-title">{lessonName(active.id, active.title)}</h3>
            <span className="lesson-level">
              {tk(CATALOG.level(active.level))} · {t('lessons.minutesAbbr2', { n: active.minutes })} ·{' '}
              {Math.max(
                0,
                Math.round(((completedStep + 1) / active.steps.length) * 100),
              )}
              %
            </span>
            {!canSave && (
              <div className="puzzle-guest lesson-guest">
                <UserRound size={16} />
                <div>
                  <strong>{t('lessons.notSaved')}</strong>
                  <p>{t('lessons.claimNote')}</p>
                  {onOpenProfile && (
                    <button className="secondary" onClick={onOpenProfile}>
                      {t('lessons.claimBtn')}
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="lesson-step-list">
              {active.steps.map((entry, index) => (
                <button
                  key={stepTitle(active.id, index, entry.title)}
                  className={index === step ? 'chosen' : ''}
                  onClick={() => void openStep(active.id, index)}
                >
                  <span>{index + 1}</span>
                  <div>
                    <strong>{stepTitle(active.id, index, entry.title)}</strong>
                    <small>{entry.kind === 'drill' ? t('lessons.playPosition') : t('lessons.read')}</small>
                  </div>
                  {completedStep >= index && <Check size={14} />}
                </button>
              ))}
            </div>
            <div className="lesson-nav">
              <button
                className="secondary"
                disabled={step === 0 || busy}
                onClick={() => void openStep(active.id, step - 1)}
              >
                {t('common.back')}
              </button>
              <button className="primary" disabled={busy} onClick={() => void nextStep()}>
                {step >= active.steps.length - 1 ? t('lessons.finish') : t('lessons.nextStep')}{' '}
                <ArrowRight size={15} />
              </button>
            </div>
            {error && <p className="analysis-error">{error}</p>}
          </div>
        </aside>
      </div>
    )
  }

  return (
    <div className="lessons-page">
      <div className="lessons-intro">
        <h2>{t('lessons.introTitle')}</h2>
        <p>{t('lessons.introSub')}</p>
      </div>
      {!canSave && (
        <div className="puzzle-guest lesson-guest">
          <UserRound size={16} />
          <div>
            <strong>{t('lessons.notSaved')}</strong>
            <p>{t('lessons.claimNote2')}</p>
            {onOpenProfile && (
              <button className="secondary" onClick={onOpenProfile}>
                {t('lessons.claimBtn')}
              </button>
            )}
          </div>
        </div>
      )}
      {continueAt && lessons.find((e) => e.id === continueAt.id) && (
        <button className="primary lesson-continue" onClick={() => void openStep(continueAt.id, continueAt.step)} disabled={busy}>
          {t('lessons.continueWhere')}: {tk(CATALOG.lesson(continueAt.id)?.nameKey ?? continueAt.id)} <ArrowRight size={15} />
        </button>
      )}
      <p className="analysis-note">{t('lessons.englishNote')}</p>
      {chapters.length > 0 ? (
        chapters.map((chapter) => (
          <section key={chapter.id} className="lesson-chapter">
            <div className="lesson-chapter-head">
              <h3>{tk(`lessons.chapter.${chapter.id}`)}</h3>
              <span>{t('lessons.chapterProgress')}: {chapter.done}/{chapter.total}</span>
            </div>
            <div className="lesson-grid">
              {chapter.lessonIds.map((id) => lessons.find((e) => e.id === id)).filter(Boolean).map((entry) => (
          <button
            key={entry!.id}
            className={`lesson-card-button ${entry!.completed ? 'finished' : ''}`}
            onClick={() => void openStep(entry!.id, entry!.completedStep + 1)}
            disabled={busy}
          >
            <div className="lesson-card-top">
              <span className="lesson-level">{tk(CATALOG.level(entry!.level))}</span>
              <span className="lesson-minutes">{entry!.completed ? t('lessons.doneMark') : entry!.completedStep >= 0 ? t('lessons.inProgress') : t('lessons.notStarted')}</span>
            </div>
            <h3>{lessonName(entry!.id, entry!.title)}</h3>
            <p>{tk(CATALOG.lesson(entry!.id)?.summaryKey ?? entry!.summary)}</p>
            <span className="lesson-progress">
              {entry!.completed ? (<><Check size={14} /> {t('lessons.completed')}</>) : (<>{t('lessons.stepsCount', { n: entry!.steps.length })} <ArrowRight size={14} /></>)}
            </span>
          </button>
              ))}
            </div>
          </section>
        ))
      ) : (
      <div className="lesson-grid">
        {lessons.map((entry) => (
          <button
            key={entry.id}
            className={`lesson-card-button ${entry.completed ? 'finished' : ''}`}
            onClick={() => void openStep(entry.id, entry.completedStep + 1)}
            disabled={busy}
          >
            <div className="lesson-card-top">
              <span className="lesson-level">{tk(CATALOG.level(entry.level))}</span>
              <span className="lesson-minutes">{t('lessons.minutesAbbr2', { n: entry.minutes })}</span>
            </div>
            <h3>{lessonName(entry.id, entry.title)}</h3>
            <p>{tk(CATALOG.lesson(entry.id)?.summaryKey ?? entry.summary)}</p>
            <span className="lesson-progress">
              {entry.completed ? (
                <>
                  <Check size={14} /> {t('lessons.completed')}
                </>
              ) : (
                <>
                  {t('lessons.stepsCount', { n: entry.steps.length })} <ArrowRight size={14} />
                </>
              )}
            </span>
          </button>
        ))}
      </div>
      )}
      {error && <p className="analysis-error">{error}</p>}
      <div className="lessons-footer">
        <span>
          <GraduationCap size={16} /> {t('lessons.footer', { lessons: lessons.length, practice })}
        </span>
      </div>
    </div>
  )
}
