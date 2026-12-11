import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CACHE_NAME,
  OFFLINE_HEADING,
  OFFLINE_LINE,
  OFFLINE_URL,
  PWA_VERSION,
  SHELL_ASSETS,
  cacheable,
  isApi,
} from '../src/shared/pwa'

const root = join(import.meta.dir, '..')

describe('PWA manifest and service worker', () => {
  test('cache name matches the version and the version is bumped', () => {
    expect(PWA_VERSION).toBeGreaterThan(1)
    expect(CACHE_NAME).toBe(`rook-shell-v${PWA_VERSION}`)
  })

  test('public/sw.js agrees with src/shared/pwa.ts', () => {
    const sw = readFileSync(join(root, 'public/sw.js'), 'utf8')
    expect(sw).toContain(`const VERSION = ${PWA_VERSION}`)
    for (const asset of SHELL_ASSETS) {
      expect(sw).toContain(`'${asset}'`)
    }
    expect(sw).toContain("startsWith('rook-shell-')")
    expect(sw).toContain(`const OFFLINE_URL = '${OFFLINE_URL}'`)
  })

  test('manifest is valid and every icon exists', () => {
    const manifest = JSON.parse(
      readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'),
    ) as {
      name: string
      short_name: string
      display: string
      start_url: string
      theme_color: string
      icons: { src: string; sizes: string; purpose?: string }[]
    }
    expect(manifest.name.length).toBeGreaterThan(0)
    expect(manifest.short_name.length).toBeGreaterThan(0)
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
    const sizes = manifest.icons.map((i) => i.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
    for (const icon of manifest.icons) {
      expect(existsSync(join(root, 'public', icon.src))).toBe(true)
    }
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true)
  })

  test('offline page exists with heading and line, and is precached', () => {
    const html = readFileSync(join(root, 'public/offline.html'), 'utf8')
    expect(html).toContain(OFFLINE_HEADING)
    expect(html).toContain(OFFLINE_LINE)
    expect(SHELL_ASSETS).toContain(OFFLINE_URL)
  })

  test('shell assets exist on disk (icons, offline page, engine)', () => {
    for (const asset of SHELL_ASSETS) {
      if (asset === '/' || asset === '/index.html') continue
      expect(existsSync(join(root, 'public', asset)), asset).toBe(true)
    }
  })

  test('API calls are never cacheable', () => {
    expect(isApi('https://example.test/api/games')).toBe(true)
    expect(isApi('https://example.test/')).toBe(false)
    expect(
      cacheable({ url: 'https://example.test/api/games', method: 'GET' }),
    ).toBe(false)
    expect(
      cacheable({ url: 'https://example.test/assets/app.js', method: 'GET' }),
    ).toBe(true)
    expect(
      cacheable({ url: 'https://example.test/assets/app.js', method: 'POST' }),
    ).toBe(false)
  })
})
