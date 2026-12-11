// Lazy chunk: pt extra translation tables (loaded on demand, never on first screen).
import { PT_EXTRA } from './i18n-extra'
import { PT_EXTRA2 } from './i18n-extra2'
import { PT_EXTRA3 } from './i18n-extra3'
import { PT_EXTRA4 } from './i18n-extra4'
import { PT_EXTRA5 } from './i18n-extra5'
import { PT_EXTRA6 } from './i18n-extra6'
import { PT_EXTRA7 } from './i18n-extra7'
export const table = { ...PT_EXTRA, ...PT_EXTRA2, ...PT_EXTRA3, ...PT_EXTRA4, ...PT_EXTRA5, ...PT_EXTRA6, ...PT_EXTRA7 }
