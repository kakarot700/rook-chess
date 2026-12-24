import {
  appThemeScheme,
  resolveAppTheme,
  type AppThemeId,
} from '../shared/theme'

// The picked app theme is applied to the document root as data-app-theme="id".
// CSS variables in styles.css carry every colour, so one attribute repaints
// the whole app and "system" follows the phone setting.
export function applyAppTheme(theme: AppThemeId): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.appTheme = resolveAppTheme(theme)
  root.style.colorScheme = appThemeScheme(theme)
}

/** Call onChange when the phone switches between light and dark. */
export function watchSystemAppTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
