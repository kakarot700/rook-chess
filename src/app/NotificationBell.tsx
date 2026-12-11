import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, CheckCheck, LoaderCircle } from 'lucide-react'
import './friends.css'
import { useLang } from './i18n'

export type NotificationPanel =
  | 'play'
  | 'friends'
  | 'messages'
  | 'forums'
  | 'challenges'
  | 'clubs'
  | 'profile'
  | 'tournaments'
type NotificationItem = {
  id: string
  type: string
  actor: { username: string; displayName: string }
  summary: string
  panel: string
  read: boolean
  at: number
}

/** The header inbox: messages, friend requests, challenges and new followers. */
export function NotificationBell({
  onOpen,
  enabled,
}: {
  onOpen: (panel: NotificationPanel) => void
  enabled: boolean
}) {
  const { t } = useLang()
  const relativeTime = (at: number) => {
    const minutes = Math.max(0, Math.round((Date.now() - at) / 60000))
    if (minutes < 1) return t('notif.justNow')
    if (minutes < 60) return t('forums.mAgo2', { n: minutes })
    const hours = Math.round(minutes / 60)
    if (hours < 24) return t('forums.hAgo2', { n: hours })
    return t('forums.dAgo2', { n: Math.round(hours / 24) })
  }
  const [items, setItems] = useState<NotificationItem[]>([])
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)

  const load = useCallback(async (quiet = true) => {
    if (!quiet) setLoading(true)
    try {
      const response = await fetch('/api/notifications', { cache: 'no-store' })
      if (!response.ok) return
      const body = (await response.json()) as {
        unread: number
        notifications: NotificationItem[]
      }
      setItems(body.notifications)
      setUnread(body.unread)
    } catch {
      // The bell is a convenience; a failed poll leaves the last snapshot.
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void load(false)
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 15000)
    return () => clearInterval(timer)
  }, [enabled, load])

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const markAll = async () => {
    setUnread(0)
    setItems((current) => current.map((item) => ({ ...item, read: true })))
    await fetch('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => {})
  }

  const openItem = async (item: NotificationItem) => {
    if (!item.read) {
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, read: true } : entry,
        ),
      )
      setUnread((current) => Math.max(0, current - 1))
      await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {})
    }
    setOpen(false)
    const target: NotificationPanel = [
      'play',
      'friends',
      'messages',
      'forums',
      'challenges',
      'clubs',
      'profile',
      'tournaments',
    ].includes(item.panel)
      ? (item.panel as NotificationPanel)
      : 'play'
    onOpen(target)
  }

  return (
    <div className="notif-wrap" ref={wrap}>
      <button
        className={open ? 'icon-button notif-button open' : 'icon-button notif-button'}
        aria-label={unread ? `${t('notif.title')}, ${t('notif.unread', { count: unread })}` : t('notif.title')}
        aria-expanded={open}
        title={t('notif.title')}
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={19} />
        {unread > 0 && (
          <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label={t('notif.title')}>
          <header className="notif-head">
            <strong>{t('notif.title')}</strong>
            {unread > 0 && (
              <button className="notif-read" onClick={() => void markAll()}>
                <CheckCheck size={13} />
                {t('notif.markAll')}
              </button>
            )}
          </header>
          {loading ? (
            <p className="notif-empty">
              <LoaderCircle className="spin" size={15} /> {t('common.loading')}
            </p>
          ) : items.length ? (
            <ul className="notif-list">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    className={item.read ? 'notif-item' : 'notif-item unread'}
                    onClick={() => void openItem(item)}
                  >
                    <span className="notif-dot" aria-hidden="true" />
                    <span className="notif-body">
                      <span>{item.summary}</span>
                      <small>{relativeTime(item.at)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="notif-empty">
              {t('notif.emptyNote')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
