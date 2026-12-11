import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cpu,
  LoaderCircle,
  Play,
  RotateCcw,
  Swords,
  X,
} from 'lucide-react'
import { Board } from './Board'
import { useLang } from './i18n'
import { resultPercents } from '../shared/openings'
import './explorer.css'

type ExplorerNext = {
  move: string
  name: string | null
  games: number
  whiteWins: number
  draws: number
  blackWins: number
  total: number
  fen: string
}
type MasterListItem = {
  id: string
  white: string
  black: string
  year: number
  event: string
  result: string
  excerpt: boolean
  moveCount: number
}
type Node = {
  moves: string[]
  fen: string
  name: string | null
  idea: string | null
  games: number
  whiteWins: number
  draws: number
  blackWins: number
  total: number
  next: ExplorerNext[]
  masterGames: MasterListItem[]
}
type MasterGame = {
  id: string
  white: string
  black: string
  year: number
  event: string
  result: string
  excerpt: boolean
  moves: string[]
  opening: { name: string; idea: string; moves: string[] } | null
}

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/api${path}`, { cache: 'no-store' })
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || '')
  return body as T
}

function fenAfter(moves: string[], plies: number): string {
  const chess = new Chess()
  for (const san of moves.slice(0, plies)) chess.move(san)
  return chess.fen()
}
function pgnAfter(moves: string[], plies: number): string {
  const chess = new Chess()
  for (const san of moves.slice(0, plies)) chess.move(san)
  return chess.pgn()
}

export function ExplorerPanel({
  initialMoves,
  onOpenAnalysis,
  onPlayOpening,
}: {
  initialMoves?: string[]
  onOpenAnalysis: (moves: string[]) => void
  onPlayOpening: (moves: string[]) => void
}) {
  const { t } = useLang()
  const [moves, setMoves] = useState<string[]>(initialMoves ?? [])
  const [node, setNode] = useState<Node | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [game, setGame] = useState<MasterGame | null>(null)
  const [gameLoading, setGameLoading] = useState(false)
  const [gameError, setGameError] = useState('')
  const [ply, setPly] = useState<number | null>(null)

  const loadNode = useCallback(async (path: string[]) => {
    setLoading(true)
    try {
      const body = await api<Node>(
        `/explorer${path.length ? `?moves=${encodeURIComponent(path.join(','))}` : ''}`,
      )
      setNode(body)
      setError('')
    } catch (err) {
      setError((err as Error).message || t('explorer.errLoad'))
      setNode(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadNode(moves)
  }, [moves, loadNode])

  const openGame = useCallback(async (id: string) => {
    setGameLoading(true)
    setGameError('')
    setGame(null)
    setPly(null)
    try {
      const body = await api<MasterGame>(`/explorer/games/${encodeURIComponent(id)}`)
      setGame(body)
    } catch (err) {
      setGameError((err as Error).message || t('explorer.errGame'))
    } finally {
      setGameLoading(false)
    }
  }, [])

  const plies = game ? (ply ?? game.moves.length) : 0
  const gameFen = useMemo(
    () => (game ? fenAfter(game.moves, plies) : ''),
    [game, plies],
  )
  const gamePgn = useMemo(
    () => (game ? pgnAfter(game.moves, plies) : ''),
    [game, plies],
  )
  const turn: 'w' | 'b' = gameFen ? (new Chess(gameFen).turn() as 'w' | 'b') : 'w'
  const pct = node ? resultPercents(node) : { white: 0, draws: 0, black: 0 }
  const sideToMove = node
    ? new Chess(node.fen).turn() === 'w'
      ? t('common.white')
      : t('common.black')
    : t('common.white')

  return (
    <div className="watch-page explorer-page">
      <section className="watch-intro">
        <div>
          <span className="watch-eyebrow">{t('explorer.title')}</span>
          <h2>{t('explorer.title')}</h2>
          <p>{t('explorer.intro')}</p>
          <p className="explorer-english-note">{t('explorer.englishNote')}</p>
        </div>
        <span className="watch-mark" aria-hidden="true">
          <BookOpen size={26} />
        </span>
      </section>

      {error && (
        <div className="watch-error" role="alert">
          <span>{error}</span>
          <button className="secondary-button" onClick={() => void loadNode(moves)}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}

      <section className="watch-viewer explorer-layout">
        <div className="watch-board">
          <div className="watch-side">
            <span>
              <strong>
                {node?.name ??
                  (moves.length ? t('explorer.offBook') : t('explorer.startPosition'))}
              </strong>
            </span>
            <span className="explorer-to-move">
              {t('explorer.toMove', { side: sideToMove })}
            </span>
          </div>
          {loading && !node ? (
            <p className="watch-empty">
              <LoaderCircle className="spin" size={16} /> {t('watch.loadingLive')}
            </p>
          ) : node ? (
            <Board
              fen={node.fen}
              pgn={moves.length ? pgnAfter(moves, moves.length) : ''}
              moves={moves}
              orientation="w"
              turn={new Chess(node.fen).turn() as 'w' | 'b'}
              enabled={false}
              onMove={() => {}}
            />
          ) : (
            <p className="watch-empty">{t('explorer.errLoad')}</p>
          )}
          <div className="explorer-path">
            {moves.length ? (
              <>
                <button
                  className="text-button"
                  onClick={() => {
                    setMoves(moves.slice(0, -1))
                    setGame(null)
                  }}
                >
                  <ArrowLeft size={13} /> {t('explorer.back')}
                </button>
                <button
                  className="text-button"
                  onClick={() => {
                    setMoves([])
                    setGame(null)
                  }}
                >
                  <RotateCcw size={13} /> {t('explorer.reset')}
                </button>
              </>
            ) : (
              <span className="explorer-from-start">{t('explorer.fromStart')}</span>
            )}
          </div>
        </div>

        <aside className="watch-info explorer-info">
          <div className="explorer-line" aria-label={t('explorer.moves') ?? t('explorer.nextMoves')}>
            {moves.length ? (
              moves.map((move, index) => (
                <span key={index} className="explorer-chip">
                  {index % 2 === 0 ? `${index / 2 + 1}.` : ''} {move}
                </span>
              ))
            ) : (
              <span className="explorer-chip muted">{t('explorer.startPosition')}</span>
            )}
          </div>

          {node?.idea && <p className="explorer-idea">{node.idea}</p>}

          <div className="explorer-stats" aria-label={t('explorer.resultWhite')}>
            <div
              className="explorer-bar"
              role="img"
              aria-label={`${t('explorer.resultWhite')} ${pct.white}%, ${t('explorer.resultDraws')} ${pct.draws}%, ${t('explorer.resultBlack')} ${pct.black}%`}
            >
              <span className="bar-white" style={{ width: `${pct.white}%` }} />
              <span className="bar-draw" style={{ width: `${pct.draws}%` }} />
              <span className="bar-black" style={{ width: `${pct.black}%` }} />
            </div>
            <div className="explorer-legend">
              <span>
                {t('explorer.resultWhite')}: {node ? pct.white : 0}% ({node?.whiteWins ?? 0})
              </span>
              <span>
                {t('explorer.resultDraws')}: {node ? pct.draws : 0}% ({node?.draws ?? 0})
              </span>
              <span>
                {t('explorer.resultBlack')}: {node ? pct.black : 0}% ({node?.blackWins ?? 0})
              </span>
            </div>
            <p className="explorer-games-count">
              {node && node.games > 0
                ? t('explorer.gamesHere', { n: node.games })
                : t('explorer.noGamesHere')}
            </p>
          </div>

          <h3 className="explorer-heading">{t('explorer.nextMoves')}</h3>
          {loading && !node ? (
            <p className="watch-empty">
              <LoaderCircle className="spin" size={15} /> {t('watch.loadingLive')}
            </p>
          ) : node && node.next.length ? (
            <ul className="explorer-next-list">
              {node.next.map((entry) => {
                const p = resultPercents(entry)
                return (
                  <li key={entry.move}>
                    <button
                      className="explorer-next-row"
                      onClick={() => {
                        setMoves([...moves, entry.move])
                        setGame(null)
                      }}
                    >
                      <span className="explorer-next-move">{entry.move}</span>
                      <span className="explorer-next-name">
                        {entry.name ?? (entry.games > 0 ? t('explorer.continueMaster') : t('explorer.continueBook'))}
                      </span>
                      <span className="explorer-next-bar" aria-hidden="true">
                        <span className="bar-white" style={{ width: `${p.white}%` }} />
                        <span className="bar-draw" style={{ width: `${p.draws}%` }} />
                        <span className="bar-black" style={{ width: `${p.black}%` }} />
                      </span>
                      <span className="explorer-next-meta">
                        {entry.games > 0
                          ? `${p.white}/${p.draws}/${p.black} · ${entry.games}`
                          : t('explorer.continueBook')}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="watch-empty">{t('explorer.noGamesHere')}</p>
          )}

          <div className="explorer-actions">
            <button
              className="secondary-button"
              disabled={!node}
              onClick={() => node && onOpenAnalysis(moves)}
            >
              <Cpu size={14} /> {t('explorer.openInAnalysis')}
            </button>
            <button
              className="secondary-button"
              disabled={!node}
              onClick={() => node && onPlayOpening(moves)}
            >
              <Swords size={14} /> {t('explorer.playGame')}
            </button>
          </div>

          <h3 className="explorer-heading">{t('explorer.masterGames')}</h3>
          {node && node.masterGames.length ? (
            <ul className="explorer-games-list">
              {node.masterGames.map((item) => (
                <li key={item.id}>
                  <button
                    className={game?.id === item.id ? 'explorer-game-row selected' : 'explorer-game-row'}
                    onClick={() => void openGame(item.id)}
                  >
                    <span className="explorer-game-players">
                      <strong>{item.white}</strong>
                      <span> vs </span>
                      <strong>{item.black}</strong>{' '}
                      <span className="explorer-game-year">
                        · {item.year} · {item.event}
                      </span>
                    </span>
                    <span className="explorer-game-meta">
                      {item.result}
                      {item.excerpt ? ` · ${t('explorer.excerpt')} (${item.moveCount})` : ''}
                      <Play size={13} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="watch-empty">{t('explorer.noGamesHere')}</p>
          )}

          {gameLoading && (
            <p className="watch-empty">
              <LoaderCircle className="spin" size={15} /> {t('watch.opening')}
            </p>
          )}
          {gameError && <p className="analysis-error">{gameError}</p>}

          {game && (
            <div className="explorer-replay">
              <div className="explorer-replay-head">
                <div>
                  <strong>
                    {game.white} vs {game.black}
                  </strong>
                  <span>
                    {' '}
                    · {game.year} · {game.event} · {game.result}
                    {game.excerpt ? ` · ${t('explorer.excerpt')}` : ''}
                  </span>
                  {game.opening && (
                    <p className="explorer-replay-opening">
                      {game.opening.name} — {game.opening.idea}
                    </p>
                  )}
                  {game.excerpt && (
                    <p className="explorer-replay-note">{t('explorer.verifiedPrefix')}</p>
                  )}
                </div>
                <button
                  className="icon-button"
                  aria-label={t('explorer.closeReplay')}
                  title={t('explorer.closeReplay')}
                  onClick={() => {
                    setGame(null)
                    setPly(null)
                  }}
                >
                  <X size={16} />
                </button>
              </div>
              <Board
                fen={gameFen}
                pgn={gamePgn}
                moves={game.moves.slice(0, plies)}
                orientation="w"
                turn={turn}
                enabled={false}
                onMove={() => {}}
              />
              <div className="watch-nav">
                <button
                  className="icon-button"
                  aria-label={t('explorer.first')}
                  title={t('explorer.first')}
                  disabled={plies === 0}
                  onClick={() => setPly(0)}
                >
                  <ChevronsLeft size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label={t('explorer.prev')}
                  title={t('explorer.prev')}
                  disabled={plies === 0}
                  onClick={() =>
                    setPly((current) => Math.max(0, (current ?? game.moves.length) - 1))
                  }
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="watch-ply">
                  {t('explorer.moveOf', { a: plies, b: game.moves.length })}
                </span>
                <button
                  className="icon-button"
                  aria-label={t('explorer.next')}
                  title={t('explorer.next')}
                  disabled={plies >= game.moves.length}
                  onClick={() =>
                    setPly((current) =>
                      Math.min(game.moves.length, (current ?? game.moves.length) + 1),
                    )
                  }
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label={t('explorer.last')}
                  title={t('explorer.last')}
                  disabled={plies >= game.moves.length}
                  onClick={() => setPly(null)}
                >
                  <ChevronsRight size={16} />
                </button>
              </div>
              <ol className="watch-move-list" aria-label={t('watch.moves')}>
                {Array.from({ length: Math.ceil(game.moves.length / 2) }, (_, index) => {
                  const white = index * 2 + 1
                  return (
                    <li key={index}>
                      <span className="watch-move-number">{index + 1}.</span>
                      <button
                        className={plies === white ? 'current' : ''}
                        onClick={() => setPly(white)}
                      >
                        {game.moves[index * 2]}
                      </button>
                      {game.moves[index * 2 + 1] && (
                        <button
                          className={plies === white + 1 ? 'current' : ''}
                          onClick={() => setPly(white + 1)}
                        >
                          {game.moves[index * 2 + 1]}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
        </aside>
      </section>
    </div>
  )
}
