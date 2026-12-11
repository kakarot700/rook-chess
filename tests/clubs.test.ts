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

async function guest() {
  const session = await api('/api/session', 'POST', {})
  expect(session.status).toBe(200)
  return session.cookie!
}
async function claimedGuest(username: string) {
  const cookie = await guest()
  const profile = await api(
    '/api/profile',
    'POST',
    {
      username,
      displayName: `Player ${username}`,
      country: 'US',
      avatar: 'violet',
    },
    cookie,
  )
  expect(profile.status).toBe(200)
  return cookie
}
async function createClub(
  cookie: string,
  name: string,
  joinPolicy: 'open' | 'approval' = 'open',
) {
  return api(
    '/api/clubs',
    'POST',
    { name, description: `${name} description`, joinPolicy },
    cookie,
  )
}
function join(cookie: string, slug: string) {
  return api(`/api/clubs/${slug}/join`, 'POST', {}, cookie)
}
function notifications(cookie: string) {
  return api('/api/notifications', 'GET', undefined, cookie)
}

describe('Clubs', () => {
  test('creates a club, joins it and notifies the owner', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const ownerName = `cowner_${suffix}`
    const memberName = `cmember_${suffix}`
    const owner = await claimedGuest(ownerName)
    const member = await claimedGuest(memberName)

    const created = await createClub(owner, `Rook Street ${suffix}`)
    expect(created.status).toBe(201)
    expect(created.body.name).toBe(`Rook Street ${suffix}`)
    expect(created.body.joinPolicy).toBe('open')
    expect(created.body.members).toBe(1)
    expect(created.body.viewer.role).toBe('owner')
    expect(created.body.owner.username).toBe(ownerName)
    expect(created.body.memberList[0].role).toBe('owner')
    const slug = created.body.slug
    expect(slug.startsWith('rook-street')).toBe(true)

    const joined = await join(member, slug)
    expect(joined.status).toBe(201)
    expect(joined.body.status).toBe('active')
    expect(joined.body.club.members).toBe(2)
    expect((await join(member, slug)).status).toBe(409)

    const page = await api(`/api/clubs/${slug}`, 'GET', undefined, owner)
    expect(page.body.memberList).toHaveLength(2)
    expect(page.body.memberList.map((entry: any) => entry.role)).toEqual([
      'owner',
      'member',
    ])

    const inbox = await notifications(owner)
    expect(inbox.body.notifications[0].type).toBe('club-join')
    expect(inbox.body.notifications[0].panel).toBe('clubs')

    const search = await api(`/api/clubs?q=${suffix}`, 'GET', undefined, member)
    expect(search.body.clubs.some((club: any) => club.slug === slug)).toBe(true)
    expect((await createClub(owner, 'x')).status).toBe(400)
  })

  test('handles approval requests, approvals, rejections and cancellations', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const ownerName = `vowner_${suffix}`
    const applicantName = `vapplicant_${suffix}`
    const rejectName = `vreject_${suffix}`
    const cancelName = `vcancel_${suffix}`
    const owner = await claimedGuest(ownerName)
    const applicant = await claimedGuest(applicantName)
    const rejected = await claimedGuest(rejectName)
    const cancelled = await claimedGuest(cancelName)
    const created = await createClub(owner, `Approval ${suffix}`, 'approval')
    const slug = created.body.slug

    const request = await join(applicant, slug)
    expect(request.status).toBe(202)
    expect(request.body.status).toBe('pending')
    expect(request.body.club.viewer.status).toBe('pending')

    const ownerPage = await api(`/api/clubs/${slug}`, 'GET', undefined, owner)
    expect(ownerPage.body.requests).toHaveLength(1)
    expect(ownerPage.body.memberList).toHaveLength(1)
    const memberPage = await api(`/api/clubs/${slug}`, 'GET', undefined, applicant)
    expect(memberPage.body.requests).toHaveLength(0)

    expect(
      (await api(`/api/clubs/${slug}/requests/${applicantName}/approve`, 'POST', {}, applicant)).status,
    ).toBe(403)
    const approved = await api(
      `/api/clubs/${slug}/requests/${applicantName}/approve`,
      'POST',
      {},
      owner,
    )
    expect(approved.status).toBe(200)
    const approvedPage = await api(`/api/clubs/${slug}`, 'GET', undefined, applicant)
    expect(approvedPage.body.viewer.status).toBe('active')
    expect(approvedPage.body.members).toBe(2)
    expect((await notifications(applicant)).body.notifications[0].type).toBe(
      'club-approved',
    )

    await join(rejected, slug)
    expect(
      (await api(`/api/clubs/${slug}/requests/${rejectName}/reject`, 'POST', {}, owner)).status,
    ).toBe(200)
    expect((await notifications(rejected)).body.notifications[0].type).toBe(
      'club-rejected',
    )

    await join(cancelled, slug)
    expect(
      (await api(`/api/clubs/${slug}/request/cancel`, 'POST', {}, cancelled)).status,
    ).toBe(200)
    const finalPage = await api(`/api/clubs/${slug}`, 'GET', undefined, owner)
    expect(finalPage.body.requests).toHaveLength(0)
    expect(finalPage.body.members).toBe(2)
  })

  test('leave and removal protect the owner and respect roles', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const ownerName = `mowner_${suffix}`
    const adminName = `madmin_${suffix}`
    const memberName = `mmember_${suffix}`
    const owner = await claimedGuest(ownerName)
    const admin = await claimedGuest(adminName)
    const member = await claimedGuest(memberName)
    const slug = (await createClub(owner, `Moderation ${suffix}`)).body.slug
    await join(admin, slug)
    await join(member, slug)

    expect((await api(`/api/clubs/${slug}/leave`, 'POST', {}, owner)).status).toBe(400)
    expect(
      (await api(`/api/clubs/${slug}/members/${ownerName}/remove`, 'POST', {}, owner))
        .status,
    ).toBe(403)
    expect(
      (await api(`/api/clubs/${slug}/members/${memberName}/remove`, 'POST', {}, member))
        .status,
    ).toBe(403)

    const promoted = await api(
      `/api/clubs/${slug}/members/${adminName}/role`,
      'POST',
      { role: 'admin' },
      owner,
    )
    expect(promoted.status).toBe(200)
    expect((await notifications(admin)).body.notifications[0].type).toBe(
      'club-role',
    )

    expect(
      (await api(`/api/clubs/${slug}/members/${ownerName}/remove`, 'POST', {}, admin))
        .status,
    ).toBe(403)
    const removed = await api(
      `/api/clubs/${slug}/members/${memberName}/remove`,
      'POST',
      {},
      admin,
    )
    expect(removed.status).toBe(200)
    expect((await api(`/api/clubs/${slug}`, 'GET', undefined, owner)).body.members).toBe(2)

    const transferred = await api(
      `/api/clubs/${slug}/transfer`,
      'POST',
      { username: adminName },
      owner,
    )
    expect(transferred.status).toBe(200)
    const page = await api(`/api/clubs/${slug}`, 'GET', undefined, admin)
    expect(page.body.owner.username).toBe(adminName)
    expect(page.body.viewer.role).toBe('owner')
    expect((await api(`/api/clubs/${slug}/leave`, 'POST', {}, owner)).status).toBe(200)
  })

  test('only owners and admins can moderate, promote or create matches', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const ownerName = `powner_${suffix}`
    const memberName = `pmember_${suffix}`
    const extraName = `pextra_${suffix}`
    const owner = await claimedGuest(ownerName)
    const member = await claimedGuest(memberName)
    const extra = await claimedGuest(extraName)
    const slug = (await createClub(owner, `Permissions ${suffix}`)).body.slug
    const otherSlug = (await createClub(extra, `Opponent ${suffix}`)).body.slug
    await join(member, slug)

    expect(
      (await api(`/api/clubs/${slug}/matches`, 'POST', { opponentSlug: otherSlug, minutes: 5, increment: 0 }, member)).status,
    ).toBe(403)
    expect(
      (await api(`/api/clubs/${slug}/members/${ownerName}/role`, 'POST', { role: 'admin' }, member)).status,
    ).toBe(403)
    expect((await api(`/api/clubs/${slug}/requests/${extraName}/approve`, 'POST', {}, member)).status).toBe(403)

    await api(`/api/clubs/${slug}/members/${memberName}/role`, 'POST', { role: 'admin' }, owner)
    expect(
      (await api(`/api/clubs/${slug}/requests/${extraName}/approve`, 'POST', {}, member)).status,
    ).toBe(404)
    expect(
      (await api(`/api/clubs/${slug}/transfer`, 'POST', { username: memberName }, member)).status,
    ).toBe(403)
  })

  test('members post in the feed and everyone can read it', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const ownerName = `fowner_${suffix}`
    const memberName = `fmember_${suffix}`
    const outsiderName = `foutsider_${suffix}`
    const owner = await claimedGuest(ownerName)
    const member = await claimedGuest(memberName)
    const outsider = await claimedGuest(outsiderName)
    const slug = (await createClub(owner, `Feed ${suffix}`)).body.slug
    await join(member, slug)

    const posted = await api(
      `/api/clubs/${slug}/posts`,
      'POST',
      { body: 'Club night starts at 19:00.' },
      member,
    )
    expect(posted.status).toBe(201)
    expect(posted.body.post.username).toBe(memberName)

    expect(
      (await api(`/api/clubs/${slug}/posts`, 'POST', { body: 'Hi' }, outsider)).status,
    ).toBe(403)
    expect(
      (await api(`/api/clubs/${slug}/posts`, 'POST', { body: '   ' }, owner)).status,
    ).toBe(400)

    const page = await api(`/api/clubs/${slug}`, 'GET', undefined, outsider)
    expect(page.body.posts).toHaveLength(1)
    expect(page.body.posts[0].body).toBe('Club night starts at 19:00.')
    expect(page.body.posts[0].displayName).toBe(`Player ${memberName}`)
  })

  test('club matches appear for both clubs and notify all other members', async () => {
    const suffix = Math.random().toString(36).slice(2, 8)
    const hostOwnerName = `howner_${suffix}`
    const hostMemberName = `hmember_${suffix}`
    const guestOwnerName = `gowner_${suffix}`
    const guestMemberName = `gmember_${suffix}`
    const hostOwner = await claimedGuest(hostOwnerName)
    const hostMember = await claimedGuest(hostMemberName)
    const guestOwner = await claimedGuest(guestOwnerName)
    const guestMember = await claimedGuest(guestMemberName)
    const hostSlug = (await createClub(hostOwner, `Host ${suffix}`)).body.slug
    const guest = await createClub(guestOwner, `Guest ${suffix}`)
    const guestSlug = guest.body.slug
    await join(hostMember, hostSlug)
    await join(guestMember, guestSlug)
    // The opponent owner is also a member of the host club: one notification only.
    await join(guestOwner, hostSlug)

    const invalid = await api(
      `/api/clubs/${hostSlug}/matches`,
      'POST',
      { opponentSlug: hostSlug, minutes: 5, increment: 0 },
      hostOwner,
    )
    expect(invalid.status).toBe(400)
    expect(
      (await api(`/api/clubs/${hostSlug}/matches`, 'POST', { opponentSlug: 'missing-club', minutes: 5, increment: 0 }, hostOwner)).status,
    ).toBe(404)

    const match = await api(
      `/api/clubs/${hostSlug}/matches`,
      'POST',
      { opponentSlug: guestSlug, minutes: 10, increment: 0 },
      hostOwner,
    )
    expect(match.status).toBe(201)
    expect(match.body.match.opponent.slug).toBe(guestSlug)

    const hostPage = await api(`/api/clubs/${hostSlug}`, 'GET', undefined, hostOwner)
    expect(hostPage.body.matches).toHaveLength(1)
    expect(hostPage.body.matches[0].home).toBe(true)
    const guestPage = await api(`/api/clubs/${guestSlug}`, 'GET', undefined, guestOwner)
    expect(guestPage.body.matches).toHaveLength(1)
    expect(guestPage.body.matches[0].home).toBe(false)
    expect(guestPage.body.matches[0].host.name).toBe(`Host ${suffix}`)

    for (const cookie of [hostMember, guestOwner, guestMember]) {
      const inbox = await notifications(cookie)
      const matchNotes = inbox.body.notifications.filter(
        (entry: any) =>
          entry.type === 'club-match' &&
          entry.summary ===
            `Host ${suffix} scheduled a 10 + 0 club match against Guest ${suffix}.`,
      )
      expect(matchNotes).toHaveLength(1)
    }
    const creatorInbox = await notifications(hostOwner)
    expect(
      creatorInbox.body.notifications.some(
        (entry: any) => entry.type === 'club-match',
      ),
    ).toBe(false)
  })
})
