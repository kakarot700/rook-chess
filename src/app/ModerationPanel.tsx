import { useCallback, useEffect, useState } from 'react'
import { Check, LoaderCircle, ShieldAlert, X } from 'lucide-react'
import './moderation.css'
import { useLang } from './i18n'
import { formatDate, formatTime } from '../shared/i18n'

type Flag = {
  id: string
  gameId: string
  username: string
  colour: string
  rating: number | null
  band: 'watch' | 'high'
  score: number
  reasons: string[]
  status: string
  note: string
  at: number
  label: string
}
type Report = {
  id: string
  reporter: string
  target: string
  reason: string
  note: string
  status: string
  at: number
  ageHours: number
}
type CaseRow = {
  id: string
  flagId: string | null
  target: string
  status: string
  note: string
  at: number
  by: string
}
type Appeal = {
  id: string
  actionId: string
  username: string
  body: string
  status: string
  note: string | null
  createdAt: number
  decidedBy: string | null
}
type AuditRow = {
  id: string
  actor: string
  action: string
  target: string
  detail: string
  at: number
}
type History = {
  username: string
  reports: { id: string; reporter: string; reason: string; note: string; status: string; at: number }[]
  flags: { id: string; gameId: string; band: string; score: number; reasons: string[]; status: string; at: number }[]
  actions: { id: string; kind: string; reason: string; summary: string; status: string; until: string | null; at: number; moderator: string }[]
  live: { kind: string; reason: string } | null
}
type Restriction = {
  restriction: { id: string; kind: string; reason: string; until: string | null; message: string } | null
  appeal: { id: string; status: string; body: string; note: string | null } | null
  moderator: boolean
}
type Tab = 'flags' | 'reports' | 'appeals' | 'audit'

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


/**
 * The banner a muted or restricted account sees. It says what is blocked, why
 * and until when, and offers one appeal per action.
 */
export function ModerationBanner(props: {
  restrictionSelf?: { restriction: Restriction['restriction']; appeal: Restriction['appeal'] } | null
  onReload?: () => Promise<void>
} = {}) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = props.onReload ?? (async () => {})
  const restriction = props.restrictionSelf?.restriction ?? null
  const appeal = props.restrictionSelf?.appeal ?? null
  if (!restriction) return null

  const send = async () => {
    setBusy(true)
    setError('')
    try {
      const body = await api<{ notice: string }>('/moderation/appeals', {
        actionId: restriction.id,
        body: text,
      })
      setNotice(body.notice)
      setOpen(false)
      setText('')
      await load()
    } catch (err) {
      setError((err as Error).message || t('moderation.err'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="moderation-banner" role="status">
        <ShieldAlert size={16} />
        <span>
          {t('moderation.bannerLine', {
            what:
              restriction.kind === 'mute'
                ? t('moderation.blockMute')
                : t('moderation.blockRestrict'),
            until: restriction.until ? t('moderation.until', { when: restriction.until }) : '',
            reason: restriction.reason,
          })}
        </span>
        {appeal ? (
          <span className="moderation-banner-state">
            {t('moderation.appealState', { state: appeal.status === 'open' ? t('moderation.appealOpenState') : appeal.status === 'lifted' ? t('moderation.accepted') : t('moderation.rejected') })}
          </span>
        ) : (
          <button className="moderation-banner-button" onClick={() => setOpen(true)}>
            {t('moderation.appeal')}
          </button>
        )}
        {notice && <span className="moderation-banner-state">{notice}</span>}
      </div>
      {open && (
        <div className="moderation-backdrop" role="dialog" aria-label={t('moderation.appeal')}>
          <div className="moderation-dialog">
            <header>
              <h2>{t('moderation.appealTitle')}</h2>
              <button
                className="icon-button"
                aria-label={t('moderation.closeAppeal')}
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </header>
            <p>{t('moderation.appealIntro')}</p>
            <textarea
              aria-label={t('moderation.appealText')}
              rows={4}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={t('moderation.appealPh')}
            />
            {error && <p className="moderation-error">{error}</p>}
            <div className="moderation-actions">
              <button className="primary-button" disabled={busy} onClick={() => void send()}>
                {busy ? t('moderation.sending') : t('moderation.sendAppeal')}
              </button>
              <button className="secondary-button" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/** The moderator page: flags, reports and cases, appeals and the audit log. */
export function ModerationPanel() {
  const { t, language } = useLang()
  const when = (at: number) => `${formatDate(at, language, { month: 'short', day: 'numeric' })} ${formatTime(at, language)}`
  const [tab, setTab] = useState<Tab>('flags')
  const [flags, setFlags] = useState<Flag[]>([])
  const [band, setBand] = useState('')
  const [days, setDays] = useState(30)
  const [reports, setReports] = useState<Report[]>([])
  const [cases, setCases] = useState<CaseRow[]>([])
  const [appeals, setAppeals] = useState<Appeal[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [selected, setSelected] = useState<Flag | null>(null)
  const [flagGame, setFlagGame] = useState<{ moves: string[]; times: number[] | null } | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [history, setHistory] = useState<History | null>(null)
  const [note, setNote] = useState('')
  const [kind, setKind] = useState('warn')
  const [hours, setHours] = useState(24)
  const [daysBlock, setDaysBlock] = useState(3)
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadFlags = useCallback(async () => {
    const query = new URLSearchParams()
    if (band) query.set('band', band)
    query.set('days', String(days))
    const body = await api<{ flags: Flag[] }>(`/moderation/flags?${query}`)
    setFlags(body.flags)
  }, [band, days])

  const loadQueue = useCallback(async () => {
    const body = await api<{
      reports: Report[]
      cases: CaseRow[]
      appeals: Appeal[]
    }>('/moderation/queue')
    setReports(body.reports)
    setCases(body.cases)
    setAppeals(body.appeals)
  }, [])

  const loadAudit = useCallback(async () => {
    const body = await api<{ entries: AuditRow[] }>('/moderation/audit')
    setAudit(body.entries)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      await Promise.all([loadFlags(), loadQueue(), loadAudit()])
      setError('')
    } catch (err) {
      setError((err as Error).message || t('moderation.err'))
    } finally {
      setLoading(false)
    }
  }, [loadFlags, loadQueue, loadAudit])

  useEffect(() => {
    void load()
  }, [load])

  const openFlag = async (flag: Flag) => {
    setSelected(flag)
    setFlagGame(null)
    setNote('')
    try {
      const body = await api<{ game: { moves: string[]; times: number[] | null } | null }>(
        `/moderation/flags/${flag.id}`,
      )
      setFlagGame(body.game)
    } catch {
      setFlagGame(null)
    }
  }

  const dismiss = async () => {
    if (!selected) return
    setBusy('dismiss')
    setError('')
    try {
      const body = await api<{ notice: string }>(`/moderation/flags/${selected.id}/dismiss`, { note })
      setNotice(body.notice)
      setSelected(null)
      await Promise.all([loadFlags(), loadQueue(), loadAudit()])
    } catch (err) {
      setError((err as Error).message || t('moderation.err'))
    } finally {
      setBusy('')
    }
  }

  const openCase = async () => {
    if (!selected) return
    setBusy('case')
    setError('')
    try {
      const body = await api<{ notice: string }>(`/moderation/flags/${selected.id}/case`, { note })
      setNotice(body.notice)
      await Promise.all([loadFlags(), loadQueue(), loadAudit()])
      setTab('reports')
    } catch (err) {
      setError((err as Error).message || t('moderation.err'))
    } finally {
      setBusy('')
    }
  }

  const openReport = async (row: Report) => {
    setReport(row)
    setHistory(null)
    try {
      const body = await api<{ target: History }>(`/moderation/reports/${row.id}`)
      setHistory(body.target)
    } catch {
      setHistory(null)
    }
  }

  const apply = async () => {
    if (!report) return
    setBusy('apply')
    setError('')
    try {
      const body = await api<{ notice: string }>('/moderation/actions', {
        username: report.target,
        kind,
        hours,
        days: daysBlock,
        reason,
        reportId: report.id,
      })
      setNotice(body.notice)
      setReason('')
      setReport(null)
      await Promise.all([loadQueue(), loadAudit()])
    } catch (err) {
      setError((err as Error).message || t('moderation.err'))
    } finally {
      setBusy('')
    }
  }

  const decide = async (appeal: Appeal, accept: boolean) => {
    setBusy(appeal.id)
    setError('')
    try {
      const body = await api<{ notice: string }>(`/moderation/appeals/${appeal.id}/decide`, {
        accept,
        note: accept ? 'Accepted' : 'Rejected',
      })
      setNotice(body.notice)
      await Promise.all([loadQueue(), loadAudit()])
    } catch (err) {
      setError((err as Error).message || t('moderation.err'))
    } finally {
      setBusy('')
    }
  }

  if (loading)
    return (
      <div className="moderation-page">
        <p className="moderation-empty">
          <LoaderCircle className="spin" size={16} /> {t('moderation.loadingQueue')}
        </p>
      </div>
    )

  return (
    <div className="moderation-page">
      <section className="moderation-intro">
        <div>
          <span className="moderation-eyebrow">{t('moderation.eyebrow')}</span>
          <h2>{t('moderation.title')}</h2>
          <p>{t('moderation.intro')}</p>
        </div>
        <span className="moderation-mark" aria-hidden="true">
          <ShieldAlert size={24} />
        </span>
      </section>

      {error && (
        <div className="moderation-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <p className="moderation-notice" role="status">
          <Check size={14} /> {notice}
        </p>
      )}

      <nav className="moderation-tabs" aria-label={t('moderation.sections')}>
        {(['flags', 'reports', 'appeals', 'audit'] as Tab[]).map((name) => (
          <button
            key={name}
            className={tab === name ? 'selected' : ''}
            onClick={() => setTab(name)}
          >
            {name === 'flags'
              ? t('moderation.tabFlags', { n: flags.length })
              : name === 'reports'
                ? t('moderation.tabReports', { n: reports.filter((row) => row.status === 'open').length })
                : name === 'appeals'
                  ? t('moderation.tabAppeals', { n: appeals.filter((row) => row.status === 'open').length })
                  : t('moderation.audit')}
          </button>
        ))}
      </nav>

      {tab === 'flags' && (
        <section className="moderation-card">
          <div className="moderation-filters">
            <label>
              {t('moderation.band')}
              <select value={band} onChange={(event) => setBand(event.target.value)}>
                <option value="">{t('moderation.all')}</option>
                <option value="watch">{t('band.watch')}</option>
                <option value="high">{t('band.high')}</option>
              </select>
            </label>
            <label>
              {t('moderation.daysWord')}
              <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
                <option value={7}>7</option>
                <option value={30}>30</option>
                <option value={90}>90</option>
              </select>
            </label>
          </div>
          {flags.length === 0 ? (
            <p className="moderation-empty">{t('moderation.noFlags')}</p>
          ) : (
            <ul className="moderation-list">
              {flags.map((flag) => (
                <li key={flag.id}>
                  <button className="moderation-row" onClick={() => void openFlag(flag)}>
                    <span className={`moderation-band ${flag.band}`}>{t('band.' + flag.band)}</span>
                    <span className="moderation-row-main">
                      <strong>
                        @{flag.username} · {flag.score}/100
                      </strong>
                      <small>{flag.reasons[0] ?? t('moderation.flaggedGame')}</small>
                    </span>
                    <span className="moderation-row-side">{when(flag.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {selected && (
            <div className="moderation-detail">
              <header>
                <h3>
                  {t('moderation.flagFor', { name: selected.username })}{' '}
                  <span className={`moderation-band ${selected.band}`}>{t('band.' + selected.band)}</span>
                </h3>
                <button className="icon-button" aria-label={t('moderation.closeFlag')} onClick={() => setSelected(null)}>
                  <X size={16} />
                </button>
              </header>
              <p className="moderation-hint">{t('moderation.signalLine', { n: selected.score })}</p>
              <ul>
                {selected.reasons.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {flagGame && (
                <p className="moderation-game">
                  {t('moderation.movesLine', { n: flagGame.moves.length })}
                  {flagGame.times
                    ? t('moderation.timesLine', { a: Math.min(...flagGame.times), b: Math.max(...flagGame.times) })
                    : t('moderation.noTimes')}
                </p>
              )}
              <textarea
                aria-label={t('moderation.flagNote')}
                rows={2}
                placeholder={t('moderation.notePh')}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <div className="moderation-actions">
                <button
                  className="secondary-button"
                  disabled={busy !== ''}
                  onClick={() => void dismiss()}
                >
                  {busy === 'dismiss' ? t('moderation.saving') : t('moderation.dismissNote')}
                </button>
                <button
                  className="primary-button"
                  disabled={busy !== ''}
                  onClick={() => void openCase()}
                >
                  {busy === 'case' ? t('moderation.opening') : t('moderation.openCase')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'reports' && (
        <section className="moderation-card">
          {cases.length > 0 && (
            <p className="moderation-hint">
              {t('moderation.openCases', { n: cases.filter((row) => row.status === 'open').length })}
            </p>
          )}
          {reports.length === 0 ? (
            <p className="moderation-empty">{t('moderation.noReports')}</p>
          ) : (
            <ul className="moderation-list">
              {reports.map((row) => (
                <li key={row.id}>
                  <button className="moderation-row" onClick={() => void openReport(row)}>
                    <span className={`moderation-band ${row.status === 'open' ? 'watch' : 'low'}`}>
                      {row.reason}
                    </span>
                    <span className="moderation-row-main">
                      <strong>
                        {t('moderation.reportedBy', { target: row.target, reporter: row.reporter })}
                      </strong>
                      <small>{row.note || t('moderation.noNote')}</small>
                    </span>
                    <span className="moderation-row-side">{t('moderation.ageHours', { n: row.ageHours })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {report && (
            <div className="moderation-detail">
              <header>
                <h3>
                  {t('moderation.caseFor', { name: report.target })}
                </h3>
                <button className="icon-button" aria-label={t('moderation.closeCase')} onClick={() => setReport(null)}>
                  <X size={16} />
                </button>
              </header>
              <p>
                <strong>@{report.reporter}</strong> · {report.reason}: {report.note || t('moderation.noNote')}
              </p>
              {history && (
                <>
                  <p className="moderation-hint">
                    {t('moderation.historyLine', { r: history.reports.length, f: history.flags.length, a: history.actions.length })}
                    {history.live ? t('moderation.liveLine', { kind: t('action.' + history.live.kind), reason: history.live.reason }) : ''}
                  </p>
                  <ul>
                    {history.actions.slice(0, 5).map((action) => (
                      <li key={action.id}>
                        {t('moderation.liveSummary', { summary: action.summary, status: action.status })}
                        {action.until ? ` until ${action.until}` : ''} · {action.reason}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="moderation-form">
                <label>
                  {t('moderation.actionWord')}
                  <select value={kind} onChange={(event) => setKind(event.target.value)}>
                    <option value="warn">{t('moderation.actionWarn')}</option>
                    <option value="mute">{t('moderation.actionMute')}</option>
                    <option value="restrict">{t('moderation.actionRestrict')}</option>
                    <option value="close">{t('moderation.actionClose')}</option>
                  </select>
                </label>
                {kind === 'mute' && (
                  <label>
                    {t('moderation.hoursWord')}
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={hours}
                      onChange={(event) => setHours(Number(event.target.value))}
                    />
                  </label>
                )}
                {kind === 'restrict' && (
                  <label>
                    {t('moderation.daysWord')}
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={daysBlock}
                      onChange={(event) => setDaysBlock(Number(event.target.value))}
                    />
                  </label>
                )}
                <label className="moderation-wide">
                  {t('moderation.reasonWord')}
                  <input
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder={t('moderation.reasonPh')}
                  />
                </label>
              </div>
              <div className="moderation-actions">
                <button
                  className="primary-button"
                  disabled={busy !== '' || reason.trim().length < 3}
                  onClick={() => void apply()}
                >
                  {busy === 'apply' ? t('moderation.saving') : t('moderation.saveBtn2')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'appeals' && (
        <section className="moderation-card">
          {appeals.length === 0 ? (
            <p className="moderation-empty">{t('moderation.noAppeals')}</p>
          ) : (
            <ul className="moderation-list">
              {appeals.map((appeal) => (
                <li key={appeal.id} className="moderation-appeal">
                  <div>
                    <strong>@{appeal.username}</strong> · {appeal.status} ·{' '}
                    {when(appeal.createdAt)}
                  </div>
                  <p>{appeal.body}</p>
                  {appeal.status === 'open' && (
                    <div className="moderation-actions">
                      <button
                        className="primary-button"
                        disabled={busy !== ''}
                        onClick={() => void decide(appeal, true)}
                      >
                        {t('moderation.acceptLift')}
                      </button>
                      <button
                        className="secondary-button"
                        disabled={busy !== ''}
                        onClick={() => void decide(appeal, false)}
                      >
                        {t('moderation.rejectBtn')}
                      </button>
                    </div>
                  )}
                  {appeal.note && <p className="moderation-hint">{t('moderation.noteWord', { note: appeal.note })}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'audit' && (
        <section className="moderation-card">
          {audit.length === 0 ? (
            <p className="moderation-empty">{t('moderation.noEntries')}</p>
          ) : (
            <ul className="moderation-list">
              {audit.map((row) => (
                <li key={row.id} className="moderation-audit-row">
                  <span className="moderation-audit-action">{row.action}</span>
                  <span className="moderation-row-main">
                    <strong>
                      {row.actor} → {row.target}
                    </strong>
                    <small>{row.detail}</small>
                  </span>
                  <span className="moderation-row-side">{when(row.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
