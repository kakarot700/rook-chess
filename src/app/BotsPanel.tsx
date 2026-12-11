import { useEffect, useState } from 'react'
import { ArrowRight, Bot, CircleAlert, LoaderCircle } from 'lucide-react'
import { CONTROLS } from '../shared/game'
import { categoryFor } from '../shared/rating'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'
import { COMPUTER_ELO_MAX, COMPUTER_ELO_MIN } from '../shared/engine-constants'

export type BotRow = {
  id: string
  name: string
  rating: number
  tier: string
  style: string
  blurb: string
  avatar: string
  ratingRange: [number, number]
  uciElo: number
}
export type BotTierRow = { id: string; label: string; note: string }
type BotProfile = {
  bot: BotRow & {
    depth: number
    moveTimeMs: number
    mistakeChance: number
    repertoire: string[]
  }
  record: { games: number; wins: number; draws: number; losses: number; score: number }
  engine: { source: 'stockfish' | 'fallback'; detail: string }
}

/**
 * The bot ladder. The list comes from `GET /api/bots`; starting a game posts
 * to `POST /api/bots/:id/game`, which creates a normal server-side game with
 * the bot in the other seat.
 */
export function BotsPanel({
  bots,
  tiers,
  loading,
  error,
  busy,
  onStart,
  cpuElo,
  onCpuElo,
  onPractice,
  engineSource,
  engineDetail,
}: {
  bots: BotRow[]
  tiers: BotTierRow[]
  loading: boolean
  error: string
  busy: boolean
  onStart: (
    botId: string,
    color: 'w' | 'b' | 'random',
    minutes: number,
    increment: number,
  ) => void
  cpuElo: number
  onCpuElo: (value: number) => void
  onPractice: () => void
  engineSource?: 'stockfish' | 'fallback'
  engineDetail?: string
}) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const [selected, setSelected] = useState('')
  const [color, setColor] = useState<'w' | 'b' | 'random'>('w')
  const [control, setControl] = useState(1)
  const [profile, setProfile] = useState<BotProfile | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const bot = bots.find((entry) => entry.id === selected) ?? null
  useEffect(() => {
    if (!selected) {
      setProfile(null)
      return
    }
    let live = true
    setProfileLoading(true)
    fetch(`/api/bots/${selected}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        if (live) setProfile((body as BotProfile | null) ?? null)
      })
      .catch(() => {
        if (live) setProfile(null)
      })
      .finally(() => {
        if (live) setProfileLoading(false)
      })
    return () => {
      live = false
    }
  }, [selected, busy])
  const { minutes, increment } = CONTROLS[control]
  return (
    <section className="bots-panel" aria-label={t('nav.bots')}>
      <div className="bots-main">
        <div className="panel-heading">
          <h2>{t('bots.title')}</h2>
          <span className="panel-emblem">
            <Bot size={19} />
          </span>
        </div>
        <p className="bots-lead">{t('bots.lead')}</p>
        {error && (
          <div className="bots-error" role="alert">
            <CircleAlert size={15} />
            <span>{error}</span>
          </div>
        )}
        {loading && !bots.length ? (
          <p className="bots-loading">
            <LoaderCircle className="spin" size={15} /> {t('bots.loading')}
          </p>
        ) : (
          tiers.map((tier) => {
            const group = bots.filter((entry) => entry.tier === tier.id)
            if (!group.length) return null
            return (
              <div className="bot-tier" key={tier.id}>
                <div className="bot-tier-head">
                  <span className={`tier-pill ${tier.id}`}>{tk(`botTier.${tier.id}.label`)}</span>
                  <small>{tk(`botTier.${tier.id}.note`)}</small>
                </div>
                {group.map((entry) => (
                  <button
                    key={entry.id}
                    className={`bot-row ${selected === entry.id ? 'chosen' : ''}`}
                    aria-pressed={selected === entry.id}
                    onClick={() =>
                      setSelected(selected === entry.id ? '' : entry.id)
                    }
                  >
                    <span className={`bot-avatar bot-avatar-${entry.avatar}`}>
                      <Bot size={18} />
                    </span>
                    <span className="bot-info">
                      <strong>{tk(`bot.${entry.id}.name`)}</strong>
                      <small>
                        {tk(`bot.${entry.id}.style`)} · {tk(`bot.${entry.id}.blurb`)}
                      </small>
                    </span>
                    <span className="bot-rating">
                      {entry.rating}
                      <small>
                        {entry.ratingRange[0]}–{entry.ratingRange[1]} Elo
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            )
          })
        )}
      </div>
      <aside className="bots-setup">
        <h3>{t('bots.startGame')}</h3>
        {bot ? (
          <div className="bot-profile" aria-label={t('bots.profile', { name: tk(`bot.${bot.id}.name`) })}>
            <div className="bot-choice">
              <span className={`bot-avatar bot-avatar-${bot.avatar}`}>
                <Bot size={18} />
              </span>
              <div>
                <strong>{tk(`bot.${bot.id}.name`)}</strong>
                <small>
                  {t('bots.elo', { rating: bot.rating, style: tk(`bot.${bot.id}.style`) })}
                </small>
              </div>
            </div>
            <p className="bot-profile-blurb">{tk(`bot.${bot.id}.blurb`)}</p>
            {profileLoading ? (
              <p className="bots-loading">
                <LoaderCircle className="spin" size={13} /> {t('bots.loadingProfile')}
              </p>
            ) : profile ? (
              <dl className="bot-stats">
                <div>
                  <dt>{t('bots.ratingRange')}</dt>
                  <dd>
                    {profile.bot.ratingRange[0]}–{profile.bot.ratingRange[1]}
                  </dd>
                </div>
                <div>
                  <dt>{t('bots.gamesAgainst')}</dt>
                  <dd>{profile.record.games}</dd>
                </div>
                <div>
                  <dt>{t('bots.yourScore')}</dt>
                  <dd>
                    {t('bots.scoreLine', {
                      w: profile.record.wins,
                      d: profile.record.draws,
                      l: profile.record.losses,
                    })}
                    {profile.record.games ? ` · ${profile.record.score}%` : ''}
                  </dd>
                </div>
                <div>
                  <dt>{t('bots.level')}</dt>
                  <dd>{t('bots.depthLine', { depth: profile.bot.depth, ms: profile.bot.moveTimeMs })}</dd>
                </div>
              </dl>
            ) : null}
            <p className="bots-engine">
              {t('bots.engine', {
                source:
                  engineSource === 'stockfish'
                    ? t('bots.engineStockfish')
                    : t('bots.engineSite'),
              })}
              {engineDetail ? ` · ${engineDetail}` : ''}
            </p>
          </div>
        ) : (
          <p className="bots-empty">{t('bots.chooseFirst')}</p>
        )}
        <div className="control-label">{t('bots.yourSide')}</div>
        <div className="bots-colour" role="group" aria-label={t('bots.yourSide')}>
          <button
            className={color === 'w' ? 'chosen' : ''}
            aria-pressed={color === 'w'}
            onClick={() => setColor('w')}
          >
            {t('common.white')}
          </button>
          <button
            className={color === 'b' ? 'chosen' : ''}
            aria-pressed={color === 'b'}
            onClick={() => setColor('b')}
          >
            {t('common.black')}
          </button>
          <button
            className={color === 'random' ? 'chosen' : ''}
            aria-pressed={color === 'random'}
            onClick={() => setColor('random')}
          >
            {t('common.random')}
          </button>
        </div>
        <div className="control-label">{t('bots.timeControl')}</div>
        <div className="bots-controls">
          {CONTROLS.map((entry, index) => (
            <button
              key={`${entry.minutes}-${entry.increment}`}
              className={control === index ? 'chosen' : ''}
              aria-pressed={control === index}
              onClick={() => setControl(index)}
            >
              <strong>
                {entry.minutes} + {entry.increment}
              </strong>
              <small>{tk(`pool.${categoryFor(entry.minutes, entry.increment)}`)}</small>
            </button>
          ))}
        </div>
        <button
          className="primary bots-start"
          disabled={!bot || busy}
          onClick={() => bot && onStart(bot.id, color, minutes, increment)}
        >
          {busy ? (
            <LoaderCircle className="spin" size={17} />
          ) : (
            <Bot size={17} />
          )}
          {bot
            ? t('bots.challenge', { name: tk(`bot.${bot.id}.name`) })
            : t('bots.playBot')}
          <ArrowRight size={16} />
        </button>
        <p className="bots-note">{t('bots.note')}</p>
        <div className="computer-settings">
          <label className="control-label" htmlFor="computer-elo">
            {t('bots.offlineStrength')}
            <output>{cpuElo} Elo</output>
          </label>
          <input
            id="computer-elo"
            type="range"
            min={COMPUTER_ELO_MIN}
            max={COMPUTER_ELO_MAX}
            step={10}
            value={cpuElo}
            onChange={(event) => onCpuElo(Number(event.target.value))}
          />
          <button className="text-button practice-button" onClick={onPractice}>
            {t('bots.practiceOffline')} <ArrowRight size={14} />
          </button>
        </div>
      </aside>
    </section>
  )
}
