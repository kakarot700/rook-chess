import { useEffect, useState } from 'react'
import { LoaderCircle, Play, ShieldCheck, SkipForward, Swords } from 'lucide-react'
import type { PublicGame } from '../shared/game'
import { POOLS, type Pool } from '../shared/rating'
import { useLang } from './i18n'
import './calibration.css'

type CalibrationView = {
  pool: Pool
  progress: { played: number; total: number; control: string; done: boolean; pool: Pool } | null
  rating: { rating: number; deviation: number; games: number } | null
  band: { low: number; high: number } | null
  provisional: boolean
  claimRequired: boolean
  lichess: { provider: string; username: string; linkedAt: number } | null
}
type StartResponse = {
  game: PublicGame & { bot: { id: string; name: string; rating: number } | null }
  progress: { played: number; total: number; control: string; done: boolean; pool: Pool }
  bot: { id: string; name: string; rating: number }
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
  if (!response.ok) throw new Error(body.error || 'Request failed.')
  return body as T
}

export function CalibrationPanel({
  onOpenGame,
}: {
  onOpenGame: (next: PublicGame) => void
}) {
  const { t } = useLang()
  const [pool, setPool] = useState<Pool>('blitz')
  const [view, setView] = useState<CalibrationView | null>(null)
  const [control, setControl] = useState('5+0')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const load = async (nextPool: Pool) => {
    setError('')
    try {
      const data = await api<CalibrationView>(`/calibration?pool=${nextPool}`)
      setView(data)
      if (data.progress?.control) setControl(data.progress.control)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load placement.')
    }
  }
  useEffect(() => {
    void load(pool)
  }, [pool])

  const start = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      await api('/calibration/start', { pool, control })
      await load(pool)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start placement.')
    } finally { setBusy(false) }
  }
  const playNext = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const data = await api<StartResponse>('/calibration/game', { pool, color: 'random' })
      onOpenGame(data.game)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start the game.')
    } finally { setBusy(false) }
  }
  const skip = async (band: number) => {
    setBusy(true); setError(''); setMessage('')
    try {
      await api('/calibration/skip', { pool, band })
      await load(pool)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not set the band.')
    } finally { setBusy(false) }
  }
  const lichess = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const data = await api<{ url: string }>('/lichess/auth', {})
      if (data.url) window.location.href = data.url
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('settings.lichessDown'))
    } finally { setBusy(false) }
  }

  const progress = view?.progress
  const done = !!progress?.done
  return (
    <section className="calibration-panel">
      <header>
        <span className="calibration-eyebrow">{t('panel.calibration')}</span>
        <h2>{t('calibration.title')}</h2>
        <p>{t('calibration.intro')}</p>
      </header>
      <div className="calibration-pool" role="tablist" aria-label={t('profile.pool')}>
        {(['bullet', 'blitz', 'rapid'] as Pool[]).map((entry) => (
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

      {view?.claimRequired && <p className="calibration-note">{t('calibration.needSignIn')}</p>}
      {view?.rating && (
        <p className="calibration-now">
          {t('calibration.yourRating', { rating: view.rating.rating })}
          {view.provisional && view.band
            ? ` · ${t('calibration.yourBand', { low: view.band.low, high: view.band.high })} · ${t('profile.findingLevel')}`
            : ''}
        </p>
      )}
      {progress && (
        <p className="calibration-progress" aria-live="polite">
          {t('calibration.progress', { n: progress.played, total: progress.total })}
          {' · '}
          {progress.control}
        </p>
      )}
      {done && view?.rating && (
        <p className="calibration-done">
          {t('calibration.done', { rating: view.rating.rating, rd: view.rating.deviation })}
        </p>
      )}

      {!view?.claimRequired && (
        <>
          <label className="calibration-control">
            {t('calibration.control')}
            <select value={control} onChange={(event) => setControl(event.target.value)} disabled={!!progress && progress.played > 0 && !done}>
              {['3+2', '5+0', '10+0'].map((entry) => (
                <option key={entry} value={entry}>{entry}</option>
              ))}
            </select>
          </label>
          {!progress ? (
            <button type="button" className="primary-button" onClick={start} disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={18} /> : <Play size={18} />}
              {t('calibration.start')}
            </button>
          ) : done ? (
            <button type="button" onClick={start} disabled={busy}>
              <Swords size={18} /> {t('calibration.again')}
            </button>
          ) : (
            <button type="button" className="primary-button" onClick={playNext} disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={18} /> : <Play size={18} />}
              {progress.played > 0 ? t('calibration.resume') : t('calibration.nextGame')}
            </button>
          )}
          <button type="button" className="primary-button" onClick={playNext} disabled={busy || !progress || done}>
            <Swords size={18} /> {t('calibration.nextGame')}
          </button>

          <div className="calibration-skip">
            <h3>{t('calibration.skipTitle')}</h3>
            <p>{t('calibration.skipNote')}</p>
            <div className="calibration-bands">
              {[800, 1200, 1500, 1800, 2100].map((band) => (
                <button key={band} type="button" onClick={() => skip(band)} disabled={busy}>
                  <SkipForward size={15} /> {t('calibration.skip', { band })}
                </button>
              ))}
            </div>
          </div>

          <div className="calibration-lichess">
            <h3>{t('calibration.lichessTitle')}</h3>
            <p>{t('calibration.lichessNote')}</p>
            {view?.lichess ? (
              <p><ShieldCheck size={16} /> {t('settings.lichessLinked', { username: view.lichess.username })} · {t('profile.checkedByLichess')}</p>
            ) : (
              <button type="button" onClick={lichess} disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />}
                {t('calibration.lichessButton')}
              </button>
            )}
          </div>
        </>
      )}

      {message && <p className="calibration-note">{message}</p>}
      {error && <p className="calibration-error" role="alert">{error}</p>}
      <span className="hidden-pools">{POOLS.join(',')}</span>
    </section>
  )
}
