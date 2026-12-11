import { useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  LoaderCircle,
  Sparkles,
  Star,
  ThumbsUp,
  X,
  Zap,
} from 'lucide-react'
import { Board } from './Board'
import {
  CLASSIFICATIONS,
  winPercent,
  type Classification,
  type GameReview,
} from '../shared/review'
import './review.css'
import { useLang } from './i18n'

export type ReviewGame = {
  id: string
  pgn: string
  moves: string[]
  startFen: string
  orientation: 'w' | 'b'
  white: string
  black: string
}

const ICONS: Record<Classification, typeof Check> = {
  Brilliant: Sparkles,
  Great: Star,
  Best: Check,
  Good: ThumbsUp,
  Book: BookOpen,
  Inaccuracy: AlertTriangle,
  Mistake: X,
  Blunder: Zap,
  Miss: Eye,
}

function prefix(fen: string, moves: string[], plies: number) {
  const chess = new Chess(fen)
  for (const san of moves.slice(0, plies)) {
    try {
      chess.move(san)
    } catch {
      break
    }
  }
  return chess
}


export function ReviewPanel({
  game,
  report,
  loading,
  error,
  onAnalyse,
  onClose,
  onOpenUpgrade,
}: {
  game: ReviewGame
  report: GameReview | null
  loading: boolean
  error: string
  onAnalyse: () => void
  onClose: () => void
  onOpenUpgrade?: () => void
}) {
  const { t } = useLang()
  const evalText = (cp: number) => {
    const pawns = cp / 100
    if (cp > 10000) return t('review.mate')
    if (cp < -10000) return `-${t('review.mate')}`
    return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`
  }
  const [ply, setPly] = useState(0)
  useEffect(() => {
    setPly(report?.moves.length ?? 0)
  }, [report])
  const view = useMemo(
    () => prefix(game.startFen, game.moves, ply),
    [game.startFen, game.moves, ply],
  )
  const selected = report?.moves[ply - 1] ?? null
  const showEngine =
    selected &&
    !!selected.bestSan &&
    ['Inaccuracy', 'Mistake', 'Blunder', 'Miss'].includes(selected.classification)
  return (
    <div className="rv-panel">
      <div className="rv-heading">
        <div>
          <span className="rv-eyebrow">
            {report ? t('review.serverSide', { engine: report.engine, depth: report.depth }) : t('review.eyebrow')}
          </span>
          <h2>{t('review.title')}</h2>
          <p className="rv-players">
            {report?.white ?? game.white} {t('common.vs')} {report?.black ?? game.black}
          </p>
        </div>
        <button className="icon-button" aria-label={t('review.close')} onClick={onClose}>
          <X size={19} />
        </button>
      </div>
      {error ? (
        <div className="rv-error">
          <p>{error}</p>
          {error.toLowerCase().includes('upgrade') && onOpenUpgrade && (
            <button className="primary-button" onClick={onOpenUpgrade}>
              {t('app.openUpgrade')}
            </button>
          )}
          {!error.toLowerCase().includes(t('review.claim')) && (
            <button className="rv-analyse" onClick={onAnalyse}>
              {t('common.tryAgain')}
            </button>
          )}
        </div>
      ) : null}
      {loading ? (
        <div className="rv-loading">
          <LoaderCircle className="spin" size={24} />
          <p>{t('review.analysing')}</p>
          <div className="rv-progress">
            <i />
          </div>
          <small>{t('review.slowNote')}</small>
        </div>
      ) : null}
      {report ? (
        <div className="rv-body">
          <div className="rv-board">
            <Board
              fen={view.fen()}
              pgn={view.pgn()}
              orientation={game.orientation}
              turn={view.turn()}
              enabled={false}
              onMove={() => {}}
            />
            <div className="rv-stepper">
              <button
                className="icon-button"
                aria-label={t('review.prev')}
                disabled={ply === 0}
                onClick={() => setPly((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft size={18} />
              </button>
              <span>
                {ply === 0 ? t('review.start') : t('review.moveN', { n: Math.ceil(ply / 2) })}
                {selected ? ` · ${selected.san}` : ''}
              </span>
              <button
                className="icon-button"
                aria-label={t('review.next')}
                disabled={ply >= report.moves.length}
                onClick={() => setPly((value) => Math.min(report.moves.length, value + 1))}
              >
                <ChevronRight size={18} />
              </button>
            </div>
            {showEngine ? (
              <p className="rv-engine">
                {t('review.engineLine', { cls: t('class.' + selected!.classification), san: selected!.bestSan ?? '' })}
              </p>
            ) : null}
            {selected ? (
              <p className="rv-move-facts">
                {t('review.facts', { eval: evalText(selected.cpAfter), cp: selected.cpLoss, pct: selected.loss.toFixed(1) })}
              </p>
            ) : null}
          </div>
          <div className="rv-summary">
            <div className="rv-accuracy">
              <div>
                <span>{t('common.white')}</span>
                <strong>{report.accuracy.w}%</strong>
                <small>{t('review.accuracy')}</small>
              </div>
              <div>
                <span>{t('common.black')}</span>
                <strong>{report.accuracy.b}%</strong>
                <small>{t('review.accuracy')}</small>
              </div>
            </div>
            <div className="rv-counts" role="table" aria-label={t('review.byClass')}>
              <div className="rv-count-head" role="row">
                <span />
                <span>{t('common.white')}</span>
                <span>{t('common.black')}</span>
              </div>
              {CLASSIFICATIONS.map((name) => {
                const Icon = ICONS[name]
                return (
                  <div key={name} className={`rv-count rv-${name.toLowerCase()}`} role="row">
                    <span>
                      <Icon size={13} /> {t('class.' + name)}
                    </span>
                    <span>{report.counts.w[name]}</span>
                    <span>{report.counts.b[name]}</span>
                  </div>
                )
              })}
            </div>
          </div>
          <EvalGraph report={report} ply={ply} onPick={setPly} />
          <ol className="rv-moves">
            {Array.from({ length: Math.ceil(report.moves.length / 2) }, (_, index) => (
              <li key={index}>
                <span className="rv-number">{index + 1}.</span>
                {[report.moves[index * 2], report.moves[index * 2 + 1]].map((move, slot) => {
                  if (!move) return <span key={slot} className="rv-empty" />
                  const Icon = ICONS[move.classification]
                  return (
                    <button
                      key={slot}
                      className={`rv-move rv-${move.classification.toLowerCase()} ${
                        move.ply === ply ? 'rv-current' : ''
                      }`}
                      title={t('review.cpTitle', { cls: t('class.' + move.classification), cp: move.cpLoss })}
                      onClick={() => setPly(move.ply)}
                    >
                      <Icon size={12} />
                      {move.san}
                      <small>{evalText(move.cpAfter)}</small>
                    </button>
                  )
                })}
              </li>
            ))}
          </ol>
          {report.keyMoments.length ? (
            <div className="rv-moments">
              <h3>{t('review.keyMoments')}</h3>
              <ol>
                {report.keyMoments.map((moment) => (
                  <li key={moment.ply}>
                    <button onClick={() => setPly(moment.ply)}>
                      <span className={`rv-tag rv-${moment.classification.toLowerCase()}`}>
                        {t('class.' + moment.classification)}
                      </span>
                      {moment.color === 'w' ? t('common.white') : t('common.black')} {moment.ply}. {moment.san}
                      {moment.bestSan ? <small>{t('review.better', { san: moment.bestSan })}</small> : null}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <div className="rv-foot">
            <button className="rv-analyse" onClick={onAnalyse}>
              {t('clz.analyseAgain')}
            </button>
            <p className="rv-note">
              {t('clz.classNote')}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export const MOVE_ICONS = ICONS

function EvalGraph({
  report,
  ply,
  onPick,
}: {
  report: GameReview
  ply: number
  onPick: (ply: number) => void
}) {
  const { t } = useLang()
  const width = 620
  const height = 140
  const middle = height / 2
  const points = report.moves.length
    ? [report.moves[0].cpBefore, ...report.moves.map((move) => move.cpAfter)]
    : [0]
  const x = (index: number) =>
    points.length > 1 ? (index / (points.length - 1)) * width : width / 2
  const y = (cp: number) => {
    const bounded = Math.max(-700, Math.min(700, cp))
    return middle - (bounded / 700) * (middle - 12)
  }
  const line = points.map((cp, index) => `${x(index)},${y(cp)}`).join(' ')
  const marks = report.moves.filter((move) =>
    ['Blunder', 'Mistake', 'Miss'].includes(move.classification),
  )
  return (
    <svg
      className="rv-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={t('review.graph')}
    >
      <line x1="0" y1={middle} x2={width} y2={middle} className="rv-axis" />
      <polygon points={`0,${middle} ${line} ${width},${middle}`} className="rv-area" />
      <polyline points={line} className="rv-line" />
      {marks.map((move) => (
        <circle
          key={move.ply}
          cx={x(move.ply)}
          cy={y(move.cpAfter)}
          r={move.classification === 'Blunder' ? 5 : 4}
          className={`rv-point rv-${move.classification.toLowerCase()}`}
          onClick={() => onPick(move.ply)}
        />
      ))}
      <line x1={x(ply)} y1={0} x2={x(ply)} y2={height} className="rv-cursor" />
      <title>{t('review.winChance', { n: Math.round(winPercent(0)) })}</title>
    </svg>
  )
}
