// One short install line in Settings, shown only when the browser offers to
// add Rook to the home screen. Without an offer it renders nothing.
import { Download } from 'lucide-react'
import { useLang } from './i18n'
import { useInstallPrompt } from './pwa'

export function InstallPrompt() {
  const { t } = useLang()
  const { canInstall, install } = useInstallPrompt()
  if (!canInstall) return null
  return (
    <section className="install-prompt" aria-label={t('pwa.title')}>
      <div>
        <h3>{t('pwa.title')}</h3>
        <p>{t('pwa.hint')}</p>
      </div>
      <button type="button" className="secondary-button" onClick={() => void install()}>
        <Download size={15} aria-hidden="true" /> {t('pwa.install')}
      </button>
    </section>
  )
}
