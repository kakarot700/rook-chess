import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { app } from '../src/worker/index'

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
  const setCookie = response.headers.get('set-cookie')
  return {
    status: response.status,
    body: await response.json().catch(() => null),
    cookie: setCookie?.split(';')[0],
  }
}
async function claimedGuest(prefix: string) {
  const suffix = Math.random().toString(36).slice(2, 8)
  const username = `${prefix}_${suffix}`
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  const profile = await api(
    '/api/profile',
    'POST',
    {
      username,
      displayName: `Player ${username}`,
      country: 'US',
      avatar: 'violet',
    },
    session.cookie!,
  )
  expect(profile.status).toBe(200)
  return { cookie: session.cookie!, username }
}
function send(cookie: string, to: string, body: string) {
  return api(
    `/api/messages/${encodeURIComponent(to)}`,
    'POST',
    { body },
    cookie,
  )
}
function conversation(cookie: string, withUsername: string) {
  return api(
    `/api/messages/${encodeURIComponent(withUsername)}`,
    'GET',
    undefined,
    cookie,
  )
}

describe('Direct messages', () => {
  test('sends, lists, reads and marks a conversation read', async () => {
    const a = await claimedGuest('msgfrom')
    const b = await claimedGuest('msgto')

    const sent = await send(a.cookie, b.username, 'Hello there.')
    expect(sent.status).toBe(201)
    expect(sent.body.message.body).toBe('Hello there.')
    expect(sent.body.message.mine).toBe(true)

    const inbox = await api('/api/messages', 'GET', undefined, b.cookie)
    expect(inbox.status).toBe(200)
    expect(inbox.body.conversations).toHaveLength(1)
    expect(inbox.body.conversations[0]).toMatchObject({
      username: a.username,
      lastMessage: 'Hello there.',
      fromMe: false,
      unread: 1,
    })
    expect(inbox.body.unread).toBe(1)

    const outbox = await api('/api/messages', 'GET', undefined, a.cookie)
    expect(outbox.body.conversations[0].fromMe).toBe(true)
    expect(outbox.body.conversations[0].unread).toBe(0)

    const thread = await conversation(b.cookie, a.username)
    expect(thread.status).toBe(200)
    expect(thread.body.player.username).toBe(a.username)
    expect(thread.body.messages).toHaveLength(1)
    expect(thread.body.messages[0]).toMatchObject({
      body: 'Hello there.',
      mine: false,
      read: false,
    })
    expect(thread.body.unread).toBe(1)
    expect(thread.body.canSend).toBe(true)

    const read = await api(
      `/api/messages/${a.username}/read`,
      'POST',
      {},
      b.cookie,
    )
    expect(read.status).toBe(200)
    expect(read.body.read).toBe(1)
    const after = await api('/api/messages', 'GET', undefined, b.cookie)
    expect(after.body.unread).toBe(0)
    expect(after.body.conversations[0].unread).toBe(0)

    await send(b.cookie, a.username, 'Hi back.')
    const reply = await conversation(a.cookie, b.username)
    expect(reply.body.messages).toHaveLength(2)
    expect(reply.body.messages[1].body).toBe('Hi back.')
    expect(reply.body.messages[1].mine).toBe(false)
    expect((await api('/api/messages', 'GET', undefined, a.cookie)).body.unread).toBe(1)

    const notes = await api('/api/notifications', 'GET', undefined, b.cookie)
    const messageNote = notes.body.notifications.find(
      (entry: any) => entry.type === 'message',
    )
    expect(messageNote).toBeTruthy()
    expect(messageNote.panel).toBe('messages')
  })

  test('a third player cannot read another conversation', async () => {
    const a = await claimedGuest('msga')
    const b = await claimedGuest('msgb')
    const c = await claimedGuest('msgc')
    await send(a.cookie, b.username, 'Private plan.')

    const cWithB = await conversation(c.cookie, b.username)
    expect(cWithB.status).toBe(200)
    expect(cWithB.body.messages).toHaveLength(0)
    const cWithA = await conversation(c.cookie, a.username)
    expect(cWithA.body.messages).toHaveLength(0)

    // C's own message opens C's thread, not the A-B one.
    expect((await send(c.cookie, b.username, 'Hi from C.')).status).toBe(201)
    const aToB = await conversation(b.cookie, a.username)
    expect(aToB.body.messages).toHaveLength(1)
    expect(aToB.body.messages[0].body).toBe('Private plan.')
    expect((await conversation(b.cookie, c.username)).body.messages[0].body).toBe(
      'Hi from C.',
    )

    expect(
      (await api(`/api/messages/${a.username}`, 'POST', { body: 'x' }, a.cookie))
        .status,
    ).toBe(400)
    expect((await send(a.cookie, b.username, '   ')).status).toBe(400)
    expect((await send(a.cookie, 'missing_player', 'hello')).status).toBe(404)
    expect((await api('/api/messages', 'GET')).status).toBe(401)
  })

  test('blocks stop messages, friend requests, challenges and follows until unblocked', async () => {
    const a = await claimedGuest('blocka')
    const b = await claimedGuest('blockb')

    const blocked = await api(`/api/blocks/${b.username}`, 'POST', {}, a.cookie)
    expect(blocked.status).toBe(200)
    expect(blocked.body.blocked).toBe(true)
    expect((await api(`/api/blocks/${a.username}`, 'POST', {}, a.cookie)).status).toBe(400)
    expect((await api('/api/blocks/missing_player', 'POST', {}, a.cookie)).status).toBe(404)

    const sendError = await send(b.cookie, a.username, 'Let me in.')
    expect(sendError.status).toBe(403)
    expect(sendError.body.error).toContain('blocked')
    expect(sendError.body.error).toContain('cannot send')

    const friend = await api(
      '/api/friends/request',
      'POST',
      { username: a.username },
      b.cookie,
    )
    expect(friend.status).toBe(403)
    const challenge = await api(
      '/api/challenges',
      'POST',
      { username: a.username, minutes: 5, increment: 0, color: 'random' },
      b.cookie,
    )
    expect(challenge.status).toBe(403)
    const follow = await api(
      `/api/profiles/${a.username}/follow`,
      'POST',
      {},
      b.cookie,
    )
    expect(follow.status).toBe(403)

    expect((await send(a.cookie, b.username, 'Blocked on my side.')).status).toBe(403)
    const list = await api('/api/blocks', 'GET', undefined, a.cookie)
    expect(list.body.blocked).toHaveLength(1)
    expect(list.body.blocked[0].username).toBe(b.username)
    expect((await api('/api/blocks', 'GET', undefined, b.cookie)).body.blocked).toHaveLength(0)

    const removed = await api(
      `/api/blocks/${b.username}/remove`,
      'POST',
      {},
      a.cookie,
    )
    expect(removed.status).toBe(200)
    expect(
      (await api(`/api/blocks/${b.username}/remove`, 'POST', {}, a.cookie)).status,
    ).toBe(404)

    expect((await send(b.cookie, a.username, 'Thanks for unblocking.')).status).toBe(201)
    expect(
      (
        await api('/api/friends/request', 'POST', { username: a.username }, b.cookie)
      ).status,
    ).toBe(201)
    expect(
      (
        await api(
          '/api/challenges',
          'POST',
          { username: a.username, minutes: 5, increment: 0, color: 'random' },
          b.cookie,
        )
      ).status,
    ).toBe(201)
    const followAgain = await api(
      `/api/profiles/${a.username}/follow`,
      'POST',
      {},
      b.cookie,
    )
    expect(followAgain.status).toBe(200)
    expect(followAgain.body.following).toBe(true)
  })

  test('reports store a reason and note for the reporter', async () => {
    const a = await claimedGuest('reporta')
    const b = await claimedGuest('reportb')

    const created = await api(
      '/api/reports',
      'POST',
      { username: b.username, reason: 'harassment', note: 'Sent rude messages.' },
      a.cookie,
    )
    expect(created.status).toBe(201)
    expect(created.body.report).toMatchObject({
      target: b.username,
      reason: 'harassment',
      note: 'Sent rude messages.',
      status: 'open',
    })
    expect(
      (
        await api(
          '/api/reports',
          'POST',
          { username: b.username, reason: 'because' },
          a.cookie,
        )
      ).status,
    ).toBe(400)
    expect(
      (await api('/api/reports', 'POST', { username: a.username, reason: 'spam' }, a.cookie))
        .status,
    ).toBe(400)
    expect(
      (await api('/api/reports', 'POST', { username: 'missing_player', reason: 'spam' }, a.cookie))
        .status,
    ).toBe(404)

    const mine = await api('/api/reports', 'GET', undefined, a.cookie)
    expect(mine.body.reports).toHaveLength(1)
    expect(mine.body.reports[0].target).toBe(b.username)
    expect((await api('/api/reports', 'GET', undefined, b.cookie)).body.reports).toHaveLength(0)
  })
})
