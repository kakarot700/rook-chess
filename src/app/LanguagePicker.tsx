// Language picker for Settings. The choice goes to the account when signed in
// and to the browser for guests. Auto follows the browser or phone language.
import { Check, LoaderCircle } from 'lucide-react'
import {
  LANGUAGES,
  LANGUAGE_CHOICES,
  type LanguageChoice,
} from '../shared/i18n'
import { useLang } from './i18n'
import './i18n.css'

export function LanguagePicker() {
  const { choice, language, t, partly, signedIn, setChoice, saving } = useLang()

  const label = (value: LanguageChoice) =>
    value === 'auto'
      ? t('settings.auto')
      : (LANGUAGES.find((entry) => entry.code === value)?.name ?? value)

  return (
    <section className="language-picker" aria-label={t('settings.language')}>
      <div className="language-heading">
        <div>
          <h3>{t('settings.language')}</h3>
          <p>{t('settings.languageHint')}</p>
        </div>
        {saving && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
      </div>
      <div className="language-grid" role="radiogroup" aria-label={t('settings.language')}>
        {LANGUAGE_CHOICES.map((value) => (
          <button
            key={value}
            role="radio"
            aria-checked={choice === value}
            className={choice === value ? 'language-choice chosen' : 'language-choice'}
            lang={value === 'auto' ? undefined : value}
            onClick={() => void setChoice(value)}
          >
            <span>{label(value)}</span>
            {value !== 'auto' && (
              <em>
                {LANGUAGES.find((entry) => entry.code === value)?.english}
              </em>
            )}
            {choice === value && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <p className="language-note">
        {partly ? `${t('settings.partly')} · ` : ''}
        {signedIn ? t('settings.accountStored') : t('settings.guestStored')}
        {' · '}
        {language.toUpperCase()}
      </p>
    </section>
  )
}
