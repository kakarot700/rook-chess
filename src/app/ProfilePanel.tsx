import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLang } from './i18n'
import { translateKey } from '../shared/i18n'
import {
  ArrowLeft,
  Check,
  Eye,
  Flag,
  History,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Search,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react'
import { POOLS, type Pool, type RatingState } from '../shared/rating'
import {
  AVATARS,
  COUNTRIES,
  type Achievement,
  type Avatar,
  type GameStats,
  type Profile,
} from '../shared/profile'
import type { PuzzleStats } from '../shared/puzzles'
import { VARIANTS, type Variant } from '../shared/game'
import './profile.css'

type Recent = {
  id: string
  at: number
  colour: 'w' | 'b'
  outcome: 'win' | 'draw' | 'loss'
  category: Pool
  variant: Variant
  opening: string | null
  opponent: string
  rated: boolean
  tournament: boolean
  moves: number
}
type FeedItem = {
  id: string
  username: string
  displayName: string
  membership?: { tier: string; badge: string | null } | null
  avatar: string
  outcome: 'win' | 'draw' | 'loss'
  opponent: string
  category: Pool
  variant: Variant
  rated: boolean
  at: number
}
type HistoryPoint = { pool: Pool; rating: number; delta: number; at: number }
type LiveGame = {
  id: string
  colour: 'w' | 'b'
  opponent: string
  minutes: number
  increment: number
  days: number | null
  variant: Variant
  rated: boolean
  moveCount: number
  startedAt: number
}
type ProfileView = {
  claimed: boolean
  profile: Profile | null
  membership?: { tier: string; badge: string | null } | null
  viewer: { name: string; signedIn: boolean }
  ratings: Record<
    Pool,
    RatingState & {
      volatility?: number
      peak?: number
      lowest?: number
      provisional?: boolean
      band?: { low: number; high: number }
    }
  > | null
  linked?: { provider: string; username: string; linkedAt: number } | null
  puzzle: PuzzleStats
  stats: GameStats
  achievements: Achievement[]
  followers: number
  following: number
  followingYou: boolean
  isFollowing: boolean
  isSelf: boolean
  blockedByMe: boolean
  blockedMe: boolean
  followingProfiles: { username: string; displayName: string; avatar: string; country: string }[]
  feed: FeedItem[]
  ratingHistory: HistoryPoint[]
  recent: Recent[]
  liveGame: LiveGame | null
  analyses: {
    gameId: string
    white: string
    black: string
    result: string | null
    accuracy: { w: number; b: number }
    blunders: number
    mistakes: number
    at: number
  }[]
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
  if (!response.ok) throw new Error(body.error || 'The profile request failed.')
  return body as T
}


function Avatar({ avatar, name, size }: { avatar: string; name: string; size?: 'lg' }) {
  return (
    <span className={`profile-avatar avatar-${avatar} ${size ?? ''}`} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function BucketRow({
  label,
  bucket,
}: {
  label: string
  bucket: { played: number; wins: number; draws: number; losses: number }
}) {
  const winRate = bucket.played
    ? Math.round((bucket.wins / bucket.played) * 100)
    : 0
  return (
    <tr>
      <td>{label}</td>
      <td>{bucket.played}</td>
      <td>{bucket.wins}</td>
      <td>{bucket.draws}</td>
      <td>{bucket.losses}</td>
      <td>{bucket.played ? `${winRate}%` : '—'}</td>
    </tr>
  )
}

function Sparkline({ points }: { points: HistoryPoint[] }) {
  const { t, language } = useLang()
  void language

  const pools = POOLS.filter(
    (pool) => points.filter((point) => point.pool === pool).length > 1,
  )
  const [pool, setPool] = useState<Pool>(pools[0] ?? 'blitz')
  const series = points.filter((point) => point.pool === pool)
  if (!pools.length) return null
  const values = series.map((point) => point.rating)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = Math.max(1, max - min)
  const path = series
    .map((point, index) => {
      const x = series.length === 1 ? 50 : (index / (series.length - 1)) * 100
      const y = 34 - ((point.rating - min) / span) * 28
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <div className="profile-spark">
      <div className="profile-spark-head">
        <strong>{t('profile.ratingHistory')}</strong>
        {pools.length > 1 && (
          <div className="profile-spark-tabs" role="tablist" aria-label={t('profile.ratingPool')}>
            {pools.map((entry) => (
              <button
                key={entry}
                role="tab"
                aria-selected={entry === pool}
                className={entry === pool ? 'chosen' : ''}
                onClick={() => setPool(entry)}
              >
                {t('pool.' + entry)}
              </button>
            ))}
          </div>
        )}
      </div>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-label={`${t('profile.ratingFor', { pool: t('pool.' + pool) })}`}>
        <polyline
          points={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <div className="profile-spark-foot">
        <span>{values.at(-1)}</span>
        <span>
          {values.length} rated game{values.length === 1 ? '' : 's'}
        </span>
      </div>
    </div>
  )
}

function Stats({ view }: { view: ProfileView }) {
  const { t, language } = useLang()
  void language
  const outcomeLetter = (o: 'win' | 'draw' | 'loss') => t(o === 'win' ? 'profile.outcomeW' : o === 'draw' ? 'profile.outcomeD' : 'profile.outcomeL')

  const stats = view.stats
  return (
    <>
      <div className="profile-record">
        <div>
          <strong>{stats.played}</strong>
          <span>{t('profile.games')}</span>
        </div>
        <div>
          <strong>{stats.wins}</strong>
          <span>{t('profile.wins')}</span>
        </div>
        <div>
          <strong>{stats.draws}</strong>
          <span>{t('profile.draws')}</span>
        </div>
        <div>
          <strong>{stats.losses}</strong>
          <span>{t('profile.losses')}</span>
        </div>
        <div>
          <strong>{stats.played ? `${stats.winRate}%` : '—'}</strong>
          <span>{t('profile.winRate')}</span>
        </div>
      </div>
      {stats.played > 0 && (
        <div className="profile-form-line" aria-label={t('profile.recentForm')}>
          <span>{t('profile.recentForm')}</span>
          <div>
            {stats.form.map((outcome, index) => (
              <i key={index} className={`form-dot ${outcome}`}>
                {outcomeLetter(outcome)}
              </i>
            ))}
          </div>
          {stats.currentStreak > 1 && (
            <em>{t('profile.winStreak', { n: stats.currentStreak })}</em>
          )}
        </div>
      )}
      <div className="profile-tables">
        <div>
          <h4>{t('profile.byColour')}</h4>
          <table className="profile-table">
            <thead>
              <tr>
                <th>{t('profile.side')}</th>
                <th>G</th>
                <th>W</th>
                <th>D</th>
                <th>L</th>
                <th>{t('profile.winPct')}</th>
              </tr>
            </thead>
            <tbody>
              <BucketRow label="White" bucket={stats.colour.w} />
              <BucketRow label="Black" bucket={stats.colour.b} />
            </tbody>
          </table>
        </div>
        <div>
          <h4>{t('profile.byControl')}</h4>
          <table className="profile-table">
            <thead>
              <tr>
                <th>{t('profile.pool')}</th>
                <th>G</th>
                <th>W</th>
                <th>D</th>
                <th>L</th>
                <th>{t('profile.winPct')}</th>
              </tr>
            </thead>
            <tbody>
              {POOLS.map((pool) => (
                <BucketRow
                  key={pool}
                  label={t('pool.' + pool)}
                  bucket={stats.category[pool]}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="profile-openings">
        <h4>{t('profile.byVariant')}</h4>
        <table className="profile-table">
          <thead>
            <tr>
              <th>{t('profile.variant')}</th>
              <th>G</th>
              <th>W</th>
              <th>D</th>
              <th>L</th>
              <th>{t('profile.winPct')}</th>
            </tr>
          </thead>
          <tbody>
            {VARIANTS.map((variant) => (
              <BucketRow
                key={variant.id}
                label={translateKey(language, `variant.${variant.id}.name`)}
                bucket={stats.variant[variant.id]}
              />
            ))}
          </tbody>
        </table>
      </div>
      {stats.openings.length > 0 && (
        <div className="profile-openings">
          <h4>{t('profile.openings')}</h4>
          <table className="profile-table">
            <thead>
              <tr>
                <th>{t('profile.opening')}</th>
                <th>G</th>
                <th>W</th>
                <th>D</th>
                <th>L</th>
                <th>{t('profile.winPct')}</th>
              </tr>
            </thead>
            <tbody>
              {stats.openings.map((opening) => (
                <tr key={opening.name}>
                  <td>{opening.name}</td>
                  <td>{opening.played}</td>
                  <td>{opening.wins}</td>
                  <td>{opening.draws}</td>
                  <td>{opening.losses}</td>
                  <td>{opening.winRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function Achievements({ achievements }: { achievements: Achievement[] }) {
  const { t, language } = useLang()
  void language

  const earned = achievements.filter((badge) => badge.earned)
  return (
    <div className="profile-badges">
      <div className="profile-badges-head">
        <h4>{t('profile.achievements')}</h4>
        <span>
          {earned.length}/{achievements.length}
        </span>
      </div>
      <div className="profile-badge-grid">
        {achievements.map((badge) => (
          <span
            key={badge.id}
            className={`profile-badge ${badge.earned ? 'earned' : ''}`}
            title={badge.detail}
          >
            {badge.earned && <Check size={12} />}
            {badge.name}
          </span>
        ))}
      </div>
    </div>
  )
}

function RecentGames({ view }: { view: ProfileView }) {
  const { t, language } = useLang()
  void language
  const variantName = (variant: Variant) => translateKey(language, `variant.${variant}.name`)
  const outcomeLetter = (o: 'win' | 'draw' | 'loss') => t(o === 'win' ? 'profile.outcomeW' : o === 'draw' ? 'profile.outcomeD' : 'profile.outcomeL')
  const ago = (at: number) => { const minutes = Math.max(0, Math.round((Date.now() - at) / 60000)); if (minutes < 1) return t('forums.mAgo2'); if (minutes < 60) return t('forums.mAgo', { n: minutes }); const hours = Math.round(minutes / 60); if (hours < 24) return t('forums.hAgo', { n: hours }); return t('forums.dAgo', { n: Math.round(hours / 24) }) }

  return (
    <div className="profile-recent">
      <h4>{t('profile.recentGames')}</h4>
      {view.recent.length ? (
        <ul>
          {view.recent.map((game) => (
            <li key={game.id}>
              <i className={`outcome ${game.outcome}`}>{outcomeLetter(game.outcome)}</i>
              <div>
                <strong>
                  {game.colour === 'w' ? t('common.white') : t('common.black')} {t('common.vs')} {game.opponent}
                </strong>
                <span>
                  {t('pool.' + game.category)} · {variantName(game.variant)}
                  {game.opening ? ` · ${game.opening}` : ''}
                  {game.rated ? t('watch.ratedWord') : ''}
                  {game.tournament ? t('profile.tournamentWord') : ''}
                </span>
              </div>
              <time>{ago(game.at)}</time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="profile-empty">{t('profile.noFinished')}</p>
      )}
    </div>
  )
}

function ProfileBody({
  view,
  onEdit,
  onFollow,
  onMessage,
  onBlock,
  onReport,
  onWatch,
  onArchive,
  following,
  busy,
}: {
  view: ProfileView
  onEdit?: () => void
  onFollow?: () => void
  onMessage?: () => void
  onBlock?: () => void
  onReport?: () => void
  onWatch?: () => void
  onArchive?: () => void
  following?: boolean
  busy?: boolean
}) {
  const { t, language } = useLang()
  void language

  const profile = view.profile!
  const ratings = view.ratings
  return (
    <>
      <section className="profile-card">
        <Avatar avatar={profile.avatar} name={profile.displayName} size="lg" />
        <div className="profile-identity">
          <div className="profile-name-line">
            <h2>
              {profile.displayName}
              {view.membership?.badge && (
                <span
                  className={`premium-badge ${
                    view.membership.badge === 'Diamond' ? 'diamond' : 'gold'
                  }`}
                >
                  {view.membership.badge}
                </span>
              )}
            </h2>
            {profile.country && <span className="profile-country">{profile.country}</span>}
          </div>
          <span className="profile-handle">@{profile.username}</span>
          {profile.bio && <p>{profile.bio}</p>}
          <div className="profile-meta">
            <span>
              <strong>{view.followers}</strong> {view.followers === 1 ? t('profile.followerS') : t('profile.followerPl')}
            </span>
            <span>
              <strong>{view.following}</strong> {t('profile.followingWord2')}
            </span>
            {view.followingYou && <span className="profile-follows-you">{t('profile.followsYou')}</span>}
          </div>
        </div>
        <div className="profile-card-actions">
          {onEdit && (
            <button className="secondary-button" onClick={onEdit}>
              <Pencil size={14} /> {t('profile.editProfile')}
            </button>
          )}
          {onFollow && (
            <button className={following ? 'secondary-button' : 'primary-button'} onClick={onFollow} disabled={busy}>
              {following ? <UserMinus size={15} /> : <UserPlus size={15} />}
              {following ? t('profile.unfollow') : t('profile.follow')}
            </button>
          )}
          {onMessage && (
            <button className="secondary-button" onClick={onMessage} disabled={busy}>
              <MessageCircle size={15} /> {t('profile.messageWord')}
            </button>
          )}
          {onBlock && (
            <button className="secondary-button" onClick={onBlock} disabled={busy}>
              <ShieldOff size={15} />
              {view.blockedByMe ? t('profile.unblock') : t('profile.block')}
            </button>
          )}
          {onReport && (
            <button className="text-button profile-report-button" onClick={onReport} disabled={busy}>
              <Flag size={13} /> {t('profile.reportWord')}
            </button>
          )}
        </div>
      </section>
      {(view.liveGame || onArchive) && (
        <div className="profile-watch">
          {view.liveGame && onWatch && (
            <button className="primary-button" onClick={onWatch}>
              <Eye size={15} /> {t('profile.watchVs', { name: view.liveGame.opponent })}
            </button>
          )}
          {onArchive && (
            <button className="secondary-button" onClick={onArchive}>
              <History size={15} /> {t('profile.archiveG', { n: view.stats.played })}
            </button>
          )}
        </div>
      )}
      <div className="profile-rating-row">
        {ratings &&
          POOLS.filter((pool) => ratings[pool].games > 0).map((pool) => (
            <div key={pool} className="profile-rating">
              <span>{t('pool.' + pool)}</span>
              <strong>{ratings[pool].rating}</strong>
              <em>{t('profile.ratedN', { n: ratings[pool].games })}</em>
              {ratings[pool].provisional && ratings[pool].band ? (
                <em>
                  {t('profile.findingLevel')} ·{' '}
                  {t('profile.band', { low: ratings[pool].band!.low, high: ratings[pool].band!.high })}
                </em>
              ) : null}
              {typeof ratings[pool].peak === 'number' && typeof ratings[pool].lowest === 'number' ? (
                <em>
                  {t('profile.peakLowest', {
                    peak: ratings[pool].peak as number,
                    lowest: ratings[pool].lowest as number,
                  })}
                </em>
              ) : null}
            </div>
          ))}
        <div className="profile-rating">
          <span>{t('profile.puzzlesStat')}</span>
          <strong>{view.puzzle.rating}</strong>
          <em>{t('profile.solvedN', { n: view.puzzle.solved })}</em>
        </div>
      </div>
      {view.linked?.provider === 'lichess' ? (
        <p className="profile-linked">
          ✓ {t('profile.checkedByLichess')} ·{' '}
          {t('profile.lichessAs', { username: view.linked.username })}
        </p>
      ) : null}
      <Sparkline points={view.ratingHistory} />
      <Stats view={view} />
      <Achievements achievements={view.achievements} />
      <RecentGames view={view} />
    </>
  )
}

export function ProfilePanel({
  initialUsername,
  onConsumeInitial,
  onMessage,
  onOpenWatch,
  onOpenWatchGame,
}: {
  initialUsername?: string
  onConsumeInitial?: () => void
  onMessage?: (username: string) => void
  onOpenWatch?: (username: string) => void
  onOpenWatchGame?: (id: string) => void
} = {}) {
  const { t } = useLang()
  const ago = (at: number) => { const minutes = Math.max(0, Math.round((Date.now() - at) / 60000)); if (minutes < 1) return t('forums.mAgo2'); if (minutes < 60) return t('forums.mAgo', { n: minutes }); const hours = Math.round(minutes / 60); if (hours < 24) return t('forums.hAgo', { n: hours }); return t('forums.dAgo', { n: Math.round(hours / 24) }) }
  const outcomeLetter = (o: 'win' | 'draw' | 'loss') => t(o === 'win' ? 'profile.outcomeW' : o === 'draw' ? 'profile.outcomeD' : 'profile.outcomeL')
  const [me, setMe] = useState<ProfileView | null>(null)
  const [view, setView] = useState<ProfileView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reporting, setReporting] = useState('')
  const [reportReason, setReportReason] = useState('harassment')
  const [reportNote, setReportNote] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Profile[]>([])
  const [form, setForm] = useState({
    username: '',
    displayName: '',
    country: '',
    bio: '',
    avatar: 'amber' as Avatar,
  })

  const load = useCallback(async () => {
    try {
      const body = await api<ProfileView>('/profile')
      setMe(body)
      setError('')
      setEditing(!body.claimed)
      if (body.profile)
        setForm({
          username: body.profile.username,
          displayName: body.profile.displayName,
          country: body.profile.country,
          bio: body.profile.bio,
          avatar: body.profile.avatar,
        })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const save = () =>
    run(async () => {
      const body = await api<ProfileView>('/profile', {
        username: form.username,
        displayName: form.displayName,
        country: form.country,
        bio: form.bio,
        avatar: form.avatar,
      })
      setMe(body)
      setEditing(false)
      setNotice(t('profile.savedToast'))
    })

  const search = (value: string) => {
    setQuery(value)
    if (value.trim().length < 2) {
      setResults([])
      return
    }
    void api<{ players: Profile[] }>(`/profiles?q=${encodeURIComponent(value.trim().toLowerCase())}`)
      .then((body) => setResults(body.players))
      .catch(() => setResults([]))
  }
  const open = (username: string) =>
    run(async () => {
      const body = await api<ProfileView>(`/profiles/${encodeURIComponent(username)}`)
      setView(body)
      setResults([])
      setQuery('')
    })
  useEffect(() => {
    if (!initialUsername) return
    void open(initialUsername)
    onConsumeInitial?.()
    // A username handed over by another panel should open once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUsername])

  const toggleFollow = (target: ProfileView) =>
    run(async () => {
      const body = await api<{ following: boolean; followers: number }>(
        `/profiles/${encodeURIComponent(target.profile!.username)}/follow`,
        {},
      )
      const updated = { ...target, isFollowing: body.following, followers: body.followers }
      setView(updated)
      // Pull the viewer's card again so the following list and feed reflect the
      // toggle as soon as they go back.
      setMe(await api<ProfileView>('/profile'))
    })

  const toggleBlock = (target: ProfileView) =>
    run(async () => {
      const username = target.profile!.username
      const action = target.blockedByMe ? 'remove' : 'block'
      await api(
        `/blocks/${encodeURIComponent(username)}${
          action === 'remove' ? '/remove' : ''
        }`,
        {},
      )
      setView(
        await api<ProfileView>(`/profiles/${encodeURIComponent(username)}`),
      )
      setNotice(
        action === 'remove'
          ? `@${username} is unblocked.`
          : `@${username} is blocked. They cannot message, add, challenge or follow you.`,
      )
    })

  const report = () =>
    run(async () => {
      await api('/reports', {
        username: reporting,
        reason: reportReason,
        note: reportNote,
      })
      setReporting('')
      setReportNote('')
      setNotice(t('profile.reportSent'))
    })

  const shown = view ?? me
  const availableCountries = useMemo(() => COUNTRIES, [])

  if (loading)
    return (
      <div className="profile-panel">
        <p className="profile-empty">
          <LoaderCircle className="spin" size={16} /> {t('profile.loadingMine')}
        </p>
      </div>
    )

  return (
    <div className="profile-panel">
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <p className="profile-notice">
          <Check size={14} /> {notice}
        </p>
      )}

      <div className="profile-search">
        <Search size={16} />
        <input
          value={query}
          placeholder={t('profile.findPh')}
          aria-label={t('profile.findPh')}
          onChange={(event) => search(event.target.value)}
        />
        {results.length > 0 && (
          <ul className="profile-results">
            {results.map((player) => (
              <li key={player.username}>
                <button onClick={() => open(player.username)}>
                  <Avatar avatar={player.avatar} name={player.displayName} />
                  <span>
                    <strong>{player.displayName}</strong>
                    <em>@{player.username}</em>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {view && (
        <button
          className="profile-back"
          onClick={() => {
            setView(null)
            void load()
          }}
        >
          <ArrowLeft size={14} /> {t('profile.backMine')}
        </button>
      )}

      {shown && !shown.claimed && (
        <section className="profile-intro">
          <Users size={22} />
          <div>
            <h2>{t('profile.claimTitle')}</h2>
            <p>
              Choose a username to keep a public profile with your record, opening
              stats and achievements. Guest games already played stay on it while
              this browser keeps its session.
            </p>
          </div>
        </section>
      )}

      {!view && editing ? (
        <form
          className="profile-form"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label>
            {t('profile.usernameWord')}
            <input
              value={form.username}
              placeholder={t('profile.usernamePh')}
              maxLength={20}
              disabled={!!me?.claimed}
              onChange={(event) =>
                setForm((current) => ({ ...current, username: event.target.value }))
              }
            />
            <em>{t('profile.usernameRule')}</em>
          </label>
          <label>
            {t('profile.displayName')}
            <input
              value={form.displayName}
              placeholder={t('profile.displayPh')}
              maxLength={30}
              onChange={(event) =>
                setForm((current) => ({ ...current, displayName: event.target.value }))
              }
            />
          </label>
          <label>
            {t('profile.countryWord')}
            <select
              value={form.country}
              onChange={(event) =>
                setForm((current) => ({ ...current, country: event.target.value }))
              }
            >
              <option value="">{t('profile.noCountry')}</option>
              {availableCountries.filter(Boolean).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('profile.avatarColour')}
            <div className="profile-avatars">
              {AVATARS.map((avatar) => (
                <button
                  key={avatar}
                  type="button"
                  aria-label={t('profile.avatarAria', { avatar })}
                  aria-pressed={form.avatar === avatar}
                  className={`profile-avatar avatar-${avatar} ${form.avatar === avatar ? 'chosen' : ''}`}
                  onClick={() => setForm((current) => ({ ...current, avatar }))}
                >
                  {(form.displayName || form.username || '?').slice(0, 1).toUpperCase()}
                </button>
              ))}
            </div>
          </label>
          <label className="profile-bio-field">
            {t('profile.bioWord')}
            <textarea
              value={form.bio}
              maxLength={160}
              rows={2}
              placeholder={t('profile.bioPh')}
              onChange={(event) =>
                setForm((current) => ({ ...current, bio: event.target.value }))
              }
            />
          </label>
          <div className="profile-form-actions">
            <button className="primary-button" disabled={busy}>
              {busy ? t('profile.saving') : me?.claimed ? t('profile.saveProfile') : t('profile.createProfile')}
            </button>
            {me?.claimed && (
              <button type="button" className="secondary-button" onClick={() => setEditing(false)}>
                {t('profile.cancelWord')}
              </button>
            )}
          </div>
        </form>
      ) : shown?.claimed ? (
        <>
          <ProfileBody
            view={shown}
            onEdit={shown.isSelf ? () => setEditing(true) : undefined}
            onFollow={shown.isSelf ? undefined : () => toggleFollow(shown)}
            onMessage={
              shown.isSelf || !onMessage
                ? undefined
                : () => onMessage(shown.profile!.username)
            }
            onBlock={
              shown.isSelf ? undefined : () => toggleBlock(shown)
            }
            onReport={
              shown.isSelf
                ? undefined
                : () => {
                    setReporting(shown.profile!.username)
                    setReportReason('harassment')
                    setReportNote('')
                  }
            }
            onWatch={
              shown.liveGame && onOpenWatchGame
                ? () => onOpenWatchGame(shown.liveGame!.id)
                : undefined
            }
            onArchive={
              onOpenWatch
                ? () => onOpenWatch(shown.profile!.username)
                : undefined
            }
            following={shown.isFollowing}
            busy={busy}
          />
          {reporting === shown.profile!.username && (
            <form
              className="profile-card profile-report"
              onSubmit={(event) => {
                event.preventDefault()
                void report()
              }}
            >
              <div>
                <h3>{t('profile.reportTitle', { name: reporting })}</h3>
                <p>{t('profile.reportNoteLine')}</p>
              </div>
              <label className="profile-report-field">
                {t('profile.reasonWord')}
                <select
                  value={reportReason}
                  onChange={(event) => setReportReason(event.target.value)}
                >
                  <option value="harassment">{t('profile.harassment')}</option>
                  <option value="cheating">{t('profile.cheating')}</option>
                  <option value="spam">{t('profile.spam')}</option>
                  <option value="other">{t('profile.other')}</option>
                </select>
              </label>
              <label className="profile-report-field profile-report-note">
                {t('profile.noteOptional')}
                <input
                  value={reportNote}
                  maxLength={500}
                  placeholder={t('profile.whatHappened')}
                  onChange={(event) => setReportNote(event.target.value)}
                />
              </label>
              <div className="profile-report-actions">
                <button className="primary-button" disabled={busy}>
                  {t('profile.sendReport')}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setReporting('')}
                >
                  {t('profile.cancelWord')}
                </button>
              </div>
            </form>
          )}
        </>
      ) : null}

      {(view ?? me)?.analyses?.length ? (
        <section className="profile-analyses">
          <h4>{t('profile.recentAnalyses')}</h4>
          <ul>
            {(view ?? me)!.analyses.map((entry) => (
              <li key={entry.gameId}>
                <button onClick={() => onOpenWatchGame?.(entry.gameId)}>
                  <strong>
                    {entry.white} {t('common.vs')} {entry.black}
                  </strong>
                  <span>
                    {entry.result ?? t('profile.unfinished')} · {t('profile.accuracyLine', { w: entry.accuracy.w, b: entry.accuracy.b, bl: entry.blunders, blw: entry.blunders === 1 ? t('profile.blunderWord') : t('profile.blundersWord'), mi: entry.mistakes, miw: entry.mistakes === 1 ? t('profile.mistakeWord') : t('profile.mistakesWord') })}
                  </span>
                  <time>{ago(entry.at)}</time>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!view && me && (
        <div className="profile-social">
          <section>
            <h4>{t('profile.following')}</h4>
            {me.followingProfiles.length ? (
              <ul className="profile-following">
                {me.followingProfiles.map((player) => (
                  <li key={player.username}>
                    <button onClick={() => open(player.username)}>
                      <Avatar avatar={player.avatar} name={player.displayName} />
                      <span>
                        <strong>{player.displayName}</strong>
                        <em>@{player.username}</em>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="profile-empty">{t('profile.feedEmpty')}</p>
            )}
          </section>
          <section>
            <h4>{t('profile.feed')}</h4>
            {me.feed.length ? (
              <ul className="profile-feed">
                {me.feed.map((item) => (
                  <li key={item.id}>
                    <i className={`outcome ${item.outcome}`}>{outcomeLetter(item.outcome)}</i>
                    <span>
                      <strong>@{item.username}</strong>{' '}
                      {item.outcome === 'win'
                        ? t('profile.beat')
                        : item.outcome === 'loss'
                          ? t('profile.lostTo')
                          : t('profile.drewWith')}{' '}
                      {item.opponent}
                    </span>
                    <time>{ago(item.at)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="profile-empty">{t('profile.noActivity')}</p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
