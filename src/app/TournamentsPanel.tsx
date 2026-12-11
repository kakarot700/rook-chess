import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  Crown,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import { CONTROLS } from '../shared/game'
import { categoryFor } from '../shared/rating'
import type { PublicGame } from '../shared/game'
import { useLang } from './i18n'
import type {
  BracketMatch,
  Standing,
  Tournament,
  TournamentFormat,
  TournamentStatus,
} from '../shared/tournaments'

type BracketEntry = BracketMatch & { mine: boolean }
type Bracket = {
  rounds: { round: number; matches: BracketEntry[] }[]
  champion: string | null
  myMatch: BracketEntry | null
}
type Summary = Tournament & {
  status: TournamentStatus
  roundsPlayed: number
  entrantCount: number
  activeGames: number
  joined: boolean
  host: boolean
  winner: Standing | null
  leader?: Standing | null
}
type Detail = {
  tournament: Summary
  standings: Standing[]
  winner: Standing | null
  leader: Standing | null
  bracket: Bracket | null
  joined: boolean
  you: string
  myGame: PublicGame | null
}
type PairResponse = {
  game?: PublicGame
  waiting?: boolean
  bye?: boolean
  round?: number
  complete?: boolean
  message?: string
  detail?: Detail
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
  if (!response.ok)
    throw new Error(body.error || '')
  return body as T
}

function formatLabel(tournament: { minutes: number; increment: number }) {
  return `${tournament.minutes} + ${tournament.increment}`
}

/** Tournament lobby: create, join, pair and follow live standings. */
export function TournamentsPanel({
  signedIn,
  onOpenGame,
}: {
  signedIn: boolean
  onOpenGame: (game: PublicGame) => void
}) {
  const { t } = useLang()
  const statusLabel = (status: TournamentStatus) =>
    status === 'live' ? t('tournaments.live') : status === 'finished' ? t('tournaments.finished') : t('tournaments.upcoming')
  const formatName = (format: TournamentFormat) =>
    format === 'arena' ? t('tournaments.arena') : format === 'swiss' ? t('tournaments.swiss') : t('tournaments.knockout')
  const remainingLabel = (tournament: Summary) => {
    if (tournament.status !== 'live') return null
    if (tournament.format === 'swiss')
      return t('tournaments.roundOf', { a: Math.min(tournament.roundsPlayed + 1, tournament.rounds ?? 1), b: tournament.rounds ?? 1 })
    if (tournament.format === 'knockout') return t('tournaments.roundN', { n: tournament.roundsPlayed || 1 })
    const minutes = Math.max(0, Math.ceil((tournament.endsAt - Date.now()) / 60000))
    return t('tournaments.minLeft', { n: minutes })
  }
  const [list, setList] = useState<Summary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('Friday Arena')
  const [description, setDescription] = useState('')
  const [format, setFormat] = useState<TournamentFormat>('arena')
  const [control, setControl] = useState('5-0')
  const [duration, setDuration] = useState(30)
  const [rounds, setRounds] = useState(3)
  const [rated, setRated] = useState(false)

  const loadList = useCallback(async () => {
    try {
      const body = await api<{ tournaments: Summary[] }>('/tournaments')
      setList(body.tournaments)
      setError('')
    } catch (err) {
      setError((err as Error).message || t('tournaments.err'))
    } finally {
      setLoading(false)
    }
  }, [])
  const loadDetail = useCallback(async (id: string, quiet = false) => {
    if (!quiet) setDetailLoading(true)
    try {
      const body = await api<Detail>(`/tournaments/${id}`)
      setDetail(body)
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message || t('tournaments.err'))
    } finally {
      if (!quiet) setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadList()
    const timer = setInterval(() => {
      if (!document.hidden && !selected) void loadList()
    }, 6000)
    return () => clearInterval(timer)
  }, [loadList, selected])
  useEffect(() => {
    if (!selected) return
    setDetail(null)
    void loadDetail(selected)
    const timer = setInterval(() => {
      if (!document.hidden) void loadDetail(selected, true)
    }, 4000)
    return () => clearInterval(timer)
  }, [selected, loadDetail])

  const [minutes, increment] = useMemo(() => {
    const [base, extra] = control.split('-').map(Number)
    return [base, extra] as const
  }, [control])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const body = await api<Detail>('/tournaments', {
        name,
        description,
        format,
        minutes,
        increment,
        rated,
        durationMinutes: format === 'arena' ? duration : undefined,
        rounds: format === 'swiss' ? rounds : undefined,
      })
      setCreating(false)
      setList((current) => [body.tournament, ...current])
      setSelected(body.tournament.id)
      setDetail(body)
    } catch (err) {
      setError((err as Error).message || t('tournaments.err'))
    } finally {
      setBusy(false)
    }
  }

  const join = async () => {
    if (!selected) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setDetail(await api<Detail>(`/tournaments/${selected}/join`, {}))
      void loadList()
    } catch (err) {
      setError((err as Error).message || t('tournaments.err'))
    } finally {
      setBusy(false)
    }
  }

  const start = async () => {
    if (!selected) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setDetail(await api<Detail>(`/tournaments/${selected}/start`, {}))
      setNotice(t('tournaments.joinedLive'))
      void loadList()
    } catch (err) {
      setError((err as Error).message || t('tournaments.err'))
    } finally {
      setBusy(false)
    }
  }

  const leave = async () => {
    if (!selected) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setDetail(await api<Detail>(`/tournaments/${selected}/leave`, {}))
      setNotice(t('tournaments.left'))
      void loadList()
    } catch (err) {
      setError((err as Error).message || t('tournaments.err'))
    } finally {
      setBusy(false)
    }
  }

  const pair = async () => {
    if (!selected) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const body = await api<PairResponse>(`/tournaments/${selected}/pair`, {})
      if (body.detail) setDetail(body.detail)
      if (body.game) {
        setNotice(t('tournaments.gameReady'))
        onOpenGame(body.game)
        return
      }
      if (body.bye) setNotice(t('tournaments.byeToast', { round: body.round ?? 1 }))
      else if (body.complete) setNotice(t('tournaments.complete'))
      else setNotice(body.message || t('tournaments.waiting'))
      await loadDetail(selected, true)
      void loadList()
    } catch (err) {
      setError((err as Error).message || t('tournaments.err'))
    } finally {
      setBusy(false)
    }
  }

  if (selected && detail) {
    const tournament = detail.tournament
    const myGame = detail.myGame
    return (
      <div className="tournament-page">
        <div className="tournament-toolbar">
          <button
            className="text-button"
            onClick={() => {
              setSelected(null)
              setDetail(null)
              setNotice('')
              void loadList()
            }}
          >
            <ArrowLeft size={15} /> {t('tournaments.all')}
          </button>
          <span className={`tournament-status ${tournament.status}`}>
            {statusLabel(tournament.status)}
          </span>
        </div>
        <header className="tournament-header">
          <div>
            <span className="eyebrow">
              {formatName(tournament.format)} · {formatLabel(tournament)} ·{' '}
              {t('pool.' + categoryFor(tournament.minutes, tournament.increment))}
            </span>
            <h2>{tournament.name}</h2>
            {tournament.description && (
              <p className="tournament-description">{tournament.description}</p>
            )}
            <p>
              {tournament.rated ? t('tournaments.rated') : t('tournaments.casual')} ·{' '}
              {tournament.entrantCount}{' '}
              {tournament.entrantCount === 1 ? t('tournaments.playerWord') : t('tournaments.playersWord')}
              {remainingLabel(tournament) ? ` · ${remainingLabel(tournament)}` : ''}
              {tournament.host ? t('tournaments.hostLine') : ''}
            </p>
          </div>
          <div className="tournament-actions">
            {tournament.host && tournament.status === 'upcoming' && (
              <button className="primary" disabled={busy} onClick={start}>
                {busy ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <Play size={16} />
                )}
                {t('tournaments.startBtn')}
              </button>
            )}
            {!detail.joined && tournament.status === 'upcoming' && (
              <button
                className={tournament.host ? 'secondary' : 'primary'}
                disabled={busy}
                onClick={join}
              >
                <Plus size={16} /> {t('tournaments.joinBtn')}
              </button>
            )}
            {detail.joined && tournament.status === 'upcoming' && (
              <button className="secondary" disabled={busy} onClick={leave}>
                <X size={16} /> {t('tournaments.leave')}
              </button>
            )}
            {detail.joined && tournament.status === 'live' && !myGame && (
              <button className="primary" disabled={busy} onClick={pair}>
                {busy ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <Swords size={16} />
                )}
                {tournament.format === 'arena'
                  ? t('tournaments.findOpponent')
                  : tournament.format === 'swiss'
                    ? t('tournaments.playRound', { n: Math.min(tournament.roundsPlayed + 1, tournament.rounds ?? 1) })
                    : t('tournaments.openRound')}
              </button>
            )}
            {myGame && (
              <button className="primary" onClick={() => onOpenGame(myGame)}>
                <Swords size={16} /> {t('tournaments.openGame')}
              </button>
            )}
            <button
              className="icon-button"
              title={t('tournaments.refresh')}
              aria-label={t('tournaments.refresh')}
              onClick={() => void loadDetail(tournament.id)}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </header>
        {tournament.status === 'finished' && detail.winner && (
          <div className="tournament-winner">
            <Crown size={22} />
            <div>
              <span>{t('tournaments.winner')}</span>
              <strong>{detail.winner.name}</strong>
            </div>
            <em>{detail.winner.score}</em>
          </div>
        )}
        {tournament.status === 'live' && detail.leader && (
          <div className="tournament-leader">
            <Crown size={16} /> {t('tournaments.leader')} <strong>{detail.leader.name}</strong> (
            {detail.leader.score})
          </div>
        )}
        {notice && <p className="tournament-notice">{notice}</p>}
        {error && <p className="analysis-error">{error}</p>}
        {tournament.format === 'knockout' && detail.bracket && (
          <div className="standings-card bracket-card">
            <div className="moves-heading">
              <span>{t('tournaments.bracket')}</span>
              <span className="count-badge">
                
                {t('tournaments.bracketRounds', { n: detail.bracket.rounds.length })}
              </span>
            </div>
            <div className="bracket-rounds">
              {detail.bracket.rounds.map((round) => (
                <div key={round.round} className="bracket-round">
                  <span className="bracket-round-label">{t('tournaments.round', { n: round.round })}</span>
                  {round.matches.map((match) => (
                    <div
                      key={match.slot}
                      className={`bracket-match ${match.mine ? 'mine' : ''}`}
                    >
                      <span className={match.winnerKey === match.aKey ? 'won' : ''}>
                        {match.aName}
                      </span>
                      <span className={match.winnerKey === match.bKey ? 'won' : ''}>
                        {match.bName ?? t('tournaments.bye')}
                      </span>
                      {match.winnerKey && (
                        <em>{match.bKey ? t('tournaments.wonWord') : t('tournaments.bye')}</em>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
        {tournament.format !== 'knockout' && (
        <div className="standings-card">
          <div className="moves-heading">
            <span>{t('tournaments.standings')}</span>
            {tournament.format === 'swiss' ? (
              <span className="count-badge">
                {t('tournaments.roundsN', { a: tournament.roundsPlayed, b: tournament.rounds ?? 1 })}
              </span>
            ) : (
              <span className="count-badge">
                {t('tournaments.inPlayN', { n: tournament.activeGames })}
              </span>
            )}
          </div>
          {detail.standings.length ? (
            <table className="standings">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('tournaments.player')}</th>
                  <th>{t('tournaments.pts')}</th>
                  <th>W</th>
                  <th>D</th>
                  <th>L</th>
                  <th>{t('tournaments.bye')}</th>
                </tr>
              </thead>
              <tbody>
                {detail.standings.map((row) => (
                  <tr
                    key={row.playerKey}
                    className={row.playerKey === detail.you ? 'you' : ''}
                  >
                    <td>{row.rank}</td>
                    <td>{row.name}</td>
                    <td className="standings-score">{row.score}</td>
                    <td>{row.wins}</td>
                    <td>{row.draws}</td>
                    <td>{row.losses}</td>
                    <td>{row.byes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty-history">
              <Users size={26} strokeWidth={1.3} />
              <p>{t('tournaments.noPlayers')}</p>
            </div>
          )}
        </div>
        )}
        <p className="analysis-note">
          {tournament.format === 'arena'
            ? t('tournaments.arenaNote')
            : tournament.format === 'swiss'
              ? t('tournaments.swissNote')
              : t('tournaments.knockoutNote')}
        </p>
        {detailLoading && <p className="analysis-note">{t('tournaments.refreshing')}</p>}
      </div>
    )
  }

  return (
    <div className="tournament-page">
      <div className="tournaments-heading">
        <div>
          <h2>{t('tournaments.title')}</h2>
          <p>{t('tournaments.intro')}
          </p>
        </div>
        <button
          className={creating ? 'secondary' : 'primary'}
          onClick={() => setCreating(!creating)}
        >
          {creating ? <X size={16} /> : <Plus size={16} />}
          {creating ? t('tournaments.cancel') : t('tournaments.createBtn')}
        </button>
      </div>
      {creating && (
        <div className="tournament-create">
          <label className="tournament-field">
            {t('tournaments.nameWord')}
            <input
              value={name}
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('tournaments.namePh')}
            />
          </label>
          <label className="tournament-field tournament-description-field">
            {t('tournaments.descWord')}
            <input
              value={description}
              maxLength={200}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t('tournaments.descPh')}
            />
          </label>
          <div className="tournament-field">
            <span>{t('tournaments.format')}</span>
            <div className="format-switch" role="tablist" aria-label={t('tournaments.format')}>
              <button
                role="tab"
                aria-selected={format === 'arena'}
                className={format === 'arena' ? 'chosen' : ''}
                onClick={() => setFormat('arena')}
              >
                <Swords size={14} /> {t('tournaments.arena')}
              </button>
              <button
                role="tab"
                aria-selected={format === 'swiss'}
                className={format === 'swiss' ? 'chosen' : ''}
                onClick={() => setFormat('swiss')}
              >
                <CalendarDays size={14} /> {t('tournaments.swiss')}
              </button>
              <button
                role="tab"
                aria-selected={format === 'knockout'}
                className={format === 'knockout' ? 'chosen' : ''}
                onClick={() => setFormat('knockout')}
              >
                <Crown size={14} /> {t('tournaments.knockout')}
              </button>
            </div>
          </div>
          <label className="tournament-field">
            {t('tournaments.timeControlWord')}
            <select
              value={control}
              onChange={(event) => setControl(event.target.value)}
            >
              {CONTROLS.map((entry) => (
                <option key={`${entry.minutes}-${entry.increment}`} value={`${entry.minutes}-${entry.increment}`}>
                  {entry.minutes} + {entry.increment} ·{' '}
                  {t('pool.' + categoryFor(entry.minutes, entry.increment))}
                </option>
              ))}
            </select>
          </label>
          {format === 'arena' ? (
            <label className="tournament-field">
              {t('tournaments.durationWord')}
              <select
                value={duration}
                onChange={(event) => setDuration(Number(event.target.value))}
              >
                {[10, 30, 60].map((value) => (
                  <option key={value} value={value}>
                    {t('tournaments.minutesWord', { n: value })}
                  </option>
                ))}
              </select>
            </label>
          ) : format === 'swiss' ? (
            <label className="tournament-field">
              {t('tournaments.roundsField')}
              <select
                value={rounds}
                onChange={(event) => setRounds(Number(event.target.value))}
              >
                {[3, 5, 7].map((value) => (
                  <option key={value} value={value}>
                    {t('tournaments.roundsWord', { n: value })}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="tournament-field">
              <span>{t('tournaments.bracket')}</span>
              <small className="tournament-hint">
                {t('tournaments.bracketNote')}
              </small>
            </div>
          )}
          <label className="rated-toggle tournament-rated">
            <input
              type="checkbox"
              checked={rated}
              disabled={!signedIn}
              onChange={(event) => setRated(event.target.checked)}
            />
            <span>
              {t('tournaments.rated')}
              <small>
                {signedIn ? t('tournaments.ratedNote') : t('tournaments.hostRated')}
              </small>
            </span>
          </label>
          <button
            className="primary"
            disabled={busy || name.trim().length < 3}
            onClick={() => void create()}
          >
            {busy ? <LoaderCircle className="spin" size={16} /> : <Trophy size={16} />}
            {t('tournaments.createFmt', { fmt: formatName(format) })}
          </button>
        </div>
      )}
      {error && <p className="analysis-error">{error}</p>}
      {loading ? (
        <p className="analysis-note">{t('tournaments.loading')}</p>
      ) : list.length ? (
        <div className="tournament-grid">
          {list.map((tournament) => (
            <button
              key={tournament.id}
              className="tournament-card"
              onClick={() => setSelected(tournament.id)}
            >
              <div className="tournament-card-top">
                <span className={`tournament-status ${tournament.status}`}>
                  {statusLabel(tournament.status)}
                </span>
                <span className="tournament-format">
                  {formatName(tournament.format)}
                </span>
              </div>
              <h3>{tournament.name}</h3>
              <p>
                {formatLabel(tournament)} ·{' '}
                {t('pool.' + categoryFor(tournament.minutes, tournament.increment))}
                {tournament.rated ? ` · ${t('tournaments.rated')}` : ` · ${t('tournaments.casual')}`}
              </p>
              <div className="tournament-card-meta">
                <span>
                  <Users size={13} /> {tournament.entrantCount}
                </span>
                <span>{remainingLabel(tournament) ?? statusLabel(tournament.status)}</span>
                {tournament.winner && (
                  <span className="tournament-card-winner">
                    <Crown size={13} /> {tournament.winner.name}
                  </span>
                )}
              </div>
              {tournament.joined && (
                <span className="tournament-joined">
                  <Check size={13} /> {t('tournaments.joinedWord')}
                </span>
              )}
              <ArrowRight size={16} className="tournament-card-arrow" />
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-history tournament-empty">
          <Trophy size={30} strokeWidth={1.3} />
          <p>{t('tournaments.empty')}</p>
        </div>
      )}
    </div>
  )
}
