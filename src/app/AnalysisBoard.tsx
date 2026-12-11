import { useEffect, useMemo, useState } from 'react'
import { Chess, type Color, type Square } from 'chess.js'
import {
  ArrowDownUp,
  BookOpen,
  ChevronLeft,
  Cpu,
  LoaderCircle,
  RotateCcw,
  FileInput,
  Upload,
} from 'lucide-react'
import { Board } from './Board'
import { bookMoves, openingFor } from '../shared/openings'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'
import { CATALOG } from '../shared/catalog'
import './explorer.css'

const START_FEN = new Chess().fen()

function evalText(cp: number | null, mates: [string, string]) {
  if (cp === null) return '—'
  if (Math.abs(cp) >= 9000) return cp > 0 ? mates[0] : mates[1]
  const pawns = cp / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}
function bestSan(fen: string, uci: string | null) {
  if (!uci || uci.length < 4) return '—'
  try {
    const chess = new Chess(fen)
    const move = chess.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci[4],
    })
    return move.san
  } catch {
    return uci
  }
}

/** Free-play analysis board: paste a FEN or PGN, move both sides, ask the server engine. */
export function AnalysisBoard({
  initialMoves,
  onOpenExplorer,
}: {
  initialMoves?: string[]
  onOpenExplorer?: (moves: string[]) => void
} = {}) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const mates: [string, string] = [t('analysis.mateWhite'), t('analysis.mateBlack')]
  const seed = useMemo(() => {
    if (!initialMoves?.length) return null
    try {
      const chess = new Chess()
      for (const san of initialMoves) chess.move(san)
      return { fen: chess.fen(), pgn: chess.pgn(), moves: [...initialMoves] }
    } catch {
      return null
    }
  }, [initialMoves])
  const [fen, setFen] = useState(() => seed?.fen ?? new Chess().fen())
  const [pgn, setPgn] = useState(() => seed?.pgn ?? '')
  const [moves, setMoves] = useState<string[]>(() => seed?.moves ?? [])
  const [orientation, setOrientation] = useState<Color>('w')
  const [input, setInput] = useState('')
  const [importing, setImporting] = useState(false)
  const [importNote, setImportNote] = useState('')
  const [error, setError] = useState('')
  const [engineOn, setEngineOn] = useState(true)
  const [thinking, setThinking] = useState(false)
  const [cp, setCp] = useState<number | null>(null)
  const [best, setBest] = useState<string | null>(null)
  const [depth, setDepth] = useState(3)
  useEffect(() => {
    if (!engineOn) {
      setCp(null)
      setBest(null)
      setThinking(false)
      return
    }
    let live = true
    const controller = new AbortController()
    setThinking(true)
    fetch('/api/analysis/position', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fen, depth }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as {
          cp?: number
          best?: string | null
          error?: string
        }
        if (!response.ok || typeof body.cp !== 'number')
          throw new Error(body.error || t('analysis.errFailed'))
        if (!live) return
        setCp(body.cp)
        setBest(body.best ?? null)
        setThinking(false)
        setError('')
      })
      .catch((engineError: Error) => {
        if (!live || engineError.name === 'AbortError') return
        setThinking(false)
        setEngineOn(false)
        setError(engineError.message)
      })
    return () => {
      live = false
      controller.abort()
    }
  }, [fen, engineOn, depth])

  // Keep the game history intact. Loading only the FEN would truncate the move
  // list (and the opening book) on every move; the PGN carries the whole game.
  const fromHistory = () => {
    const chess = new Chess()
    if (pgn) chess.loadPgn(pgn)
    else chess.load(fen)
    return chess
  }
  const play = (from: Square, to: Square, promotion?: string) => {
    try {
      const chess = fromHistory()
      chess.move({ from, to, promotion })
      setFen(chess.fen())
      setPgn(chess.pgn())
      setMoves(chess.history())
      setError('')
    } catch {
      setError(t('analysis.errIllegal'))
    }
  }
  const playSan = (san: string) => {
    try {
      const chess = fromHistory()
      chess.move(san)
      setFen(chess.fen())
      setPgn(chess.pgn())
      setMoves(chess.history())
      setError('')
    } catch {
      setError(t('analysis.errBook'))
    }
  }
  const undoSingle = () => {
    if (!moves.length) return
    const chess = new Chess()
    if (pgn) chess.loadPgn(pgn)
    else chess.load(fen)
    chess.undo()
    setFen(chess.fen())
    setPgn(chess.pgn())
    setMoves(chess.history())
    setError('')
  }
  const undo = () => {
    if (!moves.length) return
    const chess = new Chess()
    chess.loadPgn(pgn)
    chess.undo()
    setFen(chess.fen())
    setPgn(chess.pgn())
    setMoves(chess.history())
    setError('')
  }
  const reset = () => {
    const chess = new Chess()
    setFen(chess.fen())
    setPgn('')
    setMoves([])
    setError('')
  }
  const load = () => {
    const text = input.trim()
    if (!text) return
    try {
      const fields = text.split(/\s+/)
      let chess: Chess
      if (fields.length >= 4 && fields[0].includes('/')) {
        chess = new Chess(text)
      } else {
        chess = new Chess()
        chess.loadPgn(text)
      }
      setFen(chess.fen())
      setPgn(chess.pgn())
      setMoves(chess.history())
      setOrientation(chess.turn())
      setError('')
      setInput('')
    } catch {
      setError(t('analysis.errRead'))
    }
  }
  const importGame = async () => {
    const text = input.trim()
    if (!text || importing) return
    setImporting(true)
    setError('')
    setImportNote('')
    try {
      const response = await fetch('/api/analysis/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pgn: text }),
      })
      const body = (await response.json()) as {
        moves?: string[]
        startFen?: string
        fen?: string
        pgn?: string
        error?: string
      }
      if (!response.ok || !body.pgn || !body.fen) {
        throw new Error(body.error || t('analysis.importErr'))
      }
      setFen(body.fen)
      setPgn(body.pgn)
      setMoves(body.moves ?? [])
      setOrientation(new Chess(body.fen).turn())
      setInput('')
      setImportNote(t('analysis.importOk'))
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('analysis.importErr'))
    } finally {
      setImporting(false)
    }
  }
  const turn = new Chess(fen).turn()
  const opening = openingFor(moves)
  const book = bookMoves(moves).slice(0, 5)
  return (
    <div className="game-layout analysis-layout">
      <section className="board-column" aria-label={t('analysis.board')}>
        <div className="analysis-top">
          <span
            className={`eval-badge ${cp !== null && cp > 0 ? 'white' : cp !== null && cp < 0 ? 'black' : ''}`}
          >
            {evalText(cp, mates)}
          </span>
          <span className="analysis-engine-state">
            {thinking ? (
              <>
                <LoaderCircle className="spin" size={13} /> {t('analysis.thinking')}
              </>
            ) : engineOn ? (
              <>{t('analysis.engineOn', { depth })}</>
            ) : (
              t('analysis.engineOff')
            )}
          </span>
        </div>
        <Board
          fen={fen}
          pgn={pgn}
          orientation={orientation}
          turn={turn}
          enabled
          onMove={play}
        />
        <div className="board-footer">
          <span>
            {moves.length
              ? t('analysis.toMoveCount', {
                  side: turn === 'w' ? t('common.white') : t('common.black'),
                  count: moves.length,
                  word: moves.length === 1 ? t('analysis.moveOne') : t('analysis.moveOther'),
                })
              : fen === START_FEN
                ? t('analysis.starting')
                : t('analysis.toMoveCount', {
                    side: turn === 'w' ? t('common.white') : t('common.black'),
                    count: 0,
                    word: t('analysis.moveOther'),
                  })}
          </span>
          <div>
            <button
              className="icon-button"
              title={t('analysis.flip')}
              aria-label={t('analysis.flip')}
              onClick={() =>
                setOrientation((side) => (side === 'w' ? 'b' : 'w'))
              }
            >
              <ArrowDownUp size={17} />
            </button>
            <button
              className="icon-button"
              title={t('analysis.undoMove')}
              aria-label={t('analysis.undoMove')}
              disabled={!moves.length}
              onClick={undoSingle}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon-button"
              title={t('analysis.reset')}
              aria-label={t('analysis.reset')}
              onClick={reset}
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
      </section>
      <aside className="game-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">{t('analysis.study')}</span>
            <h2>{t('analysis.title')}</h2>
          </div>
          <span className="panel-emblem">
            <Cpu size={19} />
          </span>
        </div>
        <div className="analysis-body">
          <div className="analysis-eval">
            <div>
              <span>{t('analysis.evaluation')}</span>
              <strong>{evalText(cp, mates)}</strong>
            </div>
            <div>
              <span>{t('analysis.bestMove')}</span>
              <strong>{bestSan(fen, best)}</strong>
            </div>
          </div>
          <div className="opening-card">
            <span className="eyebrow">{t('analysis.openingBook')}</span>
            <strong>{opening ? tk(CATALOG.opening(moves)?.nameKey ?? opening.name) : t('analysis.offBook')}</strong>
            <p>
              {opening
                ? tk(CATALOG.opening(moves)?.blurbKey ?? opening.idea)
                : t('analysis.offBookNote')}
            </p>
            {onOpenExplorer && (
              <button
                className="secondary-button explorer-analysis-link"
                onClick={() => onOpenExplorer(moves)}
              >
                <BookOpen size={14} /> {t('explorer.openInAnalysis')}
              </button>
            )}
            {book.length > 0 && (
              <div className="opening-continuations">
                {book.map((entry) => (
                  <button
                    key={entry.move}
                    title={entry.name}
                    onClick={() => playSan(entry.move)}
                  >
                    {entry.move}
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="rated-toggle">
            <input
              type="checkbox"
              checked={engineOn}
              onChange={(event) => setEngineOn(event.target.checked)}
            />
            <span>
              {t('analysis.serverEngine')}
              <small>{t('analysis.serverEngineRuns', { depth })}</small>
            </span>
          </label>
          <div className="analysis-depth" role="group" aria-label={t('analysis.engineDepth')}>
            <span>{t('analysis.depth')}</span>
            {[2, 3, 4].map((level) => (
              <button
                key={level}
                className={depth === level ? 'active' : ''}
                aria-pressed={depth === level}
                onClick={() => setDepth(level)}
              >
                {level}
              </button>
            ))}
          </div>
          <div className="control-label">{t('analysis.loadPosition')}</div>
          <textarea
            className="analysis-input"
            rows={4}
            spellCheck={false}
            value={input}
            placeholder={t('analysis.paste')}
            onChange={(event) => setInput(event.target.value)}
          />
          <button
            className="primary"
            onClick={load}
            disabled={!input.trim()}
          >
            <Upload size={16} />
            {t('analysis.load')}
          </button>
          {error && <p className="analysis-error">{error}</p>}
          {importNote && <p className="analysis-note">{importNote}</p>}
          <div className="control-label">{t('analysis.importTitle')}</div>
          <p className="analysis-note">{t('analysis.importHint')}</p>
          <button
            className="secondary"
            onClick={() => void importGame()}
            disabled={!input.trim() || importing}
          >
            {importing ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <FileInput size={16} />
            )}
            {t('analysis.importButton')}
          </button>
          <div className="moves-heading">
            <span>{t('analysis.moves')}</span>
            {moves.length > 0 && (
              <button className="text-button" onClick={undo}>
                {t('analysis.undo')}
              </button>
            )}
          </div>
          <div className="move-list analysis-move-list">
            {moves.length ? (
              Array.from({ length: Math.ceil(moves.length / 2) }, (_, index) => (
                <div className="move-row" key={index}>
                  <span>{index + 1}.</span>
                  <span>{moves[index * 2] || ''}</span>
                  <span>{moves[index * 2 + 1] || ''}</span>
                </div>
              ))
            ) : (
              <div className="empty-moves">
                <span>1.</span>
                <span>{t('analysis.toMoveCount', { side: turn === 'w' ? t('common.white') : t('common.black'), count: 0, word: t('analysis.moveOther') })}</span>
              </div>
            )}
          </div>
          <p className="analysis-note">{t('analysis.note')}</p>
        </div>
      </aside>
    </div>
  )
}
