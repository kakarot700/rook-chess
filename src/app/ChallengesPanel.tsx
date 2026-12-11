import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  Clock3,
  LoaderCircle,
  RefreshCw,
  Send,
  Swords,
  UserRound,
  X,
} from 'lucide-react'
import { CONTROLS, type PublicGame } from '../shared/game'
import './challenges.css'
import { useLang } from './i18n'

type PlayerHit = {
  username: string
  displayName: string
}
type ChallengeView = {
  id: string
  direction: 'incoming' | 'outgoing'
  challenger: { username: string; displayName: string; name: string }
  target: { username: string; displayName: string; name: string }
  minutes: number
  increment: number
  color: 'w' | 'b' | 'random'
  yourColor: 'w' | 'b' | 'random'
  createdAt: number
  expiresAt: number
}
type ChallengeList = {
  incoming: ChallengeView[]
  outgoing: ChallengeView[]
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


function timeLabel(challenge: { minutes: number; increment: number }) {
  return `${challenge.minutes} + ${challenge.increment}`
}

/** Direct challenges: send a private game offer, then accept or decline it. */
export function ChallengesPanel({
  onOpenGame,
  initialOpponent,
  onConsumeInitial,
}: {
  onOpenGame: (game: PublicGame) => void
  initialOpponent?: string
  onConsumeInitial?: () => void
}) {
  const { t } = useLang()
  const sideLabel = (side: 'w' | 'b' | 'random') =>
    side === 'w' ? t('common.white') : side === 'b' ? t('common.black') : t('common.random')
  const [data, setData] = useState<ChallengeList>({
    incoming: [],
    outgoing: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState('')
  const [busy, setBusy] = useState(false)
  const [username, setUsername] = useState('')
  const [control, setControl] = useState('5-0')
  const [side, setSide] = useState<'w' | 'b' | 'random'>('random')
  const [suggestions, setSuggestions] = useState<PlayerHit[]>([])

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      setData(await api<ChallengeList>('/challenges'))
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message)
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load(true)
    }, 5000)
    return () => clearInterval(timer)
  }, [load])

  useEffect(() => {
    if (!initialOpponent) return
    setUsername(initialOpponent)
    onConsumeInitial?.()
    // Only a newly handed-off friend should fill the opponent field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOpponent])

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

  const send = async () => {
    if (!username.trim()) {
      setError(t('challenges.needName'))
      return
    }
    const [minutes, increment] = control.split('-').map(Number)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const body = await api<{ challenge: ChallengeView }>('/challenges', {
        username: username.trim(),
        minutes,
        increment,
        color: side,
      })
      setUsername('')
      setSuggestions([])
      setNotice(t('challenges.sentTo', { name: body.challenge.target.username }))
      await load(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (
    challenge: ChallengeView,
    action: 'accept' | 'decline' | 'cancel',
  ) => {
    setBusyId(challenge.id)
    setError('')
    setNotice('')
    try {
      const result = await api<{ game?: PublicGame }>(
        `/challenges/${challenge.id}/${action}`,
        {},
      )
      if (action === 'accept' && result.game) {
        onOpenGame(result.game)
        return
      }
      setNotice(
        action === 'decline'
          ? t('challenges.declined')
          : t('challenges.cancelled'),
      )
      await load(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  const count = data.incoming.length
  return (
    <div className="challenge-page">
      <section className="challenge-intro">
        <div>
          <span className="eyebrow">{t('challenges.eyebrow')}</span>
          <h2>{t('challenges.title')}</h2>
          <p>{t('challenges.intro')}</p>
        </div>
        <div className="challenge-mark" aria-hidden="true">
          <Swords size={36} strokeWidth={1.25} />
        </div>
      </section>

      <section className="challenge-card challenge-send">
        <div className="challenge-card-heading">
          <div>
            <h3>{t('challenges.send')}</h3>
            <p>{t('challenges.sendSub')}</p>
          </div>
        </div>
        <form
          className="challenge-form"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <label className="challenge-field challenge-opponent">
            {t('challenges.opponent')}
            <input
              list="challenge-player-options"
              value={username}
              maxLength={20}
              placeholder={t('challenges.searchPh')}
              autoComplete="off"
              onChange={(event) => setUsername(event.target.value)}
            />
            <datalist id="challenge-player-options">
              {suggestions.map((player) => (
                <option key={player.username} value={player.username}>
                  {player.displayName}
                </option>
              ))}
            </datalist>
          </label>
          <label className="challenge-field">
            {t('app.timeControl')}
            <select
              value={control}
              onChange={(event) => setControl(event.target.value)}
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
          <label className="challenge-field">
            {t('bots.yourSide')}
            <select
              value={side}
              onChange={(event) =>
                setSide(event.target.value as 'w' | 'b' | 'random')
              }
            >
              <option value="random">{t('common.random')}</option>
              <option value="w">{t('common.white')}</option>
              <option value="b">{t('common.black')}</option>
            </select>
          </label>
          <button className="primary-button challenge-submit" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <Send size={16} />
            )}
            {t('challenges.sendBtn')}
          </button>
        </form>
        {notice && <p className="challenge-notice">{notice}</p>}
        {error && <p className="analysis-error">{error}</p>}
      </section>

      <section className="challenge-card">
        <div className="challenge-card-heading">
          <div>
            <h3>
              {t('challenges.incoming')}
              {count > 0 && <span className="count-badge">{count}</span>}
            </h3>
            <p>{t('challenges.incomingTitle')}</p>
          </div>
          <button
            className="icon-button"
            title={t('challenges.refresh')}
            aria-label={t('challenges.refresh')}
            onClick={() => void load()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {loading ? (
          <p className="challenge-empty">
            <LoaderCircle className="spin" size={18} /> {t('challenges.loading')}
          </p>
        ) : data.incoming.length ? (
          <ul className="challenge-list">
            {data.incoming.map((challenge) => (
              <li key={challenge.id} className="challenge-row">
                <span className="challenge-avatar" aria-hidden="true">
                  <UserRound size={20} />
                </span>
                <div className="challenge-info">
                  <strong>{challenge.challenger.displayName}</strong>
                  <span>
                    @{challenge.challenger.username} · {timeLabel(challenge)} ·
                    {t('challenges.youPlay', { side: sideLabel(challenge.yourColor) })}
                  </span>
                </div>
                <div className="challenge-actions">
                  <button
                    className="primary-button challenge-small"
                    disabled={!!busyId}
                    onClick={() => void act(challenge, 'accept')}
                  >
                    {busyId === challenge.id ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Check size={14} />
                    )}
                    {t('common.accept')}
                  </button>
                  <button
                    className="secondary-button challenge-small"
                    disabled={!!busyId}
                    onClick={() => void act(challenge, 'decline')}
                  >
                    <X size={14} /> {t('common.decline')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="challenge-empty">
            <Clock3 size={24} strokeWidth={1.4} />
            <p>{t('challenges.noIncoming')}</p>
          </div>
        )}
      </section>

      <section className="challenge-card">
        <div className="challenge-card-heading">
          <div>
            <h3>{t('challenges.sentTitle')}</h3>
            <p>{t('challenges.waiting')}</p>
          </div>
        </div>
        {data.outgoing.length ? (
          <ul className="challenge-list">
            {data.outgoing.map((challenge) => (
              <li key={challenge.id} className="challenge-row">
                <span className="challenge-avatar sent" aria-hidden="true">
                  <Swords size={20} />
                </span>
                <div className="challenge-info">
                  <strong>{challenge.target.displayName}</strong>
                  <span>
                    @{challenge.target.username} · {timeLabel(challenge)} · {t('challenges.youPlay', { side: sideLabel(challenge.yourColor) })}
                  </span>
                </div>
                <div className="challenge-actions">
                  <button
                    className="text-button"
                    disabled={!!busyId}
                    onClick={() => void act(challenge, 'cancel')}
                  >
                    {busyId === challenge.id ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <X size={14} />
                    )}
                    {t('common.cancel')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="challenge-empty">
            <Send size={22} strokeWidth={1.4} />
            <p>{t('challenges.noSent')}</p>
          </div>
        )}
      </section>
    </div>
  )
}
