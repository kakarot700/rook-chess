import { useCallback, useEffect, useState } from 'react'
import { useLang } from './i18n'
import {
  ArrowLeft,
  Check,
  Clock3,
  LoaderCircle,
  Lock,
  Timer,
  Trophy,
  Vote,
} from 'lucide-react'
import { Board } from './Board'
import './clubs.css'

type Candidate = {
  uci: string
  san: string
  from: string
  to: string
  promotion: string | null
  votes: number
}
type VoteGame = {
  id: string
  host: { slug: string; name: string } | null
  opponent: { slug: string; name: string } | null
  hostColor: string
  turn: string
  side: 'home' | 'away'
  moveNumber: number
  status: 'voting' | 'finished'
  fen: string
  moves: string[]
  deadline: number
  windowMinutes: number
  result: string | null
  winner: string | null
  viewer: { mySide: 'home' | 'away' | null; canVote: boolean; canAdmin: boolean }
  candidates: Candidate[]
  myVote: string | null
  votesTotal: number
  leader: Candidate | null
  applied?: string | null
}

async function api<T>(path: string, data?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(
    `/api${path}`,
    data === undefined
      ? { cache: 'no-store' }
      : {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
  )
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || '')
  return body as T
}

function clock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/** One vote chess game: the board, member ballots and the vote clock. */
export function VoteChessView({
  clubSlug,
  gameId,
  onBack,
}: {
  clubSlug: string
  gameId: string
  onBack: () => void
}) {
  const { t, language } = useLang(); void language

  const [game, setGame] = useState<VoteGame | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [now, setNow] = useState(Date.now())

  const path = `/clubs/${encodeURIComponent(clubSlug)}/vote/${gameId}`

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true)
      try {
        setGame(await api<VoteGame>(path, undefined))
        setError('')
      } catch (err) {
        if (!quiet) setError((err as Error).message)
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [path],
  )

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void load(true)
    }, 4000)
    return () => clearInterval(timer)
  }, [load])

  const act = async (key: string, work: () => Promise<void>) => {
    setBusy(key)
    setError('')
    setNotice('')
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const cast = (uci: string) =>
    act(`vote:${uci}`, async () => {
      setGame(await api<VoteGame>(`${path}/vote`, { move: uci }))
      setNotice(t('vote.saved'))
    })

  const close = () =>
    act('close', async () => {
      const result = await api<VoteGame>(`${path}/close`, {})
      setGame(result)
      const played = result.moves[result.moves.length - 1]
      setNotice(
        played ? t('vote.closedPlayed', { san: played }) : t('vote.closedToast'),
      )
    })

  const sideName =
    game?.side === 'home' ? game.host?.name : game?.opponent?.name
  const open = !!game && game.status === 'voting' && game.deadline > now
  const turn = (game?.fen.split(' ')[1] ?? 'w') as 'w' | 'b'

  return (
    <div className="clubs-page">
      <button className="club-back" onClick={onBack}>
        <ArrowLeft size={14} /> {t('vote.backClub')}
      </button>
      {error && <p className="analysis-error">{error}</p>}
      {notice && <p className="club-notice">{notice}</p>}
      {loading && !game ? (
        <p className="club-empty">
          <LoaderCircle className="spin" size={18} /> {t('vote.loading')}
        </p>
      ) : game ? (
        <>
          <section className="club-hero">
            <div className="club-hero-main">
              <span className="eyebrow">{t('clubs.vote')} · @{game.host?.slug}</span>
              <h2>
                {game.host?.name} {t('common.vs')} {game.opponent?.name}
              </h2>
              <div className="club-meta">
                <span>
                  {game.status === 'finished'
                    ? `${t('clubs.finishedWord')} · ${game.result ?? ''}`
                    : t('vote.toVote', { name: sideName ?? t('vote.onMove') })}
                </span>
                <span>
                  {t('vote.moveMin', { n: game.moveNumber, m: game.windowMinutes })}
                </span>
                {game.status === 'finished' && game.winner && (
                  <span>
                    <Trophy size={13} /> {t('vote.winsGame', { name: game.winner })}
                  </span>
                )}
              </div>
            </div>
            {game.status === 'voting' && (
              <div className={`vote-clock${open ? '' : ' closed'}`}>
                {open ? <Timer size={14} /> : <Lock size={14} />}
                <strong>{open ? clock(game.deadline - now) : t('vote.closed')}</strong>
                <span>{open ? t('vote.leftToVote') : t('vote.applying')}</span>
              </div>
            )}
          </section>

          <div className="club-columns vote-columns">
            <section className="club-card">
              <div className="club-card-heading">
                <div>
                  <h3>{t('vote.board')}</h3>
                  <p>
                    {game.moves.length
                      ? game.moves
                          .map((san, index) =>
                            index % 2 === 0
                              ? `${index / 2 + 1}. ${san}`
                              : san,
                          )
                          .join(' ')
                      : t('vote.starts')}
                  </p>
                </div>
                <Clock3 size={16} />
              </div>
              <div className="vote-board">
                <Board
                  fen={game.fen}
                  pgn=""
                  orientation={game.hostColor === 'b' ? 'b' : 'w'}
                  turn={turn}
                  enabled={false}
                  onMove={() => {}}
                />
              </div>
            </section>

            <section className="club-card">
              <div className="club-card-heading">
                <div>
                  <h3>
                    {game.status === 'finished' ? t('vote.moves') : t('vote.candidates')}
                  </h3>
                  <p>
                    {game.status === 'finished'
                      ? t('vote.over')
                       : t('vote.votesForMove', { n: game.votesTotal, w: game.votesTotal === 1 ? t('vote.voteWordS') : t('vote.voteWordPl'), m: game.moveNumber })}
                  </p>
                </div>
                <Vote size={16} />
              </div>

              {game.status === 'finished' ? (
                <div className="vote-result">
                  <strong>{game.result ?? t('vote.gameOver')}</strong>
                  <span>
                    {game.winner
                      ? t('vote.wonGame', { name: game.winner })
                      : t('vote.draw')}
                  </span>
                </div>
              ) : (
                <>
                  {game.leader && (
                    <p className="vote-leader">
                      {t('vote.leadingLine', { san: game.leader.san, n: game.leader.votes, w: game.leader.votes === 1 ? t('vote.voteWordS') : t('vote.voteWordPl') })}
                    </p>
                  )}
                  {game.viewer.canVote ? (
                    <p className="club-hint">{t('vote.pick')}</p>
                  ) : game.viewer.mySide === game.side ? (
                    <p className="club-hint">{t('vote.closedNote')}</p>
                  ) : (
                    <p className="club-hint">
                      {game.viewer.mySide
                        ? t('vote.isVoting', { name: sideName ?? '' })
                        : t('vote.membersOnly')}
                    </p>
                  )}
                  <ul className="vote-candidates">
                    {game.candidates.map((candidate) => {
                      const share = game.votesTotal
                        ? Math.round((candidate.votes / game.votesTotal) * 100)
                        : 0
                      const mine = game.myVote === candidate.uci
                      return (
                        <li key={candidate.uci}>
                          <button
                            className={`vote-candidate${mine ? ' mine' : ''}${
                              game.leader?.uci === candidate.uci ? ' leading' : ''
                            }`}
                            disabled={!!busy || !game.viewer.canVote}
                            onClick={() => void cast(candidate.uci)}
                            title={t('vote.for', { san: candidate.san })}
                          >
                            <span className="vote-san">{candidate.san}</span>
                            <span className="vote-bar" aria-hidden="true">
                              <i style={{ width: `${share}%` }} />
                            </span>
                            <span className="vote-count">
                              {candidate.votes}
                              {mine && <Check size={11} />}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}

              {game.viewer.canAdmin && game.status === 'voting' && (
                <button
                  className="secondary-button club-small vote-close"
                  disabled={!!busy || game.votesTotal === 0}
                  onClick={() => void close()}
                >
                  {busy === 'close' ? (
                    <LoaderCircle className="spin" size={14} />
                  ) : (
                    <Lock size={14} />
                  )}
                  {t('vote.closeNow')}
                </button>
              )}
            </section>
          </div>
        </>
      ) : (
        <p className="club-empty">{t('vote.notFound')}</p>
      )}
    </div>
  )
}
