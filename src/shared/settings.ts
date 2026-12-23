import {
  DEFAULT_APP_THEME,
  isAppTheme,
  normalizeAppTheme,
  type AppThemeId,
} from './theme'

// Player preferences shared by the worker (validation and storage defaults)
// and the UI (controls and board rendering). Unknown stored values fall back
// to the defaults field by field; a save must be valid or it is refused.

export const BOARD_THEMES = [
  { id: 'green', name: 'Forest', light: '#eae7d5', dark: '#82977b' },
  { id: 'walnut', name: 'Walnut', light: '#ebdfc8', dark: '#af8865' },
  { id: 'slate', name: 'Slate', light: '#e7e9e5', dark: '#80959d' },
  { id: 'midnight', name: 'Midnight', light: '#9aa1b1', dark: '#4c5468' },
  // Paid plans only; the worker refuses it for a Free account.
  { id: 'royal', name: 'Royal Gold', light: '#f3e3bd', dark: '#8a6033', premium: true },
] as const
export const PIECE_SETS = [
  { id: 'classic', name: 'Classic', note: 'Gradient bevel' },
  { id: 'solid', name: 'Solid', note: 'Flat silhouette' },
  { id: 'outline', name: 'Outline', note: 'Ink line art' },
  // Paid plans only; the worker refuses it for a Free account.
  { id: 'marble', name: 'Marble', note: 'Premium stone', premium: true },
] as const
export type ThemeId = (typeof BOARD_THEMES)[number]['id']
export type PieceSetId = (typeof PIECE_SETS)[number]['id']
export type Preferences = {
  theme: ThemeId
  pieces: PieceSetId
  sound: boolean
  confirmMoves: boolean
  coordinates: boolean
  appTheme: AppThemeId
}
export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'green',
  pieces: 'classic',
  sound: true,
  confirmMoves: false,
  coordinates: true,
  appTheme: DEFAULT_APP_THEME,
}
export function isTheme(value: unknown): value is ThemeId {
  return (
    typeof value === 'string' &&
    BOARD_THEMES.some((theme) => theme.id === value)
  )
}
export function isPieceSet(value: unknown): value is PieceSetId {
  return (
    typeof value === 'string' &&
    PIECE_SETS.some((set) => set.id === value)
  )
}

/** The CSS class for a stored theme; the app root carries it. */
export function themeClass(theme: ThemeId) {
  const index = BOARD_THEMES.findIndex((entry) => entry.id === theme)
  return `theme-${index < 0 ? 0 : index}`
}
/** A board or piece option that only a paid plan may use. */
export function isPremiumTheme(theme: ThemeId) {
  return BOARD_THEMES.some((entry) => entry.id === theme && 'premium' in entry)
}
export function isPremiumPieceSet(set: PieceSetId) {
  return PIECE_SETS.some((entry) => entry.id === set && 'premium' in entry)
}
export function themeSwatch(theme: ThemeId) {
  return BOARD_THEMES.find((entry) => entry.id === theme) || BOARD_THEMES[0]
}
/** Stored rows may be older than the current option lists. */
export function normalizeStoredPreferences(raw: {
  theme?: unknown
  pieces?: unknown
  sound?: unknown
  confirmMoves?: unknown
  coordinates?: unknown
  appTheme?: unknown
}): Preferences {
  return {
    theme: isTheme(raw.theme) ? raw.theme : DEFAULT_PREFERENCES.theme,
    pieces: isPieceSet(raw.pieces)
      ? raw.pieces
      : DEFAULT_PREFERENCES.pieces,
    sound:
      typeof raw.sound === 'boolean' ? raw.sound : DEFAULT_PREFERENCES.sound,
    confirmMoves:
      typeof raw.confirmMoves == 'boolean'
        ? raw.confirmMoves
        : DEFAULT_PREFERENCES.confirmMoves,
    coordinates:
      typeof raw.coordinates === 'boolean'
        ? raw.coordinates
        : DEFAULT_PREFERENCES.coordinates,
    appTheme: normalizeAppTheme(raw.appTheme),
  }
}
export type PreferencesResult =
  | { ok: true; preferences: Preferences }
  | { ok: false; error: string }
export function coercePreferences(value: unknown): Preferences {
  if (!value || typeof value !== 'object') return { ...DEFAULT_PREFERENCES }
  return normalizeStoredPreferences(value as Parameters<typeof normalizeStoredPreferences>[0])
}
export function validatePreferences(body: unknown): PreferencesResult {
  if (!body || typeof body !== 'object')
    return { ok: false, error: 'Send the preferences as an object.' }
  const value = body as Record<string, unknown>
  if (!isTheme(value.theme))
    return { ok: false, error: 'Choose a board theme from the list.' }
  if (!isPieceSet(value.pieces))
    return { ok: false, error: 'Choose a piece set from the list.' }
  for (const field of ['sound', 'confirmMoves', 'coordinates'] as const)
    if (typeof value[field] !== 'boolean')
      return { ok: false, error: `Choose on or off for ${field}.` }
  // appTheme is optional on save for backward compatibility; missing means
  // keep the stored/system default.
  const appTheme =
    value.appTheme === undefined
      ? DEFAULT_APP_THEME
      : value.appTheme
  if (!isAppTheme(appTheme))
    return { ok: false, error: 'Choose an app theme from the list.' }
  return {
    ok: true,
    preferences: {
      theme: value.theme,
      pieces: value.pieces,
      sound: value.sound as boolean,
      confirmMoves: value.confirmMoves as boolean,
      coordinates: value.coordinates as boolean,
      appTheme: appTheme as AppThemeId,
    },
  }
}
