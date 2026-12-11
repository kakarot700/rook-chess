import { useCallback, useEffect, useState } from 'react'
import { useLang } from './i18n'
import {
  ArrowLeft,
  LoaderCircle,
  Plus,
  Swords,
  Trophy,
} from 'lucide-react'
import { CONTROLS } from '../shared/game'
import './clubs.css'

type StandingRow = {
  rank: number
  slug: string
  name: string
  played: number
  won: number
  drawn: number
  lost: number
  points: number
}
type LeagueMatch = {
  id: string
  host: { slug: string; name: string }
  opponent: { slug: string; name: string }
  status: 'scheduled' | 'finished'
  homeScore: number | null
  awayScore: number | null
  finishedAt: number | null
  minutes: number
  increment: number
  createdAt: number
}
type LeagueDetail = {
  slug: string
  name: string
  season: string
  description: string
  status: string
  host: { slug: string; name: string } | null
  canAdmin: boolean
  createdAt: number
  standings: StandingRow[]
  clubs: { slug: string; name: string }[]
  matches: LeagueMatch[]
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


/** One club league: standings, matches and the host admin controls. */
export function LeagueView({
  hostSlug,
  leagueSlug,
  onBack,
  onOpenClub,
}: {
  hostSlug: string
  leagueSlug: string
  onBack: () => void
  onOpenClub: (slug: string) => void
}) {
  const { t, language } = useLang(); void language


  const [league, setLeague] = useState<LeagueDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [clubs, setClubs] = useState<{ slug: string; name: string }[]>([])
  const [addClub, setAddClub] = useState('')
  const [matchForm, setMatchForm] = useState({
    homeSlug: '',
    awaySlug: '',
    control: '10-0',
  })

  const base = `/clubs/${encodeURIComponent(hostSlug)}/leagues/${encodeURIComponent(leagueSlug)}`

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true)
      try {
        const detail = await api<LeagueDetail>(base, undefined)
        setLeague(detail)
        setMatchForm((current) => ({
          ...current,
          homeSlug: current.homeSlug || detail.clubs[0]?.slug || '',
          awaySlug:
            current.awaySlug ||
            detail.clubs.find((club) => club.slug !== detail.clubs[0]?.slug)
              ?.slug ||
            '',
        }))
        setError('')
      } catch (err) {
        if (!quiet) setError((err as Error).message)
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [base],
  )

  useEffect(() => {
    void load()
    void api<{ clubs: { slug: string; name: string }[] }>('/clubs', undefined)
      .then((body) => setClubs(body.clubs))
      .catch(() => {})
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

  const add = () =>
    act('add', async () => {
      const updated = await api<LeagueDetail>(`${base}/clubs`, {
        clubSlug: addClub,
      })
      setLeague(updated)
      setAddClub('')
      setNotice(t('league.joined'))
    })

  const schedule = () => {
    const [minutes, increment] = matchForm.control.split('-').map(Number)
    return act('match', async () => {
      const updated = await api<LeagueDetail>(`${base}/matches`, {
        homeSlug: matchForm.homeSlug,
        awaySlug: matchForm.awaySlug,
        minutes,
        increment,
      })
      setLeague(updated)
      setNotice(t('league.matchScheduled'))
    })
  }

  const record = (matchId: string, result: 'home' | 'away' | 'draw') =>
    act(`result:${matchId}`, async () => {
      await api(`/clubs/${encodeURIComponent(hostSlug)}/matches/${matchId}/result`, {
        result,
      })
      await load(true)
      setNotice(t('league.resultRecorded'))
    })

  return (
    <div className="clubs-page">
      <button className="club-back" onClick={onBack}>
        <ArrowLeft size={14} /> {t('vote.backClub')}
      </button>
      {error && <p className="analysis-error">{error}</p>}
      {notice && <p className="club-notice">{notice}</p>}
      {loading && !league ? (
        <p className="club-empty">
          <LoaderCircle className="spin" size={18} /> {t('league.loading')}
        </p>
      ) : league ? (
        <>
          <section className="club-hero">
            <div className="club-hero-main">
              <span className="eyebrow">
                {t('league.leagueWord')} · {league.season} · @{league.host?.slug ?? hostSlug}
              </span>
              <h2>{league.name}</h2>
              <p>{league.description || t('league.intro')}</p>
              <div className="club-meta">
                <span>
                  <Trophy size={13} /> {league.clubs.length}{' '}
                  {league.clubs.length === 1 ? t('clubs.clubWordS') : t('clubs.clubsWord')}
                </span>
                {league.host && (
                  <button
                    className="club-owner-link"
                    onClick={() => onOpenClub(league.host!.slug)}
                  >
                    {t('league.hostLine', { name: league.host.name })}
                  </button>
                )}
                {league.canAdmin && <span className="club-role owner">{t('league.admin')}</span>}
              </div>
            </div>
          </section>

          <section className="club-card">
            <div className="club-card-heading">
              <div>
                <h3>{t('league.standings')}</h3>
                <p>{t('league.standingsSub')}</p>
              </div>
              <Trophy size={16} />
            </div>
            {league.standings.length ? (
              <div className="league-table-wrap">
                <table className="league-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{t('league.club')}</th>
                      <th>{t('league.colP')}</th>
                      <th>{t('league.colW')}</th>
                      <th>{t('league.colD')}</th>
                      <th>{t('league.colL')}</th>
                      <th>{t('league.pts')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {league.standings.map((row) => (
                      <tr key={row.slug}>
                        <td>{row.rank}</td>
                        <th scope="row">
                          <button onClick={() => onOpenClub(row.slug)}>
                            {row.name}
                          </button>
                        </th>
                        <td>{row.played}</td>
                        <td>{row.won}</td>
                        <td>{row.drawn}</td>
                        <td>{row.lost}</td>
                        <td className="league-points">{row.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="club-hint">{t('league.noClubs')}</p>
            )}
          </section>

          <section className="club-card">
            <div className="club-card-heading">
              <div>
                <h3>{t('league.matches')}</h3>
                <p>{t('league.matchesSub')}</p>
              </div>
              <Swords size={16} />
            </div>
            {league.matches.length ? (
              <ul className="club-matches">
                {league.matches.map((match) => (
                  <li key={match.id}>
                    <span className="club-match-side">{match.host.name}</span>
                    <span className="league-score">{match.status !== 'finished' ? t('league.scheduled') : `${match.homeScore ?? 0} - ${match.awayScore ?? 0}`}</span>
                    <span className="club-match-side">{match.opponent.name}</span>
                    <span className="club-match-time">
                      {match.minutes} + {match.increment}
                    </span>
                    {league.canAdmin && match.status !== 'finished' && (
                      <div className="club-result-actions">
                        <button
                          className="secondary-button club-small"
                          disabled={!!busy}
                          onClick={() => void record(match.id, 'home')}
                        >
                          {t('clubs.homeWin')}
                        </button>
                        <button
                          className="secondary-button club-small"
                          disabled={!!busy}
                          onClick={() => void record(match.id, 'draw')}
                        >
                          {t('clubs.drawWord')}
                        </button>
                        <button
                          className="secondary-button club-small"
                          disabled={!!busy}
                          onClick={() => void record(match.id, 'away')}
                        >
                          {t('clubs.awayWin')}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="club-hint">{t('league.noMatches')}</p>
            )}
            {league.canAdmin && (
              <form
                className="club-match-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void schedule()
                }}
              >
                <label>
                  {t('league.homeClubWord')}
                  <select
                    value={matchForm.homeSlug}
                    onChange={(event) =>
                      setMatchForm((current) => ({
                        ...current,
                        homeSlug: event.target.value,
                      }))
                    }
                  >
                    {league.clubs.map((club) => (
                      <option key={club.slug} value={club.slug}>
                        {club.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('league.awayClubWord')}
                  <select
                    value={matchForm.awaySlug}
                    onChange={(event) =>
                      setMatchForm((current) => ({
                        ...current,
                        awaySlug: event.target.value,
                      }))
                    }
                  >
                    {league.clubs.map((club) => (
                      <option key={club.slug} value={club.slug}>
                        {club.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('clubs.timeControlWord')}
                  <select
                    value={matchForm.control}
                    onChange={(event) =>
                      setMatchForm((current) => ({
                        ...current,
                        control: event.target.value,
                      }))
                    }
                  >
                    {CONTROLS.map((entry) => (
                      <option
                        key={`${entry.minutes}-${entry.increment}`}
                        value={`${entry.minutes}-${entry.increment}`}
                      >
                        {entry.minutes} + {entry.increment}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary-button club-small"
                  disabled={
                    !!busy ||
                    matchForm.homeSlug === matchForm.awaySlug ||
                    league.clubs.length < 2
                  }
                >
                  {busy === 'match' ? (
                    <LoaderCircle className="spin" size={14} />
                  ) : (
                    <Plus size={14} />
                  )}
                  {t('league.scheduleMatch')}
                </button>
              </form>
            )}
          </section>

          {league.canAdmin && (
            <section className="club-card">
              <div className="club-card-heading">
                <div>
                  <h3>{t('league.addClub')}</h3>
                  <p>{t('league.addSub')}</p>
                </div>
                <Plus size={16} />
              </div>
              <form
                className="club-match-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void add()
                }}
              >
                <label>
                  {t('league.club')}
                  <select
                    value={addClub}
                    onChange={(event) => setAddClub(event.target.value)}
                  >
                    <option value="">{t('league.chooseClub')}</option>
                    {clubs
                      .filter(
                        (club) =>
                          !league.clubs.some((entry) => entry.slug === club.slug),
                      )
                      .map((club) => (
                        <option key={club.slug} value={club.slug}>
                          {club.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  className="primary-button club-small"
                  disabled={!!busy || !addClub}
                >
                  {busy === 'add' ? (
                    <LoaderCircle className="spin" size={14} />
                  ) : (
                    <Plus size={14} />
                  )}
                  {t('league.addClubBtn')}
                </button>
              </form>
            </section>
          )}
        </>
      ) : (
        <p className="club-empty">{t('league.notFound')}</p>
      )}
    </div>
  )
}
