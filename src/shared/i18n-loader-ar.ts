// Lazy chunk: ar extra translation tables (loaded on demand, never on first screen).
import { AR_EXTRA6 } from './i18n-extra6'
import { AR_EXTRA7 } from './i18n-extra7'
export const table = { ...AR_EXTRA6, ...AR_EXTRA7 }
