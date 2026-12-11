import { useCallback, useEffect, useState } from 'react'
import { useLang } from './i18n'
import {
  ArrowLeft,
  Check,
  DoorOpen,
  LoaderCircle,
  Megaphone,
  Plus,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Swords,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  Vote,
  X,
} from 'lucide-react'
import { CONTROLS } from '../shared/game'
import { LeagueView } from './LeagueView'
import { VoteChessView } from './VoteChessView'
import './clubs.css'

type ClubListItem = {
  slug: string
  name: string
  description: string
  joinPolicy: 'open' | 'approval'
  members: number
  viewer: { role: string | null; status: string | null }
}
type ClubMember = {
  username: string
  displayName: string
  country: string
  avatar: string
  role: string
  joinedAt: number
}
type ClubPost = {
  id: string
  username: string
  displayName: string
  body: string
  at: number
}
type ClubMatch = {
  id: string
  host: { slug: string; name: string }
  opponent: { slug: string; name: string }
  home: boolean
  minutes: number
  increment: number
  createdAt: number
  status: 'scheduled' | 'finished'
  homeScore: number | null
  awayScore: number | null
  finishedAt: number | null
  league: { slug: string; name: string } | null
}
type ClubLeague = {
  slug: string
  name: string
  season: string
  status: string
  host: { slug: string; name: string }
  clubs: number
  canAdmin: boolean
  createdAt: number
}
type ClubVoteSummary = {
  id: string
  host: { slug: string; name: string } | null
  opponent: { slug: string; name: string } | null
  turn: string
  side: 'home' | 'away'
  moveNumber: number
  status: 'voting' | 'finished'
  moves: string[]
  deadline: number
  windowMinutes: number
  result: string | null
  winner: string | null
  viewer: { mySide: 'home' | 'away' | null; canVote: boolean; canAdmin: boolean }
}
type ClubDetail = ClubListItem & {
  owner: { username: string; displayName: string; avatar: string } | null
  memberList: ClubMember[]
  requests: ClubMember[]
  posts: ClubPost[]
  matches: ClubMatch[]
  leagues: ClubLeague[]
  votes: ClubVoteSummary[]
  viewer: { role: string | null; status: string | null; canModerate: boolean }
  createdAt: number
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

function initials(name: string) {
  return name.trim().slice(0, 1).toUpperCase() || '?'
}
function voteClock(deadline: number) {
  const total = Math.max(0, Math.floor((deadline - Date.now()) / 1000))
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`
}

/** Clubs: browse, create, join/request, roles, a feed and club matches. */
export function ClubsPanel({
  onOpenProfile,
}: {
  onOpenProfile: (username: string) => void
}) {
  const { t, language } = useLang(); void language
  const roleLabel = (role: string) => role === 'owner' ? t('clubs.roleOwner') : role === 'admin' ? t('clubs.roleAdmin') : t('clubs.roleMember')
  const ago = (at: number) => { const minutes = Math.max(0, Math.round((Date.now() - at) / 60000)); if (minutes < 1) return t('forums.mAgo2'); if (minutes < 60) return t('forums.mAgo', { n: minutes }); const hours = Math.round(minutes / 60); if (hours < 24) return t('forums.hAgo', { n: hours }); return t('forums.dAgo', { n: Math.round(hours / 24) }) }

  const [clubs, setClubs] = useState<ClubListItem[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [selected, setSelected] = useState('')
  const [detail, setDetail] = useState<ClubDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [form, setForm] = useState({
    name: '',
    description: '',
    joinPolicy: 'open' as 'open' | 'approval',
  })
  const [postBody, setPostBody] = useState('')
  const [matchForm, setMatchForm] = useState({
    opponentSlug: '',
    control: '5-0',
  })
  const [leagueTarget, setLeagueTarget] = useState<{
    host: string
    slug: string
  } | null>(null)
  const [voteTarget, setVoteTarget] = useState('')
  const [leagueForm, setLeagueForm] = useState({
    name: '',
    season: 'Season 1',
  })
  const [voteForm, setVoteForm] = useState({
    opponentSlug: '',
    windowMinutes: '10',
    hostColor: 'w' as 'w' | 'b',
  })

  const loadClubs = useCallback(async (search = '', quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const body = await api<{ clubs: ClubListItem[] }>(
        `/clubs${search ? `?q=${encodeURIComponent(search)}` : ''}`,
        undefined,
      )
      setClubs(body.clubs)
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message)
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  const loadDetail = useCallback(async (slug: string, quiet = false) => {
    if (!quiet) setDetailLoading(true)
    try {
      setDetail(await api<ClubDetail>(`/clubs/${encodeURIComponent(slug)}`, undefined))
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message)
    } finally {
      if (!quiet) setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadClubs()
  }, [loadClubs])

  useEffect(() => {
    if (!selected) return
    void loadDetail(selected)
    // Keep the opponent picker current when another club is created meanwhile.
    void loadClubs('', true)
    const timer = setInterval(() => {
      if (!document.hidden) {
        void loadDetail(selected, true)
        void loadClubs('', true)
      }
    }, 10000)
    return () => clearInterval(timer)
  }, [selected, loadDetail, loadClubs])

  useEffect(() => {
    const search = query.trim()
    const timer = setTimeout(() => {
      void loadClubs(search)
    }, 220)
    return () => clearTimeout(timer)
  }, [query, loadClubs])

  const act = async (
    key: string,
    work: () => Promise<void>,
    message?: string,
  ) => {
    setBusy(key)
    setError('')
    setNotice('')
    try {
      await work()
      if (message) setNotice(message)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const create = () =>
    act(
      'create',
      async () => {
        const body = await api<ClubDetail>('/clubs', form)
        setForm({ name: '', description: '', joinPolicy: 'open' })
        setSelected(body.slug)
        setDetail(body)
        await loadClubs(query.trim(), true)
        setNotice(t('clubs.createdName', { name: body.name }))
      },
      '',
    )

  const join = () =>
    act(
      'join',
      async () => {
        const result = await api<{ status: string; club: ClubDetail }>(
          `/clubs/${encodeURIComponent(selected)}/join`,
          {},
        )
        setDetail(result.club)
        await loadClubs(query.trim(), true)
        setNotice(
          result.status === 'pending'
            ? t('clubs.joinSent')
            : t('clubs.joined'),
        )
      },
      '',
    )

  const cancelRequest = () =>
    act('cancel', async () => {
      await api(`/clubs/${encodeURIComponent(selected)}/request/cancel`, {})
      await loadDetail(selected)
      await loadClubs(query.trim(), true)
      setNotice(t('clubs.joinCancelled'))
    })

  const leave = () =>
    act('leave', async () => {
      await api(`/clubs/${encodeURIComponent(selected)}/leave`, {})
      await loadDetail(selected)
      await loadClubs(query.trim(), true)
      setNotice(t('clubs.left'))
    })

  const post = () =>
    act(
      'post',
      async () => {
        const result = await api<{ post: ClubPost }>(
          `/clubs/${encodeURIComponent(selected)}/posts`,
          { body: postBody },
        )
        setPostBody('')
        setDetail((current) =>
          current
            ? { ...current, posts: [result.post, ...current.posts] }
            : current,
        )
      },
      '',
    )

  const scheduleMatch = () => {
    const [minutes, increment] = matchForm.control.split('-').map(Number)
    return act(
      'match',
      async () => {
        await api(`/clubs/${encodeURIComponent(selected)}/matches`, {
          opponentSlug: matchForm.opponentSlug,
          minutes,
          increment,
        })
        setMatchForm((current) => ({ ...current, opponentSlug: '' }))
        await loadDetail(selected)
        setNotice(t('clubs.matchCreated'))
      },
      '',
    )
  }

  const createLeague = () =>
    act('league', async () => {
      const created = await api<{ slug: string }>(
        `/clubs/${encodeURIComponent(selected)}/leagues`,
        leagueForm,
      )
      setLeagueForm({ name: '', season: 'Season 1' })
      setLeagueTarget({ host: selected, slug: created.slug })
    })

  const startVote = () =>
    act('vote', async () => {
      const created = await api<{ id: string }>(
        `/clubs/${encodeURIComponent(selected)}/vote`,
        {
          opponentSlug: voteForm.opponentSlug,
          windowMinutes: Number(voteForm.windowMinutes),
          hostColor: voteForm.hostColor,
        },
      )
      setVoteTarget(created.id)
      await loadDetail(selected, true)
      setNotice(t('clubs.voteStarted'))
    })

  const recordResult = (matchId: string, result: 'home' | 'away' | 'draw') =>
    act(`result:${matchId}`, async () => {
      await api(
        `/clubs/${encodeURIComponent(selected)}/matches/${matchId}/result`,
        { result },
      )
      await loadDetail(selected, true)
      setNotice(t('clubs.resultRecorded'))
    })

  const moderate = (
    username: string,
    action: 'approve' | 'reject' | 'remove',
  ) =>
    act(`${action}:${username}`, async () => {
      const base = `/clubs/${encodeURIComponent(selected)}`
      await api(
        action === 'remove'
          ? `${base}/members/${encodeURIComponent(username)}/remove`
          : `${base}/requests/${encodeURIComponent(username)}/${action}`,
        {},
      )
      await loadDetail(selected)
      await loadClubs(query.trim(), true)
      setNotice(
        action === 'approve'
          ? t('clubs.joinedName', { name: username })
          : action === 'reject'
            ? t('clubs.declinedName', { name: username })
            : t('clubs.removedName', { name: username }),
      )
    })

  const setRole = (username: string, role: 'admin' | 'member') =>
    act(`role:${username}`, async () => {
      await api(
        `/clubs/${encodeURIComponent(selected)}/members/${encodeURIComponent(username)}/role`,
        { role },
      )
      await loadDetail(selected)
      setNotice(
        role === 'admin'
          ? t('clubs.nowAdmin', { name: username })
          : t('clubs.nowMember', { name: username }),
      )
    })

  const transfer = (username: string) =>
    act(`transfer:${username}`, async () => {
      await api(`/clubs/${encodeURIComponent(selected)}/transfer`, { username })
      await loadDetail(selected)
      setNotice(t('clubs.nowOwns2', { name: username }))
    })

  const open = (slug: string) => {
    setSelected(slug)
    setDetail(null)
    setNotice('')
    setError('')
  }

  if (leagueTarget)
    return (
      <LeagueView
        hostSlug={leagueTarget.host}
        leagueSlug={leagueTarget.slug}
        onBack={() => {
          const host = leagueTarget.host
          setLeagueTarget(null)
          if (host === selected) void loadDetail(host, true)
          else open(host)
        }}
        onOpenClub={(slug) => {
          setLeagueTarget(null)
          open(slug)
        }}
      />
    )

  if (voteTarget)
    return (
      <VoteChessView
        clubSlug={selected}
        gameId={voteTarget}
        onBack={() => {
          setVoteTarget('')
          void loadDetail(selected, true)
        }}
      />
    )

  if (selected)
    return (
      <div className="clubs-page">
        <button
          className="club-back"
          onClick={() => {
            setSelected('')
            setDetail(null)
            void loadClubs(query.trim(), true)
          }}
        >
          <ArrowLeft size={14} /> {t('clubs.allClubs')}
        </button>
        {error && (
          <p className="analysis-error">
            {error}{' '}
            <button
              className="text-button"
              onClick={() => void loadDetail(selected)}
            >
              {t('clubs.tryAgain')}
            </button>
          </p>
        )}
        {notice && <p className="club-notice">{notice}</p>}
        {detailLoading && !detail ? (
          <p className="club-empty">
            <LoaderCircle className="spin" size={18} /> {t('clubs.loadingClub')}
          </p>
        ) : detail ? (
          <>
            <section className="club-hero">
              <div className="club-hero-main">
                <span className="eyebrow">{t('clubs.clubWord')} · @{detail.slug}</span>
                <h2>{detail.name}</h2>
                <p>{detail.description || t('clubs.noDesc2')}</p>
                <div className="club-meta">
                  <span>
                    <Users size={13} /> {detail.members}{' '}
                    {detail.members === 1 ? t('clubs.memberS') : t('clubs.memberPl')}
                  </span>
                  <span>
                    {detail.joinPolicy === 'approval'
                      ? t('clubs.requestJoin')
                      : t('clubs.openJoin')}
                  </span>
                  {detail.owner && (
                    <button
                      className="club-owner-link"
                      onClick={() => onOpenProfile(detail.owner!.username)}
                    >
                      {t('clubs.ownerLine', { name: detail.owner.displayName })}
                    </button>
                  )}
                </div>
              </div>
              <div className="club-hero-actions">
                {detail.viewer.status === 'active' ? (
                  detail.viewer.role === 'owner' ? (
                    <span className="club-role owner">{t('clubs.roleOwner')}</span>
                  ) : (
                    <button
                      className="secondary-button club-small"
                      disabled={!!busy}
                      onClick={() => void leave()}
                    >
                      <DoorOpen size={14} /> {t('clubs.leaveClub')}
                    </button>
                  )
                ) : detail.viewer.status === 'pending' ? (
                  <button
                    className="secondary-button club-small"
                    disabled={!!busy}
                    onClick={() => void cancelRequest()}
                  >
                    <X size={14} /> {t('clubs.cancelRequest2')}
                  </button>
                ) : (
                  <button
                    className="primary-button club-small"
                    disabled={!!busy}
                    onClick={() => void join()}
                  >
                    {busy === 'join' ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <UserPlus size={14} />
                    )}
                    {detail.joinPolicy === 'approval'
                      ? t('clubs.requestJoin')
                      : t('clubs.joinClub')}
                  </button>
                )}
              </div>
            </section>

            <div className="club-columns">
              <section className="club-card">
                <div className="club-card-heading">
                  <div>
                    <h3>{t('clubs.activity')}</h3>
                    <p>{t('clubs.activitySub')}</p>
                  </div>
                  <Megaphone size={16} />
                </div>
                {detail.viewer.status === 'active' ? (
                  <form
                    className="club-post-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void post()
                    }}
                  >
                    <textarea
                      value={postBody}
                      maxLength={500}
                      rows={3}
                      placeholder={t('clubs.postPh', { name: detail.name })}
                      aria-label={t('clubs.writePost')}
                      onChange={(event) => setPostBody(event.target.value)}
                    />
                    <button
                      className="primary-button club-small"
                      disabled={busy === 'post' || !postBody.trim()}
                    >
                      {busy === 'post' ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <Send size={14} />
                      )}
                      {t('clubs.postBtn')}
                    </button>
                  </form>
                ) : (
                  <p className="club-hint">{t('clubs.joinPostNote')}</p>
                )}
                {detail.posts.length ? (
                  <ul className="club-feed">
                    {detail.posts.map((item) => (
                      <li key={item.id}>
                        <button
                          className="club-feed-author"
                          onClick={() => onOpenProfile(item.username)}
                        >
                          @{item.username}
                        </button>
                        <p>{item.body}</p>
                        <small>{ago(item.at)}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="club-hint">{t('clubs.noPosts')}</p>
                )}
              </section>

              <section className="club-card">
                <div className="club-card-heading">
                  <div>
                    <h3>{t('clubs.members')}</h3>
                    <p>{t('clubs.membersLine', { n: detail.members })}</p>
                  </div>
                  <Shield size={16} />
                </div>
                <ul className="club-members">
                  {detail.memberList.map((member) => (
                    <li key={member.username}>
                      <span
                        className={`friend-avatar avatar-${member.avatar}`}
                        aria-hidden="true"
                      >
                        {initials(member.displayName)}
                      </span>
                      <div className="club-member-info">
                        <button
                          className="club-member-name"
                          onClick={() => onOpenProfile(member.username)}
                        >
                          {member.displayName}
                        </button>
                        <span>
                          @{member.username}
                          {member.country ? ` · ${member.country}` : ''}
                        </span>
                      </div>
                      <span className={`club-role ${member.role}`}>
                        {roleLabel(member.role)}
                      </span>
                      {detail.viewer.role === 'owner' &&
                        member.role !== 'owner' && (
                          <div className="club-member-tools">
                            <button
                              className="text-button"
                              disabled={!!busy}
                              onClick={() =>
                                void setRole(
                                  member.username,
                                  member.role === 'admin' ? 'member' : 'admin',
                                )
                              }
                            >
                              {member.role === 'admin' ? t('clubs.demote') : t('clubs.makeAdmin')}
                            </button>
                            <button
                              className="text-button"
                              disabled={!!busy}
                              onClick={() => void transfer(member.username)}
                            >
                              {t('clubs.transferWord')}
                            </button>
                          </div>
                        )}
                      {detail.viewer.canModerate &&
                        member.role !== 'owner' &&
                        detail.viewer.role === 'admin' &&
                        member.role === 'member' && (
                          <button
                            className="text-button"
                            disabled={!!busy}
                            onClick={() => void moderate(member.username, 'remove')}
                          >
                            {t('clubs.removeWord')}
                          </button>
                        )}
                      {detail.viewer.role === 'owner' &&
                        member.role !== 'owner' && (
                          <button
                            className="text-button danger"
                            disabled={!!busy}
                            onClick={() => void moderate(member.username, 'remove')}
                          >
                            <UserMinus size={13} /> {t('clubs.removeWord')}
                          </button>
                        )}
                    </li>
                  ))}
                </ul>
                {detail.requests.length > 0 && (
                  <div className="club-requests">
                    <h4>{t('clubs.joinRequests')}</h4>
                    <ul>
                      {detail.requests.map((request) => (
                        <li key={request.username}>
                          <div>
                            <strong>{request.displayName}</strong>
                            <span>@{request.username}</span>
                          </div>
                          <div className="club-request-actions">
                            <button
                              className="primary-button club-small"
                              disabled={!!busy}
                              onClick={() =>
                                void moderate(request.username, 'approve')
                              }
                            >
                              <Check size={13} /> {t('clubs.approveWord')}
                            </button>
                            <button
                              className="secondary-button club-small"
                              disabled={!!busy}
                              onClick={() =>
                                void moderate(request.username, 'reject')
                              }
                            >
                              <X size={13} /> {t('clubs.declineWord')}
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="club-card">
                <div className="club-card-heading">
                  <div>
                    <h3>{t('clubs.matches')}</h3>
                    <p>{t('clubs.matchesSub')}</p>
                  </div>
                  <Swords size={16} />
                </div>
                {detail.matches.length ? (
                  <ul className="club-matches">
                    {detail.matches.map((match) => (
                      <li key={match.id}>
                        <span className="club-match-side">
                          {match.host.name}
                        </span>
                        {match.status === 'finished' ? (
                          <span className="league-score">
                            {match.homeScore} - {match.awayScore}
                          </span>
                        ) : (
                          <span className="club-match-vs">{t('common.vs')}</span>
                        )}
                        <span className="club-match-side">
                          {match.opponent.name}
                        </span>
                        <span className="club-match-time">
                          {match.league ? `${match.league.name} · ` : ''}
                          {match.minutes} + {match.increment} ·{' '}
                          {ago(match.createdAt)}
                        </span>
                        {detail.viewer.canModerate &&
                          match.status !== 'finished' && (
                            <div className="club-result-actions">
                              <button
                                className="secondary-button club-small"
                                disabled={!!busy}
                                onClick={() => void recordResult(match.id, 'home')}
                              >
                                {t('clubs.homeWin')}
                              </button>
                              <button
                                className="secondary-button club-small"
                                disabled={!!busy}
                                onClick={() => void recordResult(match.id, 'draw')}
                              >
                                {t('clubs.drawWord')}
                              </button>
                              <button
                                className="secondary-button club-small"
                                disabled={!!busy}
                                onClick={() => void recordResult(match.id, 'away')}
                              >
                                {t('clubs.awayWin')}
                              </button>
                            </div>
                          )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="club-hint">{t('clubs.noMatches')}</p>
                )}
                {detail.viewer.canModerate && (
                  <form
                    className="club-match-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void scheduleMatch()
                    }}
                  >
                    <label>
                      {t('clubs.opponentClubWord')}
                      <select
                        value={matchForm.opponentSlug}
                        onChange={(event) =>
                          setMatchForm((current) => ({
                            ...current,
                            opponentSlug: event.target.value,
                          }))
                        }
                      >
                        <option value="">{t('clubs.chooseClub')}</option>
                        {clubs
                          .filter((club) => club.slug !== detail.slug)
                          .map((club) => (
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
                      disabled={!!busy || !matchForm.opponentSlug}
                    >
                      {busy === 'match' ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <Plus size={14} />
                      )}
                      {t('clubs.createMatch')}
                    </button>
                  </form>
                )}
              </section>

              <section className="club-card">
                <div className="club-card-heading">
                  <div>
                    <h3>{t('clubs.leagues')}</h3>
                    <p>{t('clubs.leaguesSub')}</p>
                  </div>
                  <Trophy size={16} />
                </div>
                {detail.leagues.length ? (
                  <ul className="club-subrows">
                    {detail.leagues.map((league) => (
                      <li key={`${league.host.slug}:${league.slug}`}>
                        <div className="club-subrow-main">
                          <strong>{league.name}</strong>
                          <span>
                            {league.season} · {t('clubs.hostWord')} {league.host.name} ·{' '}{t('league.clubCount', { n: league.clubs })}
                          </span>
                        </div>
                        <button
                          className="secondary-button club-small"
                          onClick={() =>
                            setLeagueTarget({
                              host: league.host.slug,
                              slug: league.slug,
                            })
                          }
                        >
                          {t('clubs.openLeagueWord')}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="club-hint">{t('clubs.noLeaguesYet')}</p>
                )}
                {detail.viewer.canModerate && (
                  <form
                    className="club-match-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void createLeague()
                    }}
                  >
                    <label>
                      {t('clubs.leagueNameWord')}
                      <input
                        value={leagueForm.name}
                        maxLength={48}
                        placeholder={t('clubs.leaguePh')}
                        onChange={(event) =>
                          setLeagueForm((current) => ({
                            ...current,
                            name: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <label>
                      {t('clubs.seasonWord')}
                      <input
                        value={leagueForm.season}
                        maxLength={32}
                        placeholder={t('clubs.seasonPh')}
                        onChange={(event) =>
                          setLeagueForm((current) => ({
                            ...current,
                            season: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <button
                      className="primary-button club-small"
                      disabled={
                        busy === 'league' || leagueForm.name.trim().length < 3
                      }
                    >
                      {busy === 'league' ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <Plus size={14} />
                      )}
                      {t('clubs.createLeague')}
                    </button>
                  </form>
                )}
              </section>

              <section className="club-card">
                <div className="club-card-heading">
                  <div>
                    <h3>{t('clubs.vote')}</h3>
                    <p>{t('clubs.voteSub')}</p>
                  </div>
                  <Vote size={16} />
                </div>
                {detail.votes.length ? (
                  <ul className="club-subrows">
                    {detail.votes.map((game) => (
                      <li key={game.id}>
                        <div className="club-subrow-main">
                          <strong>
                            {game.host?.name} {t('common.vs')} {game.opponent?.name}
                          </strong>
                          <span>
                            {game.status === 'finished'
                              ? `${t('clubs.finishedWord')} · ${game.result ?? ''}`
                              : t('clubs.toMoveLeft', { name: game.side === 'home' ? (game.host?.name ?? '') : (game.opponent?.name ?? ''), clock: voteClock(game.deadline) })}
                          </span>
                        </div>
                        <button
                          className="secondary-button club-small"
                          onClick={() => setVoteTarget(game.id)}
                        >
                          {t('clubs.openBoardWord')}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="club-hint">{t('clubs.noVotesYet')}</p>
                )}
                {detail.viewer.canModerate && (
                  <form
                    className="club-match-form club-vote-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void startVote()
                    }}
                  >
                    <label>
                      {t('clubs.opponentClubWord')}
                      <select
                        value={voteForm.opponentSlug}
                        onChange={(event) =>
                          setVoteForm((current) => ({
                            ...current,
                            opponentSlug: event.target.value,
                          }))
                        }
                      >
                        <option value="">{t('clubs.chooseClub')}</option>
                        {clubs
                          .filter((club) => club.slug !== detail.slug)
                          .map((club) => (
                            <option key={club.slug} value={club.slug}>
                              {club.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      {t('clubs.voteWindowWord')}
                      <select
                        value={voteForm.windowMinutes}
                        onChange={(event) =>
                          setVoteForm((current) => ({
                            ...current,
                            windowMinutes: event.target.value,
                          }))
                        }
                      >
                        {['1', '5', '10', '30', '60'].map((minutes) => (
                          <option key={minutes} value={minutes}>
                            {t('clubs.minPerMove', { n: minutes })}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('clubs.ourColorWord')}
                      <select
                        value={voteForm.hostColor}
                        onChange={(event) =>
                          setVoteForm((current) => ({
                            ...current,
                            hostColor: event.target.value as 'w' | 'b',
                          }))
                        }
                      >
                        <option value="w">{t('common.white')}</option>
                        <option value="b">{t('common.black')}</option>
                      </select>
                    </label>
                    <button
                      className="primary-button club-small"
                      disabled={!!busy || !voteForm.opponentSlug}
                    >
                      {busy === 'vote' ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <Vote size={14} />
                      )}
                      {t('clubs.startVoteChess')}
                    </button>
                  </form>
                )}
              </section>
            </div>
          </>
        ) : (
          <div className="club-empty">
            <p>{t('clubs.notFound')}</p>
            <button
              className="secondary-button club-small"
              onClick={() => void loadDetail(selected)}
            >
              {t('clubs.tryAgain')}
            </button>
          </div>
        )}
      </div>
    )

  return (
    <div className="clubs-page">
      <section className="clubs-intro">
        <div>
          <span className="eyebrow">{t('clubs.eyebrow')}</span>
          <h2>{t('clubs.title')}</h2>
          <p>{t('clubs.intro')}</p>
        </div>
        <div className="clubs-mark" aria-hidden="true">
          <ShieldCheck size={34} strokeWidth={1.25} />
        </div>
      </section>

      <section className="club-card">
        <div className="club-card-heading">
          <div>
            <h3>{t('clubs.create')}</h3>
            <p>{t('clubs.createSub')}</p>
          </div>
          <Plus size={16} />
        </div>
        <form
          className="club-create-form"
          onSubmit={(event) => {
            event.preventDefault()
            void create()
          }}
        >
          <label className="club-field">
            {t('clubs.clubNameWord')}
            <input
              value={form.name}
              maxLength={40}
              placeholder={t('clubs.namePh')}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
            />
          </label>
          <label className="club-field club-field-wide">
            {t('clubs.descriptionWord')}
            <input
              value={form.description}
              maxLength={280}
              placeholder={t('clubs.forPh')}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
            />
          </label>
          <label className="club-field">
            {t('clubs.joinPolicyWord')}
            <select
              value={form.joinPolicy}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  joinPolicy: event.target.value as 'open' | 'approval',
                }))
              }
            >
              <option value="open">{t('clubs.openJoin')}</option>
              <option value="approval">{t('clubs.requestApproval')}</option>
            </select>
          </label>
          <button className="primary-button club-small" disabled={busy === 'create'}>
            {busy === 'create' ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <Plus size={14} />
            )}
            {t('clubs.createClubBtn')}
          </button>
        </form>
        {error && (
          <p className="analysis-error">
            {error}{' '}
            <button
              className="text-button"
              onClick={() => void loadClubs(query.trim())}
            >
              {t('clubs.tryAgain')}
            </button>
          </p>
        )}
        {notice && <p className="club-notice">{notice}</p>}
      </section>

      <section className="club-card">
        <div className="club-card-heading">
          <div>
            <h3>{t('clubs.browse')}</h3>
            <p>{t('clubs.browseSub')}</p>
          </div>
          <div className="club-search">
            <Search size={14} />
            <input
              value={query}
              placeholder={t('clubs.searchPh')}
              aria-label={t('clubs.searchPh')}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        {loading ? (
          <p className="club-empty">
            <LoaderCircle className="spin" size={18} /> {t('clubs.loadingClubs')}
          </p>
        ) : clubs.length ? (
          <ul className="club-grid">
            {clubs.map((club) => (
              <li key={club.slug} className="club-card-tile">
                <div>
                  <h4>{club.name}</h4>
                  <p>{club.description || t('clubs.noDesc')}</p>
                  <div className="club-meta">
                    <span>
                      <Users size={12} /> {club.members}
                    </span>
                    <span>
                      {club.joinPolicy === 'approval' ? t('clubs.approval') : t('clubs.openTag')}
                    </span>
                    {club.viewer.status && (
                      <span className="club-role">
                        {club.viewer.status === 'pending'
                          ? t('clubs.requested')
                          : roleLabel(club.viewer.role ?? 'member')}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  className="secondary-button club-small"
                  onClick={() => open(club.slug)}
                >
                  {t('clubs.viewClubWord')}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="club-empty">{t('clubs.noClubsFound')}</p>
        )}
      </section>
    </div>
  )
}
