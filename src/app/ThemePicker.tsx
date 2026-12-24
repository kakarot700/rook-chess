import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import {
  BOARD_THEMES,
  PIECE_SETS,
  type Preferences,
} from '../shared/settings'
import { APP_THEMES } from '../shared/theme'
import { Piece } from './Piece'
import './settings.css'

export function ThemePicker({
  open,
  onClose,
  preferences,
  onChange,
  onSave,
  saving,
}: {
  open: boolean
  onClose: () => void
  preferences: Preferences
  onChange: (patch: Partial<Preferences>) => void
  onSave?: () => void
  saving?: boolean
}) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    if (open) setMounted(true)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open && !mounted) return null

  return (
    <div
      className="theme-picker-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Theme picker"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="theme-picker-panel">
        <header className="theme-picker-header">
          <h3>Theme picker</h3>
          <button
            type="button"
            className="theme-picker-close"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <section className="theme-picker-section">
          <h4>App theme</h4>
          <p className="theme-picker-hint">
            Choose light or dark, or follow your phone.
          </p>
          <div className="theme-picker-grid" role="radiogroup" aria-label="App theme">
            <button
              type="button"
              role="radio"
              aria-checked={preferences.appTheme === 'system'}
              className={
                preferences.appTheme === 'system'
                  ? 'theme-picker-chip selected'
                  : 'theme-picker-chip'
              }
              onClick={() => onChange({ appTheme: 'system' })}
            >
              <span className="theme-picker-swatch system" aria-hidden="true" />
              Follow my phone
            </button>
            {APP_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={preferences.appTheme === theme.id}
                className={
                  preferences.appTheme === theme.id
                    ? 'theme-picker-chip selected'
                    : 'theme-picker-chip'
                }
                onClick={() => onChange({ appTheme: theme.id })}
              >
                <span
                  className="theme-picker-swatch"
                  data-scheme={theme.scheme}
                  aria-hidden="true"
                />
                {theme.name}
              </button>
            ))}
          </div>
        </section>

        <section className="theme-picker-section">
          <h4>Board colour</h4>
          <div className="theme-picker-grid" role="radiogroup" aria-label="Board colour">
            {BOARD_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={preferences.theme === theme.id}
                className={
                  preferences.theme === theme.id
                    ? 'theme-picker-chip selected'
                    : 'theme-picker-chip'
                }
                onClick={() => onChange({ theme: theme.id })}
              >
                <span className="theme-picker-swatches" aria-hidden="true">
                  <i style={{ background: theme.light }} />
                  <i style={{ background: theme.dark }} />
                </span>
                {theme.name}
              </button>
            ))}
          </div>
        </section>

        <section className="theme-picker-section">
          <h4>Piece style</h4>
          <div className="theme-picker-grid" role="radiogroup" aria-label="Piece style">
            {PIECE_SETS.map((set) => (
              <button
                key={set.id}
                type="button"
                role="radio"
                aria-checked={preferences.pieces === set.id}
                className={
                  preferences.pieces === set.id
                    ? 'theme-picker-chip selected'
                    : 'theme-picker-chip'
                }
                onClick={() => onChange({ pieces: set.id })}
              >
                <span className="theme-picker-piece" aria-hidden="true">
                  <Piece type="k" color="w" set={set.id} />
                  <Piece type="n" color="b" set={set.id} />
                </span>
                {set.name}
              </button>
            ))}
          </div>
        </section>

        <section className="theme-picker-preview" aria-label="Live preview">
          <h4>Preview</h4>
          <div className="theme-picker-preview-box">
            <div className="theme-picker-mini-board" aria-hidden="true">
              {Array.from({ length: 64 }).map((_, index) => {
                const row = Math.floor(index / 8)
                const column = index % 8
                const dark = (row + column) % 2 === 1
                return (
                  <div
                    key={index}
                    className={dark ? 'mini-square dark' : 'mini-square light'}
                    style={{
                      background: dark
                        ? BOARD_THEMES.find((entry) => entry.id === preferences.theme)
                            ?.dark
                        : BOARD_THEMES.find((entry) => entry.id === preferences.theme)
                            ?.light,
                    }}
                  />
                )
              })}
            </div>
            <div className="theme-picker-sample">
              <button className="primary-button" type="button">
                Sample button
              </button>
              <button className="secondary-button" type="button">
                Secondary
              </button>
              <p>Sample text in the picked theme.</p>
            </div>
          </div>
        </section>

        <div className="theme-picker-actions">
          {onSave && (
            <button
              className="primary-button"
              type="button"
              disabled={saving}
              onClick={() => void onSave()}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          )}
          <button className="secondary-button" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
