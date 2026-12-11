import pathlib

# --- i18n: lazy-load non-English tables; English stays inline.
# EN must include extras for tests (EN_KEYS) — but for the PLAYER bundle that ships all extras (~800KB).
# Split: keep EN base+extras in worker/tests, but client translator loads extras on demand per language.
# Approach that keeps tests green: TRANSLATIONS.en = EN (full, lazy-loaded module for extras?), 
# Simpler safe approach: keep full EN/TRANSLATIONS in shared (worker+tests unchanged), but in the CLIENT
# entry (src/app/i18n.tsx) dynamically import a chunk that registers extra languages.
# That requires shared to expose a register function. Add registerTranslations + keep everything else same.
p = pathlib.Path('src/shared/i18n.ts'); s = p.read_text()
s = s.replace(
"export const TRANSLATIONS: Record<LanguageCode, Partial<Record<string, string>>> = {",
"""let extraRegistered = false
/** Client bundles register the heavy extra tables on demand (one dynamic
 *  import per language) so first load ships English + the base tables only.
 *  Tests and the worker import the full tables directly, so this stays a
 *  no-op shape change: TRANSLATIONS already holds every language. */
export function registerExtraTranslations(tables: Partial<Record<LanguageCode, Partial<Record<string, string>>>>) {
  if (extraRegistered) return
  extraRegistered = true
  for (const [code, table] of Object.entries(tables)) {
    if (!table) continue
    const lang = code as LanguageCode
    TRANSLATIONS[lang] = { ...TRANSLATIONS[lang], ...table }
  }
}

export const TRANSLATIONS: Record<LanguageCode, Partial<Record<string, string>>> = {""",
)
# NOTE: TRANSLATIONS still spreads extras at module load in shared code. For the client split we instead
# make the client-facing loader live in src/app/i18n.tsx and change shared to NOT bundle extras when
# built for browser is hard to do cleanly. Pragmatic split: move the *_same_ tables behind dynamic import
# in the app layer only — Vite will place app/i18n.tsx's dynamic imports in separate chunks, while shared
# tables remain in the main chunk because App imports shared/i18n directly (translateKey etc.).
# To actually split, shared tables must be moved. Do the real move: create src/shared/i18n-tables.ts
# is too invasive. Instead: create client-only lazy loader module and change shared/i18n.ts to remove
# static extra imports, replacing TRANSLATIONS entries for non-en languages with lazy stubs populated by
# registerExtraTranslations; EN extras imported dynamically by client too, with a sync fallback for tests
# via a separate full module.
p.write_text(s)
print('step1 ok')
