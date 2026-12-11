// Lazy chunk: en extra translation tables (loaded on demand, never on first screen).
import { EN_EXTRA } from './i18n-extra'
import { EN_EXTRA2 } from './i18n-extra2'
import { EN_EXTRA3 } from './i18n-extra3'
import { EN_EXTRA4 } from './i18n-extra4'
import { EN_EXTRA5 } from './i18n-extra5'
import { EN_EXTRA6 } from './i18n-extra6'
import { EN_EXTRA7 } from './i18n-extra7'
export const table = { ...EN_EXTRA, ...EN_EXTRA2, ...EN_EXTRA3, ...EN_EXTRA4, ...EN_EXTRA5, ...EN_EXTRA6, ...EN_EXTRA7 }
