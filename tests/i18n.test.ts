import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'
import {
  EN,
  EN_KEYS,
  LANGUAGES,
  TRANSLATIONS,
  createTranslator,
  formatClock,
  formatDate,
  formatNumber,
  guestLanguage,
  isRtl,
  missingKeys,
  plural,
  resolveLanguage,
  saveGuestLanguage,
  translate,
} from '../src/shared/i18n'
import { registerAllExtras, FULL_EN } from '../src/shared/i18n-full'
registerAllExtras()
// EN is the live table object; extras register into TRANSLATIONS.en by merge in registerExtraTranslations.
Object.assign(EN, FULL_EN)
import { refreshEnKeys } from '../src/shared/i18n'
refreshEnKeys()

class TestStatement {
  constructor(
    private db: Database,
    private sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new TestStatement(this.db, this.sql, params)
  }
  async first<T>() {
    const row = this.db.query(this.sql).get(...this.params)
    return (row as T) ?? null
  }
  async all<T>() {
    return { results: this.db.query(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const result = this.db.query(this.sql).run(...this.params)
    return { meta: { changes: result.changes } }
  }
}
class TestD1 {
  db = new Database(':memory:')
  prepare(sql: string) {
    return new TestStatement(this.db, sql)
  }
  async batch(statements: TestStatement[]) {
    return Promise.all(statements.map((statement) => statement.run()))
  }
}

const db = new TestD1()
const env = {
  DB: db as unknown as D1Database,
  APP_ORIGIN: 'http://127.0.0.1:5184',
  ASSETS: { fetch: async () => new Response('<html></html>') },
} as never
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext

async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  cookie?: string,
): Promise<{ status: number; body: any; cookie?: string }> {
  const headers = new Headers({
    origin: 'http://127.0.0.1:5184',
    'sec-fetch-site': 'same-origin',
  })
  if (body !== undefined) headers.set('content-type', 'application/json')
  if (cookie) headers.set('cookie', cookie)
  const response = await app.fetch(
    new Request(`http://127.0.0.1:5184${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    ctx,
  )
  const text = await response.text()
  const setCookie = response.headers.get('set-cookie')
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    cookie: setCookie?.split(';')[0],
  }
}

const SURFACES = ['play', 'puzzles', 'lessons', 'forums', 'upgrade', 'settings', 'repertoire', 'watch', 'explorer', 'analysis'] as const

describe('translation table', () => {
  test('English has a non-empty string for every key', () => {
    expect(EN_KEYS.length).toBeGreaterThan(70)
    for (const key of EN_KEYS) {
      expect(typeof EN[key]).toBe('string')
      expect(EN[key].trim().length).toBeGreaterThan(0)
    }
  })

  test('the six other languages cover every key', () => {
    for (const code of ['hi', 'es', 'pt', 'fr', 'ar', 'he'] as const) {
      expect(missingKeys(code)).toEqual([])
      for (const key of EN_KEYS) {
        expect(TRANSLATIONS[code][key]?.trim().length).toBeGreaterThan(0)
      }
    }
  })

  test('the main surfaces are translated in every language', () => {
    for (const surface of SURFACES) {
      const keys = EN_KEYS.filter(
        (key) => key.endsWith(`.${surface}`) || key.startsWith(`${surface}.`),
      )
      expect(keys.length).toBeGreaterThan(0)
      for (const code of ['hi', 'es', 'pt', 'fr', 'ar', 'he'] as const) {
        for (const key of keys) expect(TRANSLATIONS[code][key]).toBeTruthy()
      }
    }
  })

  test('chess wording differs between languages and is not the English copy', () => {
    expect(translate('hi', 'board.resign')).not.toBe(EN['board.resign'])
    expect(translate('es', 'board.resign')).toBe('Abandonar')
    expect(translate('pt', 'play.rated')).toBe('Partida valendo rating')
    expect(translate('fr', 'play.variant')).toBe('Variante')
    expect(translate('hi', 'board.toMove')).toContain('सफ़ेद')
  })

  test('a missing key falls back to English and is counted', () => {
    const table = TRANSLATIONS.hi
    const saved = table['nav.watch']
    delete table['nav.watch']
    try {
      const translator = createTranslator('hi')
      expect(translator.t('nav.watch')).toBe(EN['nav.watch'])
      expect(translator.missing()).toContain('nav.watch')
      expect(translator.partly).toBe(true)
      expect(translate('hi', 'nav.watch')).toBe('Watch')
    } finally {
      table['nav.watch'] = saved
    }
    const clean = createTranslator('hi')
    expect(clean.t('nav.play')).not.toBe(EN['nav.play'])
    expect(clean.partly).toBe(false)
  })

  test('slots are filled and unknown slots are left alone', () => {
    expect(translate('en', 'nav.play')).toBe('Play')
    expect(
      translate('en', 'board.moves', { name: 'x' }),
    ).toBe('Moves')
  })

  test('plural forms follow the count and the language', () => {
    expect(plural(1, { one: 'move', other: 'moves' })).toBe('move')
    expect(plural(2, { one: 'move', other: 'moves' })).toBe('moves')
    expect(plural(0, { one: 'move', other: 'moves' })).toBe('moves')
    expect(plural(1, { one: 'coup', other: 'coups' }, 'fr')).toBe('coup')
    expect(plural(5, { one: 'coup', other: 'coups' }, 'fr')).toBe('coups')
  })

  test('dates, numbers and clocks follow the language', () => {
    expect(formatNumber(1234.5, 'hi')).not.toBe('1234.5')
    expect(formatDate(Date.UTC(2026, 11, 10), 'fr')).toMatch(/10/)
    expect(formatClock(65_000)).toBe('1:05')
    expect(formatClock(3_725_000)).toBe('1:02:05')
    expect(formatClock(-5)).toBe('0:00')
  })

  test('auto follows the browser language and a saved choice wins', () => {
    expect(resolveLanguage('auto', ['fr-CA', 'en-US'])).toBe('fr')
    expect(resolveLanguage('auto', ['de-DE'])).toBe('en')
    expect(resolveLanguage('pt', ['fr-CA'])).toBe('pt')
    expect(resolveLanguage(null, [])).toBe('en')
  })

  test('a guest choice stays in the browser storage', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }
    expect(guestLanguage(storage)).toBe('auto')
    saveGuestLanguage(storage, 'hi')
    expect(guestLanguage(storage)).toBe('hi')
    expect(guestLanguage(null)).toBe('auto')
    store.set('rook.language', 'klingon')
    expect(guestLanguage(storage)).toBe('auto')
  })

  test('every language lists its own name', () => {
    expect(LANGUAGES.map((language) => language.code)).toEqual([
      'en',
      'hi',
      'es',
      'pt',
      'fr',
      'ar',
      'he',
    ])
    expect(isRtl('ar')).toBe(true)
    expect(isRtl('he')).toBe(true)
    expect(isRtl('en')).toBe(false)
    expect(resolveLanguage('auto', ['ar-EG'])).toBe('ar')
    expect(resolveLanguage('auto', ['he-IL'])).toBe('he')
    expect(translate('ar', 'board.resign')).toContain('استسلم')
    expect(translate('he', 'board.resign')).toContain('כניעה')
    expect(translate('ar', 'repertoire.title')).toContain('ذخيرة')
    expect(translate('he', 'repertoire.title')).toContain('רפרטואר')
    expect(translate('ar', 'watch.chatTitle')).toContain('الدردشة')
    expect(translate('he', 'watch.chatTitle')).toContain('צ׳אט')
    expect(LANGUAGES.find((language) => language.code === 'hi')?.name).toBe('हिन्दी')
  })
})

describe('language route', () => {
  test('a guest can save a language in the account row by player key', async () => {
    const first = await api('/api/session', 'POST', {})
    expect(first.status).toBe(200)
    const cookie = first.cookie!
    const initial = await api('/api/language', 'GET', undefined, cookie)
    expect(initial.status).toBe(200)
    expect(initial.body.choice).toBe('auto')
    expect(initial.body.stored).toBe(false)
    const saved = await api('/api/language', 'POST', { language: 'hi' }, cookie)
    expect(saved.status).toBe(200)
    expect(saved.body.choice).toBe('hi')
    const again = await api('/api/language', 'GET', undefined, cookie)
    expect(again.body.choice).toBe('hi')
    expect(again.body.stored).toBe(true)
  })

  test('a signed-in account keeps the language on the next request', async () => {
    const session = await api('/api/session', 'POST', {})
    const cookie = session.cookie!
    const username = `lang_${Math.random().toString(36).slice(2, 8)}`
    const profile = await api(
      '/api/profile',
      'POST',
      { username, displayName: `Player ${username}`, country: 'IN', avatar: 'rose' },
      cookie,
    )
    expect(profile.status).toBe(200)
    const saved = await api('/api/language', 'POST', { language: 'fr' }, cookie)
    expect(saved.status).toBe(200)
    expect(saved.body.signedIn).toBe(true)
    const read = await api('/api/language', 'GET', undefined, cookie)
    expect(read.body.choice).toBe('fr')
    expect(read.body.language).toBe('fr')
    // A claimed profile keeps its own key, so the row is found by that key.
    const row = db.db
      .query('SELECT language FROM player_languages ORDER BY updated_at DESC')
      .get() as { language: string } | null
    expect(row?.language).toBe('fr')
  })

  test('an unknown language is refused and auto is allowed', async () => {
    const session = await api('/api/session', 'POST', {})
    const cookie = session.cookie!
    const bad = await api('/api/language', 'POST', { language: 'klingon' }, cookie)
    expect(bad.status).toBe(400)
    const auto = await api('/api/language', 'POST', { language: 'auto' }, cookie)
    expect(auto.status).toBe(200)
    expect(auto.body.language).toBe('en')
  })
})
