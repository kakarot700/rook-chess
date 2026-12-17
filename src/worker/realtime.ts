// In-app live socket hub. The old design needed a separate helper worker
// (freebuff-sites-realtime-local) that does not exist in this account, so
// live updates were off. This class lives in the app's own worker instead:
// it mints one-use tickets, upgrades sockets, and fans out game changes.
// Authorization stays in index.ts: the ticket route checks room membership
// before a ticket is ever minted, and publishRealtime is server-only.
// The workers module exists only in the Cloudflare runtime. In local tests
// (bun), fall back to a plain base class so the module still loads; the
// class is only ever instantiated by the runtime.
type DurableObjectBaseType = abstract new (
  ctx: DurableObjectState,
  env: Record<string, unknown>,
) => { ctx: DurableObjectState; env: Record<string, unknown> }
declare const DurableObject: DurableObjectBaseType
// @ts-ignore - the runtimes differ; the bundler resolves this at deploy
const imported: { DurableObject?: DurableObjectBaseType } = await import(
  'cloudflare:workers'
).catch(() => ({}))
const DurableObjectBase: DurableObjectBaseType =
  imported.DurableObject ??
  (class {
    ctx: DurableObjectState
    env: Record<string, unknown>
    constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
      this.ctx = ctx
      this.env = env
    }
  } as DurableObjectBaseType)

const TICKET_MS = 30_000
const SESSION_MS = 300_000
const MAX_CONNECTIONS = 128
const MAX_ROOM_CONNECTIONS = 64
const encoder = new TextEncoder()

async function digest(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(value)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
function randomToken() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const isTicketPath = (path: string) => path === '/.well-known/rook/realtime'

type SocketMeta = {
  room: string
  userId: string
  connectionId: string
  canPublish: boolean
  canPresence: boolean
  expiresAt: number
  data: unknown
}

export class RookRealtime extends DurableObjectBase {
  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS rook_tickets (token TEXT PRIMARY KEY, room TEXT NOT NULL, user_id TEXT NOT NULL, origin TEXT NOT NULL, can_publish INTEGER NOT NULL, can_presence INTEGER NOT NULL, expires_at INTEGER NOT NULL, session_expires_at INTEGER NOT NULL)',
      )
    })
  }

  #sockets(room?: string) {
    const all = room
      ? this.ctx.getWebSockets(room)
      : this.ctx.getWebSockets()
    return all.filter((ws) => ws.readyState === 1)
  }

  #presence(room: string) {
    const members = this.#sockets(room).map((ws) => {
      const meta = ws.deserializeAttachment() as SocketMeta
      return {
        connectionId: meta.connectionId,
        userId: meta.userId,
        data: meta.data,
      }
    })
    const payload = JSON.stringify({ type: 'presence', members })
    for (const ws of this.#sockets(room)) {
      try {
        ws.send(payload)
      } catch {
        try {
          ws.close(1011, 'Delivery failed')
        } catch {}
      }
    }
  }

  #fanout(room: string, value: unknown) {
    const payload = JSON.stringify(value)
    for (const ws of this.#sockets(room)) {
      try {
        ws.send(payload)
      } catch {
        try {
          ws.close(1011, 'Delivery failed')
        } catch {}
      }
    }
  }

  async fetch(request: Request) {
    const url = new URL(request.url)
    const now = Date.now()

    if (request.method === 'POST' && url.pathname === '/ticket') {
      const body = (await request.json().catch(() => null)) as {
        room?: unknown
        userId?: unknown
        origin?: unknown
        publish?: unknown
        presence?: unknown
      } | null
      const room = typeof body?.room === 'string' ? body.room : ''
      const userId = typeof body?.userId === 'string' ? body.userId : ''
      const origin = typeof body?.origin === 'string' ? body.origin : ''
      if (
        !/^[a-z0-9][a-z0-9_:./-]{0,95}$/i.test(room) ||
        !userId ||
        encoder.encode(userId).length > 256 ||
        !origin
      )
        return json({ error: 'invalid_request' }, 400)
      try {
        new URL(origin)
      } catch {
        return json({ error: 'invalid_request' }, 400)
      }
      const raw = randomToken()
      const hashed = await digest(raw)
      this.ctx.storage.sql.exec(
        'DELETE FROM rook_tickets WHERE expires_at <= ?',
        now,
      )
      const count = this.ctx.storage.sql
        .exec('SELECT COUNT(*) AS count FROM rook_tickets')
        .one().count as number
      if (count >= 256) return json({ error: 'too_many_tickets' }, 429)
      const expiresAt = now + TICKET_MS
      const sessionExpiresAt = now + SESSION_MS
      this.ctx.storage.sql.exec(
        'INSERT INTO rook_tickets (token, room, user_id, origin, can_publish, can_presence, expires_at, session_expires_at) VALUES (?,?,?,?,?,?,?,?)',
        hashed,
        room,
        userId,
        origin,
        body?.publish === true ? 1 : 0,
        body?.presence === true ? 1 : 0,
        expiresAt,
        sessionExpiresAt,
      )
      const socketUrl = new URL('/.well-known/rook/realtime', origin)
      socketUrl.protocol = 'wss:'
      socketUrl.searchParams.set('ticket', raw)
      return json({
        ticket: raw,
        expiresAt,
        websocketUrl: socketUrl.href,
      })
    }

    if (request.method === 'POST' && url.pathname === '/publish') {
      const body = (await request.json().catch(() => null)) as {
        room?: unknown
        event?: unknown
        data?: unknown
      } | null
      const room = typeof body?.room === 'string' ? body.room : ''
      if (!room || typeof body?.event !== 'string' || !('data' in (body ?? {})))
        return json({ error: 'invalid_publish' }, 400)
      this.#fanout(room, {
        type: 'broadcast',
        event: body.event,
        data: body.data,
        userId: null,
        connectionId: null,
      })
      return json({ ok: true })
    }

    if (!isTicketPath(url.pathname))
      return json({ error: 'not_found' }, 404)
    if (
      request.method !== 'GET' ||
      request.headers.get('Upgrade')?.toLowerCase() !== 'websocket'
    )
      return json({ error: 'websocket_required' }, 426)

    const raw = url.searchParams.get('ticket') ?? ''
    if (!/^[a-f0-9]{64}$/.test(raw))
      return json({ error: 'invalid_ticket' }, 401)
    const hashed = await digest(raw)
    const saved = this.ctx.storage.sql
      .exec('SELECT * FROM rook_tickets WHERE token = ?', hashed)
      .toArray()[0] as
      | {
          room: string
          user_id: string
          origin: string
          can_publish: number
          can_presence: number
          expires_at: number
          session_expires_at: number
        }
      | undefined
    if (!saved || saved.expires_at <= now)
      return json({ error: 'invalid_ticket' }, 401)
    if (request.headers.get('Origin') !== saved.origin)
      return json({ error: 'origin_denied' }, 403)
    if (
      this.#sockets().length >= MAX_CONNECTIONS ||
      this.#sockets(saved.room).length >= MAX_ROOM_CONNECTIONS
    )
      return json({ error: 'room_capacity' }, 429)

    this.ctx.storage.sql.exec(
      'DELETE FROM rook_tickets WHERE token = ?',
      hashed,
    )
    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    const meta: SocketMeta = {
      room: saved.room,
      userId: saved.user_id,
      connectionId: crypto.randomUUID(),
      canPublish: saved.can_publish === 1,
      canPresence: saved.can_presence === 1,
      expiresAt: saved.session_expires_at,
      data: null,
    }
    server.serializeAttachment(meta)
    this.ctx.acceptWebSocket(server, [saved.room])
    server.send(
      JSON.stringify({
        type: 'ready',
        room: saved.room,
        userId: saved.user_id,
        connectionId: meta.connectionId,
        expiresAt: meta.expiresAt,
        expiresInMs: Math.max(0, meta.expiresAt - Date.now()),
      }),
    )
    this.#presence(saved.room)
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const meta = ws.deserializeAttachment() as SocketMeta | null
    if (!meta || meta.expiresAt <= Date.now()) {
      try {
        ws.close(4001, 'Authorization expired')
      } catch {}
      return
    }
    if (typeof message !== 'string') return
    let value: { type?: unknown; event?: unknown; data?: unknown }
    try {
      value = JSON.parse(message)
    } catch {
      return
    }
    if (value.type === 'broadcast' && meta.canPublish && typeof value.event === 'string') {
      this.#fanout(meta.room, {
        type: 'broadcast',
        event: value.event,
        data: value.data ?? null,
        userId: meta.userId,
        connectionId: meta.connectionId,
      })
    } else if (
      value.type === 'presence' &&
      meta.canPresence &&
      encoder.encode(JSON.stringify(value.data ?? null)).length <= 1024
    ) {
      meta.data = value.data ?? null
      ws.serializeAttachment(meta)
      this.#presence(meta.room)
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    const meta = ws.deserializeAttachment() as SocketMeta | null
    try {
      ws.close(code === 1005 ? 1000 : code, '')
    } catch {}
    if (meta) this.#presence(meta.room)
  }

  async webSocketError(ws: WebSocket) {
    try {
      ws.close(1011, 'Connection failed')
    } catch {}
  }

  async alarm() {
    const now = Date.now()
    this.ctx.storage.sql.exec(
      'DELETE FROM rook_tickets WHERE expires_at <= ?',
      now,
    )
    let next = Infinity
    for (const ws of this.#sockets()) {
      const meta = ws.deserializeAttachment() as SocketMeta | null
      if (!meta) continue
      if (meta.expiresAt <= now) {
        try {
          ws.close(4001, 'Authorization expired')
        } catch {}
      } else {
        next = Math.min(next, meta.expiresAt)
      }
    }
    const soonestTicket = this.ctx.storage.sql
      .exec('SELECT MIN(expires_at) AS at FROM rook_tickets')
      .one().at as number | null
    if (soonestTicket) next = Math.min(next, soonestTicket)
    if (next !== Infinity)
      await this.ctx.storage.setAlarm(Math.max(now + 1, next))
    else await this.ctx.storage.deleteAlarm().catch(() => {})
  }
}

// Server-side helpers used by index.ts. Same shape as the old helper
// (freebuff-realtime/server.js) so call sites stay unchanged.
function hub(env: { REALTIME?: DurableObjectNamespace }) {
  if (!env.REALTIME)
    throw new Error('Realtime is not enabled for this worker.')
  return env.REALTIME.get(env.REALTIME.idFromName('hub'))
}

async function callHub(
  env: { REALTIME?: DurableObjectNamespace },
  path: string,
  body: unknown,
) {
  const response = await hub(env).fetch(
    new Request('https://realtime' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  return response
}

export async function createRealtimeTicket(
  env: { REALTIME?: DurableObjectNamespace },
  options: {
    room: string
    userId: string
    origin: string
    publish: boolean
    presence: boolean
  },
) {
  const response = await callHub(env, '/ticket', options)
  if (!response.ok)
    throw new Error('Realtime request failed (' + response.status + ').')
  return response.json()
}

export async function publishRealtime(
  env: { REALTIME?: DurableObjectNamespace },
  options: { room: string; event: string; data: unknown },
) {
  const response = await callHub(env, '/publish', options)
  if (!response.ok)
    throw new Error('Realtime request failed (' + response.status + ').')
}
