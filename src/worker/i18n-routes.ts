// Language choice per account. Guests keep theirs in the browser; a signed-in
// player keeps theirs in D1 so it follows the account to another device.
import type { Hono } from 'hono'
import type { Player } from '../shared/game'
import {
  isLanguageChoice,
  isLanguageCode,
  LANGUAGES,
  type LanguageChoice,
} from '../shared/i18n'

export const I18N_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS player_languages (player_key TEXT PRIMARY KEY, language TEXT NOT NULL, updated_at INTEGER NOT NULL)',
]

export function languageKey(player: Player) {
  return player.sub ? `u:${player.sub}` : `g:${player.id}`
}

export function languageView(code: string | null | undefined) {
  const choice: LanguageChoice = isLanguageChoice(code) ? code : 'auto'
  return {
    choice,
    language: isLanguageCode(choice) ? choice : 'en',
    languages: LANGUAGES.map((language) => ({
      code: language.code,
      name: language.name,
      english: language.english,
      dir: language.dir,
    })),
  }
}

export function registerI18nRoutes(app: Hono<any>) {
  app.get('/api/language', async (c) => {
    const player = c.get('player') as Player | undefined
    if (!player) return c.json({ error: 'Refresh to join as a guest.' }, 401)
    const db = c.env.DB as D1Database
    const key = languageKey(player)
    const [row, profile] = await Promise.all([
      db
        .prepare('SELECT language FROM player_languages WHERE player_key = ?')
        .bind(key)
        .first<{ language: string }>(),
      db
        .prepare('SELECT player_key FROM player_profiles WHERE player_key = ?')
        .bind(key)
        .first<{ player_key: string }>(),
    ])
    return c.json({
      ...languageView(row?.language),
      stored: !!row,
      signedIn: !!profile,
    })
  })

  app.post('/api/language', async (c) => {
    const player = c.get('player') as Player | undefined
    if (!player) return c.json({ error: 'Refresh to join as a guest.' }, 401)
    const db = c.env.DB as D1Database
    const body = (await c.req.json().catch(() => ({}))) as { language?: unknown }
    if (!isLanguageChoice(body.language))
      return c.json({ error: 'That language is not available yet.' }, 400)
    const choice = body.language
    await db.prepare(
      `INSERT INTO player_languages (player_key, language, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(player_key) DO UPDATE SET language = excluded.language, updated_at = excluded.updated_at`,
    )
      .bind(languageKey(player), choice, Date.now())
      .run()
    const profile = await db
      .prepare('SELECT player_key FROM player_profiles WHERE player_key = ?')
      .bind(languageKey(player))
      .first<{ player_key: string }>()
    return c.json({ ...languageView(choice), stored: true, signedIn: !!profile })
  })
}
