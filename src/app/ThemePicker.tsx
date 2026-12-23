import { useEffect, useState } from 'react'
import { X } from "lucide-react"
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
  if (!open && !mounted) return null

  return (
    <div className="theme-picker-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Theme picker"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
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
          <p className="theme-picker-hint">Choose light or dark, or follow your phone.</p>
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

        <section className="theme-picker-preview" aria-label="LÅ…Ù”ÁÉ•Ù¥•Üˆø(€€€€€€€€€€ñ ÐùAÉ•Ù¥•Üð½ Ðø(€€€€€€€€€€ñ‘¥Ø±…ÍÍ9…µ”ô‰Ñ¡•µ”µÁ¥­•ÈµÁÉ•Ù¥•Üµ‰½àˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÍ9…µ”ô‰Ñ¡•µ”µÁ¥­•Èµµ¥¹¤µ‰½…Éˆ…É¥„µ¡¥‘‘•¸ô‰ÑÉÕ”ˆø(€€€€€€€€€€€€€íÉÉ…ä¹™É½´¡ì±•¹Ñ è€ØÐô¤¹µ…À ¡|°¤¤€ôøì(€€€€€€€€€€€€€€€½¹ÍÐÈ€ô5…Ñ ¹™±½½È¡¤€¼€à¤(€€€€€€€€€€€€€€€½¹ÍÐŒ€ô¤€”€à(€€€€€€€€€€€€€€€½¹ÍÐ‘…É¬€ô€¡È€¬Œ¤€”€È€ôôô€Ä(€€€€€€€€€€€€€€€É•ÑÕÉ¸€ (€€€€€€€€€€€€€€€€€€ñ‘¥Ø(€€€€€€€€€€€€€€€€€€€­•äõí¥ô(€€€€€€€€€€€€€€€€€€€±…ÍÍ9…µ”õí‘…É¬€ü€µ¥¹¤µÍÅÕ…É”‘…É¬œ€è€µ¥¹¤µÍÅÕ…É”±¥¡Ðô(€€€€€€€€€€€€€€€€€€¼ø(€€€€€€€€€€€€€€€€€¤(€€€€€€€€€€€€€ô¥ô(€€€€€€€€€€€€ð½‘¥Øø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÍ9…µ”ô‰Ñ¡•µ”µÁ¥­•ÈµÍ…µÁ±”ˆø(€€€€€€€€€€€€€€ñ‰ÕÑÑ½¸±…ÍÍ9…µ”ô‰ÁÉ¥µ…Éäµ‰ÕÑÑ½¸ˆÑåÁ”ô‰‰ÕÑÑ½¸ˆùM…µÁ±”‰ÕÑÑ½¸ð½‰ÕÑÑ½¸ø(€€€€€€€€€€€€€€ñ‰ÕÑÑ½¸±…ÍÍ9…µ”ô‰Í•½¹‘…Éäµ‰ÕÑÑ½¸ˆÑåÁ”ô‰‰ÕÑÑ½¸ˆùM•½¹‘…Éäð½‰ÕÑÑ½¸ø(€€€€€€€€€€€€€€ñÀùM…µÁ±”Ñ•áÐ¥¸Ñ¡”Á¥­•Ñ¡•µ”¸ð½Àø(€€€€€€€€€€€€ð½‘¥Øø(€€€€€€€€€€ð½‘¥Øø(€€€€€€€€ð½Í•Ñ¥½¸ø((€€€€€€€í½¹M…Ù”€˜˜€ (€€€€€€€€€€ñ‘¥Ø±…ÍÍ9…µ”ô‰Ñ¡•µ”µÁ¥­•Èµ…Ñ¥½¹Ìˆø(€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€±…ÍÍ9…µ”ô‰ÁÉ¥µ…Éäµ‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€‘¥Í…‰±•õíÍ…Ù¥¹ô(€€€€€€€€€€€€€½¹±¥¬õì ¤€ôøÙ½¥½¹M…Ù” ¥ô(€€€€€€€€€€€€ø(€€€€€€€€€€€€€íÍ…Ù¥¹œ€ü€M…Ù•¥¹œ¸¸¸œ€è€M…Ù”ô(€€€€€€€€€€€€ð½‰ÕÑÑ½¸ø(€€€€€€€€€€€€ñ‰ÕÑÑ½¸±…ÍÍ9…µ”ô‰Í•½¹‘…Éäµ‰ÕÑÑ½¸ˆÑåÁ”ô‰‰ÕÑÑ½¸ˆ½¹±¥¬õí½¹±½Í•ôø(€€€€€€€€€€€€€±½Í”(€€€€€€€€€€€€ð½‰ÕÑÑ½¸ø(€€€€€€€€€€ð½‘¥Øø(€€€€€€€€¥ô(€€€€€€ð½‘¥Øø(€€€€€€ð½‘¥Øø(€€€€¤)ô(