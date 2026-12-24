import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, Lock, RotateCcw, Save } from 'lucide-react'
import {
  BOARD_THEMES,
  DEFAULT_PREFERENCES,
  PIECE_SETS,
  isPremiumPieceSet,
  isPremiumTheme,
  type Preferences,
} from '../shared/settings'
import { Piece } from './Piece'
import './settings.css'
import { LanguagePicker } from './LanguagePicker'
import { InstallPrompt } from './InstallPrompt'
import { ThemePicker } from './ThemePicker'
import { applyAppTheme } from './appTheme'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'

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
  if (!response.ok)
    throw new Error(body.error || '')
  return body as T
}

function same(a: Preferences, b: Preferences) {
  return (
    a.theme === b.theme &&
    a.pieces === b.pieces &&
    a.sound === b.sound &&
    a.confirmMoves === b.confirmMoves &&
    a.coordinates === b.coordinates &&
    a.appTheme === b.appTheme
  )
}

function Toggle({
  label,
  hint,
  on,
  disabled,
  onChange,
}: {
  label: string
  hint: string
  on: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  const { t } = useLang()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={on ? 'settings-toggle on' : 'settings-toggle'}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span className="settings-toggle-track">
        <span className="settings-toggle-knob" />
      </span>
      <span className="settings-toggle-copy">
        <strong>{label}</strong>
        <em>{hint}</em>
      </span>
      <span className="settings-toggle-state">{on ? t('settings.onWord') : t('settings.offWord')}</span>
    </button>
  )
}

/** Account-level board and play preferences, stored in D1 by player key. */
export function SettingsPanel({
  onSaved,
  onOpenProfile,
  onOpenUpgrade,
}: {
  onSaved: (preferences: Preferences) => void
  onOpenProfile?: () => void
  onOpenUpgrade?: (reason?: string) => void
}) {
  const { t, language } = useLang()
  const [form, setForm] = useState<Preferences>(DEFAULT_PREFERENCES)
  const [saved, setSaved] = useState<Preferences>(DEFAULT_PREFERENCES)
  const [claimed, setClaimed] = useState(false)
  const [premium, setPremium] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [linked, setLinked] = useState<{ provider: string; username: string } | null>(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const [themePickerOpen, setThemePickerOpen] = useState(false)
  const savedTheme = useRef(DEFAULT_PREFERENCES.appTheme)

  // The picker changes the look the moment a theme is picked. Leaving the
  // panel without saving puts the saved theme back.
  useEffect(() => {
    applyAppTheme(form.appTheme)
  }, [form.appTheme])
  useEffect(() => {
    savedTheme.current = saved.appTheme
  }, [saved.appTheme])
  useEffect(
    () => () => {
      applyAppTheme(savedTheme.current)
    },
    [],
  )

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const body = await api<{
        claimed: boolean
        premium?: boolean
        settings: Preferences
      }>('/settings')
      setForm(body.settings)
      setSaved(body.settings)
      setClaimed(body.claimed)
      try {
        const link = await api<{ linked: { provider: string; username: string } | null }>('/lichess/link')
        setLinked(link.linked)
      } catch { setLinked(null) }
      setPremium(!!body.premium)
      setError('')
    } catch (err) {
      setError((err as Error).message || t('settings.err2'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const change = (patch: Partial<Preferences>) => {
    setForm((current) => ({ ...current, ...patch }))
    setNotice('')
    setError('')
  }

  const save = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const body = await api<{ settings: Preferences }>('/settings', form)
      setForm(body.settings)
      setSaved(body.settings)
      onSaved(body.settings)
      setNotice(t('settings.savedToast'))
    } catch (err) {
      setError((err as Error).message || t('settings.err2'))
    } finally {
      setSaving(false)
    }
  }

  const reset = () => {
    setForm(DEFAULT_PREFERENCES)
    setNotice('')
    setError('')
  }

  if (loading)
    return (
      <div className="settings-page">
        <p className="settings-empty">
          <LoaderCircle className="spin" size={16} /> {t('settings.loadingLine')}
        </p>
      </div>
    )

  return (
    <div className="settings-page">
      <section className="settings-intro">
        <div>
          <span className="settings-eyebrow">{t('settings.eyebrow2')}</span>
          <h2>{t('settings.title2')}</h2>
          <p>{t('settings.intro')}</p>
        </div>
        <span className="settings-mark" aria-hidden="true">
          <Save size={24} />
        </span>
      </section>

      <LanguagePicker />

      <InstallPrompt />

      {!claimed && (
        <div className="settings-guest" role="status">
          <div>
            <strong>{t('settings.guestStrong')}</strong>
            <p>{t('settings.guestLine2')}</p>
          </div>
          {onOpenProfile && (
            <button className="primary-button" onClick={onOpenProfile}>
              {t('settings.openProfile')}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="settings-error" role="alert">
          <span>{error}</span>
          <button className="secondary-button" onClick={() => void load()}>
            {t('settings.reload')}
          </button>
        </div>
      )}
      {notice && (
        <p className="settings-notice" role="status">
          <Check size={14} /> {notice}
        </p>
      )}

      <section className="settings-card">
        <header>
          <h3>App theme</h3>
          <p>Choose the look of the app. Board theme and piece style are below.</p>
        </header>
        <button
          type="button"
          className="primary-button"
          onClick={() => setThemePickerOpen(true)}
        >
          Open theme picker
        </button>
      </section>

      <section className="settings-card">
        <header>
          <h3>{t('settings.boardTheme')}</h3>
          <p>{t('settings.boardThemeSub')}</p>
        </header>
        <div className="settings-themes" role="radiogroup" aria-label={t('settings.boardTheme')}>
          {BOARD_THEMES.map((theme) => {
            const locked = isPremiumTheme(theme.id) && !premium
            return (
              <button
                key={theme.id}
                role="radio"
                aria-checked={form.theme === theme.id}
                aria-label={t('settings.themeAria', { name: translateKey(language, `boardTheme.${theme.id}.name`), locked: locked ? t('settings.goldSuffix') : '' })}
                className={`${
                  form.theme === theme.id ? 'settings-theme selected' : 'settings-theme'
                }${locked ? ' locked' : ''}`}
                onClick={() => {
                  if (locked) {
                    onOpenUpgrade?.(
                      t('settings.royalNote'),
                    )
                    return
                  }
                  change({ theme: theme.id })
                }}
              >
                <span className="settings-swatches" aria-hidden="true">
                  <i style={{ background: theme.light }} />
                  <i style={{ background: theme.dark }} />
                </span>
                <span>{translateKey(language, `boardTheme.${theme.id}.name`)}</span>
                {locked && (
                  <span className="settings-lock">
                    <Lock size={10} /> {t('settings.goldWord')}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      <section className="settings-card">
        <header>
          <h3>{t('settings.pieceSet')}</h3>
          <p>{t('settings.pieceSetSub')}</p>
        </header>
        <div className="settings-pieces" role="radiogroup" aria-label={t('settings.pieceSet')}>
          {PIECE_SETS.map((set) => {
            const locked = isPremiumPieceSet(set.id) && !premium
            return (
              <button
                key={set.id}
                role="radio"
                aria-checked={form.pieces === set.id}
                aria-label={t('settings.pieceAria', { name: translateKey(language, `pieceSet.${set.id}.name`), locked: locked ? t('settings.goldSuffix') : '' })}
                className={`${
                  form.pieces === set.id
                    ? 'settings-piece-card selected'
                    : 'settings-piece-card'
                }${locked ? ' locked' : ''}`}
                onClick={() => {
                  if (locked) {
                    onOpenUpgrade?.(
                      t('settings.marbleNote'),
                    )
                    return
                  }
                  change({ pieces: set.id })
                }}
              >
                <span className="settings-piece-preview" aria-hidden="true">
                  <Piece type="k" color="w" set={set.id} />
                  <Piece type="n" color="b" set={set.id} />
                </span>
                <strong>{translateKey(language, `pieceSet.${set.id}.name`)}</strong>
                <em>{translateKey(language, `pieceSet.${set.id}.note`)}</em>
                {locked && (
                  <span className="settings-lock">
                    <Lock size={10} /> {t('settings.goldOpen')}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      <section className="settings-card">
        <header>
          <h3>{t('settings.playTitle')}</h3>
          <p>{t('settings.playSub')}</p>
        </header>
        <div className="settings-toggles">
          <Toggle
            label={t('settings.moveSounds')}
            hint={t('settings.moveSoundsSub')}
            on={form.sound}
            onChange={(sound) => change({ sound })}
          />
          <Toggle
            label={t('settings.confirmMoves')}
            hint={t('settings.confirmMovesSub')}
            on={form.confirmMoves}
            onChange={(confirmMoves) => change({ confirmMoves })}
          />
          <Toggle
            label={t('settings.coordinates')}
            hint={t('settings.coordinatesSub')}
            on={form.coordinates}
            onChange={(coordinates) => change({ coordinates })}
          />
        </div>
      </section>

      <section className="settings-card">
        <header>
          <h3>{t('settings.linkedTitle')}</h3>
          <p>{t('settings.linkedNote')}</p>
        </header>
        {linked ? (
          <>
            <p>
              <Check size={14} /> {t('settings.lichessLinked', { username: linked.username })} · {t('profile.checkedByLichess')}
            </p>
            <button
              className="secondary-button"
              disabled={linkBusy}
              onClick={async () => {
                setLinkBusy(true)
                try {
                  await api('/lichess/unlink', {})
                  setLinked(null)
                } catch (err) {
                  setError((err as Error).message || t('settings.lichessDown'))
                } finally { setLinkBusy(false) }
              }}
            >
              {linkBusy ? t('settings.lichessBusy') : t('settings.lichessUnlink')}
            </button>
          </>
        ) : (
          <button
            className="primary-button"
            disabled={linkBusy || !claimed}
            onClick={async () => {
              setLinkBusy(true)
              setError('')
              try {
                const body = await api<{ url: string }>('/lichess/auth', {})
                if (body.url) window.location.href = body.url
              } catch (err) {
                setError((err as Error).message || t('settings.lichessDown'))
              } finally { setLinkBusy(false) }
            }}
          >
            {linkBusy ? t('settings.lichessBusy') : t('settings.lichessButton')}
          </button>
        )}
      </section>

      <div className="settings-actions">
        <button
          className="primary-button"
          disabled={!claimed || saving || same(form, saved)}
          onClick={() => void save()}
        >
          {saving ? (
            <>
              <LoaderCircle className="spin" size={14} /> {t('settings.savingWord')}
            </>
          ) : (
            <>
              <Save size={14} /> {same(form, saved) ? t('settings.savedWord') : t('settings.saveBtnWord')}
            </>
          )}
        </button>
        <button className="secondary-button" disabled={saving} onClick={reset}>
          <RotateCcw size={14} /> {t('settings.resetBtn')}
        </button>
        {!claimed && (
          <span className="settings-hint">
            {t('settings.needProfile')}
          </span>
        )}
      </div>

      {themePickerOpen && (
        <ThemePicker
          open={themePickerOpen}
          onClose={() => setThemePickerOpen(false)}
          preferences={form}
          onChange={(patch) => change(patch)}
          onSave={() => {
            void save()
          }}
          saving={saving}
        />
      )}
    </div>
  )
}
