import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  LoaderCircle,
  MessageCircle,
  Search,
  Send,
  ShieldOff,
} from 'lucide-react'
import { PremiumBadge } from './UpgradePanel'
import { formatDate, formatTime } from '../shared/i18n'
import './messages.css'
import { useLang } from './i18n'

type Conversation = {
  username: string
  displayName: string
  avatar: string
  badge?: string | null
  lastMessage: string
  lastAt: number
  fromMe: boolean
  unread: number
  messages: number
}
type Message = {
  id: string
  body: string
  mine: boolean
  read: boolean
  at: number
}
type Thread = {
  player: {
    username: string
    displayName: string
    avatar: string
    country: string
    badge?: string | null
  }
  messages: Message[]
  unread: number
  blockedByMe: boolean
  blockedMe: boolean
  canSend: boolean
}
type BlockedPlayer = {
  username: string
  displayName: string
  avatar: string
  at: number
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

/** Direct messages, the block list and a way into every player card. */
export function MessagesPanel({
  onOpenProfile,
  initialUsername,
  onConsumeInitial,
}: {
  onOpenProfile: (username: string) => void
  initialUsername?: string
  onConsumeInitial?: () => void
}) {
  const { t, language } = useLang()
  const ago = (at: number) => {
    const minutes = Math.max(0, Math.round((Date.now() - at) / 60000))
    if (minutes < 1) return t('common.justNow')
    if (minutes < 60) return t('forums.mAgo2', { n: minutes })
    const hours = Math.round(minutes / 60)
    if (hours < 24) return t('forums.hAgo2', { n: hours })
    return t('forums.dAgo2', { n: Math.round(hours / 24) })
  }
  const when = (at: number) => `${formatDate(at, language, { month: 'short', day: 'numeric' })} ${formatTime(at, language)}`
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [unread, setUnread] = useState(0)
  const [active, setActive] = useState('')
  const [thread, setThread] = useState<Thread | null>(null)
  const [blocked, setBlocked] = useState<BlockedPlayer[]>([])
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [threadLoading, setThreadLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const end = useRef<HTMLDivElement>(null)

  const loadConversations = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const body = await api<{ conversations: Conversation[]; unread: number }>(
        '/messages',
        undefined,
      )
      setConversations(body.conversations)
      setUnread(body.unread)
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message)
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  const loadBlocked = useCallback(async () => {
    try {
      const body = await api<{ blocked: BlockedPlayer[] }>('/blocks', undefined)
      setBlocked(body.blocked)
    } catch {
      // The block list is secondary; a failed read leaves the last snapshot.
    }
  }, [])

  const refreshThread = useCallback(async (username: string, quiet = false) => {
    if (!quiet) setThreadLoading(true)
    try {
      const body = await api<Thread>(
        `/messages/${encodeURIComponent(username)}`,
        undefined,
      )
      if (body.unread > 0) {
        await api(`/messages/${encodeURIComponent(username)}/read`, {})
        body.unread = 0
        body.messages = body.messages.map((message) => ({ ...message, read: true }))
      }
      setThread(body)
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message)
    } finally {
      if (!quiet) setThreadLoading(false)
    }
  }, [])

  const openConversation = useCallback(
    async (username: string) => {
      setActive(username)
      setThread(null)
      setDraft('')
      setNotice('')
      await refreshThread(username)
      await loadConversations(true)
    },
    [loadConversations, refreshThread],
  )

  useEffect(() => {
    void loadConversations()
    void loadBlocked()
  }, [loadBlocked, loadConversations])

  useEffect(() => {
    if (!initialUsername) return
    void openConversation(initialUsername)
    onConsumeInitial?.()
    // A username handed over by the profile page should open once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUsername])

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return
      void loadConversations(true)
      if (active) void refreshThread(active, true)
    }, 8000)
    return () => clearInterval(timer)
  }, [active, loadConversations, refreshThread])

  useEffect(() => {
    if (thread) end.current?.scrollIntoView({ block: 'nearest' })
  }, [thread])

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

  const start = (username: string) =>
    act('start', async () => {
      await openConversation(username.trim().toLowerCase())
      setQuery('')
    })

  const send = () =>
    act('send', async () => {
      if (!thread) return
      const body = await api<{ message: Message }>(
        `/messages/${encodeURIComponent(thread.player.username)}`,
        { body: draft },
      )
      setThread((current) =>
        current
          ? { ...current, messages: [...current.messages, body.message] }
          : current,
      )
      setDraft('')
      await loadConversations(true)
    })

  const toggleBlock = () =>
    act('block', async () => {
      if (!thread) return
      const username = thread.player.username
      const wasBlocked = thread.blockedByMe
      await api(
        `/blocks/${encodeURIComponent(username)}${wasBlocked ? '/remove' : ''}`,
        {},
      )
      await refreshThread(username, true)
      await loadBlocked()
      await loadConversations(true)
      setNotice(
        wasBlocked
          ? t('messages.unblockedAgain', { name: username })
          : t('messages.blockedFull', { name: username }),
      )
    })

  const unblock = (username: string) =>
    act(`unblock:${username}`, async () => {
      await api(`/blocks/${encodeURIComponent(username)}/remove`, {})
      await loadBlocked()
      if (active === username) await refreshThread(username, true)
      await loadConversations(true)
      setNotice(t('messages.unblocked', { name: username }))
    })

  return (
    <div className="messages-page">
      <section className="messages-intro">
        <div>
          <span className="eyebrow">{t('messages.eyebrow')}</span>
          <h2>{t('messages.title')}</h2>
          <p>
            {t('messages.intro')}</p>
        </div>
        <div className="messages-mark" aria-hidden="true">
          <MessageCircle size={34} strokeWidth={1.25} />
        </div>
      </section>

      {error && <p className="analysis-error">{error}</p>}
      {notice && (
        <p className="messages-notice">
          <Check size={14} /> {notice}
        </p>
      )}

      <div className="messages-layout">
        <aside className="messages-side">
          <section className="messages-card">
            <div className="messages-card-heading">
              <div>
                <h3>{t('messages.conversations')}</h3>
                <p>
                  {unread ? t('messages.unread', { count: unread }) : t('messages.allRead')}
                </p>
              </div>
              {unread > 0 && <span className="messages-unread-total">{unread}</span>}
            </div>
            <form
              className="messages-start"
              onSubmit={(event) => {
                event.preventDefault()
                if (query.trim()) void start(query)
              }}
            >
              <Search size={14} />
              <input
                value={query}
                placeholder={t('messages.startPh')}
                aria-label={t('messages.startAria')}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button
                className="secondary-button messages-small"
                disabled={!query.trim() || busy === 'start'}
              >
                {t('common.openBtn')}
              </button>
            </form>
            {loading ? (
              <p className="messages-empty">
                <LoaderCircle className="spin" size={16} /> {t('common.loading')}
              </p>
            ) : conversations.length ? (
              <ul className="messages-list">
                {conversations.map((conversation) => (
                  <li key={conversation.username}>
                    <button
                      className={
                        active === conversation.username
                          ? 'messages-row selected'
                          : 'messages-row'
                      }
                      onClick={() => void openConversation(conversation.username)}
                    >
                      <span
                        className={`friend-avatar avatar-${conversation.avatar}`}
                        aria-hidden="true"
                      >
                        {initials(conversation.displayName)}
                      </span>
                      <span className="messages-row-body">
                        <strong>
                          {conversation.displayName}
                          <PremiumBadge badge={conversation.badge} />
                        </strong>
                        <small>
                          {conversation.fromMe ? t('messages.youPrefix') : ''}
                          {conversation.lastMessage}
                        </small>
                      </span>
                      <span className="messages-row-side">
                        <time>{ago(conversation.lastAt)}</time>
                        {conversation.unread > 0 && (
                          <span className="messages-unread">
                            {conversation.unread > 9 ? '9+' : conversation.unread}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="messages-empty">{t('messages.empty')}</p>
            )}
          </section>

          <section className="messages-card">
            <div className="messages-card-heading">
              <div>
                <h3>{t('messages.blockedTitle')}</h3>
                <p>{t('messages.blockedSub')}</p>
              </div>
              <ShieldOff size={16} />
            </div>
            {blocked.length ? (
              <ul className="messages-blocked">
                {blocked.map((player) => (
                  <li key={player.username}>
                    <span
                      className={`friend-avatar avatar-${player.avatar}`}
                      aria-hidden="true"
                    >
                      {initials(player.displayName)}
                    </span>
                    <span className="messages-blocked-name">
                      <button onClick={() => onOpenProfile(player.username)}>
                        {player.displayName}
                      </button>
                      <small>@{player.username}</small>
                    </span>
                    <button
                      className="secondary-button messages-small"
                      disabled={!!busy}
                      onClick={() => void unblock(player.username)}
                    >
                      {t('messages.unblock')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="messages-empty">{t('messages.noBlocked')}</p>
            )}
          </section>
        </aside>

        <section className="messages-card messages-thread">
          {!active ? (
            <p className="messages-empty messages-pick">{t('messages.choose')}</p>
          ) : threadLoading && !thread ? (
            <p className="messages-empty">
              <LoaderCircle className="spin" size={16} /> {t('messages.loadingConv')}
            </p>
          ) : thread ? (
            <>
              <header className="messages-thread-head">
                <span
                  className={`friend-avatar avatar-${thread.player.avatar}`}
                  aria-hidden="true"
                >
                  {initials(thread.player.displayName)}
                </span>
                <div className="messages-thread-name">
                  <button onClick={() => onOpenProfile(thread.player.username)}>
                    {thread.player.displayName}
                  </button>
                  <PremiumBadge badge={thread.player.badge} />
                  <small>
                    @{thread.player.username}
                    {thread.player.country ? ` · ${thread.player.country}` : ''}
                  </small>
                </div>
                {thread.blockedMe && (
                  <span className="messages-blocked-badge">{t('messages.blockedYou')}</span>
                )}
                <button
                  className="secondary-button messages-small"
                  disabled={!!busy}
                  onClick={() => void toggleBlock()}
                >
                  <ShieldOff size={14} />
                  {thread.blockedByMe ? t('messages.unblock') : t('messages.block')}
                </button>
              </header>

              {thread.messages.length ? (
                <ul className="messages-chat">
                  {thread.messages.map((message) => (
                    <li
                      key={message.id}
                      className={message.mine ? 'mine' : 'theirs'}
                    >
                      <p>{message.body}</p>
                      <small>{when(message.at)}</small>
                    </li>
                  ))}
                  <div ref={end} />
                </ul>
              ) : (
                <p className="messages-empty">
                  No messages yet. Say hello to @{thread.player.username}.
                </p>
              )}

              {thread.canSend ? (
                <form
                  className="messages-compose"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (draft.trim()) void send()
                  }}
                >
                  <textarea
                    value={draft}
                    maxLength={1000}
                    rows={2}
                    placeholder={t('messages.messageTo', { name: thread.player.username })}
                    aria-label={t('messages.message')}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                  <button
                    className="primary-button messages-small"
                    disabled={!draft.trim() || busy === 'send'}
                  >
                    {busy === 'send' ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Send size={14} />
                    )}
                    {t('messages.sendWord')}
                  </button>
                </form>
              ) : (
                <p className="messages-locked">
                  {thread.blockedByMe
                    ? t('messages.youBlockedSend')
                    : t('messages.theyBlockedSend')}
                </p>
              )}
            </>
          ) : (
            <p className="messages-empty">{t('messages.unavailable')}</p>
          )}
        </section>
      </div>
    </div>
  )
}
