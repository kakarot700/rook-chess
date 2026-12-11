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
function createTopic(
  cookie: string,
  title = 'Saturday rapid reports',
  category = 'analysis',
  body = 'Post your games and thoughts here.',
) {
  return api('/api/forums', 'POST', { title, category, body }, cookie)
}
function reply(cookie: string, topicId: string, body: string) {
  return api(`/api/forums/${topicId}/replies`, 'POST', { body }, cookie)
}

describe('Forums', () => {
  test('creates a topic, replies, and the index tracks counts and last activity', async () => {
    const a = await claimedGuest('foruma')
    const b = await claimedGuest('forumb')

    const created = await createTopic(a.cookie)
    expect(created.status).toBe(201)
    const topic = created.body.topic
    expect(topic.title).toBe('Saturday rapid reports')
    expect(topic.category).toBe('analysis')
    expect(topic.author.username).toBe(a.username)
    expect(topic.replyCount).toBe(0)
    expect(topic.canEdit).toBe(true)

    const index = await api('/api/forums', 'GET', undefined, b.cookie)
    expect(index.status).toBe(200)
    expect(index.body.categories).toContain('analysis')
    expect(index.body.topics).toHaveLength(1)
    expect(index.body.topics[0]).toMatchObject({
      id: topic.id,
      title: 'Saturday rapid reports',
      replyCount: 0,
    })
    expect(index.body.topics[0].author.username).toBe(a.username)
    const firstActivity = index.body.topics[0].lastActivityAt

    const filtered = await api(
      '/api/forums?category=openings',
      'GET',
      undefined,
      b.cookie,
    )
    expect(filtered.body.topics).toHaveLength(0)
    const matching = await api(
      '/api/forums?category=analysis',
      'GET',
      undefined,
      b.cookie,
    )
    expect(matching.body.topics).toHaveLength(1)

    const posted = await reply(b.cookie, topic.id, 'Here is my game from round 2.')
    expect(posted.status).toBe(201)
    expect(posted.body.reply.author.username).toBe(b.username)
    expect(posted.body.replyCount).toBe(1)

    const afterIndex = await api('/api/forums', 'GET', undefined, a.cookie)
    expect(afterIndex.body.topics[0].replyCount).toBe(1)
    expect(afterIndex.body.topics[0].lastActivityAt).toBeGreaterThanOrEqual(
      firstActivity,
    )

    const detail = await api(`/api/forums/${topic.id}`, 'GET', undefined, a.cookie)
    expect(detail.body.topic.replyCount).toBe(1)
    expect(detail.body.replies).toHaveLength(1)
    expect(detail.body.replies[0].body).toBe('Here is my game from round 2.')
    expect(detail.body.replies[0].canEdit).toBe(false)
    expect(detail.body.viewer.canReply).toBe(true)

    const senderDetail = await api(
      `/api/forums/${topic.id}`,
      'GET',
      undefined,
      b.cookie,
    )
    expect(senderDetail.body.replies[0].canEdit).toBe(true)

    const notes = await api('/api/notifications', 'GET', undefined, a.cookie)
    const replyNote = notes.body.notifications.find(
      (entry: any) => entry.type === 'forum-reply',
    )
    expect(replyNote).toBeTruthy()
    expect(replyNote.panel).toBe('forums')
    expect(replyNote.summary).toContain('Saturday rapid reports')

    // A reply to your own topic does not notify you.
    await reply(a.cookie, topic.id, 'Thanks for posting.')
    const selfNotes = await api('/api/notifications', 'GET', undefined, a.cookie)
    expect(
      selfNotes.body.notifications.filter(
        (entry: any) => entry.type === 'forum-reply',
      ),
    ).toHaveLength(1)
  })

  test('a blocked player cannot reply until the block is removed', async () => {
    const a = await claimedGuest('blockforum_a')
    const b = await claimedGuest('blockforum_b')
    const topicId = (await createTopic(a.cookie, 'Blocked topic')).body.topic.id
    const bTopicId = (await createTopic(b.cookie, 'Rival topic')).body.topic.id

    expect((await api(`/api/blocks/${b.username}`, 'POST', {}, a.cookie)).status).toBe(200)

    const blockedReply = await reply(b.cookie, topicId, 'Let me reply.')
    expect(blockedReply.status).toBe(403)
    expect(blockedReply.body.error).toContain('blocked')
    const blockedView = await api(
      `/api/forums/${topicId}`,
      'GET',
      undefined,
      b.cookie,
    )
    expect(blockedView.body.viewer.canReply).toBe(false)

    const reverse = await reply(a.cookie, bTopicId, 'Reply to rival topic.')
    expect(reverse.status).toBe(403)
    expect(reverse.body.error).toContain('blocked')

    expect(
      (await api(`/api/blocks/${b.username}/remove`, 'POST', {}, a.cookie)).status,
    ).toBe(200)
    expect((await reply(b.cookie, topicId, 'Thanks for unblocking.')).status).toBe(201)
    expect((await reply(a.cookie, bTopicId, 'Now we can talk.')).status).toBe(201)
  })

  test('only the author can edit or delete a topic or reply', async () => {
    const a = await claimedGuest('authorforum')
    const b = await claimedGuest('otherforum')
    const topicId = (await createTopic(a.cookie, 'Author only')).body.topic.id
    const replyId = (await reply(b.cookie, topicId, 'First reply.')).body.reply.id

    expect(
      (
        await api(
          `/api/forums/${topicId}`,
          'POST',
          { title: 'Hijacked', body: 'Changed by B.' },
          b.cookie,
        )
      ).status,
    ).toBe(403)
    expect(
      (await api(`/api/forums/${topicId}/delete`, 'POST', {}, b.cookie)).status,
    ).toBe(403)
    expect(
      (
        await api(
          `/api/forums/${topicId}/replies/${replyId}`,
          'POST',
          { body: 'Edited by A.' },
          a.cookie,
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await api(
          `/api/forums/${topicId}/replies/${replyId}/delete`,
          'POST',
          {},
          a.cookie,
        )
      ).status,
    ).toBe(403)

    const editedTopic = await api(
      `/api/forums/${topicId}`,
      'POST',
      { title: 'Author only, updated', category: 'clubs', body: 'New body.' },
      a.cookie,
    )
    expect(editedTopic.status).toBe(200)
    expect(editedTopic.body.topic.title).toBe('Author only, updated')
    expect(editedTopic.body.topic.category).toBe('clubs')

    const editedReply = await api(
      `/api/forums/${topicId}/replies/${replyId}`,
      'POST',
      { body: 'Edited by B.' },
      b.cookie,
    )
    expect(editedReply.status).toBe(200)
    expect(editedReply.body.reply.body).toBe('Edited by B.')
    const detail = await api(`/api/forums/${topicId}`, 'GET', undefined, a.cookie)
    expect(detail.body.replies[0].body).toBe('Edited by B.')

    expect(
      (
        await api(
          `/api/forums/${topicId}/replies/${replyId}/delete`,
          'POST',
          {},
          b.cookie,
        )
      ).status,
    ).toBe(200)
    const empty = await api(`/api/forums/${topicId}`, 'GET', undefined, a.cookie)
    expect(empty.body.replies).toHaveLength(0)
    expect(empty.body.topic.replyCount).toBe(0)

    expect(
      (await api(`/api/forums/${topicId}/delete`, 'POST', {}, a.cookie)).status,
    ).toBe(200)
    expect((await api(`/api/forums/${topicId}`, 'GET', undefined, a.cookie)).status).toBe(
      404,
    )
    const finalIndex = await api('/api/forums', 'GET', undefined, a.cookie)
    expect(
      finalIndex.body.topics.some((entry: any) => entry.id === topicId),
    ).toBe(false)
  })

  test('new topics notify followers and validation rejects bad input', async () => {
    const a = await claimedGuest('followforum_a')
    const b = await claimedGuest('followforum_b')
    const c = await claimedGuest('followforum_c')

    await api(`/api/profiles/${a.username}/follow`, 'POST', {}, b.cookie)
    const followed = await api(
      `/api/profiles/${a.username}/follow`,
      'POST',
      {},
      c.cookie,
    )
    expect(followed.body.following).toBe(true)
    await api(`/api/blocks/${c.username}`, 'POST', {}, a.cookie)
    const created = await createTopic(a.cookie, 'Followers hear this')
    expect(created.status).toBe(201)

    const bNotes = await api('/api/notifications', 'GET', undefined, b.cookie)
    const topicNote = bNotes.body.notifications.find(
      (entry: any) => entry.type === 'forum-topic',
    )
    expect(topicNote).toBeTruthy()
    expect(topicNote.panel).toBe('forums')
    const cNotes = await api('/api/notifications', 'GET', undefined, c.cookie)
    expect(
      cNotes.body.notifications.some((entry: any) => entry.type === 'forum-topic'),
    ).toBe(false)

    expect(
      (await api('/api/forums', 'POST', { title: 'ab', body: 'x' }, a.cookie)).status,
    ).toBe(400)
    expect(
      (await api('/api/forums', 'POST', { title: 'Valid title', body: '   ' }, a.cookie))
        .status,
    ).toBe(400)
    expect((await api('/api/forums', 'POST', { title: 'Valid title', body: 'x' })).status).toBe(
      401,
    )
    const defaulted = await api(
      '/api/forums',
      'POST',
      { title: 'No category', body: 'Body here.', category: 'nonsense' },
      a.cookie,
    )
    expect(defaulted.status).toBe(201)
    expect(defaulted.body.topic.category).toBe('general')
    expect((await api('/api/forums/missing-topic', 'GET', undefined, a.cookie)).status).toBe(
      404,
    )
    expect((await reply(a.cookie, 'missing-topic', 'hello')).status).toBe(404)
  })

  test('server search matches title, body and author, with category', async () => {
    const a = await claimedGuest('forumsearch')
    const created = await createTopic(
      a.cookie,
      'Zebra endgame study',
      'analysis',
      'A quiet rook ending with a zebra pattern.',
    )
    expect(created.status).toBe(201)

    const byTitle = await api('/api/forums?q=zebra', 'GET', undefined, a.cookie)
    expect(byTitle.status).toBe(200)
    expect(byTitle.body.query).toBe('zebra')
    expect(byTitle.body.topics.map((t: { id: string }) => t.id)).toContain(created.body.topic.id)

    const byBody = await api('/api/forums?q=rook+ending', 'GET', undefined, a.cookie)
    expect(byBody.body.topics.map((t: { id: string }) => t.id)).toContain(created.body.topic.id)

    const byAuthor = await api(
      `/api/forums?q=${encodeURIComponent(a.username)}`,
      'GET',
      undefined,
      a.cookie,
    )
    expect(byAuthor.body.topics.map((t: { id: string }) => t.id)).toContain(created.body.topic.id)

    const none = await api('/api/forums?q=qqqqnomatch', 'GET', undefined, a.cookie)
    expect(none.body.topics).toHaveLength(0)
    expect(none.body.query).toBe('qqqqnomatch')

    const scoped = await api(
      '/api/forums?q=zebra&category=openings',
      'GET',
      undefined,
      a.cookie,
    )
    expect(scoped.body.topics).toHaveLength(0)
  })
})
