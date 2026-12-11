// Full translation tables (all extra files). Tests and the worker import this
// so coverage checks see every key. The player bundle never imports it
// statically: src/app/i18n.tsx loads the extras per language with dynamic
// import() so first load ships only the base tables in src/shared/i18n.ts.
import { EN_EXTRA, ES_EXTRA, FR_EXTRA, HI_EXTRA, PT_EXTRA } from './i18n-extra'
import { EN_EXTRA2, ES_EXTRA2, FR_EXTRA2, HI_EXTRA2, PT_EXTRA2 } from './i18n-extra2'
import { EN_EXTRA3, ES_EXTRA3, FR_EXTRA3, HI_EXTRA3, PT_EXTRA3 } from './i18n-extra3'
import { EN_EXTRA4, ES_EXTRA4, FR_EXTRA4, HI_EXTRA4, PT_EXTRA4 } from './i18n-extra4'
import { EN_EXTRA5, ES_EXTRA5, FR_EXTRA5, HI_EXTRA5, PT_EXTRA5 } from './i18n-extra5'
import { AR_EXTRA6, EN_EXTRA6, ES_EXTRA6, FR_EXTRA6, HE_EXTRA6, HI_EXTRA6, PT_EXTRA6 } from './i18n-extra6'
import { AR_EXTRA7, EN_EXTRA7, ES_EXTRA7, FR_EXTRA7, HE_EXTRA7, HI_EXTRA7, PT_EXTRA7 } from './i18n-extra7'
import { EN, registerExtraTranslations, type LanguageCode } from './i18n'

export const FULL_EN: Record<string,string> = { ...EN, ...EN_EXTRA, ...EN_EXTRA2, ...EN_EXTRA3, ...EN_EXTRA4, ...EN_EXTRA5, ...EN_EXTRA6, ...EN_EXTRA7 }
export const FULL_TABLES: Partial<Record<LanguageCode, Partial<Record<string,string>>>> = {
  en: FULL_EN,
  hi: { ...HI_EXTRA, ...HI_EXTRA2, ...HI_EXTRA3, ...HI_EXTRA4, ...HI_EXTRA5, ...HI_EXTRA6, ...HI_EXTRA7 },
  es: { ...ES_EXTRA, ...ES_EXTRA2, ...ES_EXTRA3, ...ES_EXTRA4, ...ES_EXTRA5, ...ES_EXTRA6, ...ES_EXTRA7 },
  pt: { ...PT_EXTRA, ...PT_EXTRA2, ...PT_EXTRA3, ...PT_EXTRA4, ...PT_EXTRA5, ...PT_EXTRA6, ...PT_EXTRA7 },
  fr: { ...FR_EXTRA, ...FR_EXTRA2, ...FR_EXTRA3, ...FR_EXTRA4, ...FR_EXTRA5, ...FR_EXTRA6, ...FR_EXTRA7 },
  ar: { ...AR_EXTRA6, ...AR_EXTRA7 },
  he: { ...HE_EXTRA6, ...HE_EXTRA7 },
}

/** Register every extra table at once (tests, worker parity checks). */
export function registerAllExtras() { registerExtraTranslations(FULL_TABLES) }

/** Per-language loaders for the client: each is its own chunk. */
export const LOADERS: Record<LanguageCode, () => Promise<Partial<Record<string,string>>>> = {
  en: async () => FULL_EN,
  hi: async () => FULL_TABLES.hi ?? {},
  es: async () => FULL_TABLES.es ?? {},
  pt: async () => FULL_TABLES.pt ?? {},
  fr: async () => FULL_TABLES.fr ?? {},
  ar: async () => FULL_TABLES.ar ?? {},
  he: async () => FULL_TABLES.he ?? {},
}
