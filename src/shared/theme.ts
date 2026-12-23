// App-level UI theme (distinct from the chess board colour set). Six concrete
// themes (two light, four dark) plus a "follow the system" option. Stored on
// the account through the settings API and in localStorage for guests.

export type AppThemeScheme = 'light' | 'dark'

export const APP_THEMES = [
  { id: 'paper', name: 'Paper', scheme: 'light' as const },
  { id: 'snow', name: 'Snow', scheme: 'light' as const },
  { id: 'midnight', name: 'Midnight', scheme: 'dark' as const },
  { id: 'forest', name: 'Forest', scheme: 'dark' as const },
  { id: 'slate', name: 'Slate', scheme: 'dark' as const },
  { id: 'obsidian', name: 'Obsidian', scheme: 'dark' as const },
] as const

export type AppThemeId = (typeof APP_THEMES)[number]['id'] | 'system'

export const SYSTEM_APP_THEME: AppThemeId = 'system'

export const DEFAULT_APP_THEME: AppThemeId = 'system'

export const APP_THEME_STORAGE_KEY = 'rook.appTheme'

export function isAppTheme(value: unknown): value is AppThemeId {
  if (value === 'system') return true
  return APP_THEMES.some((theme) => theme.id === value)
}

export function isConcreteAppTheme(value: unknown): value is (typeof APP_THEMES)[number]['id'] {
  return APP_THEMES.some((theme) => theme.id === value)
}

export function appThemeScheme(theme: AppThemeId): AppThemeScheme {
  if (theme === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }
    return 'light'
  }
  return APP_THEMES.find((entry) => entry.id === theme)?.scheme ?? 'light'
}

/** Resolve "system" to a concrete theme id using the OS preference. */
export function resolveAppTheme(theme: AppThemeId): (typeof APP_THEMES)[number]['id'] {
  if (theme !== 'system') return theme as (typeof APP_THEMES)[number]['id']
  const dark =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  // First light/dark theme in the list is the system fallback.
  return dark ? 'midnight' : 'paper'
}

export function normalizeAppTheme(value: unknown): AppThemeId {
  return isAppTheme(value) ? (value as AppThemeId) : DEFAULT_APP_THEME
}

export function readStoredAppTheme(): AppThemeId {
  if (typeof localStorage === 'undefined') return DEFAULT_APP_THEME
  try {
    const raw = localStorage.getItem(APP_THEME_STORAGE_KEY)
    return normalizeAppTheme(raw)
  } catch {
    return DEFAULT_APP_THEME
  }
}

export function writeStoredAppTheme(theme: AppThemeId): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(APP_THEME_STORAGE_KEY, theme)
  } catch {
    // ignore
  }
}
