// Small React wrapper around the shared translation layer: one provider, one
// hook, the saved choice, and the <html lang dir> update.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  createTranslator,
  guestLanguage,
  isLanguageCode,
  isRtl,
  missingKeys,
  resolveLanguage,
  saveGuestLanguage,
  type LanguageChoice,
  type LanguageCode,
  type TranslationKey,
} from '../shared/i18n'
import { registerExtraTranslations } from '../shared/i18n'

// Heavy extra translation tables load after first paint, one chunk per
// language, so the first screen stays small. English falls back meanwhile.
const loadedLangs = new Set<string>()
export function loadExtrasFor(code: LanguageCode) {
  if (loadedLangs.has(code)) return Promise.resolve()
  loadedLangs.add(code)
  const load = {
    en: () => import('../shared/i18n-loader-en'),
    hi: () => import('../shared/i18n-loader-hi'),
    es: () => import('../shared/i18n-loader-es'),
    pt: () => import('../shared/i18n-loader-pt'),
    fr: () => import('../shared/i18n-loader-fr'),
    ar: () => import('../shared/i18n-loader-ar'),
    he: () => import('../shared/i18n-loader-he'),
  }[code]
  return load().then((m) => registerExtraTranslations({ [code]: m.table }))
    .catch(() => { loadedLangs.delete(code) })
}

type LanguageValue = {
  language: LanguageCode
  choice: LanguageChoice
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
  partly: boolean
  signedIn: boolean
  setChoice: (choice: LanguageChoice) => Promise<void>
  saving: boolean
}

const LanguageContext = createContext<LanguageValue | null>(null)

function browserTags() {
  if (typeof navigator === 'undefined') return []
  const list = navigator.languages?.length ? navigator.languages : [navigator.language]
  return list.filter(Boolean) as string[]
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<LanguageChoice>(() =>
    guestLanguage(typeof localStorage === 'undefined' ? null : localStorage),
  )
  const [signedIn, setSignedIn] = useState(false)
  const [saving, setSaving] = useState(false)

  // A saved account choice wins over the browser copy, so the language follows
  // the player to a new device.
  useEffect(() => {
    let live = true
    void fetch('/api/language', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const body = payload as { choice?: LanguageChoice; stored?: boolean; signedIn?: boolean } | null
        if (!live || !body) return
        setSignedIn(!!body.signedIn)
        if (body.stored && body.choice) setChoiceState(body.choice)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const language = resolveLanguage(choice, browserTags())
  useEffect(() => { const id = setTimeout(() => { void loadExtrasFor(language) }, 400); return () => clearTimeout(id) }, [language])
  const translator = useMemo(() => createTranslator(language), [language])

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.lang = language
    document.documentElement.dir = isRtl(language) ? 'rtl' : 'ltr'
  }, [language])

  const setChoice = useCallback(
    async (next: LanguageChoice) => {
      setChoiceState(next)
      if (!isLanguageCode(next) && next !== 'auto') return
      if (!signedIn) {
        saveGuestLanguage(typeof localStorage === 'undefined' ? null : localStorage, next)
        return
      }
      setSaving(true)
      try {
        const response = await fetch('/api/language', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language: next }),
        })
        if (response.ok) saveGuestLanguage(typeof localStorage === 'undefined' ? null : localStorage, next)
      } catch {
        // The choice stays for this visit; the next save tries again.
      } finally {
        setSaving(false)
      }
    },
    [signedIn],
  )

  const value = useMemo<LanguageValue>(
    () => ({
      language,
      choice,
      t: translator.t,
      partly: missingKeys(language).length > 0,
      signedIn,
      setChoice,
      saving,
    }),
    [language, choice, translator, signedIn, setChoice, saving],
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLang(): LanguageValue {
  const value = useContext(LanguageContext)
  if (value) return value
  // A panel rendered outside the provider still gets English, never a blank.
  const fallback = createTranslator('en')
  return {
    language: 'en',
    choice: 'en',
    t: fallback.t,
    partly: false,
    signedIn: false,
    setChoice: async () => {},
    saving: false,
  }
}
