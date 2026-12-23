import { describe, expect, test } from 'bun:test'
import {
  APP_THEMES,
  DEFAULT_APP_THEME,
  isAppTheme,
  normalizeAppTheme,
  resolveAppTheme,
  appThemeScheme,
  readStoredAppTheme,
  writeStoredAppTheme,
  APP_THEME_STORAGE_KEY,
} from '../src/shared/theme'

describe('App theme helpers', () => {
  test('default app theme is system', () => {
    expect(DEFAULT_APP_THEME).toBe('system')
  })

  test('isAppTheme accepts the six themes plus system', () => {
    for (const theme of APP_THEMES) {
      expect(isAppTheme(theme.id)).toBe(true)
    }
    expect(isAppTheme('system')).toBe(true)
    expect(isAppTheme('nope')).toBe(false)
    expect(isAppTheme(null)).toBe(false)
  })

  test('normalizeAppTheme falls back to system for unknown values', () => {
    expect(normalizeAppTheme(undefined)).toBe('system')
    expect(normalizeAppTheme('paper')).toBe('paper')
    expect(normalizeAppTheme('garbage')).toBe('system')
  })

  test('resolveAppTheme maps system to a concrete theme', () => {
    const resolved = resolveAppTheme('system')
    expect(APP_THEMES.some((t) => t.id === resolved)).toBe(true)
    expect(resolveAppTheme('paper')).toBe('paper')
  })

  test('appThemeScheme returns light or dark', () => {
    expect(appThemeScheme('paper')).toBe('light')
    expect(appThemeScheme('midnight')).toBe('dark')
  })

  test('localStorage round trip stores and reads the chosen theme', () => {
    const store = new Map<string, string>()
    const ls = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    } as unknown as Storage
    // @ts-ignore
    globalThis.localStorage = ls
    writeStoredAppTheme('forest')
    expect(store.get(APP_THEME_STORAGE_KEY)).toBe('forest')
    expect(readStoredAppTheme()).toBe('forest')
    // cleanup
    // @ts-ignore
    delete globalThis.localStorage
  })
})
