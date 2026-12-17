// Native accounts: the app's own sign-up and password sign-in, stored in D1.
// This exists because genuine Freebuff OAuth values are not set for this
// deployment, so the Freebuff button was dead. Passwords are hashed with
// PBKDF2 (SHA-256, Web Crypto) with a per-account salt; the raw password is
// never stored. A signed-in account uses the same stable subject shape the
// rest of the app already expects (`u:<sub>` rating/profile keys), with
// sub = `acct:<account id>`, so ratings, language and progress follow the
// player across devices.
import type { Hono } from 'hono'
import { setCookie, deleteCookie } from 'hono/cookie'
import type { Player } from '../shared/game'
import { normalizeUsername, usernameProblem } from '../shared/profile'

export const ACCOUNTS_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, username_lower TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL, pass_hash TEXT NOT NULL, salt TEXT NOT NULL, iterations INTEGER NOT NULL DEFAULT 100000, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS account_sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS account_sessions_account ON account_sessions(account_id, expires_at)',
]

const encoder = new TextEncoder()

async function digest(text: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(text)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}

function randomHex(bytes = 32) {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(bytes)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}

async function deriveKey(password: string, saltHex: string, iterations: number) {
  const salt = Uint8Array.from(
    saltHex.match(/.{2}/g)?.map((pair) => parseInt(pair, 16)) ?? [],
  )
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    256,
  )
  return Array.from(new Uint8Array(bits), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

function sameText(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

export function accountCookieName(appOrigin: string) {
  return appOrigin.startsWith('https:') ? '__Host-rook-acct' : 'rook-acct-local'
}

function setAccountCookie(
  c: { res: Response },
  appOrigin: string,
  token: string,
) {
  setCookie(c as never, accountCookieName(appOrigin), token, {
    httpOnly: true,
    secure: appOrigin.startsWith('https:'),
    sameSite: 'Lax',
    path: '/',
    maxAge: 30 * 86400,
  })
}

export function clearAccountCookie(c: never, appOrigin: string) {
  deleteCookie(c, accountCookieName(appOrigin), {
    secure: appOrigin.startsWith('https:'),
    sameSite: 'Lax',
    path: '/',
  })
}

type AccountRow = {
  id: string
  username: string
  username_lower: string
  display_name: string
  pass_hash: string
  salt: string
  iterations: number
  created_at: number
  updated_at: number
}

export async function accountForToken(
  db: D1Database,
  token: string | undefined,
): Promise<AccountRow | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null
  const row = await db
    .prepare(
      'SELECT a.* FROM account_sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?',
    )
    .bind(await digest(token), Date.now())
    .first<AccountRow>()
  return row ?? null
}

export function playerForAccount(account: AccountRow, guest: Player): Player {
  return {
    ...guest,
    id: account.id,
    name: account.display_name,
    sub: `acct:${account.id}`,
  }
}

async function newSession(
  db: D1Database,
  accountId: string,
) {
  const token = randomHex(32)
  await db
    .prepare(
      'INSERT INTO account_sessions (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    )
    .bind(
      await digest(token),
      accountId,
      Date.now() + 30 * 86400000,
      Date.now(),
    )
    .run()
  return token
}

function validPassword(password: unknown): password is string {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    password.length <= 200
  )
}

export function registerAccountRoutes(app: Hono<any>) {
  app.post('/api/auth/signup', async (c) => {
    const db = c.env.DB as D1Database
    const body = (await c.req.json().catch(() => ({}))) as {
      username?: unknown
      password?: unknown
      displayName?: unknown
    }
    const username = normalizeUsername(
      typeof body.username === 'string' ? body.username : '',
    )
    const problem = usernameProblem(username)
    if (problem) return c.json({ error: problem }, 400)
    if (!validPassword(body.password))
      return c.json(
        { error: 'Choose a password of at least 8 characters.' },
        400,
      )
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 40)
        : username
    const lower = username.toLowerCase()
    const taken = await db
      .prepare('SELECT id FROM accounts WHERE username_lower = ?')
      .bind(lower)
      .first()
    if (taken) return c.json({ error: 'That username is taken.' }, 409)
    const id = crypto.randomUUID()
    const salt = randomHex(16)
    const iterations = 100000
    const passHash = await deriveKey(body.password, salt, iterations)
    const now = Date.now()
    try {
      await db
        .prepare(
          'INSERT INTO accounts (id, username, username_lower, display_name, pass_hash, salt, iterations, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(id, username, lower, displayName, passHash, salt, iterations, now, now)
        .run()
    } catch {
      return c.json({ error: 'That username is taken.' }, 409)
    }
    const token = await newSession(db, id)
    setAccountCookie(c, c.env.APP_ORIGIN, token)
    return c.json(
      {
        signedIn: true,
        name: displayName,
        username,
        sub: `acct:${id}`,
      },
      201,
    )
  })

  app.post('/api/auth/signin', async (c) => {
    const db = c.env.DB as D1Database
    const body = (await c.req.json().catch(() => ({}))) as {
      username?: unknown
      password?: unknown
    }
    const username = normalizeUsername(
      typeof body.username === 'string' ? body.username : '',
    )
    if (usernameProblem(username) || typeof body.password !== 'string')
      return c.json({ error: 'Check your username and password.' }, 401)
    const account = await db
      .prepare('SELECT * FROM accounts WHERE username_lower = ?')
      .bind(username.toLowerCase())
      .first<AccountRow>()
    // Run a derivation either way so timing does not reveal account names.
    const salt = account?.salt ?? '00'.repeat(16)
    const iterations = account?.iterations ?? 100000
    const candidate = await deriveKey(body.password, salt, iterations)
    if (!account || !sameText(candidate, account.pass_hash))
      return c.json({ error: 'Check your username and password.' }, 401)
    const token = await newSession(db, account.id)
    setAccountCookie(c, c.env.APP_ORIGIN, token)
    return c.json({
      signedIn: true,
      name: account.display_name,
      username: account.username,
      sub: `acct:${account.id}`,
    })
  })

  app.post('/api/auth/signout', async (c) => {
    const db = c.env.DB as D1Database
    const { getCookie } = await import('hono/cookie')
    const token = getCookie(c, accountCookieName(c.env.APP_ORIGIN))
    if (token && /^[a-f0-9]{64}$/.test(token))
      await db
        .prepare('DELETE FROM account_sessions WHERE token_hash = ?')
        .bind(await digest(token))
        .run()
        .catch(() => {})
    deleteCookie(c, accountCookieName(c.env.APP_ORIGIN), {
      secure: c.env.APP_ORIGIN.startsWith('https:'),
      sameSite: 'Lax',
      path: '/',
    })
    return c.json({ signedIn: false })
  })
}
