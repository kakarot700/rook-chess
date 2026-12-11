import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  LoaderCircle,
  RefreshCw,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import './friends.css'
import { useLang } from './i18n'

type PlayerHit = { username: string; displayName: string }
type Friend = {
  username: string
  displayName: string
  country: string
  avatar: string
  since: number
}
type FriendList = {
  friends: Friend[]
  incoming: Friend[]
  outgoing: Friend[]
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

function initials(name: string) {
  return name.trim().slice(0, 1).toUpperCase() || '?'
}

/** Mutual friends: requests in both directions, accept/decline and removal. */
export function FriendsPanel({
  onChallenge,
}: {
  onChallenge: (username: string) => void
}) {
  const { t } = useLang()
  const [data, setData] = useState<FriendList>({
    friends: [],
    incoming: [],
    outgoing: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyUser, setBusyUser] = useState('')
  const [username, setUsername] = useState('')
  const [suggestions, setSuggestions] = useState<PlayerHit[]>([])

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      setData(await api<FriendList>('/friends'))
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message || t('friends.err'))
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load(true)
    }, 8000)
    return () => clearInterval(timer)
  }, [load])

  useEffect(() => {
    const query = username.trim()
    if (query.length < 2) {
      setSuggestions([])
      return
    }
    const timer = setTimeout(() => {
      void api<{ players: PlayerHit[] }>(
        `/profiles?q=${encodeURIComponent(query)}`,
      )
        .then((body) => setSuggestions(body.players.slice(0, 6)))
        .catch(() => setSuggestions([]))
    }, 180)
    return () => clearTimeout(timer)
  }, [username])

  const request = async () => {
    if (!username.trim()) {
      setError(t('friends.needName'))
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api<{ accepted: boolean; request?: Friend }>(
        '/friends/request',
        { username: username.trim() },
      )
      setNotice(
        result.accepted
          ? t('friends.nowFriends', { name: result.request?.username ?? username.trim() })
          : t('friends.sentTo', { name: username.trim() }),
      )
      setUsername('')
      setSuggestions([])
      await load(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (
    friend: Friend,
    action: 'accept' | 'decline' | 'cancel' | 'remove',
  ) => {
    setBusyUser(friend.username)
    setError('')
    setNotice('')
    try {
      await api(`/friends/${encodeURIComponent(friend.username)}/${action}`, {})
      setNotice(
        action === 'accept'
          ? t('friends.nowFriendsName', { name: friend.displayName })
          : action === 'decline'
            ? t('friends.declined')
            : t('friends.removedName', { name: friend.displayName }),
      )
      await load(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusyUser('')
    }
  }

  return (
    <div className="friends-page">
      <section className="friends-intro">
        <div>
          <span className="eyebrow">{t('friends.eyebrow')}</span>
          <h2>{t('friends.title')}</h2>
          <p>
            Add players you know, accept their requests, and jump straight into
            a challenge. Friends are mutual: both players see the other on
            their list.
          </p>
        </div>
        <div className="friends-mark" aria-hidden="true">
          <Users size={34} strokeWidth={1.25} />
        </div>
      </section>

      <section className="friend-card">
        <div className="friend-card-heading">
          <div>
            <h3>{t('friends.add')}</h3>
            <p>{t('friends.addSub')}</p>
          </div>
        </div>
        <form
          className="friend-form"
          onSubmit={(event) => {
            event.preventDefault()
            void request()
          }}
        >
          <label className="friend-field">
            {t('friends.username')}
            <input
              list="friend-player-options"
              value={username}
              maxLength={20}
              placeholder={t('friends.searchPh')}
              autoComplete="off"
              onChange={(event) => setUsername(event.target.value)}
            />
            <datalist id="friend-player-options">
              {suggestions.map((player) => (
                <option key={player.username} value={player.username}>
                  {player.displayName}
                </option>
              ))}
            </datalist>
          </label>
          <button className="primary-button friend-submit" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <UserPlus size={16} />
            )}
            Send request
          </button>
        </form>
        {notice && <p className="friend-notice">{notice}</p>}
        {error && <p className="analysis-error">{error}</p>}
      </section>

      <section className="friend-card">
        <div className="friend-card-heading">
          <div>
            <h3>
              Requests
              {data.incoming.length > 0 && (
                <span className="count-badge">{data.incoming.length}</span>
              )}
            </h3>
            <p>{t('friends.incoming')}</p>
          </div>
          <button
            className="icon-button"
            title={t('friends.refresh')}
            aria-label={t('friends.refresh')}
            onClick={() => void load()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {loading ? (
          <p className="friend-empty">
            <LoaderCircle className="spin" size={18} /> {t('friends.loading')}
          </p>
        ) : data.incoming.length ? (
          <ul className="friend-list">
            {data.incoming.map((friend) => (
              <li key={friend.username} className="friend-row">
                <span
                  className={`friend-avatar avatar-${friend.avatar}`}
                  aria-hidden="true"
                >
                  {initials(friend.displayName)}
                </span>
                <div className="friend-info">
                  <strong>{friend.displayName}</strong>
                  <span>@{friend.username} wants to be friends</span>
                </div>
                <div className="friend-actions">
                  <button
                    className="primary-button friend-small"
                    disabled={!!busyUser}
                    onClick={() => void act(friend, 'accept')}
                  >
                    {busyUser === friend.username ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Check size={14} />
                    )}
                    {t('friends.acceptBtn')}
                  </button>
                  <button
                    className="secondary-button friend-small"
                    disabled={!!busyUser}
                    onClick={() => void act(friend, 'decline')}
                  >
                    <X size={14} /> {t('common.decline')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="friend-empty">
            <UserPlus size={22} strokeWidth={1.4} />
            <p>{t('friends.noIncoming')}</p>
          </div>
        )}
      </section>

      <section className="friend-card">
        <div className="friend-card-heading">
          <div>
            <h3>
              {t('friends.title')}
              {data.friends.length > 0 && (
                <span className="count-badge">{data.friends.length}</span>
              )}
            </h3>
            <p>{t('friends.challengeHint')}</p>
          </div>
        </div>
        {data.friends.length ? (
          <ul className="friend-list">
            {data.friends.map((friend) => (
              <li key={friend.username} className="friend-row">
                <span
                  className={`friend-avatar avatar-${friend.avatar}`}
                  aria-hidden="true"
                >
                  {initials(friend.displayName)}
                </span>
                <div className="friend-info">
                  <strong>{friend.displayName}</strong>
                  <span>
                    @{friend.username}
                    {friend.country ? ` · ${friend.country}` : ''}
                  </span>
                </div>
                <div className="friend-actions">
                  <button
                    className="primary-button friend-small"
                    onClick={() => onChallenge(friend.username)}
                  >
                    <Swords size={14} /> {t('friends.challenge')}
                  </button>
                  <button
                    className="secondary-button friend-small"
                    disabled={!!busyUser}
                    onClick={() => void act(friend, 'remove')}
                  >
                    {busyUser === friend.username ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <UserMinus size={14} />
                    )}
                    {t('friends.removeBtn')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="friend-empty">
            <Users size={22} strokeWidth={1.4} />
            <p>{t('friends.empty')}</p>
          </div>
        )}
      </section>

      {data.outgoing.length > 0 && (
        <section className="friend-card">
          <div className="friend-card-heading">
            <div>
              <h3>{t('friends.sentTitle2')}</h3>
              <p>{t('friends.waitingAnswer')}</p>
            </div>
          </div>
          <ul className="friend-list">
            {data.outgoing.map((friend) => (
              <li key={friend.username} className="friend-row">
                <span
                  className={`friend-avatar avatar-${friend.avatar}`}
                  aria-hidden="true"
                >
                  {initials(friend.displayName)}
                </span>
                <div className="friend-info">
                  <strong>{friend.displayName}</strong>
                  <span>@{friend.username} · request waiting</span>
                </div>
                <div className="friend-actions">
                  <button
                    className="text-button"
                    disabled={!!busyUser}
                    onClick={() => void act(friend, 'cancel')}
                  >
                    {t('friends.cancelReq')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
