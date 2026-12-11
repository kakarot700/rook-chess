import { X } from 'lucide-react'
import { POOLS, type Pool } from '../shared/rating'
import { useLang } from './i18n'
import './leaderboard.css'

export type LeaderRow = {
  rank: number
  name: string
  rating: number
  games: number
}

export function LeaderboardPanel({
  rows,
  pool,
  loading,
  onPool,
  onClose,
}: {
  rows: LeaderRow[]
  pool: Pool
  loading: boolean
  onPool: (pool: Pool) => void
  onClose: () => void
}) {
  const { t } = useLang()
  return (
    <div className="lb-panel">
      <div className="lb-heading">
        <div>
          <span className="lb-eyebrow">{t('leaderboard.eyebrow')}</span>
          <h2>Leaderboard</h2>
        </div>
        <button
          className="icon-button"
          aria-label={t('leaderboard.close')}
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      <div className="lb-tabs" role="tablist" aria-label={t('leaderboard.pool')}>
        {POOLS.map((entry) => (
          <button
            key={entry}
            role="tab"
            aria-selected={entry === pool}
            className={entry === pool ? 'chosen' : ''}
            onClick={() => onPool(entry)}
          >
            {t('pool.' + entry)}
          </button>
        ))}
      </div>
      {loading ? (
        <p className="lb-empty">{t('leaderboard.loading')}</p>
      ) : rows.length ? (
        <ol className="lb-list">
          {rows.map((row) => (
            <li key={`${row.rank}-${row.name}`}>
              <span className="lb-rank">{row.rank}</span>
              <strong>{row.name}</strong>
              <span className="lb-games">{t('lb.gamesUnit', { n: row.games })}</span>
              <span className="lb-rating">{row.rating}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="lb-empty">
          {t('lb.emptyLine', {
            pool: t('pool.' + pool).toLowerCase(),
            hint: pool === 'daily' ? t('leaderboard.emptyDaily') : t('leaderboard.emptyOther'),
          })}
        </p>
      )}
      <p className="lb-note">{t('leaderboard.settledNote')}</p>
      <p className="lb-note">
        {t('lb.glicko')}
      </p>
    </div>
  )
}
