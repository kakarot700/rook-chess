import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  Check,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { PremiumBadge } from './UpgradePanel'
import { formatDate, formatTime, translateKey } from '../shared/i18n'
import { useLang } from './i18n'
import './forums.css'

type Author = { username: string; displayName: string; badge?: string | null }

type ForumTopic = {
  id: string
  category: string
  title: string
  body: string
  author: Author
  badge?: string | null
  replyCount: number
  lastActivityAt: number
  createdAt: number
  updatedAt: number
  canEdit: boolean
}
type ForumReply = {
  id: string
  body: string
  author: Author
  createdAt: number
  updatedAt: number
  canEdit: boolean
}
type TopicDetail = {
  topic: ForumTopic
  replies: ForumReply[]
  viewer: { claimed: boolean; username: string | null; canReply: boolean }
}
type ForumIndex = {
  categories: string[]
  topics: ForumTopic[]
  viewer: { claimed: boolean; username: string | null }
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



/** Community forums: topics, replies and author-owned editing. */
export function ForumsPanel({
  onOpenProfile,
}: {
  onOpenProfile: (username: string) => void
}) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const catLabel = (category: string) => tk(`forums.category.${category}`)
  const ago = (at: number) => {
    const minutes = Math.max(0, Math.round((Date.now() - at) / 60000))
    if (minutes < 1) return t('forums.justNow')
    if (minutes < 60) return t('forums.mAgo', { n: minutes })
    const hours = Math.round(minutes / 60)
    if (hours < 24) return t('forums.hAgo', { n: hours })
    return t('forums.dAgo', { n: Math.round(hours / 24) })
  }
  const when = (at: number) =>
    `${formatDate(at, language, { month: 'short', day: 'numeric' })} ${formatTime(at, language)}`
  const [index, setIndex] = useState<ForumIndex | null>(null)
  const [category, setCategory] = useState('')
  const [active, setActive] = useState('')
  const [detail, setDetail] = useState<TopicDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [form, setForm] = useState({
    title: '',
    category: 'general',
    body: '',
  })
  const [replyDraft, setReplyDraft] = useState('')
  const [editTopic, setEditTopic] = useState<{
    title: string
    category: string
    body: string
  } | null>(null)
  const [editReply, setEditReply] = useState<{ id: string; body: string } | null>(
    null,
  )
  const [confirmTopic, setConfirmTopic] = useState(false)
  const [confirmReply, setConfirmReply] = useState('')
  const [query, setQuery] = useState('')

  const load = useCallback(
    async (filter = '', quiet = false, search = '') => {
      if (!quiet) setLoading(true)
      try {
        const params = new URLSearchParams()
        if (filter) params.set('category', filter)
        if (search.trim()) params.set('q', search.trim())
        const query = params.toString()
        const body = await api<ForumIndex>(
          `/forums${query ? `?${query}` : ''}`,
          undefined,
        )
        setIndex(body)
        setError('')
      } catch (err) {
        if (!quiet) setError((err as Error).message || t('forums.err'))
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [],
  )

  const loadTopic = useCallback(async (id: string, quiet = false) => {
    if (!quiet) setDetailLoading(true)
    try {
      const body = await api<TopicDetail>(
        `/forums/${encodeURIComponent(id)}`,
        undefined,
      )
      setDetail(body)
      setError('')
    } catch (err) {
      if (!quiet) setError((err as Error).message || t('forums.err'))
    } finally {
      if (!quiet) setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(category, true)
    }, 180)
    return () => clearTimeout(timer)
  }, [category, load])

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(category, true, query)
    }, 300)
    return () => clearTimeout(timer)
    // The category effect owns category changes; this one owns the search box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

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

  const create = () =>
    act('create', async () => {
      const body = await api<{ topic: ForumTopic }>('/forums', form)
      setForm({ title: '', category: 'general', body: '' })
      await load(category, true)
      setActive(body.topic.id)
      await loadTopic(body.topic.id)
      setNotice(t('forums.topicPosted'))
    })

  const openTopic = (id: string) => {
    setActive(id)
    setDetail(null)
    setEditTopic(null)
    setEditReply(null)
    setConfirmTopic(false)
    setConfirmReply('')
    setReplyDraft('')
    setNotice('')
    void loadTopic(id)
  }

  const back = () => {
    setActive('')
    setDetail(null)
    setNotice('')
    void load(category, true)
  }

  const reply = () =>
    act('reply', async () => {
      if (!detail) return
      const body = await api<{ reply: ForumReply; replyCount: number }>(
        `/forums/${encodeURIComponent(detail.topic.id)}/replies`,
        { body: replyDraft },
      )
      setDetail((current) =>
        current
          ? {
              ...current,
              topic: {
                ...current.topic,
                replyCount: body.replyCount,
                lastActivityAt: Date.now(),
              },
              replies: [...current.replies, body.reply],
            }
          : current,
      )
      setReplyDraft('')
      await load(category, true)
      setNotice(t('forums.replyPosted'))
    })

  const saveTopic = () =>
    act('edit', async () => {
      if (!detail || !editTopic) return
      const body = await api<{ topic: ForumTopic }>(
        `/forums/${encodeURIComponent(detail.topic.id)}`,
        editTopic,
      )
      setDetail((current) =>
        current ? { ...current, topic: body.topic } : current,
      )
      setEditTopic(null)
      await load(category, true)
      setNotice(t('forums.topicUpdated'))
    })

  const deleteTopic = () =>
    act('delete', async () => {
      if (!detail) return
      await api(`/forums/${encodeURIComponent(detail.topic.id)}/delete`, {})
      setConfirmTopic(false)
      setActive('')
      setDetail(null)
      await load(category, true)
      setNotice(t('forums.topicDeleted'))
    })

  const saveReply = () =>
    act('edit-reply', async () => {
      if (!detail || !editReply) return
      const body = await api<{ reply: ForumReply }>(
        `/forums/${encodeURIComponent(detail.topic.id)}/replies/${encodeURIComponent(
          editReply.id,
        )}`,
        { body: editReply.body },
      )
      setDetail((current) =>
        current
          ? {
              ...current,
              replies: current.replies.map((entry) =>
                entry.id === body.reply.id ? body.reply : entry,
              ),
            }
          : current,
      )
      setEditReply(null)
      setNotice(t('forums.replyUpdated'))
    })

  const deleteReply = (id: string) =>
    act(`delete-reply:${id}`, async () => {
      if (!detail) return
      await api(
        `/forums/${encodeURIComponent(detail.topic.id)}/replies/${encodeURIComponent(
          id,
        )}/delete`,
        {},
      )
      setDetail((current) =>
        current
          ? {
              ...current,
              topic: {
                ...current.topic,
                replyCount: Math.max(0, current.topic.replyCount - 1),
              },
              replies: current.replies.filter((entry) => entry.id !== id),
            }
          : current,
      )
      setConfirmReply('')
      await load(category, true)
      setNotice(t('forums.replyDeleted'))
    })

  if (active)
    return (
      <div className="forums-page">
        <button className="forum-back" onClick={back}>
          <ArrowLeft size={14} /> {t('forums.allTopics')}
        </button>
        {error && <p className="analysis-error">{error}</p>}
        {notice && (
          <p className="forum-notice">
            <Check size={14} /> {notice}
          </p>
        )}
        {detailLoading && !detail ? (
          <p className="forum-empty">
            <LoaderCircle className="spin" size={18} /> {t('forums.loadingTopic')}
          </p>
        ) : detail ? (
          <>
            <section className="forum-hero">
              <div className="forum-hero-main">
                <span className="forum-category">{catLabel(detail.topic.category)}</span>
                <h2>{detail.topic.title}</h2>
                <div className="forum-meta">
                  <button onClick={() => onOpenProfile(detail.topic.author.username)}>
                    {detail.topic.author.displayName}
                  </button>
                  <PremiumBadge
                    badge={detail.topic.badge ?? detail.topic.author.badge ?? null}
                  />
                  <span>@{detail.topic.author.username}</span>
                  <span>{ago(detail.topic.createdAt)}</span>
                  <span>
                    {detail.topic.replyCount === 1 ? `${detail.topic.replyCount} ${t('forums.reply')}` : `${detail.topic.replyCount} ${t('forums.replies')}`}
                  </span>
                </div>
              </div>
              {detail.topic.canEdit && !editTopic && (
                <div className="forum-hero-actions">
                  <button
                    className="secondary-button forum-small"
                    disabled={!!busy}
                    onClick={() =>
                      setEditTopic({
                        title: detail.topic.title,
                        category: detail.topic.category,
                        body: detail.topic.body,
                      })
                    }
                  >
                    <Pencil size={13} /> {t('forums.edit')}
                  </button>
                  {confirmTopic ? (
                    <>
                      <button
                        className="secondary-button forum-small danger"
                        disabled={!!busy}
                        onClick={() => void deleteTopic()}
                      >
                        <Trash2 size={13} /> {t('forums.confirmDelete')}
                      </button>
                      <button
                        className="secondary-button forum-small"
                        onClick={() => setConfirmTopic(false)}
                      >
                        {t('common.cancel')}
                      </button>
                    </>
                  ) : (
                    <button
                      className="secondary-button forum-small danger"
                      disabled={!!busy}
                      onClick={() => setConfirmTopic(true)}
                    >
                      <Trash2 size={13} /> {t('forums.delete')}
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="forum-card">
              {editTopic ? (
                <form
                  className="forum-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void saveTopic()
                  }}
                >
                  <label className="forum-field forum-field-wide">
                    {t('forums.titleLabel')}
                    <input
                      value={editTopic.title}
                      maxLength={120}
                      onChange={(event) =>
                        setEditTopic((current) =>
                          current
                            ? { ...current, title: event.target.value }
                            : current,
                        )
                      }
                    />
                  </label>
                  <label className="forum-field">
                    {t('forums.categoryLabel')}
                    <select
                      value={editTopic.category}
                      onChange={(event) =>
                        setEditTopic((current) =>
                          current
                            ? { ...current, category: event.target.value }
                            : current,
                        )
                      }
                    >
                      {(index?.categories ?? ['general']).map((entry) => (
                        <option key={entry} value={entry}>
                          {catLabel(entry)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="forum-field forum-field-wide">
                    {t('forums.bodyLabel')}
                    <textarea
                      value={editTopic.body}
                      maxLength={4000}
                      rows={5}
                      onChange={(event) =>
                        setEditTopic((current) =>
                          current
                            ? { ...current, body: event.target.value }
                            : current,
                        )
                      }
                    />
                  </label>
                  <div className="forum-form-actions">
                    <button
                      className="primary-button forum-small"
                      disabled={!!busy}
                    >
                      {t('forums.saveTopic')}
                    </button>
                    <button
                      type="button"
                      className="secondary-button forum-small"
                      onClick={() => setEditTopic(null)}
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="forum-body">{detail.topic.body}</p>
              )}
            </section>

            <section className="forum-card">
              <div className="forum-card-heading">
                <div>
                  <h3>
                    {detail.replies.length === 1 ? `${detail.replies.length} ${t('forums.reply')}` : `${detail.replies.length} ${t('forums.replies')}`}
                  </h3>
                  <p>{t('forums.editNote')}</p>
                </div>
                <MessageSquare size={16} />
              </div>
              {detail.replies.length ? (
                <ul className="forum-replies">
                  {detail.replies.map((entry) => (
                    <li key={entry.id}>
                      <div className="forum-reply-head">
                        <button
                          className="forum-reply-author"
                          onClick={() => onOpenProfile(entry.author.username)}
                        >
                          {entry.author.displayName}
                        </button>
                        <PremiumBadge badge={entry.author.badge ?? null} />
                        <span>@{entry.author.username}</span>
                        <span className="forum-reply-time">
                          {when(entry.createdAt)}
                          {entry.updatedAt > entry.createdAt ? ` · ${t('forums.edited')}` : ''}
                        </span>
                        {entry.canEdit && !editReply && (
                          <div className="forum-reply-tools">
                            <button
                              className="text-button"
                              disabled={!!busy}
                              onClick={() =>
                                setEditReply({ id: entry.id, body: entry.body })
                              }
                            >
                              {t('forums.edit')}
                            </button>
                            {confirmReply === entry.id ? (
                              <>
                                <button
                                  className="text-button danger"
                                  disabled={!!busy}
                                  onClick={() => void deleteReply(entry.id)}
                                >
                                  {t('forums.confirm')}
                                </button>
                                <button
                                  className="text-button"
                                  onClick={() => setConfirmReply('')}
                                >
                                  {t('common.cancel')}
                                </button>
                              </>
                            ) : (
                              <button
                                className="text-button danger"
                                disabled={!!busy}
                                onClick={() => setConfirmReply(entry.id)}
                              >
                                {t('forums.delete')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {editReply?.id === entry.id ? (
                        <form
                          className="forum-reply-edit"
                          onSubmit={(event) => {
                            event.preventDefault()
                            void saveReply()
                          }}
                        >
                          <textarea
                            value={editReply.body}
                            maxLength={2000}
                            rows={3}
                            onChange={(event) =>
                              setEditReply((current) =>
                                current
                                  ? { ...current, body: event.target.value }
                                  : current,
                              )
                            }
                          />
                          <div className="forum-form-actions">
                            <button
                              className="primary-button forum-small"
                              disabled={!!busy}
                            >
                              {t('forums.saveReply')}
                            </button>
                            <button
                              type="button"
                              className="secondary-button forum-small"
                              onClick={() => setEditReply(null)}
                            >
                              {t('common.cancel')}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <p className="forum-body">{entry.body}</p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="forum-empty">{t('forums.noReplies')}</p>
              )}

              {detail.viewer.canReply ? (
                <form
                  className="forum-reply-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (replyDraft.trim()) void reply()
                  }}
                >
                  <textarea
                    value={replyDraft}
                    maxLength={2000}
                    rows={3}
                    placeholder={t('forums.writeReply')}
                    aria-label={t('forums.writeReply')}
                    onChange={(event) => setReplyDraft(event.target.value)}
                  />
                  <button
                    className="primary-button forum-small"
                    disabled={!replyDraft.trim() || busy === 'reply'}
                  >
                    {busy === 'reply' ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Plus size={14} />
                    )}
                    {t('forums.postReply')}
                  </button>
                </form>
              ) : (
                <p className="forum-hint">
                  {detail.viewer.claimed ? t('forums.blockedNote') : t('forums.claimReply')}
                </p>
              )}
            </section>
          </>
        ) : (
          <p className="forum-empty">{t('forums.topicNotFound')}</p>
        )}
      </div>
    )

  const topics = index?.topics ?? []

  return (
    <div className="forums-page">
      <section className="forums-intro">
        <div>
          <span className="eyebrow">{t('forums.eyebrow')}</span>
          <h2>{t('forums.title')}</h2>
          <p>{t('forums.intro')}</p>
        </div>
        <div className="forums-mark" aria-hidden="true">
          <MessageSquare size={34} strokeWidth={1.25} />
        </div>
      </section>

      {error && (
        <p className="analysis-error">
          {error}{' '}
          <button
            className="text-button"
            onClick={() => void load(category, false, query)}
          >
            {t('forums.tryAgain')}
          </button>
        </p>
      )}
      {notice && (
        <p className="forum-notice">
          <Check size={14} /> {notice}
        </p>
      )}

      <section className="forum-card">
        <div className="forum-card-heading">
          <div>
            <h3>{t('forums.startTopic')}</h3>
            <p>{t('forums.startTopicNote')}</p>
          </div>
          <Plus size={16} />
        </div>
        {index?.viewer.claimed ? (
          <form
            className="forum-form"
            onSubmit={(event) => {
              event.preventDefault()
              void create()
            }}
          >
            <label className="forum-field forum-field-wide">
              {t('forums.titleLabel')}
              <input
                value={form.title}
                maxLength={120}
                placeholder={t('forums.titlePlaceholder')}
                onChange={(event) =>
                  setForm((current) => ({ ...current, title: event.target.value }))
                }
              />
            </label>
            <label className="forum-field">
              {t('forums.categoryLabel')}
              <select
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    category: event.target.value,
                  }))
                }
              >
                {(index?.categories ?? ['general']).map((entry) => (
                  <option key={entry} value={entry}>
                    {catLabel(entry)}
                  </option>
                ))}
              </select>
            </label>
            <label className="forum-field forum-field-wide">
              {t('forums.bodyLabel')}
              <textarea
                value={form.body}
                maxLength={4000}
                rows={4}
                placeholder={t('forums.bodyPlaceholder')}
                onChange={(event) =>
                  setForm((current) => ({ ...current, body: event.target.value }))
                }
              />
            </label>
            <button
              className="primary-button forum-small"
              disabled={
                !!busy ||
                form.title.trim().length < 3 ||
                !form.body.trim()
              }
            >
              {busy === 'create' ? (
                <LoaderCircle className="spin" size={14} />
              ) : (
                <Plus size={14} />
              )}
              {t('forums.createTopic')}
            </button>
          </form>
        ) : (
          <p className="forum-hint">{t('forums.claimTopic')}</p>
        )}
      </section>

      <section className="forum-card">
        <div className="forum-card-heading">
          <div>
            <h3>{t('forums.topics')}</h3>
            <p>{t('forums.newest')}</p>
          </div>
          <div className="forum-tools">
            <div className="forum-search">
              <Search size={14} />
              <input
                value={query}
                placeholder={t('forums.search')}
                aria-label={t('forums.search')}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <select
              aria-label={t('forums.allCategories')}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">{t('forums.allCategories')}</option>
              {(index?.categories ?? []).map((entry) => (
                <option key={entry} value={entry}>
                  {catLabel(entry)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {loading ? (
          <p className="forum-empty">
            <LoaderCircle className="spin" size={18} /> {t('forums.loadingTopics')}
          </p>
        ) : topics.length ? (
          <ul className="forum-topics">
            {topics.map((topic) => (
              <li key={topic.id}>
                <button className="forum-topic-row" onClick={() => openTopic(topic.id)}>
                  <span className="forum-topic-main">
                    <span className="forum-topic-title">{topic.title}</span>
                    <span className="forum-topic-preview">
                      {topic.body.slice(0, 140)}
                      {topic.body.length > 140 ? '…' : ''}
                    </span>
                    <span className="forum-topic-meta">
                      <span className="forum-category">{catLabel(topic.category)}</span>
                      {t('forums.by', { name: topic.author.displayName })}
                      <PremiumBadge badge={topic.badge ?? topic.author.badge ?? null} /> ·
                      @{topic.author.username}
                    </span>
                  </span>
                  <span className="forum-topic-side">
                    <strong>{topic.replyCount}</strong>
                    <span>{topic.replyCount === 1 ? t('forums.reply') : t('forums.replies')}</span>
                    <small>{ago(topic.lastActivityAt)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : query.trim() ? (
          <div className="forum-empty">
            <p>{t('forums.noSearchResults')}</p>
            <button className="secondary-button forum-small" onClick={() => setQuery('')}>
              {t('forums.clearSearch')}
            </button>
          </div>
        ) : (
          <p className="forum-empty">{t('forums.noTopics')}</p>
        )}
      </section>
    </div>
  )
}
