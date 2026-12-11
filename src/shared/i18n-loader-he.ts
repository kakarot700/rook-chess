// Lazy chunk: he extra translation tables (loaded on demand, never on first screen).
import { HE_EXTRA6 } from './i18n-extra6'
import { HE_EXTRA7 } from './i18n-extra7'
export const table = { ...HE_EXTRA6, ...HE_EXTRA7 }
