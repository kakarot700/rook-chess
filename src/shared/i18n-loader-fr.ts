// Lazy chunk: fr extra translation tables (loaded on demand, never on first screen).
import { FR_EXTRA } from './i18n-extra'
import { FR_EXTRA2 } from './i18n-extra2'
import { FR_EXTRA3 } from './i18n-extra3'
import { FR_EXTRA4 } from './i18n-extra4'
import { FR_EXTRA5 } from './i18n-extra5'
import { FR_EXTRA6 } from './i18n-extra6'
import { FR_EXTRA7 } from './i18n-extra7'
export const table = { ...FR_EXTRA, ...FR_EXTRA2, ...FR_EXTRA3, ...FR_EXTRA4, ...FR_EXTRA5, ...FR_EXTRA6, ...FR_EXTRA7 }
