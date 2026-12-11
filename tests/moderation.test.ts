import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { Chess } from 'chess.js'
import { app } from '../src/worker/index'
import {
  actionEnd,
  blockMessage,
  liveAction,
  validateAction,
  type ModerationAction,
} from '../src/shared/moderation'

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

type ApiResult = { status: number; body: any; cookie?: string }
async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  cookie?: string,
): Promise<ApiResult> {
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
  const parsed = text ? JSON.parse(text) : null
  const setCookie = response.headers.get('set-cookie')
  return { status: response.status, body: parsed, cookie: setCookie?.split(';')[0] }
}
async function guest() {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  return { cookie: session.cookie!, name: session.body.name as string }
}
async function claimed(prefix = 'mod') {
  const player = await guest()
  const username = `${prefix}_${Math.random().toString(36).slice(2, 8)}`
  const profile = await api(
    '/api/profile',
    'POST',
    { username, displayName: `Player ${username}`, country: 'US', avatar: 'sky' },
    player.cookie,
  )
  expect(profile.status).toBe(200)
  return { ...player, username }
}

/** A quick 14-ply game: every move arrives well under one second. */
async function fastGame(white: { cookie: string }, black: { cookie: string }) {
  const created = await api(
    '/api/games',
    'POST',
    { minutes: 5, increment: 0, public: false, color: 'w' },
    white.cookie,
  )
  expect(created.status).toBe(201)
  const id = created.body.id as string
  const joined = await api(`/api/games/${id}/join`, 'POST', {}, black.cookie)
  let revision = joined.body.revision as number
  const chess = new Chess()
  const line = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'd6', 'Nc3', 'Nf6', 'Bg5', 'h6', 'Bh4', 'g5']
  for (let index = 0; index < line.length; index++) {
    const move = chess.move(line[index])
    const played = await api(
      `/api/games/${id}/move`,
      'POST',
      { revision, from: move.from, to: move.to },
      index % 2 === 0 ? white.cookie : black.cookie,
    )
    expect(played.status).toBe(200)
    revision = played.body.revision
  }
  const resigned = await api(
    `/api/games/${id}/resign`,
    'POST',
    { revision },
    white.cookie,
  )
  expect(resigned.status).toBe(200)
  return id
}

describe('moderation rules', () => {
  test('actions validate and end when they should', () => {
    expect(validateAction({ kind: 'mute', hours: 0, reason: 'spam' }).ok).toBe(false)
    expect(validateAction({ kind: 'mute', hours: 2, reason: 'spam' }).ok).toBe(true)
    expect(validateAction({ kind: 'restrict', days: 400, reason: 'x' }).ok).toBe(false)
    expect(validateAction({ kind: 'close', reason: 'No evidence' }).ok).toBe(true)
    expect(validateAction({ kind: 'kick', reason: 'nope' }).ok).toBe(false)
    expect(validateAction({ kind: 'warn', reason: '' }).ok).toBe(false)
    const now = 1_000_000
    expect(actionEnd('mute', 2, null, now)).toBe(now + 2 * 3_600_000)
    expect(actionEnd('restrict', null, 3, now)).toBe(now + 3 * 86_400_000)
    expect(actionEnd('warn', null, null, now)).toBeNull()
  })

  test('only a live mute or restriction counts, and the text says why and until', () => {
    const base: ModerationAction = {
      id: 'a1',
      targetKey: 'g:1',
      targetUsername: 'player',
      kind: 'mute',
      reason: 'spam',
      hours: 2,
      days: null,
      createdAt: 1000,
      expiresAt: 5000,
      status: 'active',
      moderatorUsername: 'mod',
      appealId: null,
    }
    expect(liveAction([base], 2000)?.id).toBe('a1')
    expect(liveAction([base], 6000)).toBeNull()
    expect(liveAction([{ ...base, status: 'lifted' }], 2000)).toBeNull()
    const text = blockMessage(base, 2000)
    expect(text).toContain('cannot post')
    expect(text).toContain('spam')
    expect(text).toContain('appeal')
    expect(blockMessage({ ...base, kind: 'restrict', reason: 'cheating' }, 2000)).toContain(
      'rated game',
    )
  })
})

// The first claimed account to open moderation becomes the moderator. Claim it
// once here so every test below shares the same role holder.
const moderator = await claimed('boss')
const bootstrapped = await api('/api/moderation/queue', 'GET', undefined, moderator.cookie)

describe('moderation on the server', () => {
  test('moderator routes are 403 for everyone else, and the first account gets the role', async () => {
    expect(bootstrapped.status).toBe(200)
    expect(bootstrapped.body.moderator).toBe(moderator.username)
    expect((await api('/api/moderation/me', 'GET', undefined, moderator.cookie)).body.moderator).toBe(
      true,
    )
    const player = await claimed('plain')
    expect((await api('/api/moderation/queue', 'GET', undefined, player.cookie)).status).toBe(403)
    expect(
      (await api('/api/moderation/flags', 'GET', undefined, player.cookie)).status,
    ).toBe(403)
    expect(
      (
        await api(
          '/api/moderation/actions',
          'POST',
          { username: player.username, kind: 'warn', reason: 'not allowed' },
          player.cookie,
        )
      ).status,
    ).toBe(403)
  })

  test('a mute blocks posting and messages, and the banner explains it', async () => {
    const target = await claimed('loud')
    const action = await api(
      '/api/moderation/actions',
      'POST',
      { username: target.username, kind: 'mute', hours: 2, reason: 'Spam in forums' },
      moderator.cookie,
    )
    expect(action.status).toBe(201)
    expect(action.body.action.kind).toBe('mute')
    expect(action.body.action.until).toBeTruthy()

    const post = await api(
      '/api/forums',
      'POST',
      { title: 'Muted post', body: 'This should not land.', category: 'general' },
      target.cookie,
    )
    expect(post.status).toBe(403)
    expect(post.body.error).toContain('cannot post')
    expect(post.body.error).toContain('Spam in forums')
    expect(post.body.error).toContain('appeal')

    const reply = await api(
      '/api/messages/' + moderator.username,
      'POST',
      { body: 'A message that should not land.' },
      target.cookie,
    )
    expect(reply.status).toBe(403)
    expect(reply.body.error).toContain('cannot post')

    const me = await api('/api/moderation/me', 'GET', undefined, target.cookie)
    expect(me.status).toBe(200)
    expect(me.body.restriction.kind).toBe('mute')
    expect(me.body.restriction.message).toContain('Spam in forums')
    expect(me.body.appeal).toBeNull()
  })

  test('a rated restriction blocks a rated game and names the reason', async () => {
    const target = await claimed('ratedout')
    const action = await api(
      '/api/moderation/actions',
      'POST',
      { username: target.username, kind: 'restrict', days: 3, reason: 'Engine use' },
      moderator.cookie,
    )
    expect(action.status).toBe(201)
    const rated = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: false, color: 'w', rated: true },
      target.cookie,
    )
    expect(rated.status).toBe(403)
    expect(rated.body.error).toContain('cannot start a rated game')
    expect(rated.body.error).toContain('Engine use')
    const quick = await api(
      '/api/quickmatch',
      'POST',
      { minutes: 5, increment: 0, rated: true },
      target.cookie,
    )
    expect(quick.status).toBe(403)
    expect(quick.body.error).toContain('cannot start a rated game')
    // A casual game is still allowed.
    const casual = await api(
      '/api/games',
      'POST',
      { minutes: 5, increment: 0, public: false, color: 'w' },
      target.cookie,
    )
    expect(casual.status).toBe(201)
  })

  test('one appeal per action, and an accepted appeal lifts the mute', async () => {
    const target = await claimed('sorry')
    const action = await api(
      '/api/moderation/actions',
      'POST',
      { username: target.username, kind: 'mute', hours: 5, reason: 'Rude messages' },
      moderator.cookie,
    )
    const actionId = action.body.action.id as string
    const first = await api(
      '/api/moderation/appeals',
      'POST',
      { actionId, body: 'I am sorry. I will be polite from now on.' },
      target.cookie,
    )
    expect(first.status).toBe(201)
    const again = await api(
      '/api/moderation/appeals',
      'POST',
      { actionId, body: 'Please look at this a second time.' },
      target.cookie,
    )
    expect(again.status).toBe(400)
    expect(again.body.error).toContain('already have an appeal')

    const queue = await api('/api/moderation/queue', 'GET', undefined, moderator.cookie)
    const appeal = queue.body.appeals.find((entry: any) => entry.actionId === actionId)
    expect(appeal.status).toBe('open')

    const wellBlocked = await api(
      '/api/moderation/appeals/' + appeal.id + '/decide',
      'POST',
      { accept: false },
      moderator.cookie,
    )
    expect(wellBlocked.status).toBe(400)
    const decided = await api(
      '/api/moderation/appeals/' + appeal.id + '/decide',
      'POST',
      { accept: true, note: 'Accepted, keep it polite.' },
      moderator.cookie,
    )
    expect(decided.status).toBe(200)
    expect(decided.body.appeal.status).toBe('accepted')

    const me = await api('/api/moderation/me', 'GET', undefined, target.cookie)
    expect(me.body.restriction).toBeNull()
    const post = await api(
      '/api/forums',
      'POST',
      { title: 'Free again', body: 'This post is allowed now.', category: 'general' },
      target.cookie,
    )
    expect(post.status).toBe(201)
  })

  test('a report can be opened as a case and every action writes an audit row', async () => {
    const target = await claimed('reported')
    const reporter = await claimed('reporter')
    const report = await api(
      '/api/reports',
      'POST',
      { username: target.username, reason: 'cheating', note: 'Suspicious speed' },
      reporter.cookie,
    )
    expect(report.status).toBe(201)
    const detail = await api(
      '/api/moderation/reports/' + report.body.report.id,
      'GET',
      undefined,
      moderator.cookie,
    )
    expect(detail.status).toBe(200)
    expect(detail.body.report.note).toBe('Suspicious speed')
    expect(detail.body.target.reports).toHaveLength(1)

    const warned = await api(
      '/api/moderation/actions',
      'POST',
      {
        username: target.username,
        kind: 'warn',
        reason: 'First warning about speed',
        reportId: report.body.report.id,
      },
      moderator.cookie,
    )
    expect(warned.status).toBe(201)

    const audit = await api('/api/moderation/audit', 'GET', undefined, moderator.cookie)
    const kinds = audit.body.entries.map((entry: any) => entry.action)
    expect(kinds).toContain('warn')
    expect(kinds).toContain('moderator-granted')
    const warnRow = audit.body.entries.find((entry: any) => entry.action === 'warn')
    expect(warnRow.actor).toBe(moderator.username)
    expect(warnRow.target).toBe(target.username)
    expect(warnRow.detail).toContain('First warning')
  })

  test('flags come from real games, list with reasons, and can be dismissed with a note', async () => {
    const white = await claimed('fastwhite')
    const black = await claimed('fastblack')
    const gameId = await fastGame(white, black)

    const flags = await api('/api/moderation/flags', 'GET', undefined, moderator.cookie)
    expect(flags.status).toBe(200)
    expect(flags.body.note).toContain('not proof')
    const flag = flags.body.flags.find((entry: any) => entry.gameId === gameId)
    expect(flag).toBeTruthy()
    expect(['watch', 'high']).toContain(flag.band)
    expect(flag.reasons.length).toBeGreaterThan(0)
    expect(flag.reasons.join(' ')).toContain('timed moves')

    const detail = await api('/api/moderation/flags/' + flag.id, 'GET', undefined, moderator.cookie)
    expect(detail.status).toBe(200)
    expect(detail.body.flag.id).toBe(flag.id)
    expect(detail.body.game.moves.length).toBe(14)
    expect(Array.isArray(detail.body.game.times)).toBe(true)

    const noNote = await api(
      '/api/moderation/flags/' + flag.id + '/dismiss',
      'POST',
      {},
      moderator.cookie,
    )
    expect(noNote.status).toBe(400)
    const dismissed = await api(
      '/api/moderation/flags/' + flag.id + '/dismiss',
      'POST',
      { note: 'Checked the game: the moves were paced.' },
      moderator.cookie,
    )
    expect(dismissed.status).toBe(200)
    const after = await api('/api/moderation/flags?band=watch', 'GET', undefined, moderator.cookie)
    expect(after.body.flags.some((entry: any) => entry.id === flag.id)).toBe(false)

    const caseOpened = await api(
      '/api/moderation/flags/' + flag.id + '/case',
      'POST',
      { note: 'Open a case for review' },
      moderator.cookie,
    )
    expect(caseOpened.status).toBe(201)
    const audit = await api('/api/moderation/audit', 'GET', undefined, moderator.cookie)
    const kinds = audit.body.entries.map((entry: any) => entry.action)
    expect(kinds).toContain('flag-dismissed')
    expect(kinds).toContain('case-opened')
  })
})
